"""Scenario file format (schema v1).

One scenario = one YAML or JSON file. The Pydantic models below are the single source of
truth: they validate files, generate the JSON Schema the browser forms are built from, and
document every field. Units are in the field names (SI, except angles in degrees, battery
energy in watt-hours, and times as ISO-8601 UTC).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SCHEMA_VERSION = "1.0.0"

Vec3 = Annotated[list[float], Field(min_length=3, max_length=3)]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


def _epoch(v: datetime) -> datetime:
    """UTC, and inside the years the ephemerides, leap seconds and solar-flux tables are good for."""
    v = v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v.astimezone(timezone.utc)
    if not 1990 <= v.year <= 2060:
        raise ValueError("The date must be between 1990 and 2060")
    return v


# ----------------------------------------------------------------------------- simulation
class Simulation(_Model):
    start_utc: datetime = Field(
        default=datetime(2027, 3, 21, 0, 0, 0, tzinfo=timezone.utc),
        description="Simulation start (epoch), UTC.",
    )
    duration_hours: float = Field(24.0, gt=0, le=24 * 30, description="How long to simulate.")
    step_s: float = Field(
        10.0, gt=0, le=600,
        description="Integration step. 5-30 s is fine for ideal pointing; use <=1 s for reaction-wheel control. "
                    "It is reduced automatically when the orbit or tumble rate needs a finer one.",
    )
    output_step_s: Optional[float] = Field(
        None, gt=0, le=3600, description="Spacing of saved samples (defaults to the step, at most 30 s)."
    )

    @field_validator("start_utc")
    @classmethod
    def _utc(cls, v):
        return _epoch(v)


# ---------------------------------------------------------------------------- environment
class Environment(_Model):
    gravity: Literal["point_mass", "j2", "spherical_harmonics"] = Field(
        "j2", description="Earth gravity model. 'spherical_harmonics' uses GGM03S to the chosen degree."
    )
    gravity_degree: int = Field(4, ge=2, le=60, description="Degree/order for spherical harmonics.")
    sun_gravity: bool = Field(True, description="Include the Sun as a third body.")
    moon_gravity: bool = Field(True, description="Include the Moon as a third body.")
    drag: bool = Field(False, description="Atmospheric drag (NRLMSIS 2.1 average density for the date's solar activity).")
    drag_coefficient: float = Field(2.2, gt=0, le=4)
    drag_area_m2: float = Field(0.03, gt=0, description="Cross-section area facing the flow.")


# ---------------------------------------------------------------------------------- orbit
class KeplerianOrbit(_Model):
    type: Literal["keplerian"] = "keplerian"
    altitude_km: Optional[float] = Field(
        550.0, gt=100, description="Circular-equivalent altitude. Ignored if semi_major_axis_km is set."
    )
    semi_major_axis_km: Optional[float] = Field(None, gt=6478)
    eccentricity: float = Field(0.0, ge=0, lt=0.95)
    inclination_deg: float = Field(97.6, ge=0, le=180)
    raan_deg: float = Field(0.0, ge=-360, le=360, description="Right ascension of the ascending node.")
    arg_perigee_deg: float = Field(0.0, ge=-360, le=360)
    true_anomaly_deg: float = Field(0.0, ge=-360, le=360)

    @model_validator(mode="after")
    def _need_size(self):
        if self.semi_major_axis_km is None and self.altitude_km is None:
            raise ValueError("Give either altitude_km or semi_major_axis_km")
        return self


class SunSynchronousOrbit(_Model):
    type: Literal["sun_synchronous"] = "sun_synchronous"
    altitude_km: float = Field(550.0, gt=150, lt=6000)
    ltan_hours: float = Field(
        10.5, ge=0, lt=24, description="Mean local time of the ascending node (e.g. 10.5 = 10:30 am)."
    )
    true_anomaly_deg: float = Field(0.0, ge=-360, le=360)


class TleOrbit(_Model):
    type: Literal["tle"] = "tle"
    line1: str = Field(..., description="TLE line 1")
    line2: str = Field(..., description="TLE line 2")
    name: Optional[str] = None
    note: str = Field(
        "The TLE sets the starting state only; Basilisk then propagates numerically (not SGP4).",
        description="Read-only reminder.",
    )


class StateVectorOrbit(_Model):
    """A position and velocity at one instant, e.g. a launch provider's separation state or a GNSS fix."""

    type: Literal["state_vector"] = "state_vector"
    epoch_utc: datetime = Field(..., description="Time of the state, UTC. The simulation starts here.")
    frame: Literal["ECEF", "EME2000"] = Field(
        "ECEF", description="ECEF = WGS84 Earth-fixed with Earth-relative velocity; EME2000 = inertial J2000.")
    position_m: Vec3
    velocity_m_s: Vec3

    @field_validator("epoch_utc")
    @classmethod
    def _utc(cls, v):
        return _epoch(v)


