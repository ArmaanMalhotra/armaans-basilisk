"""The browser version of the engine (lite.py, browser.py) against real Basilisk.

lite.install() replaces Basilisk in sys.modules, so the browser side runs in its own process.
"""

import json
import subprocess
import sys
from importlib.util import find_spec
from pathlib import Path

import numpy as np
import pytest
import yaml

from armaans_basilisk.engine import run_scenario
from armaans_basilisk.schema import Scenario

ROOT = Path(__file__).resolve().parents[1]
UTILITIES = str(Path(find_spec("Basilisk").origin).parent / "utilities")
KEYS = ("r_eci_km", "soc", "generated_W")
SCRIPT = """
import json, sys
from armaans_basilisk import browser
browser.start(sys.argv[1], sys.argv[2])
def ask(method, url, body=None):
    r = json.loads(browser.call(method, url, None if body is None else json.dumps(body)))
    return r["status"], (json.loads(r["body"]) if "json" in r["type"] else r["body"])
"""
RUN = SCRIPT + """
from armaans_basilisk.engine import run_scenario
from armaans_basilisk.schema import Scenario
out = []
for d in json.load(sys.stdin):
    r = run_scenario(Scenario.model_validate(d))
    out.append(dict(summary=r.summary, passes=len(r.passes), **{k: r.series[k].tolist() for k in %r}))
print(json.dumps(out, default=float))
""" % (KEYS,)


def in_browser_version(script, tmp_path, given=None):
    p = subprocess.run([sys.executable, "-c", script, UTILITIES, str(tmp_path)], input=json.dumps(given), text=True, capture_output=True, cwd=ROOT, timeout=300)
    assert p.returncode == 0, p.stderr[-2000:]
    return json.loads(p.stdout.splitlines()[-1])


def example(stem, hours=12):
    d = yaml.safe_load(next((ROOT / "armaans_basilisk" / "examples").glob(f"{stem}*.yaml")).read_text())
    d["simulation"]["duration_hours"] = hours
    d["spacecraft"]["attitude"]["control"] = "ideal"
    return d


def test_whole_runs_match_basilisk(tmp_path):
    designs = [example(s) for s in ("01", "02", "04", "05", "06", "07", "08")]
    tle = example("07")
    tle["orbit"] = {"type": "tle", "name": "ISS", "line1": "1 25544U 98067A   24001.50000000  .00016717  00000-0  10270-3 0  9009",
                    "line2": "2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.49815325432146"}
    designs.append(tle)
    for d, got in zip(designs, in_browser_version(RUN, tmp_path, designs)):
        real = run_scenario(Scenario.model_validate(d))
        far = np.linalg.norm(real.series["r_eci_km"] - np.array(got["r_eci_km"]), axis=1).max()
        assert far < 0.1, (d["name"], far)
        assert np.abs(real.series["soc"] - np.array(got["soc"])).max() < 0.001, d["name"]
        assert got["passes"] == len(real.passes), d["name"]
        for key, tolerance in (("orbit_avg_generated_W", 0.02), ("orbit_avg_margin_W", 0.02), ("max_eclipse_minutes", 0.2), ("data_downlinked_MB", 1.0)):
            assert (key in got["summary"]) == (key in real.summary), (d["name"], key)
            if key in real.summary:
                assert got["summary"][key] == pytest.approx(real.summary[key], abs=tolerance), (d["name"], key)


API = SCRIPT + """
ex = json.load(sys.stdin)
out = {"health": ask("GET", "/api/health")[1]["status"], "valid": ask("POST", "/api/validate", ex)}
_, job = ask("POST", "/api/runs", ex)
rid = ask("GET", "/api/jobs/" + job["job_id"])[1]["result_id"]
out["points"] = len(ask("GET", f"/api/runs/{rid}/series?max_points=50")[1]["soc"]["y"])
out["oem"] = ask("GET", f"/api/runs/{rid}/export/oem")[1][:12]
out["ephemeris"] = ask("GET", "/api/runs/" + rid)[1]["provenance"]["ephemeris"]
out["levels"] = [x["level"] for x in ask("GET", "/api/runs/" + rid)[1]["trust"]]
def failing(change):
    d = json.loads(json.dumps(ex)); change(d)
    s, r = ask("POST", "/api/runs", d)
    return r["detail"] if s != 200 else ask("GET", "/api/jobs/" + r["job_id"])[1]["error"]
def wheels(d): d["spacecraft"]["attitude"]["control"] = "reaction_wheels"; d["simulation"]["step_s"] = 1
def harmonics(d): d["environment"]["gravity"] = "spherical_harmonics"
def heavy(d): d["spacecraft"]["mass_kg"] = -1
out["wheels"], out["harmonics"], out["bad"] = failing(wheels), failing(harmonics), failing(heavy)
ex["monte_carlo"]["runs"] = 3
_, job = ask("POST", "/api/montecarlo", ex)
mid = ask("GET", "/api/jobs/" + job["job_id"])[1]["result_id"]
mc = ask("GET", "/api/montecarlo/" + mid)[1]
out["cases"] = len(mc["cases"])
mc["id"] = "mc_example"  # a precomputed batch, which this copy has not stored
out["case"] = ask("POST", "/api/example_case", {"kind": "mc", "index": 1, "result": mc})[1]["name"]
out["missing"] = [ask("GET", u)[0] for u in ("/api/runs/nothing", "/api/runs/..", "/api/no/such/thing")]
ask("DELETE", "/api/runs/" + rid)
out["left"] = [r["id"] for r in ask("GET", "/api/runs")[1]]
print(json.dumps(out, default=float))
"""


