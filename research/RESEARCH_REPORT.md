# Research Report: an open-source, browser-based mission simulator built on Basilisk

*Prepared 21 December 2026. Research only: no app code has been written.*

This report draws together five detailed research notes in this folder. Each note has full citations, often 60–100 sources, and marks which claims could not be checked:

| File | Covers |
|---|---|
| [01_basilisk_and_vizard.md](01_basilisk_and_vizard.md) | Basilisk's capabilities, install, API, web-drivability, performance, licence, activity, validation; Vizard |
| [02_sedaro_and_stk.md](02_sedaro_and_stk.md) | STK, free STK and its end, pricing, user complaints, Sedaro, other commercial tools, trademarks |
| [03_alternatives_and_prior_art.md](03_alternatives_and_prior_art.md) | What students use today; existing open-source front ends; fork/borrow table; copyleft red flags |
| [04_architecture_data_costs.md](04_architecture_data_costs.md) | Architecture, stack, scenario format, 3D/plots, Monte Carlo, data sources, costs, credits |
| [05_legal_licensing_export.md](05_legal_licensing_export.md) | Naming, licence choice, crediting Basilisk, export control, UChicago IP, privacy, data terms, PULSE-A |

In this report, a citation like "(01 §5)" means "see section 5 of note 01". Key external sources are linked inline and listed at the end. I re-checked the most important facts myself (Basilisk's PyPI release and licence, Vizard's licence, the prior-art repositories, and the new export rule). Those are marked ✔.

---

## TL;DR

1. **The idea is sound, and the timing is good.**
   - Free STK ended with v12.2 in 2021, when Ansys re-bundled it into paid tiers. STK Cloud, the only browser and Mac option, shut down on 31 Dec 2025. STK Desktop is Windows-only (02 §2).
   - Sedaro has no free or academic tier and now sells mainly to defence customers (02 §4).
   - No existing **open-source, browser-based** mission simulator does orbit, attitude, power, battery, passes and Monte Carlo together (03, "The gap").
2. **Basilisk is a good engine for this** (01).
   - It installs with one command (`pip install bsk`) ✔. Version 2.12.2 came out on 1 Nov 2026. Pre-built packages exist for Windows, Apple-Silicon Macs and Linux, but not Intel Macs.
   - Licence: ISC (permissive) ✔.
   - Very active: 9 releases in 2026 and roughly 2,600 commits in the past year.
   - Every v1 feature you listed maps to a named, tested Basilisk module.
   - Its orbit results agree with NASA GMAT and Orekit to about 1 m over 30 days.
   - **Caveat:** its solar-panel and battery models are simple "first-order" models, with no published cross-validation.
3. **Someone has already "vibecoded" a no-code Basilisk app.** ✔ It's **SpaceMissionStudio** (github.com/0h3xn4/basilisk-SpaceMissionStudio).
   - Claude Code wrote it in about three months (Sep–Dec 2026). It is very feature-rich: forms, 48 templates, Monte Carlo, 3D, thermal, CCSDS import/export.
   - **It is a desktop app for Windows and Linux only. It has no browser version and no Mac support.**
   - **Since Nov 2026 its licence has been EUPL-1.2, a copyleft licence.** Like AGPL, it requires anyone who hosts it to publish their source. Its last ISC version is 2.6.0.
   - **What this means:** our niche is narrower than "nobody has done this". Our angle is **browser-first, works on Macs and Chromebooks, shareable links, a permissive licence, and visible validation.**
4. **Three closed-source browser competitors already exist.** They are Space Mission Designer (free tier plus $25/month Pro, has a battery model), CMAT and Defiant Smallsat. None is open source or Basilisk-based, and none publishes validation evidence (02 §5, 03 §A.3).
5. **Architecture: "local-first" plus a small hosted demo, from one codebase** (04 §1).
   - The tool is a Python package. One command opens a browser tab, and Basilisk runs on the student's own laptop, for free.
   - The same backend in a Docker container gives a hosted "try it now" demo for Intel Macs, Chromebooks and lab PCs.
   - **Running Basilisk inside the browser (WebAssembly) is not realistic for v1.** Nobody has done it, and it needs specialist build work (01 §5, 04 §1.2c).
6. **Stack** (04 §2):
   - Browser: React + TypeScript, with CesiumJS (via Resium) for 3D and Plotly for plots.
   - Backend: FastAPI + Pydantic in Python.
   - Scenarios: versioned YAML files with units in every field name.
   - Avoid Cesium's paid "ion" service: its free tier excludes funded university research.
7. **Money:** compute is nearly free.
   - Local mode costs $0, a small hosted demo about $0–10/month, and hosting for about 50 teams with Monte Carlo about $50–150/month, largely coverable by free cloud credits.
   - **The main cost is your AI coding subscription ($20–200/month)** (04 §7).
8. **Legal** (05):
   - **Naming:** don't use STK, Sedaro or Basilisk in the product name. "Powered by Basilisk" is fine.
   - **Licence:** use Apache-2.0.
   - **Credit:** keep Basilisk's ISC notice and cite Kenneally, Piggott & Schaub (2020).
   - **Export control:** public open-source code is "published" and outside US export controls. A new Commerce rule published today ✔ separates mission-planning software from software that commands spacecraft.
   - **Before launch,** email UChicago's Export Control Office and the Polsky Center (university IP).
