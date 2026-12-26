"""Monte Carlo: run many dispersed copies of a scenario and report how often something goes wrong.

Each case is an independent Basilisk run in its own worker process (the same pattern Basilisk's
own MonteCarlo.Controller uses). Every case records its sampled inputs and seed, so any case can
be re-run exactly.
"""

from __future__ import annotations

import copy
import itertools
import math
import os
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, wait
from datetime import timedelta
from typing import Callable, Optional

import numpy as np

from .schema import Dispersion, Scenario

SCALE_PARAMS = {"panels.efficiency_scale", "panels.area_scale", "loads.power_scale", "payloads.data_rate_scale"}
OFFSET_PARAMS = {"simulation.start_offset_days", "attitude.pointing_error_deg"}


class Cancelled(Exception):
    """The user stopped the batch."""


def check_effective(sc: Scenario, params: list[str]) -> None:
    """Refuse parameters that would be sampled but change nothing, so a flat result is never mistaken for robustness."""
    if len(set(params)) != len(params):
        raise ValueError(f"{next(p for p in params if params.count(p) > 1)} is listed more than once")
    c = sc.spacecraft.comms
    for p in params:
        nominal_value(sc, p)
        why = None
        if p.startswith("comms.") and not c.enabled:
            why = "comms are switched off"
        elif p == "comms.downlink_rate_kbps" and c.link:
            why = "the RF link budget sets the data rate"
        elif p == "payloads.data_rate_scale" and not (c.enabled and any(ld.data_rate_kbps > 0 for ld in sc.spacecraft.loads)):
            why = "no load produces data with comms switched on"
        elif p == "attitude.pointing_error_deg" and sc.spacecraft.attitude.mode in ("tumbling", "inertial") \
                and not sc.spacecraft.attitude.plan:
            why = f"{sc.spacecraft.attitude.mode} mode does not aim at anything"
        elif p.startswith("panels.") and not sc.spacecraft.solar_panels:
            why = "there are no solar panels"
        elif p == "loads.power_scale" and not any(ld.power_W > 0 for ld in sc.spacecraft.loads):
            why = "there are no loads"
        elif p == "simulation.start_offset_days" and sc.orbit.type in ("tle", "state_vector"):
            why = "the orbit sets the start time"
        elif p == "spacecraft.mass_kg" and not sc.environment.drag and sc.spacecraft.attitude.control == "ideal":
            why = "mass only matters with drag or reaction-wheel control"
        if why:
            raise ValueError(f"{p} would have no effect: {why}")


def limits(sc: Scenario, param: str) -> tuple[float, float]:
    """Physically allowed range of a sampled value."""
    pn = sc.spacecraft.solar_panels
    return {
        "battery.initial_soc": (0.0, 1.0), "battery.capacity_Wh": (1e-3, 1e5), "spacecraft.mass_kg": (1e-3, 2e4),
        "panels.efficiency_scale": (1e-3, 0.5 / max((p.efficiency for p in pn), default=0.5)),
        "panels.area_scale": (1e-3, 200.0 / max((p.area_m2 for p in pn), default=200.0)),
        "loads.power_scale": (0.0, 1e4 / max([ld.power_W for ld in sc.spacecraft.loads] + [1e-3])),
        "payloads.data_rate_scale": (0.0, 1e7 / max([ld.data_rate_kbps for ld in sc.spacecraft.loads] + [1e-3])),
        "comms.downlink_rate_kbps": (1e-3, 1e7), "comms.storage_capacity_MB": (1e-3, 1e8),
        "orbit.altitude_km": (150.0, 5999.0 if sc.orbit.type == "sun_synchronous" else 1e6), "orbit.inclination_deg": (0.0, 180.0),
        "attitude.pointing_error_deg": (-180.0, 180.0),
    }.get(param, (-math.inf, math.inf))


