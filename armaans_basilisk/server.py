"""FastAPI backend: validate scenarios, run Basilisk in worker processes, serve results and the UI."""

from __future__ import annotations

import asyncio
import json
import os
import threading
import time
import traceback
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from importlib import resources
from pathlib import Path
from typing import Any

import yaml
from fastapi import Body, FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from . import APP_NAME, __version__, exports, montecarlo, storage
from .schema import SCHEMA_VERSION, Scenario, scenario_json_schema
from .trust import trust_labels

PKG = Path(__file__).parent
STATIC = PKG / "static"
EXAMPLES = PKG / "examples"
VALIDATION_REPORT = PKG / "validation_report.json"
HOSTED_UI = "https://armaanmalhotra.github.io/armaans-basilisk/"

app = FastAPI(title=APP_NAME, version=__version__)


# The hosted (GitHub Pages) UI can talk to an engine running on the user's own machine.
# Allow cross-origin calls plus Chrome's Private Network Access preflight.
@app.middleware("http")
async def _cors(request, call_next):
    origin = request.headers.get("origin")
    if request.method == "OPTIONS":
        resp = Response(status_code=204)
    else:
        resp = await call_next(request)
    if origin:
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Vary"] = "Origin"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
        resp.headers["Access-Control-Allow-Headers"] = request.headers.get("access-control-request-headers", "*")
        resp.headers["Access-Control-Allow-Private-Network"] = "true"
        resp.headers["Access-Control-Max-Age"] = "600"
    return resp

_executor: ProcessPoolExecutor | None = None
_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()


def executor() -> ProcessPoolExecutor:
    global _executor
    if _executor is None:
        n = int(os.environ.get("ARMAANS_BASILISK_WORKERS", max(1, (os.cpu_count() or 2) - 1)))
        _executor = ProcessPoolExecutor(max_workers=n, initializer=montecarlo._worker_init)
    return _executor


@app.on_event("shutdown")
def _shutdown():
    if _executor is not None:
        _executor.shutdown(cancel_futures=True)


# ------------------------------------------------------------------------- helpers
def parse_scenario(data: Any) -> Scenario:
    if isinstance(data, str):
        data = yaml.safe_load(data)
    try:
        return Scenario.model_validate(data)
    except ValidationError as e:
        raise HTTPException(422, detail=[{"loc": ".".join(str(x) for x in err["loc"]), "msg": err["msg"]}
                                         for err in e.errors()])


def validation_report() -> dict | None:
    if VALIDATION_REPORT.exists():
        return json.loads(VALIDATION_REPORT.read_text())
    return None


def _run_job(scenario_json: dict) -> dict:
    """Runs in a worker process: simulate, save, return the run id."""
    from .engine import run_scenario

    sc = Scenario.model_validate(scenario_json)
    r = run_scenario(sc)
    rid = storage.save_run(r, trust_labels(sc, validation_report()))
    return {"run_id": rid, "summary": r.summary}


def _new_job(kind: str) -> str:
    jid = storage.new_id("job")
    with _jobs_lock:
        _jobs[jid] = {"id": jid, "kind": kind, "status": "running", "progress": 0.0, "done": 0, "total": 1,
                      "started": time.time(), "result_id": None, "error": None}
    return jid


def _update(jid: str, **kw):
    with _jobs_lock:
        _jobs[jid].update(kw)


# ------------------------------------------------------------------------------ meta
@app.get("/api/health")
def health():
    from Basilisk import __version__ as bsk

    return {"status": "ok", "app": APP_NAME, "version": __version__, "basilisk_version": bsk, "schema_version": SCHEMA_VERSION,
            "workspace": str(storage.home()), "workers": executor()._max_workers}


@app.get("/api/schema")
def schema():
    return scenario_json_schema()


@app.get("/api/defaults")
def defaults():
    return Scenario().model_dump(mode="json")


