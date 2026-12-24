"""What a result means: the one problem that matters most, a fix that was tested, and how sure we can be.

Problems are ranked in a fixed order, worst first (RANK). The first one present is the verdict:

  1. flat          the battery empties and everything switches off
  2. low           the battery falls below the lowest charge the design accepts
  3. draining      more power goes out than comes in, so it would run flat later
  4. loses_data    the storage fills up and data is thrown away
  5. backlog       more data is made than can be sent down
  6. idle          the payload never gets to run
  7. no_contact    no ground station ever has a usable contact
  8. long_gap      more than MAX_GAP_H hours pass without a contact
  9. falls_early   air drag brings it down before the planned mission ends
 10. stays_long    it is still up more than five years after the mission (US rule, 47 CFR 25.283(e))

If none is present, the verdict is the tightest margin. Every fix is found by running the full simulation on a few values and
keeping the smallest that clears the problem with MARGIN to spare. The fix is then flown again with small random changes. If
it holds in fewer than HOLDS of those runs, a larger step is flown the same way, up to twice. Nothing is guessed or interpolated.
"""

from __future__ import annotations

import copy
import json
import math
from importlib import resources
from typing import Callable, Optional

from . import montecarlo
from .schema import Scenario

RANK = ["cannot_aim", "flat", "low", "draining", "loses_data", "backlog", "idle", "no_contact", "long_gap", "falls_early", "stays_long", "ok"]
MARGIN = 0.1       # a fix must leave 10 % to spare, so that small errors do not bring the problem back
HOLDS = 0.9        # a fix should hold in 9 of 10 runs with small random changes
MAX_GAP_H = 24.0   # a day without contact: design choice, one missed day of operations
FCC_YEARS = 5.0
AREA_RATIO = 3.0   # panels up to 3 times the body's own surface, the same limit the Build page warns at
SPEED_LIMIT_KBPS = {"uhf": 100.0, "s_band": 20000.0, "x_band": 1e6}
STATIONS = json.loads(resources.files("armaans_basilisk").joinpath("stations.json").read_text())


# ------------------------------------------------------------------------------- the verdict
def lifetime(sc: Scenario) -> Optional[dict]:
    from .licensing import assess

    try:
        a = assess(sc)
    except ValueError:
        return None
    return {"years": a["lifetime_years"], "capped": a["capped"], "mission_years": sc.mission.primary_mission_years, "history": a["history"],
            "max_altitude_km": a["max_circular_altitude_km"], "start_year": a["start_year"]}


def _payload_idle(sc: Scenario, s: dict) -> Optional[str]:
    for ld in sc.spacecraft.loads:
        if ld.payload_type and ld.when != "never" and s["per_load"].get(ld.name, {}).get("on_fraction") == 0 and not s.get("hours_without_power"):
            return ld.name
    return None


def _cannot_aim(sc: Scenario) -> Optional[str]:
    """What needs aiming on a satellite that tumbles freely. The flight still counts it, by luck of the spin, so the verdict must say so."""
    sp = sc.spacecraft
    if sp.attitude.mode != "tumbling":
        return None
    for ld in sp.loads:
        if ld.payload_type in ("camera", "radar", "laser") and ld.when != "never" and ld.power_W > 0:
            return ld.name
    return "radio" if sp.comms.enabled and not sp.comms.link and _band(sp.comms) != "uhf" else None


def _band(c) -> str:
    return c.band or ("uhf" if c.downlink_rate_kbps < 300 else "s_band" if c.downlink_rate_kbps < 15000 else "x_band")


