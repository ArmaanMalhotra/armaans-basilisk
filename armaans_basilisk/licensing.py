"""Licensing pre-assessment: lifetime, size/altitude limits and power flux density, from the scenario itself.

This prepares a filing; it does not replace one. Collision, small-debris and casualty probabilities must come
from NASA DAS (or a higher-fidelity tool), so they are listed as open items, never estimated here.
Rules were checked against primary sources on 23 December 2026 (research/06_startup_needs_and_licensing.md).
"""

from __future__ import annotations

from .lifetime import RE_KM, SCENARIOS, decay, max_altitude_km
from .link import pfd_check
from .schema import Scenario

RULES_CHECKED = "2026-12-23"
# A pass must survive this factor on lifetime: the model is within 35% of four published DAS results and within
# x0.7-1.7 of two observed CubeSat decays (see the validation page).
MODEL_MARGIN = 1.3
FCC_YEARS = 5.0


def _item(key, title, status, value, limit, source, note=""):
    return {"id": key, "title": title, "status": status, "value": value, "limit": limit, "source": source, "note": note}


def _by_level(flags: dict) -> str:
    """pass only if it holds even with weak solar cycles (NASA-STD-8719.14C asks for low-activity projections)."""
    if flags["weak"]:
        return "pass"
    return "borderline" if flags["average"] or flags["strong"] else "fail"


def decimal_year(dt) -> float:
    return dt.year + (dt.timetuple().tm_yday - 1 + dt.hour / 24) / 365.25


FORMS_M = {"1U": (0.1, 0.1, 0.1135), "3U": (0.1, 0.1, 0.3405), "6U": (0.2263, 0.1, 0.366), "12U": (0.2263, 0.2263, 0.366)}


def tumbling_area_m2(sc: Scenario):
    """Average cross-section of a tumbling CubeSat: a quarter of the surface, with panels larger than their face taken as deployed."""
    dims = FORMS_M.get(sc.spacecraft.form_factor)
    if not dims:
        return None
    x, y, z = dims
    face, total = (y * z, x * z, x * y), 2 * (x * y + y * z + x * z)
    sides: dict = {}
    for p in sc.spacecraft.solar_panels:
        k = max(range(3), key=lambda i: abs(p.normal_body[i]))
        key = (k, p.normal_body[k] > 0)
        sides[key] = sides.get(key, 0.0) + p.area_m2
    wings = {}
    for (k, _), a in sides.items():  # cells on both sides of one wing are one wing
        wings[k] = max(wings.get(k, 0.0), a - face[k])
    return (total + 2 * sum(max(0.0, a) for a in wings.values())) / 4


