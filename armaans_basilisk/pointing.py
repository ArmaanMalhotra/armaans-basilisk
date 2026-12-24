"""Pointing plan: turn to a ground station or imaging target when one is in reach, then go back to the base attitude.

Most small satellites charge on the Sun (or stay nadir) and turn only to talk or to take a picture. Every turn costs
sunlight, and every pass or image the plan skips costs data, so this is what sizes panels, battery and data return.

How it works, once per integration step:
  1. Which sites will be in reach soon? The orbit is propagated a few minutes ahead (two-body + J2).
  2. The first rule in the list with a site in reach wins. Turning starts early enough to be on target at the start.
  3. The rule's axis is aimed at the site; the free rotation about that line faces the panels to the Sun as well as it can.
  4. The commanded attitude moves toward that by at most the slew rate, along the shortest rotation. Close to the target,
     staying on it comes first and the roll toward the Sun gets whatever turn rate is left: a line of sight that passes
     near the Sun would otherwise demand a very fast roll and drag the camera off.
With no site in reach, the base attitude passes through unchanged.
"""

from __future__ import annotations

import math

import numpy as np

from .geodesy import vertical_tilt_rad

MU = 3.986004418e14
J2_K = 1.5 * 1.08262668e-3 * MU * 6378137.0**2
OMEGA_E = 7.2921159e-5
REFRESH_S = 240.0  # how often the look-ahead is recomputed
GRID_S = 10.0
SETTLE_S = 5.0  # be on target this long before the site comes into reach
CODES = {"ground_pass": 1, "target_access": 2}


def unit(v):
    v = np.asarray(v, float)
    return v / math.sqrt(float(v @ v))


def rot_z_rows(P, ang):
    """Rotate each row vector by `ang` about the pole."""
    c, s = math.cos(ang), math.sin(ang)
    return np.column_stack([c * P[:, 0] - s * P[:, 1], s * P[:, 0] + c * P[:, 1], P[:, 2]])


def accel(r):
    r2 = float(r @ r)
    r1 = math.sqrt(r2)
    k = J2_K / (r2 * r2 * r1)
    z2 = 5 * r[2] * r[2] / r2
    return np.array([-MU * r[0] / (r2 * r1) + k * r[0] * (z2 - 1), -MU * r[1] / (r2 * r1) + k * r[1] * (z2 - 1),
                     -MU * r[2] / (r2 * r1) + k * r[2] * (z2 - 3)])


def propagate(r, v, n, h):
    """n+1 positions at spacing h (RK4)."""
    out = [r]
    for _ in range(n):
        a1 = accel(r)
        v2 = v + 0.5 * h * a1
        a2 = accel(r + 0.5 * h * v)
        v3 = v + 0.5 * h * a2
        a3 = accel(r + 0.5 * h * v2)
        v4 = v + h * a3
        a4 = accel(r + h * v3)
        r = r + h / 6 * (v + 2 * v2 + 2 * v3 + v4)
        v = v + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4)
        out.append(r)
    return np.array(out)


def aim_dcm(axis_B, side_B, to_N, sun_N):
    """[BN] with `axis_B` along `to_N` and `side_B` turned as near the Sun as the rotation about that line allows."""
    b1, n1 = axis_B, unit(to_N)
    b2, n2 = np.cross(b1, side_B), np.cross(n1, sun_N)
    if float(n2 @ n2) < 1e-10:  # the Sun is right behind the site: any rotation is as good
        n2 = np.cross(n1, [0.0, 0.0, 1.0] if abs(n1[2]) < 0.9 else [1.0, 0.0, 0.0])
    b2, n2 = unit(b2), unit(n2)
    return np.outer(b1, n1) + np.outer(b2, n2) + np.outer(np.cross(b1, b2), np.cross(n1, n2))


def sun_side(axis_B, panels):
    """Body direction that should face the Sun while `axis_B` is aimed: net panel normal, else the biggest usable panel."""
    p = [(np.asarray(x.normal_body, float) / np.linalg.norm(x.normal_body)) * x.area_m2 * x.efficiency for x in panels]
    for v in ([np.sum(p, axis=0)] if p else []) + sorted(p, key=lambda x: -float(x @ x)):
        m = float(np.linalg.norm(v))
        if m > 1e-9 and np.linalg.norm(np.cross(axis_B, v / m)) > 0.1:
            return v / m
    return unit(np.cross(axis_B, [0.0, 0.0, 1.0] if abs(axis_B[2]) < 0.9 else [1.0, 0.0, 0.0]))


