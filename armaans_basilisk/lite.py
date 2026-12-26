"""A small pure-Python stand-in for the parts of Basilisk this app uses, so the online demo can run in a web browser.

Basilisk itself is compiled C++ and cannot run there. `install()` registers modules under Basilisk's names, and the app's
own code (compiler, engine, planners, review) then runs unchanged on top. What differs from Basilisk:

  * the Sun and Moon come from short formulas (0.01 deg and 0.3 deg) instead of the DE430 ephemeris
  * gravity is a point mass or J2, plus Sun and Moon; no higher harmonics
  * no reaction wheels

tests/test_lite.py compares whole runs with the real engine. Basilisk's plain-Python utilities (orbitalMotion, macros,
RigidBodyKinematics, tleHandling) are used as they are when `utilities` points at a copy of them.
"""

from __future__ import annotations

import importlib.util
import math
import sys
import types
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

VERSION = "browser stand-in"
MU_EARTH, MU_SUN, MU_MOON = 3.98600436e14, 1.32712440018e20, 4.902799e12
R_EARTH, R_SUN, R_MOON = 6378136.6, 695000e3, 1738.1e3
J2 = 1.0826267e-3
AU = 1.49597870693e11
SOLAR_FLUX = 1361.0
J2000 = 2451545.0


class NotInBrowser(ValueError):
    pass


# ------------------------------------------------------------------------------------------------- messages
class Payload:
    def __init__(self, **k):
        self.__dict__ = k


class Msg:
    def __init__(self):
        self.payload, self.written = None, False

    def write(self, payload, t=0, module=0):
        self.payload, self.written = payload, True
        return self

    def read(self):
        return self.payload

    def recorder(self, every_ns=0):
        return Recorder(self, every_ns)

    def addSubscriber(self):
        r = Reader()
        r.subscribeTo(self)
        return r


class Reader:
    def __init__(self):
        self.msg = None

    def subscribeTo(self, msg):
        self.msg = msg

    def isLinked(self):
        return self.msg is not None

    def isWritten(self):
        return self.msg is not None and self.msg.written

    def __call__(self):
        return self.msg.payload


class Recorder:
    def __init__(self, msg, every_ns):
        self._msg, self._every, self._next, self._t, self._rows = msg, int(every_ns), 0, [], []

    def Reset(self, now):
        pass

    def UpdateState(self, now):
        if now >= self._next:
            self._t.append(now)
            self._rows.append(self._msg.payload)
            self._next = now + self._every

    def times(self):
        return np.asarray(self._t, dtype=float)

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        if self._rows and not hasattr(self._rows[0], name):
            raise AttributeError(name)
        if self._rows and type(self._rows[0]) is Access:
            return Access.column(self._rows, name)
        return np.array([getattr(r, name) for r in self._rows], dtype=float)


class Module:
    def __init__(self):
        self.ModelTag, self.moduleID = "", id(self)

    def Reset(self, now):
        pass

    def UpdateState(self, now):
        pass


# ------------------------------------------------------------------------------------------------- small maths on tuples
def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _norm(a):
    return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])


def _unit(a):
    n = _norm(a)
    return (a[0] / n, a[1] / n, a[2] / n)


def _mat(m, v):
    return (_dot(m[0], v), _dot(m[1], v), _dot(m[2], v))


def _dcm(s):
    """MRP -> [BN], as three rows."""
    x, y, z = s
    s2 = x * x + y * y + z * z
    d = (1 + s2) ** 2
    k = 4 * (1 - s2)
    return ((1 + 8 * (-y * y - z * z) / d, (8 * x * y + k * z) / d, (8 * x * z - k * y) / d),
            ((8 * x * y - k * z) / d, 1 + 8 * (-x * x - z * z) / d, (8 * y * z + k * x) / d),
            ((8 * x * z + k * y) / d, (8 * y * z - k * x) / d, 1 + 8 * (-x * x - y * y) / d))


def _turned(p, sigma):
    """[BN] of a message, worked out once however many models read it."""
    d = p.__dict__
    if "_bn" not in d:
        d["_bn"] = _dcm(sigma)
    return d["_bn"]


