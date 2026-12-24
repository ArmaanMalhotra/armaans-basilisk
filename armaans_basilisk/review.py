"""Design-review pack: run the cases a power / data review asks about and report the limiting one.

A single nominal run answers "does it work on the day I picked?". A review asks for more: other seasons, the orbit the
rideshare really delivers, end-of-life hardware, a lost panel or station, and whether a tumbling satellite recovers
in safe mode. Every case is an ordinary Basilisk run of the same scenario with a few inputs changed, so any of them can
be opened and inspected on its own.
"""

from __future__ import annotations

import html
import math
from datetime import timedelta
from typing import Callable, Optional

import numpy as np
from pydantic import Field

from .schema import Scenario, Vec3, _Model

METRICS = ["min_soc", "final_soc", "battery_alarm", "hours_without_power", "orbit_avg_margin_W", "orbit_avg_generated_W",
           "orbit_avg_consumed_W", "orbit_avg_unserved_W", "eclipse_fraction", "max_eclipse_minutes", "longest_gap_hours", "usable_contact_minutes",
           "data_generated_MB_per_day", "downlink_capacity_MB_per_day", "data_lost_MB", "data_backlog_growing", "downlink_fraction",
           "best_link_margin_dB", "worst_link_margin_dB",
           "data_latency_hours_p90", "target_accesses", "target_longest_gap_hours", "reentered"]


WHEELS = "reaction wheels, idle"


class ReviewOptions(_Model):
    case_hours: float = Field(72.0, ge=3, le=240, description="Length of each case. Contacts and target passes vary from day to day, so "
                              "short cases judge the data budget badly.")
    season_steps: int = Field(8, ge=2, le=24, description="Start dates spread over one year.")
    altitude_tolerance_km: float = Field(25.0, ge=0, le=300, description="Launch may deliver this much higher or lower.")
    ltan_tolerance_h: float = Field(0.5, ge=0, le=12, description="Sun-synchronous orbits: LTAN may be off by this much. "
                                                                  "12 = any LTAN.")
    eol_panel_factor: float = Field(0.85, gt=0, le=1, description="Panel power left at end of life.")
    eol_battery_factor: float = Field(0.8, gt=0, le=1, description="Battery capacity left at end of life.")
    safe_loads: Optional[list[str]] = Field(None, description="Loads that stay on in safe mode (default: the always-on loads, without wheels).")
    safe_load_W: Optional[float] = Field(None, ge=0, description="Total power in safe mode. Replaces the loads above if set.")
    safe_tumble_deg_s: Vec3 = Field([1.0, -0.7, 0.5])
    safe_start_soc: Optional[float] = Field(None, ge=0, le=1, description="Charge when safe mode starts (default: the alarm, "
                                            "but at least 10 %).")
    max_contact_gap_h: Optional[float] = Field(None, gt=0, description="Requirement: longest time without a contact.")
    min_margin_W: float = Field(0.0, description="Requirement: orbit-average power margin.")


def _variant(sc: Scenario, name: str, group: str, why: str, change: Callable[[dict], None]) -> dict:
    d = sc.model_dump(mode="json")
    change(d)
    d["name"] = f"{sc.name} - {name}"[:200]
    return {"name": name, "group": group, "why": why, "scenario": d}


