# Armaan’s Basilisk

What happens to a satellite when a solar panel fails and a ground station goes offline? This mission simulator uses [Basilisk](https://hanspeterschaub.info/basilisk/) to model power, pointing, storage and ground contact over time.

**[Explore a 48-hour mission](https://armaanmalhotra.github.io/armaans-basilisk/#/run/06_eo_6u_imaging_downlink)** · [Compare 100 runs](https://armaanmalhotra.github.io/armaans-basilisk/#/mc/mc_06_eo_6u_imaging_downlink) · [Validation results](https://armaanmalhotra.github.io/armaans-basilisk/#/validation)

## Two faults to look for

The [6U example](armaans_basilisk/examples/06_eo_6u_imaging_downlink.yaml) starts with Svalbard offline for six hours. At hour 12, one solar panel fails for twelve hours. Follow the battery and storage plots, then compare the same design across the Monte Carlo runs. The [parameter sweep](https://armaanmalhotra.github.io/armaans-basilisk/#/sweep/sweep_06_eo_6u_imaging_downlink) varies downlink rate and storage together.

The browser demo uses precomputed simulations. Install the local engine below to run your own cases. This is an independent design study tool built on CU Boulder’s Basilisk framework. See the [model limits](#limitations) before interpreting results.

## What it does

| Area | Capability |
|---|---|
| **Scenario builder** | Choose the orbit: sun-synchronous (from altitude + LTAN), Keplerian, or a real satellite's TLE fetched from CelesTrak. Set mass and inertia (CubeSat presets) and the attitude mode (Sun, nadir, ground-station tracking, inertial, tumbling). Add solar panels, loads and payloads, battery, data storage and downlink, ground stations and imaging targets. Live validation and a quick budget update as you type. |
| **Physics (Basilisk 2.12)** | Numerical orbit propagation with point-mass / J2 / GGM03S spherical-harmonic gravity, Sun and Moon third-body gravity, exponential-atmosphere drag, DE430 ephemerides, and the conical umbra/penumbra `eclipse` model. Attitude is either ideal pointing or closed-loop MRP feedback with 3 reaction wheels. Power uses `simpleSolarPanel`, `simplePowerSink` and `simpleBattery`; ground-station and target access uses `groundLocation`. |
| **Operations** | Loads switch on in sunlight, in eclipse, during passes or over targets. Low-battery load shedding with hysteresis. Data budget: payload and housekeeping data fill storage, downlink happens during usable passes, and overflow is lost. |
| **Failure injection** | Panel failure or degradation, battery capacity loss, stuck-on or dead loads, ground-station outages and transmitter failure, each inside a time window. |
| **Monte Carlo** | Disperse up to 16 inputs. Cases run in parallel on your CPU cores. You get a failure rate with a Wilson 95 % CI, Spearman sensitivity ranking, SOC spaghetti plots, and worst cases you can re-run with full 3D. |
| **Parameter sweeps** | 1-D and 2-D trade studies (e.g. battery size × panel area, downlink rate × storage) shown as heat maps, with a best-feasible-design pick. |
| **Results** | CesiumJS 3D/2D playback with attitude and ground links. A mission timeline (eclipse, passes, targets, transmitting, load shedding, failures) and synchronised engineering plots. Pass and eclipse tables (click to jump), energy by load, and side-by-side comparison of up to 4 runs. |
| **Exports** | CSV time series, CZML, CCSDS OEM and AEM, STK `.e` ephemeris, scenario YAML, summary JSON. Scenarios are plain YAML that you can keep in git or share as a link. |
| **Trust** | Every result shows which models are *validated*, which are *first-order*, and which are *app logic*. A validation suite checks the physics against independent references (below). |

## Install & run (local engine)

You need Python 3.10–3.13. Node is only needed if you change the UI.

```bash
git clone https://github.com/ArmaanMalhotra/armaans-basilisk.git
cd armaans-basilisk
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -e ".[dev]"                                # installs Basilisk (bsk) from PyPI
armaans-basilisk serve                                 # engine on http://127.0.0.1:8765
```

`serve` opens the hosted UI, which detects the engine on your machine and switches from demo to live mode.
If it doesn't, click **Connect engine**. Your data stays local: the page talks only to `127.0.0.1`.
Chrome, Edge and Firefox allow this; Safari blocks it, so build the UI locally to use Safari.

To serve the UI from the engine itself (offline use, or after changing the UI), build it once with Node 20+:
`cd frontend && npm ci && npm run build`. Then `armaans-basilisk serve` serves everything at http://127.0.0.1:8765.

Command line:

```bash
armaans-basilisk run armaans_basilisk/examples/06_eo_6u_imaging_downlink.yaml --csv out.csv --czml out.czml
armaans-basilisk mc  armaans_basilisk/examples/01_pulse_a_like_3u_sso.yaml
armaans-basilisk validate          # full validation suite -> validation/REPORT.md
armaans-basilisk schema > scenario.schema.json
```

Your scenarios, runs, Monte Carlo batches and sweeps are saved under `~/ArmaansBasilisk`. Set
`ARMAANS_BASILISK_HOME` to change this. Nothing leaves your machine except the optional CelesTrak TLE fetch.

## Example missions

| File | What it shows |
|---|---|
| `01_pulse_a_like_3u_sso.yaml` | 3U, sun-synchronous, Sun-pointing. A laser payload runs during passes and is shed at low charge; UHF downlink. Includes Monte Carlo and a battery × panel sweep. |
| `02_6u_nadir_body_panels.yaml` | 6U with nadir pointing and body-mounted panels. |
| `03_3u_reaction_wheels.yaml` | Closed-loop reaction-wheel attitude control and wheel power. |
| `04_tumbling_safe_mode.yaml` | Uncontrolled tumble: does the power budget survive safe mode? |
| `05_ground_station_tracking.yaml` | Slewing to track a ground station. |
| `06_eo_6u_imaging_downlink.yaml` | Earth-observation 6U: imaging over 6 targets, S-band dumps to 3 stations, panel failure and station outage. Includes Monte Carlo and a downlink × storage sweep. |

The numbers are illustrative placeholders, not any team's real data.

## Validation

`armaans-basilisk validate` runs these checks (the results are on the site's **Validation** page):

* **Translation fidelity:** the app's compiled scenario matches a hand-written copy of Basilisk's own `scenarioPowerDemo` (exact match).
* **Orbit:** two-body vs the analytic Kepler solution, energy conservation, J2 nodal regression vs the analytic secular rate, and the sun-synchronous precession rate.
* **Eclipse:** entry and exit vs an independent conical-shadow model using Skyfield / JPL DE421.
* **Passes:** AOS/LOS and max elevation vs Skyfield with a WGS84 station.
* **Power:** panel output vs the analytic flux × area × efficiency, and battery energy balance.
* **Attitude:** Sun, nadir, velocity and station pointing accuracy, and reaction-wheel convergence.
* **Operations:** data-budget conservation, downlink only in usable passes, failure injection, load shedding, load switching.
* **Tooling:** Monte Carlo reproducibility and CCSDS OEM round trip.

## Limitations

* Not flight software and not flight-qualified. Use it for design-phase estimates, with margin.
* The power model is first order. It has no cell voltage, temperature, MPPT, self-shadowing or end-of-life degradation; use failure injection or dispersions to cover those.
* Comms are a data-rate budget, not an RF link budget. Use your effective (net) rate.
* Imaging access uses an elevation mask, not a sensor field of view. It does not model clouds or Sun angle.
* Basilisk's `groundLocation` uses a spherical Earth, so pass edges agree with an ellipsoidal reference to within about 15 s.
* A TLE is converted once to an osculating state and then propagated numerically, not with SGP4.

## Architecture

```
frontend/ (React + TypeScript + Vite, CesiumJS, Plotly)  ──HTTP──▶  armaans_basilisk/server.py (FastAPI)
                                                                 ├─ schema.py     scenario model (Pydantic, JSON Schema)
                                                                 ├─ compiler.py   scenario → Basilisk simulation (+ ops scheduler module)
                                                                 ├─ engine.py     run + post-process (passes, eclipses, summary)
                                                                 ├─ montecarlo.py Monte Carlo + sweeps (process pool)
                                                                 ├─ exports.py    CSV / CZML / OEM / AEM / STK
                                                                 ├─ trust.py      per-model trust labels
                                                                 └─ validation.py independent checks
```

GitHub Pages hosts a static build. A workflow runs Basilisk on GitHub's runners to precompute the example results
(`scripts/build_demo.py`) and the validation report. When no engine is reachable, the UI falls back to that data.

## Credits & licence

Apache-2.0 (see `LICENSE` and `NOTICE`). The physics is Basilisk (ISC licence). If you publish results, please cite:
P. W. Kenneally, S. Piggott, H. Schaub, "Basilisk: A Flexible, Scalable and Modular Astrodynamics Simulation
Framework", *Journal of Aerospace Information Systems* 17(9):496–507, 2020, doi:10.2514/1.I010762.
3D by CesiumJS (Apache-2.0) with Natural Earth II imagery. Plots by Plotly.js (MIT). Validation reference: Skyfield (MIT).
This is an independent project, not affiliated with CU Boulder, LASP, Ansys/AGI or Sedaro.