def _mrp(c):
    """[BN] rows -> MRP, through the quaternion."""
    t = c[0][0] + c[1][1] + c[2][2]
    q2 = ((1 + t) / 4, (1 + 2 * c[0][0] - t) / 4, (1 + 2 * c[1][1] - t) / 4, (1 + 2 * c[2][2] - t) / 4)
    i = q2.index(max(q2))
    a, b, d = c[1][2] - c[2][1], c[2][0] - c[0][2], c[0][1] - c[1][0]
    p, q, r = c[0][1] + c[1][0], c[1][2] + c[2][1], c[2][0] + c[0][2]
    m = math.sqrt(q2[i])
    e = {0: (4 * m * m, a, b, d), 1: (a, 4 * m * m, p, r), 2: (b, p, 4 * m * m, q), 3: (d, r, q, 4 * m * m)}[i]
    q0, q1, q2_, q3 = (x / (4 * m) for x in e)
    if q0 < 0:
        q0, q1, q2_, q3 = -q0, -q1, -q2_, -q3
    return (q1 / (1 + q0), q2_ / (1 + q0), q3 / (1 + q0))


# ------------------------------------------------------------------------------------------------- Sun, Moon, Earth
def _of_date_to_j2000(v, T):
    """Undo the general precession in longitude's effect: rotate by the IAU 1976 angles."""
    a = math.radians(1 / 3600)
    ze, z, th = (2306.2181 * T + 0.30188 * T * T) * a, (2306.2181 * T + 1.09468 * T * T) * a, (2004.3109 * T - 0.42665 * T * T) * a

    def rz(p, x):
        c, s = math.cos(p), math.sin(p)
        return (c * x[0] + s * x[1], -s * x[0] + c * x[1], x[2])

    def ry(p, x):
        c, s = math.cos(p), math.sin(p)
        return (c * x[0] - s * x[2], x[1], s * x[0] + c * x[2])
    return rz(ze, ry(-th, rz(z, v)))  # inverse of R3(-z) R2(th) R3(-ze)


def _sun(d, T):
    g = math.radians((357.528 + 0.9856003 * d) % 360)
    lam = math.radians((280.460 + 0.9856474 * d) % 360 + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g))
    eps = math.radians(23.439 - 4e-7 * d)
    r = AU * (1.00014 - 0.01671 * math.cos(g) - 0.00014 * math.cos(2 * g))
    return _of_date_to_j2000((r * math.cos(lam), r * math.cos(eps) * math.sin(lam), r * math.sin(eps) * math.sin(lam)), T)


def _moon(T):
    s = lambda a, b: math.sin(math.radians(a + b * T))  # noqa: E731
    c = lambda a, b: math.cos(math.radians(a + b * T))  # noqa: E731
    lam = math.radians(218.32 + 481267.881 * T + 6.29 * s(135.0, 477198.87) - 1.27 * s(259.3, -413335.36) + 0.66 * s(235.7, 890534.22)
                       + 0.21 * s(269.9, 954397.74) - 0.19 * s(357.5, 35999.05) - 0.11 * s(186.5, 966404.03))
    beta = math.radians(5.13 * s(93.3, 483202.02) + 0.28 * s(228.2, 960400.89) - 0.28 * s(318.3, 6003.15) - 0.17 * s(217.6, -407332.21))
    par = math.radians(0.9508 + 0.0518 * c(135.0, 477198.87) + 0.0095 * c(259.3, -413335.36) + 0.0078 * c(235.7, 890534.22)
                       + 0.0028 * c(269.9, 954397.74))
    r, eps = 6378140.0 / math.sin(par), math.radians(23.439 - 0.013 * T)
    x, y, z = math.cos(beta) * math.cos(lam), math.cos(beta) * math.sin(lam), math.sin(beta)
    return _of_date_to_j2000((r * x, r * (math.cos(eps) * y - math.sin(eps) * z), r * (math.sin(eps) * y + math.cos(eps) * z)), T)


def _earth_pole(d):
    """Sines and cosines of the pole's direction, which moves by less than 1e-10 rad a minute."""
    T = d / 36525.0
    a, b = math.radians(90 - 0.641 * T), math.radians(0.557 * T)
    return math.cos(a), math.sin(a), math.cos(b), math.sin(b)


def _earth_matrix(d, pole):
    """J2000 -> IAU_EARTH, the frame Basilisk's pck00010 kernel uses."""
    ca, sa, cb, sb = pole
    w = math.radians((190.147 + 360.9856235 * d) % 360)
    cw, sw = math.cos(w), math.sin(w)
    return ((cw * ca - sw * cb * sa, cw * sa + sw * cb * ca, sw * sb), (-sw * ca - cw * cb * sa, -sw * sa + cw * cb * ca, cw * sb),
            (sb * sa, -sb * ca, cb))