@app.post("/api/validate")
def validate(data: Any = Body(...)):
    sc = parse_scenario(data)
    from .compiler import initial_orbit

    info = {}
    try:
        o = initial_orbit(sc)
        import math as _m
        info = {"a_km": o.a_m / 1e3, "e": o.e, "i_deg": o.i_deg, "raan_deg": o.raan_deg, "source": o.source,
                "period_min": 2 * _m.pi * _m.sqrt(o.a_m ** 3 / 3.98600436e14) / 60,
                "perigee_km": (o.a_m * (1 - o.e) - 6378136.6) / 1e3, "apogee_km": (o.a_m * (1 + o.e) - 6378136.6) / 1e3}
    except Exception as e:
        raise HTTPException(422, detail=[{"loc": "orbit", "msg": str(e)}])
    return {"ok": True, "orbit": info, "trust": trust_labels(sc, validation_report())}


@app.post("/api/yaml")
def to_yaml(data: Any = Body(...)):
    sc = parse_scenario(data)
    return PlainTextResponse(storage.dump_yaml(sc.model_dump(mode="json")), media_type="text/yaml")


@app.post("/api/parse")
def parse(text: str = Body(..., media_type="text/plain")):
    """Parse YAML or JSON text into a validated scenario (used by file upload / YAML editor)."""
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as e:
        raise HTTPException(422, detail=[{"loc": "file", "msg": f"Not valid YAML/JSON: {e}"}])
    return parse_scenario(data).model_dump(mode="json")


@app.get("/api/examples")
def list_examples():
    out = []
    for f in sorted(EXAMPLES.glob("*.yaml")):
        d = yaml.safe_load(f.read_text())
        out.append({"id": f.stem, "name": d.get("name"), "description": d.get("description", "")})
    return out


@app.get("/api/examples/{eid}")
def get_example(eid: str):
    f = EXAMPLES / f"{storage._safe(eid)}.yaml"
    if not f.exists():
        raise HTTPException(404)
    return parse_scenario(yaml.safe_load(f.read_text())).model_dump(mode="json")


@app.get("/api/validation")
def get_validation():
    rep = validation_report()
    if rep is None:
        return {"generated": None, "checks": [], "note": "Run `armaans-basilisk validate` to generate the report."}
    return rep


# --------------------------------------------------------------------------- scenarios
@app.get("/api/scenarios")
def scenarios():
    return storage.list_scenarios()


@app.post("/api/scenarios")
def save_scenario(data: Any = Body(...)):
    sc = parse_scenario(data)
    return {"id": storage.save_scenario(sc.model_dump(mode="json"))}


@app.get("/api/scenarios/{sid}")
def get_scenario(sid: str):
    try:
        return parse_scenario(storage.load_scenario(sid)).model_dump(mode="json")
    except FileNotFoundError:
        raise HTTPException(404)


@app.delete("/api/scenarios/{sid}")
def del_scenario(sid: str):
    storage.delete_scenario(sid)
    return {"ok": True}


# ------------------------------------------------------------------------------- jobs
@app.post("/api/runs")
async def start_run(data: Any = Body(...)):
    sc = parse_scenario(data)
    jid = _new_job("run")
    loop = asyncio.get_running_loop()
    fut = loop.run_in_executor(executor(), _run_job, sc.model_dump(mode="json"))

    def done(f):
        try:
            res = f.result()
            _update(jid, status="done", progress=1.0, done=1, result_id=res["run_id"])
        except Exception as e:  # noqa: BLE001
            _update(jid, status="error", error=f"{type(e).__name__}: {e}")

    fut.add_done_callback(done)
    return {"job_id": jid}


@app.post("/api/montecarlo")
async def start_mc(data: Any = Body(...)):
    sc = parse_scenario(data)
    try:
        if not sc.monte_carlo.dispersions:
            raise ValueError("Add at least one dispersion to run a Monte Carlo")
        for d in sc.monte_carlo.dispersions:
            montecarlo.nominal_value(sc, d.parameter)
    except ValueError as e:
        raise HTTPException(422, detail=[{"loc": "monte_carlo", "msg": str(e)}])
    jid = _new_job("montecarlo")
    _update(jid, total=sc.monte_carlo.runs)

    def work():
        try:
            res = montecarlo.run_monte_carlo(sc, executor=executor(),
                                             progress=lambda i, n: _update(jid, done=i, total=n, progress=i / n))
            mid = storage.save_mc(sc.model_dump(mode="json"), res)
            _update(jid, status="done", progress=1.0, result_id=mid)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            _update(jid, status="error", error=f"{type(e).__name__}: {e}")

    threading.Thread(target=work, daemon=True).start()
    return {"job_id": jid}


