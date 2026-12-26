"""Runs the app's own API inside a web page (Pyodide), so visitors can fly their own designs with nothing to install.

The page has no server, processes or threads. A few lines stand in for FastAPI, so server.py's functions can be called
directly, work runs inline instead of in a pool, and lite.py stands in for the compiled Basilisk engine.

One copy of this answers the page (frontend/src/engine.worker.ts). The hundreds of flights behind a verdict go to more
copies, one per processor core: `Study` says what to fly next, and `work` flies one of them.
"""

from __future__ import annotations

import inspect
import json
import os
import re
import sys
import types
from concurrent.futures import Future
from urllib.parse import parse_qsl, unquote, urlsplit

report = None  # set by the page: called with a JSON string {done, total} while something runs


def _fake_fastapi() -> None:
    class HTTPException(Exception):
        def __init__(self, status_code, detail=None):
            super().__init__(detail)
            self.status_code, self.detail = status_code, detail if detail is not None else "Not found"

    class Response:
        def __init__(self, content="", status_code=200, media_type="text/plain", headers=None):
            self.body, self.status_code, self.media_type, self.headers = content, status_code, media_type, headers or {}

    class FastAPI:
        def __init__(self, **k):
            self.routes = []

        def _add(self, method, path):
            def keep(fn):
                pattern = re.compile("^" + re.sub(r"\\\{(\w+)(?::path)?\\\}", r"(?P<\1>[^/]+)", re.escape(path)) + "$")
                self.routes.append((method, pattern, fn))
                return fn
            return keep

        def get(self, path, **k):
            return self._add("GET", path)

        def post(self, path, **k):
            return self._add("POST", path)

        def delete(self, path, **k):
            return self._add("DELETE", path)

        def _skip(self, *a, **k):
            return lambda fn: fn
        middleware = exception_handler = on_event = _skip

        def mount(self, *a, **k):
            pass
    root = types.ModuleType("fastapi")
    root.FastAPI, root.HTTPException, root.Body = FastAPI, HTTPException, lambda *a, **k: None
    responses, static = types.ModuleType("fastapi.responses"), types.ModuleType("fastapi.staticfiles")
    for name in ("FileResponse", "JSONResponse", "PlainTextResponse", "Response"):
        setattr(responses, name, Response)
    static.StaticFiles = lambda *a, **k: None
    sys.modules.update({"fastapi": root, "fastapi.responses": responses, "fastapi.staticfiles": static})


class _Inline:
    """A pool of one that does the work at once."""
    _max_workers = 1

    def submit(self, fn, *args):
        f = Future()
        f.set_running_or_notify_cancel()
        try:
            f.set_result(fn(*args))
        except Exception as e:  # noqa: BLE001
            f.set_exception(e)
        return f


class _Loop:
    def run_in_executor(self, executor, fn, *args):
        f = _Awaitable()
        f.inner = executor.submit(fn, *args)
        return f


class _Awaitable:
    def __await__(self):
        return self.inner.result()
        yield  # noqa: B901  makes this a generator, as __await__ must be

    def add_done_callback(self, fn):
        fn(self.inner)


class _Thread:
    def __init__(self, target, daemon=True):
        self.start = target


