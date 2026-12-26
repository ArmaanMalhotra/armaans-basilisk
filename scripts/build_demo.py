"""Simulate the demos and save everything the public site shows, as static JSON.

    python scripts/build_demo.py [--mc-runs 100] [--workers N] [--only 1_earth_imager ...] [--out DIR]

For every design in armaans_basilisk/demos it writes frontend/public/demo/<id>/:
  run.json        the design, summary, contacts and trust notes      viz.json      flight data for the globe and main graphs
  study.json      verdict, tested fix, random runs, design review    series.json   everything else, for "All engineering data"
  <case>.json     one per what-if case: run and flight data together  export.*      the download formats
Vite copies the folder into the built site. The page reads these files when no engine is running.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
OUT = ROOT / "frontend" / "public" / "demo"


def dump(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":"), default=float, allow_nan=False))


def _run_view(r, report) -> dict:
    from armaans_basilisk.schema import Scenario
    from armaans_basilisk.trust import trust_labels

    return {"id": None, "scenario": r.scenario, "start_utc": r.start_utc.isoformat(), "summary": r.summary, "passes": r.passes, "eclipses": r.eclipses,
            "meta": r.meta, "provenance": r.provenance, "station_info": r.station_info, "trust": trust_labels(Scenario.model_validate(r.scenario), report)}


def thin(r, every_s: float = 30.0):
    """The same run with fewer rows, so that the downloads on the website stay small. A tumbling satellite keeps 10 s, or its
    attitude could not be followed between rows."""
    from dataclasses import replace

    n = len(r.t)
    k = max(1, round((10.0 if r.scenario["spacecraft"]["attitude"]["mode"] == "tumbling" else every_s) / float(r.t[1] - r.t[0])))
    idx = sorted({*range(0, n, k), n - 1})
    return replace(r, t=r.t[idx], series={key: v[idx] if getattr(v, "shape", (0,))[0] == n else v for key, v in r.series.items()})


def main_run(path: str, out: str) -> dict:
    """Runs in a worker process: the demo itself, with every export."""
    import yaml

    from armaans_basilisk import exports
    from armaans_basilisk.engine import run_scenario
    from armaans_basilisk.schema import Scenario
    from armaans_basilisk.server import validation_report

    f, r = Path(path), run_scenario(Scenario.model_validate(yaml.safe_load(Path(path).read_text())))
    d = Path(out) / f.stem
    dump(d / "run.json", {**_run_view(r, validation_report()), "id": f.stem})
    dump(d / "viz.json", exports.viz_payload(r))
    dump(d / "series.json", exports.plot_payload(r, 3000))
    small = thin(r)
    for ext, fn in (("csv", exports.to_csv), ("oem", exports.to_oem), ("aem", exports.to_aem), ("e", exports.to_stk_e), ("czml", lambda x: json.dumps(exports.to_czml(x)))):
        (d / f"export.{ext}").write_text(fn(small))
    return {"id": f.stem, "scenario": r.scenario, "summary": r.summary}


def case_run(folder: str, scenario: dict, name: str) -> dict:
    """Runs in a worker process: one what-if case."""
    from armaans_basilisk import exports, insight
    from armaans_basilisk.engine import run_scenario
    from armaans_basilisk.schema import Scenario
    from armaans_basilisk.server import validation_report

    sc = Scenario.model_validate(scenario)
    r = run_scenario(sc)
    dump(Path(folder) / f"{name}.json", {"run": {**_run_view(r, validation_report()), "id": name}, "viz": exports.viz_payload(r)})
    life = insight.lifetime(sc)
    return {"run_id": name, "problem": insight.problem(sc, r.summary, life), "lifetime": life}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mc-runs", type=int, default=100)
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    ap.add_argument("--only", nargs="*", help="demo ids (default: all)")
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args()
    from armaans_basilisk import insight, montecarlo
    from armaans_basilisk.schema import Scenario
    from armaans_basilisk.server import validation_report

    if a.out.exists() and not a.only:
        shutil.rmtree(a.out)
    files = [f for f in sorted((ROOT / "armaans_basilisk" / "demos").glob("*.yaml")) if not a.only or f.stem in a.only]
    dump(a.out / "validation.json", validation_report() or {"generated": None, "checks": []})
    t0 = time.time()
    with ProcessPoolExecutor(a.workers, initializer=montecarlo._worker_init) as ex:
        for d in list(ex.map(main_run, map(str, files), [str(a.out)] * len(files))):
            t, folder = time.time(), a.out / d["id"]

            def run(fn, args, progress=None):
                return list(ex.map(fn, *zip(*args))) if args else []
            sc = Scenario.model_validate(d["scenario"])
            res = insight.study(sc, d["summary"], run, partial(case_run, str(folder)), a.mc_runs)
            dump(folder / "study.json", res)
            fix = res["fix"] or {}
            print(f"{d['id']}: {res['problem']['id']}, fix {fix.get('lever')} {fix.get('from')} -> {fix.get('to')}, worked {res['chance']['worked']} of {res['chance']['runs']}"
                  + (f", with the fix {res['chance_fix']['worked']}" if res["chance_fix"] else "") + f", review {res['review']['passed']} of {res['review']['cases']}, {time.time() - t:.0f} s", flush=True)
    print(f"written to {a.out} in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
