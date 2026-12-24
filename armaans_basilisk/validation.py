"""Validation suite: is what Armaan's Basilisk shows trustworthy?

Three layers:
  1. Translation - our scenario compiler reproduces a hand-written reference Basilisk script.
  2. Physics vs independent answers - analytic two-body / J2 theory, and Skyfield (an independent
     astronomy library with its own JPL ephemeris and WGS84 Earth) for the Sun, eclipses and passes.
  3. Internal consistency - energy balance, pointing laws and turns, load switching, Monte Carlo repeatability,
     export round trips.

`run_all()` writes armaans_basilisk/validation_report.json (shown in the app) and validation/REPORT.md.
"""

from __future__ import annotations

import json
import math
import os
import time
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import yaml

from . import __version__
from .compiler import MU_EARTH, R_EARTH
from .engine import run_scenario
from .geodesy import geodetic_to_ecef
from .schema import Scenario

PKG = Path(__file__).parent
CACHE = Path(os.environ.get("ARMAANS_BASILISK_CACHE", Path.home() / "Library" / "Caches" / "armaans_basilisk"))


def _sc(**over) -> Scenario:
    base = {
        "name": "validation",
        "simulation": {"start_utc": "2027-03-21T00:00:00Z", "duration_hours": 24, "step_s": 10},
        "environment": {"gravity": "point_mass", "sun_gravity": False, "moon_gravity": False},
        "orbit": {"type": "keplerian", "altitude_km": 550, "inclination_deg": 97.6, "raan_deg": 30},
        "spacecraft": {"attitude": {"mode": "sun_pointing"}},
        "ground_stations": [],
    }
    for k, v in over.items():
        if k != "orbit" and isinstance(v, dict) and isinstance(base.get(k), dict):
            base[k] = {**base[k], **v}
        else:
            base[k] = v
    return Scenario.model_validate(base)


def _check(cid, title, category, passed, result, tolerance, method):
    return {"id": cid, "title": title, "category": category, "passed": bool(passed), "result": result,
            "tolerance": tolerance, "method": method}