Orbit = Annotated[Union[KeplerianOrbit, SunSynchronousOrbit, TleOrbit, StateVectorOrbit], Field(discriminator="type")]


# ----------------------------------------------------------------------------- spacecraft
class PointingRule(_Model):
    when: Literal["ground_pass", "target_access"] = Field(
        "ground_pass", description="Turn when a downlink station (ground_pass) or an imaging target (target_access) is in reach.")
    axis_body: Vec3 = Field([0.0, 0.0, 1.0], description="Body axis to aim at it: the antenna or the camera.")
    tolerance_deg: float = Field(5.0, gt=0, le=90, description="Counts as on target within this angle. Cameras stay off, and "
                                                             "a fixed-rate downlink stops, outside it.")


class Attitude(_Model):
    mode: Literal["sun_pointing", "nadir_pointing", "inertial", "ground_station_tracking", "tumbling"] = Field(
        "sun_pointing", description="What the spacecraft points at."
    )
    pointing_axis_body: Vec3 = Field(
        [0.0, 0.0, 1.0],
        description="Body axis aimed at the target (sun, nadir, or ground station).",
    )
    secondary_axis_body: Vec3 = Field(
        [1.0, 0.0, 0.0],
        description="Nadir mode only: body axis aligned with the direction of flight.",
    )
    inertial_mrp: Vec3 = Field([0.0, 0.0, 0.0], description="Inertial mode only: fixed attitude (MRP sigma_BN).")
    target_station: Optional[str] = Field(
        None, description="Ground-station tracking only: name of the station to track (default: first)."
    )
    tumble_rate_deg_s: Vec3 = Field([0.5, -0.3, 0.2], description="Tumbling mode only: initial body rates.")
    tumble_start_mrp: Vec3 = Field([0.0, 0.0, 0.0], description="Tumbling mode only: attitude at the start (MRP sigma_BN).")
    plan: list[PointingRule] = Field(
        default_factory=list, max_length=2, description="Turns away from the mode above, highest priority first. "
        "Empty = one attitude for the whole mission.")
    slew_rate_deg_s: float = Field(1.0, gt=0.01, le=20, description="Fastest turn the plan may ask for.")
    control: Literal["ideal", "reaction_wheels"] = Field(
        "ideal",
        description=(
            "'ideal' = the attitude follows the pointing law exactly (fast, good for power studies). "
            "'reaction_wheels' = closed-loop MRP feedback with 3 reaction wheels (slower, shows pointing error)."
        ),
    )
    wheel_max_torque_Nm: float = Field(0.002, gt=0, description="Reaction-wheel torque limit.")
    wheel_max_momentum_Nms: float = Field(0.05, gt=0)
    wheel_power_W: float = Field(0.3, ge=0, description="Baseline electrical draw per wheel.")
    control_gain_K: float = Field(0.0005, gt=0, description="MRP feedback proportional gain.")
    control_gain_P: float = Field(0.01, gt=0, description="MRP feedback rate gain.")