class Spice(Module):
    def __init__(self, start: str):
        super().__init__()
        from .geodesy import tai_minus_utc

        dt = datetime.strptime(start.replace(" (UTC)", ""), "%Y %b %d %H:%M:%S.%f").replace(tzinfo=timezone.utc)
        self.d0 = dt.timestamp() / 86400 + 2440587.5 - J2000 + (tai_minus_utc(dt) + 32.184) / 86400
        self.planetStateOutMsgs = [Msg(), Msg(), Msg()]
        self.zeroBase = ""
        self.t_far = None

    def UpdateState(self, now):
        t = now * 1e-9
        d = self.d0 + t / 86400
        if self.t_far is None or t - self.t_far >= 60:  # the Sun and Moon barely move in a minute
            self.t_far = t
            self.sun, self.moon, self.pole = _sun(d, d / 36525), _moon(d / 36525), _earth_pole(d)
            self.planetStateOutMsgs[1].write(Payload(PositionVector=self.sun, VelocityVector=(0.0, 0.0, 0.0)))
            self.planetStateOutMsgs[2].write(Payload(PositionVector=self.moon, VelocityVector=(0.0, 0.0, 0.0)))
        self.planetStateOutMsgs[0].write(Payload(PositionVector=(0.0, 0.0, 0.0), VelocityVector=(0.0, 0.0, 0.0), J20002Pfix=_earth_matrix(d, self.pole)))


class Body:
    def __init__(self, name):
        self.name, self.isCentralBody, self.model = name, False, "point"

    def useSphericalHarmonicsGravityModel(self, path, degree):
        if degree > 2:
            raise NotInBrowser("Detailed gravity needs the full engine on your computer. Choose J2 gravity to fly it here.")
        self.model = "j2"


class GravFactory:
    def createBodies(self, names):
        self.bodies = {n: Body(n) for n in names}
        return self.bodies

    def createSpiceInterface(self, time=""):
        self.spice = Spice(time)
        for b, m in zip(self.bodies.values(), self.spice.planetStateOutMsgs):
            b.msg = m
        return self.spice


