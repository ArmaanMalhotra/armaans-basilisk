"""Rideshare first-days pack: from a separation state to pass predictions with uncertainty and an ephemeris
with covariance, in the formats launch providers and conjunction-screening services accept.

Why: rideshare customers must publish predicted ephemerides with covariance within 24 h of first contact
(SpaceX Rideshare Payload User's Guide, July 2026, sec. 9.5.7.2) and show beforehand that they can.

How: the nominal trajectory is a Basilisk run. The uncertainty comes from an ensemble of dispersed copies
(position, velocity, drag) flown with a fast J2-J4 + drag propagator; only their *spread* about the ensemble's own
nominal is used. Before you have a GNSS orbit solution the files are for rehearsal, and are labelled so.
"""

from __future__ import annotations

import math
import re
from datetime import datetime, timedelta, timezone
from typing import Optional

import numpy as np
import yaml
from pydantic import Field, field_validator

from .geodesy import OMEGA_EARTH, eme2000_to_ecef_matrix, geodetic_to_ecef
from .lifetime import _ALT_KM, _log_rho_at, f107
from .schema import Scenario, StateVectorOrbit, Vec3, _Model

MU, RE = 3.986004418e14, 6378136.6
ENSEMBLE_STEP_S = 30.0
DECAYED_M = RE + 100e3  # a sample below this has re-entered
MAX_SIGMA_M = 1.0e6  # beyond this the error is no longer a small ellipsoid and a covariance says nothing useful
J2, J3, J4 = 1.08263e-3, -2.5323e-6, -1.6204e-6


class FirstDays(_Model):
    """1-sigma uncertainties of the starting state, in the radial / along-track / cross-track (RTN) frame."""

    duration_days: float = Field(3.0, gt=0.05, le=14)
    sigma_position_rtn_m: Vec3 = Field([200.0, 500.0, 200.0])
    sigma_velocity_rtn_m_s: Vec3 = Field([0.2, 0.2, 0.2], description="Include separation-spring uncertainty here.")
    separation_dv_rtn_m_s: Vec3 = Field([0.0, 0.0, 0.0], description="Add this if the state is the launch vehicle's, "
                                        "not yours.")
    sigma_drag: float = Field(0.3, ge=0, le=2, description="Relative uncertainty of density x drag coefficient x area.")
    samples: int = Field(200, ge=20, le=1000)
    ephemeris_step_s: float = Field(60.0, ge=10, le=600, multiple_of=10)
    object_name: Optional[str] = Field(None, max_length=60)
    object_id: Optional[str] = Field(None, max_length=60, description="International designator, once assigned.")
    from_gnss: bool = Field(False, description="The state and sigmas come from a GNSS orbit solution.")
    seed: int = 1

    @field_validator("sigma_position_rtn_m", "sigma_velocity_rtn_m_s", "separation_dv_rtn_m_s")
    @classmethod
    def _sane(cls, v, info):
        dv = info.field_name == "separation_dv_rtn_m_s"
        top = 1e5 if info.field_name == "sigma_position_rtn_m" else 1000 if dv else 100
        if any(abs(x) > top or (x < 0 and not dv) for x in v):
            raise ValueError(f"each value must be between {-top if dv else 0:g} and {top:g}")
        return v


def _vec3(x) -> list[float]:
    v = [float(a) for a in x]
    if len(v) != 3 or not all(math.isfinite(a) for a in v):
        raise ValueError("expected three finite numbers")
    return v


