"""Run a scenario in Basilisk and turn raw recorder data into results.

`run_scenario(scenario)` -> RunResult with full-resolution numpy series, derived products
(ground track, passes, eclipses, power budget, summary metrics) and provenance.
"""

from __future__ import annotations

import hashlib
import json
import math
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import numpy as np

from . import __version__
from .compiler import R_EARTH, REENTRY_ALT_KM, WHEEL_MAX_RAD_S, build, loss_W
from .geodesy import WGS84_A, WGS84_F, _r3, eme2000_to_ecef_matrix, OMEGA_EARTH, to_geodetic_horizon, vertical_tilt_rad
from .schema import Scenario


# ------------------------------------------------------------------------- math helpers
def mrp_to_dcm(s: np.ndarray) -> np.ndarray:
    """MRP array (n,3) -> DCM [BN] array (n,3,3) (maps N-frame components to B-frame)."""
    s = np.atleast_2d(s)
    s2 = np.sum(s * s, axis=1)
    n = s.shape[0]
    sx = np.zeros((n, 3, 3))
    sx[:, 0, 1], sx[:, 0, 2] = -s[:, 2], s[:, 1]
    sx[:, 1, 0], sx[:, 1, 2] = s[:, 2], -s[:, 0]
    sx[:, 2, 0], sx[:, 2, 1] = -s[:, 1], s[:, 0]
    I = np.broadcast_to(np.eye(3), (n, 3, 3))
    num = 8 * sx @ sx - 4 * (1 - s2)[:, None, None] * sx
    C = I + num / ((1 + s2) ** 2)[:, None, None]
    return C


def dcm_to_quat_xyzw(R: np.ndarray) -> np.ndarray:
    """Rotation matrices R (n,3,3) with v_out = R v_in  ->  unit quaternions [x,y,z,w] (Cesium order)."""
    R = np.atleast_3d(R) if R.ndim == 3 else R[None]
    n = R.shape[0]
    q = np.zeros((n, 4))
    tr = R[:, 0, 0] + R[:, 1, 1] + R[:, 2, 2]
    for k in range(n):
        m = R[k]
        if tr[k] > 0:
            S = math.sqrt(tr[k] + 1.0) * 2
            w, x = 0.25 * S, (m[2, 1] - m[1, 2]) / S
            y, z = (m[0, 2] - m[2, 0]) / S, (m[1, 0] - m[0, 1]) / S
        elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
            S = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
            w, x = (m[2, 1] - m[1, 2]) / S, 0.25 * S
            y, z = (m[0, 1] + m[1, 0]) / S, (m[0, 2] + m[2, 0]) / S
        elif m[1, 1] > m[2, 2]:
            S = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
            w, x = (m[0, 2] - m[2, 0]) / S, (m[0, 1] + m[1, 0]) / S
            y, z = 0.25 * S, (m[1, 2] + m[2, 1]) / S
        else:
            S = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
            w, x = (m[1, 0] - m[0, 1]) / S, (m[0, 2] + m[2, 0]) / S
            y, z = (m[1, 2] + m[2, 1]) / S, 0.25 * S
        q[k] = (x, y, z, w)
        if k and np.dot(q[k], q[k - 1]) < 0:  # keep sign continuous for interpolation
            q[k] = -q[k]
    return q / np.linalg.norm(q, axis=1)[:, None]


def ecef_to_geodetic(r: np.ndarray):
    """ECEF (n,3) metres -> (lat_deg, lon_deg, alt_m) on WGS84 (Bowring, iterated)."""
    x, y, z = r[:, 0], r[:, 1], r[:, 2]
    e2 = WGS84_F * (2 - WGS84_F)
    lon = np.arctan2(y, x)
    p = np.hypot(x, y)
    # pole-safe fixed-point iteration: tan(lat) = (z + e2 N sin(lat)) / p
    lat = np.arctan2(z, p * (1 - e2))
    for _ in range(6):
        N = WGS84_A / np.sqrt(1 - e2 * np.sin(lat) ** 2)
        lat = np.arctan2(z + e2 * N * np.sin(lat), p)
    N = WGS84_A / np.sqrt(1 - e2 * np.sin(lat) ** 2)
    alt = p * np.cos(lat) + (z + e2 * N * np.sin(lat)) * np.sin(lat) - N
    return np.degrees(lat), np.degrees(lon), alt


def intervals_from_mask(t: np.ndarray, mask: np.ndarray, value: np.ndarray | None = None, threshold=None):
    """Contiguous True runs -> list of (start_s, end_s). If `value`/`threshold` are given, edges are
    refined by linear interpolation of value crossing threshold (value >= threshold inside)."""
    out = []
    if len(t) == 0:
        return out
    m = mask.astype(int)
    d = np.diff(m)
    starts = list(np.where(d == 1)[0] + 1)
    ends = list(np.where(d == -1)[0] + 1)
    if m[0]:
        starts = [0] + starts
    if m[-1]:
        ends = ends + [len(m)]

    def edge(i_out, i_in):
        if value is None:
            return 0.5 * (t[i_out] + t[i_in])
        v0, v1 = value[i_out] - threshold, value[i_in] - threshold
        if v1 == v0:
            return t[i_in]
        frac = -v0 / (v1 - v0)
        return t[i_out] + frac * (t[i_in] - t[i_out])

    for s, e in zip(starts, ends):
        ts = t[s] if s == 0 else edge(s - 1, s)
        te = t[e - 1] if e == len(m) else edge(e, e - 1)
        out.append((float(ts), float(te), s == 0, e == len(m)))
    return out


