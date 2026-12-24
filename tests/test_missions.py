"""Link budget, lifetime, licensing, separation states and the first-days pack."""

import math
from datetime import datetime, timezone

import numpy as np
import pytest
import yaml

from armaans_basilisk import firstdays as fdm
from armaans_basilisk import geodesy, lifetime, link
from armaans_basilisk.licensing import assess
from armaans_basilisk.schema import RfLink, Scenario
from armaans_basilisk.server import EXAMPLES


def example(stem="06_eo_6u_imaging_downlink"):
    return yaml.safe_load((EXAMPLES / f"{stem}.yaml").read_text())


def status(assessment, key):
    return next(i["status"] for i in assessment["items"] if i["id"] == key)


def test_link_reproduces_published_neutron1_downlink():
    """AMSAT/IARU Annotated Link Model v2.5.5, NEUTRON-1: C/N0 58.8 dBHz, margin 9.3 dB (published to 0.1 dB)."""
    m = link.LinkModel(RfLink(
        frequency_MHz=435.3, tx_power_W=0.43, tx_line_loss_dB=0.7044, tx_gain_dBi=2.15, antenna_beamwidth_deg=None,
        tx_pointing_loss_dB=0.3, polarization_loss_dB=3.82, atmospheric_loss_dB=1.1, ionospheric_loss_dB=0.8, other_loss_dB=2.8,
        implementation_loss_dB=0, station_g_over_t_dBK=18.15 - 2.785 - link.db(376),
        modes=[{"rate_kbps": 9.6, "required_ebn0_dB": 9.6}]))
    cn0 = m.cn0(link.slant_range_m(400e3, 10), 10, None, None)
    assert abs(cn0 - 58.8) < 0.1 and abs(m.margin(cn0, m.modes[0]) - 9.3) < 0.1


def test_link_adaptive_modes_and_pattern():
    assert math.isclose(link.pattern_loss_db(40, 80), 3.0)  # half-power beamwidth: -3 dB at half of it
    m = link.LinkModel(RfLink(modes=[{"rate_kbps": r, "required_ebn0_dB": 4} for r in (100, 1000, 10000)],
                              protocol_efficiency=1))
    need = 4 + 1.5 + 3
    assert m.best_mode(need + 60.01)[0] == 1000 and m.best_mode(need + 49.99)[0] == 0


def test_pfd_mask_and_value():
    assert link.pfd_limit(2245, 5) == -154 and link.pfd_limit(2245, 15) == -149 and link.pfd_limit(8200, 60) == -140
    assert link.pfd_limit(435, 10) is None
    lk = RfLink(tx_power_W=1, tx_line_loss_dB=0, tx_gain_dBi=0, occupied_bandwidth_kHz=4)
    top = link.pfd_check(lk, 500)["rows"][-1]  # overhead: 0 dBW spread over a sphere of 500 km radius
    assert abs(top["pfd_dBW_m2_4kHz"] - (-10 * math.log10(4 * math.pi * 500e3**2))) < 0.01


def test_lifetime_reference_cases():
    """Independent quadrature on a fine NRLMSIS 2.1 grid (Satsheet's reference_python), 3U, 4 kg, 0.03 m2, Cd 2.2."""
    for alt, level, ref in ((400, "moderate", 0.61468), (500, "low", 21.6557), (500, "moderate", 3.56151), (500, "high", 1.21114)):
        got = lifetime.decay(lifetime.RE_KM + alt, 0, 4, 0.03, 2.2, level)["years"]
        assert abs(got / ref - 1) < 0.01


def test_licensing_verdicts():
    d = example()
    hi = assess(Scenario.model_validate({**d, "orbit": {"type": "sun_synchronous", "altitude_km": 900, "ltan_hours": 10}}))
    lo = assess(Scenario.model_validate({**d, "orbit": {"type": "sun_synchronous", "altitude_km": 380, "ltan_hours": 10}}))
    assert status(hi, "disposal_5yr") == "fail" and status(hi, "ss_altitude") == "fail"
    assert status(lo, "disposal_5yr") == "pass" and status(lo, "ss_lifetime") == "pass"
    assert status(lo, "mission_vs_decay") == "fail"
    # collision and casualty numbers are never invented
    assert all(status(lo, k) == "open" for k in ("das_large", "das_small", "das_casualty"))