class SolarPanel(_Model):
    name: str = "panel"
    normal_body: Vec3 = Field([0.0, 0.0, 1.0], description="Outward panel normal in body axes.")
    area_m2: float = Field(0.06, gt=0, le=200)
    efficiency: float = Field(0.28, gt=0, le=0.5, description="Cell efficiency x packing factor.")
    mount: Literal["auto", "body", "wing"] = Field(
        "auto", description="How it is drawn: flat on the body, or on a wing that folds out. 'auto' = a wing if it is larger than "
        "the face it sits on. Does not change the physics.")


class Load(_Model):
    name: str = "bus"
    power_W: float = Field(2.0, ge=0, le=10000)
    when: Literal["always", "sunlight", "eclipse", "ground_pass", "target_access", "never"] = Field(
        "always", description="When this load is switched on (target_access = over an imaging target)."
    )
    min_soc: float = Field(0.0, ge=0, le=1, description="Load shedding: switch off below this state of charge "
                           "(back on 5 points above it). 0 = never shed.")
    data_rate_kbps: float = Field(0.0, ge=0, le=1e7, description="Data produced while on (kbit/s). >0 makes this a payload.")
    payload_type: Optional[Literal["camera", "radar", "radio", "laser", "sensor"]] = Field(
        None, description="Marks this as a payload and sets how it is drawn. Blank = an ordinary power user.")
    mounted_on_body: Optional[Vec3] = Field(
        None, description="Side of the body the payload sits on and looks out of. Drawn only: the pointing settings aim it.")


class Battery(_Model):
    capacity_Wh: float = Field(40.0, gt=0, le=100000)
    initial_soc: float = Field(0.9, ge=0, le=1, description="Initial state of charge, 0-1.")
    min_soc_alarm: float = Field(0.3, ge=0, le=1, description="Flag runs where charge drops below this.")


class PowerLosses(_Model):
    """Share of the energy that survives each step between the panels and the loads. 1 = no loss."""

    array_to_bus: float = Field(1.0, gt=0.1, le=1, description="Array regulator and power distribution, up to the loads.")
    battery_charge: float = Field(1.0, gt=0.1, le=1, description="Charge regulator and energy lost inside the battery while charging.")
    battery_discharge: float = Field(1.0, gt=0.1, le=1, description="Battery and discharge regulator, up to the loads.")

    @property
    def any(self) -> bool:
        return min(self.array_to_bus, self.battery_charge, self.battery_discharge) < 1


# Wertz & Larson, Space Mission Analysis and Design, 3rd ed., section 11.4: direct energy transfer delivers about 0.85 of the
# array output to the loads by day and 0.65 through the battery (0.65 / 0.85 = 0.765, split evenly between charge and discharge).
TEXTBOOK_LOSSES = {"array_to_bus": 0.85, "battery_charge": 0.875, "battery_discharge": 0.875}


class LinkMode(_Model):
    rate_kbps: float = Field(..., gt=0, le=1e7, description="Information bit rate (after error-correction coding).")
    required_ebn0_dB: float = Field(..., ge=-5, le=40, description="Eb/N0 needed at your target error rate.")