# ------------------------------------------------------------------------------------------------- spacecraft
class Spacecraft(Module):
    def __init__(self):
        super().__init__()
        self.hub = types.SimpleNamespace(mHub=1.0, r_BcB_B=None, IHubPntBc_B=None, r_CN_NInit=None, v_CN_NInit=None,
                                         sigma_BNInit=[[0.0], [0.0], [0.0]], omega_BN_BInit=[[0.0], [0.0], [0.0]])
        self.gravField = types.SimpleNamespace(setGravBodies=self._bodies)
        self.scStateOutMsg, self.attRefInMsg = Msg(), Reader()
        self.drag, self.t = None, 0.0

    def _bodies(self, bodies):
        self.central = next(b for b in bodies if b.isCentralBody)
        self.others = [(b, MU_SUN if b.name == "sun" else MU_MOON) for b in bodies if not b.isCentralBody]

    def addDynamicEffector(self, drag):
        self.drag = drag

    def Reset(self, now):
        flat = lambda x: tuple(float(v[0]) for v in x)  # noqa: E731
        self.r, self.v = flat(self.hub.r_CN_NInit), flat(self.hub.v_CN_NInit)
        self.sigma, self.w = flat(self.hub.sigma_BNInit), flat(self.hub.omega_BN_BInit)
        self.t = now * 1e-9
        inertia = np.array(self.hub.IHubPntBc_B, float)
        self.inertia = tuple(map(tuple, inertia.tolist()))
        self.inverse = tuple(map(tuple, np.linalg.inv(inertia).tolist()))
        self.free = not self.attRefInMsg.isLinked() and _norm(self.w) > 0
        self._out(now)

    def _out(self, now):
        self.scStateOutMsg.write(Payload(r_BN_N=self.r, v_BN_N=self.v, r_CN_N=self.r, v_CN_N=self.v, sigma_BN=self.sigma, omega_BN_B=self.w), now)

    def _third(self):
        """Tidal acceleration of the Sun and Moon is linear enough to be taken at the start of the step."""
        out = []
        for b, mu in self.others:
            s = b.msg.payload.PositionVector
            out.append((s, mu, mu / _norm(s) ** 3))
        return out

    def UpdateState(self, now):
        t = now * 1e-9
        h = t - self.t
        if h > 0:
            third, j2 = self._third(), 1.5 * J2 * MU_EARTH * R_EARTH**2 if self.central.model == "j2" else 0.0
            pole = self.central.msg.payload.J20002Pfix[2]
            k = self.drag.factor() / self.hub.mHub if self.drag else 0.0

            def acc(x, y, z, vx, vy, vz):
                r2 = x * x + y * y + z * z
                r = math.sqrt(r2)
                g = -MU_EARTH / (r2 * r)
                ax, ay, az = g * x, g * y, g * z
                if j2:
                    q = j2 / (r2 * r2 * r)
                    s = x * pole[0] + y * pole[1] + z * pole[2]
                    p = q * (5 * s * s / r2 - 1)
                    m = -2 * q * s
                    ax, ay, az = ax + p * x + m * pole[0], ay + p * y + m * pole[1], az + p * z + m * pole[2]
                for (sx, sy, sz), mu, m0 in third:
                    dx, dy, dz = sx - x, sy - y, sz - z
                    d2 = dx * dx + dy * dy + dz * dz
                    m1 = mu / (d2 * math.sqrt(d2))
                    ax, ay, az = ax + m1 * dx - m0 * sx, ay + m1 * dy - m0 * sy, az + m1 * dz - m0 * sz
                if k:
                    v = k * math.sqrt(vx * vx + vy * vy + vz * vz)
                    ax, ay, az = ax - v * vx, ay - v * vy, az - v * vz
                return ax, ay, az
            x, y, z = self.r
            u, v, w = self.v
            h2 = h / 2
            a1, b1, c1 = acc(x, y, z, u, v, w)
            u2, v2, w2 = u + h2 * a1, v + h2 * b1, w + h2 * c1
            a2, b2, c2 = acc(x + h2 * u, y + h2 * v, z + h2 * w, u2, v2, w2)
            u3, v3, w3 = u + h2 * a2, v + h2 * b2, w + h2 * c2
            a3, b3, c3 = acc(x + h2 * u2, y + h2 * v2, z + h2 * w2, u3, v3, w3)
            u4, v4, w4 = u + h * a3, v + h * b3, w + h * c3
            a4, b4, c4 = acc(x + h * u3, y + h * v3, z + h * w3, u4, v4, w4)
            q = h / 6
            self.r = (x + q * (u + 2 * u2 + 2 * u3 + u4), y + q * (v + 2 * v2 + 2 * v3 + v4), z + q * (w + 2 * w2 + 2 * w3 + w4))
            self.v = (u + q * (a1 + 2 * a2 + 2 * a3 + a4), v + q * (b1 + 2 * b2 + 2 * b3 + b4), w + q * (c1 + 2 * c2 + 2 * c3 + c4))
            if self.free:
                self._tumble(h)
            self.t = t
        if self.attRefInMsg.isWritten():
            m = self.attRefInMsg()
            self.sigma = tuple(m.sigma_RN)
            self.w = _mat(_turned(m, self.sigma), m.omega_RN_N)
        self._out(now)

    def _tumble(self, h):
        inertia, inverse = self.inertia, self.inverse

        def f(y):
            s, w = y[:3], y[3:]
            s2, sw = _dot(s, s), _dot(s, w)
            c = _cross(s, w)
            ds = tuple(0.25 * ((1 - s2) * w[i] + 2 * c[i] + 2 * sw * s[i]) for i in range(3))
            return (*ds, *_mat(inverse, _cross(_mat(inertia, w), w)))
        y = (*self.sigma, *self.w)
        a = f(y)
        b = f(tuple(p + h / 2 * q for p, q in zip(y, a)))
        c = f(tuple(p + h / 2 * q for p, q in zip(y, b)))
        d = f(tuple(p + h * q for p, q in zip(y, c)))
        y = tuple(p + h / 6 * (i + 2 * j + 2 * k + m) for p, i, j, k, m in zip(y, a, b, c, d))
        s2 = _dot(y[:3], y[:3])
        self.sigma, self.w = (tuple(-x / s2 for x in y[:3]) if s2 > 1 else y[:3]), y[3:]


class Atmosphere(Module):
    def __init__(self):
        super().__init__()
        self.planetPosInMsg, self.envOutMsgs = Reader(), [Msg()]

    def addSpacecraftToModel(self, msg):
        self.sc = msg

    def Reset(self, now):
        self.h0, self.dh = np.asarray(self.altList, float), np.asarray(self.rhoList, float)

    def UpdateState(self, now):
        p = self.sc.payload
        alt = _norm(p.r_BN_N) - self.planetRadius if p else 1e9
        self.envOutMsgs[0].write(Payload(neutralDensity=float(np.interp(alt, self.h0, self.dh, right=0.0)), localTemp=1000.0))


class Drag(Module):
    def __init__(self):
        super().__init__()
        self.coreParams, self.atmoDensInMsg = types.SimpleNamespace(projectedArea=0.0, dragCoeff=0.0, comOffset=None), Reader()

    def factor(self):
        p = self.atmoDensInMsg.msg.payload
        return 0.5 * p.neutralDensity * self.coreParams.dragCoeff * self.coreParams.projectedArea if p else 0.0