def problem(sc: Scenario, s: dict, life: Optional[dict] = None) -> dict:
    """The worst problem present, or the tightest margin. `s` is a run's summary."""
    c, bat = sc.spacecraft.comms, sc.spacecraft.battery
    made, room = s.get("data_generated_MB_per_day", 0.0), s.get("downlink_capacity_MB_per_day", 0.0)
    margin, need = s["orbit_avg_margin_W"], s["orbit_avg_consumed_W"] + s["orbit_avg_unserved_W"]
    loose = _cannot_aim(sc)
    if loose:
        return {"id": "cannot_aim", "what": loose}
    if s.get("hours_without_power", 0) > 0 or s["min_soc"] <= 1e-6:
        return {"id": "flat", "short_W": -margin, "hours_off": s.get("hours_without_power", 0.0)}
    if s["battery_alarm"]:
        return {"id": "low", "lowest": s["min_soc"], "alarm": bat.min_soc_alarm, "margin_W": margin}
    if margin < 0:
        return {"id": "draining", "short_W": -margin, "hours_left": s["final_soc"] * bat.capacity_Wh / -margin}
    if s.get("data_lost_MB", 0) > 0:
        return {"id": "loses_data", "lost_MB_per_day": s["data_lost_MB"] / s["duration_hours"] * 24, "made": made, "room": room}
    if c.enabled and made > 0 and made > room and (room > 0 or s["usable_contact_minutes"]):
        return {"id": "backlog", "made": made, "room": room}
    if c.enabled and not s["usable_contact_minutes"]:  # before an idle payload: one that runs over stations is idle because of this
        return {"id": "no_contact", "stations": len(sc.ground_stations)}
    idle = _payload_idle(sc, s)
    if idle:
        when = next(ld.when for ld in sc.spacecraft.loads if ld.name == idle)
        return {"id": "idle", "payload": idle, "over": {"target_access": "target", "ground_pass": "station"}.get(when), "too_dark": s.get("target_accesses_too_dark", 0)}
    if c.enabled and s["longest_gap_hours"] > MAX_GAP_H:
        return {"id": "long_gap", "gap_h": s["longest_gap_hours"]}
    if life:
        y, want = life["years"], life["mission_years"]
        if y["average"] < want:
            return {"id": "falls_early", "years": y["average"], "mission_years": want}
        if y["average"] - want > FCC_YEARS and not sc.mission.propulsive_disposal:
            return {"id": "stays_long", "years": y["average"], "mission_years": want, "limit": FCC_YEARS, "capped": life["capped"]["average"]}
    # nothing wrong: how close is each limit? 0 = at the limit, 1 = twice as good as needed
    near = {"power": margin / need if need > 0 else math.inf,
            "battery": (s["settled_min_soc"] - bat.min_soc_alarm) / max(1e-9, s["deepest_dip"]) if s["deepest_dip"] > 0 else math.inf}
    if c.enabled and made > 0:
        near["data"] = room / made - 1
    if c.enabled:
        near["contact"] = MAX_GAP_H / max(1e-6, s["longest_gap_hours"]) - 1
    k = min(near, key=near.get)
    return {"id": "ok", "tightest": k, "spare": near[k] if math.isfinite(near[k]) else None, "margin_W": margin, "need_W": need, "made": made, "room": room,
            "gap_h": s["longest_gap_hours"], "lowest": s["settled_min_soc"], "alarm": bat.min_soc_alarm}


def cleared(sc: Scenario, s: dict, was: str) -> bool:
    """Is the problem gone, with room to spare, and nothing worse in its place?"""
    now = problem(sc, s)["id"]
    if RANK.index(now) <= RANK.index(was):
        return False
    if was in ("cannot_aim", "no_contact"):  # the change must leave a design that works, not one with the next problem
        return now in ("long_gap", "falls_early", "stays_long", "ok")
    if RANK.index(was) <= RANK.index("draining"):
        need = s["orbit_avg_consumed_W"] + s["orbit_avg_unserved_W"]
        return s["orbit_avg_margin_W"] >= 0.5 * MARGIN * need and s["min_soc"] >= sc.spacecraft.battery.min_soc_alarm
    if was in ("loses_data", "backlog"):
        return s["downlink_capacity_MB_per_day"] >= (1 + MARGIN) * s["data_generated_MB_per_day"]
    return True


# --------------------------------------------------------------------------------- fixes
def nice(x: float) -> float:
    """Two significant figures."""
    return float(f"{x:.2g}") if x > 0 else 0.0


