"""Regression tests for defects found by stress-testing: extreme inputs must give a right answer or a clear error."""

import copy
import json
import math
from datetime import datetime, timezone

import numpy as np
import pytest
import yaml
from fastapi.testclient import TestClient

from armaans_basilisk import exports, montecarlo, storage
from armaans_basilisk.engine import run_scenario
from armaans_basilisk.schema import Scenario
from armaans_basilisk.server import EXAMPLES, app


def mk(**over):
    base = {
        "simulation": {"start_utc": "2027-03-21T00:00:00Z", "duration_hours": 3, "step_s": 10},
        "orbit": {"type": "keplerian", "altitude_km": 550, "inclination_deg": 60},
        "ground_stations": [],
    }
    for k, v in over.items():
        base[k] = {**base[k], **v} if k in base and isinstance(v, dict) and k != "orbit" else v
    return base


def run(**over):
    return run_scenario(Scenario.model_validate(mk(**over)))


@pytest.fixture()
def client():
    return TestClient(app, base_url="http://localhost", raise_server_exceptions=False)


# ------------------------------------------------------------------------------- physics
def test_tumbling_power_does_not_depend_on_the_step():
    panels = [{"name": n, "normal_body": v, "area_m2": 0.03} for n, v in
              (("+x", [1, 0, 0]), ("-x", [-1, 0, 0]), ("+y", [0, 1, 0]), ("-y", [0, -1, 0]))]
    sc = {"attitude": {"mode": "tumbling", "tumble_rate_deg_s": [3, -2, 36]}, "solar_panels": panels}
    fine = run(simulation={"step_s": 0.25, "duration_hours": 1}, spacecraft=sc)
    coarse = run(simulation={"step_s": 10, "duration_hours": 1}, spacecraft=sc)
    assert coarse.meta["step_s"] < 0.3 and any("reduced" in w for w in coarse.meta["warnings"])
    assert abs(coarse.summary["orbit_avg_generated_W"] / fine.summary["orbit_avg_generated_W"] - 1) < 0.01


def test_huge_step_keeps_the_orbit():
    r = run(simulation={"step_s": 600, "duration_hours": 24}, environment={"gravity": "point_mass", "sun_gravity": False, "moon_gravity": False})
    assert r.meta["step_s"] < 65 and abs(r.summary["altitude_km_min"] - 550) < 0.5 and abs(r.summary["altitude_km_max"] - 550) < 0.5


def test_wheels_stop_at_their_limit():
    att = {"control": "reaction_wheels", "mode": "sun_pointing"}
    big = run(simulation={"step_s": 0.5, "duration_hours": 0.5}, spacecraft={"attitude": att})
    small = run(simulation={"step_s": 0.5, "duration_hours": 0.5}, spacecraft={"attitude": {**att, "wheel_max_momentum_Nms": 1e-6}})
    assert big.summary["max_wheel_momentum_fraction"] < 0.2 and big.summary["max_pointing_error_deg_after_settle"] < 1
    assert small.summary["max_wheel_momentum_fraction"] <= 1.01 and small.summary["max_pointing_error_deg_after_settle"] > 5


def test_drag_uses_the_current_altitude():
    """King-Hele quadrature with the same density, for a circular and a very eccentric orbit."""
    from armaans_basilisk import lifetime
    from armaans_basilisk.compiler import MU_EARTH, R_EARTH, decimal_year

    log_rho = lifetime._log_rho_at(lifetime.f107(decimal_year(datetime(2027, 3, 21, tzinfo=timezone.utc)), "average"))
    env = {"gravity": "point_mass", "sun_gravity": False, "moon_gravity": False, "drag": True, "drag_area_m2": 0.03}
    for orbit in ({"type": "keplerian", "altitude_km": 400, "inclination_deg": 0},
                  {"type": "keplerian", "semi_major_axis_km": 6378.1366 + 1125, "eccentricity": 875 / (6378.1366 + 1125)}):
        r = run(simulation={"duration_hours": 24, "step_s": 10}, environment=env, orbit=orbit)
        rn, vn = (np.linalg.norm(r.series[k], axis=1) * 1e3 for k in ("r_eci_km", "v_eci_km_s"))
        a = 1 / (2 / rn - vn**2 / MU_EARTH)
        a0, e = r.meta["orbit_init"]["a_m"], r.meta["orbit_init"]["e"]
        E = np.linspace(0, 2 * math.pi, 20000, endpoint=False)
        rr = a0 * (1 - e * np.cos(E))
        v = np.sqrt(MU_EARTH * (2 / rr - 1 / a0))
        rho = lifetime.density((rr - R_EARTH) / 1e3, log_rho)
        dadt = -np.mean(rho * v**3 * (1 - e * np.cos(E))) * a0**2 * 2.2 * 0.03 / (4 * MU_EARTH)
        assert abs((a[-1] - a[0]) / (dadt * r.t[-1]) - 1) < 0.05


