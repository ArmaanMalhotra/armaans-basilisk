"""The verdict, the tested fix, and the flight data behind the View page."""
import copy
import csv
import io
import time
from pathlib import Path

import numpy as np
import pytest
import yaml

from armaans_basilisk import exports, insight
from armaans_basilisk.engine import battery_depth, run_scenario
from armaans_basilisk.geodesy import geodetic_to_ecef
from armaans_basilisk.schema import Scenario

DEMOS = sorted((Path(__file__).resolve().parents[1] / "armaans_basilisk/demos").glob("*.yaml"))
LASER = DEMOS[0].parents[1] / "examples" / "01_3u_laser_sso.yaml"


def demo(n, hours=None, step=None):
    d = yaml.safe_load(DEMOS[n - 1].read_text())
    if hours:
        d["simulation"]["duration_hours"] = hours
    if step:
        d["simulation"]["step_s"] = step
    return Scenario.model_validate(d)


def inline(fn, args, progress=None):
    return [fn(*a) for a in args]


# a healthy flight; each case below breaks one thing, or several at once
FINE = {"min_soc": 0.8, "settled_min_soc": 0.85, "deepest_dip": 0.15, "battery_alarm": False, "hours_without_power": 0.0, "orbit_avg_margin_W": 4.0,
        "orbit_avg_generated_W": 14.0, "orbit_avg_consumed_W": 8.0, "orbit_avg_unserved_W": 0.0, "orbit_avg_losses_W": 2.0, "final_soc": 0.95,
        "data_generated_MB_per_day": 100.0, "downlink_capacity_MB_per_day": 200.0, "data_lost_MB": 0.0, "data_backlog_growing": False,
        "longest_gap_hours": 6.0, "usable_contact_minutes": 120.0, "duration_hours": 48.0, "eclipse_fraction": 0.35,
        "per_load": {"camera": {"on_fraction": 0.1}}}
LIFE = {"years": {"average": 5.0}, "capped": {"average": False}, "mission_years": 1.0}
BREAK = {
    "flat": {"hours_without_power": 3.0, "min_soc": 0.0, "battery_alarm": True, "orbit_avg_margin_W": -2.0},
    "low": {"min_soc": 0.1, "battery_alarm": True},
    "draining": {"orbit_avg_margin_W": -1.0},
    "loses_data": {"data_lost_MB": 50.0},
    "backlog": {"data_generated_MB_per_day": 300.0},
    "no_contact": {"usable_contact_minutes": 0.0},
    "long_gap": {"longest_gap_hours": 30.0},
}


@pytest.mark.parametrize("what", BREAK)
def test_each_problem_is_recognised(what):
    assert insight.problem(demo(1), {**FINE, **BREAK[what]}, LIFE)["id"] == what


def test_the_worst_problem_wins():
    """With several things wrong at once, the verdict is always the one highest in RANK."""
    ids = list(BREAK)
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            assert insight.problem(demo(1), {**FINE, **BREAK[b], **BREAK[a]}, LIFE)["id"] == a, (a, b)


def test_problems_of_the_orbit_come_after_problems_in_flight():
    short, long = {**LIFE, "years": {"average": 0.4}}, {**LIFE, "years": {"average": 20.0}}
    assert insight.problem(demo(1), FINE, short)["id"] == "falls_early"
    assert insight.problem(demo(1), FINE, long)["id"] == "stays_long"
    assert insight.problem(demo(1), {**FINE, **BREAK["long_gap"]}, short)["id"] == "long_gap"


def test_nothing_wrong_reports_the_tightest_margin():
    p = insight.problem(demo(1), FINE, LIFE)
    assert p["id"] == "ok" and p["tightest"] == "power" and p["spare"] == pytest.approx(0.5)
    p = insight.problem(demo(1), {**FINE, "downlink_capacity_MB_per_day": 110.0}, LIFE)
    assert p["tightest"] == "data" and p["spare"] == pytest.approx(0.1)


def test_a_payload_that_never_runs_is_reported():
    sc = demo(1)
    name = next(ld.name for ld in sc.spacecraft.loads if ld.payload_type)
    p = insight.problem(sc, {**FINE, "per_load": {name: {"on_fraction": 0.0}}}, LIFE)
    assert p["id"] == "idle" and p["payload"] == name