# ----------------------------------------------------------------------------- layer 1
def check_translation_power_demo(quick=False):
    """Re-create Basilisk's own examples/scenarioPowerDemo.py by hand and compare with our compiler."""
    from Basilisk.simulation import eclipse, simpleBattery, simplePowerSink, simpleSolarPanel, spacecraft
    from Basilisk.utilities import SimulationBaseClass, macros, orbitalMotion, simIncludeGravBody

    epoch = "2021 MAY 04 07:47:48.965 (UTC)"
    a = R_EARTH + 400e3
    P = 2 * math.pi * math.sqrt(a**3 / MU_EARTH)

    # --- reference: written directly against the Basilisk API, mirroring scenarioPowerDemo.py (ISC, AVS Lab)
    sim = SimulationBaseClass.SimBaseClass()
    proc = sim.CreateNewProcess("p")
    proc.addTask(sim.CreateNewTask("t", macros.sec2nano(1.0)))
    sc = spacecraft.Spacecraft()
    sc.ModelTag = "bsk-Sat"
    gf = simIncludeGravBody.gravBodyFactory()
    earth = gf.createEarth()
    earth.isCentralBody = True
    gf.createSun()
    gf.addBodiesTo(sc)
    spice = gf.createSpiceInterface(time=epoch)
    spice.zeroBase = "Earth"
    sim.AddModelToTask("t", spice, -1)
    oe = orbitalMotion.ClassicElements()
    oe.a, oe.e, oe.i, oe.Omega, oe.omega, oe.f = a, 0.0, 0.0, 0.0, 0.0, math.radians(75.0)
    rN, vN = orbitalMotion.elem2rv(earth.mu, oe)
    sc.hub.r_CN_NInit, sc.hub.v_CN_NInit = rN, vN
    sc.hub.sigma_BNInit = [[0.1], [0.2], [-0.3]]
    sc.hub.omega_BN_BInit = [[0.001], [-0.001], [0.001]]
    sim.AddModelToTask("t", sc)
    ecl = eclipse.Eclipse()
    ecl.addSpacecraftToModel(sc.scStateOutMsg)
    ecl.addPlanetToModel(spice.planetStateOutMsgs[0])
    ecl.sunInMsg.subscribeTo(spice.planetStateOutMsgs[1])
    sim.AddModelToTask("t", ecl)
    sp = simpleSolarPanel.SimpleSolarPanel()
    sp.stateInMsg.subscribeTo(sc.scStateOutMsg)
    sp.sunEclipseInMsg.subscribeTo(ecl.eclipseOutMsgs[0])
    sp.sunInMsg.subscribeTo(spice.planetStateOutMsgs[1])
    sp.setPanelParameters([1, 0, 0], 0.2 * 0.3, 0.20)
    sim.AddModelToTask("t", sp)
    sink = simplePowerSink.SimplePowerSink()
    sink.nodePowerOut = -3.0
    sim.AddModelToTask("t", sink)
    bat = simpleBattery.SimpleBattery()
    bat.storageCapacity = 10.0 * 3600.0
    bat.storedCharge_Init = 10.0 * 3600.0
    bat.addPowerNodeToModel(sp.nodePowerOutMsg)
    bat.addPowerNodeToModel(sink.nodePowerOutMsg)
    sim.AddModelToTask("t", bat)
    spLog, bLog, scLog = sp.nodePowerOutMsg.recorder(), bat.batPowerOutMsg.recorder(), sc.scStateOutMsg.recorder()
    for r in (spLog, bLog, scLog):
        sim.AddModelToTask("t", r)
    sim.InitializeSimulation()
    sim.ConfigureStopTime(macros.sec2nano(P))
    sim.ExecuteSimulation()
    ref_p, ref_b, ref_r = np.asarray(spLog.netPower), np.asarray(bLog.storageLevel), np.asarray(scLog.r_BN_N)

    # --- ours: the equivalent scenario file
    ours = Scenario.model_validate({
        "simulation": {"start_utc": "2021-05-04T07:47:48.965Z", "duration_hours": P / 3600, "step_s": 1.0,
                       "output_step_s": 1.0},
        "environment": {"gravity": "point_mass", "sun_gravity": True, "moon_gravity": False},
        "orbit": {"type": "keplerian", "semi_major_axis_km": a / 1e3, "eccentricity": 0, "inclination_deg": 0,
                  "raan_deg": 0, "arg_perigee_deg": 0, "true_anomaly_deg": 75},
        "spacecraft": {"mass_kg": 100.0, "inertia_kg_m2": [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
                       "attitude": {"mode": "tumbling", "tumble_rate_deg_s": [math.degrees(0.001), -math.degrees(0.001), math.degrees(0.001)]},
                       "solar_panels": [{"name": "p", "normal_body": [1, 0, 0], "area_m2": 0.06, "efficiency": 0.2}],
                       "loads": [{"name": "sink", "power_W": 3.0}],
                       "battery": {"capacity_Wh": 10.0, "initial_soc": 1.0}},
        "ground_stations": [],
    })
    # the reference starts at sigma=[0.1,0.2,-0.3]; patch the same initial attitude into our build
    from . import compiler

    b = compiler.build(ours)
    scObj = next(k for k in b.keep if type(k).__name__ == "Spacecraft")
    scObj.hub.sigma_BNInit = [[0.1], [0.2], [-0.3]]
    # reference used the default hub mass/inertia (identity-ish); match them exactly
    scObj.hub.mHub = sc.hub.mHub
    scObj.hub.IHubPntBc_B = sc.hub.IHubPntBc_B
    b.sim.InitializeSimulation()
    b.sim.ConfigureStopTime(b.stop_ns)
    b.sim.ExecuteSimulation()
    our_p = np.asarray(b.recorders["panels"][0].netPower)
    our_b = np.asarray(b.recorders["battery"].storageLevel)
    our_r = np.asarray(b.recorders["sc"].r_BN_N)
    n = min(len(ref_p), len(our_p))
    dp = float(np.max(np.abs(ref_p[:n] - our_p[:n])))
    db = float(np.max(np.abs(ref_b[:n] - our_b[:n]))) / 3600
    dr = float(np.max(np.linalg.norm(ref_r[:n] - our_r[:n], axis=1)))
    ok = dp < 1e-3 and db < 1e-4 and dr < 1e-3
    return _check("translation_power_demo", "Scenario compiler reproduces Basilisk's scenarioPowerDemo", "translation", ok,
                  f"max |panel power diff| = {dp:.2e} W, |battery diff| = {db:.2e} Wh, |position diff| = {dr:.2e} m over {n} samples",
                  "power < 1e-3 W, battery < 1e-4 Wh, position < 1 mm",
                  "Hand-written copy of Basilisk's examples/scenarioPowerDemo.py vs the same mission written as a scenario file.")


# ----------------------------------------------------------------------------- layer 2
def kepler_propagate(r0, v0, dt, mu=MU_EARTH):
    """Universal-variable-free elliptic propagation via classical elements (e < 1)."""
    r0, v0 = np.asarray(r0, float), np.asarray(v0, float)
    r = np.linalg.norm(r0)
    v2 = v0 @ v0
    a = 1 / (2 / r - v2 / mu)
    h = np.cross(r0, v0)
    evec = np.cross(v0, h) / mu - r0 / r
    e = np.linalg.norm(evec)
    p_hat = evec / e
    q_hat = np.cross(h / np.linalg.norm(h), p_hat)
    cosf = p_hat @ r0 / r
    sinf = q_hat @ r0 / r
    f0 = math.atan2(sinf, cosf)
    E0 = 2 * math.atan2(math.sqrt(1 - e) * math.sin(f0 / 2), math.sqrt(1 + e) * math.cos(f0 / 2))
    M = E0 - e * math.sin(E0) + math.sqrt(mu / a**3) * dt
    E = M
    for _ in range(50):
        E -= (E - e * math.sin(E) - M) / (1 - e * math.cos(E))
    f = 2 * math.atan2(math.sqrt(1 + e) * math.sin(E / 2), math.sqrt(1 - e) * math.cos(E / 2))
    rr = a * (1 - e * math.cos(E))
    return rr * (math.cos(f) * p_hat + math.sin(f) * q_hat)


def check_two_body(quick=False):
    hours = 6 if quick else 24
    sc = _sc(simulation={"duration_hours": hours, "step_s": 2},
             orbit={"type": "keplerian", "semi_major_axis_km": 10000, "eccentricity": 0.1, "inclination_deg": 33.3,
                    "raan_deg": 48.2, "arg_perigee_deg": 347.8, "true_anomaly_deg": 85.3, "altitude_km": None})
    r = run_scenario(sc)
    rN = r.series["r_eci_km"] * 1e3
    vN = r.series["v_eci_km_s"] * 1e3
    rk = kepler_propagate(rN[0], vN[0], r.t[-1] - r.t[0])
    err = float(np.linalg.norm(rk - rN[-1]))
    eps = 0.5 * np.sum(vN**2, axis=1) - MU_EARTH / np.linalg.norm(rN, axis=1)
    drift = float(np.max(np.abs(eps - eps[0]) / abs(eps[0])))
    return [
        _check("two_body_vs_kepler", f"Two-body orbit vs analytic Kepler solution ({hours} h, e=0.1)", "orbit",
               err < hours / 4, f"final position error {err:.3e} m (RK4, 2 s step)", f"< {hours / 4:.1f} m (0.25 m per simulated hour)",
               "Point-mass gravity run compared with Kepler's equation solved analytically from the same initial state."),
        _check("two_body_energy", "Two-body specific energy conserved", "orbit", drift < 1e-8,
               f"max relative energy drift {drift:.2e}", "< 1e-8", "Specific orbital energy along the trajectory."),
    ]


def _raan(r, v):
    h = np.cross(r, v)
    return np.degrees(np.arctan2(h[:, 0], -h[:, 1]))


def check_j2(quick=False):
    days = 3 if quick else 10
    out = []
    for cid, title, orbit in [
        ("j2_raan_drift", "J2 nodal regression vs analytic secular rate (i=60 deg)",
         {"type": "keplerian", "altitude_km": 700, "inclination_deg": 60, "raan_deg": 10}),
        ("sun_sync_raan", "Sun-synchronous orbit precesses ~0.9856 deg/day",
         {"type": "sun_synchronous", "altitude_km": 550, "ltan_hours": 10.5}),
    ]:
        sc = _sc(simulation={"duration_hours": 24 * days, "step_s": 30},
                 environment={"gravity": "j2"}, orbit=orbit)
        r = run_scenario(sc)
        rN, vN = r.series["r_eci_km"], r.series["v_eci_km_s"]
        om = np.unwrap(np.radians(_raan(rN, vN)))
        P = r.summary["orbit_period_min"] * 60
        w = r.t <= P
        w2 = r.t >= r.t[-1] - P
        rate = float(np.degrees(np.mean(om[w2]) - np.mean(om[w])) / ((np.mean(r.t[w2]) - np.mean(r.t[w])) / 86400))
        if cid == "j2_raan_drift":
            a = R_EARTH + 700e3
            n = math.sqrt(MU_EARTH / a**3)
            J2 = 1.0826359e-3  # GGM03S C20 -> J2
            expected = math.degrees(-1.5 * n * J2 * (R_EARTH / a) ** 2 * math.cos(math.radians(60))) * 86400
        else:
            expected = 360 / 365.2422
        rel = abs(rate - expected) / abs(expected)
        out.append(_check(cid, title, "orbit", rel < 0.02,
                          f"simulated {rate:.5f} deg/day vs expected {expected:.5f} deg/day ({rel*100:.2f}% difference)",
                          "< 2%", f"{days}-day J2 run; node rate from orbit-averaged RAAN at start and end vs first-order secular theory."))
    return out


def _skyfield():
    from skyfield.api import Loader

    CACHE.mkdir(parents=True, exist_ok=True)
    load = Loader(str(CACHE), verbose=False)
    return load, load.timescale(builtin=True), load("de421.bsp")


def check_eclipse(quick=False):
    hours = 6 if quick else 24
    sc = _sc(simulation={"duration_hours": hours, "step_s": 1, "output_step_s": 1},
             environment={"gravity": "j2", "sun_gravity": True, "moon_gravity": True},
             orbit={"type": "keplerian", "altitude_km": 500, "inclination_deg": 51.6, "raan_deg": 80})
    r = run_scenario(sc)
    load, ts, eph = _skyfield()
    times = [r.start_utc + timedelta(seconds=float(x)) for x in r.t]
    t = ts.from_datetimes(times)
    sun = (eph["sun"] - eph["earth"]).at(t).position.m.T  # GCRS-aligned, Earth-centred
    rs = r.series["r_eci_km"] * 1e3
    # independent conical shadow (Earth sphere of radius R_EARTH): fraction of the solar disc visible
    R_SUN = 695700e3
    d_sun = sun - rs
    ds = np.linalg.norm(d_sun, axis=1)
    de = np.linalg.norm(rs, axis=1)
    a_s = np.arcsin(R_SUN / ds)  # apparent radii
    a_e = np.arcsin(R_EARTH / de)
    sep = np.arccos(np.clip(np.sum(d_sun * (-rs), axis=1) / (ds * de), -1, 1))
    vis = np.ones(len(rs))
    for i in range(len(rs)):
        s_, e_, c = a_s[i], a_e[i], sep[i]
        if c >= s_ + e_:
            continue
        if c <= e_ - s_:
            vis[i] = 0.0
            continue
        # area of overlap of two circles (small-angle planar approximation)
        x = (c * c + s_ * s_ - e_ * e_) / (2 * c)
        y = math.sqrt(max(s_ * s_ - x * x, 0))
        A = s_ * s_ * math.acos(np.clip(x / s_, -1, 1)) + e_ * e_ * math.acos(np.clip((c - x) / e_, -1, 1)) - c * y
        vis[i] = 1 - A / (math.pi * s_ * s_)
    from .engine import intervals_from_mask

    ind = intervals_from_mask(r.t, vis < 0.5, -vis, -0.5)
    bsk = [(e["start_s"], e["end_s"]) for e in r.eclipses]
    diffs = []
    for s0, e0, *_ in ind:
        best = min(bsk, key=lambda b: abs(b[0] - s0), default=None)
        if best is None:
            continue
        diffs += [abs(best[0] - s0), abs(best[1] - e0)]
    worst = max(diffs) if diffs else float("inf")
    vis_diff = float(np.max(np.abs(vis - r.series["illumination"])))
    ok = len(ind) == len(bsk) and worst < 5.0
    return _check("eclipse_vs_independent", f"Eclipse entry/exit vs independent shadow model + Skyfield Sun ({hours} h)",
                  "eclipse", ok,
                  f"{len(bsk)} Basilisk eclipses vs {len(ind)} independent; worst entry/exit difference {worst:.2f} s; "
                  f"max illumination-fraction difference {vis_diff:.3f}",
                  "same count, edges within 5 s",
                  "Independent conical shadow geometry using Skyfield's JPL DE421 Sun position (Basilisk uses DE430 + its own eclipse module).")


PASS_SITES = [("Chicago", 41.789, -87.6, 180, 10), ("Svalbard", 78.23, 15.39, 450, 5), ("Quito", -0.2, -78.5, 2850, 5),
              ("Punta Arenas", -52.9, -70.9, 30, 5), ("Hawaii", 19.8, 204.5, 0, 10), ("South Pole", -90.0, 0.0, 2800, 5)]


def check_passes(quick=False):
    """Pass tables and ground track at the app's default 10 s step, against Skyfield's ITRF Earth and WGS84 sites."""
    from skyfield.framelib import itrs

    from .engine import intervals_from_mask

    hours = 24 if quick else 48
    sc = _sc(simulation={"duration_hours": hours, "step_s": 10, "output_step_s": 10}, environment={"gravity": "j2"},
             orbit={"type": "sun_synchronous", "altitude_km": 550, "ltan_hours": 10.5},
             ground_stations=[{"name": n, "lat_deg": la, "lon_deg": lo, "alt_m": h, "min_elevation_deg": m}
                              for n, la, lo, h, m in PASS_SITES])
    r = run_scenario(sc)
    load, ts, _ = _skyfield()
    t = ts.from_datetimes([r.start_utc + timedelta(seconds=float(x)) for x in r.t])
    r_itrs = np.einsum("ijn,nj->ni", itrs.rotation_at(t), r.series["r_eci_km"] * 1e3)
    track = float(np.max(np.linalg.norm(r_itrs - r.series["r_ecef_m"], axis=1)))
    edge, maxel, n_ours, n_ref = [], [], 0, 0
    for name, la, lo, h, mask in PASS_SITES:
        a, o = math.radians(la), math.radians(lo)
        up = np.array([math.cos(a) * math.cos(o), math.cos(a) * math.sin(o), math.sin(a)])
        rel = r_itrs - geodetic_to_ecef(la, lo, h)
        el = np.degrees(np.arcsin(rel @ up / np.linalg.norm(rel, axis=1)))
        ref = [(s, e) for s, e, cs, ce in intervals_from_mask(r.t, el >= mask, el, mask) if not (cs or ce)]
        ours = [p for p in r.passes if p["station"] == name and not p["truncated"]]
        n_ours, n_ref = n_ours + len(ours), n_ref + len(ref)
        for s0, e0 in ref:
            best = min(ours, key=lambda p: abs(p["aos_s"] - s0), default=None)
            if best is None or abs(best["aos_s"] - s0) > 300:
                edge.append(float("inf"))
                continue
            edge += [abs(best["aos_s"] - s0), abs(best["los_s"] - e0)]
            maxel.append(abs(best["max_elevation_deg"] - float(el[(r.t >= s0) & (r.t <= e0)].max())))
    we, wm = max(edge, default=float("inf")), max(maxel, default=float("inf"))
    ok = n_ours == n_ref and n_ref > 0 and we < 1.0 and wm < 0.1 and track < 1000
    return _check("passes_vs_skyfield", f"Ground track and passes vs Skyfield/WGS84 ({hours} h, 6 sites from equator to pole)",
                  "passes", ok, f"{n_ours} passes vs {n_ref} independent; worst AOS/LOS difference {we:.2f} s; worst "
                  f"max-elevation difference {wm:.3f} deg; worst ground-track error {track:.0f} m",
                  "same pass count, AOS/LOS within 1 s, max elevation within 0.1 deg, ground track within 1 km",
                  "Same inertial trajectory seen from Skyfield's ITRF Earth rotation and WGS84 sites, vs Basilisk "
                  "groundLocation with this app's WGS84 and Earth-rotation corrections, at the default 10 s step.")


def check_solar_panel(quick=False):
    sc = _sc(simulation={"duration_hours": 6 if quick else 24, "step_s": 10},
             environment={"gravity": "j2", "sun_gravity": True},
             spacecraft={"attitude": {"mode": "sun_pointing", "pointing_axis_body": [0, 0, 1]},
                         "solar_panels": [{"name": "p", "normal_body": [0, 0, 1], "area_m2": 0.1, "efficiency": 0.3}],
                         "loads": [{"name": "l", "power_W": 1.0}]})
    r = run_scenario(sc)
    load, ts, eph = _skyfield()
    t = ts.from_datetimes([r.start_utc + timedelta(seconds=float(x)) for x in r.t])
    sun = (eph["sun"] - eph["earth"]).at(t).position.m.T
    d = np.linalg.norm(sun - r.series["r_eci_km"] * 1e3, axis=1)
    expected = 1361.0 * (149597870693.0 / d) ** 2 * 0.1 * 0.3 * r.series["illumination"]
    sunlit = (r.series["illumination"] > 0.999) & (r.t > r.t[0])
    rel = float(np.max(np.abs(r.series["generated_W"][sunlit] - expected[sunlit]) / expected[sunlit]))
    return _check("solar_panel_analytic", "Sun-pointed panel power vs analytic flux x area x efficiency", "power", rel < 1e-3,
                  f"max relative difference in full sun {rel:.2e}", "< 0.1%",
                  "P = 1361 W/m^2 x (1 AU / d)^2 x A x eta with d from Skyfield's ephemeris.")


def check_battery_balance(quick=False):
    sc = Scenario.model_validate(__import__("yaml").safe_load((PKG / "examples" / "04_tumbling_safe_mode.yaml").read_text()))
    sc = sc.model_copy(update={"simulation": sc.simulation.model_copy(update={"duration_hours": 6 if quick else 24,
                                                                              "output_step_s": 2})})
    r = run_scenario(sc)
    cap = sc.spacecraft.battery.capacity_Wh
    e = sc.spacecraft.battery.initial_soc * cap
    net = r.series["generated_W"] - r.series["consumed_W"]
    stored = [e]
    for i in range(1, len(r.t)):
        e = min(cap, max(0.0, e + net[i - 1] * (r.t[i] - r.t[i - 1]) / 3600))
        stored.append(e)
    diff = float(np.max(np.abs(np.array(stored) - r.series["battery_Wh"])))
    return _check("battery_energy_balance", "Battery charge equals integrated net power (with capacity limits)", "power",
                  diff < 0.02 * cap * 0 + 0.05, f"max difference {diff:.4f} Wh (capacity {cap} Wh)", "< 0.05 Wh",
                  "Independent Euler integration of (generated - consumed) power, clamped to [0, capacity].")


def check_power_losses(quick=False):
    """Charge with conversion losses vs an independent step-by-step energy account."""
    from .schema import TEXTBOOK_LOSSES

    e = TEXTBOOK_LOSSES
    r = run_scenario(_sc(simulation={"duration_hours": 6 if quick else 24, "step_s": 5, "output_step_s": 5},
                         spacecraft={"attitude": {"mode": "sun_pointing", "pointing_axis_body": [0, 0, 1]},
                                     "solar_panels": [{"name": "p", "normal_body": [0, 0, 1], "area_m2": 0.03, "efficiency": 0.28}],
                                     "loads": [{"name": "bus", "power_W": 5.0}],
                                     "battery": {"capacity_Wh": 200, "initial_soc": 0.5}, "power_losses": e}))
    # by hand: sunlit energy goes to the loads first, the rest to the battery; in shadow the battery carries the loads
    _, ts, eph = _skyfield()
    t = ts.from_datetimes([r.start_utc + timedelta(seconds=float(x)) for x in r.t])
    d = np.linalg.norm((eph["sun"] - eph["earth"]).at(t).position.m.T, axis=1)
    sun_W = 1361.0 * (149597870693.0 / d) ** 2 * 0.03 * 0.28 * r.series["illumination"] * e["array_to_bus"]
    surplus = np.clip(sun_W - 5.0, 0, None)
    short = np.clip(5.0 - sun_W, 0, None)
    wh = 100 + np.concatenate([[0], np.cumsum((surplus * e["battery_charge"] - short / e["battery_discharge"])[:-1] * np.diff(r.t))]) / 3600
    diff = float(np.max(np.abs(wh - r.series["battery_Wh"])))
    ideal = 100 + float(np.sum((r.series["generated_W"] - 5.0)[:-1] * np.diff(r.t))) / 3600
    return _check("power_losses", "Battery charge with regulator and battery losses vs a hand calculation", "power", diff < 0.05,
                  f"max difference {diff:.4f} Wh; the losses cost {ideal - wh[-1]:.1f} Wh over {r.t[-1] / 3600:.0f} h", "< 0.05 Wh",
                  "Sunlight to the loads first, surplus into the battery, shortfall out of it, each with its efficiency. Sun distance from Skyfield.")


def check_pointing(quick=False):
    h = 3 if quick else 12
    res = []
    r = run_scenario(_sc(simulation={"duration_hours": h, "step_s": 10}, environment={"gravity": "j2", "sun_gravity": True}))
    sun_err = float(np.max(r.series["pointing_axis_sun_angle_deg"][2:]))
    r2 = run_scenario(_sc(simulation={"duration_hours": h, "step_s": 10}, environment={"gravity": "j2"},
                          spacecraft={"attitude": {"mode": "nadir_pointing", "pointing_axis_body": [0, 0, 1],
                                                   "secondary_axis_body": [1, 0, 0]}}))
    nad_err = float(np.max(r2.series["pointing_axis_nadir_angle_deg"][2:]))
    # secondary axis (+X) should lie along the velocity direction for a near-circular orbit
    from .engine import mrp_to_dcm

    BN = mrp_to_dcm(r2.series["sigma_BN"])
    x_N = BN[:, 0, :]  # first row of [BN] = body x expressed in N
    v = r2.series["v_eci_km_s"] / np.linalg.norm(r2.series["v_eci_km_s"], axis=1)[:, None]
    vel_err = float(np.max(np.degrees(np.arccos(np.clip(np.sum(x_N[2:] * v[2:], axis=1), -1, 1)))))
    gs = {"name": "Chicago", "lat_deg": 41.789, "lon_deg": -87.6, "alt_m": 180, "min_elevation_deg": 10}
    r3 = run_scenario(_sc(simulation={"duration_hours": 24, "step_s": 5}, environment={"gravity": "j2"},
                          orbit={"type": "sun_synchronous", "altitude_km": 550, "ltan_hours": 10.5},
                          spacecraft={"attitude": {"mode": "ground_station_tracking", "pointing_axis_body": [0, 0, 1]}},
                          ground_stations=[gs]))
    # station position in N from Basilisk's own Earth rotation: compare the body axis to the line of sight
    rE = r3.series["r_ecef_m"]
    st_E = geodetic_to_ecef(gs["lat_deg"], gs["lon_deg"], gs["alt_m"])
    los_E = st_E - rE
    los_E /= np.linalg.norm(los_E, axis=1)[:, None]
    q = r3.series["q_body_to_ecef_xyzw"]
    # rotate body +Z by quaternion q (x,y,z,w)
    x, y, z, w = q.T
    zb = np.stack([2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)], axis=1)
    gs_err = float(np.max(np.degrees(np.arccos(np.clip(np.sum(zb[2:] * los_E[2:], axis=1), -1, 1)))))
    ok = sun_err < 0.01 and nad_err < 0.01 and vel_err < 0.1 and gs_err < 0.25
    res.append(_check("pointing_accuracy", "Ideal pointing laws: sun, nadir (+flight direction), ground-station tracking",
                      "attitude", ok,
                      f"sun {sun_err:.2e} deg, nadir {nad_err:.2e} deg, flight-direction {vel_err:.2e} deg, "
                      f"station line-of-sight {gs_err:.2e} deg (via the body->ECEF quaternion used by the 3D view)",
                      "sun/nadir < 0.01 deg, flight direction < 0.1 deg, station < 0.25 deg (5 s step; reference extrapolated one step by finite differences)",
                      "Pointing-axis angles recomputed from the recorded attitude; the station check also validates the "
                      "body->Earth-fixed quaternion conversion that drives the 3D viewer."))
    return res


