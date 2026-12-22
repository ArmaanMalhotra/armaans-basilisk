# 01: Basilisk and Vizard, a deep dive

*Research date: 21 December 2026. Version numbers, star counts and activity figures are as of that date.*
*Method: I read the Basilisk documentation site, the `AVSLab/basilisk` and `AVSLab/vizard` GitHub repositories (shallow clones of `develop`/`master`, read as data and never run), PyPI metadata, the GHCR container registry, papers and community projects. I downloaded the `bsk` wheel only to check its size. Nothing was installed or executed.*

---

## Plain-English summary (for the founder)

- **Basilisk already has nearly all the physics our version 1 needs**: orbits (including Earth's oblateness, drag, the Sun and Moon), a rigid spacecraft with mass and inertia, sun-pointing and nadir-pointing attitude, a solar panel model, a battery model, power loads, ground-station visibility, and a built-in Monte Carlo engine. Each of these exists as a named, tested module (see §1).
- **Installing it is now easy.** Since late 2025 there are official pre-built packages: `pip install bsk` works on Windows, Apple-Silicon Macs and Linux. There is also an official Docker image. One gap: there is **no pre-built package for older Intel Macs**, so those users would have to compile it themselves or use Docker (§3).
- **It can be driven from a web app, but run each simulation in its own worker process.** Basilisk keeps some process-wide shared state, such as SPICE ephemeris data and module ID counters, so the safe pattern is one simulation per Python process, the same way Basilisk's own Monte Carlo tool works (§5).
- **Running Basilisk inside the browser (WebAssembly) is not realistic for version 1.** Nobody has done it, and it would be a large porting project. Run it on a server, or on the user's own machine (§5).
- **The licence is permissive (ISC, similar to MIT).** We can build on it, fork it and redistribute it, including commercially, as long as we keep the copyright notice (§7).
- **The project is very active**: 9 releases in 2026, about 2,600 commits in the past year, and issues usually closed within days (§8).
- **The validation story is strong**: more than 560 automated test files, and a new published comparison showing Basilisk orbits agree with GMAT and Orekit to within about 1 metre over 30 days in most cases (§9).
- **Vizard, the 3D viewer, became open source (ISC) in May 2026.** However, it is a Unity desktop app, not a web app. Its data format is documented and simple, so we can write our own CesiumJS viewer that reads the same data. One community fork has already built an experimental browser (WebGL) version (§10).

---

## 1. What Basilisk can simulate

Basilisk ("BSK") is a Python package whose modules are written in C, C++ and Rust. It is co-developed by CU Boulder's AVS Lab and LASP [2]. As of December 2026 the docs list about 124 simulation modules and 106 flight-software (FSW) modules, plus 116 top-level example scripts. I counted these from the repo tree [1]. Modules communicate through typed messages.

### 1a. Mapping our feature list to exact Basilisk modules

| Our feature | Basilisk module(s) / utility | Notes |
|---|---|---|
| **Orbit (initial state)** | `orbitalMotion.ClassicElements` + `orbitalMotion.elem2rv()`; `spacecraft.hub.r_CN_NInit / v_CN_NInit` [28] | Classical orbital elements become an inertial position and velocity. |
| **Orbit from TLE/OMM** | `Basilisk.utilities.tleHandling.satTle2elem()`, `generateTle()`; `ommHandling.satOmm2elem()` [22][23][8][9] | Added in v2.9 (Jan 2026) and refined in v2.10. It converts TLE/OMM *mean* elements (TEME) into *osculating* J2000 elements using the `sgp4` library, then Basilisk propagates the orbit numerically. Example: `scenario_constellationFromTle`, `scenarioOrbitFromOmm`. |
| **Gravity** | `simIncludeGravBody.gravBodyFactory` (`createEarth()`, `createSun()`, `createMoon()`…), `gravityEffector`; spherical harmonics via `useSphericalHarmonicsGravityModel()`; polyhedral; point mass [28][11] | Ships with EGM96-type coefficient files. |
| **Ephemerides / time** | `spiceInterface` (NAIF CSPICE), `gravFactory.createSpiceInterface(time=...)`, `planetEphemeris`, `ephemerisConverter` [25] | DE430 planetary kernel, leap seconds and planetary constants are downloaded automatically on first use [62]. |
| **Drag / atmosphere** | `dragEffector`, `facetDragEffector`, `ExponentialAtmosphere`, `MsisAtmosphere` (NRLMSISE-00), `TabularAtmosphere`, `spaceWeatherData` [1] | Faceted (box/panel) drag is also available. |
| **Solar radiation pressure** | `RadiationPressure` (cannonball), `facetedSRPEffector` [1] | |
| **Eclipse** | `eclipse` (umbra and penumbra fraction per spacecraft) [25] | Feeds into the solar panel model. |
| **Magnetic field** | `magneticFieldCenteredDipole`, `magneticFieldWMM` [1] | Plus magnetorquer `MtbEffector` and `mtbMomentumManagement`. |
| **Mass and inertia** | `spacecraft.Spacecraft()`, set via `hub.mHub`, `hub.IHubPntBc_B`, `hub.r_BcB_B` [28] | Rigid hub. Fuel tanks, hinged panels and so on can be attached. |
| **Sun-pointing** | `locationPointing` (aim a body axis at a celestial body, here the Sun; used as "sunPoint" in the multi-sat example) [33][32]; `sunSafePoint` (sun-heading-measurement-based safe mode) [33]; `oneAxisSolarArrayPoint` (point one axis, maximise array power) [33] | |
| **Nadir-pointing** | `hillPoint` (Hill / LVLH frame); `velocityPoint`; `locationPointing` aimed at a ground site [33][29] | |
| **Other pointing** | `inertial3D`, `inertial3DSpin`, `celestialTwoBodyPoint`, `constrainedAttitudeManeuver`, `attTrackingError` [1] | |
| **Attitude control** | `mrpFeedback`, `mrpPD` (also in Rust), `mrpSteering`, `rwMotorTorque`; actuators `reactionWheelStateEffector` (with `simIncludeRW` catalogue of real wheels, e.g. Honeywell HR16, NanoAvionics RW0), `thrusterDynamicEffector`, `extForceTorque` (ideal torque) [27][8] | |
| **"Ideal" pointing (no actuators)** | `spacecraft.attRefInMsg`: the spacecraft's attitude is *prescribed* to follow a guidance message [31] | Basilisk docs: this "can lead to much faster simulation times as larger integration time steps can be taken." This is ideal for quick power studies. |
| **Solar panels** | `simpleSolarPanel` with `setPanelParameters(nHat_B, area, efficiency)` [18] | Cosine law × eclipse factor × efficiency × area (SMAD). **No self-shadowing.** Multiple panels are multiple instances. |
| **Battery** | `simpleBattery` (`storageCapacity` [J], `storedCharge_Init`, `addPowerNodeToModel()`) [19] | Simple energy bucket with Euler integration and capacity clamp. No voltage, temperature, depth-of-discharge ageing or charge efficiency. |
| **Power loads** | `simplePowerSink` (constant draw, on/off by message), `ReactionWheelPower`, `antennaPower`, `simplePowerMonitor` [1] | |
| **Ground stations** | `groundLocation` with `specifyLocation(lat, lon, alt)`, `minimumElevation`, `maximumRange`, `addSpacecraftToModel()` [20] | Outputs `AccessMsgPayload` each step: `hasAccess`, `slantRange`, `elevation`, `azimuth`, rates, and a Sun-illumination flag [21]. Assumes a **spherical** planet. |
| **Passes (AOS/LOS list)** | *No dedicated pass-list module.* We derive passes by finding where the recorded `hasAccess` changes from 0 to 1 and back | Pass time resolution equals the recorder step. Refine with interpolation if needed. |
| **Data / downlink** | `simpleInstrument`, `simpleStorageUnit`, `partitionedStorageUnit`, `simpleTransmitter`, `spaceToGroundTransmitter`, `downlinkHandling` [1][30] | Example: `scenarioGroundDownlink`, `scenarioDataDemo`. |
| **Link budget** | `linkBudget` + `simpleAntenna` (carrier-to-noise ratio, free-space path loss, atmospheric/pointing losses), added in v2.10 [9][60] | Newer and less battle-tested. |
| **Monte Carlo** | `Basilisk.utilities.MonteCarlo`: `Controller`, `Dispersions` (`UniformDispersion`, `NormalDispersion`, `UniformEulerAngleMRPDispersion`, `InertiaTensorDispersion`, `OrbitalElementDispersion`, …), `RetentionPolicy`, `DataWriter`, `AnalysisBaseClass` [24][27] | Uses Python `multiprocessing`, with `setThreadCount()` and `setMaxTasksPerChild()`. Bit-for-bit repeatable from saved seeds [48]. |
| **Sensors** | `simpleNav`, `coarseSunSensor`, `starTracker`, `imuSensor`, `magnetometer`, `camera` [1] | |
| **Estimation (on board)** | `sunlineEKF/UKF`, `InertialUKF`, `relativeODuKF`, `smallBodyNavEKF` [1] | On-board filters, not ground-based orbit determination. |
| **Thermal** | `sensorThermal` (single-node sensor plate), `motorThermal` (RW motor) [60] | **Not** a spacecraft thermal network. |
| **Advanced dynamics** | Flexible / hinged panels (`HingedRigidBodies`, `NHingedRigidBodies`), fuel slosh (`LinearSpringMassDamper`, `sphericalPendulum`), `FuelTank`, `spinningBodies`, `prescribedMotion`, VSCMGs, `constraintEffector`, MuJoCo multi-body scenes [1][10] | Beyond version 1 needs, but it gives us headroom. |

### 1b. Closest existing examples to our use case

- **`examples/MultiSatBskSim/`** (`BSK_MultiSatDynamics.py`, `BSK_EnvironmentEarth.py`, `BSK_MultiSatFsw.py`) is the **single closest match.** It already wires together a spacecraft, `simpleSolarPanel`, `simpleBattery`, `simplePowerSink`, `eclipse`, `groundLocation`, reaction wheels, and an FSW mode machine with *standby / inertialPointing / sunPointing / locationPointing* modes switched by events. It can also seed a constellation from TLE files [32].
- `scenarioPowerDemo`: minimal power chain (panel, sink, battery) on a tumbling 6U [25].
- `scenarioAttitudeGuidance`, `scenarioAttitudeFeedback`, `scenarioAttitudePrescribed`: pointing modes, closed-loop vs prescribed attitude [29][31].
- `scenarioGroundLocationImaging`, `scenarioGroundDownlink`, `scenarioDataDemo`: ground access, pointing at a site, data downlink [26][30].
- `scenarioAttitudeFeedbackRWPower`: reaction-wheel power draw.
- `scenarioMonteCarloAttRW` (and `MonteCarloExamples/`): Monte Carlo template [27].
- `scenarioBasicOrbit`: the "hello world" [28].

---

## 2. What Basilisk cannot do, or does only roughly

| Gap | Detail | Impact for us |
|---|---|---|
| **No SGP4 propagator inside the simulation** | TLEs/OMMs are only *converted* to an initial state ([22][23]). The simulation then propagates numerically. Basilisk will not reproduce what an SGP4 tool like STK's SGP4 propagator or CelesTrak predicts over days. | For "where is my real satellite next week" we would need a separate SGP4 path (e.g. `python-sgp4` or `satellite.js`). Label clearly which propagator was used. |
| **No pass/contact report generator** | `groundLocation` gives per-step access flags, not AOS/LOS tables [20] | We write a post-processor. This is easy. |
| **Ground station model is simple** | Spherical-planet site, conical elevation mask, optional maximum range [20]. No terrain mask, no antenna slew limits. | Fine for students. Document it. |
| **Earth orientation fidelity is a setting** | The default uses low-precision planetary constants. The GMAT/Orekit comparison needed NAIF's high-precision Earth orientation kernel plus the ITRF93 frame kernel, which are *not* in Basilisk's default support data [35]. | Pre-load the high-precision Earth kernel in our server image for ground-track and pass accuracy. *How much the default degrades pass timing is unverified.* |
| **Power and battery are "first-order"** | Cosine-law panel, no self-shadowing, no temperature or degradation; battery is an energy bucket [18][19] | Good enough for "does my battery go below X%", but must be labelled low fidelity. |
| **No spacecraft thermal analysis** | Only sensor and motor single-node models [60] | Thermal is a later feature or out of scope. |
| **Comms are new** | `linkBudget`/`simpleAntenna` since v2.10 (Apr 2026) [9] | Possible later feature. |
| **No ground-based orbit determination** (batch least squares or tracking-data fitting like GMAT/Orekit) | Only on-board navigation filters exist [1] | Out of scope. |
| **No mission planner or ConOps scheduler** | There are an event system (`createNewEvent` conditions/actions) and FSW modes [32]; BSK-RL adds RL-based tasking [50] | We would build simple "mode timeline" logic ourselves on top of events. |
| **No coverage grids or STK-style "Figures of Merit"** | `groundMapping` checks access to a set of points [1], but there is no coverage-statistics engine | Later feature. |
| **No GUI and no declarative scenario file** | Every scenario is a Python script | This is exactly the gap our product fills. |
| **Learning curve** | Units (nanoseconds for time, MRPs for attitude, J for energy), manual message wiring | Our scenario format should hide all of this. |

---

## 3. Install and run

**Official PyPI wheels exist now.** The `bsk` package on PyPI: the first real release was 2.8.33 on 24 Oct 2025 (a 0.0.1 placeholder appeared in Aug 2025). The latest is **2.12.2 (1 Nov 2026)** [3]. The `develop` branch already carries the **2.13.0** release notes dated 21 Dec 2026, but 2.13 was not yet on PyPI when I checked [12][3].

- Install: `pip install bsk` (core) or `pip install "bsk[all]"` (adds optional optical-navigation wheel `bsk-opnav`). Add `examples` for scipy/numba [4].
- Wheels: **Windows 10/11 x86_64, macOS 11+ Apple Silicon (arm64), Linux manylinux x86_64 and aarch64**. These are ABI3 wheels: one wheel covers CPython **3.9–3.14** for 2.12.x [3][4][16], and 3.15 is added in 2.13 [12].
- **Not covered: Intel Macs** (no macOS x86_64 wheel). pip then falls back to building from source, which needs a compiler toolchain [4].
- **Size**: macOS arm64 wheel is 74.7 MB to download and ~279 MB unpacked (939 files, 408 compiled `.so` extensions; I measured this). Runtime dependencies: numpy, pandas, matplotlib, bokeh, protobuf, pooch, sgp4, pillow, requests, tqdm, colorama [17]. Large data files (DE430 ephemeris ~100+ MB, etc.) are **not** in the wheel. They are downloaded on demand by `pooch` from GitHub/NAIF, or all at once via the `bskLargeData` command [4][62]. A server deployment should pre-bake these.
- Import time is non-trivial. A benchmark in the repo measured "cold import" of the core simulation bindings at ~12 s when imported separately, vs ~1.2 s in a combined-bindings prototype, on macOS arm64 (Oct 2026) [37]. **Implication: keep warm worker processes; don't import Basilisk per request.**
- Nightly wheels: `--index-url https://avslab.github.io/basilisk/nightly/` [4].

**Build from source**: Python + `conan` (≥2.4) + `cmake` + `swig` (≥4.4.1) + `libclang`, and now a Rust toolchain for Rust modules. Run `python conanfile.py` or `pip install .` [16][12]. C++ dependencies come through Conan: `eigen/5.0.1`, `cspice/0067`, `cfitsio`, `protobuf 6.33.5` + `cppzmq` (for Vizard), `opencv 4.14` (for opNav), `mujoco` [15]. A source build is only needed for custom C++ modules, and even then the new "BSK-SDK extensions" let out-of-tree C++ modules ship as normal wheels against the prebuilt package [9].

**Docker (official, beta)**: `ghcr.io/avslab/basilisk:latest` and `:vX.Y.Z`, multi-arch `linux/amd64` + `linux/arm64`, published on each release since v2.10 (Apr 2026) [5][9]. The image is built from the repo `Dockerfile` (multi-stage, Python 3.13 slim, non-root user, exposes ports 5556/5570 for Vizard and 5006 for Bokeh) [6]. The amd64 `latest` image is **~764 MB compressed** (I measured this from the GHCR manifest). It includes opNav + MuJoCo, so a slimmer custom image is possible [61].

---

## 4. Python API in brief

Pattern (paraphrased from `scenarioBasicOrbit` and `scenarioPowerDemo` [28][25]):

```python
from Basilisk.utilities import SimulationBaseClass, macros, orbitalMotion, simIncludeGravBody
from Basilisk.simulation import spacecraft, eclipse, simpleSolarPanel, simpleBattery, simplePowerSink, groundLocation

sim  = SimulationBaseClass.SimBaseClass()
proc = sim.CreateNewProcess("dyn")
proc.addTask(sim.CreateNewTask("dynTask", macros.sec2nano(1.0)))   # 1 s step (time is in ns)

sc = spacecraft.Spacecraft(); sc.hub.mHub = 4.0; sc.hub.IHubPntBc_B = [...]
grav = simIncludeGravBody.gravBodyFactory(); earth = grav.createEarth(); grav.createSun()
grav.addBodiesTo(sc); spice = grav.createSpiceInterface(time="2027 JAN 01 00:00:00.0")
oe = orbitalMotion.ClassicElements(); ...; sc.hub.r_CN_NInit, sc.hub.v_CN_NInit = orbitalMotion.elem2rv(earth.mu, oe)
sim.AddModelToTask("dynTask", spice); sim.AddModelToTask("dynTask", sc)

panel = simpleSolarPanel.SimpleSolarPanel()
panel.stateInMsg.subscribeTo(sc.scStateOutMsg)            # message wiring
panel.sunInMsg.subscribeTo(spice.planetStateOutMsgs[1]); panel.sunEclipseInMsg.subscribeTo(ecl.eclipseOutMsgs[0])
panel.setPanelParameters([0,0,1], 0.06, 0.29)
bat = simpleBattery.SimpleBattery(); bat.storageCapacity = 20*3600; bat.addPowerNodeToModel(panel.nodePowerOutMsg)

batLog = bat.batPowerOutMsg.recorder(macros.sec2nano(10))  # recorders = logging
sim.AddModelToTask("dynTask", batLog)
sim.InitializeSimulation(); sim.ConfigureStopTime(macros.hour2nano(24)); sim.ExecuteSimulation()
t, soc = batLog.times(), batLog.storageLevel                # numpy arrays
```

Key concepts:
- **Process → Task (fixed rate) → Module**.
- Modules talk via **messages** (`xInMsg.subscribeTo(yOutMsg)`).
- Data is captured by **recorders** (`msg.recorder(period)`) or `PythonVariableLogger`.
- **Events** (`sim.createNewEvent`) switch modes or enable and disable tasks [32].
- **`BSK_masters`/`bskSim`** (`examples/BskSim`) and **`MultiSatBskSim`** are reusable class-based scaffolds (Environment / Dynamics / FSW classes). They are the best template for a "scenario compiler" that turns our JSON into a Basilisk sim [32].
- Visualisation hook: `vizSupport.enableUnityVisualization(sim, task, sc, saveFile="run.bin")` [45].

Payload structs now reject misspelled field names (v2.12) [11]. That helps when generating code automatically.

---

## 5. How hard is it to drive from a web app?

**Verdict: very feasible on a server or local backend, using one simulation per worker process. Running in the browser via WebAssembly is not feasible for version 1.**

**Global state and threads**
- Basilisk has process-global singletons, e.g. `ModuleIdGenerator::GetInstance()` [64]. The NAIF CSPICE kernel pool is process-global; v2.9 added shared kernel handles to stop slowdowns and corruption "when multiple simulations run in the same process" [8].
- Basilisk *does* support multiple worker threads *within one simulation* (`TotalSim.resetThreads(n)`, one process group per thread). However, the docs warn that standard message reads and writes are **not synchronised across threads** [34]. Threading was reworked again in 2.13 [12].
- **Safest pattern**: a pool of long-lived Python worker processes, each running one simulation at a time and recycled after N runs. This is exactly what Basilisk's own Monte Carlo `Controller` does (`multiprocessing.Pool`, `setMaxTasksPerChild`) [24].
- Running sims sequentially in one process works; that is how the test-suite and Monte Carlo workers operate. Running them *concurrently in threads of one process* is not something I would rely on.
- Memory: a 1-day run logging a dozen channels at 1–10 s is only megabytes. Watch recorder rates for 0.1 s steps. SWIG memory leaks have been fixed progressively (e.g. issue #422 in v2.11) [10]. Recycling workers guards against leftovers.

**Recommended backend shape**
Web UI → REST/JSON API (e.g. FastAPI) → job queue → Basilisk worker containers built from the official image or a slimmer custom one. Results go back as Parquet, Arrow or JSON time series, plus an optional Vizard `.bin` file.

**Existing wrappers and front ends we could learn from or reuse**
- **BSK-RL** (AVS Lab, MIT licence, v1.4.0 on 11 Dec 2026, 132 stars). It wraps Basilisk in Gymnasium environments with Python-class configs of satellites (power, storage, imaging targets, ground stations). It is useful as a well-structured "satellite model builder", though it is not a JSON/web wrapper [50][49].
- **BSK-Cloud** (`Accommodus/BSK-Cloud`, Dec 2026, single author, 0 stars, **no licence file**, so it cannot legally be reused without permission). FastAPI + RabbitMQ + Postgres + containerised workers. Runs each job "in a child process with a wall-clock timeout" with a fork-server warm start (~15 ms). Uses JSON scenario templates (`orbit`, `attitude_rw`) and sweep/Monte Carlo wrappers [51]. It is a direct architectural precedent for us.
- **basilisk-SpaceMissionStudio** (`0h3xn4`, a fork of Basilisk). It is a **desktop** app and CLI with JSON scenarios, 48 templates, power, link, data, Monte Carlo and 3D view. It is "written by Claude through Claude Code". **Licence: EUPL-1.2 from its v2.6.0** (a copyleft licence, ISC before that). Flag this licence before borrowing code [52].
- **LASP "Xmera"** (`lasp/xmera`, formerly `lasp/basilisk`; ISC, 24 stars, active). LASP's separately evolving fork of Basilisk [53]. I did not verify how far it has diverged; it is not needed for us.

**WebAssembly / Pyodide feasibility**
- I found **no evidence anyone has compiled Basilisk to WASM or Pyodide** (searches returned nothing).
- Pieces that are known to compile to WASM: CSPICE (NASA-AMMOS `timecraftjs`, `cspice-wasm`) [55], MuJoCo (official `@mujoco/mujoco` WASM bindings) [56], Eigen (header-only), and Rust (supports Emscripten targets).
- Blockers:
  - Basilisk's build is Conan + CMake + SWIG with ~400 extension modules.
  - Pyodide out-of-tree builds of CMake projects "require specialized knowledge".
  - Pyodide has **no threading or multiprocessing** [57], so Monte Carlo would have to be split across Web Workers.
  - ZeroMQ (Vizard link) would have to be disabled.
  - Download size would likely be tens of MB or more.
  - Ephemeris files (~100 MB) would have to be fetched into the browser.
- **Conclusion:** a multi-week-to-months specialist porting project with an ongoing maintenance burden against a codebase that releases every 1–2 months. **Not for version 1.** Revisit later as an "offline mode". *Feasibility is my judgement and is unverified in practice.*

---

## 6. Performance

- **Design goal**: "simulate a mission year with sufficiently accurate vehicle 6-DOF dynamics with at least a 365x speed-up (a year in a day)" [2][48].
- **Published figure**: the BSK-RL paper (Stephenson et al., IAC 2024) states Basilisk's architecture "enables relatively complex configurations to achieve simulation speeds of about 500 to 1000× realtime" [49].
- No official per-scenario runtime table exists. The new GMAT/Orekit comparison page deliberately does not compare run times [35].
- **Rough estimate for our cases (unverified, extrapolated from the 500–1000× figure)**:
  - 1-day LEO sim, full 6-DOF attitude control with reaction wheels at a 1 s step: roughly **1.5–3 minutes**.
  - Same at a 0.1 s step: roughly **10× longer (~15–30 min)**, because cost scales with step count.
  - Orbit-only or prescribed-attitude (`attRefInMsg`) runs at a 10–60 s step: likely **seconds** [31].
  - **We must benchmark this ourselves early.**
- Recent speed work: v2.12 sped up low-degree-of-freedom sims by removing per-RK-stage state-map copies [11]. Variable-step integrators (RKF45/78) are available (`scenarioVariableTimeStepIntegrators`) [1]. Numba-compiled Python modules are supported [10].
- **Monte Carlo parallelism**: one process per CPU core via `multiprocessing`. It "can be executed on multiple local CPU cores or a highly parallel remote execution environment" [48][24]. For a web service, each Monte Carlo case is an independent job, so it scales horizontally across containers.

---

## 7. Licence

- **Basilisk: ISC licence** (permissive, functionally like MIT/BSD-2): "Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies." Copyright 2016 AVS Lab, CU Boulder [13]. PyPI metadata: `license = "ISC"` [16].
- **Bundled and linked third-party code** (from `conanfile.py`, `LICENSES/`) [15][14]:

| Component | Used for | Licence | Note |
|---|---|---|---|
| Eigen 5.0.1 | linear algebra | MPL-2.0 (file-level weak copyleft) | Only modified Eigen files must stay MPL. Fine. |
| NAIF CSPICE (N0067) | ephemerides/time | NAIF rules: free, no fees or licence, commercial use OK; bundling inside your own tool is "entirely appropriate"; mirroring the raw toolkit needs NAIF permission; modifications discouraged [54] | Export: SPICE is publicly available technology and software (TSPA), but derived products need their own export determination [54]. |
| NAIF kernels (de430.bsp etc.) | ephemeris data | Redistributable unmodified [54] | |
| cfitsio | FITS files | NASA/HEASARC permissive (*exact text unverified*) | |
| Protobuf 6.33.5 | Vizard messages | BSD-3 | |
| libzmq / cppzmq | Vizard live link | MPL-2.0 / MIT (*libzmq version unverified*) | |
| OpenCV 4.14 (opNav only) | optical navigation | Apache-2.0 | Optional. |
| MuJoCo | multi-body dynamics | Apache-2.0 | |
| Rust crates (nalgebra, etc.) | Rust modules | Apache-2.0 / MIT, listed in `LICENSES/RUST-THIRD-PARTY.txt` [14] | |
| Python deps | various | BSD/MIT/Apache (numpy, pandas, matplotlib, bokeh, sgp4 MIT) | |

  **No GPL/AGPL component found in Basilisk's dependency chain.**
- **Citation**: there is no `CITATION.cff` in the repo. The canonical paper, listed on the docs' Related Publications page [59], is:
  - P. W. Kenneally, S. Piggott, H. Schaub, "Basilisk: A Flexible, Scalable and Modular Astrodynamics Simulation Framework," *Journal of Aerospace Information Systems*, Vol. 17, No. 9, 2020, pp. 496–507, doi:10.2514/1.I010762 [47].
  - Also cite the dynamics paper (C. Allard et al., "Modular Software Architecture for Fully Coupled Spacecraft Simulations," JAIS 2018) [59].
  - For the viewer, cite the Vizard paper (J. Wood et al., AAS GNC 2018; *exact citation unverified*).
  - Also cite the "AVS Lab, CU Boulder and LASP" attribution [2].

---

## 8. Activity and health (as of 21 Dec 2026)

- **Releases in 2026**: v2.9.0 (Jan 28), 2.9.1 (Feb), 2.10.0 (Apr 2), 2.10.1 (Apr 26), 2.10.2 (May 7), 2.11.0 (Jul 7–9), 2.11.1 (Jul 27), 2.12.0 (Sep 21), 2.12.1 (Oct 25), **2.12.2 (Nov 1)**. 2.13.0 is staged on `develop` [7][3]. Roughly one minor release per quarter.
- **Commits**: ~2,636 commits to `develop` in the last 52 weeks and 181 in the last 30 days (GitHub stats API).
- **Repo stats**: **440 stars, 154 forks, 74 named contributors** (135 including anonymous), only 7 open issues and PRs [1].
- **Responsiveness**: of the latest 30 issues and PRs, nearly all were closed within hours to a few days (e.g. #1759 opened Dec 17, closed Dec 21). Q&A happens in GitHub Discussions [1].
- **Engineering maturity**: CI on Linux, macOS and Windows; nightly wheels; container publishing; canary jobs; usage-metrics workflow [1]. The docs carry an explicit "In Progress Features" roadmap (landing dynamics, spacecraft charging, effector branching, fault modelling) [7].
- **Funding**: developed jointly by the AVS Lab and LASP [2]. Basilisk began supporting attitude control design for an interplanetary spacecraft [48]. *I could not find an explicit funding statement for Basilisk development (unverified).*
- **Risk note**: the API keeps changing. There are deprecations and removals every release (e.g. 2.12 removed `cMsgCInterfacePy`; 2.13 removed `spacecraftSystem` and reworked state registration) [11][12]. **Pin an exact Basilisk version per release of our tool and record it in every saved result.**

---

## 9. Validation: how Basilisk is tested, and how we reuse it

- **Unit tests per module**: 561 `test_*.py` files and 230 `_UnitTest` folders. Many modules include LaTeX/PDF validation write-ups (83 `_Documentation` folders), e.g. `sunSafePoint`, `hillPoint` [1][33].
- Test styles:
  - Analytic truth, e.g. `motorThermal` was moved to analytically derived temperatures in v2.11 [10].
  - Parametrised checks (`simpleSolarPanel` over orbit distance, eclipse and attitude) [1].
  - Shared regression suites, e.g. `test_groundAccess.py` across `groundLocation`/`groundMapping`/`stripLocation` [1].
- **Scenario tests**: about 96 `test_scenario*.py` files run the tutorial examples as integrated tests [1].
- **Cross-tool comparison (new, high value)**: "Accuracy Comparison with GMAT and Orekit" [35][36]. 17 orbit cases propagate for 30 days (GMAT R2026a, Orekit 13.1), with perturbations added one at a time. Results:
  - **Without drag**, Basilisk agrees with Orekit/GMAT at the **sub-metre to ~1 m level over 30 days**, comparable to how well GMAT and Orekit agree with each other. Examples: LEO two-body 0.017 m vs Orekit; LEO with SRP and eclipses 0.52 m; GEO all-perturbations 0.046 m.
  - Molniya is the outlier: 7.3 m vs Orekit, 31 m vs GMAT.
  - Drag cases differ by tens of metres (LEO drag: 17 m vs Orekit, 63 m vs GMAT).
  - The scripts and `cases.json` are in `benchmarks/accuracyComparison/`.
  - The page is on the live docs but **not yet in a tagged release** (it is not in v2.12.2) and is "a rough comparison", not automated.
- **What I did not find**: a published comparison of Basilisk *power, eclipse or ground-access* outputs against STK or another tool. Our version 1 should create this ourselves, e.g. compare eclipse entry/exit and pass AOS/LOS against Orekit/Skyfield or GMAT for a handful of PULSE-A-like orbits.

**How we reuse this**:
1. Run Basilisk's own pytest suite (`pytest --pyargs` / `run_all_test.py`) inside our pinned container in CI to prove the engine is intact.
2. Re-run `benchmarks/accuracyComparison` against our pinned version.
3. Build "golden scenarios" by translating key Basilisk examples (`scenarioPowerDemo`, `scenarioBasicOrbit`, `MultiSatBskSim`) into our JSON format and asserting that our scenario compiler reproduces the original script's outputs bit-for-bit or within tolerance. BSK-Cloud reports doing this "to 1e-8" for `attitude_rw` [51].
4. Show a fidelity badge per module in the UI, e.g. "orbit: validated vs GMAT/Orekit"; "power: first-order SMAD model, not cross-validated".

---

## 10. Vizard, the visualiser

- **Status: open source since Vizard 2.4.0 (May 2026).** "Vizard is now open-source and available on https://github.com/AVSLab/vizard" [40]. The docs list "**Open Source License:** ISC" and "**Binary License:** Binaries are Freeware under CC BY 4.0" [38]. The repo `AVSLab/vizard` has an ISC `LICENSE` (Copyright 2026 AVS Lab), was created 1 Apr 2026, last pushed 16 Jun 2026, and has 14 stars [41].
- **Technology**: Unity 6 project (Editor 6000.0.68f1), C#, NetMQ (ZeroMQ) + Google.Protobuf. Builds for **macOS (Universal), Windows, Linux**, with VR support. Binaries are downloadable from hanspeterschaub.info [39][41]. Building it yourself requires the Unity Editor. Unity Personal is free below US$200k annual revenue and funding [58].
- **Excluded assets**: some third-party paid assets are not in the repo. HD atmosphere materials depend on the paid *PlanetShader* asset and are shipped as separate downloadable bundles. The native file browser requires buying "File Browser PRO" [40][41].
- **Browser?** The official repo targets desktop only ("supports building Vizard applications for MacOS, Windows, and Linux") [41]. However, a **community fork, `Australasian-Space-Innovation-Institute/vizard`** (ISC, fork of AVSLab/vizard), published an experimental **WebGL build** on 20 and 27 Nov 2026. It connects to a WebSocket (`ws://127.0.0.1:8765` or `?ws=`), but "the bridge (Basilisk ZMQ to WebSocket) is not included" [46]. So a WebGL Vizard is *proven possible*, but it is immature and needs a bridge.
- **Can we embed or redistribute it?** Yes, legally. ISC source plus CC-BY-4.0 binaries allow redistribution with attribution [38]. Practical cost: Unity WebGL builds are heavy, and our UI would be split across two rendering stacks (Unity + our web app).
- **Data format (the important part)**:
  - Basilisk's `vizInterface` module writes a **`.bin` file that is a stream of length-prefixed (varint32) Protocol Buffers `VizMessage` records**, one per time step [44].
  - The schema is a single public file, **`src/utilities/vizProtobuffer/vizMessage.proto`** (454 lines) [43]. It defines `EpochDateTime`, `TimeStamp`, `CelestialBody` (position, velocity, J2000-to-planet-fixed DCM), `Spacecraft` (r_BN_N, v_BN_N, attitude, reaction wheels, thrusters, CSS, generic sensors, storage, transceivers, model key "3USat"/"6USat"), `Location` (ground stations), `KeepOutInCone`, `PointLine`, camera and settings messages.
  - The 2.13 notes say "The Vizard message schema is unchanged" [12].
  - **We could therefore write our own CesiumJS or three.js viewer** that parses the same `.bin` with `protobufjs`. This keeps compatibility with desktop Vizard (users could open our runs in Vizard too). Alternatively we export our own CZML/time-series directly from recorder data, which is simpler for Cesium.
- **Live vs playback**: three live modes. `liveStream` runs lockstep over ZMQ REQ/REP on port 5556. `broadcastStream` is publish/subscribe on port 5570, where many viewers can subscribe. `noDisplay` is for headless optical navigation [42][5]. File playback uses `saveFile="x.bin"` [45]. Vizard 2.4 allows scrubbing back after a live stream ends [40]. For a web tool, **file/recorded playback is the natural fit**. Live streaming would need a ZMQ-to-WebSocket bridge, as in the WebGL fork.

---

## Implications for our tool (engineer's take)

1. **Engine**: pin `bsk==2.12.2` now (or 2.13.x once released). Run it in our own slim Docker image derived from the official `Dockerfile`. Pre-fetch support data, including the high-precision Earth orientation kernel.
2. **Execution**: a FastAPI job service with a queue and a pool of process-isolated warm workers (one simulation per process at a time, recycled). Monte Carlo becomes N independent jobs. A local mode, `pip install ourtool` running the same worker on the user's laptop, is cheap to offer because wheels exist for Windows, Apple-Silicon Macs and Linux.
3. **Scenario compiler**: map our JSON schema onto a `MultiSatBskSim`-style Environment/Dynamics/FSW class structure. Offer two attitude fidelity levels: "ideal pointing" (`attRefInMsg`, fast) and "closed-loop RW control" (`mrpFeedback` + `reactionWheelStateEffector`, slower).
4. **Passes**: post-process `groundLocation.accessOutMsgs` into AOS/LOS/max-elevation tables.
5. **Viz**: CesiumJS fed by our own CZML/JSON export. Optionally also emit the Vizard `.bin` so power users can open runs in desktop Vizard. Do not depend on Unity.
6. **Trust labelling**: orbit propagation is cross-validated (GMAT/Orekit page). Power, battery and access models are first-order and module-unit-tested, but not cross-validated, and we should say so.

---

## Things I could not verify

- Real runtime of a 1-day, 1 s / 0.1 s attitude simulation (only the 500–1000× claim is published) and whether those figures hold on our hardware. **Benchmark early.**
- Whether anyone has attempted a Basilisk WASM/Pyodide build (none found). WASM feasibility is my judgement.
- How much the default low-precision Earth orientation affects ground-pass timing.
- Exact licence text versions of cfitsio and libzmq as bundled; the exact Vizard paper citation; explicit funding sources for Basilisk.
- Whether the 2.13.0 release dated 21 Dec 2026 has been tagged or published to PyPI (not on PyPI at time of check).
- Maturity and code quality of the ASII WebGL Vizard fork, BSK-Cloud and SpaceMissionStudio (READMEs only; code not reviewed).
- Docker image size for arm64 and uncompressed size (only the amd64 compressed size was measured).

---

## Sources

1. AVSLab/basilisk GitHub repository (`develop`, commit c6470606, 21 Dec 2026): https://github.com/AVSLab/basilisk
2. Basilisk documentation home: https://avslab.github.io/basilisk/
3. PyPI `bsk` project (release history and wheel files): https://pypi.org/project/bsk/
4. Basilisk Install page: https://avslab.github.io/basilisk/Install.html
5. Basilisk Containers page: https://avslab.github.io/basilisk/Build/containers.html
6. Basilisk Dockerfile: https://github.com/AVSLab/basilisk/blob/develop/Dockerfile
7. Basilisk Release Notes index: https://avslab.github.io/basilisk/Support/bskReleaseNotes.html
8. Release notes 2.9: https://avslab.github.io/basilisk/Support/bskReleaseNotes/2.9.html
9. Release notes 2.10: https://avslab.github.io/basilisk/Support/bskReleaseNotes/2.10.html
10. Release notes 2.11: https://avslab.github.io/basilisk/Support/bskReleaseNotes/2.11.html
11. Release notes 2.12: https://avslab.github.io/basilisk/Support/bskReleaseNotes/2.12.html
12. Release notes 2.13 (develop): https://avslab.github.io/basilisk/Support/bskReleaseNotes/2.13.html
13. Basilisk LICENSE (ISC): https://github.com/AVSLab/basilisk/blob/develop/LICENSE
14. Rust third-party licences: https://github.com/AVSLab/basilisk/blob/develop/LICENSES/RUST-THIRD-PARTY.txt
15. conanfile.py (C++ dependencies): https://github.com/AVSLab/basilisk/blob/develop/conanfile.py
16. pyproject.toml: https://github.com/AVSLab/basilisk/blob/develop/pyproject.toml
17. requirements.txt: https://github.com/AVSLab/basilisk/blob/develop/requirements.txt
18. simpleSolarPanel docs: https://avslab.github.io/basilisk/Documentation/simulation/power/simpleSolarPanel/simpleSolarPanel.html
19. simpleBattery docs: https://avslab.github.io/basilisk/Documentation/simulation/power/simpleBattery/simpleBattery.html
20. groundLocation docs: https://avslab.github.io/basilisk/Documentation/simulation/environment/groundLocation/groundLocation.html
21. AccessMsgPayload definition: https://github.com/AVSLab/basilisk/blob/develop/src/architecture/msgPayloadDefC/AccessMsgPayload.h
22. tleHandling docs: https://avslab.github.io/basilisk/Documentation/utilities/tleHandling.html
23. ommHandling docs: https://avslab.github.io/basilisk/Documentation/utilities/ommHandling.html
24. Monte Carlo Controller docs and README: https://avslab.github.io/basilisk/Documentation/utilities/MonteCarlo/Controller.html and https://github.com/AVSLab/basilisk/blob/develop/src/utilities/MonteCarlo/README.md
25. scenarioPowerDemo: https://avslab.github.io/basilisk/examples/scenarioPowerDemo.html
26. scenarioGroundLocationImaging: https://avslab.github.io/basilisk/examples/scenarioGroundLocationImaging.html
27. scenarioMonteCarloAttRW: https://avslab.github.io/basilisk/examples/scenarioMonteCarloAttRW.html
28. scenarioBasicOrbit: https://avslab.github.io/basilisk/examples/scenarioBasicOrbit.html
29. scenarioAttitudeGuidance: https://avslab.github.io/basilisk/examples/scenarioAttitudeGuidance.html
30. scenarioGroundDownlink: https://avslab.github.io/basilisk/examples/scenarioGroundDownlink.html
31. scenarioAttitudePrescribed: https://avslab.github.io/basilisk/examples/scenarioAttitudePrescribed.html
32. MultiSatBskSim examples: https://avslab.github.io/basilisk/examples/MultiSatBskSim/scenariosMultiSat/scenario_BasicOrbitMultiSat.html and https://github.com/AVSLab/basilisk/tree/develop/examples/MultiSatBskSim
33. Attitude guidance docs: https://avslab.github.io/basilisk/Documentation/fswAlgorithms/attGuidance/sunSafePoint/sunSafePoint.html ; https://avslab.github.io/basilisk/Documentation/fswAlgorithms/attGuidance/hillPoint/hillPoint.html ; https://avslab.github.io/basilisk/Documentation/fswAlgorithms/attGuidance/locationPointing/locationPointing.html ; https://avslab.github.io/basilisk/Documentation/fswAlgorithms/attGuidance/oneAxisSolarArrayPoint/oneAxisSolarArrayPoint.html
34. Multithreaded simulations tutorial (bskPrinciples-13): https://avslab.github.io/basilisk/Learn/bskPrinciples/bskPrinciples-13.html
35. Accuracy Comparison with GMAT and Orekit: https://avslab.github.io/basilisk/Support/User/accuracyComparison.html
36. accuracyComparison benchmark scripts: https://github.com/AVSLab/basilisk/tree/develop/benchmarks/accuracyComparison
37. Startup benchmark results (macOS arm64, 2026-10-01): https://github.com/AVSLab/basilisk/blob/develop/benchmarks/startup/results/macos-arm64-simulation-2026-10-01.rst
38. About Vizard (licence sidebar): https://avslab.github.io/basilisk/Vizard/Vizard.html
39. Vizard Download: https://avslab.github.io/basilisk/Vizard/VizardDownload.html
40. Vizard Release Notes: https://avslab.github.io/basilisk/Vizard/VizardReleaseNotes.html
41. AVSLab/vizard repository: https://github.com/AVSLab/vizard
42. Vizard live communication: https://avslab.github.io/basilisk/Vizard/vizardAdvanced/vizardLiveComm.html
43. vizMessage.proto schema: https://github.com/AVSLab/basilisk/blob/develop/src/utilities/vizProtobuffer/vizMessage.proto
44. vizInterface.cpp (length-prefixed file writer): https://github.com/AVSLab/basilisk/blob/develop/src/simulation/vizard/vizInterface/vizInterface.cpp
45. vizInterface docs / vizSupport: https://avslab.github.io/basilisk/Documentation/simulation/vizard/vizInterface/vizInterface.html
46. ASII Vizard fork WebGL release: https://github.com/Australasian-Space-Innovation-Institute/vizard/releases/tag/scarlet-demo-2026-11-27
47. Kenneally, Piggott, Schaub (2020), JAIS 17(9): https://arc.aiaa.org/doi/10.2514/1.I010762
48. Kenneally et al., ICATT 2018 conference version (365× goal, Monte Carlo multiprocessing, repeatability): https://hanspeterschaub.info/Papers/Kenneally2018c.pdf
49. Stephenson et al., BSK-RL, IAC 2024 (500–1000× real time): https://avslab.github.io/bsk_rl/_downloads/2e2241ae06aa411692efb97e57f7d281/stephenson_bskrl_2024.pdf
50. AVSLab/bsk_rl: https://github.com/AVSLab/bsk_rl and docs https://avslab.github.io/bsk_rl/
51. BSK-Cloud: https://github.com/Accommodus/BSK-Cloud
52. basilisk-SpaceMissionStudio: https://github.com/0h3xn4/basilisk-SpaceMissionStudio
53. LASP Xmera (formerly lasp/basilisk): https://github.com/lasp/xmera
54. NAIF Rules regarding use of SPICE: https://naif.jpl.nasa.gov/naif/rules.html
55. NASA-AMMOS timecraftjs (CSPICE via Emscripten): https://github.com/NASA-AMMOS/timecraftjs
56. MuJoCo official WASM bindings: https://github.com/google-deepmind/mujoco/tree/main/wasm
57. Pyodide WebAssembly constraints / pyodide-build FAQ: https://pyodide.org/en/stable/usage/wasm-constraints.html and https://pyodide-build.readthedocs.io/en/latest/faq.html
58. Unity Personal: https://unity.com/products/unity-personal
59. Basilisk Related Publications: https://avslab.github.io/basilisk/relatedPublications.html
60. linkBudget and sensorThermal docs: https://avslab.github.io/basilisk/Documentation/simulation/communication/linkBudget/linkBudget.html and https://avslab.github.io/basilisk/Documentation/simulation/thermal/sensorThermal/sensorThermal.html
61. GHCR container package: https://github.com/AVSLab/basilisk/pkgs/container/basilisk
62. Support data fetcher (NAIF/GitHub download URLs): https://github.com/AVSLab/basilisk/blob/develop/src/utilities/supportDataTools/dataFetcher.py
63. Spacecraft module docs (attRefInMsg, hub properties): https://avslab.github.io/basilisk/Documentation/simulation/dynamics/spacecraft/spacecraft.html
64. ModuleIdGenerator singleton: https://github.com/AVSLab/basilisk/blob/develop/src/architecture/utilities/moduleIdGenerator/moduleIdGenerator.h