def nominal_value(sc: Scenario, param: str) -> float:
    o = sc.orbit
    if param in SCALE_PARAMS:
        return 1.0
    if param in OFFSET_PARAMS:
        return 0.0
    if param == "battery.initial_soc":
        return sc.spacecraft.battery.initial_soc
    if param == "battery.capacity_Wh":
        return sc.spacecraft.battery.capacity_Wh
    if param == "spacecraft.mass_kg":
        return sc.spacecraft.mass_kg
    if param == "comms.downlink_rate_kbps":
        return sc.spacecraft.comms.downlink_rate_kbps
    if param == "comms.storage_capacity_MB":
        return sc.spacecraft.comms.storage_capacity_MB
    if param.startswith("orbit."):
        field = param.split(".", 1)[1]
        if o.type in ("tle", "state_vector"):
            raise ValueError("Orbit dispersions need a Keplerian or sun-synchronous orbit, not a TLE or state vector")
        if field == "ltan_hours" and o.type != "sun_synchronous":
            raise ValueError("orbit.ltan_hours only applies to sun-synchronous orbits")
        if field in ("raan_deg", "inclination_deg") and o.type == "sun_synchronous":
            raise ValueError(f"orbit.{field} is fixed by the sun-synchronous condition; disperse ltan_hours instead")
        if field == "altitude_km" and o.type == "keplerian" and o.semi_major_axis_km:
            return o.semi_major_axis_km - 6378.1366
        return float(getattr(o, field))
    raise ValueError(f"Unknown dispersion parameter {param}")


def sample(sc: Scenario, d: Dispersion, rng: np.random.Generator) -> float:
    if d.distribution == "uniform":
        return float(rng.uniform(d.low, d.high))
    mean = d.mean if d.mean is not None else nominal_value(sc, d.parameter)
    return float(rng.normal(mean, d.sigma))


def apply_case(sc: Scenario, params: dict) -> tuple[Scenario, float]:
    """Return (dispersed scenario, pointing_error_deg)."""
    data = sc.model_dump(mode="python")
    data["monte_carlo"] = copy.deepcopy(data["monte_carlo"])
    pe = 0.0
    scd = data["spacecraft"]
    for p, v in params.items():
        if p == "battery.initial_soc":
            scd["battery"]["initial_soc"] = min(1.0, max(0.0, v))
        elif p == "battery.capacity_Wh":
            scd["battery"]["capacity_Wh"] = max(1e-3, v)
        elif p == "panels.efficiency_scale":
            for pn in scd["solar_panels"]:
                pn["efficiency"] = min(0.5, max(1e-4, pn["efficiency"] * v))
        elif p == "panels.area_scale":
            for pn in scd["solar_panels"]:
                pn["area_m2"] = max(1e-6, pn["area_m2"] * v)
        elif p == "loads.power_scale":
            for ld in scd["loads"]:
                ld["power_W"] = max(0.0, ld["power_W"] * v)
        elif p == "payloads.data_rate_scale":
            for ld in scd["loads"]:
                ld["data_rate_kbps"] = max(0.0, ld["data_rate_kbps"] * v)
        elif p == "comms.downlink_rate_kbps":
            scd["comms"]["downlink_rate_kbps"] = max(1e-3, v)
        elif p == "comms.storage_capacity_MB":
            scd["comms"]["storage_capacity_MB"] = max(1e-3, v)
        elif p == "spacecraft.mass_kg":
            scale = max(1e-3, v) / scd["mass_kg"]
            scd["mass_kg"] = max(1e-3, v)
            scd["inertia_kg_m2"] = [[x * scale for x in row] for row in scd["inertia_kg_m2"]]
        elif p.startswith("orbit."):
            field = p.split(".", 1)[1]
            o = data["orbit"]
            if field == "altitude_km":
                o["altitude_km"] = max(150.0, v)
                if o.get("semi_major_axis_km"):
                    o["semi_major_axis_km"] = None
            elif field == "ltan_hours":
                o["ltan_hours"] = v % 24
            elif field == "inclination_deg":
                o["inclination_deg"] = min(180.0, max(0.0, v))
            else:
                o[field] = ((v + 360.0) % 720.0) - 360.0
        elif p == "simulation.start_offset_days":
            data["simulation"]["start_utc"] = data["simulation"]["start_utc"] + timedelta(days=v)
        elif p == "attitude.pointing_error_deg":
            pe = abs(v)
    return Scenario.model_validate(data), pe