# --------------------------------------------------------------------------- result type
@dataclass
class RunResult:
    scenario: dict
    start_utc: datetime
    t: np.ndarray
    series: dict  # name -> np.ndarray (len(t), ...) full resolution
    passes: list
    eclipses: list
    summary: dict
    meta: dict
    provenance: dict
    station_info: list = field(default_factory=list)

    def time_iso(self, idx=None):
        ts = self.t if idx is None else self.t[idx]
        return [(self.start_utc + timedelta(seconds=float(x))).isoformat().replace("+00:00", "Z") for x in ts]


def scenario_hash(sc: Scenario) -> str:
    return hashlib.sha256(json.dumps(sc.model_dump(mode="json"), sort_keys=True).encode()).hexdigest()


def provenance(sc: Scenario, wall_s: float, seed=None) -> dict:
    from Basilisk import __version__ as bsk_version

    return {
        "tool": "Armaan's Basilisk",
        "tool_version": __version__,
        "basilisk_version": bsk_version,
        "scenario_sha256": scenario_hash(sc),
        "run_utc": datetime.now(timezone.utc).isoformat(),
        "wall_time_s": round(wall_s, 3),
        "seed": seed,
        "ephemeris": "NAIF DE430 + naif0012 + pck00010 (Basilisk default kernels)",
        "earth_fixed_frame": "WGS84; precession, main nutation terms and sidereal time (UT1 taken as UTC)",
    }