def _surface(sc: Scenario) -> float:
    x, y, z = sc.spacecraft.body_size_m()
    return 2 * (x * y + y * z + x * z)


def _is_wing(sc: Scenario) -> bool:
    x, y, z = sc.spacecraft.body_size_m()
    face = {0: y * z, 1: x * z, 2: x * y}
    side: dict = {}
    for p in sc.spacecraft.solar_panels:
        k = max(range(3), key=lambda i: abs(p.normal_body[i]))
        side.setdefault((k, p.normal_body[k] > 0), []).append(p)
    return any(p.mount == "wing" for p in sc.spacecraft.solar_panels) or any(
        sum(p.area_m2 for p in ps) > face[k] * 1.001 for (k, _), ps in side.items())


def _scale(values: list[float], lo: float, hi: float) -> list[float]:
    return sorted({nice(v) for v in values if lo < nice(v) <= hi * 1.0001})


def levers(sc: Scenario, p: dict, s: dict) -> list[dict]:
    """Changes worth trying for this problem, in the order they are tried. Each has a few values to test, easiest first."""
    sp, out = sc.spacecraft, []
    c = sp.comms

    def lever(key, unit, now, values, change, **more):
        if values:
            out.append({"lever": key, "unit": unit, "from": now, "values": values, "change": change, **more})
    if p["id"] == "cannot_aim":
        def aim(d, v):
            look = next((ld.mounted_on_body for ld in sp.loads if ld.payload_type and ld.mounted_on_body), None) or [0, 0, -1]
            side = [0, 1, 0] if abs(look[0]) > 0.5 else [1, 0, 0]
            if v == "earth":
                d["spacecraft"]["attitude"].update(mode="nadir_pointing", pointing_axis_body=look, secondary_axis_body=side, plan=[])
                return
            facing: dict = {}
            for x in sp.solar_panels:
                facing[tuple(x.normal_body)] = facing.get(tuple(x.normal_body), 0) + x.area_m2
            when = {ld.when for ld in sp.loads if ld.payload_type}
            plan = [{"when": "target_access", "axis_body": look, "tolerance_deg": 2}] if "target_access" in when and sc.targets else []
            if sc.ground_stations and (c.enabled or "ground_pass" in when):
                plan.append({"when": "ground_pass", "axis_body": look, "tolerance_deg": 5})
            d["spacecraft"]["attitude"].update(mode="sun_pointing", pointing_axis_body=list(max(facing, key=facing.get, default=(0, 0, 1))), plan=plan)
        lever("aim", "", None, ["sun", "earth"], aim)
    if p["id"] in ("flat", "low", "draining"):
        area = sum(x.area_m2 for x in sp.solar_panels)
        got = s["orbit_avg_delivered_W"]
        need = s["orbit_avg_consumed_W"] + s["orbit_avg_unserved_W"]
        k = max(1.0, need / got) if got > 0 else 3.0
        if s["orbit_avg_margin_W"] < 0.5 * MARGIN * need:
            if area and _is_wing(sc):
                def grow(d, v):
                    for x in d["spacecraft"]["solar_panels"]:
                        x["area_m2"] = x["area_m2"] * v / area
                lever("area", "m2", area, _scale([area * k * f for f in (1, 1.08, 1.16, 1.25, 1.4, 1.6, 2)], area, AREA_RATIO * _surface(sc)), grow, limit=AREA_RATIO * _surface(sc))
            elif sp.attitude.mode != "tumbling":
                axis = list(sp.attitude.pointing_axis_body) if sp.attitude.mode == "sun_pointing" else [0.0, 0.0, 1.0]
                eff = max([x.efficiency for x in sp.solar_panels] or [0.28])
                ref = need / (1361 * eff * 0.45) / 0.8  # rough middle for the values tried: about 45 % of full sun over an orbit

                def wings(d, v):
                    d["spacecraft"]["solar_panels"] = [{"name": f"wing {i}", "normal_body": axis, "area_m2": v / 2, "efficiency": eff, "mount": "wing"} for i in (1, 2)]
                lever("wings", "m2", area, _scale([ref * f for f in (0.6, 0.75, 0.9, 1.05, 1.25, 1.5, 2)], 0, AREA_RATIO * _surface(sc)), wings, limit=AREA_RATIO * _surface(sc))
            per = {ld.name: s["per_load"].get(ld.name, {}).get("on_fraction", 0.0) for ld in sp.loads}
            short = need * (1 + 0.5 * MARGIN) - got
            for ld in sorted(sp.loads, key=lambda x: -x.power_W * max(per[x.name], 1e-3))[:2]:
                on = {"always": 1.0, "sunlight": 1 - s["eclipse_fraction"], "eclipse": s["eclipse_fraction"]}.get(ld.when, per[ld.name])
                if on > 0 and ld.power_W > 0:
                    cut = short / on

                    def less(d, v, name=ld.name):
                        next(x for x in d["spacecraft"]["loads"] if x["name"] == name)["power_W"] = v
                    vals = sorted({nice(ld.power_W - cut * f) for f in (0.8, 0.95, 1.1, 1.25, 1.5, 1.8) if ld.power_W - cut * f > 0.25 * ld.power_W}, reverse=True)
                    lever("load", "W", ld.power_W, [v for v in vals if v < ld.power_W], less, name=ld.name)
        else:
            wh = sp.battery.capacity_Wh

            def cell(d, v):
                d["spacecraft"]["battery"]["capacity_Wh"] = v
            lever("battery", "Wh", wh, _scale([wh * f for f in (1.2, 1.5, 1.8, 2.2, 2.7, 3.5)], wh, 1e9), cell)
    if p["id"] in ("loses_data", "backlog"):
        made, room = p["made"], p["room"]
        k = (1 + MARGIN) * made / room if room > 0 else 0
        if k > 1 / (1 + MARGIN):
            if not c.link and k:
                band = _band(c)

                def speed(d, v):
                    d["spacecraft"]["comms"]["downlink_rate_kbps"] = v
                now = c.downlink_rate_kbps
                lever("speed", "kbps", now, _scale([now * k * f for f in (0.92, 1, 1.08, 1.2, 1.4, 1.7)], now, SPEED_LIMIT_KBPS[band]), speed, limit=SPEED_LIMIT_KBPS[band])
            lever("station", "", None, [g for g in STATIONS if _new_place(sc, g)], _add_station)
            big = max((ld for ld in sp.loads if ld.data_rate_kbps > 0), key=lambda x: x.data_rate_kbps * max(1e-6, s["per_load"].get(x.name, {}).get("on_fraction", 0)), default=None)
            if big and k:
                def slower(d, v):
                    next(x for x in d["spacecraft"]["loads"] if x["name"] == big.name)["data_rate_kbps"] = v
                now = big.data_rate_kbps
                lever("payload_rate", "kbps", now, sorted({nice(now / k * f) for f in (1.05, 0.98, 0.9, 0.8, 0.65, 0.5)} - {now}, reverse=True), slower, name=big.name)
        mb = c.storage_capacity_MB

        def store(d, v):
            d["spacecraft"]["comms"]["storage_capacity_MB"] = v
        lever("storage", "MB", mb, _scale([mb * f for f in (1.25, 1.5, 2, 3, 5, 8)], mb, 1e8), store)
    if p["id"] in ("no_contact", "long_gap"):
        lever("station", "", None, [g for g in STATIONS if _new_place(sc, g)], _add_station)
    if p["id"] in ("falls_early", "stays_long") and sc.orbit.type in ("sun_synchronous", "keplerian") and getattr(sc.orbit, "altitude_km", None):
        now, vals = sc.orbit.altitude_km, []
        for dh in range(5, 305, 5):
            h = 5 * round((now + (dh if p["id"] == "falls_early" else -dh)) / 5)
            if h < 300:
                break
            life = lifetime(_with(sc, lambda d, h=h: d["orbit"].update(altitude_km=h)))
            if life and problem(sc, s, life)["id"] == "ok":
                vals = [float(h)]
                break

        def move(d, v):
            d["orbit"]["altitude_km"] = v
        lever("altitude", "km", now, vals, move)
    return out