def check_rw(quick=False):
    import yaml

    sc = Scenario.model_validate(yaml.safe_load((PKG / "examples" / "03_3u_reaction_wheels.yaml").read_text()))
    r = run_scenario(sc)
    pe = r.series["pointing_error_deg"]
    settle = r.t > 1200
    worst = float(pe[settle].max())
    wheels = float(np.mean(r.series["wheels_W"]))
    return _check("rw_convergence", "Reaction-wheel MRP feedback settles on the sun-pointing target", "attitude",
                  worst < 0.5, f"max pointing error after 20 min {worst:.3f} deg; mean wheel power {wheels:.2f} W",
                  "< 0.5 deg after 20 min", "Closed-loop example 03 (Basilisk mrpFeedback + rwMotorTorque + reaction wheels).")


def check_load_switching(quick=False):
    gs = {"name": "Chicago", "lat_deg": 41.789, "lon_deg": -87.6, "alt_m": 180, "min_elevation_deg": 10}
    r = run_scenario(_sc(simulation={"duration_hours": 24, "step_s": 5},
                         environment={"gravity": "j2", "sun_gravity": True},
                         orbit={"type": "sun_synchronous", "altitude_km": 550, "ltan_hours": 10.5},
                         spacecraft={"loads": [{"name": "radio", "power_W": 5, "when": "ground_pass"},
                                               {"name": "heater", "power_W": 2, "when": "eclipse"},
                                               {"name": "camera", "power_W": 3, "when": "sunlight"}]},
                         ground_stations=[gs]))
    el = r.series["elevation:Chicago_deg"]
    il = r.series["illumination"]
    # loads switch on the step after the condition is seen (module ordering) -> compare with a 1-sample lag
    radio_on = r.series["load:radio_W"][1:] > 0
    heater_on = r.series["load:heater_W"][1:] > 0
    cam_on = r.series["load:camera_W"][1:] > 0
    exp_radio = el[:-1] >= 10
    mism_r = int(np.sum(radio_on != exp_radio))
    mism_h = int(np.sum(heater_on != (il[:-1] <= 0.5)))
    mism_c = int(np.sum(cam_on != (il[:-1] > 0.5)))
    tot = len(radio_on)
    ok = mism_r <= 2 * max(1, r.summary["passes_total"]) and mism_h <= 2 * r.summary["eclipses"] + 2 and mism_c <= 2 * r.summary["eclipses"] + 2
    return _check("load_switching", "Conditional loads switch with passes / eclipse / sunlight", "power", ok,
                  f"mismatched samples: radio {mism_r}, heater {mism_h}, camera {mism_c} of {tot} (edge samples only)",
                  "<= 2 edge samples per pass/eclipse", "Load power compared with the access and illumination flags.")


