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
            + (" Drag uses a single exponential band fitted at the start altitude - first-order." if env.drag else "")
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
                    "detail": "Basilisk groundLocation (spherical Earth, elevation mask). Cross-checked against Skyfield with "
                              "the WGS84 ellipsoid; pass edges agree to within the tolerance in the validation report. "
                              "No terrain mask or antenna limits."})
    att = sc.spacecraft.attitude
    if att.mode != "tumbling":
        out.append({"component": "Attitude",
                    "level": "validated" if att.control == "ideal" and status("pointing_accuracy") is not False else "first_order",
                    "detail": ("Ideal pointing: the attitude follows Basilisk's guidance law exactly (kinematic, no actuator "
                               "limits). Checked: pointing axis aligns with target to <0.01 deg." if att.control == "ideal" else
                               "Closed-loop MRP feedback with three generic reaction wheels. Gains and wheel sizes are yours to "
                               "tune; treat pointing error as indicative, not a flight-software prediction.")})
    out.append({"component": "Solar power", "level": "first_order",
                "detail": "Basilisk simpleSolarPanel: flux x cos(incidence) x area x efficiency x eclipse factor. "
                          "No self-shadowing, temperature, degradation or MPPT losses - add margin. Checked against the "
                          "analytic formula."})
    out.append({"component": "Battery", "level": "first_order",
                "detail": "Basilisk simpleBattery: an ideal energy store clamped to [0, capacity]. No voltage, charge "
                          "efficiency, temperature or depth-of-discharge effects. Checked: energy balance closes."})
    if any(ld.when != "always" or ld.min_soc > 0 for ld in sc.spacecraft.loads):
        out.append({"component": "Load switching & shedding", "level": "app_logic",
                    "detail": "Loads tied to sunlight/eclipse/passes/targets, and low-battery load shedding (5-point "
                              "hysteresis), are switched each step by this app's own Basilisk Python module. Checked: "
                              "switching follows illumination with a one-step lag."})
    if sc.targets:
        out.append({"component": "Imaging-target access", "level": "first_order",
                    "detail": "Basilisk groundLocation with the target's elevation mask (satellite high in the target's "
                              "sky). Does not model sensor field of view, off-nadir slewing, clouds or sun elevation."})
    if sc.spacecraft.comms.enabled:
        out.append({"component": "Data storage & downlink", "level": "app_logic",
                    "detail": "Bookkeeping by this app: payload + housekeeping data fill storage; during any usable pass "
                              "data leaves at the fixed downlink rate; overflow is lost. No link budget, elevation-"
                              "dependent rate, protocol overhead or handover gaps - use an effective (net) data rate."})
    if sc.failures:
        out.append({"component": "Injected failures", "level": "app_logic",
                    "detail": "Faults are applied by switching Basilisk power nodes off, scaling panel efficiency or "
                              "battery capacity at runtime, or masking station passes for the given time window."})
    return out