def test_reentry_ends_the_run():
    r = run(simulation={"duration_hours": 72, "step_s": 10}, environment={"drag": True, "drag_area_m2": 0.3},
            orbit={"type": "keplerian", "altitude_km": 170, "inclination_deg": 60})
    s = r.summary
    assert s["reentered"] and s["duration_hours"] < 48 and s["altitude_km_min"] > 85
    assert any("re-entered" in w for w in r.meta["warnings"])
    assert not run().summary["reentered"]


def test_dead_battery_switches_loads_off():
    r = run(simulation={"duration_hours": 6}, spacecraft={
        "solar_panels": [], "battery": {"capacity_Wh": 2, "initial_soc": 1, "min_soc_alarm": 0},
        "loads": [{"name": "bus", "power_W": 4}]})
    s = r.summary
    assert s["battery_alarm"] and 5.4 < s["hours_without_power"] < 5.6
    assert abs(s["energy_consumed_Wh"] - 2) < 0.05  # cannot use more than was stored


def test_impossible_inertia_and_bad_names_are_refused():
    def bad(**sp):
        with pytest.raises(ValueError):
            Scenario.model_validate(mk(**sp))
    bad(spacecraft={"inertia_kg_m2": [[1, 0, 0], [0, 1, 0], [0, 0, 5]]})
    bad(spacecraft={"inertia_kg_m2": [[1, 2, 0], [2, 1, 0], [0, 0, 1]]})
    bad(spacecraft={"mass_kg": float("nan")})
    bad(spacecraft={"loads": [{"name": "transmitter"}], "comms": {"enabled": True}}, ground_stations=[{"name": "A", "lat_deg": 0, "lon_deg": 0}])
    bad(spacecraft={"solar_panels": [{"name": "p"}, {"name": "p"}]})
    bad(ground_stations=[{"name": "A", "lat_deg": 0, "lon_deg": 0}], targets=[{"name": "A", "lat_deg": 0, "lon_deg": 0}])
    bad(simulation={"start_utc": "4000-01-01T00:00:00Z"})


def test_time_zone_offsets_become_utc():
    sc = Scenario.model_validate(mk(simulation={"start_utc": "2027-03-21T06:00:00+06:00", "duration_hours": 0.2}))
    assert sc.simulation.start_utc == datetime(2027, 3, 21, tzinfo=timezone.utc) and sc.simulation.start_utc.utcoffset().total_seconds() == 0
    assert "2027-03-21T00:00:00.000 " in exports.to_oem(run_scenario(sc))


# ------------------------------------------------------------------------- passes and data
STATION = {"name": "Mid", "lat_deg": 45, "lon_deg": 10, "min_elevation_deg": 5}


def test_outage_takes_only_its_part_of_a_pass():
    base = mk(simulation={"duration_hours": 30}, ground_stations=[STATION], spacecraft={"comms": {"enabled": True, "initial_storage_MB": 900}})
    p = run_scenario(Scenario.model_validate(base)).passes[0]
    mid = (p["aos_s"] + p["los_s"]) / 2
    cut = copy.deepcopy(base)
    cut["failures"] = [{"type": "station_outage", "target": "Mid", "start_hours": mid / 3600, "end_hours": 30}]
    r = run_scenario(Scenario.model_validate(cut))
    q = r.passes[0]
    assert not q["unavailable"] and abs(q["usable_s"] - p["duration_s"] / 2) < 1 and all(x["unavailable"] for x in r.passes[1:])
    assert r.summary["longest_gap_hours"] == pytest.approx(30 - mid / 3600, abs=0.01)
    # the data moved matches the usable time (9.6 kbit/s), to within one step per pass
    usable = sum(x["usable_s"] for x in r.passes)
    assert abs(r.summary["data_downlinked_MB"] - usable * 9.6 / 8000) < 2.1 * 10 * 9.6 / 8000


def test_coarse_output_keeps_every_pass():
    kw = dict(ground_stations=[STATION])
    fine, coarse = run(simulation={"duration_hours": 24}, **kw), run(simulation={"duration_hours": 24, "output_step_s": 1800}, **kw)
    assert len(fine.passes) == len(coarse.passes) > 2 and len(coarse.t) == 49
    assert all(abs(a["aos_s"] - b["aos_s"]) < 2 for a, b in zip(fine.passes, coarse.passes))