def check_mc_repeat(quick=False):
    from . import montecarlo

    sc = Scenario.model_validate(__import__("yaml").safe_load((PKG / "examples" / "04_tumbling_safe_mode.yaml").read_text()))
    sc = sc.model_copy(update={"simulation": sc.simulation.model_copy(update={"duration_hours": 3}),
                               "monte_carlo": sc.monte_carlo.model_copy(update={"runs": 3})})
    p1, p2 = montecarlo.plan(sc), montecarlo.plan(sc)
    sj = sc.model_dump(mode="json")
    a = [montecarlo.run_case(sj, c)["metrics"]["min_soc"] for c in p1]
    b = [montecarlo.run_case(sj, c)["metrics"]["min_soc"] for c in p2]
    ok = p1 == p2 and a == b
    return _check("mc_reproducible", "Monte Carlo cases are exactly reproducible from the seed", "monte_carlo", ok,
                  f"identical plans: {p1 == p2}; identical results: {a == b}", "bit-for-bit",
                  "Same scenario + seed planned and run twice.")


def check_oem_roundtrip(quick=False):
    from .exports import to_oem

    r = run_scenario(_sc(simulation={"duration_hours": 2, "step_s": 10}))
    lines = [l for l in to_oem(r).splitlines() if l[:2].isdigit()]
    first = np.array([float(x) for x in lines[0].split()[1:4]])
    last = np.array([float(x) for x in lines[-1].split()[1:4]])
    err = max(np.linalg.norm(first - r.series["r_eci_km"][0]), np.linalg.norm(last - r.series["r_eci_km"][-1])) * 1e3
    ok = len(lines) == len(r.t) and err < 0.01
    return _check("export_oem_roundtrip", "CCSDS OEM export round-trips the trajectory", "exports", ok,
                  f"{len(lines)} records for {len(r.t)} samples; max position error {err:.4f} m", "< 1 cm",
                  "Parse the exported OEM and compare with the internal series.")