class RfLink(_Model):
    """RF link budget. When present, each pass's data rate comes from range, attitude and margin."""

    frequency_MHz: float = Field(2245.0, gt=30, le=50000)
    tx_power_W: float = Field(1.0, gt=0, le=1000, description="RF power into the antenna line (not DC power draw).")
    tx_line_loss_dB: float = Field(1.0, ge=0, le=30)
    tx_gain_dBi: float = Field(6.0, ge=-20, le=60, description="Peak transmit antenna gain.")
    antenna_axis_body: Vec3 = Field([0.0, 0.0, 1.0], description="Direction the antenna points, body axes.")
    antenna_beamwidth_deg: Optional[float] = Field(
        80.0, gt=0, le=360, description="Half-power (-3 dB) full beamwidth. Blank = ignore attitude and use the fixed "
        "pointing loss below.")
    tx_pointing_loss_dB: float = Field(0.0, ge=0, le=40, description="Used only when the beamwidth is blank.")
    polarization_loss_dB: float = Field(0.5, ge=0, le=30)
    atmospheric_loss_dB: Optional[float] = Field(None, ge=0, le=100, description="Blank = estimate from elevation.")
    ionospheric_loss_dB: float = Field(0.1, ge=0, le=30)
    rain_loss_dB: float = Field(0.0, ge=0, le=100)
    other_loss_dB: float = Field(0.0, ge=0, le=60, description="Ground antenna pointing and anything else.")
    station_g_over_t_dBK: float = Field(10.0, ge=-60, le=60, description="Default G/T; each station can override it.")
    implementation_loss_dB: float = Field(1.5, ge=0, le=20)
    required_margin_dB: float = Field(3.0, ge=0, le=30, description="Transmit only when the margin is at least this.")
    protocol_efficiency: float = Field(0.9, gt=0, le=1, description="Payload bits / information bits (framing, retries).")
    occupied_bandwidth_kHz: float = Field(2000.0, gt=0, le=1e7, description="For the power-flux-density check only.")
    modes: list[LinkMode] = Field(
        default_factory=lambda: [LinkMode(rate_kbps=1000.0, required_ebn0_dB=4.5)], min_length=1, max_length=40,
        description="One entry = fixed rate. Several = adaptive: the fastest mode that keeps the margin is used.")

    @field_validator("antenna_axis_body")
    @classmethod
    def _axis(cls, v):
        if sum(x * x for x in v) < 1e-12:
            raise ValueError("antenna_axis_body has zero length")
        return v


class Comms(_Model):
    enabled: bool = Field(False, description="Model onboard storage and downlink to the ground stations.")
    downlink_rate_kbps: float = Field(9.6, gt=0, le=1e7, description="Downlink rate during a pass (kbit/s).")
    transmitter_power_W: float = Field(4.0, ge=0, le=10000, description="Extra power drawn while transmitting.")
    storage_capacity_MB: float = Field(1000.0, gt=0, le=1e8, description="Onboard storage (megabytes).")
    initial_storage_MB: float = Field(0.0, ge=0, description="Data already stored at the start (MB).")
    housekeeping_kbps: float = Field(0.5, ge=0, le=1e6, description="Telemetry produced all the time (kbit/s).")
    min_soc: float = Field(0.0, ge=0, le=1, description="Do not transmit below this state of charge.")
    stations: Optional[list[str]] = Field(None, description="Stations used for downlink (default: all).")
    band: Optional[Literal["uhf", "s_band", "x_band"]] = Field(
        None, description="Radio band, which sets the antenna drawn and the width of its beam. Blank = from the link's frequency, "
        "or from the data rate.")
    antenna_side_body: Optional[Vec3] = Field(
        None, description="Side the antenna is drawn on when there is no link budget. Blank = the axis aimed at stations.")
    acquisition_s: float = Field(0.0, ge=0, le=600, description="Time lost at the start of each contact (lock, handshake).")
    link: Optional[RfLink] = Field(None, description="RF link budget. If set, it replaces downlink_rate_kbps.")


# Body sizes in metres (x, y, z) and typical mass. 1U-12U: CubeSat Design Specification rev. 14.1. 16U: 454 mm rails, KosmoLab
# deployer data. 50 kg: BlackSky Global-1 to 4 (FCC filing SAT-MOD-20190314-00015; 56 kg, eoPortal). 100 kg: SkySat-C (110 kg, ESA and
# eoPortal). 200 kg: the ESPA secondary-payload envelope, 24 x 28 x 38 in and 181 kg.
BODY_SIZES_M = {
    "1U": (0.1, 0.1, 0.1135), "3U": (0.1, 0.1, 0.3405), "6U": (0.2263, 0.1, 0.366), "12U": (0.2263, 0.2263, 0.366),
    "16U": (0.2263, 0.2263, 0.454), "50kg": (0.55, 0.67, 0.86), "100kg": (0.6, 0.6, 0.95), "200kg": (0.61, 0.71, 0.965),
}