def _new_place(sc: Scenario, g: dict) -> bool:
    return all(abs(x.lat_deg - g["lat_deg"]) + abs(x.lon_deg - g["lon_deg"]) > 2 for x in sc.ground_stations) and g["name"] not in {x.name for x in [*sc.ground_stations, *sc.targets]}


def _add_station(d: dict, g: dict) -> None:
    d["ground_stations"].append(dict(g))
    if d["spacecraft"]["comms"]["stations"] is not None:
        d["spacecraft"]["comms"]["stations"].append(g["name"])
    plan = d["spacecraft"]["attitude"]["plan"]
    if len(d["ground_stations"]) == 1 and d["spacecraft"]["attitude"]["mode"] == "sun_pointing" and not any(r["when"] == "ground_pass" for r in plan):
        plan.append({"when": "ground_pass", "axis_body": [0, 0, -1], "tolerance_deg": 5})


def _with(sc: Scenario, change: Callable[[dict], None]) -> Scenario:
    d = copy.deepcopy(sc.model_dump(mode="json"))
    change(d)
    return Scenario.model_validate(d)


KEEP = ["min_soc", "settled_min_soc", "deepest_dip", "battery_alarm", "hours_without_power", "orbit_avg_margin_W", "orbit_avg_generated_W", "orbit_avg_consumed_W",
        "orbit_avg_unserved_W", "orbit_avg_losses_W", "orbit_avg_delivered_W", "data_generated_MB_per_day", "downlink_capacity_MB_per_day", "data_lost_MB", "data_backlog_growing",
        "longest_gap_hours", "usable_contact_minutes", "final_soc", "per_load", "duration_hours", "eclipse_fraction", "target_accesses", "target_accesses_too_dark",
        "contact_minutes_total", "passes_total"]


