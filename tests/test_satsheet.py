"""Satsheet import. The expected budgets below were produced by Satsheet's own engine from the same project files."""

import copy
import json
import math
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from armaans_basilisk.engine import run_scenario
from armaans_basilisk.satsheet import _KG, _NONE, _Parser, to_scenario
from armaans_basilisk.schema import Scenario
from armaans_basilisk.server import app

DATA = Path(__file__).parent / "data"


def project(n):
    return json.loads((DATA / f"satsheet_{n}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("n, mass, generation, powers, bits", [
    ("3u", 3.6618, 19.210612, {"safe": 2.5872, "nominal": 3.5532, "payload": 10.8252, "downlink": 7.9752},
     {"safe": 50, "nominal": 80, "payload": 230}),
    ("6u", 11.4396, 43.943630, {"safe": 9.198, "nominal": 14.862, "imaging": 35.616}, {"nominal": 450, "imaging": 60001050}),
])
def test_budgets_match_satsheet(n, mass, generation, powers, bits):
    b = to_scenario(project(n))["budget"]
    assert b["mass_kg"] == pytest.approx(mass, rel=1e-9)
    assert b["sunlit_generation_W"] == pytest.approx(generation, rel=1e-6)
    for k, v in powers.items():
        assert b["mode_power_W"][k] == pytest.approx(v, rel=1e-6), k
    for k, v in bits.items():
        assert b["mode_data_kbps"][k] * 1e3 == pytest.approx(v, rel=1e-9), k


def test_simulation_agrees_with_satsheet_orbit_averages():
    """Same assumptions in, so the same averages out: Satsheet gives 6.147 W load, 39.2 min of contact and 1.415 MB per day."""
    d = to_scenario(project("3u"))["scenario"]
    d["simulation"]["duration_hours"] = 48
    m = run_scenario(Scenario.model_validate(d)).summary
    assert m["orbit_avg_consumed_W"] == pytest.approx(6.147, rel=0.02)
    assert m["contact_minutes_total"] / 2 == pytest.approx(39.24, rel=0.05)
    assert m["data_generated_MB_per_day"] == pytest.approx(1.415, rel=0.02)
    # Satsheet uses 1361 W/m2; the Sun is closer in January
    assert m["orbit_avg_generated_W"] == pytest.approx(11.951 * 1.034, rel=0.01)


def test_formulas():
    look = {"m": (3.0, _KG)}
    ev = lambda t: _Parser(t, lambda n: look[n]).run()  # noqa: E731
    assert ev("310 g") == (pytest.approx(0.31), _KG)
    assert ev("1361 W/m^2 * 2 m ^ 2 / 1 W")[0] == pytest.approx(2722)
    assert ev("9.6 kbit/s * 10 min / 1 kB")[0] == pytest.approx(720)
    assert ev("-2^2")[0] == -4
    assert ev("2.75 %") == (pytest.approx(0.0275), _NONE)
    assert ev("if(2 < 3, max(1, 4), 9) + undb(3 dB)")[0] == pytest.approx(4 + 10**0.3)
    assert ev("sin(30 deg)")[0] == pytest.approx(0.5)
    assert ev("1 U / 1 L")[0] == pytest.approx(1.135)
    for bad in ("1 kg + 1 W", "2 *", "1 / 0", "foo(2)", "(1", "1 2", "", "(" * 200 + "1", "__import__(1)"):
        with pytest.raises(ValueError):
            ev(bad)


def test_bad_projects_are_refused_with_a_reason():
    c = TestClient(app, base_url="http://127.0.0.1")
    post = lambda p: c.post("/api/import", content=json.dumps(p), headers={"content-type": "text/plain"})  # noqa: E731
    good = post(project("6u"))
    assert good.status_code == 200 and good.json()["source"] == "Satsheet" and good.json()["notes"]
    cases = []
    p = project("3u"); p["parameters"] += [{"id": "a", "slug": "aa", "name": "a", "expr": "bb"}, {"id": "b", "slug": "bb", "name": "b", "expr": "aa"}]  # noqa: E702
    p["power"]["batteryCapacityWh"] = "aa * 1 Wh"
    cases.append((p, "depends on itself"))
    p = project("3u"); p["components"] = p["components"][:1]  # noqa: E702
    cases.append((p, "no mass"))
    p = project("3u"); p["schemaVersion"] = 9  # noqa: E702
    cases.append((p, "version 1"))
    p = project("3u"); del p["orbit"]["elements"]["altitudeKm"]  # noqa: E702
    cases.append((p, "complete Satsheet"))
    p = project("3u"); p["power"]["batteryCapacityWh"] = "38 kg"  # noqa: E702
    cases.append((p, "attery"))
    p = project("3u"); p["power"]["sunlitGenerationW"], p["power"]["arrayMode"] = "power.avg_load", "direct"  # noqa: E702
    cases.append((p, "only Satsheet"))
    for bad, words in cases:
        r = post(bad)
        assert r.status_code == 422 and words in r.text, (words, r.text[:300])