def plan(sc: Scenario) -> list[dict]:
    """Deterministic list of cases: [{index, seed, params}]."""
    mc = sc.monte_carlo
    root = np.random.SeedSequence(mc.seed)
    out = []
    for i, child in enumerate(root.spawn(mc.runs)):
        rng = np.random.default_rng(child)
        drawn = {d.parameter: sample(sc, d, rng) for d in mc.dispersions}
        # a draw outside the physical range is moved to its edge; the case records the value really used
        params = {p: float(min(max(v, limits(sc, p)[0]), limits(sc, p)[1])) for p, v in drawn.items()}
        seed = int(child.generate_state(1)[0])
        case = {"index": i, "seed": seed, "params": params}
        moved = [p for p in params if params[p] != drawn[p]]
        out.append({**case, "limited": moved} if moved else case)
    return out


def _worker_init():
    import Basilisk.simulation.spacecraft  # noqa: F401  (warm the import once per worker)


def worked(summary: dict) -> bool:
    """A run worked if the battery never fell below the alarm, was not draining, and all the data can get down."""
    return not (summary.get("battery_alarm") or summary.get("orbit_avg_margin_W", 0) < 0 or summary.get("data_lost_MB", 0) > 0 or summary.get("data_backlog_growing"))


def run_case(scenario_json: dict, case: dict, curve_points: int = 200) -> dict:
    from .engine import run_scenario

    sc = Scenario.model_validate(scenario_json)
    try:
        dsc, pe = apply_case(sc, case["params"])
        r = run_scenario(dsc, pointing_error_deg=pe, rng_seed=case["seed"], light=True)
    except Exception as exc:  # report per-case failures instead of killing the batch
        return {**case, "error": f"{type(exc).__name__}: {exc}"}
    idx = np.linspace(0, len(r.t) - 1, min(curve_points, len(r.t))).astype(int)
    keys = ["min_soc", "settled_min_soc", "deepest_dip", "data_backlog_growing", "downlink_capacity_MB_per_day", "data_generated_MB_per_day", "final_soc", "battery_alarm", "hours_below_alarm", "orbit_avg_margin_W",
            "orbit_avg_generated_W", "orbit_avg_consumed_W", "orbit_avg_unserved_W", "eclipse_fraction", "max_eclipse_minutes", "passes_total",
            "contact_minutes_total", "longest_gap_hours", "altitude_change_km", "usable_contact_minutes",
            "data_generated_MB", "data_downlinked_MB", "data_lost_MB", "final_storage_MB", "max_storage_fraction",
            "downlink_fraction", "target_accesses", "load_shed_minutes", "energy_generated_Wh", "hours_without_power",
            "data_latency_hours_p50", "data_latency_hours_p90", "target_longest_gap_hours", "link_closed_fraction_of_contact", "max_wheel_momentum_fraction"]
    return {
        **case,
        "metrics": {k: r.summary[k] for k in keys if r.summary.get(k) is not None},
        "failed": bool(r.summary["battery_alarm"]),
        "worked": worked(r.summary) and not any(ld.payload_type and ld.when != "never" and r.summary["per_load"].get(ld.name, {}).get("on_fraction") == 0 for ld in sc.spacecraft.loads),
        "curve_t_h": (r.t[idx] / 3600).round(4).tolist(),
        "curve_soc": r.series["soc"][idx].round(5).tolist(),
    }


def _run_cases(ex, scenario_json: dict, cases: list[dict], progress) -> list[dict]:
    return run_pool(ex, run_case, [(scenario_json, c) for c in cases], progress)