def try_design(scenario: dict) -> dict:
    """Runs in a worker process: one full simulation, summary only."""
    from .engine import run_scenario

    try:
        s = run_scenario(Scenario.model_validate(scenario), light=True).summary
    except Exception as e:  # noqa: BLE001  a value that cannot fly is just not the answer
        return {"error": f"{type(e).__name__}: {e}"}
    return {k: s[k] for k in KEEP if k in s}


Runner = Callable[[Callable, list[tuple]], list]  # runs fn(*args) for every args, results in order


def find_fix(sc: Scenario, p: dict, s: dict, run: Runner) -> Optional[dict]:
    """The smallest change that clears the problem with room to spare, found by simulating it."""
    tried = 0
    for lv in levers(sc, p, s):
        designs = [_with(sc, lambda d, v=v: lv["change"](d, v)) for v in lv["values"]]
        got = run(try_design, [(d.model_dump(mode="json"),) for d in designs])
        tried += len(got)
        good = [i for i, r in enumerate(got) if "error" not in r and cleared(designs[i], r, p["id"])]
        if lv["lever"] == "station" and good:  # not a scale: take the place that helps most
            good = [max(good, key=lambda i: (got[i]["downlink_capacity_MB_per_day"] if "downlink_capacity_MB_per_day" in got[i] else 0, -got[i]["longest_gap_hours"]))]
        if good:
            i, v = good[0], lv["values"][good[0]]
            return {"lever": lv["lever"], "unit": lv["unit"], "from": lv["from"], "to": v["name"] if isinstance(v, dict) else v, "name": lv.get("name"),
                    "tried": tried, "summary": got[i], "scenario": designs[i].model_dump(mode="json")}
    return None