def test_a_fix_with_too_little_to_spare_does_not_count():
    sc = demo(1)
    assert not insight.cleared(sc, {**FINE, "downlink_capacity_MB_per_day": 105.0}, "backlog")
    assert insight.cleared(sc, {**FINE, "downlink_capacity_MB_per_day": 111.0}, "backlog")
    assert not insight.cleared(sc, {**FINE, "orbit_avg_margin_W": 0.1}, "flat")
    assert not insight.cleared(sc, {**FINE, **BREAK["flat"]}, "backlog"), "a fix must not cause something worse"


@pytest.mark.parametrize("n,lever", [(4, "area"), (5, "wings"), (1, "speed")])
def test_the_fix_really_fixes_it_and_is_the_smallest_tried(n, lever):
    """Fly the fix again in full: the problem must be gone, and the next smaller value tried must not be enough."""
    sc = demo(n, hours=24, step=30)
    s = run_scenario(sc, light=True).summary
    p = insight.problem(sc, s)
    fix = insight.find_fix(sc, p, s, inline)
    assert fix["lever"] == lever and fix["to"] > fix["from"]
    flown = Scenario.model_validate(fix["scenario"])
    assert insight.cleared(flown, run_scenario(flown).summary, p["id"])
    lv = next(x for x in insight.levers(sc, p, s) if x["lever"] == lever)
    i = lv["values"].index(fix["to"])
    if i:
        smaller = insight._with(sc, lambda d: lv["change"](d, lv["values"][i - 1]))
        assert not insight.cleared(smaller, run_scenario(smaller, light=True).summary, p["id"])


def test_a_fix_that_fails_random_runs_is_made_larger():
    """Random runs where the worst tenth can send only 60 % of what is made ask for about 1/0.6 of the speed, and it is flown."""
    sc = demo(1, hours=12, step=30)
    s = run_scenario(sc, light=True).summary
    p = {"id": "backlog", "made": 3000.0, "room": 2000.0}
    fix = {"lever": "speed", "name": None, "to": 3000.0, "from": 2000.0, "unit": "kbps", "tried": 3, "summary": {}, "scenario": {}}
    cases = [{"metrics": {"downlink_capacity_MB_per_day": 60.0 if i < 10 else 120.0, "data_generated_MB_per_day": 100.0}} for i in range(100)]
    flown = []

    def run(fn, args, progress=None):
        flown.extend(args)
        return [{**FINE, "downlink_capacity_MB_per_day": 200.0}]
    big = insight.sturdier(sc, p, s, fix, cases, run)
    assert big["to"] == 5000.0 and big["tried"] == 4 and len(flown) == 1
    assert big["scenario"]["spacecraft"]["comms"]["downlink_rate_kbps"] == 5000.0
    at_limit = {**fix, "to": 20000.0}
    assert insight.sturdier(sc, p, s, at_limit, cases, run) is None, "no faster than the band allows"


def test_battery_depth_is_not_just_the_starting_charge():
    t = np.arange(0, 5.0)
    d = battery_depth(t, np.array([0.5, 0.9, 1.0, 0.8, 1.0]))
    assert (d["deepest_dip"], d["deepest_dip_s"]) == (0.2, 3.0)
    assert (d["settled_min_soc"], d["settled_min_soc_s"]) == (0.8, 3.0)
    d = battery_depth(t, np.array([0.9, 0.7, 0.5, 0.3, 0.1]))  # never fills: the later half counts
    assert d["settled_min_soc"] == 0.1 and d["deepest_dip"] == 0.8


@pytest.fixture(scope="module", params=[1, 3], ids=["imager", "tumbler"])
def flown(request):
    r = run_scenario(demo(request.param, hours=8))
    return r, exports.viz_payload(r)