# ------------------------------------------------------------------------------------- launch-provider state
def parse_opm(text: str, year: int | None = None) -> list[dict]:
    """Separation states from SpaceX's OPM text (Guide appendix E): the post-launch YAML or the pre-launch printout."""
    text = text.replace("\ufeff", "").strip()
    if len(text) > 200_000:
        raise ValueError("That file is too long to be a separation-state report")
    if re.search(r"^\s*deployments\s*:", text, re.M):
        try:
            data = yaml.safe_load(text)
        except yaml.YAMLError as e:
            raise ValueError(f"Could not read the separation-state report: {e}") from e
        out = []
        for d in (data.get("deployments") or []) if isinstance(data, dict) else []:
            try:
                out.append({"name": str(d["name"]), "epoch_utc": _opm_date(str(d["date"])).isoformat(),
                            "position_m": _vec3(d["r_ecef_m"]),
                            "velocity_m_s": _vec3(d["v_ecef_m_per_s"]),
                            "ballistic_coefficient_kg_m2": float(d["ballistic_coef_kg_per_m2"])
                            if d.get("ballistic_coef_kg_per_m2") is not None else None,
                            "note": "State after deployment; includes the separation delta-v."})
            except (KeyError, TypeError, ValueError) as e:
                raise ValueError(f"Deployment '{d.get('name', '?') if isinstance(d, dict) else d}': missing or bad field ({e})") from e
        if not out:
            raise ValueError("The report has no deployments")
        return out

    def vec(label):
        m = re.search(label + r"[^:]*:\s*([^\n]+)", text)
        nums = re.findall(r"[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", m.group(1)) if m else []
        if len(nums) != 3:
            raise ValueError(f"Could not find three numbers after '{label.replace(chr(92), '')}'")
        return [float(x) for x in nums]

    r, v = vec(r"ECEF \(X,Y,Z\) Position"), vec(r"ECEF \(X,Y,Z\) Velocity")
    m = re.search(r"UTC time of current state:\s*(\d+):(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if not m:
        raise ValueError("Could not find 'UTC time of current state'")
    g = re.search(r"generated (\d{4})", text)
    yr = year or (int(g.group(1)) if g else None)
    if yr is None:
        raise ValueError("This report gives a day of year without a year; enter the launch year")
    if not 1 <= int(m[1]) <= 366 or int(m[2]) > 23 or int(m[3]) > 59 or float(m[4]) >= 61:
        raise ValueError(f"'{m[1]}:{m[2]}:{m[3]}:{m[4]}' is not a day of year and time")
    ep = datetime(yr, 1, 1, tzinfo=timezone.utc) + timedelta(days=int(m[1]) - 1, hours=int(m[2]), minutes=int(m[3]),
                                                            seconds=float(m[4]))
    return [{"name": "second stage", "epoch_utc": ep.isoformat(), "position_m": r, "velocity_m_s": v,
             "ballistic_coefficient_kg_m2": None,
             "note": "This is the second stage's state. Add your separation delta-v."}]


def _opm_date(s: str) -> datetime:
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})-[A-Za-z0-9]+-(\d{2})-(\d{2})-(\d{2})(\.\d+)?", s.strip())
    if not m:
        raise ValueError(f"date '{s}' is not YYYY-MM-DD-Day-HH-MM-SS")
    return datetime(*(int(m[i]) for i in range(1, 7)), tzinfo=timezone.utc) + timedelta(seconds=float(m[7] or 0))


# ------------------------------------------------------------------------------------- ensemble propagation
def rtn_axes(r: np.ndarray, v: np.ndarray) -> np.ndarray:
    """(..., 3, 3) with rows R, T, N."""
    R = r / np.linalg.norm(r, axis=-1, keepdims=True)
    N = np.cross(r, v)
    N /= np.linalg.norm(N, axis=-1, keepdims=True)
    return np.stack([R, np.cross(N, R), N], axis=-2)


def _accel(r, v, inv_b, log_rho):
    x, y, z = r[:, 0], r[:, 1], r[:, 2]
    r2 = x * x + y * y + z * z
    rn = np.sqrt(r2)
    s2 = z * z / r2
    k = -MU / (r2 * rn)
    q = RE / rn
    c2, c3, c4 = 1.5 * J2 * q**2, 2.5 * J3 * q**3, 0.625 * J4 * q**4
    zr = z / rn
    fxy = 1 + c2 * (1 - 5 * s2) + c3 * (3 - 7 * s2) * zr - c4 * (3 - 42 * s2 + 63 * s2 * s2)
    fz = 1 + c2 * (3 - 5 * s2) - c4 * (15 - 70 * s2 + 63 * s2 * s2)
    az3 = -c3 * (0.6 * rn - 6 * z * z / rn + 7 * z**4 / (r2 * rn))  # J3 z-term, not proportional to z
    a = np.stack([k * x * fxy, k * y * fxy, k * (z * fz + az3)], axis=1)
    alt = (rn - RE * (1 - s2 / 298.257)) / 1e3
    rho = np.exp(np.interp(alt, _ALT_KM, log_rho))
    vr = v - np.stack([-OMEGA_EARTH * y, OMEGA_EARTH * x, np.zeros_like(x)], axis=1)
    return a - (0.5 * rho * inv_b * np.linalg.norm(vr, axis=1))[:, None] * vr


