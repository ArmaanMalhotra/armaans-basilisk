"""FastAPI backend: validate scenarios, run Basilisk in worker processes, serve results and the UI."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import os
import signal
import tempfile
import threading
import time
import traceback
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from importlib import metadata, resources
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import yaml
from fastapi import Body, FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from . import APP_NAME, __version__, exports, montecarlo, storage
from .schema import SCHEMA_VERSION, TEXTBOOK_LOSSES, Scenario, scenario_json_schema
from .trust import trust_labels

PKG = Path(__file__).parent
STATIC = PKG / "static"
EXAMPLES = PKG / "examples"
VALIDATION_REPORT = PKG / "validation_report.json"
HOSTED_UI = "https://armaanmalhotra.github.io/armaans-basilisk/"

app = FastAPI(title=APP_NAME, version=__version__)


# The hosted (GitHub Pages) UI can talk to an engine running on the user's own machine; other websites cannot.
# Requests must also be addressed to localhost or a plain IP address, which stops a website from pointing its own
# domain name at this machine. ARMAANS_BASILISK_ORIGINS adds origins (comma separated), e.g. for a reverse proxy.
ALLOWED_ORIGINS = {"https://" + urlsplit(HOSTED_UI).netloc} | {
    o.strip().rstrip("/") for o in os.environ.get("ARMAANS_BASILISK_ORIGINS", "").split(",") if o.strip()}


def _local_name(netloc: str) -> bool:
    try:
        host = urlsplit("//" + netloc).hostname or ""
        if host == "localhost" or host.endswith(".localhost"):
            return True
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def _origin_ok(origin: str, host: str) -> bool:
    p = urlsplit(origin)
    return (origin in ALLOWED_ORIGINS or p.netloc == host
            or (p.scheme in ("http", "https") and p.hostname in ("localhost", "127.0.0.1", "::1")))


@app.middleware("http")
async def _guard(request, call_next):
    origin, host = request.headers.get("origin"), request.headers.get("host", "")
    if not _local_name(host) and not any(urlsplit(o).netloc == host for o in ALLOWED_ORIGINS):
        return JSONResponse({"detail": f"This engine does not answer to the host name '{host}'"}, 403)
    if origin and not _origin_ok(origin, host):
        return JSONResponse({"detail": f"{origin} is not allowed to use this engine"}, 403)
    # Allow cross-origin calls plus Chrome's Private Network Access preflight.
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


@app.exception_handler(storage.BadName)
async def _bad_name(request, exc):
    return JSONResponse({"detail": "Not found"}, 404)

_executor: ProcessPoolExecutor | None = None
_executor_lock = threading.Lock()
_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()


_stopping = threading.Event()  # set by Ctrl+C, so that work cut short by it is not reported as a fault


def _start_worker():
    from tqdm import tqdm

    signal.signal(signal.SIGINT, signal.SIG_IGN)  # Ctrl+C reaches every process; the server stops its workers itself
    tqdm.set_lock(threading.RLock())  # Basilisk's hidden progress bar would leave a lock behind when a worker is stopped
    if hasattr(os, "nice"):
        os.nice(5)  # hundreds of flights in the background should not slow down the page or the rest of the computer
    montecarlo._worker_init()


def executor() -> ProcessPoolExecutor:
    """The shared worker pool. A pool whose worker crashed refuses all further work, so it is replaced."""
    global _executor
    if _stopping.is_set():
        raise montecarlo.Cancelled
    with _executor_lock:
        if _executor is None or getattr(_executor, "_broken", False):
            n = int(os.environ.get("ARMAANS_BASILISK_WORKERS", max(1, (os.cpu_count() or 2) - 1)))
            _executor = ProcessPoolExecutor(max_workers=n, initializer=_start_worker)
            _executor.shared = True  # Monte Carlo batches leave one worker free on a shared pool
        return _executor


def _message(e: BaseException) -> str:
    if isinstance(e, BrokenProcessPool):
        return "The simulation process crashed. Check for extreme inputs; the engine has recovered and can run again."
    return str(e) if isinstance(e, (ValueError, SimulationError)) else f"{type(e).__name__}: {e}"


class SimulationError(RuntimeError):
    """A failure inside Basilisk, as plain text (its own exceptions cannot travel between processes)."""


@app.on_event("shutdown")
def _shutdown():
    _stopping.set()
    if _executor is not None:
        for p in list((_executor._processes or {}).values()):  # do not wait for flights nobody will see
            p.terminate()
        _executor.shutdown(cancel_futures=True)


# ------------------------------------------------------------------------- helpers
def parse_scenario(data: Any) -> Scenario:
    if isinstance(data, str):
        try:
            data = yaml.safe_load(data)
        except yaml.YAMLError as e:
            raise HTTPException(422, detail=[{"loc": "file", "msg": f"Not valid YAML/JSON: {e}"}])
    try:
        return Scenario.model_validate(data)
    except ValidationError as e:
        raise HTTPException(422, detail=[{"loc": ".".join(str(x) for x in err["loc"]), "msg": err["msg"].removeprefix("Value error, ")}
                                         for err in e.errors()])


def _options(model, data):
    try:
        return model.model_validate(data or {})
    except ValidationError as e:
        raise HTTPException(422, detail=[{"loc": "options." + ".".join(str(x) for x in err["loc"]), "msg": err["msg"].removeprefix("Value error, ")}
                                         for err in e.errors()])


def validation_report() -> dict | None:
    if VALIDATION_REPORT.exists():
        return json.loads(VALIDATION_REPORT.read_text())
    return None


def _note(jid: str) -> Path:
    """Where a worker process writes how far its run has got."""
    return Path(tempfile.gettempdir()) / f"armaans-basilisk-{jid}.progress"


def _run_job(scenario_json: dict, jid: str | None = None) -> dict:
    """Runs in a worker process: simulate, save, return the run id."""
    from .engine import run_scenario

    sc = Scenario.model_validate(scenario_json)
    try:
        r = run_scenario(sc, tick=(lambda x: _note(jid).write_text(f"{x:.3f}")) if jid else None)
    except ValueError:
        raise
    except Exception as e:  # noqa: BLE001
        raise SimulationError(f"{type(e).__name__}: {e}") from None
    rid = storage.save_run(r, trust_labels(sc, validation_report()))
    return {"run_id": rid, "summary": r.summary}


def _save_case(scenario_json: dict, case: str) -> dict:
    """Runs in a worker process: a what-if case, simulated in full and stored like any run."""
    from . import insight

    got = _run_job(scenario_json)
    sc = Scenario.model_validate(scenario_json)
    life = insight.lifetime(sc)
    return {"run_id": got["run_id"], "problem": insight.problem(sc, got["summary"], life), "lifetime": life}


def _numbered(i: int, fn, args: tuple):
    return i, fn(*args)


def _run_all(fn, argsets: list[tuple], progress=None) -> list:
    """Run fn over the shared pool and return the results in order."""
    got = montecarlo.run_pool(executor(), _numbered, [(i, fn, a) for i, a in enumerate(argsets)], progress)
    return [r for _, r in sorted(got, key=lambda x: x[0])]


def _first_days_job(scenario_json: dict, options: dict) -> dict:
    from . import firstdays as f

    res = f.first_days(Scenario.model_validate(scenario_json), f.FirstDays.model_validate(options))
    files = {"oem": f.to_oem_cov(res), "itc": f.to_modified_itc(res)}
    res.pop("ephemeris")
    return {**res, "files": files}


def _new_job(kind: str) -> str:
    jid = storage.new_id("job")
    with _jobs_lock:
        _jobs[jid] = {"id": jid, "kind": kind, "status": "running", "progress": 0.0, "done": 0, "total": 1,
                      "started": time.time(), "result_id": None, "error": None}
    return jid


def _update(jid: str, **kw):
    with _jobs_lock:
        _jobs[jid].update(kw)


def _progress(jid: str, i: int, n: int):
    with _jobs_lock:
        _jobs[jid].update(done=i, total=n, progress=i / n)
        if _jobs[jid].get("cancel"):
            raise montecarlo.Cancelled


# ------------------------------------------------------------------------------ meta
@app.get("/api/health")
def health():
    try:
        bsk = metadata.version("bsk")  # without loading Basilisk, which takes seconds the first time: the page waits for this answer
    except metadata.PackageNotFoundError:
        from Basilisk import __version__ as bsk

    return {"status": "ok", "app": APP_NAME, "version": __version__, "basilisk_version": bsk, "schema_version": SCHEMA_VERSION,
            "workspace": str(storage.home()), "workers": executor()._max_workers}


@app.get("/api/schema")
def schema():
    return scenario_json_schema()


@app.get("/api/defaults")
def defaults():
    return Scenario(spacecraft={"power_losses": TEXTBOOK_LOSSES}).model_dump(mode="json")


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


@app.post("/api/licensing")
def licensing(data: Any = Body(...)):
    from .licensing import assess

    sc = parse_scenario(data)
    try:
        return assess(sc)
    except ValueError as e:
        raise HTTPException(422, detail=[{"loc": "orbit", "msg": str(e)}])


@app.post("/api/separation_state")
def separation_state(data: dict = Body(...)):
    """Parse a launch provider's separation-state report: {text, year?} -> [{name, epoch_utc, position_m, ...}]."""
    from .firstdays import parse_opm

    try:
        return parse_opm(str(data.get("text", "")), int(data["year"]) if data.get("year") else None)
    except (TypeError, ValueError, OverflowError, AttributeError) as e:
        raise HTTPException(422, detail=[{"loc": "report", "msg": str(e)}])