9. **Realistic timeline:** a usable alpha in about **8–10 weeks**, and v1.0 in about **5–6 months** at 10–15 hours/week of vibecoding. It could be faster: SpaceMissionStudio shows how quickly this can go.
10. **My recommendation (detail below): go ahead, with a sharper position and a narrow v1.** Before any code, spend about two weeks on four things:
    - talk to PULSE-A about what they actually need (they currently use NASA's 42 simulator for attitude work)
    - contact the SpaceMissionStudio author and AVS Lab
    - pick a name
    - benchmark Basilisk speed

---

## What I recommend

**Build it, positioned as "the open-source, browser-based, Basilisk-powered mission simulator for student teams: free, works on any laptop, shareable by link, with every result labelled by how well it is validated."**

1. **v1 stays deliberately narrow:**
   - one spacecraft in Earth orbit
   - sun-pointing and nadir-pointing using "ideal pointing", which is fast and needs no reaction-wheel tuning
   - solar panels, a battery and power loads
   - ground stations and pass tables
   - Monte Carlo over a handful of parameters, with a "% of runs where the battery drops below X" answer
   - 3D playback, plots, and save/share/compare

   SpaceMissionStudio shows that breadth is easy to vibecode. What makes a tool *trustworthy* is a small set of features done right and validated.
2. **Local-first, plus a hosted demo.** Use the same React UI, with the backend either on your laptop (`uvx yourtool`) or in a container on Cloud Run or Fly.io.
3. **Validation is a feature, not an afterthought.** Every result carries a "trust badge". A public "Validation" page shows:
   - Basilisk's own tests passing
   - comparisons of our outputs with Basilisk's reference scripts
   - comparisons of passes and eclipses with independent tools (Skyfield, Orekit)
4. **Make friends, not forks.**
   - Email AVS Lab (Prof. Hanspeter Schaub) to introduce the project.
   - Email the SpaceMissionStudio author. Its ISC-licensed v2.6.0 is legally reusable, but working together beats copying.
   - Watch the basilisk-docker authors' planned YAML scenario format (03 §B.1).
5. **Apache-2.0 licence, an independent name, and local-first storage.** No user accounts in v1, which keeps privacy, export-control and cost exposure close to zero.

---

## 1. Basilisk: what it can and can't do, and how we'd use it

*(Full detail: 01.)*

**What it is.** Basilisk is a Python package with fast C/C++/Rust modules, co-developed by CU Boulder's AVS Lab and LASP. It has about 124 simulation modules, 106 flight-software modules and 116 example scripts.

**How our features map to Basilisk modules** (01 §1a):

| Our feature | Basilisk module(s) | Notes |
|---|---|---|
| Orbit | `orbitalMotion.elem2rv` → `spacecraft.hub`; TLE/OMM import via `tleHandling`/`ommHandling` | TLE is only the *starting* state. Basilisk then propagates numerically, not with SGP4 |
| Gravity, drag, Sun/Moon, eclipse | `gravBodyFactory` (incl. spherical harmonics), `dragEffector` + atmosphere models, `spiceInterface`, `eclipse` | |
| Mass and inertia | `spacecraft.hub.mHub`, `IHubPntBc_B` | |
| Sun-pointing / nadir | `locationPointing`, `sunSafePoint`, `oneAxisSolarArrayPoint` / `hillPoint` | "Ideal" pointing via `attRefInMsg` is much faster than full reaction-wheel control |
| Solar panels | `simpleSolarPanel` | Cosine law × eclipse × efficiency × area. **No self-shadowing** |
| Battery | `simpleBattery` | An "energy bucket": no voltage, temperature or ageing |
| Loads | `simplePowerSink`, `ReactionWheelPower` | |
| Ground stations | `groundLocation` | Gives a per-step "has access" flag; **we build the pass list ourselves** |
| Monte Carlo | `MonteCarlo.Controller`, `Dispersions`, `RetentionPolicy` | Process-parallel, reproducible from seeds |

**Closest template:** `examples/MultiSatBskSim` already wires together panels, battery, ground stations and sun/nadir/location pointing modes.

**What it can't do, or does only roughly** (01 §2):
- No SGP4 propagation inside the simulation.
- First-order power and battery models.
- No spacecraft thermal network.
- No ground-based orbit determination.
- No mission scheduler.
- No coverage statistics.
- A simple spherical-Earth ground-station model.
- No GUI and no scenario file format. **That last gap is exactly what we fill.**

**Install** (01 §3):
- `pip install bsk` ✔: Python 3.9–3.14; Windows x64, Apple-Silicon macOS and Linux x64/arm64.
- **No Intel-Mac package.**
- The download is about 75 MB, about 280 MB installed, and ephemeris data downloads on first use.
- There is an official Docker image, `ghcr.io/avslab/basilisk`, about 764 MB compressed.

**Python API.** A simulation is built as Process → Task (fixed time step) → Modules. Modules are wired with messages (`inMsg.subscribeTo(outMsg)`) and logged with "recorders". Time is in nanoseconds and attitude in MRPs, so our scenario format must hide those units (01 §4).

**Driving it from a web app** (01 §5): feasible.
- Run **one simulation per worker process**, because Basilisk has process-wide shared state (SPICE, module IDs). Basilisk's own Monte Carlo tool works the same way.
- Importing Basilisk takes about 1–12 seconds, so keep worker processes warm.
- **WebAssembly:** no one has compiled Basilisk to run in the browser. It would mean months of specialist work against a fast-moving codebase. Not for v1.

**Performance** (01 §6):
- The only published figure is about **500–1000× faster than real time** (BSK-RL paper, 2024).
- Estimated from that: a 1-day run with full reaction-wheel control at a 1 s step takes about 1.5–3 minutes; with ideal pointing at a 10–60 s step it should take seconds.
- **Unverified: benchmark this in week 1.**

**Licence** (01 §7): ISC ✔. Its dependencies are permissive or weak-copyleft: Eigen (MPL-2.0), NAIF SPICE (free; bundling is allowed), Protobuf (BSD), MuJoCo (Apache). **No GPL or AGPL anywhere in the chain.**

**Activity** (01 §8):
- Stats: 440 stars, 74 named contributors, 9 releases in 2026, issues usually closed within days. The latest commit was pushed today.
- **Risk:** the API changes every release. **Pin an exact Basilisk version** and record it in every result.

**Vizard (its 3D viewer)** (01 §10):
- **Open source since May 2026 (ISC)** ✔. Pre-built binaries are freeware under CC BY 4.0.
- It is a **Unity desktop app**, not a web component. One community fork has an experimental WebGL browser build, without the Basilisk bridge.
- Its data format (`vizMessage.proto`) is public, so we could also offer an "Open in Vizard" button for power users.
- **Recommendation:** build our own CesiumJS viewer, and don't depend on Unity.

---

## 2. Sedaro and STK

*(Full detail: 02.)*

### STK (Ansys, now part of Synopsys)

**Ownership:**
- Ansys bought AGI for $700M (completed 1 Dec 2020).
- Synopsys bought Ansys (completed 17 Jul 2025).

**Current version:** STK 13.1.

**Features:**
- **Propagators:** two-body, J2, J4 and SGP4, plus HPOP and Astrogator in Premium.
- **Analysis:** access and coverage, attitude profiles, a Solar Panel tool, SEET space environment, comms, radar, EO/IR and conjunction analysis.
- **Platform:** a 3D/2D desktop app that runs on **Windows only**.
- **Python API:** "PySTK" (MIT), which still needs a paid STK licence.

**Tiers:** Pro → Premium (Space/Air) → Enterprise, with add-ons sold separately: SOLIS (detailed power and attitude subsystems), ODTK and STK Engine.

**Price:** no public list price; it's quote-only. The only public figures are unverified: a competitor says "tens of thousands of dollars per seat per year", and a 2011 forum post said over $200K for a full toolset.

### Free STK: what it had and how it ended (02 §2)

**What it included.** STK was free from 1997 to 2021, with a permanent licence after sign-up. It had:
- satellites, aircraft and ground sites
- **two-body, J2, J4 and SGP4** propagation, plus a satellite database
- basic attitude profiles
- **access (pass) calculations with basic constraints**
- reports, graphs and CSV export
- **a time-animated 3D globe and 2D map**

**What it lacked:** solar-panel power, lighting constraints, any battery modelling, and attitude-control simulation. Those were paid. Even paid STK has no built-in battery model without the SOLIS add-on; students export to Excel or MATLAB.

**How it ended:**
- **Last free version:** 12.2 (12 Apr 2021). **First paid-only version:** 12.3 (20 Oct 2021), which moved to Ansys licensing. Paid bundles followed in 12.4 (Feb 2022).
- **No official announcement exists.** The clearest statement comes from a reseller, and AGI's FAQs confirm the cut-off.
- **The likely cause is the Ansys takeover,** though no reason was published.

**What replaced it:** nothing equivalent.
- STK Viewer: free but read-only.
- 14-day trial and certification licences.
- One-year, institution-only "For Unfunded Educational Use" academic licences. AGI says it "does not give out licenses directly to students".
- STK Cloud: shut down on 31 Dec 2025.

### What users miss (02 §3)

**Complaints:**
- a free, legitimate, cross-platform way to do orbit, pass and 3D work
- Windows-only installs
- licence-server hassle (UCI collects student hostnames for its licence file)
- 14-day trials
- a steep learning curve
- no easy power or battery workflow

**What they liked:** it was free and "good enough", it was the industry standard and a CV item, and it had a satellite database and nice 3D for presentations.

⚠ **Evidence gap:** Reddit blocks automated access, so we have few verbatim user quotes. Spend 30 minutes searching r/cubesat and r/aerospace by hand, or simply ask student teams.

### Sedaro (02 §4)

**Company:** Arlington, VA; development began in 2019. Funding includes 20 SBIR/STTR awards and **up to $45M from a Space Force STRATFI award (Sep 2026)**.

**Product:** it started as "Sedaro Satellite", a browser-based digital twin covering power, thermal and attitude, with CesiumJS playback. By 2026 it has **pivoted to national-security "mission engineering"**.

**Pricing:** none public, and **no free, academic or student tier**.

**Open-source pieces:**
- Python client: GPLv3
- `model-exchange`: GPL-3.0
- "Sedaro Nano": a recruiting exercise with **no licence**, so it can't be forked

There is **no open-source Sedaro simulation engine.**

**Other comparables:** FreeFlyer (free for students with a .edu email, Windows), MATLAB `satelliteScenario` (campus licences), Valispace (budgets), and the closed-source browser upstarts in §3.

---

## 3. What students and small teams use today

*(Full detail: 03 Part A.)*

| Tool | Licence | Good | Bad for student teams |
|---|---|---|---|
| **NASA GMAT** | Apache-2.0 | Free, trusted, broad trajectory and optimisation features; R2026a (May 2026) | Dated desktop UI, steep learning curve, no power, battery or attitude-control simulation; NASA budget cuts are a medium-term risk |
| **FreeFlyer** | Proprietary | Professional grade; free for .edu students | Windows-only, closed, licence lapses at graduation, excludes small teams |
| **KeepTrack** | **AGPL-3.0** | Polished, fast browser tracker | A catalogue tracker, not a spacecraft design tool; AGPL blocks reuse |
| **Orekit** (+ orekit-jpype) | Apache-2.0 | Flight-proven, rigorous; powers Space Mission Designer and JSatOrb | A Java library, not an app; no power models |
| **poliastro → hapsira / boinor** | MIT | Good for teaching in Jupyter | poliastro archived (2023); hapsira dormant since Jan 2024; no power or attitude |
| **NASA 42** | NOSA 1.3 | Gold-standard attitude dynamics; **PULSE-A uses it** | Text-file configuration, desktop-only, no power model, non-standard licence |
| **NASA NOS3** | NOSA 1.3 | Flight-software-in-the-loop test bed (cFS + 42) | Heavy virtual machines; aimed at flight-software engineers |
| **Skyfield / sgp4** | MIT | Standard Python TLE and pass tools | Libraries only, but **ideal for cross-checking our passes** |
| **Nyx** / ANISE | **AGPL-3.0** / MPL-2.0 | Modern Rust astrodynamics | Nyx's AGPL applies even to unmodified use |
| **tudatpy** | BSD-3 | Research-grade; good cross-check | Library; conda install |
| **MATLAB satelliteScenario** | Proprietary | Common in coursework; simple API | Licence ends at graduation; no power model |
| **Valispace** | Proprietary | Shared budget database that survives team turnover | Budgets, not physics |
| **Space Mission Designer** | Closed, freemium ($0 / $25 a month) | **Closest product to our vision:** browser, power + battery, passes, links | Closed; maker not named; no published validation; Orekit-based |
| **CMAT** | Closed, freemium | Browser; LEO CubeSat analyses; 12 months free for students | Closed; orbit-average power only |
| **Defiant Smallsat** | Closed, free | Browser all-in-one budgets | Closed; maker and engine unknown |

**University precedent:** **JSatOrb** (ISAE-SUPAERO): an Angular + Cesium front end on an Orekit back end, reported as MIT. Its repository's licence is unverified.

**Key insight for PULSE-A** (03 §A.2): their 2025 paper says they use **NASA 42** (attitude), **Zemax** (optics), **CubeSpace's tool** (attitude-system power), **Thermal Desktop** (thermal) and **NASA cFS** (flight software). For them, our v1 competes on **orbit + power + battery + passes + Monte Carlo in one place**, not on attitude-control detail.

---

## 4. Who has already tried this, and what we can reuse

*(Full detail: 03 Part B and its addendum.)* All entries checked on 21 Dec 2026.

**Basilisk front ends:**

| Project | What it is | Licence | Reuse? |
|---|---|---|---|
| **SpaceMissionStudio** ✔ | Vibecoded (Claude Code) desktop app (Qt) on Basilisk: forms + JSON, 48 templates, power/link/data, Monte Carlo, 3D, thermal, CCSDS, CLI. v2.30.0 (19 Dec 2026). Windows and Linux only | **EUPL-1.2 (copyleft) after v2.6.0**; v1.0–2.6.0 ISC | ⚠ Don't copy current code into a permissive project. The ISC v2.6.0 snapshot is reusable with notices. **Better: talk to the author** |
| **basilisk-mcp** ✔ | MCP server so Claude can build and run Basilisk sims, plus a local browser dashboard and "Orbit Review" recording viewer | ISC | Yes. Closest *browser* prior art; contact the author |
| **BSK-Cloud** ✔ | "Spacecraft Simulation as a Service": FastAPI + RabbitMQ + workers + JSON templates | **No licence** | No; architecture ideas only |
| **basilisk-docker** | Pinned Basilisk container; authors plan a **YAML scenario format** | MIT | Yes; watch or collaborate |
| **bsk_rl** (AVS Lab) | Satellite configuration patterns, power and data models | MIT | Yes |
| **basilisk-tools** | Checks for AI mistakes (units, frames, unconnected messages) | MIT | Yes; ideas for our validation layer |

**Browser and visualisation building blocks:**
- **CesiumJS** (Apache-2.0)
- **satvis** (MIT ✔): Cesium + satellite.js, pass lists, shareable-URL state. **Best front-end reference.**
- **satellite.js** (MIT)
- **czml3** (BSD-3)
- **Resium** (MIT)
- **Open Space Toolkit** (Apache-2.0)

**⚠ Copyleft and other red flags** (03 §B.5):
- **AGPL-3.0:** KeepTrack and its library ootk, Nyx, SatNOGS code, Stellarium Web Engine, TLEscope. Copying any of them into a hosted app forces the *whole* app, server included, under AGPL.
- **EUPL-1.2:** SpaceMissionStudio after v2.6.0. EUPL also counts "providing access" over a network as distribution.
- **GPL:** Celestia, gpredict, gr-satellites, satkit, CubeSatSim, OreSat, Sedaro's client and model-exchange. These contaminate any downloadable build.
- **NOSA 1.3:** NASA 42 and NOS3. Run them side by side, but don't copy their code.
- **No licence (look but don't copy):** Sedaro Nano, BSK-Cloud, OpenSatKit.

---

## 5. How we'd build it

*(Full detail: 04.)*

### Where Basilisk runs

| | Your laptop (local) | Our server (hosted) | In the browser (WebAssembly) |
|---|---|---|---|
| Cost to us | $0 | $0–150+/mo | $0 |
| Works on | Windows, Apple-Silicon Mac, Linux | Anything | Anything (in theory) |
| Difficulty to vibecode | Low | Medium | **Very high, unproven** |
| Privacy / export control | Best: data never leaves the laptop | We hold user data | Good |
| Verdict | **v1 default** | **v1.x demo** | v2+ research spike, ideally with AVS Lab |

### Recommended shape

```
 Browser (one React app, always the same)
   ├─ Scenario editor: forms generated from the scenario schema
   ├─ 3D: CesiumJS + Resium, CZML playback, bundled Natural Earth imagery (no Cesium ion)
   ├─ Plots: Plotly (power, battery, attitude, pass Gantt chart, Monte Carlo histograms)
   └─ Compare view; "preview" orbit via satellite.js (clearly labelled "not Basilisk")
            │  HTTP/JSON
   ┌────────┴──────────────────────────┐
   │ Mode A: `uvx yourtool` on laptop   │   Mode B: same backend in Docker on Cloud Run / Fly.io
   │ FastAPI + Pydantic                 │   (anonymous, run-time caps, results expire after 7 days)
   │  ├─ validate scenario → compile to │
   │  │   Basilisk → run in subprocess  │
   │  ├─ Monte Carlo → process pool     │
   │  └─ post-process: passes, CSV,     │
   │      Parquet, CZML, CCSDS OEM/AEM  │
   └────────────────────────────────────┘
            │
   Basilisk (`bsk`, exact version pinned)
```

### Stack

| Layer | Choice |
|---|---|
| Frontend | TypeScript + React + Vite; Mantine or shadcn/ui components |
| Forms | react-jsonschema-form, fed by the JSON Schema our Pydantic models export |
| 3D | CesiumJS + Resium |
| Plots | Plotly.js, with server-side downsampling |
| Backend | Python 3.12, FastAPI, Pydantic v2 |
| Install | `uv`/PyPI |
| Simulation runs | Subprocess per run; `ProcessPoolExecutor` for Monte Carlo |
| Storage | One folder per scenario + SQLite |
| Auth | None in v1 |
| Tests | pytest + Playwright |
| CI | GitHub Actions |
| Docs | MkDocs on GitHub Pages |

Rule of thumb: **pick the most popular option**, because AI assistants write better code for libraries they've seen most often.

### Scenario file format (04 §3)

**Our own versioned YAML/JSON schema**:
- Defined once as Pydantic models, which generate the JSON Schema, the forms and the validation.
- Units appear in every key (`mass_kg`, `capacity_Wh`); angles are in degrees and times in ISO-8601 UTC.
- A `schema_version` field with automatic migrations.
- A provenance block.
- **Every result records** our tool version, the Basilisk version, data-file hashes, random seeds and a hash of the scenario file.

**Orbit import:** CCSDS OMM (preferred) or TLE.
- ⚠ CelesTrak ran out of 5-digit catalogue numbers on 11 Jul 2026, so **newly catalogued satellites, possibly including PULSE-A, have no TLE.** That makes OMM essential.

**Exports:** CSV/Parquet, CCSDS OEM/AEM, CZML, and STK `.e`/`.a` ephemeris files for cross-checking.

**Sharing:** download the file, share a URL containing the compressed scenario, use a GitHub Gist, or (hosted mode) a short link.

A draft example scenario is in 04 §3.3.

### 3D and plots (04 §4)

**3D:**
- **CesiumJS is free (Apache-2.0).**
- **Cesium ion** (hosted imagery) is *not* needed, and its free tier excludes "funded educational research". Instead, use the Natural Earth imagery bundled with CesiumJS (public domain), with optional NASA Blue Marble.
- Attitude needs an inertial-to-Earth-fixed quaternion conversion. This is a known place for errors, so test it carefully.
- Cesium's proper sensor cones are a commercial add-on, so we draw simple cones ourselves.

**Plots:**
- Always downsample on the server; any chart library is then fine.
- Pass timeline: a Gantt chart where clicking a pass jumps the 3D clock to it.
- Monte Carlo views: a histogram of minimum battery charge with the threshold line, and a failure-rate card with a **confidence interval**. For example, 0 failures in 500 runs still only bounds the true rate below about 0.8%.

---

## 6. Validation: how we earn trust

*(Built from 01 §9, 04 §3.2 and 05 §5.1.)*

**What Basilisk already provides:**
- 561 unit-test files and about 96 scenario tests, many with analytic "truth" values, plus 83 module write-ups in LaTeX/PDF.
- A new comparison page shows Basilisk orbits agree with **GMAT and Orekit to under about 1 m over 30 days without drag**, and tens of metres with drag.
- **Gap:** nobody has published a cross-check of Basilisk's **power, eclipse or ground-access** outputs. We must create that ourselves.

**Our validation plan (four layers):**

1. **The engine is intact.**
   - CI installs our pinned `bsk` version and runs Basilisk's own test suite (`pytest --pyargs Basilisk`).
   - We re-run Basilisk's `benchmarks/accuracyComparison` against the pinned version.
2. **Our translation is faithful (the most important layer).**
   - We take Basilisk's reference examples (`scenarioBasicOrbit`, `scenarioPowerDemo`, `scenarioAttitudeGuidance`, `MultiSatBskSim`) and write each as our YAML.
   - We run both and assert the outputs match within tight tolerances. BSK-Cloud reports matching to 1e-8 on one case.
   - This catches the main risk in vibecoding, which is *the app wiring Basilisk wrongly* (wrong units, frames or message connections), not Basilisk itself.
3. **Independent cross-checks.**
   - For about 10 "golden" orbits, including a PULSE-A-like 3U sun-synchronous orbit, a polar orbit and an ISS-like orbit, compare against independent tools:
     - eclipse entry/exit times
     - ground-station rise/set times and maximum elevation (Skyfield, Orekit, GMAT)
     - orbit position (GMAT/Orekit)
   - Publish the tolerances, for example passes within ±10 s and eclipse within ±5 s. These targets are proposals.
   - Optionally, compare our attitude results with NASA 42 for PULSE-A's case.
4. **Sanity and physics checks run on every simulation:**
   - energy balance (energy in = energy out + change in stored charge)
   - battery charge stays within 0–100%
   - unit and range checks on inputs (basilisk-tools has ideas)
   - warnings when the time step is too coarse

**Showing users what's trustworthy:**
- **Trust badges** on every result, set by the backend rather than the user:
  - 🟢 **Validated**: a Basilisk module with published tests, *and* our translation matches the reference scripts, *and* it is cross-checked (orbit, eclipse, passes).
  - 🟡 **Basilisk-tested, first-order model**: e.g. `simpleSolarPanel` (no self-shadowing) and `simpleBattery` (energy bucket). "Good for trade studies; not for final sizing."
  - ⚪ **Preview / not Basilisk**: e.g. the in-browser SGP4 preview orbit.
- **A public Validation page and report,** regenerated by CI for each release, listing every test case with plots, tolerances and the pinned Basilisk version.
- **A results banner:** "Simulation output. Not for flight or safety decisions. See the Validation page." (05 §5.1).
- **Reproducibility:** every result can be re-run bit-for-bit from its saved scenario, seed and version.

---

## 7. Features for v1 versus later, and bottlenecks

### Feature scope

| Feature | v1 | Later (v1.x / v2) | Out of scope |
|---|---|---|---|
| Orbit from Keplerian elements; OMM/TLE import from CelesTrak | ✅ | Space-Track with user's own login | |
| Gravity J2 → low-order harmonics, drag (exponential atmosphere), Sun/Moon, eclipse | ✅ | NRLMSISE + space weather, solar radiation pressure options | |
| Mass, inertia (3U/6U presets) | ✅ | Inertia from a CAD-like box model | |
| Attitude: sun-pointing, nadir, inertial — **ideal pointing** | ✅ | Closed-loop reaction wheels + MRP feedback; mode schedules ("sun-point except nadir during passes") | Flight-software design |
| Solar panels (body-mounted/deployable, area, efficiency), loads, battery | ✅ | Load schedules by mode; degradation; more detailed battery | |
| Ground stations + pass tables + elevation mask | ✅ | SatNOGS station picker; link budget (Basilisk `linkBudget`) | Commanding real ground stations |
| 3D playback (Cesium), 2D ground track | ✅ | Sensor cones, ground footprints, "Open in Vizard" | |
| Plots: power, battery, attitude error, eclipse, pass Gantt | ✅ | Custom plot builder | |
| Monte Carlo: 3–5 dispersed parameters, failure criterion, % failing with confidence interval | ✅ (local) | Cloud fan-out; arbitrary dispersions; sensitivity analysis | |
| Save / share (file + URL) / compare two runs | ✅ | Gist integration, team server, branches | |
| Exports: CSV, CZML, CCSDS OEM/AEM | ✅ | STK `.e/.a`, GMAT script | |
| Validation page + trust badges | ✅ | | |
| Hosted demo | v1.x | Accounts (GitHub login) | |
| Multiple spacecraft / constellations | | ✅ | |
| Data storage/downlink budget, coverage | | ✅ | |
| Thermal | | Maybe (Basilisk lacks it) | |
| Manoeuvres / propulsion | | Simple burns | Detailed propulsion design (export-control sensitive) |
| In-browser Basilisk (WebAssembly) | | Research spike | |
| Military / SSA / targeting features | | | ❌ (05 §4.8) |

### Main bottlenecks, ranked

1. **Silent wrong answers from the translation layer (highest risk).** The AI can wire Basilisk incorrectly (km vs m, wrong frame, an unconnected message, nanosecond time) and still produce plausible plots. Since you can't easily review physics code, *the validation layers in §6 are the safety net.* Recruit at least one technically strong reviewer, such as a PULSE-A attitude/power team member, an aerospace grad student or AVS Lab contact.
2. **Unknown simulation speed.** Every UX and cost decision depends on it: live progress bars, Monte Carlo sizes, hosted costs. **Benchmark in week 1.**
3. **Frame conversions for 3D attitude display.** Converting inertial to Earth-fixed quaternions for Cesium is the classic place for errors.
4. **Positioning against existing tools.** SpaceMissionStudio (open, desktop, broad features) and Space Mission Designer (closed, browser, polished) mean we must win on browser + Mac + sharing + validation + permissive licence, and on PULSE-A's real needs.
5. **No published validation for power and passes.** We have to build the cross-checks (§6 layer 3) ourselves; it takes time but isn't hard.
6. **Basilisk API changes** every 1–2 months. Mitigation: pin the version, upgrade deliberately, re-run the validation suite.
7. **Install friction.** Intel Macs, Chromebooks and locked-down lab PCs are covered by the hosted demo; Basilisk's first-run data download can be pre-fetched.
8. **Sustainability / bus factor.** A one-person project that depends on AI tools. Add co-maintainers early, and keep the code conventional and well-tested.
9. **Hosting abuse and cost,** only once the hosted service exists: run-time caps, rate limits, scale-to-zero.

---

## 8. Access, accounts, data and costs

*(Full detail: 04 §6–7, 05 §5.3.)*

### Accounts you need

| Account | Cost | When |
|---|---|---|
| GitHub (org for the project) | Free | Now |
| GitHub Student Developer Pack | Free | Now: free domain for 1 year, Azure credit and more |
| PyPI + npm (reserve the name) | Free | When the name is chosen |
| Domain (.org/.dev) | ~$10–15/yr, or free for year 1 via the Student Pack | When the name is chosen |
| Claude (Pro $20 / Max $100 / higher tiers up to $200 a month) | **Main cost** | Now |
| Google Cloud or Fly.io (hosted demo) | $0–10/mo | v1.x |
| Space-Track.org | Free | Optional; **never share one login inside the app** |
| Cesium ion | Not needed | Never by default |

### Data sources (all free)

- **CelesTrak (OMM/TLE):**
  - Updates every 2 hours. Download each update at most once and cache it; repeat downloads are blocked.
  - Prefer OMM, since new objects have no TLE.
- **Space-Track:** individual accounts only. Basic orbit data (TLE/OMM) may be redistributed with citation.
- **NASA/JPL SPICE ephemerides:** Basilisk downloads them automatically. `de440s` is about 32 MB.
- **Earth orientation:** IERS/USNO. **Space weather:** CelesTrak (only needed for advanced drag).
- **Magnetic field:** WMM2025 (public domain). Gravity models are bundled with Basilisk.
- **Ground stations:** user-entered, or the SatNOGS API (CC BY-SA data, with attribution).
- **Imagery:** Natural Earth (public domain, bundled with CesiumJS) and NASA Blue Marble (credit NASA; no NASA logos).

### Costs

| Scenario | Monthly |
|---|---|
| Local-first + docs on GitHub Pages | ~$0 (+ ~$12/yr domain) |
| Small hosted demo (Cloud Run or Fly.io, scale to zero) | ~$0–10 |
| ~50 teams + hosted Monte Carlo | ~$50–150 (estimate; depends on benchmark) |
| AI coding subscription | $20–200 |

**Monte Carlo compute:** 1,000 runs × 1 CPU-minute costs about $0.53 on Modal, $1.20 on Cloud Run or $0.82 on AWS Fargate. On a student's 8-core laptop it takes about 2 hours, for free.

**Free credits** (apply early; they're slow):
- Modal: $30/month free; academic credits up to $10k.
- AWS Cloud Credit for Research: students up to $5k.
- Google Cloud research credits: faculty/PhD.
- **NSF ACCESS:** the lead must be a grad student or faculty member, so **ask a faculty sponsor**, e.g. PULSE-A's advisor, to be PI.

---

## 9. Legal

*(Full detail: 05. **Not legal advice.**)*

### Naming

- **Never** use STK, Systems/Satellite Tool Kit, Sedaro, Ansys, AGI, Cesium or NASA in the product name, logo, domain or package names.
  - Sedaro's marks are live USPTO registrations: "SEDARO TECHNOLOGIES" (Reg. 6489857/6489858) and "SEDARO SATELLITE" (Reg. 6593222).
  - AGI/Ansys claim STK® and Satellite Tool Kit® as registered marks.
- **Descriptive comparisons in text are generally OK** ("a free, open-source alternative to STK for student teams"). This is nominative fair use: the word only, no logos, no hint of endorsement.
  - Add a footer: "STK is a registered trademark of Ansys/AGI; Sedaro is a trademark of Sedaro Corp.; not affiliated."
- **Avoid "Basilisk" in the name.** It would imply CU Boulder endorses us, and the word is crowded (a Razer mouse, a web browser, a GPL fluid-dynamics code). Use "**[Name], powered by Basilisk**".
- **Candidate names:** these passed a quick screen, which is not legal clearance (05 §1.5):
  - **Cubewright** (top pick; PyPI, npm and GitHub names free, .org and .io free)
  - Nadirline
  - Perifocal
  - Hillframe

  Rejected names include Periapsis, Apsis (Apsis Space is a competitor), Halyard and OrbitDeck.
- **Process:** USPTO search in Classes 9 and 42, a space-industry web search, GitHub/PyPI/npm/domain checks, and an optional one-hour attorney knockout search.

### Licence

**Apache-2.0** for code:
- It is permissive, so students and companies will adopt it.
- It includes an explicit patent grant and matches CesiumJS.
- It is compatible with Basilisk's ISC licence.
- Its NOTICE file carries the credits.

Also:
- **CC-BY-4.0** for docs and **CC0** for example scenarios.
- **DCO sign-off** for contributors, not a CLA.
- **No AGPL, GPL or EUPL code** may be copied in.

The alternative is MIT: simpler, but with no patent grant. A copyleft licence (AGPL) would stop someone making a closed fork, but would put off companies and universities.

### Crediting Basilisk

- **Required by law:** keep Basilisk's ISC copyright and permission notice in every copy, and ship its `LICENSES/` folder when bundling it.
- **Asked of users:** cite P. W. Kenneally, S. Piggott, H. Schaub, "Basilisk: A Flexible, Scalable and Modular Astrodynamics Simulation Framework," *JAIS* 17(9):496–507, 2020, doi:10.2514/1.I010762.
- **Also:**
  - Credit "AVS Lab, CU Boulder and LASP" on the About page, and NAIF SPICE, CelesTrak, Natural Earth and NASA imagery in an in-app "Data & Credits" panel.
  - Add a `CITATION.cff` file.
  - A ready-to-paste NOTICE file is in 05 §3.2.
- **Note:** Basilisk's contributing guide bans listing AI tools as commit authors. That matters if we ever send fixes upstream.

### Export control

- **The rule:** open-source code that is publicly available without restriction is "published" and **not subject to the EAR** (15 CFR 734.3(b)(3), 734.7).
- **The new rule:** BIS's **Combined Space Reform** rule was ✔ [published 21 Dec 2026](https://www.federalregister.gov/documents/2026/12/21/2026-25903/export-administration-regulations-combined-space-reform-csr).
  - Per note 05, it takes effect 1 Jun 2027 (I have not independently checked this date), with comments due around Feb 2027.
  - It distinguishes mission-planning software that cannot change a spacecraft's movement from controlled software for in-orbit manoeuvres or operations.
- **The real risks:**
  - features that **command real spacecraft**, act as operations consoles, or are flight software
  - military, SSA or targeting features
  - **users uploading controlled design data to a hosted server.** PULSE-A's laser terminal could be sensitive; local-first design avoids this.
  - serving sanctioned countries from a hosted service
- **Action:** email UChicago's Export Control Office (exportcontrol@uchicago.edu) a one-page description *before launch*, and ask them to approve a README export statement (draft in 05 §4.7).

### Other legal items

- **Disclaimer:** "No warranty; not for flight, safety or operational decisions."
- **Privacy:** no accounts in v1, which keeps GDPR and FERPA exposure near zero.
- **Data terms:** cache CelesTrak centrally; never share Space-Track credentials; avoid Cesium ion.
- **UChicago IP:** under Statute 18, the University can own "device-like" software built with *substantial University resources or funds*.
  - Build on personal time, laptop and accounts, keep it separate from PULSE-A deliverables, and get written confirmation from the **Polsky Center** before launch.
- **Entity:** none needed now. Later, use a fiscal sponsor such as Open Source Collective (10% fee) or NumFOCUS.

---

## Recommended version 1 scope

**Goal:** a PULSE-A engineer can answer "**will our battery stay above 30% through a worst-case week of ops, and how often might it not?**" in under 15 minutes, on any laptop, and send the result to a teammate as a link.

**In v1:**
1. **Scenario editor:**
   - **What it sets:** epoch and duration; orbit (Keplerian, or OMM/TLE lookup by NORAD ID); environment presets ("Simple: J2" / "Realistic: J4 + drag + Sun/Moon").
   - **Spacecraft:** 3U/6U/custom with mass and inertia.
   - **Attitude mode:** sun-pointing, nadir or inertial, with ideal pointing.
   - **Power:** 1–6 solar panels (normal, area, efficiency); battery (capacity, initial charge, alarm threshold); constant loads, plus optional "during passes" and "in sunlight" loads.
   - **Ground stations:** with a minimum elevation.
2. **Run** on local Basilisk with progress, typically seconds to a few minutes.
3. **Results:**
   - Cesium 3D playback with a 2D ground track.
   - Plots: power generated vs used, battery charge, eclipse, attitude.
   - A pass table and Gantt chart.
   - Summary cards: minimum charge, energy margin per orbit, total contact minutes.
4. **Monte Carlo:**
   - **Inputs:** pick up to 5 parameters with distributions (e.g. panel efficiency, load power, RAAN, initial charge) and N = 50–1000.
   - **Output:** % of runs breaching the battery threshold, with a confidence interval, a histogram, the worst cases, and one-click re-run of any case.
5. **Save, share, compare:**
   - A YAML scenario file, a share-by-URL link, and a run folder with a reproducibility manifest.
   - Side-by-side comparison of two runs (overlaid plots and a diff of inputs).
6. **Trust:** badges on every result, plus a Validation page built by CI from §6's layers 1–3.
7. **Exports:** CSV, CZML and CCSDS OEM/AEM.
8. **Distribution:**
   - `uvx yourtool` on Windows, Apple-Silicon Mac and Linux.
   - Docs site with 3–5 worked examples, including a "PULSE-A-like 3U" scenario built *with* the team.
9. **v1.x:** a hosted demo with no login, capped run times and 7-day expiry.

**Explicitly not in v1:**
- reaction-wheel control tuning
- thermal
- link budgets
- multiple spacecraft
- manoeuvres
- user accounts
- cloud Monte Carlo
- WebAssembly

---

## Realistic timeline (part-time vibecoding, ~10–15 hours/week)

These estimates assume Claude Code does most of the writing, and you test, steer and get feedback. SpaceMissionStudio went from first release to v2.30 in about 3 months, so faster is possible. Plan for slippage on the frame/3D and validation work.

| Weeks | Milestone | Done when |
|---|---|---|
| **0–2** | **Decisions and groundwork.** Interview PULSE-A (and 2–3 other teams); emails to AVS Lab, SpaceMissionStudio author, Export Control Office, Polsky Center; pick name, reserve GitHub/PyPI/domain; install Basilisk; **benchmark** `scenarioPowerDemo` / `MultiSatBskSim` | You know run times, PULSE-A's top 3 questions, and the name |
| **3–5** | **Engine first, no UI.** Scenario schema v0.1 (Pydantic) → "compiler" to Basilisk → command-line runner → pass extraction → CSV output. **Layer-2 validation tests** against Basilisk reference scripts | `yourtool run pulse_a.yaml` produces correct battery and pass results matching the reference |
| **6–8** | **Web UI v0.** FastAPI backend, React app, generated forms, run button with progress, Plotly charts, pass table | **Alpha:** PULSE-A members can run their own scenario locally |
| **9–11** | **3D.** Cesium playback, ground track, station lines, attitude (with frame-conversion tests) | 3D matches plots; quaternion tests pass |
| **12–14** | **Monte Carlo + compare + share.** Process-pool runner, failure stats, histograms, two-run compare, URL sharing | "% of runs below 30%" answered in-app |
| **15–18** | **Validation and polish.** Layer-3 cross-checks (Skyfield/Orekit/GMAT), Validation page, trust badges, docs, examples, error messages, `uvx` packaging on all 3 OSes | **Beta** with 2–3 teams |
| **19–22** | **v1.0 launch.** Fixes from beta, licence/NOTICE/README checks, hosted demo on Cloud Run/Fly.io, announcement (SmallSat community, r/cubesat, NASA S3VI tool list, AVS Lab) | Public v1.0 |

**Total:** about **5 months to v1.0**, with a usable alpha at about **2 months**. At 5 hours/week, double it.

---

## Decisions only you can make

1. **How to relate to SpaceMissionStudio.** Options:
   - (a) build our own browser-first tool and contact the author (my recommendation)
   - (b) collaborate or contribute to it, accepting EUPL-1.2 and desktop-first
   - (c) start from its ISC-licensed v2.6.0 snapshot
   - (d) simply recommend it to PULSE-A and build something different
2. **Who v1 is really for.** PULSE-A's needs first, or student teams in general? (PULSE-A already uses NASA 42 for attitude, so the value to them is power, passes and Monte Carlo.) Will you interview them before building?
3. **Local-first vs hosted-first.** Local-first is free and private. Hosted-first is easier for users but costs money, needs abuse controls, and holds user data.
4. **Licence:** Apache-2.0 (recommended), MIT, or copyleft (AGPL/EUPL) to stop closed forks.
5. **Name.** Shortlist 2–3, for example from Cubewright, Nadirline and Perifocal, and decide whether to pay for a trademark knockout search.
6. **AVS Lab.** Contact them now? Seek endorsement, co-branding, or just a courtesy "hello"?
7. **Technical reviewer.** Who will sanity-check the physics: a PULSE-A member, a grad student, a faculty advisor?
8. **Resources and IP.** Commit to building on personal time, devices and accounts (to keep university IP claims out). Will you approach the Polsky Center and the Export Control Office before launch?
9. **Budget.** Which AI subscription tier? Are you willing to spend about $10/month on a hosted demo? Will you ask a faculty sponsor to apply for cloud/ACCESS credits?
10. **Time commitment.** How many hours per week? That sets the 5-month vs 10-month timeline.
11. **Ambition beyond v1.** Remain a volunteer open-source project, seek grants via a fiscal sponsor, or eventually a company? This affects licence and naming choices now.
12. **Scope red lines.** Agree now never to add spacecraft commanding, military or SSA features without export-control review.

---

## Open questions to verify next

- Real Basilisk run times on your laptop (biggest unknown; 01 §6).
- How much Basilisk's default low-precision Earth orientation shifts ground-pass timing (01 §2). If it matters, pre-load the high-precision Earth kernel.
- PULSE-A's launch date: sources say "late summer 2026" (2024 news) vs "March 2027" (2025 arXiv paper) (05 §0).
- First-hand user complaints about losing free STK (Reddit blocked our tools; 02 §3).
- The CSR export rule's effective date and final text (05 §4.2).
- JSatOrb's licence; Cesium ion terms for *your* specific users (they change).

---

## Key sources

Full numbered source lists are at the end of each detailed note. The most important:

- Basilisk repository and licence (ISC): https://github.com/AVSLab/basilisk ; docs: https://avslab.github.io/basilisk/
- `bsk` on PyPI (v2.12.2, 1 Nov 2026): https://pypi.org/project/bsk/
- Basilisk accuracy comparison with GMAT and Orekit: https://avslab.github.io/basilisk/Support/User/accuracyComparison.html
- Kenneally, Piggott, Schaub (2020), JAIS 17(9): https://arc.aiaa.org/doi/10.2514/1.I010762
- Vizard repository (ISC): https://github.com/AVSLab/vizard ; About Vizard: https://avslab.github.io/basilisk/Vizard/Vizard.html
- SpaceMissionStudio: https://github.com/0h3xn4/basilisk-SpaceMissionStudio
- basilisk-mcp: https://github.com/recepsuluker/basilisk-mcp ; BSK-Cloud: https://github.com/Accommodus/BSK-Cloud ; bsk_rl: https://github.com/AVSLab/bsk_rl
- AGI FAQ on oldest supported STK versions (release dates): https://analyticalgraphics.my.site.com/faqs/articles/Knowledge/What-is-the-oldest-version-of-STK-that-is-officially-supported
- AGI 2019 STK data sheet (free vs Pro features): https://lsas-tec.co.jp/wp-content/themes/lsas-tec/pdf/2_STK_ProProductSpecsheet.pdf
- STK Cloud discontinued: https://www.agi.com/stk-cloud-discontinued
- Ansys Academic Partner Program FAQ: https://analyticalgraphics.my.site.com/faqs/articles/Knowledge/Educational-Alliance-Program-FAQ
- Sedaro: https://sedaro.com/ ; STRATFI: https://sedaro.com/news/sedaro-stratfi-selection ; USPTO "SEDARO SATELLITE": https://tsdr.uspto.gov/statusview/sn90209879
- Space Mission Designer: https://spacemissiondesigner.com/ ; CMAT: https://cubesatmission.com/ ; Defiant Smallsat: https://defiantsmallsat.com/
- KeepTrack (AGPL-3.0): https://github.com/thkruz/keeptrack.space ; satvis (MIT): https://github.com/Flowm/satvis
- NASA GMAT: https://github.com/nasa/GMAT ; NASA 42: https://github.com/ericstoneking/42 ; Orekit: https://github.com/CS-SI/Orekit
- CesiumJS (Apache-2.0): https://github.com/CesiumGS/cesium ; Cesium ion pricing and eligibility: https://cesium.com/platform/cesium-ion/pricing/ ; Offline guide: https://github.com/CesiumGS/cesium/blob/main/Documentation/OfflineGuide/README.md
- CelesTrak GP data formats and catalogue-number exhaustion: https://celestrak.org/NORAD/documentation/gp-data-formats.php ; usage policy: https://celestrak.org/usage-policy.php
- Space-Track documentation: https://www.space-track.org/documentation
- BIS Combined Space Reform rule (21 Dec 2026): https://www.federalregister.gov/documents/2026/12/21/2026-25903/export-administration-regulations-combined-space-reform-csr
- UChicago export controls: https://ura.uchicago.edu/policy-library/export-controls-compliance
- PULSE-A paper (arXiv 2506.20014): https://arxiv.org/abs/2506.20014
- Modal pricing: https://modal.com/pricing ; Cloud Run pricing: https://cloud.google.com/run/pricing ; NSF ACCESS: https://allocations.access-ci.org/allocations-policy