@app.post("/api/sweep")
async def start_sweep(data: Any = Body(...)):
    sc = parse_scenario(data)
    try:
        cases = montecarlo.plan_sweep(sc)
    except ValueError as e:
        raise HTTPException(422, detail=[{"loc": "sweep", "msg": str(e)}])
    jid = _new_job("sweep")
    _update(jid, total=len(cases))

    def work():
        try:
            res = montecarlo.run_sweep(sc, executor=executor(),
                                       progress=lambda i, n: _update(jid, done=i, total=n, progress=i / n))
            sid = storage.save_sweep(sc.model_dump(mode="json"), res)
            _update(jid, status="done", progress=1.0, result_id=sid)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            _update(jid, status="error", error=f"{type(e).__name__}: {e}")

    threading.Thread(target=work, daemon=True).start()
    return {"job_id": jid}


@app.get("/api/sweep")
def sweeps():
    return storage.list_sweeps()


@app.get("/api/sweep/{sid}")
def get_sweep(sid: str):
    try:
        return storage.load_sweep(sid)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Sweep not found")


@app.get("/api/sweep/{sid}/case/{idx}")
def sweep_case(sid: str, idx: int):
    m = get_sweep(sid)
    case = next((c for c in m["cases"] if c["index"] == idx), None)
    if case is None:
        raise HTTPException(404)
    sc = Scenario.model_validate(m["scenario"])
    dsc, _ = montecarlo.apply_case(sc, case["params"])
    d = dsc.model_dump(mode="json")
    d["name"] = f"{sc.name} - sweep case {idx}"
    d["description"] = "Sweep case: " + ", ".join(f"{k}={v:.4g}" for k, v in case["params"].items())
    return d


@app.delete("/api/sweep/{sid}")
def del_sweep(sid: str):
    storage.delete_sweep(sid)
    return {"ok": True}


@app.get("/api/jobs/{jid}")
def job(jid: str):
    with _jobs_lock:
        j = _jobs.get(jid)
        if not j:
            raise HTTPException(404)
        return {**j, "elapsed_s": round(time.time() - j["started"], 2)}


# ------------------------------------------------------------------------------- runs
@app.get("/api/runs")
def runs():
    return storage.list_runs()


def _load(rid: str):
    try:
        return storage.load_run(rid)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Run not found")


@app.get("/api/runs/{rid}")
def get_run(rid: str):
    try:
        return storage.load_run_meta(rid)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Run not found")


@app.get("/api/runs/{rid}/series")
def run_series(rid: str, max_points: int = 3000):
    r = _load(rid)
    return exports.plot_payload(r, max(200, min(max_points, 20000)))


@app.get("/api/runs/{rid}/viz")
def run_viz(rid: str, max_points: int = 4000):
    r = _load(rid)
    return exports.viz_payload(r, max(200, min(max_points, 20000)))


EXPORTS = {
    "csv": ("text/csv", "csv", exports.to_csv),
    "czml": ("application/json", "czml", lambda r: json.dumps(exports.to_czml(r))),
    "oem": ("text/plain", "oem", exports.to_oem),
    "aem": ("text/plain", "aem", exports.to_aem),
    "stk": ("text/plain", "e", exports.to_stk_e),
}


