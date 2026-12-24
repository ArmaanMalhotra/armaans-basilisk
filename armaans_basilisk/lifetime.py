"""Orbital lifetime from drag decay, for a first look at post-mission disposal rules.

Ported from Satsheet (Apache-2.0, same author) and checked against its reference cases. Orbit-averaged decay
(King-Hele; Vallado 2013, sec. 9.6) with NRLMSIS 2.1 global-mean density. The atmosphere at 500 km is over 10x
denser at solar maximum than at minimum, so the density follows a dated 11-year solar cycle and every result is
given for a weak, an average and a strong future cycle. Constant levels are kept for cross-checks.
Not modelled: attitude changes, storms, co-rotation. NASA DAS remains the accepted tool for a filing.
"""

from __future__ import annotations

import math

import numpy as np

from .solar_flux import FORECAST, OBSERVED

MU = 3.986004418e14
RE_KM = 6378.137
YEAR_S = 365.25 * 86400
REENTRY_KM = 120.0
MAX_YEARS = 200.0
LEVELS = ("low", "moderate", "high")
LEVEL_INFO = {"low": "F10.7 = 70, Ap = 4 (solar minimum)", "moderate": "F10.7 = 140, Ap = 9 (cycle average)",
              "high": "F10.7 = 220, Ap = 20 (solar maximum)"}

# NRLMSIS 2.1 (pymsis 0.13.0, MIT) total mass density, global mean over latitude, local time and season
_ALT_KM = np.array([
    100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400,
    420, 440, 460, 480, 500, 520, 540, 560, 580, 600, 620, 640, 660, 680, 700, 720, 740, 760, 780, 800, 820,
    840, 860, 880, 900, 920, 940, 960, 980, 1000, 1100, 1200, 1300, 1400, 1500
])
_RHO = {
    "low": np.array([
        4.9507e-07, 7.6425e-08, 1.6292e-08, 5.8179e-09, 2.7288e-09, 1.4728e-09, 8.6399e-10, 5.3560e-10,
        3.4541e-10, 2.2954e-10, 1.5622e-10, 7.6556e-11, 3.9805e-11, 2.1686e-11, 1.2267e-11, 7.1537e-12,
        4.2764e-12, 2.6088e-12, 1.6187e-12, 1.0192e-12, 6.5019e-13, 4.1994e-13, 2.7456e-13, 1.8181e-13,
        1.2205e-13, 8.3183e-14, 5.7658e-14, 4.0729e-14, 2.9377e-14, 2.1673e-14, 1.6373e-14, 1.2672e-14,
        1.0044e-14, 8.1407e-15, 6.7352e-15, 5.6746e-15, 4.8565e-15, 4.2118e-15, 3.6932e-15, 3.2679e-15,
        2.9132e-15, 2.6128e-15, 2.3552e-15, 2.1319e-15, 1.9366e-15, 1.7645e-15, 1.6120e-15, 1.4761e-15,
        1.3545e-15, 1.2453e-15, 1.1471e-15, 7.7963e-16, 5.5047e-16, 4.0292e-16, 3.0516e-16, 2.3853e-16
    ]),
    "moderate": np.array([
        5.0559e-07, 7.8548e-08, 1.6912e-08, 6.0603e-09, 2.9217e-09, 1.6461e-09, 1.0185e-09, 6.7077e-10,
        4.6179e-10, 3.2854e-10, 2.3970e-10, 1.3496e-10, 8.0252e-11, 4.9670e-11, 3.1709e-11, 2.0751e-11,
        1.3859e-11, 9.4143e-12, 6.4865e-12, 4.5236e-12, 3.1877e-12, 2.2669e-12, 1.6251e-12, 1.1735e-12,
        8.5317e-13, 6.2421e-13, 4.5948e-13, 3.4027e-13, 2.5350e-13, 1.9003e-13, 1.4337e-13, 1.0889e-13,
        8.3304e-14, 6.4216e-14, 4.9909e-14, 3.9130e-14, 3.0967e-14, 2.4749e-14, 1.9985e-14, 1.6312e-14,
        1.3460e-14, 1.1229e-14, 9.4708e-15, 8.0731e-15, 6.9521e-15, 6.0448e-15, 5.3034e-15, 4.6915e-15,
        4.1816e-15, 3.7524e-15, 3.3876e-15, 2.1753e-15, 1.5008e-15, 1.0759e-15, 7.8948e-16, 5.8934e-16
    ]),
    "high": np.array([
        5.1736e-07, 8.0807e-08, 1.7598e-08, 6.3476e-09, 3.1622e-09, 1.8567e-09, 1.2004e-09, 8.2653e-10,
        5.9472e-10, 4.4187e-10, 3.3633e-10, 2.0537e-10, 1.3181e-10, 8.7626e-11, 5.9827e-11, 4.1718e-11,
        2.9595e-11, 2.1300e-11, 1.5519e-11, 1.1427e-11, 8.4922e-12, 6.3622e-12, 4.8007e-12, 3.6459e-12,
        2.7849e-12, 2.1386e-12, 1.6503e-12, 1.2793e-12, 9.9600e-13, 7.7860e-13, 6.1106e-13, 4.8141e-13,
        3.8071e-13, 3.0220e-13, 2.4080e-13, 1.9261e-13, 1.5466e-13, 1.2469e-13, 1.0095e-13, 8.2086e-14,
        6.7046e-14, 5.5021e-14, 4.5375e-14, 3.7613e-14, 3.1347e-14, 2.6270e-14, 2.2143e-14, 1.8775e-14,
        1.6017e-14, 1.3748e-14, 1.1875e-14, 6.2595e-15, 3.7858e-15, 2.5371e-15, 1.8190e-15, 1.3601e-15
    ]),
}
_LOG_RHO = {k: np.log(v) for k, v in _RHO.items()}