# ------------------------------------------------------------------------------- runner
def run_scenario(sc: Scenario, *, pointing_error_deg: float = 0.0, rng_seed: int = 0, light: bool = False, tick=None) -> RunResult:
    """Build, run and post-process. `light=True` skips geometry products not needed for Monte Carlo.
    `tick(fraction)` is called about 40 times on the way, and does not change the result."""
    from Basilisk.utilities import macros

    t0 = time.perf_counter()
    b = build(sc, pointing_error_deg=pointing_error_deg, rng_seed=rng_seed)
    b.sim.InitializeSimulation()
    step_ns = round(float(b.meta["step_s"]) * 1e9)
    for i in range(1, 41) if tick else (40,):
        at = b.stop_ns if i == 40 else b.stop_ns * i // 40 // step_ns * step_ns
        if at > 0:
            b.sim.ConfigureStopTime(at)
            b.sim.ExecuteSimulation()
            if b.sim.TotalSim.CurrentNanos < at:  # it fell back to Earth: another step would start it again
                break
        if tick and i < 40:
            tick(i / 40)
    wall = time.perf_counter() - t0
    rec = b.recorders
    start = datetime.fromisoformat(b.meta["start_utc"])

    t = rec["sc"].times() * macros.NANO2SEC
    n = len(t)
    S: dict = {}

    # ---- power
    bat = rec["battery"]
    cap_J = sc.spacecraft.battery.capacity_Wh * 3600.0
    S["battery_Wh"] = np.asarray(bat.storageLevel) / 3600.0
    cap_now = np.asarray(bat.storageCapacity, float) if hasattr(bat, "storageCapacity") else np.full(n, cap_J)
    cap_now = np.where(cap_now > 0, cap_now, cap_J)
    S["soc"] = np.asarray(bat.storageLevel) / cap_now
    S["net_power_W"] = np.asarray(bat.currentNetPower)
    panel_W = [np.asarray(r.netPower) for r in rec["panels"]]
    load_W = [-np.asarray(r.netPower) for r in rec["loads"]]
    rw_W = [-np.asarray(r.netPower) for r in rec["rw_power"]]
    if rec.get("tx") is not None:
        tx_W = -np.asarray(rec["tx"].netPower)
        S["load:transmitter_W"] = tx_W
        load_W = load_W + [tx_W]
    for name, arr in zip(b.meta["panel_names"], panel_W):
        S[f"panel:{name}_W"] = arr
    for name, arr in zip(b.meta["load_names"], load_W):
        S[f"load:{name}_W"] = arr
    S["generated_W"] = np.sum(panel_W, axis=0) if panel_W else np.zeros(n)
    S["consumed_W"] = (np.sum(load_W, axis=0) if load_W else np.zeros(n)) + (np.sum(rw_W, axis=0) if rw_W else 0)
    if rec.get("losses") is not None:
        S["losses_W"] = -np.asarray(rec["losses"].netPower)
    if rw_W:
        S["wheels_W"] = np.sum(rw_W, axis=0)

    # ---- operations scheduler log (data budget, load shedding)
    sched = rec.get("sched")
    if sched is not None and sched.log["t"]:
        lt = np.asarray(sched.log["t"])
        data_keys = ("storage_MB", "generated_MB", "downlinked_MB", "lost_MB", "tx_on") if sc.spacecraft.comms.enabled else ()
        for key in (*data_keys, "shed"):
            S[{"generated_MB": "data_generated_MB", "downlinked_MB": "data_downlinked_MB",
               "lost_MB": "data_lost_MB", "shed": "loads_shed"}.get(key, key)] = np.interp(t, lt, np.asarray(sched.log[key]))
        if sc.spacecraft.comms.enabled:
            at = np.clip(np.searchsorted(lt, t - 1e-6), 0, len(lt) - 1)  # states, not ramps: take the sample itself
            S["downlink_capacity_MB"] = np.asarray(sched.log["capacity_MB"])[at]
            S["link_rate_kbps"] = np.asarray(sched.log["link_rate_kbps"], float)[at]
            S["tx_station"] = np.asarray(sched.log["tx_station"], float)[at]  # which ground station is receiving, -1 = none
            if sc.spacecraft.comms.link:
                S["link_margin_dB"] = np.asarray(sched.log["link_margin_dB"], float)[at]

                off = np.asarray(sched.log["off_axis_deg"], float)[at]
                S["antenna_off_axis_deg"] = off

        at = np.clip(np.searchsorted(lt, t - 1e-6), 0, len(lt) - 1)
        S["battery_dead"] = np.asarray(sched.log["dead"])[at]
        S["unserved_W"] = np.asarray(sched.log["unserved_W"])[at]

    # ---- eclipse
    illum = np.asarray(rec["eclipse"].illuminationFactor)
    S["illumination"] = illum

    # ---- state
    scr = rec["sc"]
    r_N = np.asarray(scr.r_BN_N)
    v_N = np.asarray(scr.v_BN_N)
    sigma = np.asarray(scr.sigma_BN)
    omega = np.asarray(scr.omega_BN_B)
    S["altitude_km"] = (np.linalg.norm(r_N, axis=1) - R_EARTH) / 1e3
    S["body_rate_deg_s"] = np.degrees(np.linalg.norm(omega, axis=1))

    sun_pos = np.asarray(rec["sun"].PositionVector)
    earth_pos = np.asarray(rec["earth"].PositionVector)
    sun_hat = sun_pos - r_N
    sun_hat /= np.linalg.norm(sun_hat, axis=1)[:, None]
    BN = mrp_to_dcm(sigma)
    att = sc.spacecraft.attitude
    p_B = np.asarray(att.pointing_axis_body, float)
    p_B /= np.linalg.norm(p_B)
    p_N = np.einsum("nji,j->ni", BN, p_B)  # [NB] p_B = [BN]^T p_B
    S["pointing_axis_sun_angle_deg"] = np.degrees(np.arccos(np.clip(np.sum(p_N * sun_hat, axis=1), -1, 1)))
    nadir = -r_N / np.linalg.norm(r_N, axis=1)[:, None]
    S["pointing_axis_nadir_angle_deg"] = np.degrees(np.arccos(np.clip(np.sum(p_N * nadir, axis=1), -1, 1)))
    if rec["guid"] is not None:
        sig_br = np.asarray(rec["guid"].sigma_BR)
        S["pointing_error_deg"] = np.degrees(4 * np.arctan(np.linalg.norm(sig_br, axis=1)))

    if rec["wheels"] is not None:
        S["wheel_momentum_fraction"] = np.abs(np.asarray(rec["wheels"].wheelSpeeds)[:, :3]).max(axis=1) / WHEEL_MAX_RAD_S

    if rec["plan"] is not None:
        lg = rec["plan"].log
        at = np.clip(np.searchsorted(lg["t"], t - 1e-6), 0, len(lg["t"]) - 1)
        S["plan_activity"] = np.asarray(lg["activity"], float)[at]  # 0 base attitude, 1 station, 2 target
        S["plan_turning"] = (np.asarray(lg["left_deg"])[at] > 0.5).astype(float)

    # beta angle: angle between sun vector and orbit plane
    h = np.cross(r_N, v_N)
    h /= np.linalg.norm(h, axis=1)[:, None]
    sun_e = sun_pos - earth_pos
    sun_e /= np.linalg.norm(sun_e, axis=1)[:, None]
    S["beta_angle_deg"] = np.degrees(np.arcsin(np.clip(np.sum(h * sun_e, axis=1), -1, 1)))

    meta = dict(b.meta)
    station_info = []
    passes = []
    if not light:
        # True Earth-fixed axes (see geodesy.py), refreshed hourly; in between only the spin changes noticeably
        PN = np.empty((n, 3, 3))
        block = (t // 3600).astype(int)
        for k in np.unique(block):
            sel = np.flatnonzero(block == k)
            t0k = float(t[sel[0]])
            R0 = eme2000_to_ecef_matrix(start + timedelta(seconds=t0k))
            PN[sel] = np.stack([_r3(OMEGA_EARTH * (float(x) - t0k)) @ R0 for x in t[sel]])
        r_E = np.einsum("nij,nj->ni", PN, r_N - earth_pos)
        lat, lon, alt = ecef_to_geodetic(r_E)
        S["r_eci_km"] = r_N / 1e3
        S["v_eci_km_s"] = v_N / 1e3
        S["r_ecef_m"] = r_E
        S["lat_deg"], S["lon_deg"] = lat, lon
        # body -> ECEF rotation: [PN][NB]
        R_EB = PN @ np.transpose(BN, (0, 2, 1))
        S["q_body_to_ecef_xyzw"] = dcm_to_quat_xyzw(R_EB)
        S["sigma_BN"] = sigma
        S["sun_dir_eci"] = sun_hat

    # ---- passes
    for gi, gs in enumerate(sc.ground_stations):
        acc = rec["access"][gi]
        el, az = (np.degrees(x) for x in to_geodetic_horizon(np.asarray(acc.elevation), np.asarray(acc.azimuth),
                                                             vertical_tilt_rad(gs.lat_deg, gs.alt_m)))
        has = el >= gs.min_elevation_deg
        rng = np.asarray(acc.slantRange) / 1e3
        S[f"elevation:{gs.name}_deg"] = el
        for ts, te, cut_s, cut_e in intervals_from_mask(t, has, el, gs.min_elevation_deg):
            sel = (t >= ts) & (t <= te)
            if not sel.any():
                i_max = int(np.argmin(np.abs(t - 0.5 * (ts + te))))
            else:
                i_max = int(np.flatnonzero(sel)[np.argmax(el[sel])])
            passes.append({
                "station": gs.name,
                "aos_s": ts, "los_s": te, "duration_s": te - ts,
                "aos_utc": (start + timedelta(seconds=ts)).isoformat().replace("+00:00", "Z"),
                "los_utc": (start + timedelta(seconds=te)).isoformat().replace("+00:00", "Z"),
                "max_elevation_deg": float(el[i_max]),
                "max_el_utc": (start + timedelta(seconds=float(t[i_max]))).isoformat().replace("+00:00", "Z"),
                "aos_azimuth_deg": float(az[np.argmin(np.abs(t - ts))] % 360),
                "min_range_km": float(rng[sel].min()) if sel.any() else float(rng[i_max]),
                "truncated": bool(cut_s or cut_e),
            })
        station_info.append({"name": gs.name, "lat_deg": gs.lat_deg, "lon_deg": gs.lon_deg, "alt_m": gs.alt_m,
                             "min_elevation_deg": gs.min_elevation_deg})
    # ---- station outages (injected failures) take away part or all of a pass
    for p_ in passes:
        p_["kind"] = "station"
        left = [(p_["aos_s"], p_["los_s"])]
        for f in sc.failures:
            if f.type == "station_outage" and (not f.target or f.target == p_["station"]):
                o0, o1 = f.start_hours * 3600, math.inf if f.end_hours is None else f.end_hours * 3600
                left = [w for s0, s1 in left for w in ((s0, min(s1, o0)), (max(s0, o1), s1)) if w[1] > w[0]]
        p_["usable_windows_s"] = [list(w) for w in left]
        p_["usable_s"] = sum(s1 - s0 for s0, s1 in left)
        p_["unavailable"] = p_["usable_s"] <= 0

    # ---- imaging-target accesses
    for ti, tg in enumerate(sc.targets):
        acc = rec["target_access"][ti]
        el, az = (np.degrees(x) for x in to_geodetic_horizon(np.asarray(acc.elevation), np.asarray(acc.azimuth),
                                                             vertical_tilt_rad(tg.lat_deg, tg.alt_m)))
        has = el >= tg.min_elevation_deg
        rng = np.asarray(acc.slantRange) / 1e3
        S[f"elevation:{tg.name}_deg"] = el
        for ts, te, cut_s, cut_e in intervals_from_mask(t, has, el, tg.min_elevation_deg):
            sel = (t >= ts) & (t <= te)
            i_max = int(np.flatnonzero(sel)[np.argmax(el[sel])]) if sel.any() else int(np.argmin(np.abs(t - ts)))
            la, lo = math.radians(tg.lat_deg), math.radians(tg.lon_deg)
            up_E = np.array([math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)])

            def sun_elevation(i):
                sun_E = eme2000_to_ecef_matrix(start + timedelta(seconds=float(t[i]))) @ sun_hat[i]
                return math.degrees(math.asin(max(-1.0, min(1.0, float(up_E @ sun_E)))))
            sun_el, windows = sun_elevation(i_max), [[ts, te]]
            if tg.min_sun_elevation_deg is not None:  # the part in daylight; a long access can begin or end in the dark
                at = np.unique(np.linspace(np.searchsorted(t, ts), max(0, np.searchsorted(t, te) - 1), min(200, 3 + int((te - ts) / 120))).astype(int))
                els = np.array([sun_elevation(i) for i in at])
                windows = [[ts if w[2] else max(ts, w[0]), te if w[3] else min(te, w[1])]
                           for w in intervals_from_mask(t[at], els >= tg.min_sun_elevation_deg, els, tg.min_sun_elevation_deg)]
            dark = not windows
            passes.append({
                "station": tg.name, "kind": "target", "unavailable": dark, "usable_s": sum(w[1] - w[0] for w in windows),
                "usable_windows_s": windows,
                "sun_elevation_deg": round(sun_el, 1),
                "aos_s": ts, "los_s": te, "duration_s": te - ts,
                "aos_utc": (start + timedelta(seconds=ts)).isoformat().replace("+00:00", "Z"),
                "los_utc": (start + timedelta(seconds=te)).isoformat().replace("+00:00", "Z"),
                "max_elevation_deg": float(el[i_max]),
                "max_el_utc": (start + timedelta(seconds=float(t[i_max]))).isoformat().replace("+00:00", "Z"),
                "aos_azimuth_deg": float(az[np.argmin(np.abs(t - ts))] % 360),
                "min_range_km": float(rng[sel].min()) if sel.any() else float(rng[i_max]),
                "truncated": bool(cut_s or cut_e),
            })
    if sched is not None and sched.log["t"] and sc.spacecraft.comms.enabled:
        # data actually sent in each pass, from the full-rate scheduler log (data goes to one station at a time)
        lt = np.asarray(sched.log["t"])
        sent = np.diff(np.asarray(sched.log["downlinked_MB"]), prepend=0.0)
        who = np.asarray(sched.log["tx_station"])
        mg = np.asarray(sched.log["link_margin_dB"], float)
        names = [g.name for g in sc.ground_stations]
        for p_ in passes:
            if p_["kind"] != "station":
                continue
            pad = b.meta["step_s"]
            sel = (lt >= p_["aos_s"] - pad) & (lt <= p_["los_s"] + pad) & (who == names.index(p_["station"]))
            p_["data_MB"] = round(float(sent[sel].sum()), 4)
            if sc.spacecraft.comms.link and sel.any():
                p_["min_link_margin_dB"] = round(float(np.nanmin(mg[sel])), 2)
    if sched is not None and sched.log["t"] and att.plan:
        # time actually spent on target, from the full-rate log
        lt, kinds = np.asarray(sched.log["t"]), {r.when for r in att.plan}
        width = np.gradient(lt) if len(lt) > 1 else np.zeros(len(lt))
        for kind, when, key, places in (("station", "ground_pass", "aimed_stations", sc.ground_stations),
                                        ("target", "target_access", "aimed_targets", sc.targets)):
            if when not in kinds:
                continue
            best = np.asarray(sched.log["best_station"])
            for i, pl in enumerate(places):
                on = np.array([i in x for x in sched.log[key]])
                # a wide beam can keep the link up while the plan aims elsewhere
                works = on | (best == i) if kind == "station" else on
                edge = np.flatnonzero(np.diff(np.concatenate([[0], works.astype(int), [0]])))
                spans = [(lt[a], lt[min(z, len(lt) - 1)]) for a, z in zip(edge[::2], edge[1::2])]
                for p_ in passes:
                    if p_["kind"] == kind and p_["station"] == pl.name:
                        p_["aimed_s"] = round(float(width[on & (lt >= p_["aos_s"]) & (lt <= p_["los_s"])].sum()), 1)
                        if kind == "target" and not p_["unavailable"]:
                            p_["usable_s"] = min(p_["aimed_s"], p_["duration_s"])
                            p_["not_pointed"] = p_["unavailable"] = p_["aimed_s"] <= 0
                        if not p_["unavailable"]:
                            p_["usable_windows_s"] = [[float(max(a, s0)), float(min(z, s1))] for s0, s1 in p_["usable_windows_s"]
                                                      for a, z in spans if min(z, s1) > max(a, s0)]
                        if kind == "station" and not p_["unavailable"]:
                            p_["usable_s"] = sum(s1 - s0 for s0, s1 in p_["usable_windows_s"])
                            p_["not_pointed"] = p_["unavailable"] = p_["usable_s"] <= 0
    passes.sort(key=lambda p: p["aos_s"])

    # ---- eclipses (umbra+penumbra where illumination < 0.5, also report penumbra start/end)
    eclipses = []
    for ts, te, cs, ce in intervals_from_mask(t, illum < 0.5, -illum, -0.5):
        sel = (t >= ts) & (t <= te)
        eclipses.append({
            "start_s": ts, "end_s": te, "duration_s": te - ts,
            "start_utc": (start + timedelta(seconds=ts)).isoformat().replace("+00:00", "Z"),
            "end_utc": (start + timedelta(seconds=te)).isoformat().replace("+00:00", "Z"),
            "min_illumination": float(illum[sel].min()) if sel.any() else 0.0,
            "truncated": bool(cs or ce),
        })

    reentered = S["altitude_km"][-1] < REENTRY_ALT_KM + 5 and t[-1] < sc.simulation.duration_hours * 3600 - 1
    if reentered:
        meta["warnings"].append(f"The satellite re-entered {t[-1] / 3600:.1f} h after the start (below {REENTRY_ALT_KM:.0f} km). "
                                "The run stops there; averages cover only the time before it.")
    allowed_gaps = {"link_margin_dB", "antenna_off_axis_deg"}  # not a number whenever no station is in view
    bad = sorted(k for k, v in S.items() if k not in allowed_gaps and not np.all(np.isfinite(v)))
    if bad or not np.all(np.isfinite(t)):
        raise ValueError(f"The simulation produced invalid numbers ({', '.join(bad[:4])}). Check for extreme inputs "
                         "(mass, inertia, areas, power) or use a smaller step.")
    summary = summarize(sc, t, S, passes, eclipses, meta)
    summary["reentered"] = bool(reentered)
    every = max(1, round(meta["output_step_s"] / meta["record_step_s"]))
    if every > 1:  # everything above used the finer samples; save only the spacing that was asked for
        keep = np.unique(np.append(np.arange(0, n, every), n - 1))
        t, S = t[keep], {k: v[keep] for k, v in S.items()}
    meta["sim_wall_time_s"] = wall
    prov = provenance(sc, wall, seed=rng_seed if pointing_error_deg else None)
    return RunResult(sc.model_dump(mode="json"), start, t, S, passes, eclipses, summary, meta, prov, station_info)