def test_link_series_is_valid_json():
    d = yaml.safe_load((EXAMPLES / "06_eo_6u_imaging_downlink.yaml").read_text())
    d["simulation"]["duration_hours"] = 3
    d["spacecraft"]["comms"]["link"] = {}
    r = run_scenario(Scenario.model_validate(d))
    json.dumps(exports.plot_payload(r), allow_nan=False)
    json.dumps(r.summary, allow_nan=False)
    assert '"' not in exports.to_csv(r).splitlines()[0]


# --------------------------------------------------------------------- Monte Carlo / sweeps
def test_parameters_without_effect_are_refused():
    def refused(params, **over):
        with pytest.raises(ValueError):
            montecarlo.check_effective(Scenario.model_validate(mk(**over)), params)
    refused(["comms.downlink_rate_kbps"])
    refused(["payloads.data_rate_scale"])
    refused(["battery.initial_soc", "battery.initial_soc"])
    refused(["attitude.pointing_error_deg"], spacecraft={"attitude": {"mode": "tumbling"}})
    refused(["spacecraft.mass_kg"])
    montecarlo.check_effective(Scenario.model_validate(mk()), ["battery.initial_soc", "panels.area_scale"])


def test_out_of_range_values_are_not_hidden():
    sc = Scenario.model_validate(mk(monte_carlo={"runs": 50, "dispersions": [{"parameter": "battery.initial_soc", "sigma": 0.3}]}))
    cases = montecarlo.plan(sc)
    assert all(0 <= c["params"]["battery.initial_soc"] <= 1 for c in cases)
    assert any(c.get("limited") for c in cases) and not all(c.get("limited") for c in cases)
    with pytest.raises(ValueError):
        montecarlo.plan_sweep(Scenario.model_validate(mk(sweep={"axes": [{"parameter": "battery.initial_soc", "values": [0.5, 1.5]}]})))


# ------------------------------------------------------------------------- server and files
def test_other_websites_cannot_use_the_engine(client):
    assert client.get("/api/runs", headers={"Origin": "https://evil.example"}).status_code == 403
    assert client.delete("/api/runs/x", headers={"Origin": "https://evil.example"}).status_code == 403
    assert client.get("/api/runs", headers={"Origin": "null"}).status_code == 403
    assert client.get("/api/runs", headers={"Host": "evil.example:8765"}).status_code == 403
    for ok in ("https://armaanmalhotra.github.io", "http://localhost:5173", "http://127.0.0.1:8765"):
        assert client.get("/api/runs", headers={"Origin": ok}).headers["access-control-allow-origin"] == ok
    assert client.get("/api/runs", headers={"Host": "192.168.1.20:8765"}).status_code == 200


def test_dot_ids_cannot_delete_everything(client, tmp_path, monkeypatch):
    monkeypatch.setenv("ARMAANS_BASILISK_HOME", str(tmp_path))
    for sub in ("runs", "montecarlo", "sweeps"):
        (storage.home() / sub / "keep").mkdir()
    for path in ("runs/%2e", "runs/%2e%2e", "montecarlo/%2e", "sweep/%2e", "runs/.hidden"):
        client.delete(f"/api/{path}")
    assert all((tmp_path / sub / "keep").exists() for sub in ("runs", "montecarlo", "sweeps"))
    assert client.get("/api/scenarios/%2e%2e").status_code < 500
    assert client.post("/api/validate", content='"a: [b"', headers={"Content-Type": "application/json"}).status_code == 422


def test_saving_does_not_overwrite_a_different_scenario(tmp_path, monkeypatch):
    monkeypatch.setenv("ARMAANS_BASILISK_HOME", str(tmp_path))
    ids = [storage.save_scenario({"name": n}) for n in ("Sat A", "Sat-A!", "衛星", "спутник", "Sat A")]
    assert len(set(ids)) == 4 and ids[0] == ids[4]
    assert {storage.load_scenario(i)["name"] for i in ids} == {"Sat A", "Sat-A!", "衛星", "спутник"}


def _die():
    import os
    os._exit(1)


def test_worker_pool_recovers_from_a_crash(monkeypatch):
    from armaans_basilisk import server

    monkeypatch.setenv("ARMAANS_BASILISK_WORKERS", "1")
    monkeypatch.setattr(server, "_executor", None)
    with pytest.raises(Exception):
        server.executor().submit(_die).result(timeout=60)
    assert server.executor().submit(abs, -3).result(timeout=60) == 3
    server._executor.shutdown()


