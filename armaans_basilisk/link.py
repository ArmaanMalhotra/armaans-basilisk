"""RF downlink budget (Eb/N0 method), evaluated at every step with the simulated range and attitude.

Ported from Satsheet (Apache-2.0, same author), which follows the AMSAT/IARU Annotated Link Model v2.5.5:

  EIRP   = 10 log10(P) - L_line + G_tx - L_point(off-axis angle)                [dBW]
  C/N0   = EIRP - L_pol - FSPL - L_atm - L_iono - L_rain + G/T + 228.6          [dBHz]
  margin = C/N0 - 10 log10(R_b) - (Eb/N0)_required - L_implementation           [dB]

Added here: the transmit pointing loss comes from the spacecraft's simulated attitude (parabolic main-lobe
approximation, 12 (theta / beamwidth)^2 dB, floored), so a nadir-pointing patch antenna really does lose gain
near the horizon. Not modelled: ITU-R rain/gas statistics, interference, Doppler, ground antenna slew limits.
"""

from __future__ import annotations

import math

from .schema import RfLink

C = 299_792_458.0
BOLTZMANN_DB = -228.6  # dBW/K/Hz, rounded as in the AMSAT/IARU model
MAX_PATTERN_LOSS_DB = 25.0  # side/back-lobe floor for the parabolic main-lobe approximation

# Gas loss vs elevation below ~2 GHz (Ippolito 1986, Tables 3-3a-c, as tabulated by AMSAT/IARU)
ATM_LOSS = [(0, 10.2), (2.5, 4.6), (5, 2.1), (10, 1.1), (30, 0.4), (45, 0.3), (90, 0.0)]
# Rough growth of that table with frequency (GHz, factor). Engineering judgement, not ITU-R P.676.
ATM_FREQ_SCALE = [(2, 1.0), (4, 1.1), (8, 1.3), (12, 1.6), (18, 2.2), (22, 3.5), (30, 3.0), (40, 4.0)]


def interp(table, x: float) -> float:
    if x <= table[0][0]:
        return table[0][1]
    for (x0, y0), (x1, y1) in zip(table, table[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return table[-1][1]


def db(x: float) -> float:
    return 10 * math.log10(x)


def fspl_db(range_m: float, freq_hz: float) -> float:
    return 20 * math.log10(4 * math.pi * range_m * freq_hz / C)


def pattern_loss_db(off_axis_deg: float, beamwidth_deg: float) -> float:
    return min(MAX_PATTERN_LOSS_DB, 12 * (off_axis_deg / beamwidth_deg) ** 2)


class LinkModel:
    """Constants folded once; `cn0` and `best_mode` are called every step during a pass."""

    def __init__(self, link: RfLink):
        self.link = link
        self.f = link.frequency_MHz * 1e6
        self.eirp_peak = db(link.tx_power_W) - link.tx_line_loss_dB + link.tx_gain_dBi
        self.fixed_loss = link.polarization_loss_dB + link.ionospheric_loss_dB + link.rain_loss_dB + link.other_loss_dB
        self.atm_scale = interp(ATM_FREQ_SCALE, link.frequency_MHz / 1000)
        # fastest first: the first mode that closes is the best one
        self.modes = sorted(link.modes, key=lambda m: -m.rate_kbps)

    def atm_loss(self, el_deg: float) -> float:
        if self.link.atmospheric_loss_dB is not None:
            return self.link.atmospheric_loss_dB
        return interp(ATM_LOSS, el_deg) * self.atm_scale

    def cn0(self, range_m: float, el_deg: float, off_axis_deg: float | None, g_over_t: float | None) -> float:
        lk = self.link
        point = (lk.tx_pointing_loss_dB if off_axis_deg is None or lk.antenna_beamwidth_deg is None
                 else pattern_loss_db(off_axis_deg, lk.antenna_beamwidth_deg))
        gt = lk.station_g_over_t_dBK if g_over_t is None else g_over_t
        return (self.eirp_peak - point - self.fixed_loss - fspl_db(range_m, self.f) - self.atm_loss(el_deg)
                + gt - BOLTZMANN_DB)

    def margin(self, cn0: float, mode) -> float:
        return cn0 - db(mode.rate_kbps * 1e3) - mode.required_ebn0_dB - self.link.implementation_loss_dB

    def best_mode(self, cn0: float):
        """(net rate kbit/s, margin dB). Rate is 0 when no mode closes; the margin is then the most robust mode's."""
        for m in self.modes:
            mg = self.margin(cn0, m)
            if mg >= self.link.required_margin_dB:
                return m.rate_kbps * self.link.protocol_efficiency, mg
        return 0.0, max(self.margin(cn0, m) for m in self.modes)


# ---------------------------------------------------------------------- power flux density at the ground
# ITU Radio Regulations 2024 No. 21.16, Table 21-4 (same values in NTIA Manual Table 8.2.36):
# dB(W/m^2) in 4 kHz at arrival angle 0-5 deg, rising 0.5 dB/deg to 25 deg, then flat.
PFD_MASKS = [
    (2200.0, 2300.0, -154.0, -144.0, "S-band 2200-2300 MHz"),
    (8025.0, 8500.0, -150.0, -140.0, "X-band 8025-8500 MHz (Earth exploration / space research)"),
]


def pfd_limit(freq_mhz: float, el_deg: float) -> float | None:
    for lo, hi, a, b, _ in PFD_MASKS:
        if lo <= freq_mhz <= hi:
            return a if el_deg <= 5 else b if el_deg >= 25 else a + 0.5 * (el_deg - 5)
    return None


def slant_range_m(alt_m: float, el_deg: float, re_m: float = 6378137.0) -> float:
    e = math.radians(el_deg)
    return re_m * (math.sqrt(((re_m + alt_m) / re_m) ** 2 - math.cos(e) ** 2) - math.sin(e))


def pfd_check(link: RfLink, alt_km: float) -> dict | None:
    """Worst margin against the ITU mask, assuming peak EIRP in every direction (conservative) and free space."""
    if pfd_limit(link.frequency_MHz, 0) is None:
        return None
    eirp = db(link.tx_power_W) - link.tx_line_loss_dB + link.tx_gain_dBi
    # power is spread over the occupied bandwidth; a signal narrower than 4 kHz is all inside one reference band
    spread = db(max(1.0, link.occupied_bandwidth_kHz / 4.0))
    rows = []
    for el in range(0, 91, 5):
        pfd = eirp - db(4 * math.pi * slant_range_m(alt_km * 1e3, el) ** 2) - spread
        rows.append({"elevation_deg": el, "pfd_dBW_m2_4kHz": round(pfd, 2), "limit": pfd_limit(link.frequency_MHz, el)})
    worst = min(rows, key=lambda r: r["limit"] - r["pfd_dBW_m2_4kHz"])
    band = next(n for lo, hi, _, _, n in PFD_MASKS if lo <= link.frequency_MHz <= hi)
    return {"band": band, "margin_dB": round(worst["limit"] - worst["pfd_dBW_m2_4kHz"], 2),
            "worst_elevation_deg": worst["elevation_deg"], "rows": rows,
            "source": "ITU Radio Regulations 2024, No. 21.16, Table 21-4"}