def turn_angle(A, B):
    """Rotation angle between two attitudes, radians."""
    c = (float(np.sum(A * B)) - 1) / 2
    if c > 0.99999:  # arccos loses precision near zero
        return 2 * math.asin(min(1.0, float(np.linalg.norm(A - B)) / (2 * math.sqrt(2))))
    return math.acos(max(-1.0, c))


def rotation_vector(A, B):
    """Inertial rotation vector w with B = A R(w)^T: the turn that carries attitude [AN] to [BN]."""
    M = A.T @ B  # inertial-to-inertial
    ang = turn_angle(A, B)
    if ang < 1e-12:
        return np.zeros(3)
    if ang > math.pi - 1e-4:  # half turn: read the axis from the symmetric part
        S = (M + np.eye(3)) / 2
        k = int(np.argmax(np.diag(S)))
        return unit(S[k]) * ang
    ax = np.array([M[1, 2] - M[2, 1], M[2, 0] - M[0, 2], M[0, 1] - M[1, 0]]) / (2 * math.sin(ang))
    return ax * ang


def turned(A, w):
    """Attitude A after the inertial rotation vector w."""
    th = math.sqrt(float(w @ w))
    if th < 1e-15:
        return A
    k = w / th
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    R = np.eye(3) + math.sin(th) * K + (1 - math.cos(th)) * K @ K
    return A @ R.T


def step_toward(A, D, axis_B, most, urgent=True):
    """Attitude A moved toward D by at most `most` radians. With an axis given, aiming it beats the roll about it.

    urgent=False: there is still time before the site is in reach, so a long turn takes the shortest rotation instead."""
    w = rotation_vector(A, D)
    ang = math.sqrt(float(w @ w))
    if ang <= most:
        return D
    if axis_B is not None:
        a, b = axis_B @ A, axis_B @ D
        cr = np.cross(a, b)
        off = math.atan2(math.sqrt(float(cr @ cr)), float(a @ b))
        if off <= most:
            C = turned(A, unit(cr) * off) if off > 1e-9 else A
            roll = rotation_vector(C, D)
            r = math.sqrt(float(roll @ roll))
            room = math.sqrt(max(0.0, most * most - off * off))
            return D if r <= room else turned(C, roll * (room / r))
        if urgent and off < math.pi - 1e-4:
            return turned(A, unit(cr) * most)
    return turned(A, w * (most / ang))


class Sites:
    """The places one rule may aim at, with their elevation masks."""

    def __init__(self, places, min_sun):
        tilt = np.array([vertical_tilt_rad(p.lat_deg, p.alt_m) for p in places])[:, None]
        self.cos_tilt, self.sin_tilt = np.cos(tilt), np.sin(tilt)
        self.sin_mask = np.sin(np.radians([p.min_elevation_deg for p in places]))
        self.sin_sun = np.array([-2.0 if m is None else math.sin(math.radians(m)) for m in min_sun])

    def sin_elevation(self, P, r):
        """Sine of the geodetic elevation of a satellite at r from each site; P is (..., sites, 3), r broadcasts to it."""
        up = P / np.sqrt(np.einsum("...i,...i", P, P))[..., None]
        north = -up[..., 2:3] * up
        north[..., 2] += 1
        north /= np.maximum(np.sqrt(np.einsum("...i,...i", north, north)), 1e-9)[..., None]
        up = self.cos_tilt * up + self.sin_tilt * north
        d = r - P
        return np.einsum("...i,...i", up, d) / np.sqrt(np.einsum("...i,...i", d, d))

    def lit(self, P, sun_hat):
        return P @ sun_hat / np.sqrt(np.einsum("...i,...i", P, P)) >= self.sin_sun

    def in_reach(self, P, r, sun_hat):
        return (self.sin_elevation(P, r) >= self.sin_mask) & self.lit(P, sun_hat)

    def between_samples(self, s, lit):
        """Peaks that rise above the mask only between two grid points: [(grid index, start in grid steps, site)].
        Near the peak the sine of the elevation is a parabola in time."""
        a, b, c = s[:-2], s[1:-1], s[2:]
        bend = a - 2 * b + c
        with np.errstate(divide="ignore", invalid="ignore"):
            x = np.where(bend < 0, 0.5 * (a - c) / bend, 0.0)
            top = b - 0.25 * (a - c) * x
        hit = (b >= a) & (b > c) & (b < self.sin_mask) & (top >= self.sin_mask) & lit[1:-1] & (bend < 0)
        return [(int(j) + 1, float(j + 1 + x[j, i] - math.sqrt(2 * (top[j, i] - self.sin_mask[i]) / -bend[j, i])), int(i))
                for j, i in zip(*np.nonzero(hit))]


