"""Fast tests: schema, helpers, planning, one short Basilisk run, and the HTTP API."""

import math
import os
import tempfile

import numpy as np
import pytest
import yaml

os.environ.setdefault("ARMAANS_BASILISK_HOME", tempfile.mkdtemp(prefix="ab_test_"))

from armaans_basilisk import montecarlo  # noqa: E402
from armaans_basilisk.engine import dcm_to_quat_xyzw, ecef_to_geodetic, intervals_from_mask, mrp_to_dcm  # noqa: E402
from armaans_basilisk.schema import Scenario  # noqa: E402
from armaans_basilisk.server import EXAMPLES  # noqa: E402


def test_examples_validate():
    files = sorted(EXAMPLES.glob("*.yaml"))
    assert len(files) >= 6
    for f in files:
        Scenario.model_validate(yaml.safe_load(f.read_text()))


def test_schema_rejects_bad_input():
    with pytest.raises(Exception):
        Scenario.model_validate({"spacecraft": {"battery": {"initial_soc": 1.5}}})
    with pytest.raises(Exception):
        Scenario.model_validate({"unknown_field": 1})
    with pytest.raises(Exception):  # failure target must exist
        Scenario.model_validate({"failures": [{"type": "panel_failure", "target": "nope"}]})
    with pytest.raises(Exception):  # target_access load needs targets
        Scenario.model_validate({"spacecraft": {"loads": [{"name": "cam", "power_W": 5, "when": "target_access"}]}})


def test_mrp_quaternion_roundtrip():
    sig = np.array([[0.1, -0.2, 0.3], [0.0, 0.0, 0.0]])
    C = mrp_to_dcm(sig)
    for c in C:
        assert np.allclose(c @ c.T, np.eye(3), atol=1e-12)
    q = dcm_to_quat_xyzw(C)
    assert np.allclose(np.linalg.norm(q, axis=1), 1)
    assert np.allclose(q[1], [0, 0, 0, 1]) or np.allclose(q[1], [0, 0, 0, -1])


def test_geodetic():
    lat, lon, alt = ecef_to_geodetic(np.array([[6378137.0, 0, 0], [0, 0, 6356752.314245 + 1000]]))
    assert abs(lat[0]) < 1e-9 and abs(lon[0]) < 1e-9 and abs(alt[0]) < 1e-3
    assert abs(lat[1] - 90) < 1e-6 and abs(alt[1] - 1000) < 1e-3


def test_geodesy_site_and_horizon():
    from datetime import datetime, timezone

    from armaans_basilisk import geodesy as g

    lat, lon, alt = ecef_to_geodetic(g.geodetic_to_ecef(-52.9, -70.9, 30.0)[None, :])
    assert abs(lat[0] + 52.9) < 1e-9 and abs(lon[0] + 70.9) < 1e-9 and abs(alt[0] - 30) < 1e-3
    # geodetic minus geocentric latitude peaks at 0.1924 deg near 45 deg and vanishes at the equator and poles
    assert abs(math.degrees(g.vertical_tilt_rad(45.0, 0.0)) - 0.1924) < 1e-3
    assert abs(g.vertical_tilt_rad(0.0, 0.0)) < 1e-12 and abs(g.vertical_tilt_rad(90.0, 0.0)) < 1e-9
    # looking due north from 45N, the geodetic elevation is higher by exactly the tilt
    tilt = g.vertical_tilt_rad(45.0, 0.0)
    el, az = g.to_geodetic_horizon(math.radians(20), 0.0, tilt)
    assert math.isclose(el, math.radians(20) + tilt, abs_tol=1e-12) and math.isclose(math.cos(az), 1.0, abs_tol=1e-12)
    # IAU_EARTH vs real Earth in 2027: 0.088 deg (measured against Skyfield's ITRF)
    off = math.degrees(g.iau_earth_offset_rad(datetime(2027, 3, 21, tzinfo=timezone.utc)))
    assert abs(off - 0.088) < 0.002


def test_intervals():
    t = np.arange(10.0)
    m = np.array([0, 0, 1, 1, 1, 0, 0, 1, 1, 1], bool)
    iv = intervals_from_mask(t, m)
    assert len(iv) == 2 and iv[0][0] == 1.5 and iv[0][1] == 4.5 and iv[1][3] is True


def test_mc_plan_deterministic_and_apply():
    sc = Scenario.model_validate(yaml.safe_load((EXAMPLES / "01_pulse_a_like_3u_sso.yaml").read_text()))
    a, b = montecarlo.plan(sc), montecarlo.plan(sc)
    assert a == b and len(a) == sc.monte_carlo.runs
    dsc, pe = montecarlo.apply_case(sc, {"panels.area_scale": 0.5, "comms.downlink_rate_kbps": 100.0})
    assert math.isclose(dsc.spacecraft.solar_panels[0].area_m2, sc.spacecraft.solar_panels[0].area_m2 * 0.5)
    assert dsc.spacecraft.comms.downlink_rate_kbps == 100.0


def test_sweep_plan_grid():
    sc = Scenario.model_validate(yaml.safe_load((EXAMPLES / "06_eo_6u_imaging_downlink.yaml").read_text()))
    cases = montecarlo.plan_sweep(sc)
    n0, n1 = (len(ax.values) for ax in sc.sweep.axes)
    assert len(cases) == n0 * n1 and cases[-1]["grid"] == [n0 - 1, n1 - 1]


def test_short_run_with_operations():
    from armaans_basilisk.engine import run_scenario

    sc = Scenario.model_validate(yaml.safe_load((EXAMPLES / "06_eo_6u_imaging_downlink.yaml").read_text()))
    d = sc.model_dump(mode="json")
    d["simulation"]["duration_hours"] = 3
    r = run_scenario(Scenario.model_validate(d))
    s = r.summary
    assert 0 <= s["min_soc"] <= 1
    bal = sc.spacecraft.comms.initial_storage_MB + r.series["data_generated_MB"] - r.series["data_downlinked_MB"] \
        - r.series["data_lost_MB"] - r.series["storage_MB"]
    assert np.max(np.abs(bal)) < 1e-6
    assert "r_ecef_m" in r.series and r.series["q_body_to_ecef_xyzw"].shape[1] == 4


def test_api_endpoints():
    from fastapi.testclient import TestClient

    from armaans_basilisk.server import app

    c = TestClient(app, base_url="http://localhost")
    assert c.get("/api/health").json()["status"] == "ok"
    ex = c.get("/api/examples").json()
    assert len(ex) >= 6
    sc = c.get(f"/api/examples/{ex[0]['id']}").json()
    v = c.post("/api/validate", json=sc).json()
    assert v["ok"] and v["orbit"]["period_min"] > 80
    bad = c.post("/api/validate", json={**sc, "spacecraft": {**sc["spacecraft"], "mass_kg": -1}})
    assert bad.status_code == 422 and bad.json()["detail"][0]["loc"].startswith("spacecraft")
    assert "simulation:" in c.post("/api/yaml", json=sc).text
    r = c.options("/api/health", headers={"Origin": "https://armaanmalhotra.github.io", "Access-Control-Request-Method": "GET",
                                          "Access-Control-Request-Private-Network": "true"})
    assert r.headers.get("access-control-allow-private-network") == "true"
