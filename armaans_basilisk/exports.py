"""Result exports: CSV, CZML (Cesium), CCSDS OEM/AEM (KVN), STK .e ephemeris, and plot/3D JSON."""

from __future__ import annotations

import io
import math
from datetime import timedelta

import numpy as np

from .engine import RunResult, dcm_to_quat_xyzw, mrp_to_dcm
from .geodesy import OMEGA_EARTH, eme2000_to_ecef_matrix

SCALAR_ORDER = ["soc", "battery_Wh", "generated_W", "consumed_W", "losses_W", "net_power_W", "wheels_W", "illumination",
                "altitude_km", "beta_angle_deg", "pointing_axis_sun_angle_deg", "pointing_axis_nadir_angle_deg",
                "pointing_error_deg", "body_rate_deg_s", "lat_deg", "lon_deg"]


def scalar_keys(r: RunResult) -> list[str]:
    keys = [k for k in SCALAR_ORDER if k in r.series]
    keys += sorted(k for k, v in r.series.items() if k not in keys and np.ndim(v) == 1)
    return keys


def _iso(r: RunResult, s: float) -> str:
    return (r.start_utc + timedelta(seconds=float(s))).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3]


def to_csv(r: RunResult) -> str:
    keys = scalar_keys(r)
    vec = [("r_eci_km", "x_km,y_km,z_km"), ("v_eci_km_s", "vx_km_s,vy_km_s,vz_km_s"),
           ("q_body_to_eci_xyzw", "q_body_to_eci_x,q_body_to_eci_y,q_body_to_eci_z,q_body_to_eci_w")]  # the same frame as the position
    data = dict(r.series)
    if "sigma_BN" in data:
        data["q_body_to_eci_xyzw"] = dcm_to_quat_xyzw(np.swapaxes(mrp_to_dcm(np.asarray(data["sigma_BN"])), 1, 2))
    vec = [(k, h) for k, h in vec if k in data]
    buf = io.StringIO()
    heads = ['"' + k.replace('"', '""') + '"' if any(c in k for c in ',"\n\r') else k for k in keys]
    buf.write("utc,t_s," + ",".join(heads) + "".join("," + h for _, h in vec) + "\n")
    for i, t in enumerate(r.t):
        row = [_iso(r, t) + "Z", f"{t:.3f}"] + [f"{r.series[k][i]:.9g}" for k in keys]
        for k, _ in vec:
            row += [f"{x:.9g}" for x in data[k][i]]
        buf.write(",".join(row) + "\n")
    return buf.getvalue()


def decimate_idx(n: int, max_points: int) -> np.ndarray:
    if n <= max_points:
        return np.arange(n)
    return np.unique(np.linspace(0, n - 1, max_points).round().astype(int))


def minmax_decimate(t: np.ndarray, y: np.ndarray, max_points: int):
    """Keep the min and max of each bucket so short dips (e.g. battery minima) survive decimation."""
    ok = np.isfinite(y)
    if not ok.all():  # e.g. link margin outside passes
        t, y = t[ok], y[ok]
    n = len(t)
    if n <= max_points:
        return t, y
    buckets = max_points // 2
    edges = np.linspace(0, n, buckets + 1).astype(int)
    ti, yi = [], []
    for a, b in zip(edges[:-1], edges[1:]):
        if b <= a:
            continue
        seg = y[a:b]
        i1, i2 = a + int(np.argmin(seg)), a + int(np.argmax(seg))
        for i in sorted({i1, i2}):
            ti.append(t[i]); yi.append(y[i])
    return np.array(ti), np.array(yi)


def plot_payload(r: RunResult, max_points: int = 3000) -> dict:
    out = {}
    for k in scalar_keys(r):
        tt, yy = minmax_decimate(r.t, np.asarray(r.series[k], float), max_points)
        out[k] = {"t_h": (tt / 3600).round(5).tolist(), "y": np.round(yy, 6).tolist()}
    return out


def _spans(t: np.ndarray, on: np.ndarray) -> list:
    """[[start, end], ...] in seconds. A sample holds until the next one."""
    e = np.flatnonzero(np.diff(np.concatenate([[0], np.asarray(on, int), [0]])))
    end = np.append(t, t[-1])
    return [[round(float(t[a]), 1), round(float(end[z]), 1)] for a, z in zip(e[::2], e[1::2])]


