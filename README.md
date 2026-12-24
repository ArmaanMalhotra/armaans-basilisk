# Armaan’s Basilisk

What happens to a satellite when a solar panel fails and a ground station goes offline? This mission simulator uses [Basilisk](https://hanspeterschaub.info/basilisk/) to model power, pointing, storage and ground contact over time.

**[Explore a 48-hour mission](https://armaanmalhotra.github.io/armaans-basilisk/#/run/06_eo_6u_imaging_downlink)** · [Compare 100 runs](https://armaanmalhotra.github.io/armaans-basilisk/#/mc/mc_06_eo_6u_imaging_downlink) · [Validation results](https://armaanmalhotra.github.io/armaans-basilisk/#/validation)

## Two faults to look for

The [6U example](armaans_basilisk/examples/06_eo_6u_imaging_downlink.yaml) starts with Svalbard offline for six hours. At hour 12, one solar panel fails for twelve hours. Follow the battery and storage plots, then compare the same design across the Monte Carlo runs. The [parameter sweep](https://armaanmalhotra.github.io/armaans-basilisk/#/sweep/sweep_06_eo_6u_imaging_downlink) varies downlink rate and storage together.

The demo runs in your browser with nothing to install: open an example, change it and press Run. It uses a Python copy of the engine that is checked against Basilisk; the example results come from Basilisk itself. Install the local engine below for the real thing. This is an independent design study tool built on CU Boulder’s Basilisk framework. See the [model limits](#limitations) before interpreting results.

## What it does

It answers the questions a small satellite team meets before it buys hardware or signs contracts:

* Will the battery survive eclipse season?
* How much data gets down each day?
* When are the passes?
* What happens if a solar panel dies?
* How likely is it all to go wrong?
* Which ground stations do we need, and what will they cost?
* How many satellites give the revisit our customers want?
* Will the licence pre-checks pass, and what do I send the launch provider?

| Area | Capability |
|---|---|
| **Scenario builder** | Choose the orbit: sun-synchronous (from altitude + LTAN), Keplerian, a real satellite's TLE fetched from CelesTrak, or a separation state from your launch provider. Set mass and inertia (CubeSat presets) and the attitude mode (Sun, nadir, ground-station tracking, inertial, tumbling). Add solar panels, loads and payloads, battery, data storage and downlink, ground stations and imaging targets. Live validation and a quick budget update as you type. |
| **Import from Satsheet** | Open a Satsheet project (`.satsheet.json`) to turn its mass, power modes, battery, link and data budgets into a scenario, with a list of what was copied, changed or assumed. |
| **Turning to work** | Charge on the Sun (or stay nadir), turn the camera to a target or the antenna to a station when one is in reach, then turn back, within your turn rate and priorities. This is what trades power against images and data. |
| **Link budget** | Data rate from range, elevation and antenna direction at every step: EIRP, G/T, losses, coding modes (DVB-S2 presets), required margin. Or use one fixed rate. |
| **Design review** | One click runs your design through eight start dates, launch altitude and LTAN errors, end-of-life panels and battery, lost panels, a lost station and tumbling safe mode, each in the season and orbit that is worst for it. Safe mode must recover from 95 % of the 1,600 tumbles tried. You get the limiting case and a report to print. |
| **Ground stations** | Which stations are worth paying for? Tries every set of your candidates against your orbit, pointing, link and data, and ranks them by cost at your quoted prices, with data delivered, data age and antenna minutes. The best set is then checked by a full simulation with turn time, transmitter power and the battery. |
| **Constellation** | How many satellites in how many planes for a given revisit? Scores every layout on your targets, with their elevation and daylight limits. |
| **Licensing pre-check** | Orbital lifetime against the FCC 5-year rule, launch-slip sensitivity, power flux density against the ITU masks, small-satellite (Part 25) criteria, and the input list for NASA DAS. A pre-check, not a filing. |
| **First days after launch** | From a separation state: predicted passes with uncertainty, how the uncertainty grows, and ephemerides with covariance (CCSDS OEM, Modified ITC) to rehearse what rideshare customers must publish. |
| **Physics (Basilisk 2.12)** | Numerical orbit propagation with point-mass / J2 / GGM03S spherical-harmonic gravity, Sun and Moon third-body gravity, drag from NRLMSIS 2.1 density at the current altitude and forecast solar activity, DE430 ephemerides, and the conical umbra/penumbra `eclipse` model. Attitude is either ideal pointing or closed-loop MRP feedback with 3 reaction wheels. Power uses `simpleSolarPanel`, `simplePowerSink` and `simpleBattery`, with losses in the regulators and battery; ground-station and target access uses `groundLocation`. |
| **Operations** | Loads switch on in sunlight, in eclipse, during passes or over targets. Low-battery load shedding with hysteresis. Data budget: payload and housekeeping data fill storage, downlink happens during usable passes, and overflow is lost. Imaging targets can require daylight. You see revisit times and how old data is when it lands. |
| **Failure injection** | Panel failure or degradation, battery capacity loss, stuck-on or dead loads, ground-station outages and transmitter failure, each inside a time window. |
| **Monte Carlo** | Disperse up to 16 inputs. Cases run in parallel on your CPU cores. You get a failure rate with a Wilson 95 % CI, Spearman sensitivity ranking, SOC spaghetti plots, and worst cases you can re-run with full 3D. |
| **Parameter sweeps** | 1-D and 2-D trade studies (e.g. battery size × panel area, downlink rate × storage) shown as heat maps, with a best-feasible-design pick. |
| **Results** | CesiumJS 3D/2D playback with attitude and ground links. A mission timeline (eclipse, passes, targets, transmitting, load shedding, failures) and synchronised engineering plots. Pass and eclipse tables (click to jump), energy by load, and side-by-side comparison of up to 4 runs. |
| **Exports** | CSV time series, CZML, CCSDS OEM and AEM, STK `.e` ephemeris, scenario YAML, summary JSON. Ephemerides with covariance and the printable review come from their own pages. Scenarios are plain YAML that you can keep in git or share as a link. |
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

`serve` opens the hosted UI, which detects the engine on your machine and uses it instead of the browser version.
If it doesn't, click **Full engine**, then **Connect**. Your data stays local: the page talks only to `127.0.0.1`.
Chrome, Edge and Firefox allow this; Safari blocks it, so build the UI locally to use Safari.

To serve the UI from the engine itself (offline use, or after changing the UI), build it once with Node 20+:
`cd frontend && npm ci && npm run build`. Then `armaans-basilisk serve` serves everything at http://127.0.0.1:8765.

Command line:

```bash
armaans-basilisk run armaans_basilisk/examples/06_eo_6u_imaging_downlink.yaml --csv out.csv --czml out.czml
armaans-basilisk mc  armaans_basilisk/examples/01_pulse_a_like_3u_sso.yaml
armaans-basilisk review    armaans_basilisk/examples/07_6u_sun_pointing_with_turns.yaml --out review.html
armaans-basilisk licensing armaans_basilisk/examples/07_6u_sun_pointing_with_turns.yaml
armaans-basilisk firstdays armaans_basilisk/examples/08_rideshare_first_days_3u.yaml
armaans-basilisk stations  armaans_basilisk/examples/07_6u_sun_pointing_with_turns.yaml --candidates my_quotes.csv
armaans-basilisk constellation armaans_basilisk/examples/07_6u_sun_pointing_with_turns.yaml --max-gap-h 24
armaans-basilisk import-satsheet my_satellite.satsheet.json   # writes my_satellite.yaml
armaans-basilisk validate          # full validation suite -> validation/REPORT.md
armaans-basilisk schema > scenario.schema.json
```

`my_quotes.csv` needs the columns `name,lat_deg,lon_deg`, and can have `alt_m`, `min_elevation_deg`, `g_over_t_dBK`,
`price_per_minute`, `price_per_pass` and `price_per_month`.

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
| `07_6u_sun_pointing_with_turns.yaml` | The same 6U facing the Sun and turning to daylit targets and stations, with an RF link budget. Compare it with 06. |
| `08_rideshare_first_days_3u.yaml` | 3U tumbling after a rideshare separation, starting from a separation state. For the First days page. |

The numbers are illustrative placeholders, not any team's real data.

## Validation

`armaans-basilisk validate` runs these checks (the results are on the site's **Validation** page):

* **Translation fidelity:** the app's compiled scenario matches a hand-written copy of Basilisk's own `scenarioPowerDemo` (exact match).
* **Orbit:** two-body vs the analytic Kepler solution, energy conservation, J2 nodal regression vs the analytic secular rate, and the sun-synchronous precession rate.
* **Eclipse:** entry and exit vs an independent conical-shadow model using Skyfield / JPL DE421.
* **Passes:** AOS/LOS and max elevation vs Skyfield with a WGS84 station.
* **Power:** panel output vs the analytic flux × area × efficiency, battery energy balance, and conversion losses vs a hand calculation.
* **Attitude:** Sun, nadir, velocity and station pointing accuracy, reaction-wheel convergence, and the aim of the pointing plan vs WGS84 sites in Skyfield's Earth frame.
* **Drag and uncertainty:** decay rate vs the analytic circular-orbit rate, and first-days uncertainty growth vs Clohessy–Wiltshire theory.
* **Link and light:** the published AMSAT/IARU NEUTRON-1 link budget to 0.1 dB, and Sun elevation at targets vs Skyfield.
* **Operations:** data-budget conservation, downlink only in usable passes, failure injection, load shedding, load switching.
* **Tooling:** Monte Carlo reproducibility and CCSDS OEM round trip.

## Limitations

* Not flight software and not flight-qualified. Use it for design-phase estimates, with margin.
* In the online demo your own runs use a Python copy of the engine: no reaction wheels, no GGM03S gravity, one processor core. `tests/test_lite.py` compares it with Basilisk over 12-hour runs (positions within 0.1 km, battery charge within 0.1 %).
* The power model is first order: fixed conversion efficiencies, and no cell voltage, temperature or self-shadowing. Scenario files without a `power_losses` section have no losses, so their margins are optimistic. The design review covers end of life with two factors you choose.
* The link budget uses a simple antenna pattern and no interference. Replace it with your measured pattern before you commit.
* Imaging access uses an elevation mask and a minimum Sun elevation, not a sensor field of view. It does not model clouds.
* The pointing plan has no Sun or star-tracker keep-out angles, and turns to every site in reach.
* The station planner assumes stations are free when you want them. It ships no prices, because providers do not publish them: enter your quotes.
* Constellation revisit leaves out clouds, storage, power and turn time, and assumes the layout is maintained.
* Licensing is a pre-check from public rules, not legal advice. Casualty and collision numbers must come from NASA DAS.
* First-days files are for rehearsal until you have your own orbit solution. Never send them as operational data.
* Atmospheric density can differ from the average by a factor of 2 or more, which moves lifetimes just as much.
* Pass times match Skyfield to under 1 s for the same orbit. Real pass times also depend on how well the orbit is known: a launch-injection error or old TLE matters far more.
* A TLE is converted once to an osculating state and then propagated numerically, not with SGP4.

## Architecture

```
frontend/ (React + TypeScript + Vite, CesiumJS, Plotly)  ──HTTP──▶  armaans_basilisk/server.py (FastAPI)
                                                                 ├─ schema.py     scenario model (Pydantic, JSON Schema)
                                                                 ├─ compiler.py   scenario → Basilisk simulation (+ ops scheduler module)
                                                                 ├─ engine.py     run + post-process (passes, eclipses, summary)
                                                                 ├─ pointing.py   turns to stations and targets
                                                                 ├─ link.py       RF link budget, power flux density
                                                                 ├─ review.py     design-review cases and report
                                                                 ├─ network.py    ground-station sets and cost
                                                                 ├─ constellation.py  satellites and planes vs revisit
                                                                 ├─ licensing.py  licence pre-check (uses lifetime.py)
                                                                 ├─ firstdays.py  separation state → passes, covariance
                                                                 ├─ geodesy.py    WGS84 sites, Earth rotation
                                                                 ├─ montecarlo.py Monte Carlo + sweeps (process pool)
                                                                 ├─ satsheet.py   Satsheet project → scenario
                                                                 ├─ exports.py    CSV / CZML / OEM / AEM / STK
                                                                 ├─ trust.py      per-model trust labels
                                                                 └─ validation.py independent checks
```

GitHub Pages hosts a static build. A workflow runs Basilisk on GitHub's runners to precompute the example results
(`scripts/build_demo.py`) and the validation report. When no local engine is reachable, the UI shows those examples and runs your own
designs inside the page: `browser.py` and `lite.py`, in Pyodide, packed by `scripts/build_browser_engine.py`.

## Credits & licence

Apache-2.0 (see `LICENSE` and `NOTICE`). The physics is Basilisk (ISC licence). If you publish results, please cite:
P. W. Kenneally, S. Piggott, H. Schaub, "Basilisk: A Flexible, Scalable and Modular Astrodynamics Simulation
Framework", *Journal of Aerospace Information Systems* 17(9):496–507, 2020, doi:10.2514/1.I010762.
3D by CesiumJS (Apache-2.0) with Natural Earth II imagery. Plots by Plotly.js (MIT). Validation reference: Skyfield (MIT).
This is an independent project, not affiliated with CU Boulder, LASP, Ansys/AGI or Sedaro.