def assess(sc: Scenario) -> dict:
    from .compiler import initial_orbit

    o = initial_orbit(sc)
    m = sc.mission
    mass, cd = sc.spacecraft.mass_kg, sc.environment.drag_coefficient
    area = m.disposal_drag_area_m2 or sc.environment.drag_area_m2
    a_km = o.a_m / 1e3
    perigee, apogee = a_km * (1 - o.e) - RE_KM, a_km * (1 + o.e) - RE_KM
    y0 = decimal_year(o.epoch_override or sc.simulation.start_utc)
    levels = tuple(SCENARIOS)
    runs = {lv: decay(a_km, o.e, mass, area, cd, lv, y0) for lv in levels}
    total = {lv: r["years"] for lv, r in runs.items()}
    after = {lv: max(0.0, y - m.primary_mission_years) for lv, y in total.items()}
    typical = tumbling_area_m2(sc)
    warnings = []
    if typical and not 0.6 <= area / typical <= 1.7:
        warnings.append(f"The drag area is {area:.3g} m2, but a tumbling {sc.spacecraft.form_factor} with these panels averages about {typical:.2g} m2. "
                        "The lifetime scales with it, so check it first.")
    rng = lambda d: f"over {d['strong']:.0f} years" if runs["strong"]["capped"] else f"{d['strong']:.1f} to {'over ' if runs['weak']['capped'] else ''}{d['weak']:.1f} years"  # noqa: E731
    leo = perigee < 2000
    short = [lv for lv in levels if total[lv] < m.primary_mission_years]

    items = []
    if not leo:
        items.append(_item("disposal_5yr", "Re-entry within 5 years of end of mission", "not_applicable", "-", "LEO only",
                           "47 CFR 25.283(e)"))
    elif m.propulsive_disposal:
        items.append(_item("disposal_5yr", "Re-entry within 5 years of end of mission", "open", "relies on propulsion",
                           "5 years", "47 CFR 25.283(e)", "Show the de-orbit delta-v, and what happens if propulsion fails: "
                           f"by drag alone it would take {rng(after)} after end of mission."))
    else:
        items.append(_item(
            "disposal_5yr", "Re-entry within 5 years of end of mission (drag only)",
            _by_level({lv: y * (MODEL_MARGIN if lv == "weak" else 1) - m.primary_mission_years <= FCC_YEARS
                       for lv, y in total.items()}), rng(after), "5 years", "47 CFR 25.283(e)",
            "The range covers strong to weak future solar cycles from your start date. Borderline means the answer "
            "depends on the Sun, so compare launch dates below. Confirm with DAS and its current solar-flux file."))
    if short:
        items.append(_item("mission_vs_decay", "Orbit lasts for the planned mission", "fail" if len(short) == 3 else "borderline",
                           rng(total), f"{m.primary_mission_years:g} years", "engineering check",
                           "With a strong solar cycle the satellite may re-enter before the mission ends."))

    p25 = "47 CFR 25.122 (small-satellite process; Part 100 will remove it)"
    items += [
        _item("ss_lifetime", "Total time in orbit", _by_level({lv: y * (MODEL_MARGIN if lv == "weak" else 1) <= 6
                                                               for lv, y in total.items()}), rng(total), "6 years", p25,
              "Counted from deployment, not from end of mission."),
        _item("ss_altitude", "Deployment altitude", "pass" if apogee <= 600 or (m.collision_avoidance and m.propulsive_disposal)
              else "fail", f"{perigee:.0f} x {apogee:.0f} km", "600 km, or propulsion for avoidance and de-orbit", p25),
        _item("ss_mass", "Mass including propellant", "pass" if mass <= 180 else "fail", f"{mass:g} kg", "180 kg", p25),
        _item("ss_size", "Smallest dimension", "pass" if m.smallest_dimension_cm >= 10 else "fail",
              f"{m.smallest_dimension_cm:g} cm", "10 cm", p25, "Also the usual threshold for being trackable."),
        _item("ss_count", "Satellites in one application", "pass" if m.satellites_in_application <= 10 else "fail",
              str(m.satellites_in_application), "10", p25),
    ]
    pfd = None
    lk = sc.spacecraft.comms.link if sc.spacecraft.comms.enabled else None
    if lk:
        pfd = pfd_check(lk, perigee)
        if pfd:
            items.append(_item("pfd", f"Power flux density at the ground, {pfd['band']}",
                               "pass" if pfd["margin_dB"] >= 0 else "fail", f"{pfd['margin_dB']:+.1f} dB margin",
                               "0 dB", pfd["source"], "Assumes peak antenna gain in every direction and a flat spectrum over the "
                               "occupied bandwidth. A peaky real spectrum is worse; check with a measured one."))
        else:
            items.append(_item("pfd", "Power flux density at the ground", "not_applicable", f"{lk.frequency_MHz:g} MHz",
                               "no limit coded for this band", "ITU Radio Regulations 2024, Table 21-4",
                               "Only 2200-2300 and 8025-8500 MHz are coded here. Check your band's own rules."))
        if 8025 <= lk.frequency_MHz <= 8400:
            items.append(_item("pfd_geo", "Power flux density at the geostationary orbit", "open", "not computed",
                               "-174 dB(W/m2) per 4 kHz", "ITU Radio Regulations 2024, No. 22.5",
                               "Applies to Earth-exploration satellites; depends on back-lobe gain."))
    das = "47 CFR 25.114(d)(14)"
    items += [
        _item("das_large", "Collision with large objects over total lifetime", "open", "run NASA DAS", "< 0.001", das),
        _item("das_small", "Loss of control from small debris", "open", "run NASA DAS", "<= 0.01", das),
        _item("das_casualty", "Casualty risk from re-entry", "open", "run NASA DAS", "< 0.0001 (zero for 25.122)", das),
        _item("disposal_prob", "Probability of successful disposal", "open", "your reliability analysis", ">= 0.9", das),
    ]
    limits = {lv: round(max_altitude_km(FCC_YEARS + m.primary_mission_years, mass, area, cd, lv, y0)) for lv in levels}
    slip = [{"start_year": round(y0 + k, 1), **{lv: round(max(0.0, decay(a_km, o.e, mass, area, cd, lv, y0 + k)["years"]
             - m.primary_mission_years), 2) for lv in levels}} for k in range(0, 8)] if leo else []
    return {
        "rules_checked": RULES_CHECKED,
        "banner": "Pre-assessment, not a filing. Confirm lifetime in NASA DAS. Part 25 applies until the FCC's adopted Part 100 "
                  "takes effect; check its status before you file.",
        "items": items,
        "warnings": warnings,
        "tumbling_area_m2": typical and round(typical, 3),
        "lifetime_years": {lv: round(y, 4) for lv, y in total.items()},
        "years_after_mission": {lv: round(y, 4) for lv, y in after.items()},
        "capped": {lv: r["capped"] for lv, r in runs.items()},
        "levels": {k: f"future solar cycles peak at F10.7 = {v:g}" for k, v in SCENARIOS.items()},
        "start_year": round(y0, 2),
        "launch_slip": slip,
        "history": {lv: _thin(r["history"]) for lv, r in runs.items()},
        "max_circular_altitude_km": limits,
        "max_circular_altitude_search_km": 1500,
        "pfd": pfd,
        "das_inputs": {
            "mass_kg": mass, "drag_area_m2": area, "area_to_mass_m2_kg": round(area / mass, 5), "drag_coefficient": cd,
            "perigee_km": round(perigee, 1), "apogee_km": round(apogee, 1), "inclination_deg": round(o.i_deg, 3),
            "raan_deg": round(o.raan_deg, 3), "arg_perigee_deg": round(o.argp_deg, 3),
            "mission_years": m.primary_mission_years,
        },
    }


def _thin(h, n=150):
    step = max(1, len(h) // n)
    out = h[::step]
    if out[-1] != h[-1]:
        out = out + [h[-1]]
    return [[round(t, 3), round(a, 1)] for t, a in out]