def propagate(r0, v0, inv_b, log_rho, t_end, step, out_every, on_step=None):
    """RK4 for all samples at once. Returns times and states every `out_every` steps, (m,), (m, n, 3), (m, n, 3), and the time
    each sample re-entered (infinity if it did not). A re-entered sample stays where it was."""
    r, v = r0.copy(), v0.copy()
    n = int(math.ceil(t_end / step - 1e-9))
    ts, rs, vs = [0.0], [r.copy()], [v.copy()]
    down = np.full(len(r), np.inf)
    live = np.arange(len(r))
    if on_step:
        on_step(0.0, r, live)
    for k in range(1, n + 1):
        rl, vl, b = r[live], v[live], inv_b[live]
        a1 = _accel(rl, vl, b, log_rho)
        r2, v2 = rl + step / 2 * vl, vl + step / 2 * a1
        a2 = _accel(r2, v2, b, log_rho)
        r3, v3 = rl + step / 2 * v2, vl + step / 2 * a2
        a3 = _accel(r3, v3, b, log_rho)
        r4, v4 = rl + step * v3, vl + step * a3
        a4 = _accel(r4, v4, b, log_rho)
        r[live] = rl + step / 6 * (vl + 2 * v2 + 2 * v3 + v4)
        v[live] = vl + step / 6 * (a1 + 2 * a2 + 2 * a3 + a4)
        ok = np.linalg.norm(r[live], axis=1) > DECAYED_M
        if not ok.all():
            down[live[~ok]] = k * step
            live = live[ok]
            if not len(live):
                break
        if on_step:
            on_step(k * step, r, live)
        if k % out_every == 0:
            ts.append(k * step)
            rs.append(r.copy())
            vs.append(v.copy())
    return np.array(ts), np.array(rs), np.array(vs), down


class _Crossings:
    """Rise and set times of every sample at every station, by linear interpolation of elevation between steps."""

    def __init__(self, stations, start, n):
        self.start, self.n = start, n
        self.pos = np.array([geodetic_to_ecef(g.lat_deg, g.lon_deg, g.alt_m) for g in stations])
        la, lo = np.radians([g.lat_deg for g in stations]), np.radians([g.lon_deg for g in stations])
        self.up = np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], axis=1)
        self.mask = np.sin(np.radians([g.min_elevation_deg for g in stations]))
        self.prev = None
        self.rise = [[[] for _ in range(n)] for _ in stations]
        self.set = [[[] for _ in range(n)] for _ in stations]
        self._R0, self._t0 = None, None

    def __call__(self, t, r, live):
        if self._R0 is None or t - self._t0 > 3600:
            self._R0, self._t0 = eme2000_to_ecef_matrix(self.start + timedelta(seconds=t)), t
        a = OMEGA_EARTH * (t - self._t0)
        c, s = math.cos(a), math.sin(a)
        re = r @ (np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]]) @ self._R0).T
        rel = re[None] - self.pos[:, None]
        f = np.arcsin(np.einsum("sni,si->sn", rel, self.up) / np.linalg.norm(rel, axis=2)) - np.arcsin(self.mask)[:, None]
        gone = np.ones(self.n, bool)
        gone[live] = False
        f[:, gone] = np.nan
        if self.prev is not None:
            pt, pf = self.prev
            pf = np.where(np.isnan(f), np.nan, pf)
            for si, k in zip(*np.nonzero((pf < 0) != (f < 0))):
                tc = pt + (t - pt) * pf[si, k] / (pf[si, k] - f[si, k])
                (self.rise if f[si, k] >= 0 else self.set)[si][k].append(tc)
        self.prev = (t, f)


