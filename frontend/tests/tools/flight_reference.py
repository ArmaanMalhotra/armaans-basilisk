"""A short flight with the answers the globe is tested against: python frontend/tests/tools/flight_reference.py

`truth` is read from the CZML file, which is what the old Cesium view drew. Passes are Basilisk's own ground contacts."""
import json
from pathlib import Path

import yaml

from armaans_basilisk import exports
from armaans_basilisk.engine import run_scenario
from armaans_basilisk.schema import Scenario

ROOT = Path(__file__).resolve().parents[3]
out = {}
for name in ("1_earth_imager", "3_tumbling_after_launch"):
    d = yaml.safe_load((ROOT / f"armaans_basilisk/demos/{name}.yaml").read_text())
    d["simulation"]["duration_hours"] = 6 if name[0] == "1" else 3
    r = run_scenario(Scenario.model_validate(d))
    craft = next(x for x in exports.to_czml(r, 10**6) if x["id"] == "spacecraft")
    pos, quat = craft["position"]["cartesian"], craft["orientation"]["unitQuaternion"]
    n = len(pos) // 4
    pick = [round(i * (n - 1) / 60) for i in range(61)]
    out[name] = {"viz": exports.viz_payload(r), "stations": r.station_info,
                 "passes": [{k: p[k] for k in ("station", "aos_s", "los_s", "truncated")} for p in r.passes if p.get("kind") == "station"],
                 "truth": [{"t": pos[4 * i], "r_m": pos[4 * i + 1:4 * i + 4], "q": quat[5 * i + 1:5 * i + 5]} for i in pick]}
(ROOT / "frontend/tests/fixtures/flight_reference.json").write_text(json.dumps(out, separators=(",", ":"), default=float) + "\n")