def check_operations(quick=False):
    """Data budget conservation, injected failures and load shedding."""
    out = []
    st = {"name": "Svalbard", "lat_deg": 78.23, "lon_deg": 15.39, "alt_m": 450, "min_elevation_deg": 5}
    sc = _sc(simulation={"duration_hours": 24, "step_s": 10},
             orbit={"type": "sun_synchronous", "altitude_km": 550, "ltan_hours": 10.5},
             ground_stations=[st],
             spacecraft={"attitude": {"mode": "sun_pointing"},
                         "solar_panels": [{"name": "a", "normal_body": [0, 0, 1], "area_m2": 0.02, "efficiency": 0.3},
                                          {"name": "b", "normal_body": [0, 0, 1], "area_m2": 0.02, "efficiency": 0.3}],
                         "loads": [{"name": "bus", "power_W": 3, "when": "always"},
                                   {"name": "payload", "power_W": 8, "when": "always", "min_soc": 0.6,
                                    "data_rate_kbps": 50}],
                         "battery": {"capacity_Wh": 20, "initial_soc": 0.9, "min_soc_alarm": 0.2},
                         "comms": {"enabled": True, "downlink_rate_kbps": 1000, "storage_capacity_MB": 200,
                                   "initial_storage_MB": 10, "housekeeping_kbps": 1, "transmitter_power_W": 5}},
             failures=[{"type": "panel_failure", "target": "a", "start_hours": 6, "end_hours": 9},
                       {"type": "station_outage", "start_hours": 12, "end_hours": 15}])
    r = run_scenario(sc)
    S, t = r.series, r.t
    bal = 10 + S["data_generated_MB"] - S["data_downlinked_MB"] - S["data_lost_MB"] - S["storage_MB"]
    err = float(np.max(np.abs(bal)))
    out.append(_check("data_budget_conservation", "Data budget closes: initial + generated = downlinked + stored + lost",
                      "operations", err < 1e-6, f"max imbalance {err:.2e} MB over {len(t)} samples",
                      "< 1e-6 MB", "Bookkeeping identity checked at every output sample."))
    tx = S["tx_on"] > 0.5
    in_pass = np.zeros(len(t), bool)
    for p_ in r.passes:
        if p_.get("kind", "station") == "station" and not p_.get("unavailable"):
            in_pass |= (t >= p_["aos_s"] - 20) & (t <= p_["los_s"] + 20)
    outage = (t >= 12 * 3600) & (t < 15 * 3600)
    ok_tx = (not np.any(tx & ~in_pass)) and (not np.any(tx & outage))
    out.append(_check("downlink_only_in_passes", "Downlink happens only during usable passes (and never in an outage)",
                      "operations", ok_tx, f"{int(tx.sum())} transmitting samples; outside passes: "
                      f"{int(np.sum(tx & ~in_pass))}; during outage: {int(np.sum(tx & outage))}", "0 and 0",
                      "Transmitter state vs pass windows from groundLocation and the injected outage window."))
    pa = S["panel:a_W"]
    win = (t > 6 * 3600 + 20) & (t < 9 * 3600 - 20)
    after = (t > 9 * 3600 + 20) & (S["illumination"] > 0.99)
    ok_pf = float(np.max(pa[win])) == 0.0 and float(np.max(pa[after])) > 1.0
    out.append(_check("panel_failure_injection", "Injected panel failure removes that panel's power only in its window",
                      "operations", ok_pf, f"max power in window {np.max(pa[win]):.3f} W; after recovery "
                      f"{np.max(pa[after]):.2f} W", "0 W inside, > 1 W after",
                      "Panel power series from Basilisk's simpleSolarPanel with the node status switched off."))
    pl = S["load:payload_W"]
    soc = S["soc"]
    # one-step lag: compare the payload state with the previous sample's charge
    bad_on = np.sum((pl[1:] > 0) & (soc[:-1] < 0.6 - 1e-3))
    shed = bool(np.any(pl == 0))
    out.append(_check("load_shedding", "Payload is shed below its minimum charge (with hysteresis)", "operations",
                      bad_on == 0 and shed, f"samples on while below 60 %: {int(bad_on)}; payload shed for "
                      f"{float(np.mean(pl == 0)) * 100:.1f}% of the run", "0 samples on below threshold, and shedding occurs",
                      "Load power vs battery state of charge from the previous step."))
    return out