def _revisit(ps: list, t) -> dict:
    """The longest gap is the longest time without a usable access, counting the start and end of the run. The mean revisit is
    measured between the middles of successive accesses."""
    mid = sorted(0.5 * (p["aos_s"] + p["los_s"]) for p in ps)
    between = np.diff(mid)
    spans = sorted(tuple(w) for p in ps for w in p["usable_windows_s"])
    gap, upto = 0.0, float(t[0])
    for a, b in [*spans, (float(t[-1]), float(t[-1]))]:
        gap, upto = max(gap, a - upto), max(upto, b)
    return {"accesses": len(mid), "mean_revisit_hours": round(float(between.mean()) / 3600, 2) if len(between) else None,
            "longest_gap_hours": round(gap / 3600, 2)}


def data_latency_hours(t, initial, generated, downlinked, lost) -> dict | None:
    """Time from creation to the ground, first in first out, for data created during the run (volume-weighted).
    Data still on board at the end counts as undelivered, so it cannot make the latency look better than it is."""
    kept = initial + np.asarray(generated) - np.asarray(lost)  # cumulative data that stays in the queue
    made = np.diff(kept, prepend=kept[0]).clip(0)
    total = float(made.sum())
    if total <= 0:
        return None
    j = np.searchsorted(np.asarray(downlinked), kept - 1e-9)
    done = (j < len(t)) & (made > 0)
    out = {"data_undelivered_fraction": round(1 - float(made[done].sum()) / total, 4)}
    lat = np.where(done, np.asarray(t)[np.minimum(j, len(t) - 1)] - t, np.inf)[made > 0] / 3600
    order = np.argsort(lat)
    cum = np.cumsum(made[made > 0][order]) / total
    for q in (50, 90):
        v = float(lat[order][min(int(np.searchsorted(cum, q / 100)), len(cum) - 1)])
        out[f"data_latency_hours_p{q}"] = round(max(v, 0.0), 2) if math.isfinite(v) else None
    return out


