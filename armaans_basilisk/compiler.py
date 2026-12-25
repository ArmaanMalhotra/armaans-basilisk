"""Scenario -> Basilisk simulation compiler.

`build(scenario)` turns a validated `Scenario` into a ready-to-run Basilisk simulation and a
set of recorders. Every physics model here is a stock Basilisk module; this file only wires
them together (the same way Basilisk's own example scripts do) and converts units.

Basilisk modules used (see https://avslab.github.io/basilisk/):
  spacecraft.Spacecraft, simIncludeGravBody (point mass / J2 / GGM03S spherical harmonics),
  spiceInterface (DE430 ephemerides, Earth orientation), ephemerisConverter, eclipse,
  tabularAtmosphere + dragDynamicEffector, simpleNav, locationPointing, hillPoint,
  attRefCorrection, inertial3D, attTrackingError, mrpFeedback, rwMotorTorque,
  reactionWheelStateEffector (+ simIncludeRW), ReactionWheelPower, simpleSolarPanel,
  simplePowerSink, simpleBattery, groundLocation.
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass, field
from datetime import timezone

import numpy as np

from .geodesy import ecef_state_to_eme2000, iau_earth_offset_rad, site_in_basilisk_frame, vertical_tilt_rad
from . import lifetime
from .schema import Scenario, StateVectorOrbit, SunSynchronousOrbit, TleOrbit

MU_EARTH = 3.98600436e14  # m^3/s^2 (Basilisk createEarth() value)
R_EARTH = 6378136.6  # m (Basilisk's REQ_EARTH)
J2_EARTH = 1.0826267e-3
OMEGA_SUN_SYNC = 2 * math.pi / (365.2421897 * 86400.0)  # rad/s, mean motion of the Sun

WHEEL_MAX_RAD_S = 6000.0 * 2 * math.pi / 60.0
RESTART_SOC = 0.05  # after a total discharge, loads come back at this charge
REENTRY_ALT_KM = 100.0  # the run stops here
ATMO_TOP_KM = 2500.0


def decimal_year(dt) -> float:
    return dt.year + (dt.timetuple().tm_yday - 1 + dt.hour / 24) / 365.25


def max_step_s(sc: Scenario, orbit: "OrbitInit") -> tuple[float, str]:
    """Largest integration step that keeps the answer right, and what sets it.

    Orbit: 4 degrees of motion at perigee (about 1/90 of a circular orbit). Tumbling: 10 degrees of rotation, using
    the fastest rate a torque-free body with this energy can reach, not just the starting rate."""
    rp = orbit.a_m * (1 - orbit.e)
    limit = math.radians(4.0) / (math.sqrt(MU_EARTH * (1 + orbit.e) / rp) / rp)
    why = "to follow the orbit"
    att = sc.spacecraft.attitude
    if att.mode == "tumbling":
        inertia = np.array(sc.spacecraft.inertia_kg_m2)
        w = np.radians(att.tumble_rate_deg_s)
        w_max = math.sqrt(max(0.0, float(w @ inertia @ w)) / float(np.linalg.eigvalsh(inertia)[0]))
        if w_max > 0 and math.radians(10.0) / w_max < limit:
            limit, why = math.radians(10.0) / w_max, "to follow the tumbling"
    if att.plan and limit > 10.0:
        limit, why = 10.0, "to follow the pointing plan"  # a low satellite sweeps past a site at about 1 deg/s
    return limit, why


def spice_time_string(dt) -> str:
    dt = dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    return dt.strftime("%Y %b %d %H:%M:%S.") + f"{dt.microsecond // 1000:03d} (UTC)"


def sun_sync_inclination_deg(a_m: float, e: float = 0.0) -> float:
    n = math.sqrt(MU_EARTH / a_m**3)
    p = a_m * (1 - e**2)
    cos_i = -OMEGA_SUN_SYNC / (1.5 * n * J2_EARTH * (R_EARTH / p) ** 2)
    if abs(cos_i) > 1:
        raise ValueError("No sun-synchronous inclination exists for this altitude")
    return math.degrees(math.acos(cos_i))


def mean_sun_right_ascension_deg(dt) -> float:
    """Right ascension of the *mean* Sun (its mean longitude, Astronomical Almanac). LTAN is a mean local time, as
    launch providers quote it; the real Sun runs up to 16 minutes ahead or behind over the year."""
    n = dt.timestamp() / 86400.0 + 2440587.5 - 2451545.0
    return (280.460 + 0.9856474 * n) % 360


@dataclass
class OrbitInit:
    r_N: list
    v_N: list
    a_m: float
    e: float
    i_deg: float
    raan_deg: float
    argp_deg: float
    f_deg: float
    source: str
    epoch_override: object = None  # datetime, for TLEs


def initial_orbit(sc: Scenario) -> OrbitInit:
    from Basilisk.utilities import orbitalMotion

    o = sc.orbit
    oe = orbitalMotion.ClassicElements()
    if isinstance(o, TleOrbit):
        from Basilisk.utilities import tleHandling

        path = _write_tmp_tle(o)
        try:
            sats = tleHandling.satTle2elem(path)
        except Exception as exc:  # checksum / format errors
            raise ValueError(f"Could not parse the TLE: {exc}") from exc
        finally:
            os.unlink(path)
        if not sats:
            raise ValueError("Could not parse the TLE")
        sat = sats[0]
        el = sat.oe
        a, e, i, Om, om, f = el.a, el.e, el.i, el.Omega, el.omega, el.f
        epoch = sat.tleEpoch
        oe.a, oe.e, oe.i, oe.Omega, oe.omega, oe.f = a, e, i, Om, om, f
        r, v = orbitalMotion.elem2rv(MU_EARTH, oe)
        return OrbitInit(list(r), list(v), a, e, math.degrees(i), math.degrees(Om), math.degrees(om),
                         math.degrees(f), "TLE (mean elements converted to osculating J2000)", epoch)
    if isinstance(o, StateVectorOrbit):
        r, v = np.array(o.position_m, float), np.array(o.velocity_m_s, float)
        if o.frame == "ECEF":
            r, v = ecef_state_to_eme2000(o.epoch_utc, r, v)
        if np.linalg.norm(r) < R_EARTH:
            raise ValueError("The state vector's position is below the Earth's surface (is it in metres?)")
        if 0.5 * v @ v - MU_EARTH / np.linalg.norm(r) >= 0:
            raise ValueError("The state vector is not a closed Earth orbit (check units and frame)")
        el = orbitalMotion.rv2elem(MU_EARTH, r, v)
        if el.a * (1 - el.e) < R_EARTH + 100e3:
            raise ValueError(f"Perigee altitude is {(el.a * (1 - el.e) - R_EARTH) / 1e3:.0f} km - below 100 km")
        return OrbitInit(list(r), list(v), el.a, el.e, math.degrees(el.i), math.degrees(el.Omega),
                         math.degrees(el.omega), math.degrees(el.f), f"State vector ({o.frame})", o.epoch_utc)
    if isinstance(o, SunSynchronousOrbit):
        a = R_EARTH + o.altitude_km * 1e3
        e = 0.0
        i = sun_sync_inclination_deg(a, e)
        # Ascending node local time: RAAN = RA_sun + 15 deg/h * (LTAN - 12 h)
        raan = (mean_sun_right_ascension_deg(sc.simulation.start_utc) + 15.0 * (o.ltan_hours - 12.0)) % 360
        argp, f = 0.0, o.true_anomaly_deg
        src = f"Sun-synchronous: i={i:.3f} deg, RAAN={raan:.3f} deg for LTAN {o.ltan_hours:g} h"
    else:
        a = o.semi_major_axis_km * 1e3 if o.semi_major_axis_km else R_EARTH + o.altitude_km * 1e3
        e, i, raan, argp, f = o.eccentricity, o.inclination_deg, o.raan_deg, o.arg_perigee_deg, o.true_anomaly_deg
        src = "Keplerian elements"
    if a * (1 - e) < R_EARTH + 100e3:
        raise ValueError(f"Perigee altitude is {(a*(1-e)-R_EARTH)/1e3:.0f} km - below 100 km")
    oe.a, oe.e = a, e
    oe.i, oe.Omega, oe.omega, oe.f = (math.radians(x) for x in (i, raan, argp, f))
    r, v = orbitalMotion.elem2rv(MU_EARTH, oe)
    return OrbitInit(list(r), list(v), a, e, i, raan, argp, f, src)


def _write_tmp_tle(o: TleOrbit) -> str:
    import tempfile

    fh = tempfile.NamedTemporaryFile("w", suffix=".tle", delete=False)
    fh.write((o.name or "SAT") + "\n" + o.line1.strip() + "\n" + o.line2.strip() + "\n")
    fh.close()
    return fh.name


def _dcm_to_mrp(C) -> list:
    from Basilisk.utilities import RigidBodyKinematics as rbk

    return list(rbk.C2MRP(np.array(C)))


def _unit(v):
    v = np.asarray(v, dtype=float)
    n = np.linalg.norm(v)
    if n < 1e-9:
        raise ValueError(f"Axis {list(v)} has zero length")
    return v / n


@dataclass
class BuiltSim:
    sim: object
    stop_ns: int
    recorders: dict
    meta: dict
    keep: list = field(default_factory=list)  # keep SWIG objects alive


def build(sc: Scenario, *, pointing_error_deg: float = 0.0, rng_seed: int = 0) -> BuiltSim:
    """Build a Basilisk simulation for `sc`. Returns the sim plus recorders (not yet run)."""
    from Basilisk.architecture import messaging
    from Basilisk.fswAlgorithms import (attRefCorrection, attTrackingError, hillPoint, inertial3D,
                                        locationPointing, mrpFeedback, rwMotorTorque)
    from Basilisk.simulation import (ReactionWheelPower, dragDynamicEffector, eclipse, ephemerisConverter,
                                     groundLocation, reactionWheelStateEffector,
                                     simpleBattery, simpleNav, simplePowerSink, simpleSolarPanel, spacecraft,
                                     tabularAtmosphere)
    from Basilisk.simulation import gravityEffector
    from Basilisk.utilities import SimulationBaseClass, macros, simIncludeGravBody, simIncludeRW
    from Basilisk.utilities.supportDataTools.dataFetcher import DataFile, get_path

    keep = []
    meta: dict = {"warnings": [], "basilisk_modules": []}

    def used(*names):
        for n in names:
            if n not in meta["basilisk_modules"]:
                meta["basilisk_modules"].append(n)

    simcfg = sc.simulation
    orbit = initial_orbit(sc)
    step_s = simcfg.step_s
    limit, why = max_step_s(sc, orbit)
    if step_s > limit:
        step_s = step_s / math.ceil(step_s / limit)
        meta["warnings"].append(f"The integration step was reduced from {simcfg.step_s:g} s to {step_s:.3g} s {why}.")
        if simcfg.duration_hours * 3600 / step_s > 3_000_000:
            raise ValueError(f"This case needs a {step_s:.3g} s step {why}, which is too many steps; shorten the duration")
    step_ns = macros.sec2nano(step_s)
    # Record at 30 s or better so passes and eclipses are not missed; the engine thins the saved series afterwards.
    want_out_s = max(simcfg.output_step_s or min(max(step_s, 1.0), 30.0), step_s)
    out_step_s = max(min(want_out_s, 30.0), step_s)
    out_ns = macros.sec2nano(out_step_s)
    meta["step_s"], meta["record_step_s"] = step_s, out_step_s
    meta["output_step_s"] = want_out_s

    sim = SimulationBaseClass.SimBaseClass()
    proc = sim.CreateNewProcess("dynProcess")
    task = "dynTask"
    proc.addTask(sim.CreateNewTask(task, step_ns))

    start = simcfg.start_utc
    if orbit.epoch_override is not None:
        start = orbit.epoch_override
        meta["warnings"].append(
            f"Simulation starts at the {'TLE' if isinstance(sc.orbit, TleOrbit) else 'state vector'} epoch "
            f"({start.isoformat()}), not the scenario start time."
        )
    meta["start_utc"] = start.isoformat()
    meta["orbit_init"] = {k: v for k, v in orbit.__dict__.items() if k not in ("epoch_override",)}

    # ------------------------------------------------------------------ spacecraft
    scObj = spacecraft.Spacecraft()
    scObj.ModelTag = sc.spacecraft.name
    scObj.hub.mHub = sc.spacecraft.mass_kg
    scObj.hub.r_BcB_B = [[0.0], [0.0], [0.0]]
    scObj.hub.IHubPntBc_B = [list(row) for row in sc.spacecraft.inertia_kg_m2]
    scObj.hub.r_CN_NInit = [[x] for x in orbit.r_N]
    scObj.hub.v_CN_NInit = [[x] for x in orbit.v_N]
    used("spacecraft")

    # ------------------------------------------------------------------ gravity + SPICE
    env = sc.environment
    gravFactory = simIncludeGravBody.gravBodyFactory()
    bodies = gravFactory.createBodies(["earth", "sun", "moon"])
    earth, sun, moon = bodies["earth"], bodies["sun"], bodies["moon"]
    earth.isCentralBody = True
    if env.gravity == "j2":
        earth.useSphericalHarmonicsGravityModel(str(get_path(DataFile.LocalGravData.GGM03S_J2_only)), 2)
    elif env.gravity == "spherical_harmonics":
        earth.useSphericalHarmonicsGravityModel(str(get_path(DataFile.LocalGravData.GGM03S)), env.gravity_degree)
    active = [earth] + ([sun] if env.sun_gravity else []) + ([moon] if env.moon_gravity else [])
    scObj.gravField.setGravBodies(gravityEffector.GravBodyVector(active))
    spiceObj = gravFactory.createSpiceInterface(time=spice_time_string(start))
    spiceObj.zeroBase = "Earth"
    used("gravityEffector", "spiceInterface")
    # message order follows createBodies order: 0 earth, 1 sun, 2 moon
    earthMsg, sunMsg, moonMsg = (spiceObj.planetStateOutMsgs[i] for i in range(3))
    sim.AddModelToTask(task, spiceObj, 200)
    sim.AddModelToTask(task, scObj, 100)
    keep += [gravFactory, bodies]

    def below_atmosphere(_):
        r = scObj.scStateOutMsg.read().r_BN_N
        return math.sqrt(r[0] ** 2 + r[1] ** 2 + r[2] ** 2) < R_EARTH + REENTRY_ALT_KM * 1e3

    # checked every ~60 s: a satellite about to re-enter still loses only a few km in that time
    sim.createNewEvent("reentry", step_ns * max(1, round(60.0 / step_s)), True, conditionFunction=below_atmosphere,
                       terminal=True)

    ephem = ephemerisConverter.EphemerisConverter()
    ephem.ModelTag = "ephem"
    ephem.addSpiceInputMsg(earthMsg)
    ephem.addSpiceInputMsg(sunMsg)
    sim.AddModelToTask(task, ephem, 199)
    used("ephemerisConverter")

    # ------------------------------------------------------------------ drag
    if env.drag:
        flux = lifetime.f107(decimal_year(start), "average")
        h_km = np.concatenate([np.arange(90.0, 1000.0, 2.0), np.arange(1000.0, ATMO_TOP_KM + 1, 20.0)])
        atmo = tabularAtmosphere.TabularAtmosphere()
        atmo.ModelTag = "atmosphere"
        atmo.planetRadius = R_EARTH
        atmo.altList = tabularAtmosphere.DoubleVector((h_km * 1e3).tolist())
        atmo.rhoList = tabularAtmosphere.DoubleVector(lifetime.density(h_km, lifetime._log_rho_at(flux)).tolist())
        atmo.tempList = tabularAtmosphere.DoubleVector([1000.0] * len(h_km))  # not used by the drag model
        atmo.planetPosInMsg.subscribeTo(earthMsg)
        atmo.addSpacecraftToModel(scObj.scStateOutMsg)
        drag = dragDynamicEffector.DragDynamicEffector()
        drag.ModelTag = "drag"
        drag.coreParams.projectedArea = env.drag_area_m2
        drag.coreParams.dragCoeff = env.drag_coefficient
        drag.coreParams.comOffset = [0.0, 0.0, 0.0]
        drag.atmoDensInMsg.subscribeTo(atmo.envOutMsgs[0])
        scObj.addDynamicEffector(drag)
        sim.AddModelToTask(task, atmo, 150)
        sim.AddModelToTask(task, drag, 149)
        keep += [atmo, drag]
        meta["solar_flux_f107"] = round(flux, 1)
        used("tabularAtmosphere", "dragDynamicEffector")
        meta["warnings"].append(
            f"Drag uses the global-average NRLMSIS 2.1 density at the current altitude for a solar flux (F10.7) of "
            f"{flux:.0f}, the expected value on the start date. Real density can differ by a factor of 2 or more."
        )

    # ------------------------------------------------------------------ eclipse
    ecl = eclipse.Eclipse()
    ecl.ModelTag = "eclipse"
    ecl.sunInMsg.subscribeTo(sunMsg)
    ecl.addPlanetToModel(earthMsg)
    ecl.addPlanetToModel(moonMsg)
    ecl.addSpacecraftToModel(scObj.scStateOutMsg)
    sim.AddModelToTask(task, ecl, 90)
    used("eclipse")

    # ------------------------------------------------------------------ ground stations
    # Sites go at their true WGS84 position, corrected for the offset between Basilisk's low-precision IAU_EARTH
    # frame and the real Earth. Elevation masks are applied to the geodetic elevation (see geodesy.py), so
    # Basilisk's own hasAccess flag (geocentric elevation) is not used.
    earth_offset = iau_earth_offset_rad(start)
    meta["earth_rotation_offset_deg"] = math.degrees(earth_offset)

    def site(kind, s):
        g = groundLocation.GroundLocation()
        g.ModelTag = kind + s.name
        g.planetRadius = R_EARTH
        g.specifyLocationPCPF([[float(x)] for x in site_in_basilisk_frame(s.lat_deg, s.lon_deg, s.alt_m, earth_offset)])
        g.minimumElevation = math.radians(s.min_elevation_deg)
        g.planetInMsg.subscribeTo(earthMsg)
        g.addSpacecraftToModel(scObj.scStateOutMsg)
        sim.AddModelToTask(task, g, 95)
        return g

    gs_objs = [site("gs_", gs) for gs in sc.ground_stations]
    tg_objs = [site("target_", tg) for tg in sc.targets]
    if gs_objs or tg_objs:
        used("groundLocation")

    # ------------------------------------------------------------------ attitude
    att = sc.spacecraft.attitude
    nav = simpleNav.SimpleNav()
    nav.ModelTag = "nav"
    nav.scStateInMsg.subscribeTo(scObj.scStateOutMsg)
    sim.AddModelToTask(task, nav, 98)
    used("simpleNav")

    p_hat = _unit(att.pointing_axis_body)
    if pointing_error_deg:
        # Monte Carlo: tilt the pointing axis by a fixed random angle about a random perpendicular axis.
        rng = np.random.default_rng(rng_seed)
        perp = np.cross(p_hat, rng.normal(size=3))
        perp /= np.linalg.norm(perp)
        ang = math.radians(pointing_error_deg)
        p_hat = p_hat * math.cos(ang) + np.cross(perp, p_hat) * math.sin(ang)

    def tilt(v):
        """The same small mounting error for every aimed axis."""
        if not pointing_error_deg:
            return v
        ang = math.radians(pointing_error_deg)
        return v * math.cos(ang) + np.cross(perp, v) * math.sin(ang) + perp * np.dot(perp, v) * (1 - math.cos(ang))

    ref_msg = None
    if att.mode in ("sun_pointing", "ground_station_tracking"):
        lp = locationPointing.locationPointing()
        lp.ModelTag = "locationPointing"
        lp.pHat_B = list(p_hat)
        lp.scAttInMsg.subscribeTo(nav.attOutMsg)
        lp.scTransInMsg.subscribeTo(nav.transOutMsg)
        if att.mode == "sun_pointing":
            lp.celBodyInMsg.subscribeTo(ephem.ephemOutMsgs[1])
        else:
            name = att.target_station or sc.ground_stations[0].name
            idx = [g.name for g in sc.ground_stations].index(name)
            lp.locationInMsg.subscribeTo(gs_objs[idx].currentGroundStateOutMsg)
        sim.AddModelToTask(task, lp, 80)
        ref_msg = lp.attRefOutMsg
        keep.append(lp)
        used("locationPointing")
    elif att.mode == "nadir_pointing":
        hp = hillPoint.hillPoint()
        hp.ModelTag = "hillPoint"
        hp.transNavInMsg.subscribeTo(nav.transOutMsg)
        hp.celBodyInMsg.subscribeTo(ephem.ephemOutMsgs[0])
        sim.AddModelToTask(task, hp, 80)
        # Hill frame: x = radial (zenith), y = along-track, z = orbit normal.
        # Corrected body frame Bc must coincide with Hill: x_Bc = -nadir_axis, y_Bc = flight axis.
        x_bc = -p_hat
        y_raw = _unit(att.secondary_axis_body)
        y_bc = y_raw - np.dot(y_raw, x_bc) * x_bc
        if np.linalg.norm(y_bc) < 1e-6:
            raise ValueError("secondary_axis_body must not be parallel to pointing_axis_body")
        y_bc /= np.linalg.norm(y_bc)
        z_bc = np.cross(x_bc, y_bc)
        BcB = np.vstack([x_bc, y_bc, z_bc])  # rows: Bc axes expressed in B
        corr = attRefCorrection.attRefCorrection()
        corr.ModelTag = "attRefCorrection"
        corr.sigma_BcB = _dcm_to_mrp(BcB)
        corr.attRefInMsg.subscribeTo(hp.attRefOutMsg)
        sim.AddModelToTask(task, corr, 79)
        ref_msg = corr.attRefOutMsg
        keep += [hp, corr]
        used("hillPoint", "attRefCorrection")
    elif att.mode == "inertial":
        i3 = inertial3D.inertial3D()
        i3.ModelTag = "inertial3D"
        i3.sigma_R0N = list(att.inertial_mrp)
        sim.AddModelToTask(task, i3, 80)
        ref_msg = i3.attRefOutMsg
        keep.append(i3)
        used("inertial3D")
    else:  # tumbling
        scObj.hub.sigma_BNInit = [[x] for x in att.tumble_start_mrp]
        scObj.hub.omega_BN_BInit = [[math.radians(w)] for w in att.tumble_rate_deg_s]

    def add_plan(base, lead_s):
        """Put the pointing plan between the base attitude law and the spacecraft."""
        from .pointing import make_pointing_plan, rule_sites

        msgs = {g.name: o.currentGroundStateOutMsg for g, o in zip([*sc.ground_stations, *sc.targets], gs_objs + tg_objs)}
        plan = make_pointing_plan(sc, base, scObj, sunMsg, [[msgs[p.name] for p in ps] for ps in rule_sites(sc)], step_s, lead_s, tilt)
        sim.AddModelToTask(task, plan, 74)
        keep.append(plan)
        return plan

    rw_power_objs = []
    guid_rec = wheel_rec = plan = None
    if ref_msg is not None and att.control == "ideal":
        # The spacecraft applies the reference written in the previous step (computed from the previous state),
        # i.e. a one-step lag (0.6 deg for nadir pointing at a 10 s step). A small predictor propagates the
        # reference forward by one step using its own angular rate, removing that lag.
        # hillPoint/inertial3D publish an exact reference rate; locationPointing does not, so use finite differences.
        pred = _make_ref_predictor(ref_msg, step_s,
                                   use_rate=att.mode in ("nadir_pointing", "inertial"))
        sim.AddModelToTask(task, pred, 75)
        if att.plan:
            plan = add_plan(pred.attRefOutMsg, step_s)
        scObj.attRefInMsg.subscribeTo((plan or pred).attRefOutMsg)
        site = None
        if att.mode == "ground_station_tracking":
            g = sc.ground_stations[idx]
            site = site_in_basilisk_frame(g.lat_deg, g.lon_deg, g.alt_m, earth_offset)
        first = _make_first_attitude(att, p_hat, BcB if att.mode == "nadir_pointing" else None, orbit, earthMsg, sunMsg, site,
                                     (plan or pred).attRefOutMsg)
        sim.AddModelToTask(task, first, 150)  # after the planets, before the spacecraft
        keep += [pred, first]
        meta["attitude_model"] = "ideal (prescribed) attitude: the body follows the guidance law exactly"
    elif ref_msg is not None:
        if att.plan:
            plan = add_plan(ref_msg, 0.0)
            ref_msg = plan.attRefOutMsg
        # Closed loop: attTrackingError -> mrpFeedback -> rwMotorTorque -> reaction wheels
        I = np.array(sc.spacecraft.inertia_kg_m2)
        rwFactory = simIncludeRW.rwFactory()
        for axis in ([1, 0, 0], [0, 1, 0], [0, 0, 1]):
            rwFactory.create("custom", axis, Omega=0.0, Omega_max=6000.0, u_max=att.wheel_max_torque_Nm,
                             Js=att.wheel_max_momentum_Nms / WHEEL_MAX_RAD_S,
                             RWModel=messaging.BalancedWheels)
        rwEff = reactionWheelStateEffector.ReactionWheelStateEffector()
        rwEff.ModelTag = "RW"
        rwFactory.addToSpacecraft("RW", rwEff, scObj)
        sim.AddModelToTask(task, rwEff, 101)
        rwConfig = rwFactory.getConfigMessage()

        trk = attTrackingError.attTrackingError()
        trk.ModelTag = "attTrackingError"
        trk.attNavInMsg.subscribeTo(nav.attOutMsg)
        trk.attRefInMsg.subscribeTo(ref_msg)
        sim.AddModelToTask(task, trk, 70)

        vcData = messaging.VehicleConfigMsgPayload()
        vcData.ISCPntB_B = list(I.flatten())
        vcMsg = messaging.VehicleConfigMsg().write(vcData)

        ctl = mrpFeedback.mrpFeedback()
        ctl.ModelTag = "mrpFeedback"
        ctl.K = att.control_gain_K
        ctl.Ki = -1.0
        ctl.P = att.control_gain_P
        ctl.guidInMsg.subscribeTo(trk.attGuidOutMsg)
        ctl.vehConfigInMsg.subscribeTo(vcMsg)
        ctl.rwParamsInMsg.subscribeTo(rwConfig)
        ctl.rwSpeedsInMsg.subscribeTo(rwEff.rwSpeedOutMsg)
        sim.AddModelToTask(task, ctl, 60)

        mt = rwMotorTorque.rwMotorTorque()
        mt.ModelTag = "rwMotorTorque"
        mt.controlAxes_B = [1, 0, 0, 0, 1, 0, 0, 0, 1]
        mt.vehControlInMsg.subscribeTo(ctl.cmdTorqueOutMsg)
        mt.rwParamsInMsg.subscribeTo(rwConfig)
        sim.AddModelToTask(task, mt, 50)
        # Basilisk stops driving a wheel once it is past its speed limit, but one long step can carry it far beyond.
        # Trim each torque command so the wheel reaches its limit and no more.
        lim = _make_wheel_limiter(mt.rwMotorTorqueOutMsg, rwEff.rwSpeedOutMsg, step_s,
                                  att.wheel_max_momentum_Nms / WHEEL_MAX_RAD_S)
        rwEff.rwMotorCmdInMsg.subscribeTo(lim.outMsg)
        sim.AddModelToTask(task, lim, 49)
        wheel_rec = rwEff.rwSpeedOutMsg.recorder(out_ns)
        sim.AddModelToTask(task, wheel_rec)
        keep.append(lim)

        for k in range(3):
            p = ReactionWheelPower.ReactionWheelPower()
            p.ModelTag = f"rwPower{k}"
            p.basePowerNeed = att.wheel_power_W
            p.mechToElecEfficiency = 0.5
            p.rwStateInMsg.subscribeTo(rwEff.rwOutMsgs[k])
            sim.AddModelToTask(task, p, 40)
            rw_power_objs.append(p)

        guid_rec = trk.attGuidOutMsg.recorder(out_ns)
        sim.AddModelToTask(task, guid_rec)
        keep += [rwFactory, rwEff, rwConfig, trk, vcMsg, ctl, mt]
        used("reactionWheelStateEffector", "attTrackingError", "mrpFeedback", "rwMotorTorque", "ReactionWheelPower")
        meta["attitude_model"] = "closed-loop MRP feedback with 3 reaction wheels"
        # start roughly aligned to avoid a huge initial slew (spacecraft starts at identity attitude)
    else:
        meta["attitude_model"] = "free tumble (torque-free rigid-body dynamics)"

    # ------------------------------------------------------------------ power
    panels = []
    for pnl in sc.spacecraft.solar_panels:
        p = simpleSolarPanel.SimpleSolarPanel()
        p.ModelTag = "panel_" + pnl.name
        p.stateInMsg.subscribeTo(scObj.scStateOutMsg)
        p.sunInMsg.subscribeTo(sunMsg)
        p.sunEclipseInMsg.subscribeTo(ecl.eclipseOutMsgs[0])
        p.setPanelParameters(list(_unit(pnl.normal_body)), pnl.area_m2, pnl.efficiency)
        sim.AddModelToTask(task, p, 30)
        panels.append(p)
    if panels:
        used("simpleSolarPanel")

    # Loads: Basilisk's simplePowerSink draws a constant power while its status is on.
    # Conditional loads ("sunlight", "eclipse", "ground_pass") are switched each step by a small
    # Python module (LoadSwitcher) that reads the eclipse and access messages.
    sinks = []
    for ld in sc.spacecraft.loads:
        s = simplePowerSink.SimplePowerSink()
        s.ModelTag = "load_" + ld.name
        s.nodePowerOut = -float(ld.power_W)
        sim.AddModelToTask(task, s, 30)
        sinks.append((ld, s))
    if sinks:
        used("simplePowerSink")

    comms = sc.spacecraft.comms
    tx_sink = None
    if comms.enabled:
        tx_sink = simplePowerSink.SimplePowerSink()
        tx_sink.ModelTag = "transmitter"
        tx_sink.nodePowerOut = -float(comms.transmitter_power_W)
        sim.AddModelToTask(task, tx_sink, 30)

    bat = simpleBattery.SimpleBattery()
    bat.ModelTag = "battery"
    cap_J = sc.spacecraft.battery.capacity_Wh * 3600.0
    bat.storageCapacity = cap_J
    bat.storedCharge_Init = cap_J * sc.spacecraft.battery.initial_soc
    for p in panels:
        bat.addPowerNodeToModel(p.nodePowerOutMsg)
    for _, s in sinks:
        bat.addPowerNodeToModel(s.nodePowerOutMsg)
    for p in rw_power_objs:
        bat.addPowerNodeToModel(p.nodePowerOutMsg)
    if tx_sink is not None:
        bat.addPowerNodeToModel(tx_sink.nodePowerOutMsg)
    losses = None
    if sc.spacecraft.power_losses.any:
        used_power = [s.nodePowerOutMsg for _, s in sinks] + [p.nodePowerOutMsg for p in rw_power_objs]
        losses = _make_losses(sc.spacecraft.power_losses, [p.nodePowerOutMsg for p in panels],
                              used_power + ([tx_sink.nodePowerOutMsg] if tx_sink is not None else []))
        bat.addPowerNodeToModel(losses.nodePowerOutMsg)
        sim.AddModelToTask(task, losses, 20)
    sim.AddModelToTask(task, bat, 10)
    used("simpleBattery")

    # Operations scheduler (our own Basilisk Python module): switches conditional loads, sheds load at
    # low charge, runs the data budget / downlink, and applies injected failures.
    switcher = None
    if comms.enabled or sc.failures or sc.spacecraft.attitude.plan or any(ld.power_W > 0 for ld, _ in sinks):
        switcher = _make_scheduler(sc, sinks, panels, tx_sink, bat, ecl, gs_objs, tg_objs, step_s, scObj, sunMsg)
        sim.AddModelToTask(task, switcher, 35)

    # ------------------------------------------------------------------ recorders
    rec = {
        "sc": scObj.scStateOutMsg.recorder(out_ns),
        "earth": earthMsg.recorder(out_ns),
        "sun": sunMsg.recorder(out_ns),
        "eclipse": ecl.eclipseOutMsgs[0].recorder(out_ns),
        "battery": bat.batPowerOutMsg.recorder(out_ns),
        "panels": [p.nodePowerOutMsg.recorder(out_ns) for p in panels],
        "loads": [s.nodePowerOutMsg.recorder(out_ns) for _, s in sinks],
        "rw_power": [p.nodePowerOutMsg.recorder(out_ns) for p in rw_power_objs],
        "access": [g.accessOutMsgs[0].recorder(out_ns) for g in gs_objs],
        "target_access": [g.accessOutMsgs[0].recorder(out_ns) for g in tg_objs],
        "losses": losses.nodePowerOutMsg.recorder(out_ns) if losses is not None else None,
        "tx": tx_sink.nodePowerOutMsg.recorder(out_ns) if tx_sink is not None else None,
        "guid": guid_rec,
        "wheels": wheel_rec,
    }
    for k, v in rec.items():
        if v is None or k in ("guid", "wheels"):
            continue
        for r in v if isinstance(v, list) else [v]:
            sim.AddModelToTask(task, r)

    keep += [scObj, spiceObj, ephem, ecl, nav, bat, panels, sinks, gs_objs, tg_objs, rw_power_objs, switcher,
             ref_msg, tx_sink, losses]
    rec["plan"] = plan
    rec["sched"] = switcher  # read its data log after the run (added after the recorder loop)
    meta["load_names"] = [ld.name for ld, _ in sinks]
    meta["panel_names"] = [p.name for p in sc.spacecraft.solar_panels]
    meta["station_names"] = [g.name for g in sc.ground_stations]
    meta["has_rw"] = bool(rw_power_objs)
    stop_ns = macros.sec2nano(simcfg.duration_hours * 3600.0)
    return BuiltSim(sim=sim, stop_ns=stop_ns, recorders=rec, meta=meta, keep=keep)


def _make_ref_predictor(ref_msg, step_s, use_rate=False):
    """Basilisk Python module: attitude reference propagated forward by one integration step."""
    from Basilisk.architecture import messaging, sysModel

    from .pointing import rotation_vector

    def mrp_to_dcm(q):
        q = np.asarray(q, float)
        s2 = q @ q
        qx = np.array([[0, -q[2], q[1]], [q[2], 0, -q[0]], [-q[1], q[0], 0]])
        return np.eye(3) + (8 * qx @ qx - 4 * (1 - s2) * qx) / (1 + s2) ** 2

    class RefPredictor(sysModel.SysModel):
        def __init__(self):
            super().__init__()
            self.ModelTag = "attRefPredictor"
            self.inMsg = messaging.AttRefMsgReader()
            self.attRefOutMsg = messaging.AttRefMsg()
            self.prev = None

        def Reset(self, CurrentSimNanos):
            self.prev = None

        def UpdateState(self, CurrentSimNanos):
            # Constant-rate extrapolation from the last two references: C(t+dt) = C(t) [C(t-dt)^T C(t)].
            # Works for every guidance module (some do not output a usable omega_RN_N). Large jumps
            # (> 20 deg per step, e.g. the initial slew) are not extrapolated.
            r = self.inMsg()
            C = mrp_to_dcm(r.sigma_RN)
            Cn = C
            if use_rate:
                w = np.array(r.omega_RN_N, float)
                th = np.linalg.norm(w) * step_s
                if th > 1e-12:
                    k = w / np.linalg.norm(w)
                    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
                    Cn = C @ (np.eye(3) - math.sin(th) * K + (1 - math.cos(th)) * K @ K)
            elif self.prev is not None:
                M = self.prev.T @ C
                cos_th = max(-1.0, min(1.0, (np.trace(M) - 1) / 2))
                if cos_th > math.cos(math.radians(20)):
                    Cn = C @ M
            self.prev = C
            out = messaging.AttRefMsgPayload()
            out.sigma_RN = list(_dcm_to_mrp(Cn))
            if use_rate:
                out.omega_RN_N, out.domega_RN_N = list(r.omega_RN_N), list(r.domega_RN_N)
            else:
                # locationPointing derives its rate from the body's own rate, which here is the rate it asked for a step
                # ago: whatever it got wrong on the first step would stay for good. Use the turn actually made.
                out.omega_RN_N = list(rotation_vector(C, Cn) / step_s)
            self.attRefOutMsg.write(out, CurrentSimNanos, self.moduleID)

    m = RefPredictor()
    m.inMsg.subscribeTo(ref_msg)
    return m


def _make_first_attitude(att, p_hat, BcB, orbit, earth_msg, sun_msg, site, out_msg):
    """Basilisk Python module: writes the attitude at the first instant, which the guidance law only knows one step later.
    Without it the satellite would spend its first step in an arbitrary attitude."""
    from Basilisk.architecture import messaging, sysModel

    r, v = np.array(orbit.r_N, float), np.array(orbit.v_N, float)

    class FirstAttitude(sysModel.SysModel):
        def __init__(self):
            super().__init__()
            self.ModelTag = "firstAttitude"
            self.earthIn, self.sunIn = messaging.SpicePlanetStateMsgReader(), messaging.SpicePlanetStateMsgReader()
            self.done = False

        def Reset(self, CurrentSimNanos):
            self.done = False

        def UpdateState(self, CurrentSimNanos):
            if self.done:
                return
            self.done = True
            out = messaging.AttRefMsgPayload()
            if att.mode == "inertial":
                out.sigma_RN = list(att.inertial_mrp)
            elif att.mode == "nadir_pointing":
                h = np.cross(r, v)
                x, z = _unit(r), _unit(h)
                out.sigma_RN = list(_dcm_to_mrp(BcB.T @ np.vstack([x, np.cross(z, x), z])))
                out.omega_RN_N = list(h / (r @ r))
            else:
                earth = self.earthIn()
                to = np.array(self.sunIn().PositionVector, float) if site is None else (
                    np.array(earth.PositionVector, float) + np.array(earth.J20002Pfix, float).reshape(3, 3).T @ np.asarray(site, float))
                out.sigma_RN = list(_dcm_to_mrp(_shortest_turn(p_hat, _unit(to - r))))
            out_msg.write(out, CurrentSimNanos, self.moduleID)

    m = FirstAttitude()
    m.earthIn.subscribeTo(earth_msg)
    m.sunIn.subscribeTo(sun_msg)
    return m


def _shortest_turn(a_B, a_N):
    """[BN] that puts body axis a_B along a_N by the shortest turn from the inertial axes."""
    c, w = float(np.dot(a_N, a_B)), np.cross(a_N, a_B)
    if c < -1 + 1e-9:  # half a turn about any axis at right angles
        k = _unit(np.cross(a_B, [1.0, 0, 0] if abs(a_B[0]) < 0.9 else [0, 1.0, 0]))
        return 2 * np.outer(k, k) - np.eye(3)
    K = np.array([[0, -w[2], w[1]], [w[2], 0, -w[0]], [-w[1], w[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def loss_W(gen, con, ls):
    """Power lost between panels, battery and loads. Works on numbers and arrays."""
    net = ls.array_to_bus * gen - con
    stored = np.where(net > 0, net * ls.battery_charge, net / ls.battery_discharge)  # what the battery sees
    return gen - con - stored


def _make_losses(ls, gen_msgs, use_msgs):
    """Basilisk Python module: a power node that draws what the regulators and the battery lose."""
    from Basilisk.architecture import messaging, sysModel

    class PowerLoss(sysModel.SysModel):
        def __init__(self):
            super().__init__()
            self.ModelTag = "powerLosses"
            self.nodePowerOutMsg = messaging.PowerNodeUsageMsg()
            self.gen = [m.addSubscriber() for m in gen_msgs]
            self.use = [m.addSubscriber() for m in use_msgs]

        def UpdateState(self, CurrentSimNanos):
            gen = sum(m().netPower for m in self.gen)
            con = -sum(m().netPower for m in self.use)
            out = messaging.PowerNodeUsageMsgPayload()
            out.netPower = -float(loss_W(gen, con, ls))
            self.nodePowerOutMsg.write(out, CurrentSimNanos, self.moduleID)

    return PowerLoss()


def _make_wheel_limiter(torque_msg, speed_msg, step_s, spin_inertia):
    """Basilisk Python module: trims motor torque so no wheel passes its maximum speed within one step."""
    from Basilisk.architecture import messaging, sysModel

    class WheelLimiter(sysModel.SysModel):
        def __init__(self):
            super().__init__()
            self.ModelTag = "wheelLimiter"
            self.torqueIn = messaging.ArrayMotorTorqueMsgReader()
            self.speedIn = messaging.RWSpeedMsgReader()
            self.outMsg = messaging.ArrayMotorTorqueMsg()

        def Reset(self, CurrentSimNanos):
            self.outMsg.write(messaging.ArrayMotorTorqueMsgPayload(), CurrentSimNanos, self.moduleID)

        def UpdateState(self, CurrentSimNanos):
            u = list(self.torqueIn().motorTorque)[:3]
            w = list(self.speedIn().wheelSpeeds)[:3]
            k = spin_inertia / step_s
            out = messaging.ArrayMotorTorqueMsgPayload()
            out.motorTorque = [min(max(ui, k * (-WHEEL_MAX_RAD_S - wi)), k * (WHEEL_MAX_RAD_S - wi)) for ui, wi in zip(u, w)]
            self.outMsg.write(out, CurrentSimNanos, self.moduleID)

    m = WheelLimiter()
    m.torqueIn.subscribeTo(torque_msg)
    m.speedIn.subscribeTo(speed_msg)
    return m


def _active(f, t_h):
    return f.start_hours <= t_h and (f.end_hours is None or t_h < f.end_hours)


def _make_scheduler(sc, sinks, panels, tx_sink, bat, ecl, gs_objs, tg_objs, step_s, scObj, sunMsg):
    """Basilisk Python module that runs spacecraft operations each step.

    * conditional loads (sunlight / eclipse / ground pass / over target / never)
    * load shedding with 5-point hysteresis when the battery is low
    * data budget: payload + housekeeping data into storage, downlink during passes, overflow loss
    * dead battery: everything is off at zero charge, and comes back once charge reaches 5 %
    * injected failures (panel off/degraded, battery capacity loss, stuck/failed loads,
      ground-station outage, transmitter failure)

    Inputs are read from the previous step's messages (battery, eclipse, access), so switching lags by one
    integration step - the same as a real flight-software loop reading last-cycle telemetry.
    """
    from Basilisk.architecture import messaging, sysModel

    from .link import LinkModel

    comms = sc.spacecraft.comms
    link = LinkModel(comms.link) if comms.enabled and comms.link else None
    ant_B = _unit(comms.link.antenna_axis_body) if link else None
    aim = {r.when: (_unit(r.axis_body), math.cos(math.radians(r.tolerance_deg))) for r in sc.spacecraft.attitude.plan}
    st_gt = [g.g_over_t_dBK for g in sc.ground_stations]
    failures = list(sc.failures)
    st_names = [g.name for g in sc.ground_stations]
    dl_idx = [i for i, n in enumerate(st_names) if comms.stations is None or n in comms.stations]
    panel_specs = list(sc.spacecraft.solar_panels)
    cap_nom_J = sc.spacecraft.battery.capacity_Wh * 3600.0
    init_soc = sc.spacecraft.battery.initial_soc

    st_geo = [(vertical_tilt_rad(g.lat_deg, g.alt_m), math.radians(g.min_elevation_deg)) for g in sc.ground_stations]
    tg_geo = [(vertical_tilt_rad(g.lat_deg, g.alt_m), math.radians(g.min_elevation_deg)) for g in sc.targets]

    not_before: dict = {}  # site -> the earliest time it could come into view

    def visible(msg, geo, t):
        """Geodetic elevation above the mask (same test the pass table uses). A satellite below the horizon by a height h needs
        at least h / speed to rise above it. No orbit around the Earth is faster than 11.2 km/s, so until then nothing is read."""
        if t < not_before.get(id(msg), -1.0):
            return False
        a = msg()
        if a.elevation < geo[1] - abs(geo[0]) - 1e-6:  # the tilt between the two verticals cannot lift it above the mask
            if geo[1] >= 0 and a.slantRange > 0:
                below = -a.slantRange * (math.sin(a.elevation) + abs(geo[0]) + 1e-3)
                not_before[id(msg)] = t + below / (11300.0 + 7.3e-5 * a.slantRange) - 2 * step_s
            return False
        return math.asin(max(-1.0, min(1.0, math.cos(geo[0]) * math.sin(a.elevation)
                                       + math.sin(geo[0]) * math.cos(a.elevation) * math.cos(a.azimuth)))) >= geo[1]

    class OpsScheduler(sysModel.SysModel):
        def __init__(self):
            super().__init__()
            self.ModelTag = "opsScheduler"
            self.eclInMsg = messaging.EclipseMsgReader()
            self.batInMsg = messaging.PowerStorageStatusMsgReader()
            self.accInMsgs = []
            self.tgtInMsgs = []
            self.tgStateMsgs = []
            self.sunInMsg = messaging.SpicePlanetStateMsgReader()
            self.loadMsgs = []
            self.panelMsgs = []
            self.txMsg = None
            self.shed = [False] * len(sinks)
            self.said: dict = {}
            self.storage_kbit = comms.initial_storage_MB * 8000.0
            self.cap_kbit = comms.storage_capacity_MB * 8000.0
            self.gen_kbit = 0.0
            self.down_kbit = 0.0
            self.lost_kbit = 0.0
            self.cap_total_kbit = 0.0  # what the ground segment could have taken, whether or not data was waiting
            self.contact_since = [None] * len(st_names)
            self.scInMsg = messaging.SCStatesMsgReader()
            self.gsInMsgs = []
            self.dead = False
            self.last_t = None
            self.log = {"t": [], "dead": [], "storage_MB": [], "generated_MB": [], "downlinked_MB": [], "lost_MB": [],
                        "tx_on": [], "shed": [], "capacity_MB": [], "tx_station": [], "link_rate_kbps": [],
                        "link_margin_dB": [], "off_axis_deg": [], "best_station": [], "unserved_W": [], "aimed_stations": [], "aimed_targets": []}

        def Reset(self, CurrentSimNanos):
            pass

        def _cos_off(self, s, axis_B, site_msg):
            """Cosine of the angle between a body axis and the direction to a site."""
            los = np.asarray(site_msg().r_LN_N, float) - np.asarray(s.r_BN_N, float)
            q = np.asarray(s.sigma_BN, float)
            s2 = float(q @ q)
            x1 = np.cross(q, axis_B)  # [BN]^T applied to a body vector (MRP rotation)
            axis_N = axis_B + (8 * np.cross(q, x1) + 4 * (1 - s2) * x1) / (1 + s2) ** 2
            return max(-1.0, min(1.0, float(axis_N @ los) / math.sqrt(float(los @ los))))

        def _aimed(self, when, i, msgs):
            """On target, if the pointing plan has a rule for this kind of site (always true without one)."""
            return when not in aim or self._cos_off(self.scInMsg(), aim[when][0], msgs[i]) >= aim[when][1]

        def _link(self, i):
            """(net rate kbit/s, margin dB, angle off the antenna axis) to station i with the current range and attitude."""
            a, s = self.accInMsgs[i](), self.scInMsg()
            el = math.degrees(math.asin(max(-1.0, min(1.0, math.cos(st_geo[i][0]) * math.sin(a.elevation)
                              + math.sin(st_geo[i][0]) * math.cos(a.elevation) * math.cos(a.azimuth)))))
            off = math.degrees(math.acos(self._cos_off(s, ant_B, self.gsInMsgs[i])))
            return *link.best_mode(link.cn0(a.slantRange, el, off, st_gt[i])), off

        def _lit(self, i):
            """Is the Sun high enough at target i? (geocentric vertical: within 0.2 deg of the geodetic one)"""
            lim = sc.targets[i].min_sun_elevation_deg
            if lim is None:
                return True
            up = np.asarray(self.tgStateMsgs[i]().r_LN_N, float)
            s = np.asarray(self.sunInMsg().PositionVector, float) - up
            return float(up @ s) >= math.sin(math.radians(lim)) * math.sqrt(float(up @ up) * float(s @ s))

        def _write(self, msg, on, t):
            if self.said.get(id(msg)) == on:  # a message keeps its value until it is written again
                return
            self.said[id(msg)] = on
            pl = messaging.DeviceStatusMsgPayload()
            pl.deviceStatus = 1 if on else 0
            msg.write(pl, t, self.moduleID)

        def UpdateState(self, CurrentSimNanos):
            t_s = CurrentSimNanos * 1e-9
            t_h = t_s / 3600.0
            payload = self.eclInMsg()
            illum = getattr(payload, "illuminationFactor", None)
            if illum is None:
                illum = payload.shadowFactor
            act = [f for f in failures if _active(f, t_h)]
            out_st = {f.target for f in act if f.type == "station_outage"}
            all_out = any(f.type == "station_outage" and not f.target for f in act)
            st_acc = [visible(m, st_geo[i], t_s) and not all_out and st_names[i] not in out_st
                      for i, m in enumerate(self.accInMsgs)]
            in_pass = any(st_acc)
            on_tgt = tuple(i for i, m in enumerate(self.tgtInMsgs)
                           if visible(m, tg_geo[i], t_s) and self._lit(i) and self._aimed("target_access", i, self.tgStateMsgs))
            over_tgt = bool(on_tgt)
            on_st = tuple(i for i, ok in enumerate(st_acc) if ok and self._aimed("ground_pass", i, self.gsInMsgs))
            if self.batInMsg.isWritten():
                b = self.batInMsg()
                soc = b.storageLevel / b.storageCapacity if b.storageCapacity > 0 else 0.0
            else:
                soc = init_soc

            if soc <= 1e-6:
                self.dead = True
            elif soc >= RESTART_SOC:
                self.dead = False
            dt = 0.0 if self.last_t is None else t_s - self.last_t  # nothing has elapsed at the first call
            self.last_t = t_s

            # battery capacity loss (runtime change of the Basilisk battery's capacity)
            loss = max([f.fraction for f in act if f.type == "battery_capacity_loss"], default=0.0)
            bat.storageCapacity = cap_nom_J * (1.0 - loss)

            # panels
            for k, (spec, p) in enumerate(zip(panel_specs, panels)):
                dead = any(f.type == "panel_failure" and (not f.target or f.target == spec.name) for f in act)
                deg = max([f.fraction for f in act if f.type == "panel_degradation"
                           and (not f.target or f.target == spec.name)], default=0.0)
                p.panelEfficiency = spec.efficiency * (1.0 - deg)
                self._write(self.panelMsgs[k], not dead, CurrentSimNanos)

            # loads
            rate_kbps = comms.housekeeping_kbps if comms.enabled and not self.dead else 0.0
            n_shed, unserved = 0, 0.0
            for k, ((ld, _), msg) in enumerate(zip(sinks, self.loadMsgs)):
                want = {"always": True, "sunlight": illum > 0.5, "eclipse": illum <= 0.5,
                        "ground_pass": in_pass, "target_access": over_tgt, "never": False}[ld.when]
                if ld.min_soc > 0:
                    if soc < ld.min_soc:
                        self.shed[k] = True
                    elif soc > ld.min_soc + 0.05:
                        self.shed[k] = False
                    if self.shed[k]:
                        want = False
                        n_shed += 1
                if any(f.type == "load_failure" and (not f.target or f.target == ld.name) for f in act):
                    want = False
                if any(f.type == "load_stuck_on" and (not f.target or f.target == ld.name) for f in act):
                    want = True
                if want and self.dead:
                    want, unserved = False, unserved + ld.power_W
                self._write(msg, want, CurrentSimNanos)
                if want:
                    rate_kbps += ld.data_rate_kbps

            # data budget
            tx = False
            rate, margin, off, best = 0.0, float("nan"), float("nan"), -1
            if comms.enabled:
                tx_dead = any(f.type == "transmitter_failure" for f in act)
                for i in dl_idx:
                    if not st_acc[i]:
                        self.contact_since[i] = None
                        continue
                    if self.contact_since[i] is None:
                        self.contact_since[i] = t_s
                    r_i, m_i, off_i = self._link(i) if link else (comms.downlink_rate_kbps if i in on_st else 0.0, float("nan"), float("nan"))
                    if t_s - self.contact_since[i] < comms.acquisition_s:
                        r_i = 0.0
                    if best < 0 or r_i > rate or (r_i == rate and m_i > margin):
                        rate, margin, off, best = r_i, m_i, off_i, i
                if tx_dead or self.dead:
                    rate = 0.0
                self.cap_total_kbit += rate * dt
                gen = rate_kbps * dt
                self.gen_kbit += gen
                self.storage_kbit += gen
                if rate > 0 and soc >= comms.min_soc and self.storage_kbit > 0:
                    sent = min(self.storage_kbit, rate * dt)
                    self.storage_kbit -= sent
                    self.down_kbit += sent
                    tx = True
                if self.storage_kbit > self.cap_kbit:
                    self.lost_kbit += self.storage_kbit - self.cap_kbit
                    self.storage_kbit = self.cap_kbit
                self._write(self.txMsg, tx, CurrentSimNanos)

            L = self.log
            L["t"].append(t_s)
            L["dead"].append(1.0 if self.dead else 0.0)
            L["storage_MB"].append(self.storage_kbit / 8000.0)
            L["generated_MB"].append(self.gen_kbit / 8000.0)
            L["downlinked_MB"].append(self.down_kbit / 8000.0)
            L["lost_MB"].append(self.lost_kbit / 8000.0)
            L["tx_on"].append(1.0 if tx else 0.0)
            L["shed"].append(float(n_shed))
            L["unserved_W"].append(unserved)
            L["capacity_MB"].append(self.cap_total_kbit / 8000.0)
            L["tx_station"].append(best if tx else -1)
            L["best_station"].append(best if rate > 0 else -1)
            L["link_rate_kbps"].append(rate)
            L["link_margin_dB"].append(margin)
            L["off_axis_deg"].append(off)
            L["aimed_stations"].append(on_st)
            L["aimed_targets"].append(on_tgt)

    sw = OpsScheduler()
    sw.eclInMsg.subscribeTo(ecl.eclipseOutMsgs[0])
    sw.batInMsg.subscribeTo(bat.batPowerOutMsg)
    sw.scInMsg.subscribeTo(scObj.scStateOutMsg)
    sw.sunInMsg.subscribeTo(sunMsg)
    for g in gs_objs:
        r = messaging.AccessMsgReader()
        r.subscribeTo(g.accessOutMsgs[0])
        sw.accInMsgs.append(r)
        r = messaging.GroundStateMsgReader()
        r.subscribeTo(g.currentGroundStateOutMsg)
        sw.gsInMsgs.append(r)
    for g in tg_objs:
        r = messaging.AccessMsgReader()
        r.subscribeTo(g.accessOutMsgs[0])
        sw.tgtInMsgs.append(r)
        r = messaging.GroundStateMsgReader()
        r.subscribeTo(g.currentGroundStateOutMsg)
        sw.tgStateMsgs.append(r)

    def status_msg(initial_on):
        m = messaging.DeviceStatusMsg()
        pl = messaging.DeviceStatusMsgPayload()
        pl.deviceStatus = 1 if initial_on else 0
        m.write(pl)
        return m

    for ld, s in sinks:
        m = status_msg(ld.when in ("always", "sunlight"))
        s.nodeStatusInMsg.subscribeTo(m)
        sw.loadMsgs.append(m)
    for p in panels:
        m = status_msg(True)
        p.nodeStatusInMsg.subscribeTo(m)
        sw.panelMsgs.append(m)
    if tx_sink is not None:
        sw.txMsg = status_msg(False)
        tx_sink.nodeStatusInMsg.subscribeTo(sw.txMsg)
    return sw