def test_flight_data_follows_the_simulation(flown):
    """The globe draws between samples; what it draws must stay within 1 km and 8 degrees of the full simulation."""
    r, v = flown
    t, pos, truth = np.array(v["t"]), np.array(v["r"]).reshape(-1, 3), r.series["r_ecef_m"] / 1e3
    assert t[0] == 0 and t[-1] == pytest.approx(r.t[-1], abs=0.01) and np.all(np.diff(t) > 0)
    mid = (t[1:] + t[:-1]) / 2
    i = np.clip(np.searchsorted(t, mid) - 2, 0, len(t) - 4)
    got = np.zeros((len(mid), 3))
    for a in range(4):  # the same four-point interpolation as the page
        w = np.ones(len(mid))
        for b in range(4):
            if b != a:
                w *= (mid - t[i + b]) / (t[i + a] - t[i + b])
        got += w[:, None] * pos[i + a]
    want = np.stack([np.interp(mid, r.t, truth[:, k]) for k in range(3)], 1)
    assert np.max(np.linalg.norm(got - want, axis=1)) < 1.0

    tq, q = np.array(v["tq"]), np.array(v["q"]).reshape(-1, 4)
    k = np.clip(np.searchsorted(tq, r.t, side="right") - 1, 0, len(tq) - 2)
    f = ((r.t - tq[k]) / (tq[k + 1] - tq[k]))[:, None]
    a, b = q[k], q[k + 1] * np.sign(np.sum(q[k] * q[k + 1], axis=1))[:, None]
    m = a * (1 - f) + b * f
    m /= np.linalg.norm(m, axis=1)[:, None]
    off = 2 * np.degrees(np.arccos(np.clip(np.abs(np.sum(m * r.series["q_body_to_ecef_xyzw"], axis=1)), 0, 1)))
    assert np.max(off) < 8


def test_data_is_only_sent_while_the_station_sees_the_satellite(flown):
    r, v = flown
    assert v["sending"]
    stations = r.scenario["ground_stations"]
    for a, b, who, kbps in v["sending"]:
        g = stations[who]
        for t in np.linspace(a, b, 5):
            pos = np.array([np.interp(t, r.t, r.series["r_ecef_m"][:, k]) for k in range(3)])
            to = pos - geodetic_to_ecef(g["lat_deg"], g["lon_deg"], g["alt_m"])
            la, lo = np.radians([g["lat_deg"], g["lon_deg"]])
            el = np.degrees(np.arcsin(to @ [np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)] / np.linalg.norm(to)))
            assert el > g["min_elevation_deg"] - 1.0
        assert kbps > 0
    total = sum((b - a) * kbps for a, b, _, kbps in v["sending"]) / 8000
    assert total == pytest.approx(v["downlinked_MB"][-1], rel=0.05)


def test_reporting_progress_does_not_change_the_result():
    sc, seen = demo(1, hours=3), []
    a, b = run_scenario(sc), run_scenario(sc, tick=seen.append)
    assert len(seen) == 39 and seen == sorted(seen)
    assert np.array_equal(a.t, b.t) and a.summary == b.summary
    for k in a.series:
        assert np.array_equal(a.series[k], b.series[k]), k


def test_a_satellite_that_burns_up_stays_down_when_progress_is_reported():
    sc = Scenario.model_validate({"orbit": {"type": "keplerian", "altitude_km": 155, "inclination_deg": 50}, "environment": {"drag": True, "drag_area_m2": 2.0}, "simulation": {"duration_hours": 6}})
    a, b = run_scenario(sc), run_scenario(sc, tick=lambda x: None)
    assert a.t[-1] < 3600 and np.array_equal(a.t, b.t)


def test_study_in_the_engine(tmp_path, monkeypatch):
    """The whole path the View page uses: run, ask for the study, watch it fill in."""
    monkeypatch.setenv("ARMAANS_BASILISK_HOME", str(tmp_path))
    from fastapi.testclient import TestClient

    from armaans_basilisk.server import app

    with TestClient(app, base_url="http://127.0.0.1") as c:
        _whole_path(c)