def base_scenario(sc: Scenario, opt: ReviewOptions) -> tuple[Scenario, list[str]]:
    """The scenario used for every case, and what was changed to make the comparison fair."""
    d, notes = sc.model_dump(mode="json"), []
    d["simulation"]["duration_hours"] = opt.case_hours
    if sc.spacecraft.attitude.control == "reaction_wheels":
        d["spacecraft"]["attitude"]["control"] = "ideal"
        d["simulation"]["step_s"] = 10.0
        notes.append("Pointing is ideal in every case, so wheel dynamics are not covered. ")
        idle = 3 * sc.spacecraft.attitude.wheel_power_W
        if idle > 0:
            d["spacecraft"]["loads"].append({"name": WHEELS, "power_W": idle, "when": "always"})
            notes[-1] += f"The wheels' idle power ({idle:g} W) is included, except in safe mode; the power to change their speed is not."
    d["simulation"]["step_s"] = max(5.0, d["simulation"]["step_s"])
    d["simulation"]["output_step_s"] = None
    d["spacecraft"]["battery"]["initial_soc"] = 1.0
    notes.append("Every case except safe mode starts with a full battery, so the lowest charge shows how far the design drains it.")
    if sc.spacecraft.panels_at_end_of_life:
        notes.append("The panel efficiencies are marked as end-of-life values, so ageing is not applied to them again.")
    if d["failures"]:
        d["failures"] = []
        notes.append("The scenario's own injected failures are left out; the review adds its own.")
    return Scenario.model_validate(d), notes


def first_cases(sc: Scenario, opt: ReviewOptions) -> list[dict]:
    """Nominal, seasons and delivered-orbit cases. The worst of these is the starting point for the fault cases."""
    cases = [_variant(sc, "Nominal", "nominal", "The design as entered", lambda d: None)]
    fixed = sc.orbit.type in ("tle", "state_vector")
    if not fixed:
        for k in range(1, opt.season_steps):
            when = sc.simulation.start_utc + timedelta(days=365.25 * k / opt.season_steps)

            def shift(d, when=when):
                d["simulation"]["start_utc"] = when.isoformat()
            cases.append(_variant(sc, f"Start {when:%d %b %Y}", "season", "Eclipse length and sun angle change over the year", shift))
        if opt.altitude_tolerance_km:
            for s in (-1, 1):
                def alt(d, s=s):
                    o = d["orbit"]
                    key = "semi_major_axis_km" if o.get("semi_major_axis_km") else "altitude_km"
                    o[key] += s * opt.altitude_tolerance_km
                cases.append(_variant(sc, f"Altitude {s * opt.altitude_tolerance_km:+g} km", "orbit", "Launch delivery accuracy", alt))
        if sc.orbit.type == "sun_synchronous" and opt.ltan_tolerance_h:
            n = 8 if opt.ltan_tolerance_h >= 12 else 2
            shifts = [24 * k / 8 for k in range(1, 8)] if n == 8 else [-opt.ltan_tolerance_h, opt.ltan_tolerance_h]
            for x in shifts:
                ltan = (sc.orbit.ltan_hours + x) % 24
                cases.append(_variant(sc, f"LTAN {int(ltan):02d}:{round(ltan % 1 * 60) % 60:02d}", "orbit", "Rideshare local time not yet fixed",
                                      lambda d, ltan=ltan: d["orbit"].update(ltan_hours=ltan)))
        elif sc.orbit.type == "keplerian":
            for x in range(60, 360, 60):
                raan = (sc.orbit.raan_deg + x) % 360
                cases.append(_variant(sc, f"RAAN {raan:.0f} deg", "orbit", "Orbit plane set by the launch time",
                                      lambda d, raan=raan: d["orbit"].update(raan_deg=raan)))
    return cases


def safe_start(sc: Scenario, opt: ReviewOptions) -> float:
    return opt.safe_start_soc if opt.safe_start_soc is not None else max(0.1, sc.spacecraft.battery.min_soc_alarm)


def used_stations(sc: Scenario) -> list[str]:
    c = sc.spacecraft.comms
    return [g.name for g in sc.ground_stations if not c.enabled or c.stations is None or g.name in c.stations]


