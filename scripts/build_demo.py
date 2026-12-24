"""Precompute example results as static JSON for the online (GitHub Pages) demo.

    python scripts/build_demo.py [--mc-runs 60] [--no-sweep]

Writes frontend/public/demo/, which Vite copies into the built site. The demo UI reads these files
when no simulation engine is reachable.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "public" / "demo"


def dump(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":"), default=float))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mc-runs", type=int, default=60)
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    ap.add_argument("--no-sweep", action="store_true")
    ap.add_argument("--only", nargs="*", help="example ids to run (default: all)")
    args = ap.parse_args()

    os.environ["ARMAANS_BASILISK_HOME"] = tempfile.mkdtemp(prefix="ab_demo_")
    import yaml

    from armaans_basilisk import exports, montecarlo, storage
    from armaans_basilisk.engine import run_scenario
    from armaans_basilisk.schema import Scenario
    from armaans_basilisk.server import EXAMPLES, defaults, validation_report

    subprocess.run([sys.executable, Path(__file__).with_name("build_browser_engine.py")], check=True)
    from armaans_basilisk.trust import trust_labels

    if OUT.exists() and not args.only:
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True, exist_ok=True)
    dump(OUT / "defaults.json", defaults())
    rep = validation_report()
    dump(OUT / "validation.json", rep or {"generated": None, "checks": [], "note": "Validation report not generated yet."})

    examples, runs = [], []
    files = sorted(EXAMPLES.glob("*.yaml"))
    for f in files:
        d = yaml.safe_load(f.read_text())
        sc = Scenario.model_validate(d)
        examples.append({"id": f.stem, "name": sc.name, "description": sc.description})
        dump(OUT / "examples" / f"{f.stem}.json", sc.model_dump(mode="json"))
        if args.only and f.stem not in args.only:
            continue
        t0 = time.time()
        r = run_scenario(sc)
        rid = f.stem
        trust = trust_labels(sc, rep)
        meta = {"id": rid, "scenario": r.scenario, "start_utc": r.start_utc.isoformat(), "summary": r.summary,
                "passes": r.passes, "eclipses": r.eclipses, "meta": r.meta, "provenance": r.provenance,
                "station_info": r.station_info, "trust": trust}
        rd = OUT / "runs" / rid
        dump(rd / "meta.json", meta)
        dump(rd / "series.json", exports.plot_payload(r, 2000))
        dump(rd / "viz.json", exports.viz_payload(r, 2500))
        (rd / "export.czml").write_text(json.dumps(exports.to_czml(r)))
        (rd / "export.oem").write_text(exports.to_oem(r))
        (rd / "export.aem").write_text(exports.to_aem(r))
        (rd / "export.stk").write_text(exports.to_stk_e(r))
        s = r.summary
        runs.append({"id": rid, "name": sc.name, "run_utc": r.provenance["run_utc"], "min_soc": s["min_soc"],
                     "battery_alarm": s["battery_alarm"], "passes": s["passes_total"], "duration_hours": s["duration_hours"]})
        print(f"run {rid}: {time.time() - t0:.1f} s", flush=True)
    dump(OUT / "examples.json", examples)
    if not args.only:
        dump(OUT / "runs.json", runs)

    if args.only:
        return
    mcs, sweeps = [], []
    for stem in ["01_pulse_a_like_3u_sso", "06_eo_6u_imaging_downlink", "07_6u_sun_pointing_with_turns"]:
        sc = Scenario.model_validate(yaml.safe_load((EXAMPLES / f"{stem}.yaml").read_text()))
        if args.mc_runs:
            sc_mc = sc.model_copy(update={"monte_carlo": sc.monte_carlo.model_copy(update={"runs": args.mc_runs})})
            t0 = time.time()
            res = montecarlo.run_monte_carlo(sc_mc, workers=args.workers)
            mid = f"mc_{stem}"
            dump(OUT / "mc" / f"{mid}.json", {"id": mid, "scenario": sc_mc.model_dump(mode="json"),
                                             "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **res})
            st = res["stats"]
            mcs.append({"id": mid, "name": sc.name, "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                        "runs": st["runs_ok"], "failure_rate": st["failure_rate"], "ci95": st["failure_rate_ci95"]})
            print(f"mc {stem}: {time.time() - t0:.1f} s, failure rate {st['failure_rate']}", flush=True)
        if not args.no_sweep and sc.sweep.axes:
            t0 = time.time()
            res = montecarlo.run_sweep(sc, workers=args.workers)
            sid = f"sweep_{stem}"
            dump(OUT / "sweep" / f"{sid}.json", {"id": sid, "scenario": sc.model_dump(mode="json"),
                                                "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **res})
            sweeps.append({"id": sid, "name": sc.name, "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                           "axes": [a["parameter"] for a in res["axes"]], "runs": res["stats"]["runs"],
                           "feasible": res["stats"]["feasible"]})
            print(f"sweep {stem}: {time.time() - t0:.1f} s", flush=True)
    # pages that answer for the scenario on screen: the demo has them for unedited examples only
    from concurrent.futures import ProcessPoolExecutor

    from armaans_basilisk import review
    from armaans_basilisk.engine import provenance
    from armaans_basilisk.firstdays import FirstDays
    from armaans_basilisk.licensing import assess
    from armaans_basilisk.server import _first_days_job

    scs = {f.stem: Scenario.model_validate(yaml.safe_load(f.read_text())) for f in files}
    lic = {}
    for sc in scs.values():
        try:
            lic[sc.name] = assess(sc)
        except ValueError as e:
            print(f"licensing not available for {sc.name}: {e}")
    dump(OUT / "licensing.json", lic)
    first = {}
    for stem in ["08_rideshare_first_days_3u", "07_6u_sun_pointing_with_turns"]:  # a few MB each, so not for all
        first[scs[stem].name] = _first_days_job(scs[stem].model_dump(mode="json"), FirstDays().model_dump(mode="json"))
    dump(OUT / "firstdays.json", first)
    from armaans_basilisk.network import NetworkOptions, plan_network

    # Round, made-up prices: providers do not publish theirs
    sites = [("Svalbard", 78.23, 15.39, 450, 5, 12), ("Fairbanks", 64.86, -147.85, 150, 5, 10), ("Boulder", 40.015, -105.27, 1655, 10, 5),
             ("Ohio", 39.96, -83.0, 270, 10, 8), ("Singapore", 1.35, 103.82, 0, 10, 8), ("Cape Town", -33.92, 18.42, 0, 10, 8),
             ("Punta Arenas", -53.16, -70.91, 0, 10, 8), ("Dubbo", -32.25, 148.6, 270, 10, 8)]
    cand = [{"name": a, "lat_deg": b, "lon_deg": c, "alt_m": h, "min_elevation_deg": e, "price_per_minute": p} for a, b, c, h, e, p in sites]
    sc = scs["07_6u_sun_pointing_with_turns"]
    net = plan_network(sc, NetworkOptions(candidates=cand))
    net["notes"].insert(0, "The prices in this example are made up.")
    dump(OUT / "network.json", {sc.name: net})
    from armaans_basilisk.constellation import ConstellationOptions, size_constellation

    con = {}
    for stem in ["07_6u_sun_pointing_with_turns", "06_eo_6u_imaging_downlink"]:
        con[scs[stem].name] = size_constellation(scs[stem], ConstellationOptions(max_gap_h=24))
    dump(OUT / "constellation.json", con)
    reviews = []
    with ProcessPoolExecutor(args.workers) as ex:
        def map_cases(cases, on_done):
            return list(ex.map(review.run_variant, cases))

        for stem in ["07_6u_sun_pointing_with_turns", "06_eo_6u_imaging_downlink"]:
            t0, sc = time.time(), scs[stem]
            now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            rv = {"id": f"review_{stem}", "scenario": sc.model_dump(mode="json"), "created_utc": now,
                  **review.run_review(sc, review.ReviewOptions(), map_cases)}
            dump(OUT / "review" / f"{rv['id']}.json", rv)
            page = review.to_html(rv, sc, trust_labels(sc, rep), {**provenance(sc, 0.0), "run_utc": now})
            (OUT / "review" / f"{rv['id']}.html").write_text(page)
            reviews.append({"id": rv["id"], "name": sc.name, "created_utc": now, **rv["stats"]})
            print(f"review {stem}: {time.time() - t0:.1f} s, {rv['stats']['passed']} of {rv['stats']['cases']} cases met", flush=True)
    dump(OUT / "reviews.json", reviews)
    dump(OUT / "mc.json", mcs)
    dump(OUT / "sweeps.json", sweeps)
    shutil.rmtree(os.environ["ARMAANS_BASILISK_HOME"], ignore_errors=True)
    print("demo data written to", OUT)


if __name__ == "__main__":
    sys.path.insert(0, str(ROOT))
    main()