@app.post("/api/firstdays")
async def firstdays(data: dict = Body(...)):
    """{scenario, options} -> pass predictions with uncertainty, covariance growth and ephemeris files."""
    from .firstdays import FirstDays

    sc = parse_scenario(data.get("scenario"))
    fd = _options(FirstDays, data.get("options"))
    try:
        return await asyncio.get_running_loop().run_in_executor(
            executor(), _first_days_job, sc.model_dump(mode="json"), fd.model_dump(mode="json"))
    except (ValueError, BrokenProcessPool) as e:
        raise HTTPException(422, detail=[{"loc": "orbit", "msg": _message(e)}])


def _network_job(scenario_json: dict, options: dict) -> dict:
    from . import network as nw

    return nw.plan_network(Scenario.model_validate(scenario_json), nw.NetworkOptions.model_validate(options))


@app.post("/api/network")
async def network(data: dict = Body(...)):
    """{scenario, options} -> the best sets of ground stations, with data delivered, data age and cost."""
    from .network import NetworkOptions

    sc = parse_scenario(data.get("scenario"))
    opt = _options(NetworkOptions, data.get("options"))
    try:
        return await asyncio.get_running_loop().run_in_executor(
            executor(), _network_job, sc.model_dump(mode="json"), opt.model_dump(mode="json"))
    except (ValueError, BrokenProcessPool) as e:
        raise HTTPException(422, detail=[{"loc": "network", "msg": _message(e)}])