def _mean_altitude_change(t, alt, period: float) -> float:
    """Average over the last orbit minus average over the first. Altitude also swings by kilometres within every orbit."""
    if t[-1] - t[0] < 2 * period:
        return 0.0
    first, last = t <= t[0] + period, t >= t[-1] - period
    return float(np.mean(alt[last]) - np.mean(alt[first]))


def battery_depth(t, soc) -> dict:
    """How far the battery really drains. The lowest charge of a run is often just the charge it started with, so two other
    numbers are reported: the deepest fall from any earlier high point, and the lowest charge once the battery has settled,
    which is after it was first full, or after half the run if it never fills."""
    high = np.maximum.accumulate(soc)
    i = int(np.argmax(high - soc))
    full = np.flatnonzero(soc >= 0.99)
    at = min(t[full[0]] if len(full) else np.inf, t[0] + 0.5 * (t[-1] - t[0]))
    late = np.flatnonzero(t >= at)
    j = int(late[np.argmin(soc[late])]) if len(late) else int(np.argmin(soc))
    return {"deepest_dip": round(float(high[i] - soc[i]), 4), "deepest_dip_s": float(t[i]),
            "settled_min_soc": round(float(soc[j]), 4), "settled_min_soc_s": float(t[j])}


def summarize(sc: Scenario, t, S, passes, eclipses, meta) -> dict:
    all_passes = passes
    passes = [p for p in all_passes if p.get("kind", "station") == "station"]
    targets = [p for p in all_passes if p.get("kind") == "target"]
    dur = float(t[-1] - t[0]) if len(t) > 1 else 0.0
    soc = S["soc"]
    i_min = int(np.argmin(soc))
    alarm = sc.spacecraft.battery.min_soc_alarm
    below = soc < alarm
    dt = np.diff(t, prepend=t[0])
    a = meta["orbit_init"]["a_m"]
    period = 2 * math.pi * math.sqrt(a**3 / 3.98600436e14)
    gen = S["generated_W"]
    con = S["consumed_W"]
    lost = S.get("losses_W", np.zeros_like(gen))
    # A dead battery switches the loads off. The margin counts what they wanted, or it would hide most of the shortfall.
    unserved = S.get("unserved_W", np.zeros_like(gen))
    need = con + unserved
    need_lost = np.where(unserved > 0, loss_W(gen, need, sc.spacecraft.power_losses), lost)
    # Once the battery is full the surplus has nowhere to go: it is unused, and nothing is lost in storing it.
    bus = sc.spacecraft.power_losses.array_to_bus * gen - con
    unused = np.where((soc > 0.9999) & (bus > 0), bus, 0.0)
    real_lost = np.where(unused > 0, gen - con - bus, lost)
    # whole orbits only, for orbit-average numbers
    n_orb = max(1, int(dur // period))
    sel = t <= t[0] + n_orb * period if dur >= period else np.ones_like(t, bool)
    full = [p for p in passes if not p["truncated"]]
    per_station = {}
    for g in sc.ground_stations:
        ps = [p for p in passes if p["station"] == g.name]
        per_station[g.name] = {
            "passes": len(ps),
            "contact_minutes": round(sum(p["duration_s"] for p in ps) / 60, 2),
            "mean_pass_minutes": round(np.mean([p["duration_s"] for p in ps]) / 60, 2) if ps else 0.0,
            "best_max_elevation_deg": round(max((p["max_elevation_deg"] for p in ps), default=0.0), 1),
        }
    # longest gap without usable contact at any station (outages count as gaps)
    gaps = []
    c = sc.spacecraft.comms
    used = [p for p in passes if not c.enabled or c.stations is None or p["station"] in c.stations]
    windows = sorted(w for p in used for w in p.get("usable_windows_s", [[p["aos_s"], p["los_s"]]]))
    if windows:
        merged = []
        for s0, s1 in windows:
            if merged and s0 <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], s1)
            else:
                merged.append([s0, s1])
        edges = [t[0]] + [x for m in merged for x in m] + [t[-1]]
        gaps = [edges[i + 1] - edges[i] for i in range(0, len(edges) - 1, 2)]
    ecl_full = [e for e in eclipses if not e["truncated"]] or eclipses
    out = {
        "duration_hours": round(dur / 3600, 3),
        "orbit_period_min": round(period / 60, 3),
        "orbits_simulated": round(dur / period, 2),
        "min_soc": round(float(soc[i_min]), 4),
        "min_soc_utc_s": float(t[i_min]),
        "final_soc": round(float(soc[-1]), 4),
        "soc_alarm_threshold": alarm,
        **battery_depth(t, soc),
        "battery_alarm": bool(below.any()) or float(soc[i_min]) <= 1e-6,
        "hours_below_alarm": round(float(np.sum(dt[below])) / 3600, 3),
        "battery_full_fraction": round(float(np.mean(soc > 0.999)), 3),
        "orbit_avg_generated_W": round(float(np.mean(gen[sel])), 3),
        "orbit_avg_consumed_W": round(float(np.mean(con[sel])), 3),
        "orbit_avg_margin_W": round(float(np.mean(gen[sel] - need[sel] - need_lost[sel])), 3),
        "orbit_avg_unserved_W": round(float(np.mean(unserved[sel])), 3),
        "orbit_avg_losses_W": round(float(np.mean(lost[sel])), 3),
        "orbit_avg_delivered_W": round(float(np.mean(gen[sel] - need_lost[sel])), 3),  # what is left for the loads: margin = delivered - needed
        "orbit_avg_losses_taken_W": round(float(np.mean(real_lost[sel])), 3),  # without the storing losses of a full battery
        "orbit_avg_unused_W": round(float(np.mean(unused[sel])), 3),
        "peak_generated_W": round(float(gen.max()), 3),
        "energy_generated_Wh": round(float(np.trapezoid(gen, t)) / 3600, 3),
        "energy_consumed_Wh": round(float(np.trapezoid(con, t)) / 3600, 3),
        "energy_losses_Wh": round(float(np.trapezoid(lost, t)) / 3600, 3),
        "eclipse_fraction": round(float(np.mean(S["illumination"] < 0.5)), 4),
        "eclipses": len(eclipses),
        "max_eclipse_minutes": round(max((e["duration_s"] for e in ecl_full), default=0.0) / 60, 2),
        "beta_angle_deg_start": round(float(S["beta_angle_deg"][0]), 2),
        "beta_angle_deg_end": round(float(S["beta_angle_deg"][-1]), 2),
        "altitude_km_min": round(float(S["altitude_km"].min()), 3),
        "altitude_km_max": round(float(S["altitude_km"].max()), 3),
        "altitude_change_km": round(_mean_altitude_change(t, S["altitude_km"], period), 4),
        "passes_total": len(passes),
        "passes_complete": len(full),
        "contact_minutes_total": round(sum(p["duration_s"] for p in passes) / 60, 2),
        "longest_gap_hours": round(max(gaps) / 3600, 3) if gaps else round(dur / 3600, 3),
        "per_station": per_station,
        "mean_sun_angle_deg": round(float(np.mean(S["pointing_axis_sun_angle_deg"])), 2),
    }
    usable = [p for p in used if not p.get("unavailable")]
    out["usable_contact_minutes"] = round(sum(p["usable_s"] for p in usable) / 60, 2)
    out["passes_not_pointed"] = sum(1 for p in used if p.get("not_pointed"))
    out["passes_unavailable"] = len(used) - len(usable) - out["passes_not_pointed"]
    if sc.targets:
        seen = [p for p in targets if not p["unavailable"]]
        out["target_accesses"] = len(seen)
        out["target_accesses_too_dark"] = sum(1 for p in targets if p["unavailable"] and not p.get("not_pointed"))
        out["target_accesses_not_pointed"] = sum(1 for p in targets if p.get("not_pointed"))
        out["target_access_minutes"] = round(sum(p["usable_s"] for p in seen) / 60, 2)
        out["per_target"] = {tg.name: sum(1 for p in seen if p["station"] == tg.name) for tg in sc.targets}
        out["target_revisit"] = {tg.name: _revisit([p for p in seen if p["station"] == tg.name], t) for tg in sc.targets}
        worst = [v["longest_gap_hours"] for v in out["target_revisit"].values()]
        out["target_longest_gap_hours"] = max(worst)
    if any(r.when == "ground_pass" for r in sc.spacecraft.attitude.plan) and not c.enabled:
        meta["warnings"].append("The pointing plan turns to ground stations although downlink is off. Remove that rule, or turn downlink on.")
    if "plan_activity" in S:
        act, turning = S["plan_activity"], S["plan_turning"] > 0.5
        out["pointing_hours"] = {k: round(float(np.sum(dt[m])) / 3600, 3) for k, m in (
            ("base", (act == 0) & ~turning), ("ground_pass", (act == 1) & ~turning),
            ("target_access", (act == 2) & ~turning), ("turning", turning))}
        if "pointing_error_deg" in S and ((act > 0) & ~turning).any():
            err = float(np.percentile(S["pointing_error_deg"][(act > 0) & ~turning], 95))
            out["plan_pointing_error_deg_p95"] = round(err, 2)
            if err > min(r.tolerance_deg for r in sc.spacecraft.attitude.plan) / 2:
                meta["warnings"].append(f"The wheels lag the pointing plan by up to {err:.1f} deg while on target. Raise the control "
                                        "gains (the editor suggests values), use stronger wheels, or lower the turn rate.")
    per_load = {}
    for ld in sc.spacecraft.loads + ([] if not sc.spacecraft.comms.enabled else [None]):
        name = "transmitter" if ld is None else ld.name
        arr = S.get(f"load:{name}_W")
        if arr is None:
            continue
        per_load[name] = {"on_fraction": round(float(np.mean(arr > 1e-9)), 4),
                          "energy_Wh": round(float(np.trapezoid(arr, t)) / 3600, 3)}
    out["per_load"] = per_load
    if "battery_dead" in S:
        out["hours_without_power"] = round(float(np.sum(dt[S["battery_dead"] > 0.5])) / 3600, 3)
        if out["hours_without_power"] > 0:
            meta["warnings"].append("The battery reached zero, so every load was switched off until charge returned to 5 %. "
                                    "Pointing is still simulated as if the attitude control had power.")
    if "wheel_momentum_fraction" in S:
        out["max_wheel_momentum_fraction"] = round(float(S["wheel_momentum_fraction"].max()), 4)
        if out["max_wheel_momentum_fraction"] >= 0.999:
            meta["warnings"].append("A reaction wheel reached its maximum momentum, so pointing control was lost on that axis "
                                    "for part of the run. Use bigger wheels or plan momentum dumping.")
    if "loads_shed" in S:
        out["load_shed_minutes"] = round(float(np.sum(dt[S["loads_shed"] > 0.5])) / 60, 2)
    if "storage_MB" in S:
        cap = sc.spacecraft.comms.storage_capacity_MB
        gen_mb = float(S["data_generated_MB"][-1])
        dl_mb = float(S["data_downlinked_MB"][-1])
        out.update({
            "data_generated_MB": round(gen_mb, 3),
            "data_downlinked_MB": round(dl_mb, 3),
            "data_lost_MB": round(float(S["data_lost_MB"][-1]), 3),
            "final_storage_MB": round(float(S["storage_MB"][-1]), 3),
            "max_storage_fraction": round(float(S["storage_MB"].max()) / cap, 4),
            "downlink_fraction": round(dl_mb / (gen_mb + sc.spacecraft.comms.initial_storage_MB), 4)
            if gen_mb + sc.spacecraft.comms.initial_storage_MB > 0 else None,
            "downlink_capacity_MB_per_day": round(float(S["downlink_capacity_MB"][-1]) / max(dur / 86400, 1e-9), 3),
            "data_generated_MB_per_day": round(gen_mb / max(dur / 86400, 1e-9), 3),
            # More is made than the contacts can carry. What is on board at the last instant says little: it depends on whether
            # the run ends before or after a contact.
            "data_backlog_growing": bool(gen_mb > float(S["downlink_capacity_MB"][-1])),
        })
        lat = data_latency_hours(t, sc.spacecraft.comms.initial_storage_MB, S["data_generated_MB"], S["data_downlinked_MB"], S["data_lost_MB"])
        if lat:
            out.update(lat)
    if "link_margin_dB" in S:
        mg, rate = S["link_margin_dB"], S["link_rate_kbps"]
        vis = ~np.isnan(mg)
        out["link_closed_fraction_of_contact"] = round(float(np.mean(rate[vis] > 0)), 4) if vis.any() else 0.0
        out["mean_link_rate_kbps"] = round(float(np.mean(rate[vis])), 2) if vis.any() else 0.0
        out["worst_link_margin_dB"] = round(float(np.nanmin(mg)), 2) if vis.any() else None
        out["mean_antenna_off_axis_deg"] = round(float(np.nanmean(S["antenna_off_axis_deg"])), 1) if vis.any() else None
        out["best_link_margin_dB"] = round(float(np.nanmax(mg)), 2) if vis.any() else None
    if "pointing_error_deg" in S:
        pe = S["pointing_error_deg"]
        settle = t > t[0] + min(600.0, 0.2 * dur)
        out["max_pointing_error_deg_after_settle"] = round(float(pe[settle].max()) if settle.any() else float(pe.max()), 4)
    return out