POST = """# SpaceX OPM output for TEST Mission
header:
  generation_date: 2027-03-21-Sun-01-00-00
deployments:
- name: payload-a
  sequence_number: 1
  mission_time_s: +3600.00
  date: 2027-03-21-Sun-00-30-15
  r_ecef_m: [+1000000.000, -2000000.000, +6500000.000]
  v_ecef_m_per_s: [+6000.000, +4000.000, +500.000]
  ballistic_coef_kg_per_m2: +60.00
"""
PRE = """SpaceX OPM output (generated 2027-03-01-Mon-01-00-00):
UTC time of current state:           080:00:30:15.50
ECEF (X,Y,Z) Position (m):           +1000000.000, -2000000.000, +6500000.000
ECEF (X,Y,Z) Velocity* (m/s):        +6000.000, +4000.000, +500.000
"""


def test_separation_state_parsing():
    a = fdm.parse_opm(POST)[0]
    assert a["name"] == "payload-a" and a["epoch_utc"] == "2027-03-21T00:30:15+00:00" and a["position_m"][1] == -2e6
    b = fdm.parse_opm(PRE)[0]
    assert b["epoch_utc"] == "2027-03-21T00:30:15.500000+00:00" and b["velocity_m_s"] == [6000, 4000, 500]
    for bad in ("", "hello", POST.replace("r_ecef_m", "r_eci_m"), PRE.replace("(generated 2027", "(on 27")):
        with pytest.raises(ValueError):
            fdm.parse_opm(bad)


def test_state_vector_frames_round_trip():
    ep = datetime(2027, 3, 21, 6, tzinfo=timezone.utc)
    r, v = geodesy.ecef_state_to_eme2000(ep, [1e6, -2e6, 6.5e6], [6000, 4000, 500])
    R = geodesy.eme2000_to_ecef_matrix(ep)
    assert np.allclose(R @ R.T, np.eye(3), atol=1e-12)
    assert np.allclose(R @ r, [1e6, -2e6, 6.5e6], atol=1e-6)
    assert np.allclose(R @ v - np.cross([0, 0, geodesy.OMEGA_EARTH], R @ r), [6000, 4000, 500], atol=1e-9)


def test_gravity_is_gradient_of_potential():
    x, h = np.array([4.1e6, -3.3e6, 4.4e6]), 20.0

    def pot(p):
        q = np.linalg.norm(p)
        s, e = p[2] / q, fdm.RE / q
        return fdm.MU / q * (1 - fdm.J2 * e**2 * (3 * s * s - 1) / 2 - fdm.J3 * e**3 * (5 * s**3 - 3 * s) / 2
                             - fdm.J4 * e**4 * (35 * s**4 - 30 * s * s + 3) / 8)

    num = np.array([(pot(x + h * e) - pot(x - h * e)) / (2 * h) for e in np.eye(3)])
    got = fdm._accel(x[None], np.zeros((1, 3)), np.zeros(1), lifetime._log_rho_at(100))[0]
    assert np.max(np.abs(got - num)) / np.linalg.norm(num) < 1e-9


def test_first_days_growth_and_files():
    d = example()
    sc = Scenario.model_validate({**d, "failures": [], "targets": [], "spacecraft": {"mass_kg": 10}})
    fd = fdm.FirstDays(duration_days=0.5, samples=300, sigma_position_rtn_m=[100, 0, 0], sigma_velocity_rtn_m_s=[0, 0.1, 0],
                       sigma_drag=0)
    r = fdm.first_days(sc, fd)
    # Clohessy-Wiltshire secular drift: 3 (dv_T + n dr_R) t, with n the mean motion
    n, t = 2 * math.pi / 5736, 0.5 * 86400
    want = 3 * t * math.hypot(0.1, n * 100) / 1e3
    assert abs(r["growth"]["sigma_along_km"][-1] / want - 1) < 0.15  # 300 samples: 4 % sampling error, plus a periodic term
    oem, itc = fdm.to_oem_cov(r), fdm.to_modified_itc(r).splitlines()
    assert "REHEARSAL" in oem and oem.count("COV_REF_FRAME = RTN") == len(r["ephemeris"]["t"]) == 721
    assert itc[3] == "UVW" and (len(itc) - 4) == 4 * 721
    assert len(itc[4].split()) == 7 and all(len(x.split()) == 7 for x in itc[5:8])
    for block in oem.split("COVARIANCE_START")[1].split("EPOCH")[1:]:
        v = iter(float(q) for q in " ".join(block.split("\n")[2:8]).split())
        m = np.zeros((6, 6))
        for i in range(6):
            for j in range(i + 1):
                m[i, j] = m[j, i] = next(v)
        w = np.linalg.eigvalsh(m)
        assert w.min() > -1e-12 * w.max()  # services reject covariances that are not positive semi-definite