def test_batch_can_be_cancelled(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor

    ran = []
    monkeypatch.setattr(montecarlo, "run_case", lambda sj, c: ran.append(c) or c)

    def stop(i, n):
        if i == 3:
            raise montecarlo.Cancelled

    with ThreadPoolExecutor(2) as ex, pytest.raises(montecarlo.Cancelled):
        montecarlo._run_cases(ex, {}, [{"index": i} for i in range(100)], stop)
    assert len(ran) < 10


def test_ccsds_names_stay_on_one_line():
    r = run(simulation={"duration_hours": 0.2}, spacecraft={"name": "Bad\nMETA_STOP é"})
    assert "OBJECT_NAME = Bad META_STOP ?\n" in exports.to_oem(r)
    assert exports.to_aem(r).startswith("CCSDS_AEM_VERS = 1.0")


# ------------------------------------------------------------------------- imaging products
def test_latency_on_a_hand_worked_case():
    from armaans_basilisk.engine import data_latency_hours

    t = np.arange(0, 11) * 3600.0
    gen = np.minimum(np.arange(11), 4) * 10.0           # 10 MB per hour for the first 4 hours
    down = np.array([0, 0, 0, 0, 0, 20, 20, 20, 30, 30, 30.0])  # 20 MB at hour 5, 10 MB at hour 8, the last 10 MB never
    r = data_latency_hours(t, 0.0, gen, down, np.zeros(11))
    # batches made at hours 1, 2, 3, 4 arrive at 5, 5, 8, never: latencies 4, 3, 5, infinite
    assert r == {"data_undelivered_fraction": 0.25, "data_latency_hours_p50": 4.0, "data_latency_hours_p90": None}


def test_daylight_targets_match_skyfield_sun_elevation():
    pytest.importorskip("skyfield")
    from armaans_basilisk.validation import CACHE
    from skyfield.api import Loader, wgs84

    if not (CACHE / "de421.bsp").exists():
        pytest.skip("Skyfield ephemeris not downloaded")
    tg = {"name": "Nairobi", "lat_deg": -1.29, "lon_deg": 36.82, "min_elevation_deg": 20}
    orbit = {"type": "sun_synchronous", "altitude_km": 550, "ltan_hours": 10.5}
    any_time = run(simulation={"duration_hours": 72}, orbit=orbit, targets=[tg])
    cam = {"loads": [{"name": "cam", "power_W": 5, "when": "target_access"}]}
    day = run(simulation={"duration_hours": 72}, orbit=orbit, targets=[{**tg, "min_sun_elevation_deg": 10}], spacecraft=cam)
    n_dark = day.summary["target_accesses_too_dark"]
    assert n_dark > 0 and day.summary["target_accesses"] + n_dark == any_time.summary["target_accesses"]
    eph, ts = Loader(str(CACHE))("de421.bsp"), Loader(str(CACHE)).timescale(builtin=True)
    site = eph["earth"] + wgs84.latlon(-1.29, 36.82)
    on = day.series["load:cam_W"] > 0
    for p in day.passes:
        alt = site.at(ts.from_datetime(datetime.fromisoformat(p["max_el_utc"].replace("Z", "+00:00")))).observe(eph["sun"]).apparent().altaz()[0].degrees
        assert abs(alt - p["sun_elevation_deg"]) < 0.1
        inside = (day.t > p["aos_s"] + 15) & (day.t < p["los_s"] - 15)
        assert on[inside].all() == (not p["unavailable"])


def test_monte_carlo_with_a_constant_result_can_be_saved(tmp_path, monkeypatch):
    """Every case starts at its lowest charge, so that result has no drivers; it used to give NaN and lose the batch."""
    monkeypatch.setenv("ARMAANS_BASILISK_HOME", str(tmp_path))
    sc = Scenario.model_validate(mk(simulation={"duration_hours": 3}, spacecraft={"battery": {"initial_soc": 0.5}, "loads": [{"name": "bus", "power_W": 0.2}]},
            orbit={"type": "sun_synchronous", "altitude_km": 550, "ltan_hours": 6},
            monte_carlo={"runs": 6, "dispersions": [{"parameter": "panels.efficiency_scale", "distribution": "uniform", "low": 0.8, "high": 1.2}]}))
    res = montecarlo.run_monte_carlo(sc, workers=1)
    assert {c["metrics"]["min_soc"] for c in res["cases"]} == {0.5}
    by = res["stats"]["sensitivity_by_metric"]
    assert "min_soc" not in by and by["orbit_avg_margin_W"][0]["rho"] == 1.0
    storage.save_mc(sc.model_dump(mode="json"), res)  # refuses NaN