@app.get("/api/runs/{rid}/export/{fmt}")
def run_export(rid: str, fmt: str):
    if fmt == "yaml":
        m = get_run(rid)
        return Response(storage.dump_yaml(m["scenario"]), media_type="text/yaml",
                        headers={"Content-Disposition": f'attachment; filename="{rid}.yaml"'})
    if fmt == "json":
        return Response(json.dumps(get_run(rid), indent=1), media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="{rid}.json"'})
    if fmt not in EXPORTS:
        raise HTTPException(404, "Unknown export format")
    mt, ext, fn = EXPORTS[fmt]
    return Response(fn(_load(rid)), media_type=mt,
                    headers={"Content-Disposition": f'attachment; filename="{rid}.{ext}"'})


@app.delete("/api/runs/{rid}")
def del_run(rid: str):
    storage.delete_run(rid)
    return {"ok": True}


# ------------------------------------------------------------------------ monte carlo
@app.get("/api/montecarlo")
def mcs():
    return storage.list_mc()


@app.get("/api/montecarlo/{mid}")
def get_mc(mid: str):
    try:
        return storage.load_mc(mid)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Monte Carlo batch not found")


@app.get("/api/montecarlo/{mid}/case/{idx}")
def mc_case(mid: str, idx: int):
    """The exact scenario for one Monte Carlo case (so it can be re-run and inspected)."""
    m = get_mc(mid)
    case = next((c for c in m["cases"] if c["index"] == idx), None)
    if case is None:
        raise HTTPException(404)
    sc = Scenario.model_validate(m["scenario"])
    dsc, pe = montecarlo.apply_case(sc, case["params"])
    d = dsc.model_dump(mode="json")
    d["name"] = f"{sc.name} - MC case {idx}"
    d["description"] = (f"Monte Carlo case {idx} of batch {mid}. Sampled: "
                        + ", ".join(f"{k}={v:.4g}" for k, v in case["params"].items()))
    if pe:
        d["description"] += f" (pointing error {pe:.3f} deg is applied only inside Monte Carlo runs)"
    d["monte_carlo"] = m["scenario"]["monte_carlo"]
    return d


@app.delete("/api/montecarlo/{mid}")
def del_mc(mid: str):
    storage.delete_mc(mid)
    return {"ok": True}


# ----------------------------------------------------------------------------- celestrak
_tle_cache: dict[str, tuple[float, dict]] = {}


@app.get("/api/celestrak/{norad}")
def celestrak(norad: int):
    """Fetch the current TLE for a NORAD id from CelesTrak (cached 2 h, per CelesTrak's usage policy)."""
    key = str(norad)
    now = time.time()
    if key in _tle_cache and now - _tle_cache[key][0] < 7200:
        return _tle_cache[key][1]
    if norad > 99999:
        raise HTTPException(422, "Catalogue numbers above 99999 have no TLE; enter Keplerian elements from the OMM.")
    url = f"https://celestrak.org/NORAD/elements/gp.php?CATNR={norad}&FORMAT=TLE"
    req = urllib.request.Request(url, headers={"User-Agent": "ArmaansBasilisk/" + __version__})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            text = resp.read().decode().strip().splitlines()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"CelesTrak request failed: {e}")
    lines = [l.rstrip() for l in text if l.strip()]
    if len(lines) < 3 or not lines[1].startswith("1 "):
        raise HTTPException(404, "No TLE found for that catalogue number")
    out = {"name": lines[0].strip(), "line1": lines[1], "line2": lines[2], "source": url,
           "retrieved_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    _tle_cache[key] = (now, out)
    return out


# ----------------------------------------------------------------------------- frontend
if (STATIC / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=STATIC / "assets"), name="assets")
    if (STATIC / "cesium").exists():
        app.mount("/cesium", StaticFiles(directory=STATIC / "cesium"), name="cesium")

    @app.get("/{path:path}")
    def spa(path: str):
        f = STATIC / path
        if path and f.is_file() and STATIC in f.resolve().parents:
            return FileResponse(f)
        return FileResponse(STATIC / "index.html")
else:
    @app.get("/")
    def no_ui():
        from fastapi.responses import HTMLResponse

        return HTMLResponse(
            "<html><body style='font-family:system-ui;background:#0b1018;color:#dbe6f3;padding:40px'>"
            "<h2>Armaan's Basilisk engine is running</h2>"
            "<p>This install has no built web UI. Use the hosted UI, which connects to this engine automatically:</p>"
            f"<p><a style='color:#4cc9f0;font-size:18px' href='{HOSTED_UI}'>{HOSTED_UI}</a></p>"
            "<p>(or build it locally: <code>cd frontend &amp;&amp; npm ci &amp;&amp; npm run build</code>)</p></body></html>")