def sturdier(sc: Scenario, p: dict, s: dict, fix: dict, cases: list[dict], run: Runner) -> Optional[dict]:
    """A larger step for a fix that did not hold in enough random runs. The size comes from how far the worst tenth of those
    runs fell short, and the new design is flown before it is offered."""
    lv = next((x for x in levers(sc, p, s) if x["lever"] == fix["lever"] and x.get("name") == fix.get("name")), None)
    if not lv or "limit" not in lv:
        return None
    if p["id"] in ("loses_data", "backlog"):
        have = [c["metrics"]["downlink_capacity_MB_per_day"] / max(1e-9, c["metrics"]["data_generated_MB_per_day"]) for c in cases if "error" not in c]
    else:
        have = [1 + c["metrics"]["orbit_avg_margin_W"] / max(1e-9, c["metrics"]["orbit_avg_consumed_W"] + c["metrics"]["orbit_avg_unserved_W"]) for c in cases if "error" not in c]
    have.sort()
    worst = have[int(0.6 * (1 - HOLDS) * len(have))] if have else 1.0
    v = nice(min(lv["limit"], fix["to"] * min(2.5, max(1.1, 1 / max(0.1, worst)))))
    if v <= fix["to"]:
        return None
    d = _with(sc, lambda x: lv["change"](x, v))
    r = run(try_design, [(d.model_dump(mode="json"),)])[0]
    if "error" in r or not cleared(d, r, p["id"]):
        return None
    return {**fix, "to": v, "tried": fix["tried"] + 1, "summary": r, "scenario": d.model_dump(mode="json")}


def next_station(sc: Scenario, s: dict, run: Runner) -> list[dict]:
    """What one more ground station would bring, for every place on the list. Each is a full simulation."""
    if not sc.spacecraft.comms.enabled:
        return []
    places = [g for g in STATIONS if _new_place(sc, g)]
    got = run(try_design, [(_with(sc, lambda d, g=g: _add_station(d, g)).model_dump(mode="json"),) for g in places])
    days = s["duration_hours"] / 24
    out = [{"name": g["name"], "lat_deg": g["lat_deg"], "lon_deg": g["lon_deg"], "gap_h": r["longest_gap_hours"], "room": r.get("downlink_capacity_MB_per_day"),
            "minutes_per_day": round(r["usable_contact_minutes"] / days, 1), "more_minutes_per_day": round((r["usable_contact_minutes"] - s["usable_contact_minutes"]) / days, 1)}
           for g, r in zip(places, got) if "error" not in r]
    return sorted(out, key=lambda x: (-x["more_minutes_per_day"], x["gap_h"]))


# --------------------------------------------------------------------------------- how sure
def spreads(sc: Scenario) -> list[dict]:
    """Small random changes used when the design lists none of its own. The sizes are design choices: what a first build
    usually misses its data sheet by."""
    sp, soc = sc.spacecraft, sc.spacecraft.battery.initial_soc
    out = [{"parameter": "battery.capacity_Wh", "sigma": 0.03 * sp.battery.capacity_Wh},
           {"parameter": "battery.initial_soc", "distribution": "uniform", "low": max(0.0, soc - 0.1), "high": min(1.0, soc + 0.1)}]
    if sp.solar_panels:
        out.append({"parameter": "panels.efficiency_scale", "sigma": 0.03})
    if sp.loads:
        out.append({"parameter": "loads.power_scale", "sigma": 0.05})
    if sc.orbit.type == "sun_synchronous" or (sc.orbit.type == "keplerian" and not sc.orbit.semi_major_axis_km):
        out.append({"parameter": "orbit.altitude_km", "sigma": 5.0})
    if sc.orbit.type == "sun_synchronous":
        out.append({"parameter": "orbit.ltan_hours", "sigma": 0.25})
    if sc.orbit.type in ("sun_synchronous", "keplerian") and (sc.ground_stations or sc.targets):
        # nobody chooses where in the orbit a rideshare lets go, and it decides which places are passed on which day
        out.append({"parameter": "orbit.true_anomaly_deg", "distribution": "uniform", "low": 0.0, "high": 360.0})
    if sp.comms.enabled:
        if not sp.comms.link:
            out.append({"parameter": "comms.downlink_rate_kbps", "sigma": 0.05 * sp.comms.downlink_rate_kbps})
        if any(ld.data_rate_kbps > 0 for ld in sp.loads):
            out.append({"parameter": "payloads.data_rate_scale", "sigma": 0.05})
    return out


