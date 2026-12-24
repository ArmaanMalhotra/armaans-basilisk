"""Constellation sizing: how many satellites, in how many planes, for the revisit a customer wants?

Every layout up to a size you choose is scored on the scenario's imaging targets, with their elevation and daylight
limits. The scenario's orbit is propagated once with J2. Around an oblate Earth, a satellite further along the orbit or
in another plane flies the same path shifted in time and turned about the pole, so all others follow from that one run
without error. Drag and manoeuvres are left out: the layout is assumed to be kept.
"""

from __future__ import annotations

import math
from datetime import timedelta
from typing import Optional

import numpy as np
from pydantic import Field

from .compiler import initial_orbit
from .geodesy import OMEGA_EARTH, eme2000_to_ecef_matrix, geodetic_to_ecef
from .pointing import accel
from .schema import Scenario, _Model

SLOTS = 360  # samples per orbit: every spacing that divides 360 is exact, others are within half a degree


class ConstellationOptions(_Model):
    max_planes: int = Field(3, ge=1, le=6)
    max_per_plane: int = Field(6, ge=1, le=12)
    days: float = Field(5.0, ge=1, le=20)
    spread_deg: Optional[float] = Field(
        None, gt=0, le=360, description="Planes are spaced evenly over this angle. Blank = 180 for near-polar orbits "
        "(a wider spread repeats the same local times), 360 for others.")
    max_gap_h: Optional[float] = Field(None, gt=0, description="Requirement: longest time any target waits for an access.")


def reference_orbit(r, v, days: float):
    """Positions of the scenario's satellite at SLOTS samples per nodal period, that period, and the plane's drift rate."""
    r, v = np.asarray(r, float), np.asarray(v, float)

    def step(r, v, h):
        a1 = accel(r)
        a2 = accel(r + 0.5 * h * v)
        a3 = accel(r + 0.5 * h * v + 0.25 * h * h * a1)
        a4 = accel(r + h * v + 0.5 * h * h * a2)
        return r + h * v + h * h / 6 * (a1 + a2 + a3), v + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4)

    def lat_arg(r, v):  # angle from the ascending node, and the node's direction
        h = np.cross(r, v)
        node = np.array([-h[1], h[0], 0.0])
        nn = np.linalg.norm(node)
        node = node / nn if nn > 1e-6 * np.linalg.norm(h) else np.array([1.0, 0, 0])
        m = np.cross(h / np.linalg.norm(h), node)
        return math.atan2(float(r @ m), float(r @ node)), math.atan2(node[1], node[0])

    rm = float(np.linalg.norm(r))
    a = 1 / (2 / rm - float(v @ v) / 3.986004418e14)
    h = 2 * math.pi * math.sqrt(a**3 / 3.986004418e14) / SLOTS
    # time to return to the same angle from the node, and how far the node moved meanwhile, averaged over 10 orbits
    u0, node0 = lat_arg(r, v)
    rr, vv, turned, last = r, v, 0.0, u0
    n = 0
    while turned < 2 * math.pi * 10:
        prev = turned, lat_arg(rr, vv)[1]
        rr, vv = step(rr, vv, h)
        u, node = lat_arg(rr, vv)
        turned += (u - last + math.pi) % (2 * math.pi) - math.pi
        last = u
        n += 1
    f = (20 * math.pi - prev[0]) / (turned - prev[0])
    period = (n - 1 + f) * h / 10
    dnode = (prev[1] + f * ((node - prev[1] + math.pi) % (2 * math.pi) - math.pi) - node0 + math.pi) % (2 * math.pi) - math.pi
    dt = period / SLOTS
    out = [r]
    for _ in range(math.ceil(days * 86400 / dt) + SLOTS):
        r, v = step(r, v, dt)
        out.append(r)
    return np.array(out), period, dnode / (10 * period)


def sun_direction(dt) -> np.ndarray:
    """Unit vector to the Sun, Astronomical Almanac low-precision formula (0.01 deg)."""
    n = dt.timestamp() / 86400.0 + 2440587.5 - 2451545.0
    g = math.radians((357.528 + 0.9856003 * n) % 360)
    lam = math.radians((280.460 + 0.9856474 * n) % 360 + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g))
    eps = math.radians(23.439 - 4e-7 * n)
    return np.array([math.cos(lam), math.cos(eps) * math.sin(lam), math.sin(eps) * math.sin(lam)])