def test_new_endpoints():
    from fastapi.testclient import TestClient

    from armaans_basilisk.server import app

    c = TestClient(app, base_url="http://127.0.0.1:8765")
    assert c.post("/api/licensing", json=example()).json()["max_circular_altitude_km"]["weak"] > 300
    s = c.post("/api/separation_state", json={"text": POST}).json()[0]
    assert s["name"] == "payload-a"
    assert c.post("/api/separation_state", json={"text": "nope"}).status_code == 422
    assert c.post("/api/firstdays", json={"scenario": example(), "options": {"samples": 5}}).status_code == 422


# ------------------------------------------------------------------------------------------------- design review
def _serial(cases, on_done):
    from armaans_basilisk.review import run_variant

    out = []
    for c in cases:
        out.append(run_variant(c))
        on_done()
    return out


def test_review_finds_the_limiting_case_and_judges_it():
    from armaans_basilisk import review

    d = example("02_6u_nadir_body_panels")
    sc = Scenario.model_validate(d)
    opt = review.ReviewOptions(case_hours=6, season_steps=2)
    seen = []
    rev = review.run_review(sc, opt, _serial, progress=lambda i, n: seen.append((i, n)))
    names = [c["name"] for c in rev["cases"]]
    assert names[0] == "Nominal" and "End of life" in names and "Safe mode, tumbling" in names and seen[-1][0] == len(names)
    by = {c["name"]: c for c in rev["cases"]}
    worst = by[rev["worst_environment"]]
    assert by["End of life"]["metrics"]["orbit_avg_generated_W"] == pytest.approx(0.85 * worst["metrics"]["orbit_avg_generated_W"], rel=1e-3)
    assert not rev["cases"][rev["limiting_case"]]["ok"] or rev["stats"]["passed"] == len(names)
    # a case can be re-run on its own from what the review stored
    Scenario.model_validate(by["End of life"]["scenario"])
    page = review.to_html(rev, sc, [], {"basilisk_version": "x", "run_utc": "2027-01-01"})
    assert page.count("<tr class=") == len(names) and "<script" not in page


def test_review_safe_mode_needs_real_recovery():
    from armaans_basilisk import review

    d = example("04_tumbling_safe_mode")
    sc = Scenario.model_validate(d)
    ok = {"group": "safe mode", "metrics": {"min_soc": 0.28, "final_soc": 0.6, "hours_without_power": 0.0, "orbit_avg_margin_W": 0.4}}
    assert review.judge(ok, sc, review.ReviewOptions())[0]["ok"]
    ok["metrics"]["final_soc"] = 0.2
    assert not review.judge(ok, sc, review.ReviewOptions())[0]["ok"]


def test_cli_writes_files(tmp_path):
    from armaans_basilisk.cli import main

    d = example("02_6u_nadir_body_panels")
    d["simulation"]["duration_hours"] = 0.5
    (tmp_path / "s.yaml").write_text(yaml.safe_dump(d))
    main(["run", str(tmp_path / "s.yaml"), "--csv", str(tmp_path / "o.csv")])
    assert (tmp_path / "o.csv").read_text().startswith("utc,t_s,")
    main(["firstdays", str(tmp_path / "s.yaml"), "--days", "0.2", "--out", str(tmp_path)])
    assert (tmp_path / "first_days.oem").read_text().startswith("CCSDS_OEM_VERS")


def test_cli_stations_and_constellation(tmp_path, capsys):
    from armaans_basilisk.cli import main
    from armaans_basilisk.server import EXAMPLES

    ex = str(EXAMPLES / "07_6u_sun_pointing_with_turns.yaml")
    (tmp_path / "c.csv").write_text("name, lat_deg,lon_deg,alt_m,price_per_minute\nBoulder,40,-105.3,1655,5\nSvalbard,78.2,15.4,,12\n", encoding="utf-8-sig")
    main(["stations", ex, "--candidates", str(tmp_path / "c.csv"), "--days", "1"])
    out = capsys.readouterr().out
    assert "of 3 sets" in out and "Boulder + Svalbard" in out
    main(["constellation", ex, "--max-planes", "1", "--max-per-plane", "2"])
    assert "1 plane(s) x 2:   2 satellites" in capsys.readouterr().out
    (tmp_path / "bad.csv").write_text("name,lat_deg\nX,95\n")
    with pytest.raises(SystemExit):
        main(["stations", ex, "--candidates", str(tmp_path / "bad.csv")])