# ------------------------------------------------------------------------------------------------- environment
class Eclipse(Module):
    def __init__(self):
        super().__init__()
        self.sunInMsg, self.planets, self.eclipseOutMsgs, self.scs = Reader(), [], [], []

    def addPlanetToModel(self, msg):
        self.planets.append((msg, R_EARTH if not self.planets else R_MOON))

    def addSpacecraftToModel(self, msg):
        self.scs.append(msg)
        self.eclipseOutMsgs.append(Msg())

    def UpdateState(self, now):
        sun = self.sunInMsg().PositionVector
        for sc, out in zip(self.scs, self.eclipseOutMsgs):
            r = sc.payload.r_BN_N
            s = _sub(sun, r)
            ds = _norm(s)
            light = 1.0
            for msg, radius in self.planets:
                p = _sub(msg.payload.PositionVector, r)
                dp = _norm(p)
                if dp > ds or _dot(p, s) <= 0:
                    continue
                a, b = math.asin(R_SUN / ds), math.asin(min(1.0, radius / dp))
                c = math.acos(max(-1.0, min(1.0, _dot(p, s) / (dp * ds))))
                if c >= a + b:
                    continue
                if c <= abs(b - a):
                    light = min(light, 0.0 if b >= a else 1 - (b / a) ** 2)
                    continue
                x = (c * c + a * a - b * b) / (2 * c)
                y = math.sqrt(max(0.0, a * a - x * x))
                area = a * a * math.acos(max(-1.0, min(1.0, x / a))) + b * b * math.acos(max(-1.0, min(1.0, (c - x) / b))) - c * y
                light = min(light, 1 - area / (math.pi * a * a))
            out.write(Payload(illuminationFactor=light, shadowFactor=light), now)


class Access:
    """Where a satellite stands in the sky of a site. Most of the time it is below the horizon and nothing asks, so this is
    worked out on the first question, and for a whole flight at once when the results are collected."""

    def __init__(self, site, m, r):
        self.site, self.m, self.r = site, m, r

    def __getattr__(self, name):
        if name not in ("elevation", "azimuth", "slantRange", "hasAccess"):
            raise AttributeError(name)
        g = self.site
        d = _sub(_mat(self.m, self.r), g.r_P)
        rng = _norm(d)
        self.slantRange = rng
        self.elevation = math.asin(max(-1.0, min(1.0, _dot(d, g.up) / rng)))
        self.azimuth = math.atan2(_dot(d, g.east), -_dot(d, g.south))
        self.hasAccess = int(self.elevation >= g.minimumElevation)
        return self.__dict__[name]

    _last: tuple = (None, None)  # every site sees the same satellite, so its Earth-fixed track is kept for the next one

    @classmethod
    def column(cls, rows, name):
        g, key = rows[0].site, (len(rows), id(rows[0].m), id(rows[-1].m), id(rows[-1].r))
        if cls._last[0] != key:
            cls._last = (key, np.einsum("nij,nj->ni", np.array([x.m for x in rows]), np.array([x.r for x in rows])))
        d = cls._last[1] - np.array(g.r_P)
        rng = np.sqrt(np.einsum("ni,ni->n", d, d))
        if name == "slantRange":
            return rng
        if name == "azimuth":
            return np.arctan2(d @ np.array(g.east), -(d @ np.array(g.south)))
        el = np.arcsin(np.clip(d @ np.array(g.up) / rng, -1.0, 1.0))
        return el if name == "elevation" else (el >= g.minimumElevation).astype(float)


class Site:
    """Inertial position of a place on the ground, worked out when it is first asked for."""

    def __init__(self, m, r_P):
        self.m, self.r_P = m, r_P

    def __getattr__(self, name):
        if name not in ("r_LN_N", "r_LP_N"):
            raise AttributeError(name)
        m, q = self.m, self.r_P
        self.r_LN_N = self.r_LP_N = tuple(m[0][i] * q[0] + m[1][i] * q[1] + m[2][i] * q[2] for i in range(3))
        return self.r_LN_N


