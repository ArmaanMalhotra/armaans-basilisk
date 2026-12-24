"""Ground-network planner: which stations are worth paying for?

One Basilisk run gives the orbit, the attitude and the data the payload makes. Every set of candidate stations (up to
a size you choose) is then tried against that same mission: which passes it offers, what the link carries in each one,
how the storage fills and empties, how old the data is when it lands, and what the antenna time costs at your prices.

Contacts are booked the way a careful operator would: skip one the waiting data would barely use, unless it has been a
while since the last. One station is used at a time, the fastest in view, until the pass ends or the storage is empty.

The cheapest sets are then simulated in full, with turn time, transmitter power and the battery, until one holds up.
"""

from __future__ import annotations

import itertools
import math
from typing import Optional

import numpy as np
from pydantic import Field

from .engine import data_latency_hours, mrp_to_dcm, run_scenario
from .geodesy import geodetic_to_ecef
from .link import LinkModel
from .schema import GroundStation, Scenario, _Model

MONTH_DAYS = 365.25 / 12
MAX_SETS = 2500
GRACE_H = 12.0
LONG_PASS_S = 900.0  # a contact longer than this (high orbits) is booked in pieces, so it counts as this long when deciding to skip
CHECKED = 3  # sets simulated in full before one is recommended


class Candidate(GroundStation):
    price_per_minute: float = Field(0.0, ge=0, description="Antenna time, billed per started minute of each contact.")
    price_per_pass: float = Field(0.0, ge=0)
    price_per_month: float = Field(0.0, ge=0, description="Fixed fee if this station is used at all.")


class NetworkOptions(_Model):
    candidates: list[Candidate] = Field(..., min_length=1, max_length=30)
    max_stations: int = Field(3, ge=1, le=5, description="Largest set to try.")
    days: float = Field(3.0, ge=1, le=14, description="Length of the mission sample.")
    min_delivered: float = Field(0.99, gt=0, le=1, description="Share of the data that must reach the ground.")
    spare: float = Field(0.1, ge=0, le=5, description="Contact capacity needed beyond the data made: 0.1 = 10 % more.")
    max_age_p90_h: Optional[float] = Field(None, gt=0, description="90 % of the data must land within this many hours.")
    skip_below: float = Field(0.2, ge=0, le=1, description="Skip a contact if the waiting data would use less than this share of it.")
    contact_every_h: float = Field(12.0, gt=0, description="Never skip when the last contact was longer ago than this.")
    max_gap_h: Optional[float] = Field(None, gt=0, description="Longest time without a contact. Contacts are booked to keep this even "
                                       "when little data is waiting.")