def with_spreads(sc: Scenario, runs: Optional[int] = None) -> Scenario:
    d = sc.model_dump(mode="json")
    if not d["monte_carlo"]["dispersions"]:
        d["monte_carlo"]["dispersions"] = spreads(sc)
    if runs:
        d["monte_carlo"]["runs"] = runs
    return Scenario.model_validate(d)


def chance(sc: Scenario, cases: list[dict], what: str) -> dict:
    """Outcome of the random runs, and the input that matters most for the thing the verdict is about."""
    ok = [c for c in cases if "error" not in c]
    n, k = len(ok), 0 if what == "cannot_aim" else sum(c["worked"] for c in ok)  # every run of a tumbling design tumbles
    about = "data" if what in ("loses_data", "backlog", "data") else "battery" if what in ("low", "battery") else (
        "other" if what in ("cannot_aim", "idle", "no_contact", "long_gap", "falls_early", "stays_long") else "power")  # no single number to chart
    for c in ok:
        m = c["metrics"]
        c["score"] = m.get("downlink_capacity_MB_per_day", 0) - m.get("data_generated_MB_per_day", 0) if about == "data" else (
            m["min_soc"] - sc.spacecraft.battery.min_soc_alarm if about == "battery" else m["orbit_avg_margin_W"])
    ys = montecarlo._rank([c["score"] for c in ok]) if ok else []
    rows = [{"parameter": d.parameter, "rho": montecarlo._rank_correlation(montecarlo._rank([c["params"][d.parameter] for c in ok]), ys)} for d in sc.monte_carlo.dispersions]
    rows = sorted((r for r in rows if r["rho"] is not None), key=lambda r: -abs(r["rho"]))
    lo, hi = montecarlo.wilson(k, n)
    return {"runs": n, "worked": k, "errors": len(cases) - n, "range95": [round(lo, 3), round(hi, 3)], "about": about, "drivers": rows,
            "dispersions": [d.model_dump(mode="json") for d in sc.monte_carlo.dispersions],
            "lowest": sorted(round(c["metrics"]["settled_min_soc"], 4) for c in ok), "spare": sorted(float(f"{c['score']:.4g}") for c in ok)}


# --------------------------------------------------------------------------------- what if
def failures(sc: Scenario, s: dict) -> list[dict]:
    """Failure cases for the What if switch: the panel that makes most, and the ground station used most. Each is out from
    the start: averages over a flight that begins healthy would look better than the failure is."""
    out, at = [], 0.0
    panels = sc.spacecraft.solar_panels
    if panels:
        big = max(panels, key=lambda p: s.get("panel_avg_W", {}).get(p.name, p.area_m2 * p.efficiency))
        out.append({"id": "panel", "what": big.name, "start_h": at, "only": len(panels) == 1,
                    "scenario": _with(sc, lambda d: d["failures"].append({"type": "panel_failure", "target": big.name, "start_hours": at})).model_dump(mode="json")})
    if sc.ground_stations and sc.spacecraft.comms.enabled:
        used = [g.name for g in sc.ground_stations if sc.spacecraft.comms.stations is None or g.name in sc.spacecraft.comms.stations]
        big = max(used, key=lambda n: s["per_station"][n]["contact_minutes"])
        out.append({"id": "station", "what": big, "start_h": at, "only": len(used) == 1,
                    "scenario": _with(sc, lambda d: d["failures"].append({"type": "station_outage", "target": big, "start_hours": at})).model_dump(mode="json")})
    return out


def review_table(rev: dict) -> list[dict]:
    """The design review as a short table: one row per case, worst first."""
    from .review import severity

    order = sorted(rev["cases"], key=lambda c: (c["ok"], severity(c)))
    return [{"name": c["name"], "group": c["group"], "why": c["why"], "ok": c["ok"], "lowest": c.get("metrics", {}).get("min_soc"), "margin_W": c.get("metrics", {}).get("orbit_avg_margin_W"),
             "made": c.get("metrics", {}).get("data_generated_MB_per_day"), "room": c.get("metrics", {}).get("downlink_capacity_MB_per_day"),
             "failed": [k["check"] for k in c["checks"] if not k["ok"]]} for c in order]