class GroundLocation(Module):
    def __init__(self):
        super().__init__()
        self.planetInMsg, self.accessOutMsgs, self.currentGroundStateOutMsg, self.scs = Reader(), [], Msg(), []
        self.planetRadius = R_EARTH

    def specifyLocationPCPF(self, r):
        self.r_P = tuple(float(x[0]) for x in r)
        x, y, z = self.r_P
        lat, lon = math.atan2(z, math.hypot(x, y)), math.atan2(y, x)
        sl, cl, so, co = math.sin(lat), math.cos(lat), math.sin(lon), math.cos(lon)
        self.south, self.east, self.up = (sl * co, sl * so, -cl), (-so, co, 0.0), (cl * co, cl * so, sl)

    def addSpacecraftToModel(self, msg):
        self.scs.append(msg)
        self.accessOutMsgs.append(Msg())

    def UpdateState(self, now):
        m = self.planetInMsg.msg.payload.J20002Pfix
        self.currentGroundStateOutMsg.write(Site(m, self.r_P))
        for sc, out in zip(self.scs, self.accessOutMsgs):
            out.write(Access(self, m, sc.payload.r_BN_N))


class SimpleNav(Module):
    def __init__(self):
        super().__init__()
        self.scStateInMsg, self.attOutMsg, self.transOutMsg = Reader(), Msg(), Msg()

    def UpdateState(self, now):
        p = self.scStateInMsg()
        self.attOutMsg.write(p, now)
        self.transOutMsg.write(p, now)


class EphemerisConverter(Module):
    def __init__(self):
        super().__init__()
        self.inputs, self.ephemOutMsgs = [], []

    def addSpiceInputMsg(self, msg):
        self.inputs.append(msg)
        self.ephemOutMsgs.append(Msg())

    def UpdateState(self, now):
        for a, b in zip(self.inputs, self.ephemOutMsgs):
            b.write(Payload(r_BdyZero_N=a.payload.PositionVector, v_BdyZero_N=a.payload.VelocityVector), now)


# ------------------------------------------------------------------------------------------------- guidance
class LocationPointing(Module):
    """Shortest turn from the current attitude that brings pHat_B onto the direction of the target."""

    def __init__(self):
        super().__init__()
        self.scAttInMsg, self.scTransInMsg, self.celBodyInMsg, self.locationInMsg = Reader(), Reader(), Reader(), Reader()
        self.attRefOutMsg = Msg()

    def UpdateState(self, now):
        r = self.scTransInMsg().r_BN_N
        at = self.celBodyInMsg().r_BdyZero_N if self.celBodyInMsg.isLinked() else self.locationInMsg().r_LN_N
        a = self.scAttInMsg()
        B = _turned(a, a.sigma_BN)
        u, p = _mat(B, _unit(_sub(at, r))), _unit(self.pHat_B)
        c = max(-1.0, min(1.0, _dot(u, p)))
        ax = _cross(u, p)
        n = _norm(ax)
        if n < 1e-12:
            if c > 0:
                out = B
            else:
                other = _unit(_cross(p, (1.0, 0.0, 0.0) if abs(p[0]) < 0.9 else (0.0, 1.0, 0.0)))
                out = self._turn(B, other, -1.0, 0.0)
        else:
            out = self._turn(B, tuple(x / n for x in ax), c, n)
        zero = (0.0, 0.0, 0.0)
        self.attRefOutMsg.write(Payload(sigma_RN=_mrp(out), omega_RN_N=zero, domega_RN_N=zero), now)

    @staticmethod
    def _turn(B, k, c, s):
        cols = []
        for j in range(3):
            v = (B[0][j], B[1][j], B[2][j])
            x, d = _cross(k, v), _dot(k, v) * (1 - c)
            cols.append(tuple(v[i] * c + x[i] * s + k[i] * d for i in range(3)))
        return tuple(tuple(cols[j][i] for j in range(3)) for i in range(3))


class HillPoint(Module):
    def __init__(self):
        super().__init__()
        self.transNavInMsg, self.celBodyInMsg, self.attRefOutMsg = Reader(), Reader(), Msg()

    def UpdateState(self, now):
        s = self.transNavInMsg()
        r, h = s.r_BN_N, _cross(s.r_BN_N, s.v_BN_N)
        x, z, r2 = _unit(r), _unit(h), _dot(r, r)
        rate = _norm(h) / r2
        self.attRefOutMsg.write(Payload(sigma_RN=_mrp((x, _cross(z, x), z)), omega_RN_N=tuple(rate * q for q in z), domega_RN_N=(0.0, 0.0, 0.0)), now)


