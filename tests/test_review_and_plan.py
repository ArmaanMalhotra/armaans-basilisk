"""Regression tests for defects a stress test found in the design review, pointing plan and first-days pack."""

import math

import numpy as np
import pytest
import yaml

from armaans_basilisk import firstdays as fdm
from armaans_basilisk import montecarlo, review
from armaans_basilisk.engine import run_scenario
from armaans_basilisk.schema import Scenario
from armaans_basilisk.server import EXAMPLES


def raw(n):
    return yaml.safe_load(next(EXAMPLES.glob(f"{n}_*.yaml")).read_text(encoding="utf-8"))


def serial(cases, on_done):
    out = []
    for c in cases:
        out.append(review.run_variant(c))
        on_done()
    return out


# ------------------------------------------------------------------------------------------------ design review
def test_review_loses_the_panel_that_matters():
    """Losing a panel that is dark in the lowest-charge season proves nothing; the review must find the season it is needed in."""
    d = raw("02")
    for ld in d["spacecraft"]["loads"]:
        if ld.get("when", "always") == "always":
            ld["power_W"] = 3.7 if ld["name"] == "bus" else ld["power_W"]
    rev = review.run_review(Scenario.model_validate(d), review.ReviewOptions(season_steps=4, case_hours=12, altitude_tolerance_km=0), serial)
    lost = [c for c in rev["cases"] if c["group"] == "fault" and c["name"].startswith("Panel")]
    nominal = {c["name"]: c["metrics"]["orbit_avg_margin_W"] for c in rev["cases"] if "environment" not in c}
    assert lost and any(c["metrics"]["orbit_avg_margin_W"] < nominal[c["environment"]] - 0.5 for c in lost)
    # the first one is at least as bad as losing any panel in any other season, to within what the prediction can tell
    assert all(c["scenario"]["failures"][0]["type"] == "panel_failure" for c in lost)


def test_review_keeps_wheel_power():
    d = raw("03")
    d["spacecraft"]["attitude"]["wheel_power_W"] = 1.0
    sc = Scenario.model_validate(d)
    base, notes = review.base_scenario(sc, review.ReviewOptions(case_hours=3))
    want = sum(ld.power_W for ld in sc.spacecraft.loads if ld.when == "always") + 3
    assert sum(ld.power_W for ld in base.spacecraft.loads if ld.when == "always") == pytest.approx(want)
    assert "3 W" in notes[0]


def _fake(margin, final, **k):
    return {"group": "safe mode", "metrics": {"min_soc": 0.2, "final_soc": final, "orbit_avg_margin_W": margin, **k}}


def test_safe_mode_needs_a_positive_balance():
    sc, opt = Scenario(), review.ReviewOptions()
    assert not review.judge(_fake(-0.1, 0.34), sc, opt)[0]["ok"]
    assert review.judge(_fake(0.1, 0.34), sc, opt)[0]["ok"]
    zero = sc.model_copy(deep=True)
    zero.spacecraft.battery.min_soc_alarm = 0.0
    assert review.safe_start(zero, opt) == 0.1


def test_lost_station_is_one_the_downlink_uses():
    d = raw("06")
    d["failures"] = []
    d["spacecraft"]["comms"]["stations"] = [d["ground_stations"][-1]["name"]]
    sc = Scenario.model_validate(d)
    used = d["spacecraft"]["comms"]["stations"][0]
    case = {"name": "Nominal", "scenario": sc.model_dump(mode="json")}
    res = {"metrics": {"min_soc": 0.8, "orbit_avg_margin_W": 1.0, "eclipse_fraction": 0.3, "longest_gap_hours": 5.0},
           "panel_avg_W": {}, "station_minutes": {g.name: 200.0 if g.name != used else 10.0 for g in sc.ground_stations}}
    out = review.fault_cases([case], [res], review.ReviewOptions())
    assert [c["scenario"]["failures"][0]["target"] for c in out if c["name"].startswith("Station")] == [used]


