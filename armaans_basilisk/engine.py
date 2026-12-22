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
from .compiler import R_EARTH, build
from .schema import Scenario

WGS84_A = 6378137.0
WGS84_F = 1 / 298.257223563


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
        "earth_fixed_frame": "IAU_EARTH (pck00010, low precision)",
    }


# ------------------------------------------------------------------------------- runner
def run_scenario(sc: Scenario, *, pointing_error_deg: float = 0.0, rng_seed: int = 0, light: bool = False) -> RunResult:
    """Build, run and post-process. `light=True` skips geometry products not needed for Monte Carlo."""
    from Basilisk.utilities import macros

    t0 = time.perf_counter()
    b = build(sc, pointing_error_deg=pointing_error_deg, rng_seed=rng_seed)
    b.sim.InitializeSimulation()
    b.sim.ConfigureStopTime(b.stop_ns)
    b.sim.ExecuteSimulation()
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
    if rw_W:
        S["wheels_W"] = np.sum(rw_W, axis=0)

    # ---- operations scheduler log (data budget, load shedding)
    sched = rec.get("sched")
    if sched is not None and sched.log["t"]:
        lt = np.asarray(sched.log["t"])
        for key in ("storage_MB", "generated_MB", "downlinked_MB", "lost_MB", "tx_on", "shed"):
            S[{"generated_MB": "data_generated_MB", "downlinked_MB": "data_downlinked_MB",
               "lost_MB": "data_lost_MB", "shed": "loads_shed"}.get(key, key)] = np.interp(t, lt, np.asarray(sched.log[key]))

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
        PN = np.asarray(rec["earth"].J20002Pfix).reshape(n, 3, 3)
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
        has = np.asarray(acc.hasAccess).astype(bool)
        el = np.degrees(np.asarray(acc.elevation))
        az = np.degrees(np.asarray(acc.azimuth))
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
    # ---- station outages (injected failures) make geometric passes unusable
    for p_ in passes:
        p_["kind"] = "station"
        p_["unavailable"] = any(
            f.type == "station_outage" and (not f.target or f.target == p_["station"])
            and f.start_hours * 3600 < p_["los_s"] and (f.end_hours is None or f.end_hours * 3600 > p_["aos_s"])
            for f in sc.failures)

    # ---- imaging-target accesses
    for ti, tg in enumerate(sc.targets):
        acc = rec["target_access"][ti]
        has = np.asarray(acc.hasAccess).astype(bool)
        el = np.degrees(np.asarray(acc.elevation))
        rng = np.asarray(acc.slantRange) / 1e3
        S[f"elevation:{tg.name}_deg"] = el
        for ts, te, cut_s, cut_e in intervals_from_mask(t, has, el, tg.min_elevation_deg):
            sel = (t >= ts) & (t <= te)
            i_max = int(np.flatnonzero(sel)[np.argmax(el[sel])]) if sel.any() else int(np.argmin(np.abs(t - ts)))
            passes.append({
                "station": tg.name, "kind": "target", "unavailable": False,
                "aos_s": ts, "los_s": te, "duration_s": te - ts,
                "aos_utc": (start + timedelta(seconds=ts)).isoformat().replace("+00:00", "Z"),
                "los_utc": (start + timedelta(seconds=te)).isoformat().replace("+00:00", "Z"),
                "max_elevation_deg": float(el[i_max]),
                "max_el_utc": (start + timedelta(seconds=float(t[i_max]))).isoformat().replace("+00:00", "Z"),
                "aos_azimuth_deg": float(np.degrees(np.asarray(acc.azimuth))[np.argmin(np.abs(t - ts))] % 360),
                "min_range_km": float(rng[sel].min()) if sel.any() else float(rng[i_max]),
                "truncated": bool(cut_s or cut_e),
            })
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

    summary = summarize(sc, t, S, passes, eclipses, meta)
    meta["sim_wall_time_s"] = wall
    prov = provenance(sc, wall, seed=rng_seed if pointing_error_deg else None)
    return RunResult(sc.model_dump(mode="json"), start, t, S, passes, eclipses, summary, meta, prov, station_info)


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
    # longest gap without contact at any station
    gaps = []
    if passes:
        merged = []
        for p in sorted(passes, key=lambda p: p["aos_s"]):
            if merged and p["aos_s"] <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], p["los_s"])
            else:
                merged.append([p["aos_s"], p["los_s"]])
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
        "battery_alarm": bool(below.any()),
        "hours_below_alarm": round(float(np.sum(dt[below])) / 3600, 3),
        "battery_full_fraction": round(float(np.mean(soc > 0.999)), 3),
        "orbit_avg_generated_W": round(float(np.mean(gen[sel])), 3),
        "orbit_avg_consumed_W": round(float(np.mean(con[sel])), 3),
        "orbit_avg_margin_W": round(float(np.mean(gen[sel] - con[sel])), 3),
        "peak_generated_W": round(float(gen.max()), 3),
        "energy_generated_Wh": round(float(np.trapezoid(gen, t)) / 3600, 3),
        "energy_consumed_Wh": round(float(np.trapezoid(con, t)) / 3600, 3),
        "eclipse_fraction": round(float(np.mean(S["illumination"] < 0.5)), 4),
        "eclipses": len(eclipses),
        "max_eclipse_minutes": round(max((e["duration_s"] for e in ecl_full), default=0.0) / 60, 2),
        "beta_angle_deg_start": round(float(S["beta_angle_deg"][0]), 2),
        "beta_angle_deg_end": round(float(S["beta_angle_deg"][-1]), 2),
        "altitude_km_min": round(float(S["altitude_km"].min()), 3),
        "altitude_km_max": round(float(S["altitude_km"].max()), 3),
        "altitude_change_km": round(float(S["altitude_km"][-1] - S["altitude_km"][0]), 4),
        "passes_total": len(passes),
        "passes_complete": len(full),
        "contact_minutes_total": round(sum(p["duration_s"] for p in passes) / 60, 2),
        "longest_gap_hours": round(max(gaps) / 3600, 3) if gaps else round(dur / 3600, 3),
        "per_station": per_station,
        "mean_sun_angle_deg": round(float(np.mean(S["pointing_axis_sun_angle_deg"])), 2),
    }
    usable = [p for p in passes if not p.get("unavailable")]
    out["usable_contact_minutes"] = round(sum(p["duration_s"] for p in usable) / 60, 2)
    out["passes_unavailable"] = len(passes) - len(usable)
    if sc.targets:
        out["target_accesses"] = len(targets)
        out["target_access_minutes"] = round(sum(p["duration_s"] for p in targets) / 60, 2)
        out["per_target"] = {tg.name: sum(1 for p in targets if p["station"] == tg.name) for tg in sc.targets}
    per_load = {}
    for ld in sc.spacecraft.loads + ([] if not sc.spacecraft.comms.enabled else [None]):
        name = "transmitter" if ld is None else ld.name
        arr = S.get(f"load:{name}_W")
        if arr is None:
            continue
        per_load[name] = {"on_fraction": round(float(np.mean(arr > 1e-9)), 4),
                          "energy_Wh": round(float(np.trapezoid(arr, t)) / 3600, 3)}
    out["per_load"] = per_load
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
            "downlink_capacity_MB_per_day": round(
                out["usable_contact_minutes"] * 60 * sc.spacecraft.comms.downlink_rate_kbps / 8000.0
                / max(dur / 86400, 1e-9), 3),
            "data_generated_MB_per_day": round(gen_mb / max(dur / 86400, 1e-9), 3),
            "data_backlog_growing": bool(S["storage_MB"][-1] > S["storage_MB"][0] + 0.05 * cap),
        })
    if "pointing_error_deg" in S:
        pe = S["pointing_error_deg"]
        settle = t > t[0] + min(600.0, 0.2 * dur)
        out["max_pointing_error_deg_after_settle"] = round(float(pe[settle].max()) if settle.any() else float(pe.max()), 4)
    return out