def _grid(r: RunResult, coarse_s: float, fine_s: float) -> np.ndarray:
    """Samples to keep: far apart in quiet times, close together in contacts, and both sides of every switch."""
    t, S = r.t, r.series
    keep = np.zeros(len(t), bool)
    keep[[0, -1]] = True
    keep[np.unique(np.searchsorted(t, np.arange(t[0], t[-1], coarse_s)).clip(0, len(t) - 1))] = True
    fine = np.zeros(len(t), bool)
    fine[np.unique(np.searchsorted(t, np.arange(t[0], t[-1], fine_s)).clip(0, len(t) - 1))] = True
    for p in r.passes:
        keep |= fine & (t >= p["aos_s"] - fine_s) & (t <= p["los_s"] + fine_s)
    if "plan_activity" in S:
        busy = (S["plan_activity"] > 0) | (S["plan_turning"] > 0.5)
        keep |= fine & busy
    for k in ["illumination", "tx_on", "tx_station", "consumed_W", "battery_dead"]:
        if k in S:
            v = np.asarray(S[k], float)
            jump = np.flatnonzero(np.abs(np.diff(v)) > 0.02 * max(1e-9, float(np.ptp(v))))
            if len(jump) < len(t) / 4:
                keep[jump] = keep[jump + 1] = True
    keep[int(np.argmin(S["soc"]))] = True
    for k in ("settled_min_soc_s", "deepest_dip_s"):
        if r.summary.get(k) is not None:
            keep[int(np.argmin(np.abs(t - r.summary[k])))] = True
    return np.flatnonzero(keep)


def viz_payload(r: RunResult, coarse_s: float = 60.0, fine_s: float = 20.0) -> dict:
    """What the globe and the main graphs need, small enough for a web page. Positions are Earth-fixed, in km.

    `t` is the time grid for everything except attitude, which has its own (`tq`): close together only while turning."""
    S, t, sp = r.series, r.t, r.scenario["spacecraft"]
    idx = _grid(r, coarse_s, fine_s)
    turn_deg = 20.0 if sp["attitude"]["mode"] == "tumbling" else 8.0  # a steady tumble is easy to fill in between samples, a slew is not
    # attitude: a new sample whenever it has turned far enough, and at least every coarse step
    q = S["q_body_to_ecef_xyzw"]
    step = 2 * np.degrees(np.arccos(np.clip(np.abs(np.sum(q[1:] * q[:-1], axis=1)), 0, 1)))
    turned, last, qi = 0.0, 0.0, [0]
    for k, a in enumerate(step, start=1):
        turned += float(a)
        if turned >= turn_deg or t[k] - last >= coarse_s:
            qi.append(k)
            turned, last = 0.0, t[k]
    # both ends of every turn, so a turn does not begin early or end late
    edges = np.flatnonzero(np.diff((step > 0.2 * np.median(np.diff(t))).astype(int)) != 0) + 1 if sp["attitude"]["mode"] != "tumbling" else []
    qi = np.unique(np.concatenate([qi, edges, [len(t) - 1]]).astype(int))
    panels, series, which = sp["solar_panels"], [], []
    for p in panels:
        y = [float(f"{v:.3g}") for v in S[f"panel:{p['name']}_W"][idx]]
        if y not in series:
            series.append(y)
        which.append(series.index(y))
    # direction to the Sun in axes that match Earth-fixed ones at t = 0 and do not turn after that
    sun = []
    for k in (0, len(t) - 1):
        v, a = eme2000_to_ecef_matrix(r.start_utc + timedelta(seconds=float(t[k]))) @ S["sun_dir_eci"][k], OMEGA_EARTH * float(t[k])
        sun.append([round(float(x), 5) for x in (math.cos(a) * v[0] - math.sin(a) * v[1], math.sin(a) * v[0] + math.cos(a) * v[1], v[2])])
    sending = []
    if "tx_on" in S:
        # the rate really reached: once the storage is empty, only newly made data is left to send
        sent = np.append(np.diff(np.asarray(S["data_downlinked_MB"], float)) * 8000 / np.diff(t), 0.0)
        on, who = S["tx_on"] > 0.5, np.asarray(S["tx_station"], int)
        change = np.abs(np.diff(sent)) > 0.2 * np.maximum(sent[1:], sent[:-1])
        cut = np.flatnonzero((np.diff(np.where(on, who, -1)) != 0) | (on[1:] & on[:-1] & change)) + 1
        for a, z in zip(np.concatenate([[0], cut]).astype(int), np.concatenate([cut, [len(t)]]).astype(int)):
            if on[a] and who[a] >= 0:
                end, kbps = float(t[min(z, len(t) - 1)]), float(np.mean(sent[a:z]))
                if sending and sending[-1][2] == who[a] and sending[-1][1] == round(float(t[a]), 1) and abs(sending[-1][3] - kbps) <= 0.2 * max(kbps, sending[-1][3]):
                    sending[-1][1] = round(end, 1)
                elif kbps > 0:
                    sending.append([round(float(t[a]), 1), round(end, 1), int(who[a]), float(f"{kbps:.3g}")])
    dead = S["battery_dead"] > 0.5 if "battery_dead" in S else np.zeros(len(t), bool)
    col = lambda k, nd: np.round(np.asarray(S[k], float)[idx], nd).tolist() if k in S else None  # noqa: E731
    sig = lambda k: [float(f"{v:.4g}") for v in np.asarray(S[k], float)[idx]] if k in S else None  # noqa: E731
    return {
        "start_utc": r.start_utc.isoformat().replace("+00:00", "Z"), "duration_s": float(t[-1]),
        "period_s": r.summary["orbit_period_min"] * 60, "omega_earth": OMEGA_EARTH,
        "t": np.round(t[idx], 2).tolist(), "r": np.round(S["r_ecef_m"][idx] / 1e3, 2).ravel().tolist(),
        "tq": np.round(t[qi], 2).tolist(), "q": np.round(q[qi], 4).ravel().tolist(),
        "sun": sun, "soc": col("soc", 4), "made_W": sig("generated_W"), "used_W": sig("consumed_W"), "lost_W": sig("losses_W"),
        "panel_W": series, "panel_series": which, "storage_MB": sig("storage_MB"),
        "generated_MB": sig("data_generated_MB"), "downlinked_MB": sig("data_downlinked_MB"), "lost_MB": sig("data_lost_MB"),
        "dark": _spans(t, S["illumination"] < 0.5), "dead": _spans(t, dead),
        "sending": sending, "loads": [_spans(t, S[f"load:{ld['name']}_W"] > 1e-9) if f"load:{ld['name']}_W" in S else [] for ld in sp["loads"]],
    }