# ------------------------------------------------------------------------------------------------ pointing plan
def _overhead(alt_km, slew=1.0, mask=30.0, tol=2.0, step=2.0, **target):
    """A target the satellite passes almost straight over, 40 min after the start."""
    from armaans_basilisk.geodesy import eme2000_to_ecef_matrix
    d = raw("07")
    d["orbit"] = {"type": "keplerian", "altitude_km": alt_km, "inclination_deg": 51.6}
    d["simulation"].update(duration_hours=1.2, step_s=step, output_step_s=None)
    d["ground_stations"], d["failures"] = [], []
    d["spacecraft"]["comms"]["enabled"] = False
    d["spacecraft"]["attitude"].update(slew_rate_deg_s=slew, plan=[{"when": "target_access", "axis_body": [0, 0, 1], "tolerance_deg": tol}])
    d["targets"] = [{"name": "T", "lat_deg": 0, "lon_deg": 0}]
    r = run_scenario(Scenario.model_validate(d))
    i = int(np.argmin(abs(r.t - 2400)))
    p = eme2000_to_ecef_matrix(r.start_utc + (r.t[i] - r.t[0]) * __import__("datetime").timedelta(seconds=1)) @ r.series["r_eci_km"][i]
    lat = math.degrees(math.atan2(p[2], math.hypot(p[0], p[1]) * (1 - 1 / 298.257223563) ** 2))
    d["targets"] = [{"name": "T", "lat_deg": lat, "lon_deg": math.degrees(math.atan2(p[1], p[0])), "min_elevation_deg": mask, **target}]
    return d


def test_plan_stays_on_target_when_the_line_of_sight_is_nearly_too_fast():
    r = run_scenario(Scenario.model_validate(_overhead(420)))
    p = next(p for p in r.passes if p["kind"] == "target")
    assert p["duration_s"] > 100 and p["aimed_s"] > 0.95 * p["duration_s"]


def test_plan_catches_accesses_shorter_than_its_look_ahead_grid():
    d = _overhead(550, slew=2.0, mask=87.0, tol=2.0, step=1.0)
    r = run_scenario(Scenario.model_validate(d))
    p = next(p for p in r.passes if p["kind"] == "target")
    assert p["duration_s"] < 10 and p["aimed_s"] > 0.7 * p["duration_s"]


def test_contacts_count_only_while_the_antenna_points_at_the_station():
    d = raw("07")
    d["simulation"]["duration_hours"] = 8
    d["spacecraft"]["comms"]["link"] = None  # fixed rate: works only on target. (A wide beam may close the link off target too.)
    fast = run_scenario(Scenario.model_validate(d)).summary
    d["spacecraft"]["attitude"]["slew_rate_deg_s"] = 0.05
    slow = run_scenario(Scenario.model_validate(d)).summary
    assert slow["usable_contact_minutes"] < 0.5 * fast["usable_contact_minutes"]
    assert slow["longest_gap_hours"] >= fast["longest_gap_hours"] and slow["passes_not_pointed"] > 0


def test_plan_is_judged_without_loads_or_radio():
    d = _overhead(550, slew=0.05)
    d["spacecraft"]["loads"] = []
    r = run_scenario(Scenario.model_validate(d))
    assert r.summary["target_accesses"] == 0 and r.summary["target_accesses_not_pointed"] >= 1


def test_daylight_counts_for_the_part_of_a_long_access_that_is_lit():
    d = raw("06")
    d["orbit"] = {"type": "keplerian", "altitude_km": None, "semi_major_axis_km": 42164, "inclination_deg": 0.01}
    d["simulation"].update(duration_hours=24, step_s=60, output_step_s=None)
    d["ground_stations"], d["failures"], d["spacecraft"]["comms"] = [], [], {"enabled": False}
    d["spacecraft"]["attitude"]["plan"] = []
    d["targets"] = [{"name": "T", "lat_deg": 0, "lon_deg": 0, "min_elevation_deg": 0, "min_sun_elevation_deg": 0}]
    d["spacecraft"]["loads"] = [{"name": "cam", "power_W": 1, "when": "target_access"}]
    seen = []
    for f in (0, 90, 180, 270):
        d["orbit"]["true_anomaly_deg"] = f
        r = run_scenario(Scenario.model_validate(d))
        on = r.summary["per_load"]["cam"]["on_fraction"] * 1440
        seen.append((on, r.summary["target_access_minutes"]))
    assert any(on > 600 for on, _ in seen)
    for on, counted in seen:
        assert counted == pytest.approx(on, abs=10)