def size_constellation(sc: Scenario, opt: ConstellationOptions) -> dict:
    if not sc.targets:
        raise ValueError("Add at least one imaging target first")
    o = initial_orbit(sc)
    start = o.epoch_override or sc.simulation.start_utc
    path, period, drift = reference_orbit(o.r_N, o.v_N, opt.days)
    dt = period / SLOTS
    n = len(path) - SLOTS
    t = np.arange(n) * dt
    spread = opt.spread_deg or (180.0 if abs(o.i_deg - 90) < 20 else 360.0)

    # targets in inertial axes, their vertical and their daylight
    R0 = eme2000_to_ecef_matrix(start)
    c, s = np.cos(OMEGA_EARTH * t), np.sin(OMEGA_EARTH * t)

    def inertial(e):  # Earth-fixed vector -> inertial, for every sample
        x = np.stack([c * e[0] - s * e[1], s * e[0] + c * e[1], np.full(n, e[2])], axis=1)
        return x @ R0
    days = np.floor(t / 86400).astype(int)
    suns = np.array([sun_direction(start + timedelta(days=float(k) + 0.5)) for k in range(days[-1] + 1)])[days]
    tg = []
    for g in sc.targets:
        la, lo = math.radians(g.lat_deg), math.radians(g.lon_deg)
        up = inertial(np.array([math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)]))
        lit = np.ones(n, bool) if g.min_sun_elevation_deg is None else np.sum(up * suns, axis=1) >= math.sin(math.radians(g.min_sun_elevation_deg))
        tg.append((g.name, inertial(geodetic_to_ecef(g.lat_deg, g.lon_deg, g.alt_m)), up, lit, math.sin(math.radians(g.min_elevation_deg))))

    cache: dict = {}

    def accesses(turn_deg: float, slot: int) -> list[np.ndarray]:
        """Start and end of each access of every target, for the satellite `slot` samples ahead in a plane turned by `turn_deg`."""
        key = (round(turn_deg % 360, 6), slot)
        if key not in cache:
            ang = math.radians(turn_deg) - drift * slot * dt  # undo the plane drift picked up by looking ahead in time
            ca, sa = math.cos(ang), math.sin(ang)
            p = path[slot:slot + n]
            r = np.stack([ca * p[:, 0] - sa * p[:, 1], sa * p[:, 0] + ca * p[:, 1], p[:, 2]], axis=1)
            got = []
            for _, P, up, lit, sin_el in tg:
                d = r - P
                f = np.einsum("ij,ij->i", up, d) - sin_el * np.sqrt(np.einsum("ij,ij->i", d, d))
                got.append(_intervals(t, f, lit))
            cache[key] = got
        return cache[key]

    layouts = []
    for planes in range(1, opt.max_planes + 1):
        for per in range(1, opt.max_per_plane + 1):
            best = None
            for phasing in range(planes):
                sats = [accesses(spread * p / planes, round(SLOTS * (k / per + phasing * p / (planes * per))) % SLOTS)
                        for p in range(planes) for k in range(per)]
                rows = [_score(tg[i][0], np.concatenate([x[i] for x in sats]), t[-1]) for i in range(len(tg))]
                worst = max(r["longest_gap_h"] for r in rows)
                wait = float(np.mean([r["average_wait_h"] for r in rows]))
                if best is None or (worst, wait) < (best["longest_gap_h"], best["average_wait_h"]):
                    best = {"planes": planes, "per_plane": per, "satellites": planes * per, "phasing": phasing, "longest_gap_h": worst,
                            "average_wait_h": round(wait, 2), "accesses_per_day": round(sum(r["accesses"] for r in rows) / (t[-1] / 86400), 1),
                            "targets": rows}
            best["meets"] = None if opt.max_gap_h is None else best["longest_gap_h"] <= opt.max_gap_h
            layouts.append(best)
    good = [x for x in layouts if x["meets"]]
    pick = min(good, key=lambda x: (x["satellites"], x["planes"], x["longest_gap_h"])) if good else None
    notes = ["An access counts from its first usable moment, however short. Gaps run from the end of one access to the start of the next.",
             f"Planes are spaced over {spread:g} deg and satellites evenly within each plane. Between planes, the best of the "
             "evenly stepped offsets is used.",
             f"Based on {opt.days:g} days from the scenario's start. Clouds, storage, power and turn time are not counted, so real "
             "revisit is slower. Drag differences and station-keeping are ignored."]
    if sc.orbit.type == "sun_synchronous" and opt.max_planes > 1:
        notes.append("Other planes fly at other local times: "
                     + ", ".join(_ltan(sc.orbit.ltan_hours + spread * p / opt.max_planes / 15) for p in range(opt.max_planes))
                     + f" for {opt.max_planes} planes. Each one normally needs its own launch.")
    return {"layouts": layouts, "pick": pick, "spread_deg": spread, "period_min": round(period / 60, 3), "notes": notes,
            "options": opt.model_dump(mode="json"), "targets": [g.name for g in sc.targets]}


def _ltan(h: float) -> str:
    m = round((h % 24) * 60) % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def _intervals(t, f, lit) -> np.ndarray:
    """(start, end) of each time with f >= 0 and daylight. Elevation edges are interpolated, daylight edges to half a sample."""
    on = (f >= 0) & lit
    a, b = np.flatnonzero(on[1:] & ~on[:-1]), np.flatnonzero(~on[1:] & on[:-1])
    dt = t[1] - t[0]

    def edge(k):
        f0, f1 = f[k], f[k + 1]
        across = (f0 < 0) != (f1 < 0)
        return t[k] + dt * np.where(across, f0 / np.where(across, f0 - f1, 1.0), 0.5)
    lo, hi = edge(a), edge(b)
    if on[0]:
        lo = np.concatenate([[t[0]], lo])
    if on[-1]:
        hi = np.concatenate([hi, [t[-1]]])
    return np.stack([lo, hi], axis=1)


def _score(name, spans, end) -> dict:
    """Waiting time is counted only while no satellite can see the target."""
    spans = spans[np.argsort(spans[:, 0])]
    upto = np.maximum.accumulate(np.concatenate([[0.0], spans[:, 1]]))  # covered up to here before each start, and at the end
    gaps = np.clip(np.concatenate([spans[:, 0], [end]]) - upto, 0, None) / 3600
    between = gaps[1:-1][gaps[1:-1] > 0]
    return {"target": name, "accesses": len(spans), "longest_gap_h": round(float(gaps.max()), 2),
            "average_gap_h": round(float(between.mean()), 2) if len(between) else None,
            # a request at a random moment waits half of the gap it falls in, and long gaps catch more requests
            "average_wait_h": round(float((gaps**2).sum() / (2 * end / 3600)), 2)}