def _whole_path(c):
    d = demo(5, hours=24, step=30).model_dump(mode="json")
    job = c.post("/api/runs", json=d).json()["job_id"]
    rid = _wait(lambda: (lambda j: j["result_id"] if j["status"] == "done" else None)(c.get(f"/api/jobs/{job}").json()))
    assert c.get(f"/api/runs/{rid}/study").json()["done"] is False
    c.post(f"/api/runs/{rid}/study?runs=4")
    got = _wait(lambda: (lambda x: x if x["done"] or x.get("progress", {}).get("error") else None)(c.get(f"/api/runs/{rid}/study").json()), 240)
    assert got["done"], got["progress"]
    assert got["problem"]["id"] == "flat" and got["fix"]["lever"] == "wings"
    assert got["chance"]["runs"] == 4 and got["chance"]["worked"] == 0
    assert [x["id"] for x in got["cases"]] == ["fix", "panel", "station"]
    assert got["cases"][0]["problem"]["id"] not in ("flat", "low", "draining")
    assert c.get(f"/api/runs/{got['cases'][1]['run_id']}/viz").json()["t"][-1] == 86400
    assert got["stations"][0]["more_minutes_per_day"] >= got["stations"][-1]["more_minutes_per_day"]
    assert got["review"]["cases"] == len(got["review"]["rows"]) > 5
    assert got["review"]["fixed"] == bool((got["fix"] or {}).get("scenario"))
    again = copy.deepcopy(got)
    c.post(f"/api/runs/{rid}/study")
    assert c.get(f"/api/runs/{rid}/study").json() == again, "a finished study is kept, not redone"


def _wait(get, seconds=60):
    end = time.time() + seconds
    while time.time() < end:
        x = get()
        if x:
            return x
        time.sleep(0.3)
    raise AssertionError("took too long")


# ------------------------------------------------------------------ found by the reviewer of the running site
def test_the_attitude_is_right_from_the_first_instant():
    """The guidance used to need one step, so the first row was an arbitrary attitude, and its jump stayed on as a false turn rate."""
    from armaans_basilisk.engine import mrp_to_dcm, run_scenario

    laser = yaml.safe_load(LASER.read_text())  # the other one that faces the Sun
    laser["simulation"]["duration_hours"] = 1.0
    for n, faces in ((1, "sun"), (2, "nadir"), (4, "nadir"), (5, "nadir"), ("laser", "sun")):
        r = run_scenario(Scenario.model_validate(laser) if n == "laser" else demo(n, 1.0))
        S = r.series
        C = mrp_to_dcm(S["sigma_BN"])
        turn = np.degrees(np.arccos(np.clip((np.einsum("nij,nij->n", C[1:], C[:-1]) - 1) / 2, -1, 1))) / np.diff(r.t)
        assert turn[0] < 0.2, n
        assert np.abs(turn[:60] - S["body_rate_deg_s"][1:61]).max() < 0.02, n
        assert S[f"pointing_axis_{faces}_angle_deg"][0] < 0.05, n


def test_the_power_numbers_add_up():
    """Power to spare is what the panels deliver less what is needed, and every watt made is used, lost, stored or unused."""
    from armaans_basilisk.engine import run_scenario

    for n in (2, 3, 4, 5):
        sc = demo(n, 24)
        r = run_scenario(sc)
        s = r.summary
        assert s["orbit_avg_margin_W"] == pytest.approx(s["orbit_avg_delivered_W"] - s["orbit_avg_consumed_W"] - s["orbit_avg_unserved_W"], abs=0.01)
        whole = r.t <= r.t[0] + int(s["orbits_simulated"]) * s["orbit_period_min"] * 60
        Wh = r.series["battery_Wh"][whole]
        stored = (Wh[-1] - Wh[0]) / (r.t[whole][-1] / 3600)
        out = s["orbit_avg_consumed_W"] + s["orbit_avg_losses_taken_W"] + s["orbit_avg_unused_W"] + stored
        assert s["orbit_avg_generated_W"] == pytest.approx(out, rel=0.01), n


def test_runs_that_worked_are_the_ones_with_room_to_spare():
    """The count above the graph and the bars in it must tell the same story."""
    from armaans_basilisk import montecarlo

    for what, m in (("backlog", {"data_generated_MB_per_day": 100.0, "downlink_capacity_MB_per_day": 90.0}), ("draining", {"orbit_avg_margin_W": -0.1}),
                    ("low", {"min_soc": 0.1, "battery_alarm": True}), ("ok", {})):
        s = {**FINE, **m, "data_backlog_growing": m.get("data_generated_MB_per_day", 0) > 90}
        sc = insight.with_spreads(demo(1), 2)
        case = {"params": {d.parameter: 1.0 for d in sc.monte_carlo.dispersions}, "metrics": s, "worked": montecarlo.worked(s)}
        got = insight.chance(sc, [case, dict(case)], what)
        assert (got["worked"] == 2) == (got["spare"][0] >= 0) == (what == "ok"), what