def check_pointing_plan(quick=False):
    """Aim during turns, against Skyfield's Earth and WGS84 sites rather than the plan's own bookkeeping."""
    from skyfield.framelib import itrs

    from .engine import mrp_to_dcm
    from .server import EXAMPLES

    d = yaml.safe_load((EXAMPLES / "07_6u_sun_pointing_with_turns.yaml").read_text())
    d["simulation"]["duration_hours"] = 12 if quick else 24
    sc = Scenario.model_validate(d)
    r = run_scenario(sc)
    _, ts, _ = _skyfield()
    t = ts.from_datetimes([r.start_utc + timedelta(seconds=float(x)) for x in r.t])
    to_itrs = itrs.rotation_at(t)
    BN = mrp_to_dcm(r.series["sigma_BN"])
    axis_N = np.einsum("nji,j->ni", BN, np.array([0.0, 0.0, -1.0]))
    sites = {p.name: geodetic_to_ecef(p.lat_deg, p.lon_deg, p.alt_m) for p in sc.targets}
    worst, on, reach, n = 0.0, 0.0, 0.0, 0
    for p in r.passes:
        if p["kind"] != "target" or p["unavailable"]:
            continue
        for i in np.flatnonzero((r.t > p["aos_s"]) & (r.t < p["los_s"])):
            los = sites[p["station"]] - to_itrs[:, :, i] @ (r.series["r_eci_km"][i] * 1e3)
            ax = to_itrs[:, :, i] @ axis_N[i]
            worst = max(worst, math.degrees(math.acos(min(1.0, float(ax @ los) / float(np.linalg.norm(los))))))
        on, reach, n = on + p["aimed_s"], reach + p["duration_s"], n + 1
    turn = np.degrees(np.arccos(np.clip((np.einsum("nij,nij->n", BN[2:], BN[1:-1]) - 1) / 2, -1, 1))) / np.diff(r.t)[1:]
    ok = n > 0 and worst < 0.3 and turn.max() < 1.01 * sc.spacecraft.attitude.slew_rate_deg_s and on > 0.9 * reach
    return _check("pointing_plan", "Pointing plan is on target for the whole access and keeps to the turn rate", "attitude", ok,
                  f"{n} daylight targets: worst aim error {worst:.3f} deg, on target {on:.0f} of {reach:.0f} s; fastest turn "
                  f"{turn.max():.2f} deg/s", "aim within 0.3 deg, on target over 90 % of the time in reach, turn rate within 1 % of the limit",
                  "Camera axis from the recorded attitude vs the direction to WGS84 sites in Skyfield's ITRF Earth.")