def to_czml(r: RunResult, max_points: int = 5000) -> list:
    idx = decimate_idx(len(r.t), max_points)
    start, end = _iso(r, 0.0) + "Z", _iso(r, r.t[-1]) + "Z"
    interval = f"{start}/{end}"
    name = r.scenario["spacecraft"]["name"]
    pos = []
    for i in idx:
        pos += [round(float(r.t[i]), 3)] + [round(float(x), 2) for x in r.series["r_ecef_m"][i]]
    quat = []
    for i in idx:
        quat += [round(float(r.t[i]), 3)] + [round(float(x), 7) for x in r.series["q_body_to_ecef_xyzw"][i]]
    period = r.summary["orbit_period_min"] * 60
    doc = [{
        "id": "document", "name": r.scenario["name"], "version": "1.0",
        "clock": {"interval": interval, "currentTime": start, "multiplier": 60, "range": "LOOP_STOP", "step": "SYSTEM_CLOCK_MULTIPLIER"},
    }, {
        "id": "spacecraft", "name": name, "availability": interval,
        "description": f"Simulated with Armaan's Basilisk (Basilisk {r.provenance['basilisk_version']})",
        "position": {"epoch": start, "referenceFrame": "FIXED", "interpolationAlgorithm": "LAGRANGE",
                     "interpolationDegree": 5, "cartesian": pos},
        "orientation": {"epoch": start, "interpolationAlgorithm": "LINEAR", "unitQuaternion": quat},
        "point": {"pixelSize": 8, "color": {"rgba": [255, 210, 60, 255]}},
        "label": {"text": name, "font": "12pt sans-serif", "pixelOffset": {"cartesian2": [12, -12]},
                  "fillColor": {"rgba": [255, 255, 255, 255]}},
        "path": {"leadTime": period / 2, "trailTime": period, "width": 1.5, "resolution": 60,
                 "material": {"solidColor": {"color": {"rgba": [255, 210, 60, 200]}}}},
    }]
    for st in r.station_info:
        lat, lon, alt = math.radians(st["lat_deg"]), math.radians(st["lon_deg"]), st["alt_m"]
        doc.append({
            "id": f"station/{st['name']}", "name": st["name"],
            "position": {"cartographicRadians": [lon, lat, alt]},
            "point": {"pixelSize": 7, "color": {"rgba": [80, 200, 255, 255]}},
            "label": {"text": st["name"], "font": "11pt sans-serif", "pixelOffset": {"cartesian2": [10, 10]}},
        })
        ivals = [f"{_iso(r, p['aos_s'])}Z/{_iso(r, p['los_s'])}Z" for p in r.passes
                 if p["station"] == st["name"] and p.get("kind", "station") == "station"]
        if ivals:
            doc.append({
                "id": f"link/{st['name']}", "name": f"{name} - {st['name']} access",
                "availability": ivals,
                "polyline": {"width": 2, "material": {"solidColor": {"color": {"rgba": [80, 255, 120, 255]}}},
                             "positions": {"references": ["spacecraft#position", f"station/{st['name']}#position"]}},
            })
    return doc