def test_the_imager_falls_short_wherever_it_starts():
    """Its headline must not depend on where in the orbit the flight happens to begin."""
    for start in (0, 90, 180, 270):
        s = insight.try_design(insight._with(demo(1), lambda d: d["orbit"].update(true_anomaly_deg=start)).model_dump(mode="json"))
        assert s["data_generated_MB_per_day"] > 1.05 * s["downlink_capacity_MB_per_day"], start


def test_failures_are_out_for_the_whole_flight():
    sc = demo(2, 24)
    from armaans_basilisk.engine import run_scenario

    s = run_scenario(sc, light=True).summary
    for c in insight.failures(sc, s):
        assert c["start_h"] == 0 and c["scenario"]["failures"][-1]["start_hours"] == 0


def test_a_tumbling_camera_is_told_it_cannot_aim():
    """A free tumble still points at a target now and then, so the numbers alone look fine."""
    d = demo(1).model_dump(mode="json")
    d["spacecraft"]["attitude"].update(mode="tumbling", plan=[])
    d["spacecraft"]["comms"]["downlink_rate_kbps"] = 5000
    d["simulation"]["duration_hours"] = 24
    sc = Scenario.model_validate(d)
    s = run_scenario(sc, light=True).summary
    p = insight.problem(sc, s)
    assert p == {"id": "cannot_aim", "what": "camera"}
    fix = insight.find_fix(sc, p, s, inline)
    assert fix and fix["lever"] == "aim" and Scenario.model_validate(fix["scenario"]).spacecraft.attitude.mode != "tumbling"
    d["spacecraft"]["loads"] = [x for x in d["spacecraft"]["loads"] if x["name"] != "camera"]
    d["targets"] = []
    assert insight.problem(Scenario.model_validate(d), s) == {"id": "cannot_aim", "what": "radio"}
    d["spacecraft"]["comms"].update(band="uhf", downlink_rate_kbps=9.6)
    assert insight.problem(Scenario.model_validate(d), s)["id"] != "cannot_aim"  # UHF antennas look every way


def test_a_laser_out_of_reach_of_its_only_station_needs_another_station():
    d = Scenario.model_validate(yaml.safe_load(LASER.read_text())).model_dump(mode="json")
    d["spacecraft"]["loads"] = [x for x in d["spacecraft"]["loads"] if x["name"] != "science_sensor"]  # its data alone would need more than one more station
    d["spacecraft"]["comms"]["housekeeping_kbps"] = 0.1
    d["orbit"] = {"type": "keplerian", "altitude_km": 500, "inclination_deg": 51.6}
    d["ground_stations"] = [{"name": "Svalbard", "lat_deg": 78.23, "lon_deg": 15.39}]
    d["spacecraft"]["comms"]["stations"] = None
    d["simulation"]["duration_hours"] = 24
    sc = Scenario.model_validate(d)
    s = run_scenario(sc, light=True).summary
    p = insight.problem(sc, s)
    assert p["id"] == "no_contact"  # not "the laser never runs", which is only what follows from it
    fix = insight.find_fix(sc, p, s, inline)
    assert fix and fix["lever"] == "station"


def test_csv_position_and_attitude_share_a_frame():
    """Turning the aimed side by the CSV's quaternion must give a direction that points at the Earth in the CSV's own axes."""
    d = demo(4).model_dump(mode="json")
    d["simulation"]["duration_hours"] = 3
    sc = Scenario.model_validate(d)
    assert sc.spacecraft.attitude.mode == "nadir_pointing"
    axis = np.array(sc.spacecraft.attitude.pointing_axis_body, float)
    for row in list(csv.DictReader(io.StringIO(exports.to_csv(run_scenario(sc)))))[10::50]:
        x, y, z, w = (float(row[f"q_body_to_eci_{k}"]) for k in "xyzw")
        v = np.array([x, y, z])
        out = axis + 2 * np.cross(v, np.cross(v, axis) + w * axis)
        r = np.array([float(row[k]) for k in ("x_km", "y_km", "z_km")])
        assert np.dot(out, -r / np.linalg.norm(r)) > 0.9999