# ----------------------------------------------------------------------------------------------- pointing plan
def _turning_scenario(**attitude):
    import yaml

    from armaans_basilisk.server import EXAMPLES

    d = yaml.safe_load((EXAMPLES / "07_6u_sun_pointing_with_turns.yaml").read_text())
    d["simulation"]["duration_hours"] = 9
    for t in d["targets"]:
        t["min_sun_elevation_deg"] = None
    d["spacecraft"]["attitude"].update(attitude)
    return d


def test_pointing_plan_aims_on_time_and_within_the_slew_limit():
    """Aim is checked against WGS84 site positions and the recorded attitude, not the plan's own log."""
    from armaans_basilisk.engine import mrp_to_dcm, run_scenario
    from armaans_basilisk.geodesy import geodetic_to_ecef

    sc = Scenario.model_validate(_turning_scenario())
    r = run_scenario(sc)
    S, t = r.series, r.t
    q = S["q_body_to_ecef_xyzw"]
    v, w = q[:, :3], q[:, 3:]
    b = np.array([0.0, 0.0, -1.0])
    axis_E = b + 2 * np.cross(v, np.cross(v, b) + w * b)
    sites = {p.name: geodetic_to_ecef(p.lat_deg, p.lon_deg, p.alt_m) for p in [*sc.targets, *sc.ground_stations]}
    checked = 0
    for p in [p for p in r.passes if p["kind"] == "target" and p["duration_s"] > 40]:
        sel = (t > p["aos_s"]) & (t < p["los_s"])
        los = sites[p["station"]] - S["r_ecef_m"][sel]
        cos = np.sum(axis_E[sel] * los, axis=1) / np.linalg.norm(los, axis=1)
        assert np.degrees(np.arccos(np.clip(cos, -1, 1))).max() < 0.3, p
        assert p["aimed_s"] >= p["duration_s"] - 11
        checked += 1
    assert checked >= 3
    C = mrp_to_dcm(S["sigma_BN"])
    turn = np.degrees(np.arccos(np.clip((np.einsum("nij,nij->n", C[2:], C[1:-1]) - 1) / 2, -1, 1))) / np.diff(t)[1:]
    assert turn.max() < 1.01
    base = (S["plan_activity"] == 0) & (S["plan_turning"] == 0) & (t > 20)
    assert S["pointing_axis_sun_angle_deg"][base].max() < 0.1
    # the camera draws power only while it is on target (one step of lag each side)
    cam_min = float(np.trapezoid(S["load:camera_W"], t)) / 18 / 60
    assert abs(cam_min - r.summary["target_access_minutes"]) < 0.4


def test_slow_turns_miss_targets_and_plans_are_checked():
    from armaans_basilisk.engine import run_scenario

    fast = run_scenario(Scenario.model_validate(_turning_scenario()), light=True).summary
    slow = run_scenario(Scenario.model_validate(_turning_scenario(slew_rate_deg_s=0.1)), light=True).summary
    assert slow["target_access_minutes"] < 0.6 * fast["target_access_minutes"]
    assert slow["mean_link_rate_kbps"] < fast["mean_link_rate_kbps"]
    for bad in ({"mode": "tumbling"}, {"plan": [{"when": "ground_pass"}, {"when": "ground_pass"}]}):
        with pytest.raises(ValueError):
            Scenario.model_validate(_turning_scenario(**bad))


def test_wheels_follow_the_plan_with_suitable_gains():
    from armaans_basilisk.engine import run_scenario

    d = _turning_scenario(control="reaction_wheels", control_gain_K=0.012, control_gain_P=0.039, wheel_max_torque_Nm=0.005,
                          wheel_max_momentum_Nms=0.1)
    d["simulation"].update(duration_hours=2.1, step_s=0.5)
    s = run_scenario(Scenario.model_validate(d), light=True).summary
    assert s["plan_pointing_error_deg_p95"] < 2.5


# ----------------------------------------------------------------------------------------------- ground network
def _candidates():
    return [dict(name="Svalbard", lat_deg=78.23, lon_deg=15.39, alt_m=450, min_elevation_deg=5, price_per_minute=12),
            dict(name="Fairbanks", lat_deg=64.86, lon_deg=-147.85, alt_m=150, min_elevation_deg=5, price_per_minute=10),
            dict(name="Boulder", lat_deg=40.015, lon_deg=-105.2705, alt_m=1655, min_elevation_deg=10, price_per_minute=5, price_per_month=100)]


