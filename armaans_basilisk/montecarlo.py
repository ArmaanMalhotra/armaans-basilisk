"""Monte Carlo: run many dispersed copies of a scenario and report how often something goes wrong.

Each case is an independent Basilisk run in its own worker process (the same pattern Basilisk's
own MonteCarlo.Controller uses). Every case records its sampled inputs and seed, so any case can
be re-run exactly.
"""

from __future__ import annotations

import copy
import math
import os
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import timedelta
from typing import Callable, Optional

import numpy as np

from .schema import Dispersion, Scenario

SCALE_PARAMS = {"panels.efficiency_scale", "panels.area_scale", "loads.power_scale", "payloads.data_rate_scale"}
OFFSET_PARAMS = {"simulation.start_offset_days", "attitude.pointing_error_deg"}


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
        if o.type == "tle":
            raise ValueError("Orbit dispersions are not supported for TLE orbits (convert to Keplerian first)")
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
        params = {d.parameter: sample(sc, d, rng) for d in mc.dispersions}
        seed = int(child.generate_state(1)[0])
        out.append({"index": i, "seed": seed, "params": params})
    return out


def _worker_init():
    import Basilisk.simulation.spacecraft  # noqa: F401  (warm the import once per worker)


def run_case(scenario_json: dict, case: dict, curve_points: int = 200) -> dict:
    from .engine import run_scenario

    sc = Scenario.model_validate(scenario_json)
    try:
        dsc, pe = apply_case(sc, case["params"])
        r = run_scenario(dsc, pointing_error_deg=pe, rng_seed=case["seed"], light=True)
    except Exception as exc:  # report per-case failures instead of killing the batch
        return {**case, "error": f"{type(exc).__name__}: {exc}"}
    idx = np.linspace(0, len(r.t) - 1, min(curve_points, len(r.t))).astype(int)
    keys = ["min_soc", "final_soc", "battery_alarm", "hours_below_alarm", "orbit_avg_margin_W",
            "orbit_avg_generated_W", "eclipse_fraction", "max_eclipse_minutes", "passes_total",
            "contact_minutes_total", "longest_gap_hours", "altitude_change_km", "usable_contact_minutes",
            "data_generated_MB", "data_downlinked_MB", "data_lost_MB", "final_storage_MB", "max_storage_fraction",
            "downlink_fraction", "target_accesses", "load_shed_minutes", "energy_generated_Wh"]
    return {
        **case,
        "metrics": {k: r.summary[k] for k in keys if k in r.summary},
        "failed": bool(r.summary["battery_alarm"]),
        "curve_t_h": (r.t[idx] / 3600).round(4).tolist(),
        "curve_soc": r.series["soc"][idx].round(5).tolist(),
    }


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


def aggregate(sc: Scenario, cases: list[dict]) -> dict:
    ok = [c for c in cases if "error" not in c]
    errs = [c for c in cases if "error" in c]
    n = len(ok)
    k = sum(c["failed"] for c in ok)
    lo, hi = wilson(k, n)
    mins = np.array([c["metrics"]["min_soc"] for c in ok]) if ok else np.array([])
    pct = {f"p{q}": round(float(np.percentile(mins, q)), 4) for q in (1, 5, 50, 95, 99)} if n else {}
    sens = []
    for d in sc.monte_carlo.dispersions:
        xs = [c["params"][d.parameter] for c in ok]
        if n > 2 and np.std(xs) > 0 and np.std(mins) > 0:
            rho = float(np.corrcoef(_rank(xs), _rank(mins))[0, 1])
        else:
            rho = 0.0
        sens.append({"parameter": d.parameter, "spearman_vs_min_soc": round(rho, 3)})
    sens.sort(key=lambda s: -abs(s["spearman_vs_min_soc"]))
    worst = sorted(ok, key=lambda c: c["metrics"]["min_soc"])[:10]
    return {
        "runs_requested": len(cases),
        "runs_ok": n,
        "runs_errored": len(errs),
        "errors": [{"index": c["index"], "error": c["error"]} for c in errs[:20]],
        "failure_definition": f"battery state of charge drops below {sc.spacecraft.battery.min_soc_alarm:.0%}",
        "failures": k,
        "failure_rate": round(k / n, 5) if n else None,
        "failure_rate_ci95": [round(lo, 5), round(hi, 5)],
        "min_soc_percentiles": pct,
        "min_soc_mean": round(float(mins.mean()), 4) if n else None,
        "sensitivity": sens,
        "worst_cases": [{"index": c["index"], "min_soc": c["metrics"]["min_soc"], "params": c["params"]} for c in worst],
    }


def run_monte_carlo(sc: Scenario, *, workers: Optional[int] = None,
                    progress: Optional[Callable[[int, int], None]] = None,
                    executor: Optional[ProcessPoolExecutor] = None) -> dict:
    if not sc.monte_carlo.dispersions:
        raise ValueError("Add at least one dispersion to run a Monte Carlo")
    for d in sc.monte_carlo.dispersions:  # fail fast on unsupported combinations
        nominal_value(sc, d.parameter)
    cases = plan(sc)
    sj = sc.model_dump(mode="json")
    results = []
    own = executor is None
    ex = executor or ProcessPoolExecutor(max_workers=workers or max(1, (os.cpu_count() or 2) - 1),
                                         initializer=_worker_init)
    try:
        futs = [ex.submit(run_case, sj, c) for c in cases]
        for i, f in enumerate(as_completed(futs), 1):
            results.append(f.result())
            if progress:
                progress(i, len(cases))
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
    for a in axes:
        nominal_value(sc, a.parameter)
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
    results = []
    own = executor is None
    ex = executor or ProcessPoolExecutor(max_workers=workers or max(1, (os.cpu_count() or 2) - 1),
                                         initializer=_worker_init)
    try:
        futs = [ex.submit(run_case, sj, c) for c in cases]
        for i, f in enumerate(as_completed(futs), 1):
            results.append(f.result())
            if progress:
                progress(i, len(cases))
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