def start(utilities: str, home: str = "/tmp/armaans-basilisk") -> None:
    """Prepare everything. `utilities` holds Basilisk's own plain-Python files (see lite.install)."""
    global _server
    os.environ["ARMAANS_BASILISK_HOME"] = home
    from . import lite

    lite.install(utilities)
    _fake_fastapi()
    try:
        import concurrent.futures.process  # noqa: F401
    except ImportError:  # no processes in a web page
        m = types.ModuleType("concurrent.futures.process")
        m.BrokenProcessPool, m.ProcessPoolExecutor = type("BrokenProcessPool", (RuntimeError,), {}), _Inline
        sys.modules["concurrent.futures.process"] = m
        sys.modules["concurrent.futures"].ProcessPoolExecutor = _Inline
    from . import trust

    full = trust.trust_labels
    trust.trust_labels = lambda *a, **k: _trust(full(*a, **k))
    from . import engine

    record = engine.provenance
    engine.provenance = lambda *a, **k: _provenance(record(*a, **k))
    from . import licensing, montecarlo, server

    licensing.assess = _remember(licensing.assess)  # a study starts again for every batch, and this is its slow part
    montecarlo.ProcessPoolExecutor = _Inline
    server.executor = _Inline
    server.threading = types.SimpleNamespace(Thread=_Thread, Lock=server.threading.Lock)
    server.asyncio = types.SimpleNamespace(get_running_loop=_Loop)
    plain = server._progress

    def progress(jid, i, n):
        plain(jid, i, n)
        _tell(i, n)
    server._progress = progress
    server._note = lambda jid: _Note()
    server._jobs.clear()
    server.app.post("/api/example_case")(_example_case)
    _server = server


_server = None


class _Note:
    """Where a flight writes how far it has got: straight to the page."""

    def write_text(self, x):
        _tell(float(x), 1)

    def read_text(self):
        return "0"

    def unlink(self, missing_ok=True):
        pass


def _provenance(d: dict) -> dict:
    d["ephemeris"] = "short formulas for the Sun (0.01 deg) and Moon (0.3 deg), not DE430"
    return d


def _trust(labels: list[dict]) -> list[dict]:
    """The usual labels speak about Basilisk itself. Nothing here may claim more than a comparison with it."""
    note = {"component": "Browser version of the engine", "level": "first_order",
            "detail": "This ran on a Python copy of the Basilisk models, inside your browser. In 12-hour comparisons with "
                      "Basilisk, positions agree within 0.1 km and battery charge within 0.1 %. Rerun on the full engine "
                      "before you rely on it. The notes below describe the full engine."}
    return [note] + [{**x, "level": "first_order"} if x["level"] == "validated" else x for x in labels]


def _example_case(data: dict):
    """One case of a precomputed batch: the page hands over the batch, since this copy has never stored it."""
    load, find = ("get_mc", _server.mc_case) if data["kind"] == "mc" else ("get_sweep", _server.sweep_case)
    kept = getattr(_server, load)
    setattr(_server, load, lambda _id: data["result"])
    try:
        return find(data["result"]["id"], data["index"])
    finally:
        setattr(_server, load, kept)


class _Need(BaseException):
    """Raised inside a study when it wants flights that have not been flown yet."""


class Study:
    """insight.study, one batch of flights at a time.

    A study asks for a batch and waits for the results. Nothing can wait here, so it is stopped at the first batch it does
    not have, and started again from the top once that batch is flown. It always asks for the same flights in the same
    order, so it runs straight through the batches it has and stops at the next one. They are kept with the run, so a
    reload carries on.
    """

    def __init__(self, rid: str, most: int = 0):
        """`most`: the largest number of random runs this device can fly in a reasonable time, 0 = as many as the design asks for."""
        from . import storage
        from .schema import Scenario

        self.rid, self.meta = rid, storage.load_run_meta(rid)
        self.sc = Scenario.model_validate(self.meta["scenario"])
        self.file = storage.home() / "runs" / storage._safe(rid) / "batches.json"
        self.have = json.loads(self.file.read_text()) if self.file.exists() else []
        self.runs = min(most, self.sc.monte_carlo.runs) if most else None
        self.progress, self.finished = None, bool((storage.load_study(rid) or {}).get("done"))

    def next(self) -> str:
        """The flights wanted next, as {fn, args}, or {} when the study is complete. Every argument list is a JSON string."""
        from . import insight, storage

        if self.finished:
            return "{}"
        used, stage = 0, ("fix", 0, 1)

        def live():
            return used == len(self.have)

        def step(*now):
            nonlocal stage
            stage = now
            if live():
                _server._study.update(run=self.rid, stage=now[0], done=now[1], total=now[2], error=None)

        def run(fn, args, progress=None):
            nonlocal used
            if not args:
                return []
            if live():
                self.progress = progress
                raise _Need(fn.__name__, args)
            for i in range(len(args) if progress else 0):  # so that a count over several batches carries on
                progress(i + 1, len(args))
            used += 1
            return json.loads(json.dumps(self.have[used - 1]))

        def report(out):
            if live():
                storage.save_study(self.rid, out)
        try:
            insight.study(self.sc, self.meta["summary"], run, _server._save_case, self.runs, report, step)
        except _Need as need:
            fn, args = need.args
            return json.dumps({"fn": fn, "args": [json.dumps(a) for a in args]})
        self.finished = True
        self.file.unlink(missing_ok=True)
        _server._study.update(run=None, stage=None)
        return "{}"

    def tick(self, done: int, total: int) -> None:
        if self.progress:
            self.progress(done, total)

    def give(self, results: str) -> None:
        """The results of the batch, in order, as one JSON list."""
        self.have.append(json.loads(results))
        self.file.write_text(json.dumps(self.have))

    def fail(self, why: str) -> None:
        _server._study.update(run=self.rid, error=why)