def test_network_planner_agrees_with_the_full_simulation():
    from armaans_basilisk.engine import run_scenario
    from armaans_basilisk.network import NetworkOptions, plan_network

    d = example("07_6u_sun_pointing_with_turns")
    sc = Scenario.model_validate(d)
    r = plan_network(sc, NetworkOptions(candidates=_candidates(), days=1, skip_below=0))
    assert r["tried"] == 7 and len(r["best_by_size"]) == 3
    three = r["best_by_size"][2]
    full = run_scenario(sc, light=True).summary  # the example uses these three stations and lasts one day
    assert abs(three["MB_per_day"] / full["data_downlinked_MB"] - 1) < 0.01
    assert abs(three["room_MB_per_day"] / full["downlink_capacity_MB_per_day"] - 1) < 0.03  # the quick estimate leaves out turn time
    assert -0.02 < three["longest_gap_h"] - full["longest_gap_hours"] < 0.5  # contacts made, not just possible
    # one more station never carries less
    room = {tuple(x["stations"]): x["room_MB_per_day"] for x in r["results"]}
    assert room[("Svalbard", "Fairbanks", "Boulder")] >= room[("Svalbard", "Fairbanks")] > room[("Svalbard",)]


def test_network_costs_and_limits():
    from armaans_basilisk.network import MONTH_DAYS, NetworkOptions, plan_network

    d = example("06_eo_6u_imaging_downlink")
    d["spacecraft"]["comms"]["downlink_rate_kbps"] = 20000
    one = [{**_candidates()[2], "price_per_pass": 3}]
    r = plan_network(Scenario.model_validate(d), NetworkOptions(candidates=one, days=2, max_stations=1))["results"][0]
    want = (r["billed_min_per_day"] * 5 + r["contacts_per_day"] * 3) * MONTH_DAYS + 100
    assert abs(r["cost_per_month"] - want) < 0.02 * want
    with pytest.raises(ValueError, match="combinations"):
        plan_network(Scenario.model_validate(d), NetworkOptions(max_stations=5, candidates=[{**one[0], "name": str(i)} for i in range(25)]))
    d["spacecraft"]["comms"]["enabled"] = False
    with pytest.raises(ValueError, match="downlink"):
        plan_network(Scenario.model_validate(d), NetworkOptions(candidates=one))


# ------------------------------------------------------------------------------------------------ constellation
def test_single_satellite_revisit_matches_the_simulation():
    """One satellite: same accesses and gaps as the full Basilisk run, with elevation and daylight limits."""
    from armaans_basilisk.constellation import ConstellationOptions, size_constellation
    from armaans_basilisk.engine import run_scenario

    d = example("07_6u_sun_pointing_with_turns")
    d["simulation"]["duration_hours"] = 72
    d["spacecraft"]["attitude"]["plan"] = []
    d["spacecraft"]["comms"] = {"enabled": False}
    for i, tg in enumerate(d["targets"]):
        tg["min_elevation_deg"] = 25
        tg["min_sun_elevation_deg"] = 15 if i % 2 else None
    sc = Scenario.model_validate(d)
    full = run_scenario(sc, light=True).summary["target_revisit"]
    one = size_constellation(sc, ConstellationOptions(max_planes=1, max_per_plane=1, days=3))["layouts"][0]["targets"]
    assert sum(r["accesses"] for r in one) > 15
    for r in one:
        f = full[r["target"]]
        # the model covers a few minutes beyond the run, so an access at the very end may differ
        assert abs(r["accesses"] - f["accesses"]) <= 1 and abs(r["longest_gap_h"] - f["longest_gap_hours"]) < 0.15, (r, f)


def test_more_satellites_never_wait_longer():
    from armaans_basilisk.constellation import ConstellationOptions, size_constellation

    sc = Scenario.model_validate(example("07_6u_sun_pointing_with_turns"))
    r = size_constellation(sc, ConstellationOptions(max_planes=2, max_per_plane=4, max_gap_h=30))
    by = {(x["planes"], x["per_plane"]): x for x in r["layouts"]}
    assert len(by) == 8 and by[1, 4]["longest_gap_h"] <= by[1, 2]["longest_gap_h"] <= by[1, 1]["longest_gap_h"]  # nested layouts
    assert by[1, 4]["average_wait_h"] < by[1, 2]["average_wait_h"] < by[1, 1]["average_wait_h"]
    assert r["pick"]["satellites"] == min(x["satellites"] for x in r["layouts"] if x["longest_gap_h"] <= 30)
    with pytest.raises(ValueError, match="target"):
        size_constellation(Scenario.model_validate(example("01_pulse_a_like_3u_sso")), ConstellationOptions())