class Spacecraft(_Model):
    name: str = "MySat"
    form_factor: Literal["1U", "3U", "6U", "12U", "16U", "50kg", "100kg", "200kg", "custom"] = "3U"
    dimensions_m: Optional[Annotated[list[Annotated[float, Field(gt=0.01, le=20)]], Field(min_length=3, max_length=3)]] = Field(
        None, description="Body width, depth and height along x, y and z. Blank = the usual size for the form factor.")
    mass_kg: float = Field(4.0, gt=0, le=20000)
    inertia_kg_m2: Annotated[list[Vec3], Field(min_length=3, max_length=3)] = Field(
        [[0.033, 0.0, 0.0], [0.0, 0.033, 0.0], [0.0, 0.0, 0.0067]],
        description="Inertia tensor about the centre of mass, body axes.",
    )
    attitude: Attitude = Field(default_factory=Attitude)
    solar_panels: list[SolarPanel] = Field(default_factory=lambda: [SolarPanel()])
    panels_at_end_of_life: bool = Field(False, description="The panel efficiencies already include ageing, so the design review "
                                                           "does not reduce them again.")
    loads: list[Load] = Field(default_factory=lambda: [Load()])
    battery: Battery = Field(default_factory=Battery)
    power_losses: PowerLosses = Field(default_factory=PowerLosses)
    comms: Comms = Field(default_factory=Comms)

    def body_size_m(self) -> Optional[tuple[float, float, float]]:
        """Body dimensions, or None when a custom body has not been given any."""
        return tuple(self.dimensions_m) if self.dimensions_m else BODY_SIZES_M.get(self.form_factor)

    @field_validator("inertia_kg_m2")
    @classmethod
    def _sym(cls, v):
        for i in range(3):
            if v[i][i] <= 0:
                raise ValueError("Inertia diagonal entries must be positive")
            for j in range(3):
                if abs(v[i][j] - v[j][i]) > 1e-9 * max(1.0, abs(v[i][j])):
                    raise ValueError("Inertia tensor must be symmetric")
        import numpy as np

        p = np.linalg.eigvalsh(np.array(v))
        if p[0] <= 0 or p[0] + p[1] < p[2] * (1 - 1e-6):
            raise ValueError("No real object has this inertia: the principal moments must be positive, and the two smaller "
                             f"ones must add up to at least the largest (got {p[0]:.4g}, {p[1]:.4g}, {p[2]:.4g})")
        return v


# ------------------------------------------------------------------------ ground stations
class GroundStation(_Model):
    name: str
    lat_deg: float = Field(..., ge=-90, le=90)
    lon_deg: float = Field(..., ge=-180, le=360)
    alt_m: float = Field(0.0, ge=-500, le=9000)
    min_elevation_deg: float = Field(10.0, ge=0, le=89)
    g_over_t_dBK: Optional[float] = Field(None, ge=-60, le=60, description="Receive G/T for the RF link budget.")


# --------------------------------------------------------------------------- monte carlo
class Dispersion(_Model):
    parameter: Literal[
        "battery.initial_soc",
        "battery.capacity_Wh",
        "panels.efficiency_scale",
        "panels.area_scale",
        "loads.power_scale",
        "spacecraft.mass_kg",
        "orbit.raan_deg",
        "orbit.altitude_km",
        "orbit.inclination_deg",
        "orbit.true_anomaly_deg",
        "orbit.ltan_hours",
        "simulation.start_offset_days",
        "attitude.pointing_error_deg",
        "payloads.data_rate_scale",
        "comms.downlink_rate_kbps",
        "comms.storage_capacity_MB",
    ]
    distribution: Literal["normal", "uniform"] = "normal"
    mean: Optional[float] = Field(None, description="Normal: centre (defaults to the nominal value / 1.0 for scales).")
    sigma: Optional[float] = Field(None, ge=0, description="Normal: standard deviation.")
    low: Optional[float] = None
    high: Optional[float] = None

    @model_validator(mode="after")
    def _check(self):
        if self.distribution == "normal" and self.sigma is None:
            raise ValueError(f"{self.parameter}: normal distribution needs sigma")
        if self.distribution == "uniform" and (self.low is None or self.high is None):
            raise ValueError(f"{self.parameter}: uniform distribution needs low and high")
        if self.distribution == "uniform" and self.low > self.high:
            raise ValueError(f"{self.parameter}: low must be <= high")
        return self