def run_pool(ex, fn, argsets: list[tuple], progress) -> list[dict]:
    """Feed the pool a few cases at a time, so single runs started meanwhile get a worker soon and a cancelled
    batch (progress raising Cancelled) stops within one case."""
    width = max(1, getattr(ex, "_max_workers", 2) - 1) if getattr(ex, "shared", False) else getattr(ex, "_max_workers", 2)
    todo, running, results = iter(argsets), set(), []
    try:
        while True:
            for args in itertools.islice(todo, width - len(running)):
                running.add(ex.submit(fn, *args))
            if not running:
                return results
            done, running = wait(running, return_when=FIRST_COMPLETED)
            for f in done:
                results.append(f.result())
                if progress:
                    progress(len(results), len(argsets))
    except BaseException:
        for f in running:
            f.cancel()
        raise


def wilson(k: int, n: int, z: float = 1.959963985) -> tuple[float, float]:
    if n == 0:
        return (0.0, 1.0)
    p = k / n
    den = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / den
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (max(0.0, centre - half), min(1.0, centre + half))


def _rank(x):
    x = np.asarray(x, float)
    order = np.argsort(x, kind="mergesort")
    ranks = np.empty(len(x))
    ranks[order] = np.arange(len(x))
    # average ties
    _, inv, counts = np.unique(x, return_inverse=True, return_counts=True)
    sums = np.bincount(inv, weights=ranks)
    return (sums / counts)[inv]


def _rank_correlation(rx, ry) -> float | None:
    """Spearman correlation from ranks; None when either side never changes."""
    if len(rx) < 3 or np.ptp(rx) == 0 or np.ptp(ry) == 0:
        return None
    return round(float(np.corrcoef(rx, ry)[0, 1]), 3)


def aggregate(sc: Scenario, cases: list[dict]) -> dict:
    ok = [c for c in cases if "error" not in c]
    errs = [c for c in cases if "error" in c]
    n = len(ok)
    k = sum(c["failed"] for c in ok)
    lo, hi = wilson(k, n)
    mins = np.array([c["metrics"]["min_soc"] for c in ok]) if ok else np.array([])
    pct = {f"p{q}": round(float(np.percentile(mins, q)), 4) for q in (1, 5, 50, 95, 99)} if n else {}
    settled = np.array([c["metrics"].get("settled_min_soc", c["metrics"]["min_soc"]) for c in ok])
    settled_pct = {f"p{q}": round(float(np.percentile(settled, q)), 4) for q in (1, 5, 50, 95, 99)} if n else {}
    by_metric = {}
    for key in sorted({k for c in ok for k in c["metrics"]}):
        got = [c for c in ok if c["metrics"].get(key) is not None]
        ys = _rank([float(c["metrics"][key]) for c in got])
        rows = [{"parameter": d.parameter, "rho": _rank_correlation(_rank([c["params"][d.parameter] for c in got]), ys), "cases": len(got)}
                for d in sc.monte_carlo.dispersions]
        if any(r["rho"] is not None for r in rows):  # an output that never changes has no drivers
            by_metric[key] = sorted(rows, key=lambda r: -abs(r["rho"] or 0.0))
    sens = [{"parameter": r["parameter"], "spearman_vs_min_soc": r["rho"] or 0.0} for r in by_metric.get("min_soc", [])]
    worst = sorted(ok, key=lambda c: (c["metrics"]["min_soc"], c["metrics"].get("orbit_avg_margin_W", 0.0)))[:10]
    return {
        "runs_requested": len(cases),
        "runs_ok": n,
        "runs_errored": len(errs),
        "runs_with_limited_draws": sum(1 for c in cases if c.get("limited")),
        "errors": [{"index": c["index"], "error": c["error"]} for c in errs[:20]],
        "failure_definition": f"battery state of charge drops below {sc.spacecraft.battery.min_soc_alarm:.0%}",
        "failures": k,
        "failure_rate": round(k / n, 5) if n else None,
        "failure_rate_ci95": [round(lo, 5), round(hi, 5)],
        "min_soc_percentiles": pct,
        "settled_min_soc_percentiles": settled_pct,
        "worked": sum(bool(c.get("worked")) for c in ok),
        "min_soc_mean": round(float(mins.mean()), 4) if n else None,
        "sensitivity": sens,
        "sensitivity_by_metric": by_metric,
        "worst_cases": [{"index": c["index"], "min_soc": c["metrics"]["min_soc"], "params": c["params"]} for c in worst],
    }