def _one_line(s: str) -> str:
    """CCSDS values and comments are single-line printable ASCII."""
    return " ".join(s.encode("ascii", "replace").decode().split()) or "UNNAMED"


def _ccsds_header(kind: str) -> str:
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    vers = "1.0" if kind == "AEM" else "2.0"  # the AEM keywords used here are those of version 1.0
    return f"CCSDS_{kind}_VERS = {vers}\nCREATION_DATE = {now}\nORIGINATOR = ARMAANS_BASILISK\n\n"


def to_oem(r: RunResult) -> str:
    name = _one_line(r.scenario["spacecraft"]["name"])
    out = [_ccsds_header("OEM"), "META_START",
           f"OBJECT_NAME = {name}", f"OBJECT_ID = {name}", "CENTER_NAME = EARTH", "REF_FRAME = EME2000",
           "TIME_SYSTEM = UTC", f"START_TIME = {_iso(r, r.t[0])}", f"STOP_TIME = {_iso(r, r.t[-1])}",
           "META_STOP", "", "COMMENT Generated by Armaan's Basilisk from a Basilisk simulation", ""]
    for i, t in enumerate(r.t):
        x = r.series["r_eci_km"][i]
        v = r.series["v_eci_km_s"][i]
        out.append(f"{_iso(r, t)} {x[0]:.6f} {x[1]:.6f} {x[2]:.6f} {v[0]:.9f} {v[1]:.9f} {v[2]:.9f}")
    return "\n".join(out) + "\n"


def to_aem(r: RunResult) -> str:
    name = _one_line(r.scenario["spacecraft"]["name"])
    s = r.series["sigma_BN"]
    s2 = np.sum(s * s, axis=1)
    b0 = (1 - s2) / (1 + s2)
    bv = 2 * s / (1 + s2)[:, None]
    out = [_ccsds_header("AEM"), "META_START",
           f"OBJECT_NAME = {name}", f"OBJECT_ID = {name}", "CENTER_NAME = EARTH",
           "REF_FRAME_A = EME2000", "REF_FRAME_B = SC_BODY_1", "ATTITUDE_DIR = A2B", "TIME_SYSTEM = UTC",
           f"START_TIME = {_iso(r, r.t[0])}", f"STOP_TIME = {_iso(r, r.t[-1])}",
           "ATTITUDE_TYPE = QUATERNION", "QUATERNION_TYPE = LAST", "META_STOP", "", "DATA_START"]
    for i, t in enumerate(r.t):
        out.append(f"{_iso(r, t)} {bv[i,0]:.10f} {bv[i,1]:.10f} {bv[i,2]:.10f} {b0[i]:.10f}")
    out.append("DATA_STOP")
    return "\n".join(out) + "\n"


def to_stk_e(r: RunResult) -> str:
    ep = r.start_utc.strftime("%d %b %Y %H:%M:%S.%f")[:-3]
    lines = ["stk.v.11.0", "", "BEGIN Ephemeris", f"NumberOfEphemerisPoints {len(r.t)}",
             f"ScenarioEpoch {ep}", "InterpolationMethod Lagrange", "InterpolationOrder 5",
             "CentralBody Earth", "CoordinateSystem J2000", "DistanceUnit Meters", "", "EphemerisTimePosVel", ""]
    for i, t in enumerate(r.t):
        x = r.series["r_eci_km"][i] * 1e3
        v = r.series["v_eci_km_s"][i] * 1e3
        lines.append(f"{t:.3f} {x[0]:.4f} {x[1]:.4f} {x[2]:.4f} {v[0]:.7f} {v[1]:.7f} {v[2]:.7f}")
    lines += ["", "END Ephemeris", ""]
    return "\n".join(lines)