def _constellation_job(scenario_json: dict, options: dict) -> dict:
    from . import constellation as k

    return k.size_constellation(Scenario.model_validate(scenario_json), k.ConstellationOptions.model_validate(options))


@app.post("/api/constellation")
async def constellation(data: dict = Body(...)):
    """{scenario, options} -> revisit of the scenario's imaging targets for every number of planes and satellites."""
    from .constellation import ConstellationOptions

    sc = parse_scenario(data.get("scenario"))
    opt = _options(ConstellationOptions, data.get("options"))
    try:
        return await asyncio.get_running_loop().run_in_executor(
            executor(), _constellation_job, sc.model_dump(mode="json"), opt.model_dump(mode="json"))
    except (ValueError, BrokenProcessPool) as e:
        raise HTTPException(422, detail=[{"loc": "constellation", "msg": _message(e)}])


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


@app.post("/api/import")
def import_file(text: str = Body(..., media_type="text/plain")):
    """Open a file: a scenario (YAML or JSON) or a Satsheet project. Returns the scenario and notes on what was converted."""
    from .satsheet import is_satsheet, to_scenario

    try:
        data = json.loads(text) if text.lstrip().startswith("{") else yaml.safe_load(text)
    except (yaml.YAMLError, ValueError, RecursionError) as e:
        raise HTTPException(422, detail=[{"loc": "file", "msg": f"Not valid YAML/JSON: {e}"}])
    if not is_satsheet(data):
        return {"source": "scenario", "scenario": parse_scenario(data).model_dump(mode="json"), "notes": []}
    try:
        return {"source": "Satsheet", **to_scenario(data)}
    except ValidationError as e:
        raise HTTPException(422, detail=[{"loc": ".".join(map(str, x["loc"])), "msg": x["msg"]} for x in e.errors()])
    except ValueError as e:
        raise HTTPException(422, detail=[{"loc": "file", "msg": str(e)}])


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
    fut = loop.run_in_executor(executor(), _run_job, sc.model_dump(mode="json"), jid)

    def done(f):
        try:
            res = f.result()
            _update(jid, status="done", progress=1.0, done=1, result_id=res["run_id"])
        except Exception as e:  # noqa: BLE001
            _update(jid, status="error", error=_message(e))
        _note(jid).unlink(missing_ok=True)

    fut.add_done_callback(done)
    return {"job_id": jid}