def tumble_power(sc: Scenario, rate_deg_s, suns: np.ndarray, hours: float = 6.0) -> np.ndarray:
    """Mean panel output in sunlight (W) of a freely tumbling body, for each direction of the Sun in the body axes at the start."""
    inertia = np.asarray(sc.spacecraft.inertia_kg_m2, float)
    inv = np.linalg.inv(inertia)
    w = np.radians(np.asarray(rate_deg_s, float))
    normals = np.array([np.asarray(p.normal_body, float) / np.linalg.norm(p.normal_body) for p in sc.spacecraft.solar_panels])
    size = np.array([1361.0 * p.area_m2 * p.efficiency for p in sc.spacecraft.solar_panels])
    speed = float(np.linalg.norm(w))
    n = max(1, min(6000, int(hours * 3600 * speed / math.radians(6)))) if speed > 1e-9 else 1
    h = math.radians(6) / speed if n > 1 else 0.0

    def rates(y):  # y = quaternion (body -> start axes, scalar first) and body rate
        q0, q, om = y[0], y[1:4], y[4:]
        return np.concatenate([[-0.5 * (q @ om)], 0.5 * (q0 * om + np.cross(q, om)), inv @ -np.cross(om, inertia @ om)])
    y, out = np.array([1.0, 0, 0, 0, *w]), np.zeros(len(suns))
    for _ in range(n):
        q0, q = y[0], y[1:4]
        c = np.cross(q, normals)
        out += size @ np.clip((normals + 2 * (q0 * c + np.cross(q, c))) @ suns.T, 0, None)
        a = rates(y)
        b = rates(y + h / 2 * a)
        c_ = rates(y + h / 2 * b)
        y = y + h / 6 * (a + 2 * b + 2 * c_ + rates(y + h * c_))
        y[:4] /= np.linalg.norm(y[:4])
    return out / n


TUMBLE_LEVEL = 0.95  # safe mode must recover from this share of starts; the very worst has the Sun exactly on a dark spin axis


def worst_tumble(sc: Scenario, load_W: float, eclipse_fraction: float, rate_deg_s) -> dict:
    """A satellite can start to tumble in any attitude and about any axis. Try many, keep one that 95 % of them do at least as well as."""
    k = np.arange(200) + 0.5
    lat, lon = np.arcsin(1 - 2 * k / 200), k * math.pi * (3 - math.sqrt(5))
    suns = np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)], axis=1)
    speed = float(np.linalg.norm(rate_deg_s))
    axes = [np.asarray(rate_deg_s, float)] + [speed * np.asarray(a, float) / math.sqrt(sum(x * x for x in a))
                                              for a in ((1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 1), (1, -1, 1), (1, 1, -1), (-1, 1, 1))]
    got = np.array([tumble_power(sc, a, suns, 3.0) for a in axes])
    i, j = np.unravel_index(int(np.argsort(got, axis=None)[int((1 - TUMBLE_LEVEL) * got.size)]), got.shape)
    ls, lit = sc.spacecraft.power_losses, 1 - eclipse_fraction
    need = (load_W + load_W * eclipse_fraction / max(lit, 1e-6) / (ls.battery_charge * ls.battery_discharge)) / ls.array_to_bus
    return {"rate_deg_s": [float(x) for x in axes[i]], "sun_body": suns[j], "used_W": float(got[i, j]), "mean_W": float(got.mean()),
            "need_W": float(need), "share": float(np.mean(got >= need)), "tried": int(got.size)}


def _attitude_with_sun(sun_N, sun_B) -> list[float]:
    """An attitude (MRP sigma_BN) that puts the Sun in the given direction of the body axes."""
    from .compiler import _dcm_to_mrp

    def triad(u):
        x = u / np.linalg.norm(u)
        y = np.cross(x, [0, 0, 1.0] if abs(x[2]) < 0.9 else [1.0, 0, 0])
        y /= np.linalg.norm(y)
        return np.array([x, y, np.cross(x, y)])
    return [float(v) for v in _dcm_to_mrp(triad(np.asarray(sun_B)).T @ triad(np.asarray(sun_N)))]


