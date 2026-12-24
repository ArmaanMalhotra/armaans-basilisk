"""Command line: `armaans-basilisk serve | run | mc | review | licensing | firstdays | validate | schema`."""

from __future__ import annotations

import argparse
import json
import os
import sys
import webbrowser
from pathlib import Path


def _load(path: str):
    import yaml
    from pydantic import ValidationError

    from .schema import Scenario

    try:
        data = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
        if isinstance(data, dict) and str(data.get("format", "")).startswith("satsheet"):
            sys.exit(f"{path} is a Satsheet project. Convert it first: armaans-basilisk import-satsheet {path}")
        return Scenario.model_validate(data)
    except OSError as e:
        sys.exit(f"Cannot read {path}: {e.strerror}")
    except (yaml.YAMLError, UnicodeDecodeError) as e:
        sys.exit(f"{path} is not valid YAML or JSON: {e}")
    except ValidationError as e:
        sys.exit("\n".join([f"{path} has {e.error_count()} problem(s):"] + [
            f"  {'.'.join(str(x) for x in err['loc']) or 'scenario'}: {err['msg'].removeprefix('Value error, ')}" for err in e.errors()]))


def main(argv=None):
    try:
        _main(argv)
    except FileNotFoundError as e:
        sys.exit(f"Cannot read {e.filename}: {e.strerror}")
    except ValueError as e:  # the design cannot be run as asked; the message says why
        sys.exit(f"Error: {e}")