def plan_network(sc: Scenario, opt: NetworkOptions) -> dict:
    c = sc.spacecraft.comms
    if not c.enabled:
        raise ValueError("Turn on data storage and downlink for this spacecraft first")
    names = [g.name for g in opt.candidates]
    if len(set(names)) != len(names):
        raise ValueError("Candidate station names must be unique")
    n = len(names)
    size = min(opt.max_stations, n)
    sets = sum(math.comb(n, k) for k in range(1, size + 1))
    if sets > MAX_SETS:
        raise ValueError(f"{sets} combinations is too many (limit {MAX_SETS}). Use fewer candidates or smaller sets.")

    # ---- one mission run, without contacts: they depend on the set being tried
    d = sc.model_dump(mode="json")
    att = d["spacecraft"]["attitude"]
    rule = next((r for r in att["plan"] if r["when"] == "ground_pass"), None)
    turns, aimed = rule is not None, rule["axis_body"] if rule else None
    # images come before contacts if their rule ranks first, or if contacts are just what the base attitude does
    images_first = bool(att["plan"]) and (rule is None or att["plan"][0]["when"] == "target_access")
    notes = []
    if d["failures"]:
        notes.append("The scenario's injected failures are left out: this plans for normal operations.")
    if att["mode"] == "ground_station_tracking":
        aimed = aimed or att["pointing_axis_body"]
        att.update(mode="nadir_pointing", target_station=None)
        turns = True
        notes.append("The satellite is taken to track whichever station it is using.")
    if att["control"] == "reaction_wheels":
        att["control"] = "ideal"
        d["simulation"]["step_s"] = 10.0
        notes.append("Pointing is ideal here; reaction wheels are not modelled.")
    att["plan"] = [r for r in att["plan"] if r["when"] != "ground_pass"]
    d["ground_stations"], d["failures"], d["spacecraft"]["comms"]["stations"] = [], [], None
    d["simulation"].update(duration_hours=opt.days * 24, step_s=max(5.0, min(20.0, d["simulation"]["step_s"])), output_step_s=None)
    if any(ld["when"] == "ground_pass" for ld in d["spacecraft"]["loads"]):
        notes.append("Loads that run during passes are left off, so any data they make is not counted.")
    run = run_scenario(Scenario.model_validate(d))
    S, t = run.series, run.t
    if S["data_generated_MB"][-1] + c.initial_storage_MB <= 0:
        raise ValueError("This spacecraft makes no data, so there is nothing to downlink")
    dt = np.diff(t, prepend=t[0])

    # ---- what each station offers at every sample
    link = LinkModel(c.link) if c.link else None
    fixed_off = 0.0  # angle between the axis the plan aims and the antenna: zero only if they are the same axis
    if link and turns:
        a, b = np.asarray(aimed, float), np.asarray(c.link.antenna_axis_body, float)
        fixed_off = math.degrees(math.acos(max(-1.0, min(1.0, float(a @ b) / float(np.linalg.norm(a) * np.linalg.norm(b))))))
        if fixed_off > 1:
            notes.append(f"The satellite aims an axis {fixed_off:.0f} deg away from its antenna during contacts, which weakens the link. "
                         "Check the pointing plan and the antenna axis.")
    if link:  # body axes -> Earth-fixed axes
        x, y, z, w = S["q_body_to_ecef_xyzw"].T
        b = np.asarray(c.link.antenna_axis_body, float) / np.linalg.norm(c.link.antenna_axis_body)
        v = np.stack([x, y, z], axis=1)
        axis_E = b + 2 * np.cross(v, np.cross(v, b) + w[:, None] * b)
    pass_MB = []  # what each pass of each station could carry
    imaging = S["plan_activity"] == 2 if (turns and images_first and "plan_activity" in S) else np.zeros(len(t), bool)
    rate, passes = np.zeros((n, len(t))), np.full((n, len(t)), -1)
    offers = []
    for i, g in enumerate(opt.candidates):
        site = geodetic_to_ecef(g.lat_deg, g.lon_deg, g.alt_m)
        la, lo = math.radians(g.lat_deg), math.radians(g.lon_deg)
        up = np.array([math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)])
        rel = S["r_ecef_m"] - site
        rng = np.linalg.norm(rel, axis=1)
        el = np.degrees(np.arcsin(np.clip(rel @ up / rng, -1, 1)))
        vis = el >= g.min_elevation_deg
        starts = vis & ~np.concatenate([[False], vis[:-1]])
        pid = np.where(vis, np.cumsum(starts) - 1, -1)
        passes[i] = pid
        idx = np.flatnonzero(vis & (~imaging if not link else True))  # an antenna may still reach the station while the payload works
        if link:
            off = np.degrees(np.arccos(np.clip(-np.sum(axis_E * rel, axis=1) / rng, -1, 1)))
            if turns:
                off = np.where(imaging, off, fixed_off)
            for j in idx:
                rate[i, j] = link.best_mode(link.cn0(rng[j], el[j], off[j], g.g_over_t_dBK))[0]
        else:
            rate[i, idx] = c.downlink_rate_kbps
        if c.acquisition_s and starts.any():
            since = t - t[starts][np.maximum(pid, 0)]
            rate[i, vis & (since < c.acquisition_s)] = 0.0
        pass_MB.append(np.bincount(pid[vis], (rate[i] * dt)[vis] / 8000) if vis.any() else np.zeros(1))
        offers.append({"name": g.name, "passes_per_day": round(int(starts.sum()) / opt.days, 1),
                       "contact_min_per_day": round(float(dt[vis].sum()) / 60 / opt.days, 1),
                       "MB_per_day": round(float((rate[i] * dt).sum()) / 8000 / opt.days, 1)})

    # ---- every set of stations
    gen = S["data_generated_MB"]
    out = []
    for k in range(1, size + 1):
        for combo in itertools.combinations(range(n), k):
            out.append(_try_set(combo, t, dt, gen, rate, passes, pass_MB, c, opt))
    out.sort(key=lambda r: (not r["meets"], *((r["cost_per_month"], len(r["stations"]), -r["delivered"]) if r["meets"]
                                             else (-round(r["delivered"], 3), r["cost_per_month"]))))
    checked = _confirm(sc, d, opt, out, notes) if any(r["meets"] for r in out) else 0
    top, best_by_size = out[:25], {}
    for r in out:
        best_by_size.setdefault(len(r["stations"]), r)
    notes.append(f"Based on {opt.days:g} days from the scenario's start date. Costs are your prices scaled to a month. "
                 "Stations are assumed free whenever you want them; shared networks cannot promise that.")
    if not any(g.price_per_minute or g.price_per_pass or g.price_per_month for g in opt.candidates):
        notes.append("No prices were entered, so sets are ranked by number of stations and data delivered.")
    return {"results": top, "best_by_size": [best_by_size[k] for k in sorted(best_by_size)], "tried": len(out), "simulated": checked, "offers": offers,
            "meeting": sum(r["meets"] for r in out), "points": [[r["cost_per_month"], r["age_p90_h"], r["delivered"], r["meets"],
                                                               " + ".join(r["stations"])] for r in out[:600]],
            "made_MB_per_day": round(float(gen[-1]) / opt.days, 1), "notes": notes, "warnings": run.meta["warnings"],
            "days": opt.days, "options": opt.model_dump(mode="json")}