def fault_cases(cases: list[dict], results: list[dict], opt: ReviewOptions) -> list[dict]:
    """End of life, lost hardware and safe mode. Each uses the orbit and season, of those already run, that is worst for it:
    a panel that is dark in the season with the lowest charge can be the one that keeps the satellite alive in another."""
    ok = [i for i, r in enumerate(results) if "error" not in r]
    m = {i: results[i]["metrics"] for i in ok}
    charge = min(ok, key=lambda i: severity(results[i]))
    margin = min(ok, key=lambda i: m[i]["orbit_avg_margin_W"])
    sc = Scenario.model_validate(cases[charge]["scenario"])

    def case(i, name, group, why, change):
        env = cases[i]["name"]
        d = Scenario.model_validate(cases[i]["scenario"])
        d = d.model_copy(update={"name": d.name.removesuffix(f" - {env}")})
        return {**_variant(d, name, group, f"{why}. Orbit and season: {env}", change), "environment": env}

    panel_left = 1.0 if sc.spacecraft.panels_at_end_of_life else opt.eol_panel_factor

    def eol(d):
        for p in d["spacecraft"]["solar_panels"]:
            p["efficiency"] *= panel_left
        d["spacecraft"]["battery"]["capacity_Wh"] *= opt.eol_battery_factor

    why = f"Panels at {panel_left:.0%}{' (already aged)' if sc.spacecraft.panels_at_end_of_life else ''}, battery at {opt.eol_battery_factor:.0%}"
    out = [case(charge, "End of life", "end of life", why, eol)]
    if margin != charge:
        out.append(case(margin, "End of life, least power margin", "end of life", why, eol))
    panels = sc.spacecraft.solar_panels
    if len(panels) > 1:
        eta = sc.spacecraft.power_losses.array_to_bus
        left = {}  # panel -> (power margin expected without it, where that is lowest)
        for p in panels:
            left[p.name] = min((m[i]["orbit_avg_margin_W"] - eta * results[i]["panel_avg_W"].get(p.name, 0.0), i) for i in ok)
        for name in sorted(left, key=left.get)[:3]:
            out.append(case(left[name][1], f"Panel '{name}' lost", "fault", "This panel gives no power (start of life)",
                            lambda d, name=name: d.update(failures=[{"type": "panel_failure", "target": name}])))
    used = used_stations(sc)
    if len(sc.ground_stations) > 1 and used:
        at = min(ok, key=lambda i: (m[i].get("downlink_capacity_MB_per_day", 0.0), -m[i]["longest_gap_hours"]))
        minutes = results[at]["station_minutes"]
        top = max(used, key=lambda n: minutes.get(n, 0.0))
        if minutes.get(top):
            out.append(case(at, f"Station '{top}' lost", "fault", "The downlink station with the most contact time is down",
                            lambda d: d.update(failures=[{"type": "station_outage", "target": top}])))
    if panels:
        always = [ld.name for ld in sc.spacecraft.loads if ld.when == "always" and ld.name != WHEELS]
        keep = opt.safe_loads if opt.safe_loads is not None else always
        dark = max(ok, key=lambda i: m[i]["eclipse_fraction"])  # the start attitude covers the sun angle, so only sunlight matters
        aged = Scenario.model_validate(cases[dark]["scenario"])
        for p in aged.spacecraft.solar_panels:
            p.efficiency *= panel_left
        power = opt.safe_load_W if opt.safe_load_W is not None else sum(ld.power_W for ld in sc.spacecraft.loads if ld.name in keep)
        worst = worst_tumble(aged, power, m[dark]["eclipse_fraction"], opt.safe_tumble_deg_s)

        def safe(d):
            eol(d)
            sp = d["spacecraft"]
            from .compiler import initial_orbit
            from .constellation import sun_direction

            start = initial_orbit(aged).epoch_override or aged.simulation.start_utc
            sp["attitude"].update(mode="tumbling", control="ideal", plan=[], tumble_rate_deg_s=worst["rate_deg_s"],
                                  tumble_start_mrp=_attitude_with_sun(sun_direction(start), worst["sun_body"]))
            sp["loads"] = ([{"name": "safe mode", "power_W": opt.safe_load_W, "when": "always"}] if opt.safe_load_W is not None else
                           [{**ld, "min_soc": 0.0, "data_rate_kbps": 0.0} for ld in sp["loads"] if ld["name"] in keep])
            sp["comms"]["enabled"] = False
            sp["battery"]["initial_soc"] = safe_start(sc, opt)
            sp["battery"]["min_soc_alarm"] = 0.0
        on = f"{power:.3g} W" + ("" if opt.safe_load_W is not None else f" ({', '.join(keep) or 'no loads'})")
        out.append({**case(dark, "Safe mode, tumbling", "safe mode", f"End of life, starts at {safe_start(sc, opt):.0%} charge, uses {on}. The tumble is an "
                           f"unlucky one: {TUMBLE_LEVEL:.0%} of the {worst['tried']} start attitudes and spin axes tried give more power", safe),
                    "tumble": {q: round(worst[q], 4) for q in ("share", "used_W", "mean_W", "need_W")}})
    return out