class MonteCarlo(_Model):
    runs: int = Field(100, ge=2, le=5000)
    seed: int = Field(12345, ge=0, le=2**63)
    dispersions: list[Dispersion] = Field(default_factory=list)


SweepParam = Literal[
    "battery.initial_soc", "battery.capacity_Wh", "panels.efficiency_scale", "panels.area_scale",
    "loads.power_scale", "spacecraft.mass_kg", "orbit.raan_deg", "orbit.altitude_km", "orbit.inclination_deg",
    "orbit.true_anomaly_deg", "orbit.ltan_hours", "simulation.start_offset_days", "attitude.pointing_error_deg",
    "payloads.data_rate_scale", "comms.downlink_rate_kbps", "comms.storage_capacity_MB",
]


class SweepAxis(_Model):
    parameter: SweepParam
    values: list[float] = Field(..., min_length=1, max_length=50)


class Sweep(_Model):
    axes: list[SweepAxis] = Field(default_factory=list, max_length=2, description="1 axis = line sweep, 2 = grid.")


class Target(_Model):
    name: str = Field(..., min_length=1, max_length=80)
    lat_deg: float = Field(..., ge=-90, le=90)
    lon_deg: float = Field(..., ge=-180, le=360)
    alt_m: float = Field(0.0, ge=-500, le=9000)
    min_elevation_deg: float = Field(60.0, ge=0, le=90, description="Satellite must be this high in the target's sky.")
    min_sun_elevation_deg: Optional[float] = Field(
        None, ge=-90, le=89, description="Sun must be this high at the target for an access to count (daylight imaging). "
        "Blank = day or night.")


class Failure(_Model):
    type: Literal["panel_failure", "panel_degradation", "battery_capacity_loss", "load_stuck_on",
                  "load_failure", "station_outage", "transmitter_failure"]
    target: Optional[str] = Field(None, description="Panel / load / station name (blank = all of them).")
    start_hours: float = Field(0.0, ge=0)
    end_hours: Optional[float] = Field(None, ge=0, description="Blank = until the end of the run.")
    fraction: float = Field(0.3, ge=0, le=1, description="Degradation / capacity-loss fraction.")


class Mission(_Model):
    """Used by the licensing pre-assessment, not by the simulation."""

    primary_mission_years: float = Field(2.0, ge=0, le=30, description="Time from deployment to end of mission.")
    collision_avoidance: bool = Field(False, description="Can manoeuvre to avoid collisions.")
    propulsive_disposal: bool = Field(False, description="Disposal relies on propulsion, not drag alone.")
    smallest_dimension_cm: float = Field(10.0, gt=0, le=5000, description="Stowed, excluding deployables.")
    satellites_in_application: int = Field(1, ge=1, le=100000)
    disposal_drag_area_m2: Optional[float] = Field(
        None, gt=0, le=10000, description="Average area during decay. Blank = use the environment drag area.")


