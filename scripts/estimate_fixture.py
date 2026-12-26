"""Save the full Basilisk result of every demo, for the test that checks the browser's quick estimate.

    python scripts/estimate_fixture.py

Writes frontend/tests/fixtures/demo_results.json. tests/test_demos.py fails if that file no longer matches the engine.
"""
from __future__ import annotations

import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
DEMOS = ROOT / "armaans_basilisk" / "demos"
OUT = ROOT / "frontend" / "tests" / "fixtures" / "demo_results.json"
KEYS = ["orbit_avg_generated_W", "orbit_avg_consumed_W", "orbit_avg_losses_W", "orbit_avg_unserved_W", "orbit_avg_margin_W", "min_soc",
        "max_eclipse_minutes", "data_generated_MB_per_day", "downlink_capacity_MB_per_day", "data_lost_MB", "hours_without_power"]


def result(path: str) -> tuple[str, dict]:
    from armaans_basilisk.engine import run_scenario
    from armaans_basilisk.schema import Scenario

    sc = Scenario.model_validate(yaml.safe_load(Path(path).read_text()))
    s = run_scenario(sc, light=True).summary
    return Path(path).stem, {"scenario": sc.model_dump(mode="json"), "summary": {k: s[k] for k in KEYS}}


if __name__ == "__main__":
    with ProcessPoolExecutor(5) as ex:
        got = dict(ex.map(result, map(str, sorted(DEMOS.glob("*.yaml")))))
    OUT.write_text(json.dumps(got, indent=1) + "\n")
    print("wrote", OUT)
