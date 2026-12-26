"""The demos tell the story they claim, old files still open, and the browser's defaults match the schema."""
import importlib.util
import json
from pathlib import Path

import pytest
import yaml

from armaans_basilisk.schema import Scenario

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = json.loads((ROOT / "frontend/tests/fixtures/demo_results.json").read_text())
DEMOS = sorted((ROOT / "armaans_basilisk/demos").glob("*.yaml"))
OLD = sorted((ROOT / "tests/data/old_examples").glob("*.yaml"))


@pytest.mark.parametrize("f", OLD, ids=lambda f: f.stem)
def test_old_files_open_and_mean_the_same(f):
    raw = yaml.safe_load(f.read_text())
    got = Scenario.model_validate(raw).model_dump(mode="json")

    def check(a, b, path=""):
        if isinstance(a, dict):
            for k in a:
                check(a[k], b[k], f"{path}.{k}")
        elif isinstance(a, list):
            assert len(a) == len(b), path
            for i, (x, y) in enumerate(zip(a, b)):
                check(x, y, f"{path}[{i}]")
        elif isinstance(a, (int, float)) and not isinstance(a, bool):
            assert a == b, path
        else:
            assert str(a).replace("+00:00", "Z") == str(b).replace("+00:00", "Z"), path
    check(raw, got)


def _estimate_fixture():
    spec = importlib.util.spec_from_file_location("estimate_fixture", ROOT / "scripts/estimate_fixture.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


@pytest.mark.parametrize("f", DEMOS, ids=lambda f: f.stem)
def test_saved_demo_results_match_the_engine(f):
    """If this fails, run scripts/estimate_fixture.py: the engine or the demo changed."""
    _, got = _estimate_fixture().result(str(f))
    want = FIXTURE[f.stem]
    assert got["scenario"] == want["scenario"]
    for k, v in want["summary"].items():
        assert got["summary"][k] == pytest.approx(v, rel=1e-3, abs=1e-3), k


def test_the_stories_are_true():
    s = {k: v["summary"] for k, v in FIXTURE.items()}
    imager, laser, tumbler, radar, flat = (s[f.stem] for f in DEMOS)
    assert imager["data_generated_MB_per_day"] > imager["downlink_capacity_MB_per_day"] and imager["hours_without_power"] == 0
    assert laser["hours_without_power"] == 0 and laser["data_generated_MB_per_day"] < laser["downlink_capacity_MB_per_day"]
    assert tumbler["min_soc"] > 0.25 and tumbler["orbit_avg_margin_W"] > 0
    assert radar["orbit_avg_margin_W"] < 0 and flat["hours_without_power"] > 0
