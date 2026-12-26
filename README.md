# Armaan’s Basilisk

Will your satellite idea work, and if not, what would fix it? Build a small satellite in the browser, fly it in a real physics simulation, and read the answer in one sentence.

**[Open the site](https://armaanmalhotra.github.io/armaans-basilisk/)** pick one of five examples, change anything and fly it. Nothing to install.

![Build: change the satellite and watch it react](docs/redesign/screenshots/readme-build.png)
![View: the verdict, a tested fix, and the flight](docs/redesign/screenshots/readme-view.png)

## What it does

**Build.** Choose the orbit, size, solar panels, battery, payload, radio and ground stations. The 3D satellite and four quick estimates change as you drag. *Simple* has about 20 inputs. *Advanced* has every setting, in the same groups.

**View.** Watch the satellite fly, with its data going down to each station. The page says what goes wrong first and names one change that fixes it. That change has been flown too. Below are the graphs that explain it, and files to download.

| Demo | What happens |
|---|---|
| 6U Earth imager | It photographs more than its radio can send |
| Starlink-style satellite | It works. Size and orbit are Starlink V1.5's, the power numbers are guesses |
| Tumbling after launch | It survives with only the basics on |
| Radar satellite | The radar uses more power than the panels make |
| Flat battery | Panels on the body alone are not enough |

The numbers are illustrative, with sources in the design files. They are not any team's data.

## Fly your own design

Change any example on [the site](https://armaanmalhotra.github.io/armaans-basilisk/) and press **View this satellite**. It flies in your browser, usually in under 15 seconds. A suggested fix follows, and the test runs finish in the background. Nothing is uploaded: there is no server, and your designs stay in your browser.

The browser flies a Python copy of the Basilisk models this project uses. On the five examples it is within 1 % of Basilisk itself, and a test checks that. It cannot fly reaction wheels or the full gravity map.

For those, or for Basilisk itself, run the free engine on your computer. You need Python 3.10 to 3.13.

```bash
python3 -m venv basilisk
source basilisk/bin/activate            # Windows: basilisk\Scripts\activate
pip install https://github.com/ArmaanMalhotra/armaans-basilisk/archive/refs/heads/main.zip
armaans-basilisk serve
```

The last command opens the website connected to your engine. Safari blocks this connection, so use Chrome, Edge or Firefox.

To work on the code, clone the repository, run `pip install -e ".[dev]"`, then `cd frontend && npm ci && npm run build` (Node 20 or newer). `armaans-basilisk serve` then shows your own build at http://127.0.0.1:8765.

## How it works

The physics is [Basilisk](https://hanspeterschaub.info/basilisk/), a simulator from the University of Colorado Boulder. It covers gravity, air drag, sunlight and shadow, pointing, power and station contact. This project adds the design form, data storage and downlink, failures, random runs, the verdict and the fix finder.

A finished flight is followed by up to three rounds of extra flights: larger and smaller values of the setting behind the problem, 100 runs with small random changes, and one run each with a failed panel and a lost station. The page fills in as they finish. That takes a few minutes, and longer in a browser on a small computer. Phones and computers with few cores fly 30 random runs instead of 100.

## Command line

Everything the older ten-tab site did is still here:

```bash
armaans-basilisk run armaans_basilisk/examples/06_eo_6u_imaging_downlink.yaml --csv out.csv --czml out.czml
armaans-basilisk mc  armaans_basilisk/examples/01_3u_laser_sso.yaml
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

Your designs and results are saved under `~/ArmaansBasilisk`. Set
`ARMAANS_BASILISK_HOME` to change this. Nothing leaves your machine except the optional CelesTrak TLE fetch.

## Older example files

| File | What it shows |
|---|---|
| `01_3u_laser_sso.yaml` | 3U, sun-synchronous, Sun-pointing. A laser payload runs during passes and is shed at low charge; UHF downlink. Includes Monte Carlo and a battery × panel sweep. |
| `02_6u_nadir_body_panels.yaml` | 6U with nadir pointing and body-mounted panels. |
| `03_3u_reaction_wheels.yaml` | Closed-loop reaction-wheel attitude control and wheel power. |
| `04_tumbling_safe_mode.yaml` | Uncontrolled tumble: does the power budget survive safe mode? |
| `05_ground_station_tracking.yaml` | Slewing to track a ground station. |
| `06_eo_6u_imaging_downlink.yaml` | Earth-observation 6U: imaging over 6 targets, S-band dumps to 3 stations, panel failure and station outage. Includes Monte Carlo and a downlink × storage sweep. |
| `07_6u_sun_pointing_with_turns.yaml` | The same 6U facing the Sun and turning to daylit targets and stations, with an RF link budget. Compare it with 06. |
| `08_rideshare_first_days_3u.yaml` | 3U tumbling after a rideshare separation, starting from a separation state. For `armaans-basilisk firstdays`. |

The numbers are illustrative placeholders, not any team's real data.

## Validation

`armaans-basilisk validate` runs these checks (the site shows the count under **⋯ → How accurate is this?**, and `validation/REPORT.md` has the details):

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
* The readouts on Build are quick estimates made in the browser. For the five demos they are within 10 % of Basilisk (`frontend/tests/unit/estimate.test.ts`). On View, the examples and flights from your own engine come from Basilisk. Designs flown in the browser come from a copy of its models: the Sun and Moon from short formulas, J2 gravity, and ideal pointing (`tests/test_lite.py` compares the two).
* The suggested fix changes one thing at a time. It is the smallest value tried that clears the problem and holds in 9 of 10 random runs, not the cheapest or the best overall.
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
frontend/ (React + TypeScript + Vite + Three.js)       ──HTTP──▶  armaans_basilisk/server.py (FastAPI)
                                                                 ├─ schema.py     scenario model (Pydantic, JSON Schema)
                                                                 ├─ compiler.py   scenario → Basilisk simulation (+ ops scheduler module)
                                                                 ├─ engine.py     run + post-process (passes, eclipses, summary)
                                                                 ├─ pointing.py   turns to stations and targets
                                                                 ├─ link.py       RF link budget, power flux density
                                                                 ├─ insight.py    verdict, tested fix, what-if cases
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

GitHub Pages hosts a static build. A workflow runs Basilisk on GitHub's runners to save the five example flights (`scripts/build_demo.py`) and the validation report.

A visitor's own design flies in the page. `scripts/build_browser_engine.py` packs this Python code with [Pyodide](https://pyodide.org), which is Python built for browsers, into about 19 MB that the site serves itself. `lite.py` stands in for the compiled Basilisk, and `browser.py` answers the page as `server.py` would. `frontend/src/engine.worker.ts` runs one copy for the page and up to six more for the test runs, and keeps finished flights in the browser's own storage.

To try that locally: `python scripts/build_browser_engine.py`, then `cd frontend && npm run build`, and open the page with `?demo` in its address. The older pages are kept in `frontend/src/legacy/` and are not part of the site.

## Credits & licence

Apache-2.0 (see `LICENSE` and `NOTICE`). The website also ships Pyodide, unmodified, under MPL-2.0. The physics is Basilisk (ISC licence). If you publish results, please cite:
P. W. Kenneally, S. Piggott, H. Schaub, "Basilisk: A Flexible, Scalable and Modular Astrodynamics Simulation
Framework", *Journal of Aerospace Information Systems* 17(9):496–507, 2020, doi:10.2514/1.I010762.
3D by Three.js (MIT). Coastlines from Natural Earth (public domain). Validation reference: Skyfield (MIT).
This is an independent project, not affiliated with CU Boulder, LASP, Ansys/AGI, Sedaro or SpaceX.