def _main(argv=None):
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
    v.add_argument("--workers", type=int)
    li = sub.add_parser("licensing", help="Licensing pre-assessment: lifetime, limits, power flux density")
    li.add_argument("scenario")
    fd = sub.add_parser("firstdays", help="First-days pack: pass predictions with uncertainty, ephemeris with covariance")
    fd.add_argument("scenario")
    fd.add_argument("--separation-state", help="Launch provider's separation-state report (replaces the scenario's orbit)")
    fd.add_argument("--payload", help="Payload name in that report (default: the first)")
    fd.add_argument("--year", type=int, help="Launch year, if the report has only a day of year")
    fd.add_argument("--days", type=float, default=3.0)
    fd.add_argument("--out", default=".", help="Folder for the .oem and .itc files")
    rv = sub.add_parser("review", help="Design-review pack: seasons, delivered orbit, end of life, faults, safe mode")
    rv.add_argument("scenario")
    rv.add_argument("--out", default="review.html", help="Report file (HTML, printable)")
    rv.add_argument("--workers", type=int)
    st = sub.add_parser("stations", help="Which ground stations to buy: every set of candidates compared, the best confirmed by full simulation")
    st.add_argument("scenario")
    st.add_argument("--candidates", required=True, help="CSV with a header: name,lat_deg,lon_deg and optionally alt_m,"
                    "min_elevation_deg,g_over_t_dBK,price_per_minute,price_per_pass,price_per_month")
    st.add_argument("--max-stations", type=int, default=3)
    st.add_argument("--max-age-h", type=float, help="90 %% of the data must land within this many hours")
    st.add_argument("--days", type=float, default=3.0)
    cn = sub.add_parser("constellation", help="Revisit of your targets for every layout of planes and satellites")
    cn.add_argument("scenario")
    cn.add_argument("--max-gap-h", type=float, help="Longest time any target may wait")
    cn.add_argument("--max-planes", type=int, default=3)
    cn.add_argument("--max-per-plane", type=int, default=6)
    im = sub.add_parser("import-satsheet", help="Turn a Satsheet project file into a scenario file")
    im.add_argument("project", help="The .satsheet.json file")
    im.add_argument("--out", help="Scenario file to write (default: next to the project, ending in .yaml)")
    im.add_argument("--best-estimates", action="store_true", help="Leave out maturity and system margins")
    sub.add_parser("schema", help="Print the scenario JSON Schema")
    a = p.parse_args(argv)

    if a.cmd == "serve":
        import uvicorn

        url = f"http://{a.host}:{a.port}"
        print(f"Armaan's Basilisk running at {url}  (Ctrl+C to stop)")
        if not (Path(__file__).parent / "static" / "index.html").exists():
            url = f"https://armaanmalhotra.github.io/armaans-basilisk/?engine=http://{a.host}:{a.port}"
            print(f"No local web UI built - opening the hosted UI, which connects to this engine: {url}")
        if not a.no_browser:
            import threading

            threading.Timer(1.5, lambda: webbrowser.open(url)).start()
        uvicorn.run("armaans_basilisk.server:app", host=a.host, port=a.port, log_level="warning")
    elif a.cmd == "stations":
        import csv

        from .network import NetworkOptions, plan_network

        with open(a.candidates, newline="", encoding="utf-8-sig") as fh:
            rows = [{k.strip(): v.strip() for k, v in r.items() if k and v and v.strip()} for r in csv.DictReader(fh)]
        try:
            res = plan_network(_load(a.scenario), NetworkOptions(candidates=rows, max_stations=a.max_stations, days=a.days,
                                                                 max_age_p90_h=a.max_age_h))
        except ValueError as e:
            p.error(str(e))
        for n in res["notes"] + res["warnings"]:
            print("note:", n, file=sys.stderr)
        print(f"The satellite makes {res['made_MB_per_day']:g} MB a day. {res['meeting']} of {res['tried']} sets meet the requirements.")
        for r in res["results"][:12]:
            age = f"{r['age_p90_h']:.1f} h" if r["age_p90_h"] is not None else "-"
            print(f"{'ok  ' if r['meets'] else 'miss'} {r['cost_per_month']:>9,.0f} a month  {r['delivered']:6.1%} delivered  90 % within {age:>7}  "
                  f"{' + '.join(r['stations'])}" + (f"  ({'; '.join(r['misses'])})" if r["misses"] else ""))
    elif a.cmd == "constellation":
        from .constellation import ConstellationOptions, size_constellation

        try:
            res = size_constellation(_load(a.scenario), ConstellationOptions(max_gap_h=a.max_gap_h, max_planes=a.max_planes,
                                                                             max_per_plane=a.max_per_plane))
        except ValueError as e:
            p.error(str(e))
        for n in res["notes"]:
            print("note:", n, file=sys.stderr)
        for r in res["layouts"]:
            print(f"{r['planes']} plane(s) x {r['per_plane']}: {r['satellites']:3} satellites, longest wait {r['longest_gap_h']:6.1f} h, "
                  f"average wait {r['average_wait_h']:5.1f} h" + ("  <- fewest that meets it" if r == res["pick"] else ""))
    elif a.cmd == "import-satsheet":
        from . import storage
        from .satsheet import to_scenario

        src = Path(a.project)
        try:
            res = to_scenario(json.loads(src.read_text(encoding="utf-8")), "cbe" if a.best_estimates else "total")
        except ValueError as e:
            p.error(str(e))
        for n in res["notes"]:
            print(f"[{n['kind']:^7}] {n['text']}")
        out = Path(a.out) if a.out else src.with_name(src.name.split(".")[0] + ".yaml")
        out.write_text(storage.dump_yaml(res["scenario"]), encoding="utf-8")
        print("Wrote", out)
    elif a.cmd == "licensing":
        from .licensing import assess

        res = assess(_load(a.scenario))
        print(res["banner"])
        for i in res["items"]:
            print(f"[{i['status']:^14}] {i['title']}: {i['value']}  (limit {i['limit']}; {i['source']})")
        print("DAS inputs:", json.dumps(res["das_inputs"]))
    elif a.cmd == "firstdays":
        from . import firstdays as f

        sc = _load(a.scenario)
        if a.separation_state:
            states = f.parse_opm(Path(a.separation_state).read_text(), a.year)
            st = next((s for s in states if s["name"] == a.payload), None) if a.payload else states[0]
            if st is None:
                p.error(f"payload '{a.payload}' is not in the report ({', '.join(s['name'] for s in states)})")
            print(f"Using {st['name']}: {st['note']}", file=sys.stderr)
            sc = type(sc).model_validate({**sc.model_dump(), "orbit": {
                "type": "state_vector", "frame": "ECEF", **{k: st[k] for k in ("epoch_utc", "position_m", "velocity_m_s")}}})
        res = f.first_days(sc, f.FirstDays(duration_days=a.days))
        for w in res["warnings"]:
            print("warning:", w, file=sys.stderr)
        for q in res["passes"]:
            print(f"{q['station']:16} {q['aos_utc'][:19]}Z  {q['duration_s'] / 60:4.1f} min  max el {q['max_elevation_deg']:4.0f}"
                  + (f"  AOS {q['aos_early_s']:+.0f}/{q['aos_late_s']:+.0f} s (95 %)" if q["aos_early_s"] is not None else ""))
        out = Path(a.out)
        out.mkdir(parents=True, exist_ok=True)
        (out / "first_days.oem").write_text(f.to_oem_cov(res))
        (out / "first_days.itc").write_text(f.to_modified_itc(res))
        print("Wrote", out / "first_days.oem", "and", out / "first_days.itc")
    elif a.cmd == "review":
        from concurrent.futures import ProcessPoolExecutor

        from . import review
        from .engine import provenance
        from .trust import trust_labels

        sc = _load(a.scenario)
        with ProcessPoolExecutor(a.workers or max(1, (os.cpu_count() or 2) - 1)) as ex:
            def run_all_cases(cases, on_done):
                out = []
                for r in ex.map(review.run_variant, cases):
                    out.append(r)
                    on_done()
                return out
            rev = review.run_review(sc, review.ReviewOptions(), run_all_cases,
                                    progress=lambda i, n: print(f"\r{i}/{n}", end="", file=sys.stderr))
        print(file=sys.stderr)
        for r in rev["cases"]:
            m = r.get("metrics", {})
            print(f"{'pass' if r['ok'] else 'FAIL'}  {r['name']:32} lowest charge {m.get('min_soc', 0):4.0%}  margin {m.get('orbit_avg_margin_W', 0):+6.2f} W")
        Path(a.out).write_text(review.to_html(rev, sc, trust_labels(sc), provenance(sc, 0.0)), encoding="utf-8")
        print("Wrote", a.out)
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

        rep = run_all(quick=a.quick, workers=a.workers or min(4, max(1, (os.cpu_count() or 2) - 1)))
        failed = [c for c in rep["checks"] if not c["passed"]]
        for c in rep["checks"]:
            print(("PASS " if c["passed"] else "FAIL ") + c["id"] + ": " + c["result"])
        sys.exit(1 if failed else 0)
    elif a.cmd == "schema":
        from .schema import scenario_json_schema

        print(json.dumps(scenario_json_schema(), indent=2))


if __name__ == "__main__":
    main()
