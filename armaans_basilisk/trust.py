"""Trust labels: which parts of a result are validated, and how.

Levels:
  validated   - stock Basilisk model, our wiring checked against a reference, and cross-checked
                against an independent tool or analytic answer (see validation/REPORT.md).
  first_order - stock Basilisk model with deliberately simple physics; fine for trade studies.
  app_logic   - logic written in this app (not Basilisk); unit-tested.
  caution     - known limitation for this configuration.
"""

from __future__ import annotations

from .schema import Scenario


def trust_labels(sc: Scenario, validation: dict | None = None) -> list[dict]:
    checks = {c["id"]: c for c in (validation or {}).get("checks", [])}

    def status(*ids):
        if not checks:
            return None
        got = [checks.get(i) for i in ids]
        if any(g is None for g in got):
            return None
        return all(g["passed"] for g in got)

    out = []
    env = sc.environment
    orbit_ok = status("two_body_vs_kepler", "j2_raan_drift", "translation_power_demo")
    out.append({
        "component": "Orbit propagation",
        "level": "validated" if (orbit_ok is not False and not env.drag) else "first_order",
        "detail": (
            "Basilisk numerical propagation (" + {"point_mass": "point-mass", "j2": "J2",
                                                    "spherical_harmonics": f"GGM03S {env.gravity_degree}x{env.gravity_degree}"}[env.gravity]
            + " gravity" + (", Sun/Moon third bodies" if env.sun_gravity or env.moon_gravity else "") + "). "
            "Basilisk agrees with GMAT/Orekit to ~1 m over 30 days without drag (AVS Lab comparison); "
            "our checks: analytic two-body and J2 node drift."
            + (" Drag uses average NRLMSIS 2.1 density for the expected solar activity - first-order." if env.drag else "")
        ),
    })
    if sc.orbit.type == "tle":
        out.append({"component": "TLE initial state", "level": "caution",
                    "detail": "The TLE's mean elements are converted to an osculating state once; Basilisk then propagates "
                              "numerically. Positions will drift from SGP4/CelesTrak predictions over days."})
    out.append({"component": "Eclipse (umbra/penumbra)",
                "level": "validated" if status("eclipse_vs_independent") is not False else "first_order",
                "detail": "Basilisk eclipse module (conical shadow, Earth + Moon) with DE430 ephemerides; cross-checked "
                          "against an independent shadow calculation using Skyfield's ephemeris."})
    if sc.ground_stations:
        out.append({"component": "Ground-station passes",
                    "level": "validated" if status("passes_vs_skyfield") is not False else "first_order",
                    "detail": "Basilisk groundLocation with WGS84 sites and a corrected Earth rotation angle. Pass times agree "
                              "with Skyfield to under 1 s for the same orbit. Real pass times also depend on how well you "
                              "know the orbit. "
                              "No terrain mask or antenna limits."})
    att = sc.spacecraft.attitude
    if att.mode != "tumbling":
        out.append({"component": "Attitude",
                    "level": "validated" if att.control == "ideal" and status("pointing_accuracy") is not False else "first_order",
                    "detail": ("Ideal pointing: the attitude follows Basilisk's guidance law exactly (kinematic, no actuator "
                               "limits). Checked: pointing axis aligns with target to <0.01 deg." if att.control == "ideal" else
                               "Closed-loop MRP feedback with three generic reaction wheels. Gains and wheel sizes are yours to "
                               "tune; treat pointing error as indicative, not a flight-software prediction.")})
    if att.plan:
        out.append({"component": "Pointing plan (turning to stations and targets)", "level": "app_logic",
                    "detail": f"This app's own Basilisk module. Turns are limited to {att.slew_rate_deg_s:g} deg/s and start early "
                              "enough to be on target in time; the roll about the aimed axis faces the panels to the Sun. It "
                              "turns for every site in reach, even in an outage or with no data waiting, and has no Sun or "
                              "star-tracker keep-out angles. "
                              + ("Turn acceleration is not limited." if att.control == "ideal" else "The wheels must follow it.")})
    out.append({"component": "Solar power", "level": "first_order",
                "detail": "Basilisk simpleSolarPanel: flux x cos(incidence) x area x efficiency x eclipse factor. "
                          "No self-shadowing or temperature effects; scale the efficiency for ageing. Checked against the "
                          "analytic formula."})
    ls = sc.spacecraft.power_losses
    out.append({"component": "Power conversion losses", "level": "first_order" if ls.any else "caution",
                "detail": (f"Fixed efficiencies: {ls.array_to_bus:.0%} from the panels to the loads, {ls.battery_charge:.0%} charging, "
                           f"{ls.battery_discharge:.0%} discharging. Real values change with load and temperature. Checked: charge "
                           "matches an independent integration. Charging losses are still counted while the battery is full.") if ls.any else
                "None are included, so the power margin and the battery charge are optimistic. Textbook values lose 15 % on the way "
                "from the panels to the loads and 35 % through the battery. Set them in the battery section."})
    out.append({"component": "Battery", "level": "first_order",
                "detail": "Basilisk simpleBattery: an ideal energy store clamped to [0, capacity]. No voltage, "
                          "temperature or depth-of-discharge effects. Checked: energy balance closes."})
    if any(ld.when != "always" or ld.min_soc > 0 for ld in sc.spacecraft.loads):
        out.append({"component": "Load switching & shedding", "level": "app_logic",
                    "detail": "Loads tied to sunlight/eclipse/passes/targets, and low-battery load shedding (5-point "
                              "hysteresis), are switched each step by this app's own Basilisk Python module. Checked: "
                              "switching follows illumination with a one-step lag."})
    if sc.targets:
        out.append({"component": "Imaging-target access", "level": "first_order",
                    "detail": "Basilisk groundLocation with the target's elevation mask (satellite high in the target's "
                              "sky), and its minimum sun elevation if you set one. Does not model sensor field of view, "
                              "slewing between targets or clouds."})
    if sc.spacecraft.comms.enabled:
        out.append({"component": "Data storage & downlink", "level": "app_logic",
                    "detail": "Bookkeeping by this app: payload + housekeeping data fill storage and leave during usable "
                              "passes, to one station at a time; overflow is lost. "
                              + ("The rate follows the RF link budget below." if sc.spacecraft.comms.link else
                                 "The rate is fixed - use an effective (net) rate, or add an RF link budget.")})
        if sc.spacecraft.comms.link:
            out.append({"component": "RF link budget", "level": "app_logic",
                        "detail": "Eb/N0 method ported from Satsheet; reproduces the published AMSAT/IARU NEUTRON-1 budget "
                                  "to 0.1 dB. Range and antenna off-axis angle come from the simulation every step. The "
                                  "antenna is a parabolic main lobe with a -25 dB floor, and rain and interference are "
                                  "your inputs. Replace it with your measured pattern before committing."})
    if sc.failures:
        out.append({"component": "Injected failures", "level": "app_logic",
                    "detail": "Faults are applied by switching Basilisk power nodes off, scaling panel efficiency or "
                              "battery capacity at runtime, or masking station passes for the given time window."})
    return out