def check_daylight(quick=False):
    """Sun elevation at imaging targets against Skyfield."""
    from skyfield.api import wgs84

    sc = _sc(simulation={"duration_hours": 24, "step_s": 10}, orbit={"type": "sun_synchronous", "altitude_km": 550, "ltan_hours": 10.5},
             targets=[{"name": n, "lat_deg": la, "lon_deg": lo, "min_elevation_deg": 20} for n, la, lo in
                      (("a", 41.9, -87.6), ("b", -23.5, -46.6), ("c", 60.0, 25.0), ("d", 1.3, 103.8))])
    r = run_scenario(sc)
    _, ts, eph = _skyfield()
    err = []
    for p in r.passes:
        tg = next(x for x in sc.targets if x.name == p["station"])
        when = ts.from_datetime(datetime.fromisoformat(p["max_el_utc"].replace("Z", "+00:00")))
        alt, _, _ = (eph["earth"] + wgs84.latlon(tg.lat_deg, tg.lon_deg)).at(when).observe(eph["sun"]).apparent().altaz()
        err.append(abs(alt.degrees - p["sun_elevation_deg"]))
    return _check("target_sun_elevation", "Sun elevation at imaging targets vs Skyfield", "passes", len(err) > 5 and max(err) < 0.15,
                  f"{len(err)} accesses; worst difference {max(err):.3f} deg", "within 0.15 deg (values are stored to 0.1 deg)",
                  "Apparent Sun altitude from Skyfield (no refraction) at the moment of highest satellite elevation.")


def check_link_budget(quick=False):
    """Published AMSAT/IARU budget for NEUTRON-1, UHF downlink."""
    from . import link
    from .schema import RfLink

    m = link.LinkModel(RfLink(
        frequency_MHz=435.3, tx_power_W=0.43, tx_line_loss_dB=0.7044, tx_gain_dBi=2.15, antenna_beamwidth_deg=None,
        tx_pointing_loss_dB=0.3, polarization_loss_dB=3.82, atmospheric_loss_dB=1.1, ionospheric_loss_dB=0.8, other_loss_dB=2.8,
        implementation_loss_dB=0, station_g_over_t_dBK=18.15 - 2.785 - link.db(376), modes=[{"rate_kbps": 9.6, "required_ebn0_dB": 9.6}]))
    cn0 = m.cn0(link.slant_range_m(400e3, 10), 10, None, None)
    mg = m.margin(cn0, m.modes[0])
    return _check("link_budget_neutron1", "RF link budget vs the published NEUTRON-1 budget", "comms", abs(cn0 - 58.8) < 0.1 and abs(mg - 9.3) < 0.1,
                  f"C/N0 {cn0:.2f} dBHz (published 58.8), margin {mg:.2f} dB (published 9.3)", "within 0.1 dB, the published precision",
                  "Same inputs as the AMSAT/IARU Annotated Link Model v2.5.5 for NEUTRON-1, 400 km orbit at 10 deg elevation.")