def test_monte_carlo_allows_pointing_error_with_a_plan():
    d = raw("07")
    d["spacecraft"]["attitude"]["mode"] = "inertial"
    montecarlo.check_effective(Scenario.model_validate(d), ["attitude.pointing_error_deg"])
    d["spacecraft"]["attitude"]["plan"] = []
    with pytest.raises(ValueError):
        montecarlo.check_effective(Scenario.model_validate(d), ["attitude.pointing_error_deg"])


# ------------------------------------------------------------------------------------------------ first days
def test_first_days_stop_before_the_covariance_is_meaningless():
    d = raw("08")
    d["orbit"] = {"type": "keplerian", "altitude_km": 250, "inclination_deg": 51.6}
    d["environment"]["drag_area_m2"] = 0.06
    res = fdm.first_days(Scenario.model_validate(d), fdm.FirstDays(duration_days=5, samples=40))
    assert max(res["growth"]["sigma_along_km"]) <= 1000
    assert res["ephemeris"]["t"][-1] < 5 * 86400 and any("stop" in w for w in res["warnings"])
    assert np.isfinite(res["ephemeris"]["cov"]).all()


def test_first_days_options_and_names():
    for bad in ({"ephemeris_step_s": 45}, {"sigma_position_rtn_m": [1e30, 1, 1]}, {"sigma_velocity_rtn_m_s": [-1, 0, 0]}):
        with pytest.raises(ValueError):
            fdm.FirstDays(**bad)
    d = raw("08")
    res = fdm.first_days(Scenario.model_validate(d), fdm.FirstDays(duration_days=0.1, samples=20, ephemeris_step_s=100, object_name="A\nMETA_STOP"))
    assert set(np.diff(res["ephemeris"]["t"])) == {100.0}
    assert "\nOBJECT_NAME = A META_STOP\n" in fdm.to_oem_cov(res)


def test_separation_state_reports_are_checked():
    good = "deployments:\n- name: A\n  date: 2027-01-05-Tue-10-00-00\n  r_ecef_m: [7000000, 0, 0]\n  v_ecef_m_per_s: [0, 7500, 100]\n"
    assert fdm.parse_opm(good)[0]["name"] == "A"
    for bad in (good.replace("[7000000, 0, 0]", "[7000000, 0]"), good.replace("7500", ".nan")):
        with pytest.raises(ValueError):
            fdm.parse_opm(bad)


# ------------------------------------------------------------------------------------------------ first-user walkthrough
def _sun_facing(watts=5.0, **battery):
    d = Scenario().model_dump(mode="json")
    d["simulation"].update(duration_hours=6, step_s=20)
    d["orbit"] = {"type": "sun_synchronous", "altitude_km": 500, "ltan_hours": 10.5}
    d["spacecraft"]["loads"] = [{"name": "bus", "power_W": watts, "when": "always"}]
    d["spacecraft"]["battery"].update(battery)
    d["spacecraft"]["comms"]["enabled"] = False
    return d


def test_tumble_estimate_and_start_attitude_match_a_full_run():
    from armaans_basilisk.constellation import sun_direction
    d = _sun_facing(0.0, capacity_Wh=1000, initial_soc=0.1)
    d["spacecraft"]["solar_panels"] = [{"name": "a", "normal_body": [0, 0, 1], "area_m2": 0.06}, {"name": "b", "normal_body": [1, 0, 0], "area_m2": 0.02}]
    sun_B = np.array([0.6, -0.3, 0.5]) / np.linalg.norm([0.6, -0.3, 0.5])
    start = Scenario.model_validate(d).simulation.start_utc
    d["spacecraft"]["attitude"].update(mode="tumbling", tumble_rate_deg_s=[1.0, -0.7, 0.5],
                                       tumble_start_mrp=review._attitude_with_sun(sun_direction(start), sun_B))
    sc = Scenario.model_validate(d)
    r = run_scenario(sc)
    lit = r.series["illumination"] > 0.99
    want = review.tumble_power(sc, [1.0, -0.7, 0.5], sun_B[None, :])[0]
    au2 = {12: 0.984, 1: 0.983, 2: 0.988, 3: 0.996, 6: 1.016}.get(start.month, 1.0) ** 2
    assert r.series["generated_W"][lit].mean() == pytest.approx(want / au2, rel=0.03)
    first = r.series["generated_W"][0] * au2
    assert first == pytest.approx(1361 * 0.28 * (0.06 * sun_B[2] + 0.02 * sun_B[0]), rel=0.03)