def test_modes_become_loads():
    p = project("3u")
    assert [(ld["name"], ld["when"]) for ld in to_scenario(p)["scenario"]["spacecraft"]["loads"]] == [
        ("base load", "always"), ("eclipse load", "eclipse")]
    q = copy.deepcopy(p)
    for m in q["modes"]:
        if m["slug"] == "payload":
            m["duty"] = {"kind": "fraction", "value": 25}
    base = next(ld for ld in to_scenario(q)["scenario"]["spacecraft"]["loads"] if ld["when"] == "always")
    assert base["power_W"] == pytest.approx(3.5532 + 0.25 * (10.8252 - 3.5532), rel=1e-6)
    s = to_scenario(project("6u"))["scenario"]
    assert any(ld["when"] == "target_access" for ld in s["spacecraft"]["loads"])
    # 30 deg off nadir at 550 km: elevation from the law of sines
    assert s["targets"][0]["min_elevation_deg"] == pytest.approx(math.degrees(math.acos((6378.1366 + 550) / 6378.1366 * 0.5)), abs=0.01)


def test_orbit_from_omm():
    p = project("3u")
    p["orbit"].update(source="omm", omm={
        "OBJECT_NAME": "ISS (ZARYA)", "OBJECT_ID": "1998-067A", "EPOCH": "2026-12-01T12:00:00.000000", "MEAN_MOTION": 15.49,
        "ECCENTRICITY": 0.0005, "INCLINATION": 51.64, "RA_OF_ASC_NODE": 100.0, "ARG_OF_PERICENTER": 50.0, "MEAN_ANOMALY": 10.0,
        "EPHEMERIS_TYPE": 0, "CLASSIFICATION_TYPE": "U", "NORAD_CAT_ID": 25544, "ELEMENT_SET_NO": 999, "REV_AT_EPOCH": 1000,
        "BSTAR": 0.0001, "MEAN_MOTION_DOT": 0.0001, "MEAN_MOTION_DDOT": 0})
    o = to_scenario(p)["scenario"]["orbit"]
    assert o["type"] == "tle" and o["line1"].startswith("1 25544") and " 51.6400 " in o["line2"]


def test_time_per_orbit_uses_the_real_period_of_a_tle_or_omm_orbit():
    p = project("3u")
    p["orbit"] = {"source": "omm", "analysis": p["orbit"]["analysis"], "omm": {
        "OBJECT_NAME": "X", "OBJECT_ID": "2020-001A", "EPOCH": "2026-12-01T12:00:00.000000", "MEAN_MOTION": 2.0056, "ECCENTRICITY": 0.7,
        "INCLINATION": 63.4, "RA_OF_ASC_NODE": 1.0, "ARG_OF_PERICENTER": 270.0, "MEAN_ANOMALY": 10.0, "NORAD_CAT_ID": 1, "BSTAR": 0,
        "MEAN_MOTION_DOT": 0, "MEAN_MOTION_DDOT": 0}}
    next(m for m in p["modes"] if m["slug"] == "payload")["duty"] = {"kind": "minutesPerOrbit", "value": 30}
    base = to_scenario(p)["scenario"]["spacecraft"]["loads"][0]["power_W"]
    assert base == pytest.approx(3.5532 + 30 / (1440 / 2.0056) * (10.8252 - 3.5532), rel=1e-3)


def test_data_made_during_contacts_is_kept():
    p = project("3u")
    down = next(m["id"] for m in p["modes"] if m["slug"] == "downlink")
    comp = next(c for c in p["components"] if c["values"].get("power", {}).get("byMode"))
    comp["values"]["data_rate"] = {"byMode": {down: "2000 bit/s"}}
    loads = to_scenario(p)["scenario"]["spacecraft"]["loads"]
    assert any(ld["when"] == "ground_pass" and ld["data_rate_kbps"] > 1.5 for ld in loads)


def test_efficiencies_without_a_percent_sign_are_refused():
    for key, v in (("daylightPathEfficiency", "80"), ("maxDodPct", "30"), ("eclipsePathEfficiency", "0")):
        p = project("3u")
        p["power"][key] = v
        with pytest.raises(ValueError, match="% sign"):
            to_scenario(p)
    p = project("3u")
    p["power"].update(eclipsePathEfficiency="0.9", daylightPathEfficiency="0.85")
    r = to_scenario(p)
    assert any("85%" in n["text"] and "90%" in n["text"] for n in r["notes"] if n["kind"] == "changed")


def test_hostile_or_broken_files_fail_quickly():
    import time
    t = time.time()
    for expr in ("round(1.5, 999999999) * 1 Wh", "0^-1 * 1 Wh", "0^(0-1)*1 Wh", "round(2.5,-400)*1 Wh", "abs((0-8)^0.5) * 1 Wh", "9^99^99 * 1 Wh"):
        p = project("3u")
        p["power"]["batteryCapacityWh"] = expr
        try:
            to_scenario(p)
        except ValueError:
            pass
    p = project("3u")
    root = next(c for c in p["components"] if c["parentId"] is None)
    for i in range(60):
        ref = f"x{i - 1}.mass.own/2 + x{i - 1}.mass.own/2" if i else "1 g"
        p["components"].append({"id": f"x{i}", "parentId": root["id"], "name": f"x{i}", "slug": f"x{i}", "quantity": 1, "maturity": "cots",
                                "sort": 0, "values": {"mass": {"expr": ref}}})
    assert to_scenario(p)["budget"]["mass_kg"] > 3.66
    assert time.time() - t < 3
    p = project("3u")
    next(c for c in p["components"] if c["slug"] == "obc")["parentId"] = "nowhere"
    with pytest.raises(ValueError, match="not connected"):
        to_scenario(p)