def harder_cases(sc: Scenario, fix: Optional[dict], run: Runner, step: Callable[[str, int, int], None] = lambda *a: None) -> dict:
    """The design review, on the fixed design when there is a fix: a design that already fails would fail every case."""
    from . import review

    fixed = bool(fix and fix.get("scenario"))
    d = Scenario.model_validate(fix["scenario"]) if fixed else sc
    try:
        rev = review.run_review(d, review.ReviewOptions(case_hours=min(72.0, max(24.0, d.simulation.duration_hours))), lambda cases, done: run(review.run_variant, [(c,) for c in cases], lambda i, n: done()), lambda i, n: step("review", i, n))
        rows = [r for r in review_table(rev) if not (d.spacecraft.attitude.mode == "tumbling" and r["group"] == "safe mode")]  # it tumbles already
        return {"rows": rows, "cases": len(rows), "passed": sum(r["ok"] for r in rows), "fixed": fixed}
    except ValueError as e:
        return {"rows": [], "cases": 0, "passed": 0, "fixed": fixed, "error": str(e)}


def study(sc: Scenario, s: dict, run: Runner, save: Callable[[dict, str], dict], runs: Optional[int] = None,
          report: Callable[[dict], None] = lambda x: None, step: Callable[[str, int, int], None] = lambda *a: None) -> dict:
    """Everything the View page shows beyond the run itself, in the order it is most useful. `save(scenario, id)` runs a
    what-if case in full, stores it and returns its run_id and problem. `report` gets the partial answer after every stage."""
    life = lifetime(sc)
    p = problem(sc, s, life)
    out: dict = {"problem": p, "lifetime": life, "fix": None, "cases": [], "chance": None, "chance_fix": None, "stations": None, "review": None, "done": False}
    report(out)
    step("fix", 0, 1)
    if p["id"] != "ok":
        out["fix"] = find_fix(sc, p, s, run) or {"none": True}
    report(out)
    step("cases", 0, 1)

    def fly(todo: list[dict]) -> list[dict]:
        got = run(save, [(c["scenario"], c["id"]) for c in todo]) if todo else []
        return [{k: v for k, v in c.items() if k != "scenario"} | g for c, g in zip(todo, got)]
    out["cases"] = fly(failures(sc, s))
    report(out)

    about = p.get("tightest", p["id"])

    def randomly(design: Scenario, stage: str) -> tuple[dict, list[dict]]:
        mc = with_spreads(design, runs)
        plan, sj, total = montecarlo.plan(mc), mc.model_dump(mode="json"), mc.monte_carlo.runs
        step(stage, 0, total)
        got = run(montecarlo.run_case, [(sj, c, 2) for c in plan], lambda i, n: step(stage, i, n))
        return chance(mc, got, about), got
    out["chance"], _ = randomly(sc, "chance")
    report(out)
    fix = out["fix"]
    if fix and fix.get("scenario"):
        best = None
        for again in range(3):
            c, flown = randomly(Scenario.model_validate(fix["scenario"]), "chance_fix")
            if best is None or c["worked"] > best[1]["worked"]:
                best = (fix, c)
            if again == 2 or c["worked"] >= HOLDS * c["runs"]:
                break
            fix = sturdier(sc, p, s, fix, flown, run)
            if not fix:
                break
        out["fix"], out["chance_fix"] = best
        out["cases"] = fly([{"id": "fix", "what": None, "scenario": best[0]["scenario"]}]) + out["cases"]
        report(out)
    step("stations", 0, 1)
    out["stations"] = next_station(sc, s, run)
    report(out)
    step("review", 0, 1)
    out["review"] = harder_cases(sc, out["fix"], run, step)
    out["done"] = True
    report(out)
    return out
