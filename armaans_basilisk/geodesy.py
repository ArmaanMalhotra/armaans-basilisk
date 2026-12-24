"""WGS84 ground-site geometry for Basilisk's groundLocation.

Basilisk's groundLocation measures elevation from the *geocentric* vertical (the line through the Earth's
centre). Real elevation angles are measured from the *geodetic* vertical (normal to the WGS84 ellipsoid),
which leans up to 0.19 deg away from it, and `specifyLocation` also puts the site on a sphere (up to 21 km
too high near the poles). We place the site at its true WGS84 position with `specifyLocationPCPF` and then
rotate Basilisk's azimuth/elevation into the geodetic horizon frame. The rotation is exact, not a fit.
"""

from __future__ import annotations

import math

import numpy as np

WGS84_A = 6378137.0
WGS84_F = 1 / 298.257223563
WGS84_E2 = WGS84_F * (2 - WGS84_F)


def geodetic_to_ecef(lat_deg: float, lon_deg: float, alt_m: float) -> np.ndarray:
    la, lo = math.radians(lat_deg), math.radians(lon_deg)
    n = WGS84_A / math.sqrt(1 - WGS84_E2 * math.sin(la) ** 2)
    return np.array([(n + alt_m) * math.cos(la) * math.cos(lo), (n + alt_m) * math.cos(la) * math.sin(lo),
                     (n * (1 - WGS84_E2) + alt_m) * math.sin(la)])


def vertical_tilt_rad(lat_deg: float, alt_m: float) -> float:
    """Signed angle from the geocentric to the geodetic vertical, positive towards north."""
    r = geodetic_to_ecef(lat_deg, 0.0, alt_m)
    return math.radians(lat_deg) - math.atan2(r[2], math.hypot(r[0], r[1]))


def to_geodetic_horizon(el_rad, az_rad, tilt_rad: float):
    """Geocentric-horizon elevation/azimuth (azimuth from north, clockwise) -> geodetic horizon (radians)."""
    up = np.sin(el_rad)
    north = np.cos(el_rad) * np.cos(az_rad)
    east = np.cos(el_rad) * np.sin(az_rad)
    c, s = math.cos(tilt_rad), math.sin(tilt_rad)
    up_d = c * up + s * north
    north_d = c * north - s * up
    return np.arcsin(np.clip(up_d, -1.0, 1.0)), np.arctan2(east, north_d) % (2 * math.pi)


# --------------------------------------------------------------------------- Earth rotation
# Basilisk's default Earth frame (SPICE IAU_EARTH, pck00010) is a low-precision model: its prime meridian is
# W = 190.147 + 360.9856235 d (d in TDB days), which in the late 2020s is about 0.09 deg (10 km at the equator)
# away from the real Earth. The offset is almost constant during a run, so one rotation about the pole fixes it.
_LEAPS = [(2017, 1, 37), (2015, 7, 36), (2012, 7, 35), (2009, 1, 34), (2006, 1, 33), (1999, 1, 32)]


def tai_minus_utc(dt) -> int:
    for y, m, n in _LEAPS:
        if (dt.year, dt.month) >= (y, m):
            return n
    return 32


def iau_earth_offset_rad(dt) -> float:
    """Angle to add to an IAU_EARTH longitude to get the true (ITRF) longitude's rotation, i.e. how far the real
    Greenwich meridian is *east* of the IAU_EARTH one at `dt`. Uses GMST (IAU 1982, UT1 taken as UTC).
    Nutation in right ascension cancels here (GMST and the inertial node shift together). Left out: DUT1
    (< 0.004 deg), nutation of the pole (< 0.003 deg) and polar motion; together a few hundred metres."""
    d_ut = dt.timestamp() / 86400.0 + 2440587.5 - 2451545.0
    d_tdb = d_ut + (tai_minus_utc(dt) + 32.184) / 86400.0
    T = d_tdb / 36525.0
    gmst = 280.46061837 + 360.98564736629 * d_ut + 0.000387933 * T * T
    # node of the equator of date on the J2000 equator sits at right ascension-of-date 90 deg + z (z = 0.6406 deg/cy)
    w_true = gmst - 90.0 - 0.6406161 * T
    w_iau = 190.147 + 360.9856235 * d_tdb
    return math.radians((w_true - w_iau + 180.0) % 360.0 - 180.0)


def rot_z(vec, ang_rad: float) -> np.ndarray:
    """Rotate vector(s) (..., 3) by +ang about z."""
    v = np.asarray(vec, float)
    c, s = math.cos(ang_rad), math.sin(ang_rad)
    return np.stack([c * v[..., 0] - s * v[..., 1], s * v[..., 0] + c * v[..., 1], v[..., 2]], axis=-1)


def site_in_basilisk_frame(lat_deg: float, lon_deg: float, alt_m: float, offset_rad: float) -> np.ndarray:
    """WGS84 site expressed in Basilisk's IAU_EARTH frame so that its *inertial* position is the true one."""
    return rot_z(geodetic_to_ecef(lat_deg, lon_deg, alt_m), offset_rad)


# ----------------------------------------------------------------- Earth-fixed <-> EME2000 (J2000) states
OMEGA_EARTH = 7.292115146706979e-5  # rad/s


def _r1(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, s], [0, -s, c]])


def _r2(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]])


def _r3(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]])


def eme2000_to_ecef_matrix(dt) -> np.ndarray:
    """IAU 1976 precession + the four largest IAU 1980 nutation terms + sidereal time. UT1 is taken as UTC and
    polar motion is ignored; the result is within about 50 m of ITRF when |DUT1| < 0.1 s."""
    d_ut = dt.timestamp() / 86400.0 + 2440587.5 - 2451545.0
    T = (d_ut + (tai_minus_utc(dt) + 32.184) / 86400.0) / 36525.0
    asec = math.radians(1 / 3600)
    zeta = (2306.2181 * T + 0.30188 * T**2) * asec
    z = (2306.2181 * T + 1.09468 * T**2) * asec
    theta = (2004.3109 * T - 0.42665 * T**2) * asec
    om = math.radians(125.04452 - 1934.136261 * T)
    ls = math.radians(2 * (280.4665 + 36000.7698 * T))
    lm = math.radians(2 * (218.3165 + 481267.8813 * T))
    dpsi = (-17.20 * math.sin(om) - 1.32 * math.sin(ls) - 0.23 * math.sin(lm) + 0.21 * math.sin(2 * om)) * asec
    deps = (9.20 * math.cos(om) + 0.57 * math.cos(ls) + 0.10 * math.cos(lm) - 0.09 * math.cos(2 * om)) * asec
    eps = math.radians(23.439291 - 0.0130042 * T)
    prec = _r3(-z) @ _r2(theta) @ _r3(-zeta)
    nut = _r1(-(eps + deps)) @ _r3(-dpsi) @ _r1(eps)
    gast = math.radians((280.46061837 + 360.98564736629 * d_ut + 0.000387933 * T * T) % 360) + dpsi * math.cos(eps)
    return _r3(gast) @ nut @ prec


def ecef_state_to_eme2000(dt, r_ecef_m, v_ecef_m_s) -> tuple[np.ndarray, np.ndarray]:
    """Earth-relative ECEF state -> inertial EME2000 state."""
    R = eme2000_to_ecef_matrix(dt)
    r = np.asarray(r_ecef_m, float)
    v = np.asarray(v_ecef_m_s, float) + np.cross([0, 0, OMEGA_EARTH], r)
    return R.T @ r, R.T @ v