def _confirm(sc: Scenario, d: dict, opt: NetworkOptions, out: list[dict], notes: list) -> int:
    """Run the best sets in full, with turn time, transmitter power and the battery, until one holds up. `out` is reordered."""
    full = {**d, "spacecraft": {**d["spacecraft"], "attitude": {**sc.spacecraft.attitude.model_dump(mode="json"), "control": "ideal"}}}
    att = full["spacecraft"]["attitude"]
    if att["mode"] == "ground_station_tracking":  # that mode follows one station; a plan follows whichever is in view
        att.update(mode="nadir_pointing", target_station=None, plan=[*[r for r in att["plan"] if r["when"] == "target_access"],
                                                                    {"when": "ground_pass", "axis_body": att["pointing_axis_body"]}])
    by_name = {g.name: g for g in opt.candidates}
    failed, n = [], 0
    for r in [r for r in out if r["meets"]][:CHECKED]:
        n += 1
        full["ground_stations"] = [by_name[s].model_dump(exclude={"price_per_minute", "price_per_pass", "price_per_month"}) for s in r["stations"]]
        run = run_scenario(Scenario.model_validate(full))
        S, c = run.series, sc.spacecraft.comms
        total = c.initial_storage_MB + float(S["data_generated_MB"][-1])
        due = c.initial_storage_MB + float(np.interp(run.t[-1] - GRACE_H * 3600, run.t, S["data_generated_MB"]))
        room = float(S["downlink_capacity_MB"][-1])
        got = min(1.0, float(S["data_downlinked_MB"][-1]) / due if due > 0 else 1.0, room / total if total else 1.0,
                  1 - float(S["data_lost_MB"][-1]) / total if total else 1.0)
        r["simulated"] = {"delivered": round(got, 4), "MB_per_day": round(float(S["data_downlinked_MB"][-1]) / opt.days, 1),
                          "room_MB_per_day": round(room / opt.days, 1), "min_soc": run.summary["min_soc"]}
        if got >= opt.min_delivered - 0.005 and room >= total * opt.min_delivered * (1 + opt.spare) * 0.98:
            break
        r["meets"], r["misses"] = False, ["full simulation"]
        failed.append(r)
    if failed:
        notes.insert(0, f"{len(failed)} set{'s' if len(failed) > 1 else ''} looked good on contact time alone but did not hold up in the full "
                        f"simulation, which includes turn time, transmitter power and the battery ({failed[0]['simulated']['delivered']:.0%} delivered for "
                        f"{' + '.join(failed[0]['stations'])})."
                        + (" No set is recommended: look at the battery, the transmitter and the turn rate first." if len(failed) == n else ""))
        if len(failed) == n:
            for r in out:
                if r["meets"]:
                    r["meets"], r["misses"] = False, ["not simulated"]
        ok = [r for r in out if r["meets"]]
        out[:] = ok + failed + [r for r in out if not r["meets"] and r not in failed]
    return n


