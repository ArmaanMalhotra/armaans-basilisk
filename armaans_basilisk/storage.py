"""Local workspace: saved scenarios, runs and Monte Carlo batches as plain files.

Layout (default ~/ArmaansBasilisk, override with ARMAANS_BASILISK_HOME):
  scenarios/<slug>.yaml
  runs/<run_id>/{scenario.yaml, result.json, series.npz}
  montecarlo/<mc_id>/{scenario.yaml, result.json}
"""

from __future__ import annotations

import json
import os
import re
import secrets
import shutil
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import yaml

from .engine import RunResult


def home() -> Path:
    p = Path(os.environ.get("ARMAANS_BASILISK_HOME", Path.home() / "ArmaansBasilisk"))
    for sub in ("scenarios", "runs", "montecarlo", "sweeps", "reviews"):
        (p / sub).mkdir(parents=True, exist_ok=True)
    return p


def slug(s: str) -> str:
    s = re.sub(r"[^A-Za-z0-9_-]+", "-", s.strip()).strip("-").lower()
    return s[:60] or "scenario"


def new_id(prefix: str) -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S") + "-" + prefix + secrets.token_hex(3)


class BadName(ValueError):
    """An id that is not a plain file name."""


def _safe(name: str) -> str:
    # must start with a letter or digit: "." alone would name the whole folder
    if not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", name) or ".." in name:
        raise BadName("Invalid name")
    return name


def dump_yaml(data: dict) -> str:
    return yaml.safe_dump(data, sort_keys=False, allow_unicode=True)


# ------------------------------------------------------------------------ scenarios
def save_scenario(data: dict) -> str:
    """Saving again under the same name updates the file; a different name never overwrites it, even if both
    shorten to the same file name (long names, punctuation, non-Latin scripts)."""
    base, k = slug(data.get("name", "scenario")), 1
    while True:
        name = base if k == 1 else f"{base}-{k}"
        f = home() / "scenarios" / f"{name}.yaml"
        if not f.exists():
            break
        try:
            if (yaml.safe_load(f.read_text()) or {}).get("name") == data.get("name"):
                break
        except (yaml.YAMLError, AttributeError, UnicodeDecodeError):
            pass  # unreadable file: leave it alone
        k += 1
    f.write_text(dump_yaml(data))
    return name


def list_scenarios() -> list[dict]:
    out = []
    for f in sorted((home() / "scenarios").glob("*.yaml"), key=lambda p: -p.stat().st_mtime):
        try:
            d = yaml.safe_load(f.read_text()) or {}
        except Exception:
            d = {}
        out.append({"id": f.stem, "name": d.get("name", f.stem), "description": d.get("description", ""),
                    "modified": datetime.fromtimestamp(f.stat().st_mtime, timezone.utc).isoformat()})
    return out


def load_scenario(sid: str) -> dict:
    return yaml.safe_load((home() / "scenarios" / f"{_safe(sid)}.yaml").read_text())


def delete_scenario(sid: str) -> None:
    (home() / "scenarios" / f"{_safe(sid)}.yaml").unlink(missing_ok=True)


# ----------------------------------------------------------------------------- runs
def save_run(r: RunResult, trust: list) -> str:
    rid = new_id("r")
    d = home() / "runs" / rid
    d.mkdir(parents=True)
    (d / "scenario.yaml").write_text(dump_yaml(r.scenario))
    meta = {
        "id": rid, "scenario": r.scenario, "start_utc": r.start_utc.isoformat(), "summary": r.summary,
        "passes": r.passes, "eclipses": r.eclipses, "meta": r.meta, "provenance": r.provenance,
        "station_info": r.station_info, "trust": trust,
    }
    (d / "result.json").write_text(json.dumps(meta, indent=1, default=float, allow_nan=False))
    np.savez_compressed(d / "series.npz", t=r.t, **{k.replace(":", "__COLON__"): v for k, v in r.series.items()})
    return rid


def load_run_meta(rid: str) -> dict:
    return json.loads((home() / "runs" / _safe(rid) / "result.json").read_text())


def save_study(rid: str, data: dict) -> None:
    f = home() / "runs" / _safe(rid) / "study.json"
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, default=float, allow_nan=False))
    tmp.replace(f)  # a reader never sees half a file


def load_study(rid: str) -> dict | None:
    f = home() / "runs" / _safe(rid) / "study.json"
    return json.loads(f.read_text()) if f.exists() else None


def load_run(rid: str) -> RunResult:
    m = load_run_meta(rid)
    z = np.load(home() / "runs" / _safe(rid) / "series.npz")
    series = {k.replace("__COLON__", ":"): z[k] for k in z.files if k != "t"}
    return RunResult(m["scenario"], datetime.fromisoformat(m["start_utc"]), z["t"], series, m["passes"],
                     m["eclipses"], m["summary"], m["meta"], m["provenance"], m["station_info"])


