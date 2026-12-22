"""Scenario -> Basilisk simulation compiler.

`build(scenario)` turns a validated `Scenario` into a ready-to-run Basilisk simulation and a
set of recorders. Every physics model here is a stock Basilisk module; this file only wires
them together (the same way Basilisk's own example scripts do) and converts units.

Basilisk modules used (see https://avslab.github.io/basilisk/):
  spacecraft.Spacecraft, simIncludeGravBody (point mass / J2 / GGM03S spherical harmonics),
  spiceInterface (DE430 ephemerides, Earth orientation), ephemerisConverter, eclipse,
  exponentialAtmosphere + dragDynamicEffector, simpleNav, locationPointing, hillPoint,
  attRefCorrection, inertial3D, attTrackingError, mrpFeedback, rwMotorTorque,
  reactionWheelStateEffector (+ simIncludeRW), ReactionWheelPower, simpleSolarPanel,
  simplePowerSink, simpleBattery, groundLocation.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import timezone

import numpy as np

from .schema import Scenario, SunSynchronousOrbit, TleOrbit

MU_EARTH = 3.98600436e14  # m^3/s^2 (Basilisk createEarth() value)
R_EARTH = 6378136.6  # m (Basilisk's REQ_EARTH)
J2_EARTH = 1.0826267e-3
OMEGA_SUN_SYNC = 2 * math.pi / (365.2421897 * 86400.0)  # rad/s, mean motion of the Sun

# Vallado (2013) Table 8-4 exponential atmosphere bands: base altitude [km], density [kg/m^3], scale height [km]
_VALLADO_BANDS = [
    (150, 2.070e-9, 22.523), (180, 5.464e-10, 29.740), (200, 2.789e-10, 37.105),
    (250, 7.248e-11, 45.546), (300, 2.418e-11, 53.628), (350, 9.518e-12, 53.298),
    (400, 3.725e-12, 58.515), (450, 1.585e-12, 60.828), (500, 6.967e-13, 63.822),
    (600, 1.454e-13, 71.835), (700, 3.614e-14, 88.667), (800, 1.170e-14, 124.64),
    (900, 5.245e-15, 181.05), (1000, 3.019e-15, 268.00),
]


def atmosphere_band(alt_km: float) -> tuple[float, float]:
    """Return (baseDensity at the planet surface, scaleHeight) in SI for Basilisk's exponential model,
    fitted so the density matches the Vallado band that contains `alt_km`."""
    band = _VALLADO_BANDS[0]
    for b in _VALLADO_BANDS:
        if alt_km >= b[0]:
            band = b
    h0, rho0, H = band
    H_m = H * 1e3
    base = rho0 * math.exp(h0 * 1e3 / H_m)
    return base, H_m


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


def sun_right_ascension_deg(dt) -> float:
    """Low-precision apparent right ascension of the Sun (Astronomical Almanac), ~0.01 deg.
    Only used to place the ascending node for a requested local time (LTAN)."""
    jd = dt.timestamp() / 86400.0 + 2440587.5
    n = jd - 2451545.0
    L = math.radians((280.460 + 0.9856474 * n) % 360)
    g = math.radians((357.528 + 0.9856003 * n) % 360)
    lam = L + math.radians(1.915) * math.sin(g) + math.radians(0.020) * math.sin(2 * g)
    eps = math.radians(23.439 - 0.0000004 * n)
    return math.degrees(math.atan2(math.cos(eps) * math.sin(lam), math.cos(lam))) % 360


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

        try:
            sats = tleHandling.satTle2elem(_write_tmp_tle(o))
        except Exception as exc:  # checksum / format errors
            raise ValueError(f"Could not parse the TLE: {exc}") from exc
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
    if isinstance(o, SunSynchronousOrbit):
        a = R_EARTH + o.altitude_km * 1e3
        e = 0.0
        i = sun_sync_inclination_deg(a, e)
        # Ascending node local time: RAAN = RA_sun + 15 deg/h * (LTAN - 12 h)
        raan = (sun_right_ascension_deg(sc.simulation.start_utc) + 15.0 * (o.ltan_hours - 12.0)) % 360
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
                                     exponentialAtmosphere, groundLocation, reactionWheelStateEffector,
                                     simpleBattery, simpleNav, simplePowerSink, simpleSolarPanel, spacecraft)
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
    step_ns = macros.sec2nano(simcfg.step_s)
    out_step_s = simcfg.output_step_s or min(max(simcfg.step_s, 1.0), 30.0)
    out_step_s = max(out_step_s, simcfg.step_s)
    out_ns = macros.sec2nano(out_step_s)
    meta["output_step_s"] = out_step_s

    sim = SimulationBaseClass.SimBaseClass()
    proc = sim.CreateNewProcess("dynProcess")
    task = "dynTask"
    proc.addTask(sim.CreateNewTask(task, step_ns))

    orbit = initial_orbit(sc)
    start = simcfg.start_utc
    if orbit.epoch_override is not None:
        start = orbit.epoch_override
        meta["warnings"].append(
            f"Simulation starts at the TLE epoch ({start.isoformat()}), not the scenario start time."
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

    ephem = ephemerisConverter.EphemerisConverter()
    ephem.ModelTag = "ephem"
    ephem.addSpiceInputMsg(earthMsg)
    ephem.addSpiceInputMsg(sunMsg)
    sim.AddModelToTask(task, ephem, 199)
    used("ephemerisConverter")

    # ------------------------------------------------------------------ drag
    if env.drag:
        alt_km = (orbit.a_m - R_EARTH) / 1e3
        atmo = exponentialAtmosphere.ExponentialAtmosphere()
        atmo.ModelTag = "atmosphere"
        atmo.planetRadius = R_EARTH
        atmo.baseDensity, atmo.scaleHeight = atmosphere_band(alt_km)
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
        used("exponentialAtmosphere", "dragDynamicEffector")
        meta["warnings"].append(
            "Drag uses an exponential atmosphere fitted at the initial altitude (Vallado band); "
            "solar-activity effects are not modelled."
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
    gs_objs = []
    for gs in sc.ground_stations:
        g = groundLocation.GroundLocation()
        g.ModelTag = "gs_" + gs.name
        g.planetRadius = R_EARTH
        g.specifyLocation(math.radians(gs.lat_deg), math.radians(gs.lon_deg), gs.alt_m)
        g.minimumElevation = math.radians(gs.min_elevation_deg)
        g.planetInMsg.subscribeTo(earthMsg)
        g.addSpacecraftToModel(scObj.scStateOutMsg)
        sim.AddModelToTask(task, g, 95)
        gs_objs.append(g)
    tg_objs = []
    for tg in sc.targets:
        g = groundLocation.GroundLocation()
        g.ModelTag = "target_" + tg.name
        g.planetRadius = R_EARTH
        g.specifyLocation(math.radians(tg.lat_deg), math.radians(tg.lon_deg), tg.alt_m)
        g.minimumElevation = math.radians(tg.min_elevation_deg)
        g.planetInMsg.subscribeTo(earthMsg)
        g.addSpacecraftToModel(scObj.scStateOutMsg)
        sim.AddModelToTask(task, g, 95)
        tg_objs.append(g)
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
        scObj.hub.sigma_BNInit = [[0.0], [0.0], [0.0]]
        scObj.hub.omega_BN_BInit = [[math.radians(w)] for w in att.tumble_rate_deg_s]

    rw_power_objs = []
    guid_rec = None
    if ref_msg is not None and att.control == "ideal":
        # The spacecraft applies the reference written in the previous step (computed from the previous state),
        # i.e. a one-step lag (0.6 deg for nadir pointing at a 10 s step). A small predictor propagates the
        # reference forward by one step using its own angular rate, removing that lag.
        # hillPoint/inertial3D publish an exact reference rate; locationPointing does not, so use finite differences.
        pred = _make_ref_predictor(ref_msg, simcfg.step_s,
                                   use_rate=att.mode in ("nadir_pointing", "inertial"))
        sim.AddModelToTask(task, pred, 75)
        scObj.attRefInMsg.subscribeTo(pred.attRefOutMsg)
        keep.append(pred)
        meta["attitude_model"] = "ideal (prescribed) attitude: the body follows the guidance law exactly"
    elif ref_msg is not None:
        # Closed loop: attTrackingError -> mrpFeedback -> rwMotorTorque -> reaction wheels
        I = np.array(sc.spacecraft.inertia_kg_m2)
        rwFactory = simIncludeRW.rwFactory()
        for axis in ([1, 0, 0], [0, 1, 0], [0, 0, 1]):
            rwFactory.create("custom", axis, Omega=0.0, Omega_max=6000.0, u_max=att.wheel_max_torque_Nm,
                             Js=att.wheel_max_momentum_Nms / (6000.0 * 2 * math.pi / 60.0),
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
        rwEff.rwMotorCmdInMsg.subscribeTo(mt.rwMotorTorqueOutMsg)
        sim.AddModelToTask(task, mt, 50)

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
    sim.AddModelToTask(task, bat, 10)
    used("simpleBattery")

    # Operations scheduler (our own Basilisk Python module): switches conditional loads, sheds load at
    # low charge, runs the data budget / downlink, and applies injected failures.
    switcher = None
    needs_sched = (
        any(ld.when != "always" or ld.min_soc > 0 or ld.data_rate_kbps > 0 for ld, _ in sinks)
        or comms.enabled or bool(sc.failures)
    )
    if needs_sched:
        switcher = _make_scheduler(sc, sinks, panels, tx_sink, bat, ecl, gs_objs, tg_objs, simcfg.step_s)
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
        "tx": tx_sink.nodePowerOutMsg.recorder(out_ns) if tx_sink is not None else None,
        "guid": guid_rec,
    }
    for k, v in rec.items():
        if v is None or k == "guid":
            continue
        for r in v if isinstance(v, list) else [v]:
            sim.AddModelToTask(task, r)

    keep += [scObj, spiceObj, ephem, ecl, nav, bat, panels, sinks, gs_objs, tg_objs, rw_power_objs, switcher,
             ref_msg, tx_sink]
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
            out.omega_RN_N = list(r.omega_RN_N)
            out.domega_RN_N = list(r.domega_RN_N)
            self.attRefOutMsg.write(out, CurrentSimNanos, self.moduleID)

    m = RefPredictor()
    m.inMsg.subscribeTo(ref_msg)
    return m


def _active(f, t_h):
    return f.start_hours <= t_h and (f.end_hours is None or t_h < f.end_hours)


def _make_scheduler(sc, sinks, panels, tx_sink, bat, ecl, gs_objs, tg_objs, step_s):
    """Basilisk Python module that runs spacecraft operations each step.

    * conditional loads (sunlight / eclipse / ground pass / over target / never)
    * load shedding with 5-point hysteresis when the battery is low
    * data budget: payload + housekeeping data into storage, downlink during passes, overflow loss
    * injected failures (panel off/degraded, battery capacity loss, stuck/failed loads,
      ground-station outage, transmitter failure)

    Inputs are read from the previous step's messages (battery, eclipse, access), so switching lags by one
    integration step - the same as a real flight-software loop reading last-cycle telemetry.
    """
    from Basilisk.architecture import messaging, sysModel

    comms = sc.spacecraft.comms
    failures = list(sc.failures)
    st_names = [g.name for g in sc.ground_stations]
    dl_idx = [i for i, n in enumerate(st_names) if comms.stations is None or n in comms.stations]
    panel_specs = list(sc.spacecraft.solar_panels)
    cap_nom_J = sc.spacecraft.battery.capacity_Wh * 3600.0
    init_soc = sc.spacecraft.battery.initial_soc

    class OpsScheduler(sysModel.SysModel):
        def __init__(self):
            super().__init__()
            self.ModelTag = "opsScheduler"
            self.eclInMsg = messaging.EclipseMsgReader()
            self.batInMsg = messaging.PowerStorageStatusMsgReader()
            self.accInMsgs = []
            self.tgtInMsgs = []
            self.loadMsgs = []
            self.panelMsgs = []
            self.txMsg = None
            self.shed = [False] * len(sinks)
            self.storage_kbit = comms.initial_storage_MB * 8000.0
            self.cap_kbit = comms.storage_capacity_MB * 8000.0
            self.gen_kbit = 0.0
            self.down_kbit = 0.0
            self.lost_kbit = 0.0
            self.log = {"t": [], "storage_MB": [], "generated_MB": [], "downlinked_MB": [], "lost_MB": [],
                        "tx_on": [], "shed": []}

        def Reset(self, CurrentSimNanos):
            pass

        def _write(self, msg, on, t):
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
            st_acc = [bool(m().hasAccess) and not all_out and st_names[i] not in out_st
                      for i, m in enumerate(self.accInMsgs)]
            in_pass = any(st_acc)
            over_tgt = any(bool(m().hasAccess) for m in self.tgtInMsgs)
            if self.batInMsg.isWritten():
                b = self.batInMsg()
                soc = b.storageLevel / b.storageCapacity if b.storageCapacity > 0 else 0.0
            else:
                soc = init_soc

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
            rate_kbps = comms.housekeeping_kbps if comms.enabled else 0.0
            n_shed = 0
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
                self._write(msg, want, CurrentSimNanos)
                if want:
                    rate_kbps += ld.data_rate_kbps

            # data budget
            tx = False
            if comms.enabled:
                gen = rate_kbps * step_s
                self.gen_kbit += gen
                self.storage_kbit += gen
                tx_dead = any(f.type == "transmitter_failure" for f in act)
                can_dl = any(st_acc[i] for i in dl_idx) and not tx_dead and soc >= comms.min_soc
                if can_dl and self.storage_kbit > 0:
                    sent = min(self.storage_kbit, comms.downlink_rate_kbps * step_s)
                    self.storage_kbit -= sent
                    self.down_kbit += sent
                    tx = True
                if self.storage_kbit > self.cap_kbit:
                    self.lost_kbit += self.storage_kbit - self.cap_kbit
                    self.storage_kbit = self.cap_kbit
                self._write(self.txMsg, tx, CurrentSimNanos)

            L = self.log
            L["t"].append(t_s)
            L["storage_MB"].append(self.storage_kbit / 8000.0)
            L["generated_MB"].append(self.gen_kbit / 8000.0)
            L["downlinked_MB"].append(self.down_kbit / 8000.0)
            L["lost_MB"].append(self.lost_kbit / 8000.0)
            L["tx_on"].append(1.0 if tx else 0.0)
            L["shed"].append(float(n_shed))

    sw = OpsScheduler()
    sw.eclInMsg.subscribeTo(ecl.eclipseOutMsgs[0])
    sw.batInMsg.subscribeTo(bat.batPowerOutMsg)
    for g in gs_objs:
        r = messaging.AccessMsgReader()
        r.subscribeTo(g.accessOutMsgs[0])
        sw.accInMsgs.append(r)
    for g in tg_objs:
        r = messaging.AccessMsgReader()
        r.subscribeTo(g.accessOutMsgs[0])
        sw.tgtInMsgs.append(r)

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