def make_pointing_plan(sc, base_msg, scObj, sunMsg, site_msgs, step_s, lead_s, tilt=lambda v: v):
    """Basilisk Python module. `site_msgs[k]` are the ground-state messages of the sites rule k may use.

    `lead_s`: how far ahead of the current state the reference applies (one step for prescribed attitude, else 0)."""
    from Basilisk.architecture import messaging, sysModel

    from .compiler import _dcm_to_mrp
    from .engine import mrp_to_dcm

    att = sc.spacecraft.attitude
    rules = []
    for rule, places in zip(att.plan, rule_sites(sc)):
        ax = unit(tilt(unit(rule.axis_body)))
        rules.append((CODES[rule.when], ax, sun_side(ax, sc.spacecraft.solar_panels),
                      Sites(places, [getattr(p, "min_sun_elevation_deg", None) for p in places])))
    rate = math.radians(att.slew_rate_deg_s)
    ahead = math.pi / rate + SETTLE_S + step_s

    class PointingPlan(sysModel.SysModel):
        def __init__(self):
            super().__init__()
            self.ModelTag = "pointingPlan"
            self.refIn = messaging.AttRefMsgReader()
            self.scIn = messaging.SCStatesMsgReader()
            self.sunIn = messaging.SpicePlanetStateMsgReader()
            self.siteIn = []
            self.attRefOutMsg = messaging.AttRefMsg()
            self.C = None
            self.serving = None  # (rule, site, start time)
            self.t_plan = None
            self.log = {"t": [], "activity": [], "left_deg": []}

        def Reset(self, CurrentSimNanos):
            self.C = self.serving = self.t_plan = None

        def _look_ahead(self, t, r, v):
            """Site positions now, and when each site next comes into reach."""
            self.t_plan = t
            self.P0 = [np.array([m().r_LN_N for m in msgs], float).reshape(-1, 3) for msgs in self.siteIn]
            n = math.ceil((REFRESH_S + ahead) / GRID_S) + 1
            self.traj = propagate(r, v, n, GRID_S)
            ang = OMEGA_E * GRID_S * np.arange(n + 1)[:, None]
            c, sn = np.cos(ang), np.sin(ang)
            self.starts, self.near = [], []
            for (_, _, _, sites), P in zip(rules, self.P0):
                turned_P = np.stack([c * P[:, 0] - sn * P[:, 1], sn * P[:, 0] + c * P[:, 1], np.broadcast_to(P[:, 2], (n + 1, len(P)))], axis=-1)
                s_el, lit = sites.sin_elevation(turned_P, self.traj[:, None, :]), sites.lit(turned_P, self.sun)
                vis = (s_el >= sites.sin_mask) & lit
                short = sites.between_samples(s_el, lit)
                any_vis = vis.any(axis=1)
                any_vis[[j for j, _, _ in short]] = True
                self.near.append(any_vis[:-1] | any_vis[1:])  # could any site be in reach during this grid interval?
                up = [np.flatnonzero(vis[1:, i] & ~vis[:-1, i]) for i in range(len(P))]
                # the crossing lies between two grid points; the earlier one is the safe side
                starts = [[t + GRID_S * int(k) for k in u] for u in up]
                for _, x, i in short:
                    starts[i].append(t + GRID_S * x)
                self.starts.append(starts)

        def _site(self, k, i, t):
            return rot_z_rows(self.P0[k][i:i + 1], OMEGA_E * (t - self.t_plan))[0]

        def _sat(self, t):
            x = (t - self.t_plan) / GRID_S
            j = min(max(int(x), 1), len(self.traj) - 3)
            s = x - j
            p = self.traj[j - 1:j + 3]  # cubic through four points: millimetre-level at this spacing
            return (-s * (s - 1) * (s - 2) / 6 * p[0] + (s + 1) * (s - 1) * (s - 2) / 2 * p[1]
                    - (s + 1) * s * (s - 2) / 2 * p[2] + (s + 1) * s * (s - 1) / 6 * p[3])

        def _aim(self, k, i, t):
            _, ax, side, _ = rules[k]
            return aim_dcm(ax, side, self._site(k, i, t) - self._sat(t), self.sun)

        def _choose(self, t):
            """Highest-priority rule with a site in reach, or close enough that the turn must start now."""
            for k, (_, _, _, sites) in enumerate(rules):
                if not len(self.P0[k]):
                    continue
                mine = self.serving is not None and self.serving[0] == k
                if mine and t < self.serving[2] + GRID_S:
                    return self.serving
                if mine or self.near[k][min(int((t - self.t_plan) / GRID_S), len(self.near[k]) - 1)]:
                    P, r = rot_z_rows(self.P0[k], OMEGA_E * (t - self.t_plan)), self._sat(t)
                    vis = sites.in_reach(P, r, self.sun)
                    if mine and vis[self.serving[1]]:
                        return self.serving  # finish this one before looking at others under the same rule
                    if vis.any():
                        return k, int(np.argmax(np.where(vis, sites.sin_elevation(P, r), -2))), t
                best = None
                for i, starts in enumerate(self.starts[k]):
                    for ts in starts:
                        if t <= ts <= t + ahead and (best is None or ts < best[2]):
                            need = turn_angle(self.C, self._aim(k, i, ts)) / rate + SETTLE_S + step_s
                            if ts - t <= need:
                                best = (k, i, ts)
                if best:
                    return best
            return None

        def UpdateState(self, CurrentSimNanos):
            now = CurrentSimNanos * 1e-9
            s, base = self.scIn(), self.refIn()
            r = np.asarray(s.r_BN_N, float)
            self.sun = unit(np.asarray(self.sunIn().PositionVector, float) - r)
            if self.t_plan is None or now - self.t_plan >= REFRESH_S:
                self._look_ahead(now, r, np.asarray(s.v_BN_N, float))
            t = now + lead_s
            B = mrp_to_dcm(np.asarray(base.sigma_RN, float)[None])[0]
            if self.C is None:
                self.C = B
            self.serving = self._choose(t)
            D = self._aim(self.serving[0], self.serving[1], max(t, self.serving[2])) if self.serving else B
            axis = rules[self.serving[0]][1] if self.serving else None
            before = self.C
            self.C = step_toward(before, D, axis, rate * step_s, self.serving is None or t >= self.serving[2])
            if axis is None:
                left = turn_angle(self.C, D)
            else:
                left = math.acos(max(-1.0, min(1.0, float((axis @ self.C) @ (axis @ D)))))
            out = messaging.AttRefMsgPayload()
            if not self.serving and self.C is D:  # exactly the base law, including its own rate
                out.sigma_RN, out.omega_RN_N, out.domega_RN_N = list(base.sigma_RN), list(base.omega_RN_N), list(base.domega_RN_N)
            else:
                out.sigma_RN, out.omega_RN_N = list(_dcm_to_mrp(self.C)), list(rotation_vector(before, self.C) / step_s)
            self.attRefOutMsg.write(out, CurrentSimNanos, self.moduleID)
            self.log["t"].append(t)
            self.log["activity"].append(rules[self.serving[0]][0] if self.serving else 0)
            self.log["left_deg"].append(math.degrees(left))

    m = PointingPlan()
    m.refIn.subscribeTo(base_msg)
    m.scIn.subscribeTo(scObj.scStateOutMsg)
    m.sunIn.subscribeTo(sunMsg)
    for msgs in site_msgs:
        readers = []
        for x in msgs:
            rd = messaging.GroundStateMsgReader()
            rd.subscribeTo(x)
            readers.append(rd)
        m.siteIn.append(readers)
    return m


def rule_sites(sc) -> list[list]:
    """Stations or targets each rule may aim at. Contacts use only the stations the downlink uses."""
    c = sc.spacecraft.comms
    stations = [g for g in sc.ground_stations if not c.enabled or c.stations is None or g.name in c.stations]
    return [stations if r.when == "ground_pass" else list(sc.targets) for r in sc.spacecraft.attitude.plan]