def _try_set(combo, t, dt, gen, rate, passes, pass_MB, c, opt) -> dict:
    R = rate[list(combo)]
    works = R.max(axis=0) > 0
    idx = np.flatnonzero(works)
    stored, last, prev, using = c.initial_storage_MB, 0.0, -1, None
    cap = c.storage_capacity_MB
    down, lose = np.zeros(len(t)), np.zeros(len(t))
    used: dict[tuple[int, int, int], list[float]] = {}
    pieces: dict[tuple[int, int], int] = {}  # how often this pass was booked so far
    last_contact = -math.inf
    after = np.full(len(t), t[-1])  # when the next chance comes after the current one ends
    begins = np.flatnonzero(works & ~np.concatenate([[False], works[:-1]]))
    for a, b in zip(begins[:-1], begins[1:]):
        after[a:b] = t[b]

    def overflow(upto, base):  # data is lost when it is made, not when the next contact comes
        over = np.clip(gen[prev + 1:upto + 1] - last - (cap - base), 0, None)
        lose[prev + 1:upto + 1] += np.diff(over, prepend=0.0)
        return float(over[-1]) if len(over) else 0.0

    for j in idx:
        fresh = gen[j] - last  # made since the previous usable moment
        lost = overflow(j, stored) if stored + fresh > cap else 0.0
        stored += fresh - lost
        last, prev = gen[j], j
        must = opt.max_gap_h is not None and after[j] - max(last_contact, t[0]) > opt.max_gap_h * 3600
        if stored <= 1e-9 and not must:
            continue
        if using is None or passes[combo[using[0]], j] != using[1] or R[using[0], j] <= 0:
            using = None
            for s in np.argsort(-R[:, j]):  # fastest first
                if R[s, j] <= 0:
                    continue
                key = (int(s), int(passes[combo[s], j]))
                worth = min(pass_MB[combo[s]][key[1]], R[s, j] * LONG_PASS_S / 8000)
                k = pieces.get(key, 0)
                share = max(opt.skip_below, 0.05) if k else opt.skip_below  # do not call back within a pass for a trickle
                late = t[j] - last_contact >= opt.contact_every_h * 3600
                if not (must and last_contact < t[j] - 60) and not late and stored < share * worth:
                    continue
                if stored <= 1e-9 and not must:
                    continue
                using = (*key, k)
                pieces[key] = k + 1
                break
            if using is None:
                continue
        s = using[0]
        x = min(stored, R[s, j] * dt[j] / 8000)
        stored -= x
        down[j] = x
        # the antenna is already busy while the radios find each other
        u = used.setdefault(using, [t[j] - dt[j] - c.acquisition_s, t[j]])
        u[1] = last_contact = t[j]
        if stored <= 1e-9:  # done: hang up rather than pay to wait for a trickle
            using = None
    if stored + gen[-1] - last > cap:
        overflow(len(t) - 1, stored)
    down, lose = np.cumsum(down), np.cumsum(lose)
    total = c.initial_storage_MB + gen[-1]
    # Data made in the last hours of the sample has had no fair chance to land, so it is left out of the shares and ages.
    # A backlog can also hide in a short sample, so the set must have room for everything made, not just have kept up so far.
    due = c.initial_storage_MB + float(np.interp(t[-1] - GRACE_H * 3600, t, gen))
    age = data_latency_hours(t, c.initial_storage_MB, np.minimum(gen, due - c.initial_storage_MB), down, lose) or {}
    room = float((R.max(axis=0) * dt).sum()) / 8000
    # contacts and money: the antenna is billed from first to last use within a pass
    cost, minutes, count = 0.0, 0, [0] * len(combo)
    scale = MONTH_DAYS / opt.days
    for (s, _, _), (t0, t1) in used.items():
        g, m = opt.candidates[combo[s]], max(1, math.ceil((t1 - t0) / 60 - 1e-6))
        minutes += m
        count[s] += 1
        cost += (m * g.price_per_minute + g.price_per_pass) * scale
    cost += sum(opt.candidates[i].price_per_month for i in combo)
    # longest time without a contact that was really made
    ends = sorted(used.values())
    gap = float(np.max(np.array([a for a, _ in ends] + [t[-1]]) - np.array([t[0]] + [b for _, b in ends]))) / 3600
    delivered = min(1.0, room / total, float(down[-1]) / due if due > 0 else 1.0)
    delivered = min(delivered, 1.0 - float(lose[-1]) / total)
    p90 = age.get("data_latency_hours_p90")
    misses = ([] if delivered >= opt.min_delivered else ["data"]) + (
        ["spare room"] if room < total * opt.min_delivered * (1 + opt.spare) else []) + (
        ["age"] if opt.max_age_p90_h and (p90 is None or p90 > opt.max_age_p90_h) else []) + (
        ["gap"] if opt.max_gap_h and gap > opt.max_gap_h else [])
    return {"stations": [opt.candidates[i].name for i in combo], "contacts": count, "delivered": round(delivered, 4),
            "MB_per_day": round(float(down[-1]) / opt.days, 1), "room_MB_per_day": round(room / opt.days, 1), "lost_MB_per_day": round(float(lose[-1]) / opt.days, 1),
            "age_p50_h": age.get("data_latency_hours_p50"), "age_p90_h": p90, "longest_gap_h": round(gap, 2),
            "contacts_per_day": round(sum(count) / opt.days, 1), "billed_min_per_day": round(minutes / opt.days, 1),
            "cost_per_month": round(cost, 0), "meets": not misses, "misses": misses}