def _remember(fn):
    cache: dict = {}

    def again(sc):
        key = sc.model_dump_json()
        if key not in cache:
            cache[key] = json.dumps(fn(sc), default=float)
        return json.loads(cache[key])
    return again


def work(fn: str, args: str) -> str:
    """One flight of a study, in a helper. Returns its result as JSON; what-if cases also leave files to pass on."""
    from . import insight, montecarlo, review

    known = {f.__name__: f for f in (insight.try_design, montecarlo.run_case, review.run_variant, _server._save_case)}
    return json.dumps(known[fn](*json.loads(args)), default=float)


def _tell(done, total):
    if report:
        report(json.dumps({"done": done, "total": total}))


def call(method: str, url: str, body: str | None = None, is_text: bool = False) -> str:
    """Answer one request. Returns JSON: {status, type, body}."""
    from pydantic import ValidationError

    parts = urlsplit(url)
    for verb, pattern, fn in _server.app.routes:
        m = pattern.match(parts.path) if verb == method else None
        if not m:
            continue
        args = {k: unquote(v) for k, v in m.groupdict().items()} | dict(parse_qsl(parts.query))
        wants = inspect.signature(fn).parameters
        try:
            for k, p in wants.items():
                if k in args:
                    args[k] = int(args[k]) if "int" in str(p.annotation) else args[k]
                elif k in ("data", "text"):
                    args[k] = body if is_text else json.loads(body)
            out = fn(**{k: v for k, v in args.items() if k in wants})
            if inspect.isawaitable(out):
                try:
                    out.send(None)
                    raise RuntimeError("unexpected wait")
                except StopIteration as e:
                    out = e.value
        except _server.HTTPException as e:
            return _reply(e.status_code, {"detail": e.detail})
        except _server.storage.BadName:
            return _reply(404, {"detail": "Not found"})
        except (ValueError, ValidationError) as e:
            return _reply(422, {"detail": str(e)})
        if hasattr(out, "media_type"):
            b = out.body
            return json.dumps({"status": out.status_code, "type": out.media_type, "body": b.decode() if isinstance(b, bytes) else b})
        return _reply(200, out)
    return _reply(404, {"detail": "Not found"})


def _reply(status, obj) -> str:
    import numpy as np

    def plain(o):
        if isinstance(o, np.generic):
            return o.item()
        if isinstance(o, np.ndarray):
            return o.tolist()
        if hasattr(o, "isoformat"):
            return o.isoformat()
        raise TypeError(type(o).__name__)
    return json.dumps({"status": status, "type": "application/json", "body": json.dumps(obj, default=plain)})