def first_days(sc: Scenario, fd: FirstDays) -> dict:
    """Run the nominal in Basilisk and the ensemble alongside. Returns tables plus ephemeris arrays."""
    from .compiler import initial_orbit
    from .engine import run_scenario
    from .licensing import decimal_year

    o = initial_orbit(sc)
    start = o.epoch_override or sc.simulation.start_utc
    r0, v0 = np.array(o.r_N), np.array(o.v_N)
    ax = rtn_axes(r0, v0)
    v0 = v0 + np.array(fd.separation_dv_rtn_m_s) @ ax

    # nominal: gravity and drag only, so attitude, power and faults cannot affect it
    env = sc.environment
    nom = Scenario.model_validate({
        "name": sc.name, "simulation": {"duration_hours": fd.duration_days * 24, "step_s": 10, "output_step_s": 10},
        "environment": {**env.model_dump(), "drag": True},
        "orbit": StateVectorOrbit(epoch_utc=start, frame="EME2000", position_m=r0.tolist(), velocity_m_s=v0.tolist()).model_dump(),
        "spacecraft": {"name": sc.spacecraft.name, "mass_kg": sc.spacecraft.mass_kg, "loads": [{"name": "none", "power_W": 0.0}], "solar_panels": []},
        "ground_stations": [g.model_dump() for g in sc.ground_stations],
    })
    run = run_scenario(nom)

    n = fd.samples + 1  # sample 0 is the undispersed reference
    rng = np.random.default_rng(fd.seed)
    dr = rng.normal(size=(n, 3)) * np.array(fd.sigma_position_rtn_m)
    dv = rng.normal(size=(n, 3)) * np.array(fd.sigma_velocity_rtn_m_s)
    s_ln = math.sqrt(math.log(1 + fd.sigma_drag**2))
    drag = np.exp(rng.normal(size=n) * s_ln - s_ln**2 / 2)
    dr[0], dv[0], drag[0] = 0, 0, 1
    inv_b = env.drag_coefficient * env.drag_area_m2 / sc.spacecraft.mass_kg * drag
    log_rho = _log_rho_at(f107(decimal_year(start), "average"))
    every = math.ceil(fd.ephemeris_step_s / ENSEMBLE_STEP_S)
    step = fd.ephemeris_step_s / every
    cross = _Crossings(sc.ground_stations, start, n) if sc.ground_stations else None
    t_end = fd.duration_days * 86400
    t, rs, vs, down = propagate(r0 + dr @ ax, v0 + dv @ ax, inv_b, log_rho, t_end, step, every, cross)

    # covariance of the spread, in RTN axes of the reference
    A = rtn_axes(rs[:, 0], vs[:, 0])
    d = np.concatenate([np.einsum("mij,mnj->mni", A, rs[:, 1:] - rs[:, :1]),
                        np.einsum("mij,mnj->mni", A, vs[:, 1:] - vs[:, :1])], axis=2)
    cov = np.einsum("mni,mnj->mij", d, d) / (n - 1)  # about the reference, so any bias counts as uncertainty
    wide = np.flatnonzero(np.sqrt(cov[:, 1, 1]) > MAX_SIGMA_M)
    t_wide = float(t[wide[0]]) if len(wide) else math.inf
    good = t < min(t_wide, float(down.min()))
    t, cov = t[good], cov[good]

    idx = np.clip(np.searchsorted(run.t, t - 1e-6), 0, len(run.t) - 1)
    keep = np.abs(run.t[idx] - t) < 1e-3
    eph = {"t": t[keep], "r_km": run.series["r_eci_km"][idx[keep]], "v_km_s": run.series["v_eci_km_s"][idx[keep]],
           "cov": cov[keep] * 1e-6}

    rows = []
    for p in run.passes:
        si = [g.name for g in sc.ground_stations].index(p["station"])
        row = {k: p[k] for k in ("station", "aos_utc", "los_utc", "duration_s", "max_elevation_deg", "truncated")}
        for key, ev, nominal in (("aos", cross.rise[si], p["aos_s"]), ("los", cross.set[si], p["los_s"])):
            ref = min(ev[0], key=lambda x: abs(x - nominal), default=None)
            if ref is None or abs(ref - nominal) > 300:
                row[f"{key}_early_s"] = row[f"{key}_late_s"] = None
                continue
            got = [min(e, key=lambda x: abs(x - ref)) - ref for e in ev[1:] if e]
            got = [g for g in got if abs(g) < 2400]
            row[f"{key}_early_s"], row[f"{key}_late_s"] = (round(float(x), 1) for x in np.percentile(got, [2.5, 97.5])) if got else (None, None)
            if key == "aos":
                row["seen_by_fraction"] = round(len(got) / (n - 1), 3)
        rows.append(row)
    sig = np.sqrt(np.einsum("mii->mi", cov))
    warn = [w for w in run.meta["warnings"] if "re-entered" in w]
    if len(t) and not good.all():
        gone = int(np.isfinite(down).sum())
        warn.append(f"The ephemeris and covariance stop {t[-1] / 3600:.1f} h after the start instead of {t_end / 3600:.0f} h: "
                    + ("the along-track uncertainty passes 1,000 km, so a covariance no longer describes it" if t_wide <= down.min() else
                       "some of the possible orbits have re-entered") + f". {gone / n:.0%} of them re-enter within the period.")
    if env.gravity != "spherical_harmonics":
        warn.append("The nominal orbit uses " + env.gravity + " gravity. Choose spherical harmonics (degree 20 or more) before "
                    "sending a file to anyone: the difference reaches kilometres within days.")
    if not fd.from_gnss:
        warn.append("Rehearsal file. A real upload must be based on a GNSS orbit solution, with sigmas from that solution.")
    if t_end >= 21 * 86400:
        warn.append("Screening services reject spans of 21 days or more.")
    return {"start_utc": start.isoformat(), "passes": rows, "warnings": warn, "ephemeris": eph,
            "name": _one_line(fd.object_name or sc.spacecraft.name),
            "object_id": _one_line(fd.object_id or "UNKNOWN"), "from_gnss": fd.from_gnss,
            "growth": {"t_h": (t / 3600).round(3).tolist(), "sigma_radial_km": (sig[:, 0] / 1e3).round(4).tolist(),
                       "sigma_along_km": (sig[:, 1] / 1e3).round(4).tolist(), "sigma_cross_km": (sig[:, 2] / 1e3).round(4).tolist()}}