def run_variant(case: dict) -> dict:
    """Runs in a worker process."""
    from .engine import run_scenario

    head = {k: case[k] for k in ("name", "group", "why", "environment", "tumble") if k in case}
    try:
        r = run_scenario(Scenario.model_validate(case["scenario"]), light=True)
    except Exception as e:  # noqa: BLE001  one bad case must not lose the others
        return {**head, "error": f"{type(e).__name__}: {e}"}
    s = r.summary
    n = len(r.t)
    idx = range(0, n, max(1, n // 240))
    return {**head, "metrics": {k: s[k] for k in METRICS if s.get(k) is not None},
            "panel_avg_W": {p.name: round(float(r.series[f"panel:{p.name}_W"].mean()), 4) for p in Scenario.model_validate(case["scenario"]).spacecraft.solar_panels},
            "station_minutes": {k: v["contact_minutes"] for k, v in s["per_station"].items()},
            "curve": [[round(float(r.t[i]) / 3600, 3), round(float(r.series["soc"][i]), 4)] for i in idx]}


def _mb(x: float) -> str:
    return f"{x:.0f}" if x >= 100 else f"{x:.3g}"


def judge(case: dict, sc: Scenario, opt: ReviewOptions) -> list[dict]:
    """Requirement checks for one case: [{check, ok, value, limit}]."""
    if "error" in case:
        return [{"check": "Case runs", "ok": False, "value": case["error"], "limit": "-"}]
    m, out = case["metrics"], []

    def add(check, ok, value, limit):
        out.append({"check": check, "ok": bool(ok), "value": value, "limit": limit})

    alarm = sc.spacecraft.battery.min_soc_alarm
    if case["group"] == "safe mode":
        start = safe_start(sc, opt)
        # the end of the run may fall in sunlight, so the charge alone can look like recovery
        add("Battery recovers", m["final_soc"] > start and m["orbit_avg_margin_W"] > 0 and not m.get("hours_without_power"),
            f"{start:.0%} to {m['final_soc']:.0%}, lowest {m['min_soc']:.0%}, margin {m['orbit_avg_margin_W']:+.2f} W"
            + (f"; about {case['tumble']['share']:.0%} of tumbles give enough power" if case.get("tumble") else ""),
            "gains charge on average, ends higher, never empty, in 95 % of tumbles")
        return out
    add("Battery stays above the alarm", not m["battery_alarm"], f"{m['min_soc']:.0%}", f"{alarm:.0%}")
    add("Power margin", m["orbit_avg_margin_W"] >= opt.min_margin_W, f"{m['orbit_avg_margin_W']:+.2f} W", f">= {opt.min_margin_W:g} W")
    stuck = m.get("downlink_fraction") is not None and m["downlink_fraction"] < 0.5 and m["data_generated_MB_per_day"] > 0 and opt.case_hours >= 24
    if "data_backlog_growing" in m:
        # rates, not the backlog at the last instant, which depends on whether the run ends before or after a pass
        add("Data gets down", m["data_generated_MB_per_day"] <= m["downlink_capacity_MB_per_day"] and not m["data_lost_MB"] and not stuck,
            f"link never closes, best margin {m['best_link_margin_dB']:.1f} dB of {sc.spacecraft.comms.link.required_margin_dB:g} needed"
            if not m["downlink_capacity_MB_per_day"] and m.get("best_link_margin_dB") is not None and sc.spacecraft.comms.link
            else f"{_mb(m['data_generated_MB_per_day'])} MB/day made, room to send {_mb(m['downlink_capacity_MB_per_day'])}"
            + (f", only {m['downlink_fraction']:.0%} sent" if stuck else "")
            + (f", {m['data_lost_MB']:.0f} MB lost" if m["data_lost_MB"] else ""), "send everything, lose nothing")
    if opt.max_contact_gap_h and sc.ground_stations:
        add("Longest contact gap", m["longest_gap_hours"] <= opt.max_contact_gap_h, f"{m['longest_gap_hours']:.1f} h", f"{opt.max_contact_gap_h:g} h")
    if m.get("reentered"):
        add("Stays in orbit", False, "re-entered", "-")
    return out


def severity(case: dict) -> tuple:
    """Sort key: worst first. Lowest charge decides, then the power margin (a full battery hides differences in charge)."""
    if "error" in case:
        return (-1.0, 0.0)
    return (round(case["metrics"]["min_soc"], 2), case["metrics"]["orbit_avg_margin_W"])


def run_review(sc: Scenario, opt: ReviewOptions, map_cases: Callable[[list[dict], Callable], list[dict]],
               progress: Optional[Callable[[int, int], None]] = None) -> dict:
    """`map_cases(cases, on_done)` runs `run_variant` on every case, in any order, and returns results in order."""
    from .licensing import assess

    base, notes = base_scenario(sc, opt)
    first = first_cases(base, opt)
    if sc.orbit.type in ("tle", "state_vector"):
        notes.append("The orbit is a fixed state at a fixed time, so seasons and delivery errors were not varied.")
    total = len(first) + 7
    count = [0]

    def on_done():
        count[0] += 1
        if progress:
            progress(min(count[0], total), total)

    res = map_cases(first, on_done)
    if all("error" in r for r in res):
        raise ValueError(f"Every case failed. First error: {res[0]['error']}")
    ok = [i for i, r in enumerate(res) if "error" not in r]
    w = min(ok, key=lambda i: severity(res[i]))
    faults = fault_cases(first, res, opt)
    total = len(first) + len(faults)
    res += map_cases(faults, on_done)
    for case, r in zip(first + faults, res):
        r["checks"] = judge(r, base, opt)
        r["ok"] = all(c["ok"] for c in r["checks"])
        r["scenario"] = case["scenario"]
    limiting = min(range(len(res)), key=lambda i: (res[i]["ok"], res[i]["group"] == "safe mode", severity(res[i])))
    lic = None
    try:
        lic = assess(sc)
    except ValueError as e:
        notes.append(f"Licensing pre-check not available: {e}")
    return {"cases": res, "worst_environment": res[w]["name"], "limiting_case": limiting, "notes": notes,
            "options": opt.model_dump(mode="json"), "licensing": lic,
            "stats": {"cases": len(res), "passed": sum(r["ok"] for r in res), "limiting": res[limiting]["name"]}}


# --------------------------------------------------------------------------------------------- printable report
def _svg_curves(cases: list[dict], alarm: float) -> str:
    """Battery charge of the nominal, worst-environment and end-of-life cases on one plot."""
    W, H, L, B, T, R = 760, 260, 46, 34, 26, 12
    colors = ["#257de0", "#f47230", "#00b894"]
    xm = max((c["curve"][-1][0] for c in cases), default=1.0) or 1.0
    x = lambda v: L + (W - L - R) * v / xm  # noqa: E731
    y = lambda v: T + (H - T - B) * (1 - v)  # noqa: E731
    out = [f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="Battery charge over time">']
    for g in (0, 0.25, 0.5, 0.75, 1):
        out.append(f'<line x1="{L}" x2="{W - R}" y1="{y(g):.1f}" y2="{y(g):.1f}" stroke="#dde2e8"/>'
                   f'<text x="{L - 6}" y="{y(g) + 4:.1f}" text-anchor="end">{g:.0%}</text>')
    out.append(f'<line x1="{L}" x2="{W - R}" y1="{y(alarm):.1f}" y2="{y(alarm):.1f}" stroke="#66707c" stroke-dasharray="5 4"/>'
               f'<text x="{W - R}" y="{y(alarm) - 4:.1f}" text-anchor="end">alarm</text>')
    for k in range(5):
        out.append(f'<text x="{x(xm * k / 4):.1f}" y="{H - 14}" text-anchor="middle">{xm * k / 4:g} h</text>')
    for c, col in zip(cases, colors):
        pts = " ".join(f"{x(a):.1f},{y(b):.1f}" for a, b in c["curve"])
        out.append(f'<polyline points="{pts}" fill="none" stroke="{col}" stroke-width="2" stroke-linejoin="round"/>')
    lx = L
    for c, col in zip(cases, colors):
        out.append(f'<rect x="{lx}" y="6" width="12" height="4" fill="{col}"/><text x="{lx + 17}" y="12">{html.escape(c["name"])}</text>')
        lx += 40 + 7 * len(c["name"])
    return "".join(out) + "</svg>"


def to_html(rev: dict, sc: Scenario, trust: list[dict], provenance: dict) -> str:
    """One self-contained page to print or attach to a review."""
    h = html.escape
    ls = sc.spacecraft.power_losses
    losses = (f"{ls.array_to_bus:.0%} panels to loads, {ls.battery_charge:.0%} charging, {ls.battery_discharge:.0%} discharging"
              if ls.any else "no losses included, so margins are optimistic")
    alarm = sc.spacecraft.battery.min_soc_alarm
    cases, lim = rev["cases"], rev["cases"][rev["limiting_case"]]
    sp = sc.spacecraft
    rows = []
    for c in cases:
        m = c.get("metrics", {})
        fails = "; ".join(f"{k['check']}: {k['value']} (limit {k['limit']})" for k in c["checks"] if not k["ok"])
        cell = lambda k, f: f.format(m[k]) if m.get(k) is not None else "-"  # noqa: E731
        rows.append(f"<tr class='{'' if c['ok'] else 'bad'}'><td>{'Pass' if c['ok'] else 'FAIL'}</td><td><b>{h(c['name'])}</b><br><small>{h(c['why'])}</small></td>"
                    f"<td>{cell('min_soc', '{:.0%}')}</td><td>{cell('orbit_avg_margin_W', '{:+.2f}')}</td><td>{cell('max_eclipse_minutes', '{:.0f}')}</td>"
                    f"<td>{cell('longest_gap_hours', '{:.1f}')}</td><td>{cell('downlink_capacity_MB_per_day', '{:.0f}')}</td><td>{h(fails)}</td></tr>")
    pick = [cases[0]] + [c for c in cases if c["name"] == rev["worst_environment"] and c is not cases[0]] + [c for c in cases if c["group"] == "end of life"]
    pick = [c for c in pick if "curve" in c][:3]
    n_ok = rev["stats"]["passed"]
    verdict = (f"All {len(cases)} cases meet the requirements. The closest to a limit is <b>{h(lim['name'])}</b>." if n_ok == len(cases) else
               f"{len(cases) - n_ok} of {len(cases)} cases miss a requirement. The most limiting is <b>{h(lim['name'])}</b>.")
    panels = "".join(f"<tr><td>{h(p.name)}</td><td>{p.area_m2:g} m&sup2;, {p.efficiency:.0%}, facing {p.normal_body}</td></tr>" for p in sp.solar_panels)
    loads = "".join(f"<tr><td>{h(ld.name)}</td><td>{ld.power_W:g} W, {ld.when.replace('_', ' ')}</td></tr>" for ld in sp.loads)
    lic = ""
    if rev.get("licensing"):
        lic = ("<h2>Licensing pre-check</h2><p>" + h(rev["licensing"]["banner"]) + "</p><table><tr><th>Status</th><th>Check</th><th>Design</th><th>Limit</th><th>Rule</th></tr>"
               + "".join(f"<tr><td>{h(i['status'].replace('_', ' '))}</td><td>{h(i['title'])}</td><td>{h(str(i['value']))}</td><td>{h(str(i['limit']))}</td><td><small>{h(i['source'])}</small></td></tr>"
                         for i in rev["licensing"]["items"]) + "</table>")
    o = rev["options"]
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{h(sc.name)} - design review</title><style>
body{{font:14px/1.45 system-ui,sans-serif;color:#1c232b;max-width:980px;margin:32px auto;padding:0 20px}}
h1{{font-size:24px;margin:0 0 4px}}h2{{font-size:17px;margin:28px 0 8px;border-bottom:1px solid #cfd6de;padding-bottom:4px}}
table{{border-collapse:collapse;width:100%}}td,th{{text-align:left;vertical-align:top;padding:5px 8px;border-bottom:1px solid #e3e8ed}}
th{{font-weight:600;background:#f3f5f8}}tr.bad td{{background:#fdeeee}}small{{color:#5a6673}}svg text{{font:11px system-ui,sans-serif;fill:#3c4753}}
.verdict{{padding:10px 14px;border:1px solid #cfd6de;border-radius:6px;background:#f7f9fb}}.two{{display:grid;grid-template-columns:1fr 1fr;gap:24px}}
@media print{{body{{margin:0;max-width:none}}h2{{break-after:avoid}}tr{{break-inside:avoid}}}}</style></head><body>
<h1>{h(sc.name)}</h1><p><small>Power, data and safe-mode review. {h(sp.name)}, {sp.mass_kg:g} kg. Simulated with Basilisk {h(str(provenance.get('basilisk_version', '')))}
on {h(str(provenance.get('run_utc', ''))[:10])}. Scenario {h(str(provenance.get('scenario_sha256', ''))[:12])}.</small></p>
<p class="verdict">{verdict}</p>
<h2>Cases</h2><table><tr><th></th><th>Case</th><th>Lowest charge</th><th>Power margin, W</th><th>Longest eclipse, min</th><th>Longest contact gap, h</th><th>Downlink possible, MB/day</th><th>What misses</th></tr>{''.join(rows)}</table>
<p><small>Requirements: charge above {alarm:.0%}; orbit-average margin at least {o['min_margin_W']:g} W; downlink at least equal to the data made, with none lost{f"; contact gap up to {o['max_contact_gap_h']:g} h" if o['max_contact_gap_h'] else ''}.
In safe mode: the battery gains charge on average, ends higher than it started and never empties, in 95 % of the tumbles tried. Each fault, end-of-life and safe-mode case uses the orbit and season that is worst for it. Each case covers {o['case_hours']:g} h.</small></p>
{''.join(f'<p><small>{h(n)}</small></p>' for n in rev['notes'])}
<h2>Battery charge</h2>{_svg_curves(pick, alarm)}
<h2>Design inputs</h2><div class="two"><table><tr><th colspan="2">Solar panels</th></tr>{panels}<tr><td>Battery</td><td>{sp.battery.capacity_Wh:g} Wh, alarm at {alarm:.0%}</td></tr><tr><td>Conversion</td><td>{losses}</td></tr></table>
<table><tr><th colspan="2">Loads</th></tr>{loads}</table></div>
{lic}
<h2>What these models leave out</h2><table>{''.join(f"<tr><td>{h(t['component'])}</td><td><small>{h(t['detail'])}</small></td></tr>" for t in trust)}</table>
</body></html>"""