# Solar cycle. Up to about 2030: NOAA's observed flux, then NOAA's forecast (its low / mid / high curve per scenario).
# Later cycles: 11 years long, with the shape of the last complete one (cycle 24, 2008.9-2019.9) scaled to a peak.
SCENARIOS = {"weak": 146.0, "average": 180.0, "strong": 220.0}  # weak = a repeat of cycle 24, the weakest in a century
_PERIOD, _F_MIN = 11.0, 69.0
_KNOWN = {k: np.array(sorted({**OBSERVED, **FORECAST[k]}.items())).T for k in SCENARIOS}
_T_END = float(_KNOWN["average"][0][-1])
_c24 = np.array([v for v in sorted(OBSERVED.items()) if 2008.9 <= v[0] <= 2019.9]).T
_SHAPE_T = np.linspace(0, _PERIOD, 45)
_SHAPE = np.convolve(np.pad(np.interp(_SHAPE_T, _c24[0] - 2008.9, _c24[1]), 2, mode="edge"), np.ones(5) / 5, "valid")
_SHAPE = (_SHAPE - _SHAPE.min()) / (_SHAPE.max() - _SHAPE.min())


def f107(year: float, scenario: str) -> float:
    """10.7 cm solar flux (quarterly mean) for a decimal year."""
    if year <= _T_END:
        return float(np.interp(year, *_KNOWN[scenario]))
    return _F_MIN + (SCENARIOS[scenario] - _F_MIN) * float(np.interp((year - _T_END) % _PERIOD, _SHAPE_T, _SHAPE))


_F_NODES = (70.0, 140.0, 220.0)


def _log_rho_at(f: float) -> np.ndarray:
    """Log-density table interpolated in F10.7 between the three tabulated activity levels."""
    lo, mid, hi = (_LOG_RHO[k] for k in LEVELS)
    if f <= _F_NODES[1]:
        return lo + (mid - lo) * (f - _F_NODES[0]) / (_F_NODES[1] - _F_NODES[0])
    return mid + (hi - mid) * (f - _F_NODES[1]) / (_F_NODES[2] - _F_NODES[1])