# ------------------------------------------------------------------------------- top level
class Scenario(_Model):
    schema_version: str = Field(SCHEMA_VERSION, description="Scenario file format version.")
    name: str = Field("Untitled scenario")
    description: str = ""
    simulation: Simulation = Field(default_factory=Simulation)
    environment: Environment = Field(default_factory=Environment)
    orbit: Orbit = Field(default_factory=KeplerianOrbit)
    spacecraft: Spacecraft = Field(default_factory=Spacecraft)
    ground_stations: list[GroundStation] = Field(
        default_factory=lambda: [GroundStation(name="Chicago", lat_deg=41.789, lon_deg=-87.600, alt_m=180)]
    )
    targets: list[Target] = Field(default_factory=list, description="Imaging / observation targets.")
    failures: list[Failure] = Field(default_factory=list, description="Injected faults (time-windowed).")
    mission: Mission = Field(default_factory=Mission)
    monte_carlo: MonteCarlo = Field(default_factory=MonteCarlo)
    sweep: Sweep = Field(default_factory=Sweep)

    @model_validator(mode="after")
    def _cross_checks(self):
        att = self.spacecraft.attitude
        if att.mode == "ground_station_tracking":
            if not self.ground_stations:
                raise ValueError("Ground-station tracking needs at least one ground station")
            if att.target_station and att.target_station not in [g.name for g in self.ground_stations]:
                raise ValueError(f"target_station '{att.target_station}' is not in ground_stations")
        names = [g.name for g in self.ground_stations]
        if len(set(names)) != len(names):
            raise ValueError("Ground station names must be unique")
        if att.control == "reaction_wheels" and self.simulation.step_s > 1.0:
            raise ValueError("Reaction-wheel control needs step_s <= 1 s (use 'ideal' control for bigger steps)")
        if att.mode == "tumbling" and att.control == "reaction_wheels":
            raise ValueError("Tumbling mode has no controller; set control to 'ideal'")
        if att.plan:
            if att.mode == "tumbling":
                raise ValueError("A tumbling satellite cannot follow a pointing plan; remove the plan or change the mode")
            if len({r.when for r in att.plan}) != len(att.plan):
                raise ValueError("The pointing plan has two rules for the same event")
            for r in att.plan:
                if r.when == "ground_pass" and not self.ground_stations:
                    raise ValueError("The pointing plan turns to ground stations but there are none")
                if r.when == "target_access" and not self.targets:
                    raise ValueError("The pointing plan turns to imaging targets but there are none")
        tnames = [g.name for g in self.targets]
        if len(set(tnames)) != len(tnames):
            raise ValueError("Target names must be unique")
        loads = self.spacecraft.loads
        if len({ld.name for ld in loads}) != len(loads):
            raise ValueError("Load names must be unique")
        if self.spacecraft.comms.enabled and any(ld.name == "transmitter" for ld in loads):
            raise ValueError("The name 'transmitter' is taken by the comms transmitter; rename that load")
        if len({p.name for p in self.spacecraft.solar_panels}) != len(self.spacecraft.solar_panels):
            raise ValueError("Solar panel names must be unique")
        if set(names) & set(tnames):
            raise ValueError(f"'{sorted(set(names) & set(tnames))[0]}' is both a ground station and a target; rename one")
        if any(ld.when == "target_access" for ld in loads) and not self.targets:
            raise ValueError("A load runs on 'target_access' but there are no targets")
        if self.spacecraft.comms.enabled and self.spacecraft.comms.stations:
            for n in self.spacecraft.comms.stations:
                if n not in names:
                    raise ValueError(f"comms station '{n}' is not in ground_stations")
        pnames = {p.name for p in self.spacecraft.solar_panels}
        for f in self.failures:
            pool = {"panel_failure": pnames, "panel_degradation": pnames, "load_stuck_on": {ld.name for ld in loads},
                    "load_failure": {ld.name for ld in loads}, "station_outage": set(names)}.get(f.type)
            if f.target and pool is not None and f.target not in pool:
                raise ValueError(f"failure {f.type}: '{f.target}' does not exist")
            if f.end_hours is not None and f.end_hours < f.start_hours:
                raise ValueError(f"failure {f.type}: end_hours is before start_hours")
        if len({a.parameter for a in self.sweep.axes}) != len(self.sweep.axes):
            raise ValueError("Sweep axes must use different parameters")
        steps = self.simulation.duration_hours * 3600 / self.simulation.step_s
        if steps > 3_000_000:
            raise ValueError(f"Too many steps ({steps:.0f}); increase step_s or shorten the duration")
        return self


def scenario_json_schema() -> dict:
    return Scenario.model_json_schema()