@app.post("/api/montecarlo")
async def start_mc(data: Any = Body(...)):
    sc = parse_scenario(data)
    try:
        if not sc.monte_carlo.dispersions:
            raise ValueError("Add at least one dispersion to run a Monte Carlo")
        montecarlo.check_effective(sc, [d.parameter for d in sc.monte_carlo.dispersions])
    except ValueError as e:
        raise HTTPException(422, detail=[{"loc": "monte_carlo", "msg": str(e)}])
    jid = _new_job("montecarlo")
    _update(jid, total=sc.monte_carlo.runs)

    def work():
        try:
            res = montecarlo.run_monte_carlo(sc, executor=executor(),
                                             progress=lambda i, n: _progress(jid, i, n))
            mid = storage.save_mc(sc.model_dump(mode="json"), res)
            _update(jid, status="done", progress=1.0, result_id=mid)
        except montecarlo.Cancelled:
            _update(jid, status="cancelled", error="Cancelled")
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            _update(jid, status="error", error=_message(e))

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
                                       progress=lambda i, n: _progress(jid, i, n))
            sid = storage.save_sweep(sc.model_dump(mode="json"), res)
            _update(jid, status="done", progress=1.0, result_id=sid)
        except montecarlo.Cancelled:
            _update(jid, status="cancelled", error="Cancelled")
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            _update(jid, status="error", error=_message(e))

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


def _review_map(cases, on_done):
    got = montecarlo.run_pool(executor(), _indexed_variant, [(i, c) for i, c in enumerate(cases)], lambda i, n: on_done())
    return [r for _, r in sorted(got, key=lambda x: x[0])]


def _indexed_variant(i: int, case: dict):
    from .review import run_variant

    return i, run_variant(case)