def list_runs() -> list[dict]:
    out = []
    for d in sorted((home() / "runs").iterdir(), reverse=True):
        f = d / "result.json"
        if not f.exists():
            continue
        try:
            m = json.loads(f.read_text())
        except Exception:
            continue
        s = m["summary"]
        out.append({"id": m["id"], "name": m["scenario"]["name"], "run_utc": m["provenance"]["run_utc"],
                    "min_soc": s["min_soc"], "battery_alarm": s["battery_alarm"], "passes": s["passes_total"],
                    "duration_hours": s["duration_hours"]})
    return out


def delete_run(rid: str) -> None:
    shutil.rmtree(home() / "runs" / _safe(rid), ignore_errors=True)


# ----------------------------------------------------------------------- monte carlo
def save_mc(scenario: dict, result: dict) -> str:
    mid = new_id("mc")
    d = home() / "montecarlo" / mid
    d.mkdir(parents=True)
    (d / "scenario.yaml").write_text(dump_yaml(scenario))
    result = {"id": mid, "scenario": scenario, "created_utc": datetime.now(timezone.utc).isoformat(), **result}
    (d / "result.json").write_text(json.dumps(result, default=float, allow_nan=False))
    return mid


def load_mc(mid: str) -> dict:
    return json.loads((home() / "montecarlo" / _safe(mid) / "result.json").read_text())


def list_mc() -> list[dict]:
    out = []
    for d in sorted((home() / "montecarlo").iterdir(), reverse=True):
        f = d / "result.json"
        if not f.exists():
            continue
        try:
            m = json.loads(f.read_text())
        except Exception:
            continue
        st = m["stats"]
        out.append({"id": m["id"], "name": m["scenario"]["name"], "created_utc": m["created_utc"],
                    "runs": st["runs_ok"], "failure_rate": st["failure_rate"], "ci95": st["failure_rate_ci95"]})
    return out


def delete_mc(mid: str) -> None:
    shutil.rmtree(home() / "montecarlo" / _safe(mid), ignore_errors=True)


# ----------------------------------------------------------------------- parameter sweeps
def save_sweep(scenario: dict, result: dict) -> str:
    sid = new_id("sw")
    d = home() / "sweeps" / sid
    d.mkdir(parents=True)
    (d / "scenario.yaml").write_text(dump_yaml(scenario))
    result = {"id": sid, "scenario": scenario, "created_utc": datetime.now(timezone.utc).isoformat(), **result}
    (d / "result.json").write_text(json.dumps(result, default=float, allow_nan=False))
    return sid


def load_sweep(sid: str) -> dict:
    return json.loads((home() / "sweeps" / _safe(sid) / "result.json").read_text())


def list_sweeps() -> list[dict]:
    out = []
    for d in sorted((home() / "sweeps").iterdir(), reverse=True):
        f = d / "result.json"
        if not f.exists():
            continue
        try:
            m = json.loads(f.read_text())
        except Exception:
            continue
        out.append({"id": m["id"], "name": m["scenario"]["name"], "created_utc": m["created_utc"],
                    "axes": [a["parameter"] for a in m["axes"]], "runs": m["stats"]["runs"],
                    "feasible": m["stats"]["feasible"]})
    return out


def delete_sweep(sid: str) -> None:
    shutil.rmtree(home() / "sweeps" / _safe(sid), ignore_errors=True)


# ------------------------------------------------------------------------ design reviews
def save_review(scenario: dict, result: dict) -> str:
    vid = new_id("rv")
    d = home() / "reviews" / vid
    d.mkdir(parents=True)
    (d / "scenario.yaml").write_text(dump_yaml(scenario))
    result = {"id": vid, "scenario": scenario, "created_utc": datetime.now(timezone.utc).isoformat(), **result}
    (d / "result.json").write_text(json.dumps(result, default=float, allow_nan=False))
    return vid


def load_review(vid: str) -> dict:
    return json.loads((home() / "reviews" / _safe(vid) / "result.json").read_text())


def list_reviews() -> list[dict]:
    out = []
    for d in sorted((home() / "reviews").iterdir(), reverse=True):
        try:
            m = json.loads((d / "result.json").read_text())
            out.append({"id": m["id"], "name": m["scenario"]["name"], "created_utc": m["created_utc"], **m["stats"]})
        except (OSError, ValueError, KeyError):
            continue
    return out


def delete_review(vid: str) -> None:
    shutil.rmtree(home() / "reviews" / _safe(vid), ignore_errors=True)