# --------------------------------------------------------------------------------------------- file formats
def _one_line(s: str) -> str:
    return " ".join("".join(c if c.isprintable() else " " for c in s).split()) or "UNKNOWN"


def _lower(c) -> list[float]:
    return [c[i, j] for i in range(6) for j in range(i + 1)]


def to_oem_cov(res: dict) -> str:
    """CCSDS OEM 2.0 (KVN), EME2000 states with an RTN covariance for every state."""
    e, start = res["ephemeris"], datetime.fromisoformat(res["start_utc"])
    iso = [(start + timedelta(seconds=float(x))).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] for x in e["t"]]
    kind = "Based on a GNSS orbit solution supplied by the user" if res["from_gnss"] else "REHEARSAL - not based on a GNSS orbit solution"
    out = ["CCSDS_OEM_VERS = 2.0", f"CREATION_DATE = {datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%S}",
           "ORIGINATOR = ARMAANS_BASILISK", "", "META_START", f"OBJECT_NAME = {res['name']}", f"OBJECT_ID = {res['object_id']}",
           "CENTER_NAME = EARTH", "REF_FRAME = EME2000", "TIME_SYSTEM = UTC", f"START_TIME = {iso[0]}", f"STOP_TIME = {iso[-1]}",
           "META_STOP", "", f"COMMENT {kind}", ""]
    for s, r, v in zip(iso, e["r_km"], e["v_km_s"]):
        out.append(s + "".join(f" {x:.6f}" for x in r) + "".join(f" {x:.9f}" for x in v))
    out += ["", "COVARIANCE_START"]
    for s, c in zip(iso, e["cov"]):
        out += [f"EPOCH = {s}", "COV_REF_FRAME = RTN"]
        out += [" ".join(f"{c[i, j]:.12e}" for j in range(i + 1)) for i in range(6)]
    out += ["COVARIANCE_STOP"]
    return "\n".join(out) + "\n"


def to_modified_itc(res: dict) -> str:
    """Modified ITC: three free header lines, the covariance frame, then a state line and 3 covariance lines each."""
    e, start = res["ephemeris"], datetime.fromisoformat(res["start_utc"])
    kind = "GNSS-based" if res["from_gnss"] else "REHEARSAL"
    out = [f"created:{datetime.now(timezone.utc):%Y-%m-%d %H:%M:%S} UTC object:{res['name']} {kind}",
           f"ephemeris_start:{start:%Y-%m-%d %H:%M:%S} UTC step_size:{e['t'][1] - e['t'][0]:.0f}",
           "ephemeris_source:armaans-basilisk frame:EME2000", "UVW"]
    for x, r, v, c in zip(e["t"], e["r_km"], e["v_km_s"], e["cov"]):
        ts = start + timedelta(seconds=float(x))
        out.append(ts.strftime("%Y%j%H%M%S.%f")[:-3] + "".join(f" {q:.10f}" for q in r) + "".join(f" {q:.10f}" for q in v))
        low = _lower(c)
        out += [" ".join(f"{q:.10e}" for q in low[k:k + 7]) for k in (0, 7, 14)]
    return "\n".join(out) + "\n"