class AttRefCorrection(Module):
    def __init__(self):
        super().__init__()
        self.attRefInMsg, self.attRefOutMsg, self.sigma_BcB = Reader(), Msg(), (0.0, 0.0, 0.0)

    def UpdateState(self, now):
        m, K = self.attRefInMsg(), _dcm(self.sigma_BcB)
        R = _turned(m, m.sigma_RN)
        out = tuple(tuple(sum(K[k][i] * R[k][j] for k in range(3)) for j in range(3)) for i in range(3))
        self.attRefOutMsg.write(Payload(sigma_RN=_mrp(out), omega_RN_N=m.omega_RN_N, domega_RN_N=m.domega_RN_N), now)


class Inertial3D(Module):
    def __init__(self):
        super().__init__()
        self.attRefOutMsg, self.sigma_R0N = Msg(), (0.0, 0.0, 0.0)

    def UpdateState(self, now):
        zero = (0.0, 0.0, 0.0)
        self.attRefOutMsg.write(Payload(sigma_RN=tuple(self.sigma_R0N), omega_RN_N=zero, domega_RN_N=zero), now)


# ------------------------------------------------------------------------------------------------- power
class _Node(Module):
    def __init__(self):
        super().__init__()
        self.nodeStatusInMsg, self.nodePowerOutMsg = Reader(), Msg()

    def on(self):
        m = self.nodeStatusInMsg.msg
        return m is None or not m.written or m.payload.deviceStatus


class SolarPanel(_Node):
    def __init__(self):
        super().__init__()
        self.stateInMsg, self.sunInMsg, self.sunEclipseInMsg = Reader(), Reader(), Reader()

    def setPanelParameters(self, normal, area, efficiency):
        self.normal, self.panelArea, self.panelEfficiency = tuple(normal), area, efficiency

    def UpdateState(self, now):
        w = 0.0
        light = self.sunEclipseInMsg().illuminationFactor
        if light > 0 and self.on():
            p = self.stateInMsg()
            s = _sub(self.sunInMsg().PositionVector, p.r_BN_N)
            d = _norm(s)
            c = _dot(self.normal, _mat(_turned(p, p.sigma_BN), s)) / d
            if c > 0:
                w = SOLAR_FLUX * (AU / d) ** 2 * self.panelArea * self.panelEfficiency * c * light
        self.nodePowerOutMsg.write(Payload(netPower=w), now)


class PowerSink(_Node):
    def Reset(self, now):
        self.states = Payload(netPower=0.0), Payload(netPower=float(self.nodePowerOut))

    def UpdateState(self, now):
        self.nodePowerOutMsg.write(self.states[1 if self.on() else 0], now)


class Battery(Module):
    def __init__(self):
        super().__init__()
        self.batPowerOutMsg, self.nodes, self.t = Msg(), [], 0.0

    def addPowerNodeToModel(self, msg):
        self.nodes.append(msg)

    def Reset(self, now):
        self.level, self.t = float(self.storedCharge_Init), now * 1e-9

    def UpdateState(self, now):
        t = now * 1e-9
        net = 0.0
        for m in self.nodes:
            if m.written:
                net += m.payload.netPower
        self.level = min(float(self.storageCapacity), max(0.0, self.level + net * (t - self.t)))
        self.t = t
        self.batPowerOutMsg.write(Payload(storageLevel=self.level, storageCapacity=float(self.storageCapacity), currentNetPower=net), now)