def density(alt_km, level):
    """kg/m^3; log-linear between table nodes, extended with the last scale height outside them.
    `level` is a constant level name or a log-density table from `_log_rho_at`."""
    h, lr = _ALT_KM, _LOG_RHO[level] if isinstance(level, str) else level
    alt = np.asarray(alt_km, float)
    y = np.interp(alt, h, lr)
    y = np.where(alt > h[-1], lr[-1] + (alt - h[-1]) * (lr[-1] - lr[-2]) / (h[-1] - h[-2]), y)
    y = np.where(alt < h[0], lr[0] + (alt - h[0]) * (lr[1] - lr[0]) / (h[1] - h[0]), y)
    return np.exp(y)


_E = 2 * np.pi * np.arange(64) / 64
_COS_E = np.cos(_E)


def _rates(a: float, e: float, b: float, level) -> tuple[float, float]:
    """Orbit-averaged (da/dt, de/dt) for ballistic coefficient b = m / (Cd A)."""
    if e < 1e-4:
        return -float(density(a / 1e3 - RE_KM, level)) * math.sqrt(MU * a) / b, 0.0
    w = 1 - e * _COS_E
    r = a * w
    v = np.sqrt(MU * (2 / r - 1 / a))
    d = density(r / 1e3 - RE_KM, level)
    return (-float(np.mean(d * v**3 * w)) * a * a / (MU * b),
            -float(np.mean(d * v * (e + (_COS_E - e) / w) * w)) / b)


def decay(a_km: float, e: float, mass_kg: float, area_m2: float, cd: float, level: str,
          start_year: float | None = None) -> dict:
    """Integrate mean altitude down to re-entry. Returns years and an (years, altitude) history.
    `level` is a constant level (LEVELS), or a solar-cycle scenario (SCENARIOS) when `start_year` is given."""
    if (start_year is None) != (level in LEVELS):
        raise ValueError("Give start_year with a solar-cycle scenario, and only then")
    if min(mass_kg, area_m2, cd) <= 0:
        raise ValueError("Mass, drag area and drag coefficient must be positive")
    b = mass_kg / (cd * area_m2)
    a, t = a_km * 1e3, 0.0
    alt = a_km - RE_KM
    hist = [(0.0, alt)]
    scenario = level
    while alt > REENTRY_KM and t < MAX_YEARS * YEAR_S:
        if start_year is not None:
            level = _log_rho_at(f107(start_year + t / YEAR_S, scenario))
        k1 = _rates(a, e, b, level)
        dt = min((500 if alt < 250 else 2000) / max(1e-30, -k1[0]), 30 * 86400.0)
        k2 = _rates(a + dt / 2 * k1[0], max(0, e + dt / 2 * k1[1]), b, level)
        k3 = _rates(a + dt / 2 * k2[0], max(0, e + dt / 2 * k2[1]), b, level)
        k4 = _rates(a + dt * k3[0], max(0, e + dt * k3[1]), b, level)
        an = a + dt / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])
        e = max(0.0, e + dt / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]))
        altn = an / 1e3 - RE_KM
        if altn <= REENTRY_KM:
            t += dt * (alt - REENTRY_KM) / (alt - altn)
            hist.append((t / YEAR_S, REENTRY_KM))
            alt = REENTRY_KM
            break
        a, alt, t = an, altn, t + dt
        hist.append((t / YEAR_S, alt))
    capped = alt > REENTRY_KM
    return {"years": MAX_YEARS if capped else t / YEAR_S, "capped": capped, "history": hist}


def max_altitude_km(years: float, mass_kg: float, area_m2: float, cd: float, level: str,
                    start_year: float | None = None) -> float:
    """Highest circular altitude that re-enters within `years` (bisection, 1 km)."""
    lo, hi = 150.0, 1500.0
    while hi - lo > 1:
        mid = (lo + hi) / 2
        if decay(RE_KM + mid, 0.0, mass_kg, area_m2, cd, level, start_year)["years"] <= years:
            lo = mid
        else:
            hi = mid
    return lo
