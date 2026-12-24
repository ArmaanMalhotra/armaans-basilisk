"""Result exports: CSV, CZML (Cesium), CCSDS OEM/AEM (KVN), STK .e ephemeris, and plot/3D JSON."""

from __future__ import annotations

import io
import math
from datetime import timedelta

import numpy as np

from .engine import RunResult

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
           ("q_body_to_ecef_xyzw", "qx,qy,qz,qw")]
    vec = [(k, h) for k, h in vec if k in r.series]
    buf = io.StringIO()
    heads = ['"' + k.replace('"', '""') + '"' if any(c in k for c in ',"\n\r') else k for k in keys]
    buf.write("utc,t_s," + ",".join(heads) + "".join("," + h for _, h in vec) + "\n")
    for i, t in enumerate(r.t):
        row = [_iso(r, t) + "Z", f"{t:.3f}"] + [f"{r.series[k][i]:.9g}" for k in keys]
        for k, _ in vec:
            row += [f"{x:.9g}" for x in r.series[k][i]]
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


def viz_payload(r: RunResult, max_points: int = 4000) -> dict:
    """Data for the Cesium viewer: ECEF positions (m) and body->ECEF quaternions at decimated times."""
    idx = decimate_idx(len(r.t), max_points)
    pos = r.series["r_ecef_m"][idx]
    q = r.series["q_body_to_ecef_xyzw"][idx]
    att = r.scenario["spacecraft"]["attitude"]
    return {
        "start_utc": r.start_utc.isoformat().replace("+00:00", "Z"),
        "t_s": r.t[idx].round(3).tolist(),
        "ecef_m": np.round(pos, 1).tolist(),
        "q_xyzw": np.round(q, 7).tolist(),
        "illumination": np.round(r.series["illumination"][idx], 3).tolist(),
        "soc": np.round(r.series["soc"][idx], 4).tolist(),
        "stations": r.station_info,
        "targets": r.scenario.get("targets", []),
        "passes": r.passes,
        "eclipses": r.eclipses,
        "pointing_axis_body": att["pointing_axis_body"],
        "panels": r.scenario["spacecraft"]["solar_panels"],
        "form_factor": r.scenario["spacecraft"]["form_factor"],
        "name": r.scenario["spacecraft"]["name"],
        "period_s": r.summary["orbit_period_min"] * 60,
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