@app.post("/api/review")
async def start_review(data: dict = Body(...)):
    """{scenario, options} -> a job that runs the design-review cases."""
    from . import review

    sc = parse_scenario(data.get("scenario"))
    opt = _options(review.ReviewOptions, data.get("options"))
    try:
        total = len(review.first_cases(review.base_scenario(sc, opt)[0], opt)) + 4
    except ValueError as e:
        raise HTTPException(422, detail=[{"loc": "scenario", "msg": _message(e)}])
    jid = _new_job("review")
    _update(jid, total=total)

    def work():
        try:
            res = review.run_review(sc, opt, _review_map, progress=lambda i, n: _progress(jid, i, n))
            vid = storage.save_review(sc.model_dump(mode="json"), res)
            _update(jid, status="done", progress=1.0, result_id=vid)
        except montecarlo.Cancelled:
            _update(jid, status="cancelled", error="Cancelled")
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            _update(jid, status="error", error=_message(e))

    threading.Thread(target=work, daemon=True).start()
    return {"job_id": jid}


@app.get("/api/review")
def reviews():
    return storage.list_reviews()


@app.get("/api/review/{vid}")
def get_review(vid: str):
    try:
        return storage.load_review(vid)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Review not found")


@app.get("/api/review/{vid}/report")
def review_report(vid: str):
    from .engine import provenance
    from .review import to_html

    m = get_review(vid)
    sc = Scenario.model_validate(m["scenario"])
    prov = {**provenance(sc, 0.0), "run_utc": m["created_utc"]}
    return Response(to_html(m, sc, trust_labels(sc, validation_report()), prov), media_type="text/html",
                    headers={"Content-Disposition": f'attachment; filename="{vid}.html"'})


@app.delete("/api/review/{vid}")
def del_review(vid: str):
    storage.delete_review(vid)
    return {"ok": True}


@app.get("/api/jobs/{jid}")
def job(jid: str):
    with _jobs_lock:
        j = _jobs.get(jid)
        if not j:
            raise HTTPException(404)
        out = {**j, "elapsed_s": round(time.time() - j["started"], 2)}
    if out["kind"] == "run" and out["status"] == "running":
        try:
            out["progress"] = float(_note(jid).read_text())
        except (OSError, ValueError):
            pass  # not started yet, or being written this moment
    return out


@app.delete("/api/jobs/{jid}")
def cancel_job(jid: str):
    """Stop a Monte Carlo batch or sweep. Cases already running finish first (seconds)."""
    with _jobs_lock:
        j = _jobs.get(jid)
        if not j:
            raise HTTPException(404)
        if j["kind"] == "run":
            raise HTTPException(409, "A single run cannot be cancelled")
        j["cancel"] = True
        return {"ok": True}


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
def run_viz(rid: str):
    return exports.viz_payload(_load(rid))


_study: dict = {"run": None, "stage": None, "done": 0, "total": 0, "error": None}  # one at a time: the design on screen


@app.post("/api/runs/{rid}/study")
def start_study(rid: str, runs: int | None = None):
    """Work out the verdict, a tested fix, what-if cases and random runs for a finished run, in the background."""
    from . import insight

    m = get_run(rid)
    old = storage.load_study(rid)
    if (old and old.get("done")) or (_study["run"] == rid and not _study["error"]):
        return {"ok": True}
    _study.update(run=rid, stage="fix", done=0, total=1, error=None)
    sc = Scenario.model_validate(m["scenario"])

    def step(stage, i, n):
        if _study["run"] != rid:  # another design is on screen now
            raise montecarlo.Cancelled
        _study.update(stage=stage, done=i, total=n)

    def work():
        try:
            insight.study(sc, m["summary"], _run_all, _save_case, runs, lambda out: storage.save_study(rid, out), step)
            if _study["run"] == rid:
                _study.update(run=None, stage=None)
        except montecarlo.Cancelled:
            pass
        except Exception as e:  # noqa: BLE001
            if _stopping.is_set():
                return
            traceback.print_exc()
            if _study["run"] == rid:
                _study.update(error=_message(e))

    threading.Thread(target=work, daemon=True).start()
    return {"ok": True}


@app.get("/api/runs/{rid}/study")
def get_study(rid: str):
    get_run(rid)
    out = storage.load_study(rid) or {"done": False}
    if _study["run"] == rid:
        out["progress"] = {k: _study[k] for k in ("stage", "done", "total", "error")}
    return out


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