# ------------------------------------------------------------------------------------------------- simulation loop
class Sim:
    def __init__(self):
        self.models, self.events = [], []

    def CreateNewProcess(self, name):
        return types.SimpleNamespace(addTask=lambda task: None)

    def CreateNewTask(self, name, step_ns):
        self.step = int(step_ns)

    def AddModelToTask(self, task, model, priority=-1):
        self.models.append((priority, len(self.models), model))

    def createNewEvent(self, name, every_ns, active, conditionFunction=None, terminal=False):
        self.events.append([int(every_ns), conditionFunction])

    def InitializeSimulation(self):
        self.order = [m for _, _, m in sorted(self.models, key=lambda x: (-x[0], x[1]))]
        for m in self.order:
            m.Reset(0)
        self.next, self.TotalSim = 0, types.SimpleNamespace(CurrentNanos=0)
        # recorders come last. Those that keep every step are filled here, without a call each
        self.kept, self.ticks = [], []
        while self.order and isinstance(self.order[-1], Recorder) and self.order[-1]._every <= self.step:
            rec = self.order.pop()
            rec._t = self.ticks
            self.kept.append((rec._msg, rec._rows.append))

    def ConfigureStopTime(self, ns):
        self.stop = int(ns)

    def ExecuteSimulation(self):
        run, kept, tick, events = [m.UpdateState for m in self.order], self.kept, self.ticks.append, self.events
        for k in range(self.next, self.stop // self.step + 1):  # carries on from where the last call stopped
            self.next = k + 1
            now = self.TotalSim.CurrentNanos = k * self.step
            for f in run:
                f(now)
            tick(now)
            for msg, add in kept:
                add(msg.payload)
            for every, hit in events:
                if now % every == 0 and hit(self):
                    return


def _missing(name):
    def make(*a, **k):
        raise NotInBrowser("Reaction wheels need the full engine on your computer. Choose ideal pointing to fly it here.")
    make.__name__ = name
    return make


# ------------------------------------------------------------------------------------------------- registration
def install(utilities: str | Path | None = None) -> None:
    """Register the stand-in as `Basilisk`. `utilities` is a folder with Basilisk's own plain-Python utility files."""
    def mod(name, **attrs):
        m = types.ModuleType(name)
        m.__dict__.update(attrs)
        sys.modules[name] = m
        parent, _, leaf = name.rpartition(".")
        if parent:
            setattr(sys.modules[parent], leaf, m)
        return m

    root = mod("Basilisk", __version__=VERSION, __path__=[])
    messages = {f"{k}Msg{s}": c for k in ("AttRef", "SCStates", "SpicePlanetState", "GroundState", "Access", "Eclipse", "PowerStorageStatus",
                                          "PowerNodeUsage", "DeviceStatus", "ArrayMotorTorque", "RWSpeed", "VehicleConfig")
                for s, c in (("", Msg), ("Reader", Reader), ("Payload", Payload))}

    class RefPayload(Payload):
        def __init__(self):
            super().__init__(sigma_RN=(0.0, 0.0, 0.0), omega_RN_N=(0.0, 0.0, 0.0), domega_RN_N=(0.0, 0.0, 0.0))
    messages["AttRefMsgPayload"] = RefPayload
    mod("Basilisk.architecture", __path__=[])
    mod("Basilisk.architecture.messaging", BalancedWheels=0, **messages)
    mod("Basilisk.architecture.sysModel", SysModel=Module)

    def group(package, **items):
        mod(f"Basilisk.{package}", __path__=[])
        for name, attrs in items.items():
            mod(f"Basilisk.{package}.{name}", **attrs)
    group("fswAlgorithms", attRefCorrection=dict(attRefCorrection=AttRefCorrection), attTrackingError=dict(attTrackingError=_missing("t")),
          hillPoint=dict(hillPoint=HillPoint), inertial3D=dict(inertial3D=Inertial3D), locationPointing=dict(locationPointing=LocationPointing),
          mrpFeedback=dict(mrpFeedback=_missing("m")), rwMotorTorque=dict(rwMotorTorque=_missing("r")))
    group("simulation", ReactionWheelPower=dict(ReactionWheelPower=_missing("p")), dragDynamicEffector=dict(DragDynamicEffector=Drag),
          eclipse=dict(Eclipse=Eclipse), ephemerisConverter=dict(EphemerisConverter=EphemerisConverter), groundLocation=dict(GroundLocation=GroundLocation),
          reactionWheelStateEffector=dict(ReactionWheelStateEffector=_missing("w")), simpleBattery=dict(SimpleBattery=Battery),
          simpleNav=dict(SimpleNav=SimpleNav), simplePowerSink=dict(SimplePowerSink=PowerSink), simpleSolarPanel=dict(SimpleSolarPanel=SolarPanel),
          spacecraft=dict(Spacecraft=Spacecraft), tabularAtmosphere=dict(TabularAtmosphere=Atmosphere, DoubleVector=list),
          gravityEffector=dict(GravBodyVector=list))
    names = types.SimpleNamespace(GGM03S_J2_only="j2", GGM03S="full")
    group("utilities", SimulationBaseClass=dict(SimBaseClass=Sim), simIncludeGravBody=dict(gravBodyFactory=GravFactory),
          simIncludeRW=dict(rwFactory=_missing("f")))
    mod("Basilisk.utilities.supportDataTools", __path__=[])
    mod("Basilisk.utilities.supportDataTools.dataFetcher", DataFile=types.SimpleNamespace(LocalGravData=names), get_path=str)
    if utilities:
        for name in ("macros", "orbitalMotion", "RigidBodyKinematics", "tleHandling"):  # tleHandling needs the one before it
            spec = importlib.util.spec_from_file_location(f"Basilisk.utilities.{name}", Path(utilities) / f"{name}.py")
            m = importlib.util.module_from_spec(spec)
            sys.modules[spec.name] = m
            setattr(sys.modules["Basilisk.utilities"], name, m)
            spec.loader.exec_module(m)
    return root