def run_monte_carlo(sc: Scenario, *, workers: Optional[int] = None,
                    progress: Optional[Callable[[int, int], None]] = None,
                    executor: Optional[ProcessPoolExecutor] = None) -> dict:
    if not sc.monte_carlo.dispersions:
        raise ValueError("Add at least one dispersion to run a Monte Carlo")
    check_effective(sc, [d.parameter for d in sc.monte_carlo.dispersions])  # fail fast
    cases = plan(sc)
    sj = sc.model_dump(mode="json")
    own = executor is None
    ex = executor or ProcessPoolExecutor(max_workers=workers or max(1, (os.cpu_count() or 2) - 1),
                                         initializer=_worker_init)
    try:
        results = _run_cases(ex, sj, cases, progress)
    finally:
        if own:
            ex.shutdown(wait=True)
    results.sort(key=lambda c: c["index"])
    return {"stats": aggregate(sc, results), "cases": results}


# ----------------------------------------------------------------------------- parameter sweeps
def plan_sweep(sc: Scenario) -> list[dict]:
    """Full-factorial grid over 1 or 2 sweep axes: [{index, seed, params, grid}]."""
    axes = sc.sweep.axes
    if not axes:
        raise ValueError("Add at least one sweep axis")
    check_effective(sc, [a.parameter for a in axes])
    for a in axes:
        lo, hi = limits(sc, a.parameter)
        for v in a.values:
            if not lo <= v <= hi:
                raise ValueError(f"{a.parameter} = {v:g} is outside its allowed range ({lo:g} to {hi:g})")
        if len(set(a.values)) != len(a.values):
            raise ValueError(f"{a.parameter} has repeated values")
    out = []
    if len(axes) == 1:
        for i, v in enumerate(axes[0].values):
            out.append({"index": i, "seed": 0, "params": {axes[0].parameter: v}, "grid": [i]})
    else:
        k = 0
        for i, v in enumerate(axes[0].values):
            for j, w in enumerate(axes[1].values):
                out.append({"index": k, "seed": 0, "params": {axes[0].parameter: v, axes[1].parameter: w},
                            "grid": [i, j]})
                k += 1
    return out


def run_sweep(sc: Scenario, *, workers: Optional[int] = None,
              progress: Optional[Callable[[int, int], None]] = None,
              executor: Optional[ProcessPoolExecutor] = None) -> dict:
    cases = plan_sweep(sc)
    if len(cases) > 2500:
        raise ValueError(f"Sweep has {len(cases)} cases; keep it under 2500")
    sj = sc.model_dump(mode="json")
    own = executor is None
    ex = executor or ProcessPoolExecutor(max_workers=workers or max(1, (os.cpu_count() or 2) - 1),
                                         initializer=_worker_init)
    try:
        results = _run_cases(ex, sj, cases, progress)
    finally:
        if own:
            ex.shutdown(wait=True)
    results.sort(key=lambda c: c["index"])
    axes = [{"parameter": a.parameter, "values": a.values} for a in sc.sweep.axes]
    ok = [c for c in results if "error" not in c]
    metrics = sorted({k for c in ok for k, v in c["metrics"].items() if isinstance(v, (int, float))})
    # best feasible case: no battery alarm, then max downlinked data, then max min_soc
    feas = [c for c in ok if not c["failed"]]
    best = max(feas, key=lambda c: (c["metrics"].get("data_downlinked_MB") or 0, c["metrics"]["min_soc"]), default=None)
    return {"axes": axes, "metrics": metrics, "cases": results,
            "stats": {"runs": len(results), "runs_ok": len(ok), "feasible": len(feas),
                      "failure_definition": f"battery state of charge drops below {sc.spacecraft.battery.min_soc_alarm:.0%}",
                      "best_index": best["index"] if best else None,
                      "errors": [{"index": c["index"], "error": c["error"]} for c in results if "error" in c][:20]}}