def test_the_page_can_call_the_api_without_a_server(tmp_path):
    out = in_browser_version(API, tmp_path, example("07", 3))
    assert out["health"] == "ok" and out["valid"][0] == 200
    assert out["points"] > 20 and "CCSDS_OEM" in out["oem"]
    assert "validated" not in out["levels"]  # validated means checked on Basilisk itself
    assert "not DE430" in out["ephemeris"]
    assert "full engine" in out["wheels"] and "full engine" in out["harmonics"]
    assert "greater than 0" in str(out["bad"])
    assert out["cases"] == 3 and "case 1" in out["case"]
    assert out["missing"] == [404, 404, 404] and out["left"] == []


STUDY = SCRIPT + """
from armaans_basilisk import insight, storage
ex = json.load(sys.stdin)
_, job = ask("POST", "/api/runs", ex)
rid = ask("GET", "/api/jobs/" + job["job_id"])[1]["result_id"]
stages, batches, study = [], 0, browser.Study(rid)
while True:
    want = json.loads(study.next())
    if not want:
        break
    batches += 1
    if batches == 3:  # the page was reloaded: carry on with what was kept
        study = browser.Study(rid)
        assert json.loads(study.next()) == want
    got = []
    for a in want["args"]:
        got.append(browser.work(want["fn"], a))
        study.tick(len(got), len(want["args"]))
    stages.append(ask("GET", f"/api/runs/{rid}/study")[1]["progress"]["stage"])
    study.give("[" + ",".join(got) + "]")
whole = insight.study(study.sc, study.meta["summary"], lambda fn, args, progress=None: [json.loads(browser.work(fn.__name__, json.dumps(a))) for a in args], browser._server._save_case)
print(json.dumps(dict(split=storage.load_study(rid), whole=whole, stages=stages, batches=batches, left=study.file.exists()), default=float))
"""


def test_a_study_flown_in_batches_gives_the_same_answer(tmp_path):
    """The page hands each batch of flights to helpers. The result must be what one uninterrupted study gives."""
    d = yaml.safe_load(next((ROOT / "armaans_basilisk" / "demos").glob("5*.yaml")).read_text())
    d["simulation"].update(duration_hours=6, step_s=20)
    d["monte_carlo"] = {"runs": 4}
    out = in_browser_version(STUDY, tmp_path, d)
    for x in (out["split"], out["whole"]):
        for c in x["cases"]:
            c.pop("run_id")
    assert out["split"] == out["whole"]
    assert out["split"]["done"] and out["split"]["fix"]["to"] and out["split"]["chance_fix"]["runs"] == 4 and not out["left"]
    assert list(dict.fromkeys(out["stages"])) == ["fix", "cases", "chance", "chance_fix", "stations", "review"]


DEMO = SCRIPT + """
from armaans_basilisk import insight
from armaans_basilisk.engine import run_scenario
from armaans_basilisk.schema import Scenario
sc = Scenario.model_validate(json.load(sys.stdin))
s = run_scenario(sc, light=True).summary
print(json.dumps(dict(summary=s, problem=insight.problem(sc, s, insight.lifetime(sc))), default=float))
"""


@pytest.mark.parametrize("f", sorted((ROOT / "armaans_basilisk" / "demos").glob("*.yaml")), ids=lambda f: f.stem)
def test_whole_demos_agree_with_basilisk(f, tmp_path):
    """The site says a browser flight is within 1 % of Basilisk on the demos. Here is where that is checked: against the
    saved Basilisk results, which test_demos.py checks in turn."""

    real = json.loads((ROOT / "frontend/tests/fixtures/demo_results.json").read_text())[f.stem]["summary"]
    got = in_browser_version(DEMO, tmp_path, yaml.safe_load(f.read_text()))
    size = max(real["orbit_avg_consumed_W"], real["orbit_avg_generated_W"])
    for k, v in real.items():
        if k in got["summary"] and isinstance(v, (int, float)) and not isinstance(v, bool):
            slack = 0.01 * size if k.endswith("_W") else 0.01 if "soc" in k or "fraction" in k else 0.01 * abs(v)
            assert got["summary"][k] == pytest.approx(v, abs=max(slack, 1e-6)), k


def test_the_engine_pack_is_complete(tmp_path):
    """Everything the page needs is in engine.zip: run a design from the unpacked copy alone."""
    import zipfile

    sys.path.insert(0, str(ROOT / "scripts"))
    import build_browser_engine as pack

    pack.pack(tmp_path / "engine.zip")
    zipfile.ZipFile(tmp_path / "engine.zip").extractall(tmp_path / "engine")
    names = {p.name for p in (tmp_path / "engine").iterdir()}
    assert names == {"armaans_basilisk", "bsk_utilities", "sgp4"}
    script = f"import sys; sys.path.insert(0, {str(tmp_path / 'engine')!r})\n" + SCRIPT + """
import armaans_basilisk
assert "engine" in armaans_basilisk.__file__
from armaans_basilisk import insight  # reads the list of ground stations
assert insight.STATIONS
print(json.dumps(ask("GET", "/api/health")[1]))
"""
    assert in_browser_version(script, tmp_path / "home")["status"] == "ok"