def check_drag_decay(quick=False):
    """Two independent drag paths in this app: Basilisk's force model step by step, and the orbit-averaged lifetime integral."""
    from . import lifetime

    hours = 24 if quick else 48
    sc = _sc(simulation={"duration_hours": hours, "step_s": 10}, environment={"gravity": "point_mass", "drag": True, "drag_area_m2": 0.06,
             "drag_coefficient": 2.2, "sun_gravity": False, "moon_gravity": False}, spacecraft={"mass_kg": 5.0},
             orbit={"type": "keplerian", "altitude_km": 350, "eccentricity": 0.0, "inclination_deg": 97})
    r = run_scenario(sc)
    rr, vv = r.series["r_eci_km"] * 1e3, r.series["v_eci_km_s"] * 1e3
    a = 1 / (2 / np.linalg.norm(rr, axis=1) - np.sum(vv * vv, axis=1) / MU_EARTH)
    got = float(a[-1] - a[0]) / (hours / 24)
    h = float(a.mean() - 6378136.6) / 1e3
    rho = float(lifetime.density(np.array([h]), lifetime._log_rho_at(r.meta["solar_flux_f107"]))[0])
    want = -rho * 2.2 * 0.06 / 5.0 * math.sqrt(MU_EARTH * a.mean()) * 86400
    rel = abs(got / want - 1)
    return _check("drag_decay", "Orbit decay from drag vs the analytic circular-orbit rate", "orbit", rel < 0.03,
                  f"{got:.1f} m/day vs {want:.1f} m/day analytic ({100 * rel:.2f} %)", "within 3 %",
                  "da/dt = -rho Cd A/m sqrt(mu a) with NRLMSIS 2.1 density at the mean altitude. Checks the drag path, not the atmosphere itself.")


def check_first_days(quick=False):
    """Fast ensemble propagator used for uncertainty, against the full Basilisk run."""
    from . import firstdays as fdm

    days = 1.0
    sc = _sc(simulation={"duration_hours": 24, "step_s": 10}, environment={"gravity": "j2", "drag": True}, spacecraft={"mass_kg": 5.0},
             orbit={"type": "sun_synchronous", "altitude_km": 520, "ltan_hours": 10})
    r = fdm.first_days(sc, fdm.FirstDays(duration_days=days, samples=400, sigma_position_rtn_m=[100, 0, 0],
                                         sigma_velocity_rtn_m_s=[0, 0.1, 0], sigma_drag=0))
    n = math.sqrt(MU_EARTH / (6378136.6 + 520e3) ** 3)
    t = days * 86400
    want = 3 * t * math.hypot(0.1, n * 100) / 1e3
    got = r["growth"]["sigma_along_km"][-1]
    return _check("first_days_growth", "First-days along-track uncertainty vs Clohessy-Wiltshire theory", "orbit", abs(got / want - 1) < 0.12,
                  f"{got:.1f} km (1 sigma) after {days:g} day vs {want:.1f} km in theory", "within 12 % (400 samples: 3.5 % sampling error, plus "
                  "a periodic term the theory leaves out)", "3 t sqrt(dv_T^2 + (n dr_R)^2) for a 100 m radial and 0.1 m/s along-track 1-sigma error.")


CHECKS = [check_translation_power_demo, check_two_body, check_j2, check_eclipse, check_passes, check_solar_panel,
          check_battery_balance, check_power_losses, check_pointing, check_rw, check_load_switching, check_mc_repeat, check_oem_roundtrip,
          check_operations,
          check_pointing_plan, check_daylight, check_link_budget, check_drag_decay, check_first_days]


def _run_check(i: int, quick: bool) -> list[dict]:
    fn = CHECKS[i]
    try:
        res = fn(quick=quick)
    except Exception as exc:  # a crash is a failure, reported clearly
        res = _check(fn.__name__.replace("check_", ""), fn.__name__, "error", False, f"{type(exc).__name__}: {exc}", "-", "-")
    return res if isinstance(res, list) else [res]


def run_all(quick=False, write=True, workers=1) -> dict:
    from Basilisk import __version__ as bsk

    checks = []
    t0 = time.time()
    if workers > 1:
        with ProcessPoolExecutor(workers) as ex:
            results = list(ex.map(_run_check, range(len(CHECKS)), [quick] * len(CHECKS)))
    else:
        results = [_run_check(i, quick) for i in range(len(CHECKS))]
    for res in results:
        checks += res
    rep = {"generated": datetime.now(timezone.utc).isoformat(), "basilisk_version": bsk, "tool_version": __version__,
           "quick": quick, "wall_time_s": round(time.time() - t0, 1), "checks": checks,
           "passed": sum(c["passed"] for c in checks), "total": len(checks)}
    if write:
        (PKG / "validation_report.json").write_text(json.dumps(rep, indent=1))
        md = ["# Validation report", "", f"Generated {rep['generated']} with Basilisk {bsk}, Armaan's Basilisk {__version__}"
              + (" (quick mode)" if quick else "") + ".", "",
              f"**{rep['passed']} / {rep['total']} checks passed.**", "",
              "| Check | Result | Tolerance | Pass |", "|---|---|---|---|"]
        for c in checks:
            # Absolute-value signs in a result would otherwise split the Markdown table.
            title, method, result, tolerance = (
                str(c[k]).replace("|", r"\|") for k in ("title", "method", "result", "tolerance")
            )
            md.append(f"| **{title}**<br><sub>{method}</sub> | {result} | {tolerance} | {'✅' if c['passed'] else '❌'} |")
        out = PKG.parent / "validation"
        out.mkdir(exist_ok=True)
        (out / "REPORT.md").write_text("\n".join(md) + "\n")
    return rep
