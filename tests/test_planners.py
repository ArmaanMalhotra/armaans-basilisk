"""Station planner and constellation sizing: cases where a simpler method gave a wrong answer, checked against full runs."""

import numpy as np
import pytest

from armaans_basilisk.constellation import _intervals, _score
from armaans_basilisk.engine import run_scenario
from armaans_basilisk.network import NetworkOptions, plan_network
from armaans_basilisk.schema import Scenario

SVALBARD = dict(name="Svalbard", lat_deg=78.23, lon_deg=15.4, min_elevation_deg=5)
CHICAGO = dict(name="Chicago", lat_deg=41.8, lon_deg=-87.6)
SINGAPORE = dict(name="Singapore", lat_deg=1.35, lon_deg=103.8)
LINK = dict(frequency_MHz=8200, tx_power_W=2, tx_gain_dBi=12, antenna_beamwidth_deg=40, station_g_over_t_dBK=20, antenna_axis_body=[0, 0, 1],
            modes=[dict(rate_kbps=1000, required_ebn0_dB=2), dict(rate_kbps=5000, required_ebn0_dB=4), dict(rate_kbps=20000, required_ebn0_dB=6)])
AIM = dict(when="ground_pass", axis_body=[0, 0, 1])


def craft(kbps=200, comms=None, plan=(), orbit=None, slew=None, panel=1.0, battery=500, **extra):
    att = dict(mode="nadir_pointing", plan=list(plan), **({"slew_rate_deg_s": slew} if slew else {}))
    return dict(simulation=dict(duration_hours=24, step_s=20), orbit=orbit or dict(type="sun_synchronous", altitude_km=550),
                spacecraft=dict(attitude=att, solar_panels=[dict(area_m2=panel)], battery=dict(capacity_Wh=battery, initial_soc=0.5),
                                loads=[dict(name="cam", power_W=2, when="sunlight", data_rate_kbps=kbps)],
                                comms={**dict(enabled=True, downlink_rate_kbps=5000, storage_capacity_MB=100000), **(comms or {})}),
                ground_stations=[SVALBARD], **extra)


def both(d, station=SVALBARD, days=1, **opt):
    """The plan for one station, and the full simulation with that station."""
    r = plan_network(Scenario.model_validate(d), NetworkOptions(candidates=[station], days=days, **{"skip_below": 0, **opt}))
    d["ground_stations"], d["simulation"]["duration_hours"] = [station], 24 * days
    return r["results"][0], run_scenario(Scenario.model_validate(d), light=True).summary, r


def test_antenna_on_the_wrong_side_is_noticed():
    plan, full, r = both(craft(comms=dict(link={**LINK, "antenna_axis_body": [0, 0, -1]}), plan=[AIM]))
    assert not plan["meets"] and plan["delivered"] < 0.3
    assert plan["room_MB_per_day"] == pytest.approx(full["downlink_capacity_MB_per_day"], rel=0.05)
    assert any("away from its antenna" in n for n in r["notes"])


def test_contacts_give_way_to_images_when_the_plan_says_so():
    targets = [dict(name="A", lat_deg=74, lon_deg=20, min_elevation_deg=5)]
    img = dict(when="target_access", axis_body=[0, 0, 1])
    first, full, _ = both(craft(comms=dict(link=LINK), plan=[img, AIM], targets=targets))
    after, _, _ = both(craft(comms=dict(link=LINK), plan=[AIM, img], targets=targets))
    assert first["room_MB_per_day"] < 0.9 * after["room_MB_per_day"]
    assert first["room_MB_per_day"] == pytest.approx(full["downlink_capacity_MB_per_day"], rel=0.06)


def test_a_satellite_always_in_view_is_not_skipped():
    geo = dict(type="keplerian", semi_major_axis_km=42164, inclination_deg=0, raan_deg=0, true_anomaly_deg=270)
    plan, full, _ = both(craft(orbit=geo), SINGAPORE, skip_below=0.2)
    assert full["downlink_fraction"] > 0.98 and plan["meets"] and plan["age_p90_h"] < 1.5


def test_antenna_minutes_include_acquisition():
    fast, _, _ = both(craft())
    slow, _, _ = both(craft(comms=dict(acquisition_s=120)))
    assert slow["billed_min_per_day"] > fast["billed_min_per_day"] + 1.5 * slow["contacts_per_day"]


def test_contacts_are_booked_to_keep_the_gap_you_asked_for():
    plan, _, _ = both(craft(kbps=5), skip_below=0.5, max_gap_h=6)
    loose, _, _ = both(craft(kbps=5), skip_below=0.5)
    assert plan["longest_gap_h"] <= 6 < loose["longest_gap_h"] and plan["meets"]


def test_data_age_with_a_full_store_matches_the_simulation():
    plan, full, _ = both(craft(kbps=600, comms=dict(storage_capacity_MB=300)), CHICAGO, days=3, min_delivered=0.1)
    assert plan["lost_MB_per_day"] == pytest.approx(full["data_lost_MB"] / 3, rel=0.02) and plan["lost_MB_per_day"] > 500
    assert plan["age_p50_h"] == pytest.approx(full["data_latency_hours_p50"], abs=0.5)


def test_sets_that_fail_in_the_full_simulation_are_not_recommended():
    weak = craft(comms=dict(min_soc=0.5), panel=0.008, battery=10)
    plan, full, r = both(weak)
    assert full["downlink_fraction"] < 0.5 and plan["misses"] == ["full simulation"] and r["meeting"] == 0
    # more sets than are simulated: none may keep a pass it did not earn
    many = [{**SVALBARD, "name": f"S{i}", "lat_deg": 78 - i} for i in range(5)]
    r = plan_network(Scenario.model_validate(weak), NetworkOptions(candidates=many, days=1, max_stations=1))
    assert r["meeting"] == 0 and {m for x in r["results"] for m in x["misses"]} == {"full simulation", "not simulated"}


def test_waiting_time_counts_only_the_time_out_of_view():
    h = 3600.0
    r = _score("T", np.array([[10 * h, 14 * h], [1 * h, 5 * h], [4 * h, 6 * h]]), 24 * h)  # overlapping accesses merge
    assert r["longest_gap_h"] == 10 and r["average_gap_h"] == 4
    assert r["average_wait_h"] == pytest.approx((1 + 16 + 100) / 48, abs=0.01)
    t = np.arange(0, 100, 10.0)
    f = np.where((t >= 20) & (t <= 70), 1.0, -1.0)
    assert np.allclose(_intervals(t, f, t >= 0), [[15, 75]])
    assert np.allclose(_intervals(t, f, t >= 60), [[55, 75]])  # only the end of the access is in daylight, and it still counts