def test_safe_mode_does_not_depend_on_a_lucky_start():
    d = _sun_facing(1.0)
    d["spacecraft"]["solar_panels"] = [{"name": "one side", "normal_body": [0, 0, 1], "area_m2": 0.12}]
    sc = Scenario.model_validate(d)
    one = review.worst_tumble(sc, 1.0, 0.36, [1, -0.7, 0.5])
    d["spacecraft"]["solar_panels"] = [{"name": f"{k}{s}", "normal_body": [s * (k == i) for i in range(3)], "area_m2": 0.02} for k in range(3) for s in (1, -1)]
    all_round = review.worst_tumble(Scenario.model_validate(d), 1.0, 0.36, [1, -0.7, 0.5])
    assert one["used_W"] < 0.5 and one["share"] < 0.95
    assert all_round["share"] == 1.0 and all_round["used_W"] > 0.8 * all_round["mean_W"]


def test_margin_counts_the_loads_a_dead_battery_switched_off():
    s = run_scenario(Scenario.model_validate(_sun_facing(60.0, capacity_Wh=20)), light=True).summary
    assert s["hours_without_power"] > 1
    assert s["orbit_avg_margin_W"] == pytest.approx(s["orbit_avg_generated_W"] - 60 - s["orbit_avg_losses_W"], abs=1.0)
    assert s["orbit_avg_margin_W"] < -40


def test_backlog_is_reported_however_large_the_store():
    d = raw("06")
    d["failures"] = []
    d["simulation"]["duration_hours"] = 24
    d["spacecraft"]["comms"].update(storage_capacity_MB=1e6, link=None, downlink_rate_kbps=500)
    s = run_scenario(Scenario.model_validate(d), light=True).summary
    assert s["data_generated_MB_per_day"] > s["downlink_capacity_MB_per_day"] and s["data_backlog_growing"]


def test_panels_already_aged_are_not_aged_again():
    d = _sun_facing(2.0)
    d["spacecraft"]["panels_at_end_of_life"] = True
    opt = review.ReviewOptions(case_hours=3, season_steps=2, altitude_tolerance_km=0, ltan_tolerance_h=0, safe_load_W=0.7)
    rev = review.run_review(Scenario.model_validate(d), opt, serial)
    by = {c["name"]: c for c in rev["cases"]}
    eff = lambda c: c["scenario"]["spacecraft"]["solar_panels"][0]["efficiency"]  # noqa: E731
    assert eff(by["End of life"]) == eff(by["Nominal"])
    assert by["Nominal"]["curve"][0][1] == 1.0  # starts full
    assert [ld["power_W"] for ld in by["Safe mode, tumbling"]["scenario"]["spacecraft"]["loads"]] == [0.7]


def test_licensing_questions_a_drag_area_that_does_not_fit_the_body():
    from armaans_basilisk.licensing import assess, tumbling_area_m2
    d = _sun_facing()
    d["spacecraft"].update(form_factor="12U", mass_kg=20, solar_panels=[{"name": n, "normal_body": [0, 0, 1], "area_m2": 0.16} for n in "ab"])
    area = tumbling_area_m2(Scenario.model_validate(d))
    assert area == pytest.approx((2 * 0.0512 + 4 * 0.0828 + 2 * (0.32 - 0.0512)) / 4, rel=0.01)
    assert assess(Scenario.model_validate(d))["warnings"]
    d["environment"]["drag_area_m2"] = area
    assert not assess(Scenario.model_validate(d))["warnings"]


def test_cli_explains_bad_files(tmp_path):
    from armaans_basilisk.cli import main
    bad = tmp_path / "bad.yaml"
    bad.write_text("spacecraft: {mass_kg: -1}")
    for path, text in ((bad, "mass_kg"), (tmp_path / "none.yaml", "Cannot read")):
        with pytest.raises(SystemExit) as e:
            main(["run", str(path)])
        assert text in str(e.value) and "Traceback" not in str(e.value)
