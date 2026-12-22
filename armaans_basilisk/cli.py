"""Command line: `armaans-basilisk serve | run | mc | validate | schema`."""

from __future__ import annotations

import argparse
import json
import sys
import webbrowser
from pathlib import Path


def _load(path: str):
    import yaml

    from .schema import Scenario

    return Scenario.model_validate(yaml.safe_load(Path(path).read_text()))


def main(argv=None):
    p = argparse.ArgumentParser(prog="armaans-basilisk", description="Armaan's Basilisk - mission simulation powered by Basilisk")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve", help="Start the browser app")
    s.add_argument("--host", default="127.0.0.1")
    s.add_argument("--port", type=int, default=8765)
    s.add_argument("--no-browser", action="store_true")
    r = sub.add_parser("run", help="Run one scenario file and print the summary")
    r.add_argument("scenario")
    r.add_argument("--csv", help="Write the time series to this CSV file")
    r.add_argument("--czml", help="Write a CZML file for Cesium")
    r.add_argument("--save", action="store_true", help="Save the run to the workspace")
    m = sub.add_parser("mc", help="Run the scenario's Monte Carlo")
    m.add_argument("scenario")
    m.add_argument("--workers", type=int)
    v = sub.add_parser("validate", help="Run the validation suite and write the report")
    v.add_argument("--quick", action="store_true")
    sub.add_parser("schema", help="Print the scenario JSON Schema")
    a = p.parse_args(argv)

    if a.cmd == "serve":
        import uvicorn

        from pathlib import Path

        url = f"http://{a.host}:{a.port}"
        print(f"Armaan's Basilisk running at {url}  (Ctrl+C to stop)")
        if not (Path(__file__).parent / "static" / "index.html").exists():
            url = f"https://armaanmalhotra.github.io/armaans-basilisk/?engine=http://{a.host}:{a.port}"
            print(f"No local web UI built - opening the hosted UI, which connects to this engine: {url}")
        if not a.no_browser:
            import threading

            threading.Timer(1.5, lambda: webbrowser.open(url)).start()
        uvicorn.run("armaans_basilisk.server:app", host=a.host, port=a.port, log_level="warning")
    elif a.cmd == "run":
        from . import exports, storage
        from .engine import run_scenario
        from .trust import trust_labels

        sc = _load(a.scenario)
        res = run_scenario(sc)
        print(json.dumps(res.summary, indent=2))
        for w in res.meta["warnings"]:
            print("warning:", w, file=sys.stderr)
        if a.csv:
            Path(a.csv).write_text(exports.to_csv(res))
        if a.czml:
            Path(a.czml).write_text(json.dumps(exports.to_czml(res)))
        if a.save:
            print("saved run", storage.save_run(res, trust_labels(sc)))
    elif a.cmd == "mc":
        from .montecarlo import run_monte_carlo

        sc = _load(a.scenario)
        res = run_monte_carlo(sc, workers=a.workers,
                              progress=lambda i, n: print(f"\r{i}/{n}", end="", file=sys.stderr))
        print(file=sys.stderr)
        print(json.dumps(res["stats"], indent=2))
    elif a.cmd == "validate":
        from .validation import run_all

        rep = run_all(quick=a.quick)
        failed = [c for c in rep["checks"] if not c["passed"]]
        for c in rep["checks"]:
            print(("PASS " if c["passed"] else "FAIL ") + c["id"] + ": " + c["result"])
        sys.exit(1 if failed else 0)
    elif a.cmd == "schema":
        from .schema import scenario_json_schema

        print(json.dumps(scenario_json_schema(), indent=2))


if __name__ == "__main__":
    main()
