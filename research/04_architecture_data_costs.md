# 04 — Architecture, Stack, File Formats, 3D/Plots, Monte Carlo, Data Sources and Costs

*Research date: 21 December 2026. Scope: everything around Basilisk (where it runs, what the app is built with, how scenarios are stored, how results are shown, what data we need, what it costs). Basilisk's own internals are covered in a separate report. Citations are in square brackets, e.g. [3]. The numbered source list is at the bottom. Anything marked **(unverified)** I could not confirm from a primary source and should be checked before we rely on it.*

---

## 0. TL;DR (for the founder)

1. **Run Basilisk on the user's own computer first ("local-first"), and also host a small public demo.** Basilisk now installs with one command (`pip install bsk`) on Windows, Apple Silicon Macs and Linux [1][2]. Our app becomes a Python package. The student types one command, a browser tab opens, and everything runs on their laptop for free. The same code also runs on a cheap cloud server for people who can't install anything (Intel Macs, Chromebooks, locked-down lab PCs).
2. **Don't try to run Basilisk inside the browser (WebAssembly) for version 1.** In principle it's possible: Python-in-the-browser (Pyodide) can now compile C++ packages and even publish them to PyPI [8][9][11]. But nobody has done it for Basilisk, and it would mean weeks of specialist build work, which is a poor fit for vibecoding. Revisit it later as a stretch goal.
3. **Stack:** React + TypeScript + Vite in the browser. The scenario editor's forms are generated from a schema. A Python FastAPI + Pydantic backend wraps Basilisk. CesiumJS (via Resium) draws the 3D globe and Plotly draws the charts. Scenarios are plain YAML/JSON files with a version number and SI units. Results are CSV/Parquet + CZML, and can be exported to CCSDS OEM/AEM and STK `.e/.a`.
4. **Avoid paid or ambiguous services by default.** Cesium ion's free tier excludes "funded educational research" [46]. Our default globe therefore uses the Natural Earth imagery that ships inside CesiumJS, which needs no account [47][52]. Orbit data comes from CelesTrak in **OMM format, not TLE**. CelesTrak ran out of 5-digit catalogue numbers on 11 July 2026, so new satellites (possibly PULSE-A itself) have no TLE at all [44].
5. **Monte Carlo is cheap.** 1,000 runs at about 1 CPU-minute each cost roughly **$0.50–$1.20** on Modal, Google Cloud Run or AWS Fargate [22][23][25]. On a student's 8-core laptop the same batch takes about 2 hours, for free. Locally we use plain Python multiprocessing, the same approach Basilisk's own Monte Carlo tool uses [4]. Cloud fan-out comes later.
6. **Costs:**
   - (a) Local-first + GitHub Pages docs: **~$0/month** plus ~$12/year for a domain.
   - (b) Small hosted demo: **~$0–10/month**.
   - (c) Hosting for ~50 student teams with Monte Carlo: **~$50–150/month** (estimate), mostly covered by free credits (Modal's academic programme offers up to $10k [22]; AWS gives students up to $5k [78]).
   - **The biggest real cost is the AI coding subscription: $20–$200/month** [80].

---

## 1. Where should Basilisk run?

### 1.1 What we're constraining against
- **Basilisk is a compiled C/C++ library with Python bindings (SWIG).** Prebuilt "wheels" exist for Windows 10/11 x86_64, macOS 11+ on **Apple Silicon only** (Intel Macs aren't listed), and Linux x86_64/aarch64 [2]. On other systems pip falls back to compiling from source, which needs a C++ toolchain [2]. That's a non-starter for most students.
- **Large data files** (e.g. SPICE planetary ephemerides) aren't in the wheel. They download on first use via `pooch`, or all at once with `bskLargeData` [2]. The full JPL DE440 ephemeris is ~114 MB; the short-span `de440s` is ~32 MB [67].
- **Speed:** Basilisk's design goal is at least 365× faster than real time, i.e. one mission-year in one compute-day, for a complex flexible spacecraft [4]. A simple CubeSat (point-mass gravity or low-order harmonics, a few modules, 1–10 s steps) should run far faster. My working assumption is **seconds to ~1 minute per simulated day** **(unverified; benchmark this in week 1)**.

### 1.2 Option comparison

| | (a) User's own machine (local app) | (b) Hosted server | (c) In the browser (WebAssembly) |
|---|---|---|---|
| **How** | `uvx <ourtool>` or `pip install <ourtool>` → starts a local FastAPI server → opens `http://localhost:xxxx` | Same backend in a Docker container on Cloud Run / Fly.io / a VM; jobs dispatched to workers | Compile Basilisk with Emscripten into a Pyodide package; run entirely in the browser tab |
| **Cost to us** | $0 | $0–150+/mo depending on use | $0 (static hosting) |
| **Install for user** | One command (uv can even fetch Python itself [18][19]) | None (just a URL) | None |
| **Works on** | Win x64, Apple Silicon, Linux [2]. **Not** Intel Mac or Chromebook without Docker | Anything with a browser | Anything with a modern browser |
| **Privacy / export control** | Data never leaves the laptop. Good for ITAR-sensitive team data | We hold user data → responsibility, accounts, abuse handling | Data stays in the browser |
| **Monte Carlo** | Limited by laptop cores (fine for N≤1000) | Elastic | Single-threaded; threads/multiprocessing don't work in Pyodide [10] |
| **Vibecoding difficulty** | Low | Medium (deploy, security, quotas) | **Very high** (C++ cross-compilation) |
| **Main risk** | Install friction on odd machines | Ongoing cost, abuse, uptime | May never fully work; large downloads |

#### (a) Local app — packaging choices
- **pip / pipx / uv (recommended).** Publish our app to PyPI with `bsk` as a dependency. The React UI is pre-built into static files *inside* the Python package. `uvx ourtool` runs a tool in an isolated environment without a permanent install, and `uv tool install` puts it on PATH. uv automatically downloads a Python interpreter if none exists [18][19]. This is the lowest-friction path and has zero extra tooling to maintain.
- **Docker.** A documented, reproducible way to run Basilisk exists. Gupta (CU Boulder, May 2026) uses Ubuntu 22.04 + Python 3.10, builds from a pinned commit, and reports a first build of 15–20 min [5]. Docker is great as our **hosted** deployment unit and as a fallback for Intel Macs, but it's too heavy as the *default* for students (Docker Desktop install, licence questions for larger organisations).
- **Desktop wrapper (Tauri/Electron + bundled Python).** Tauri officially supports "sidecar" binaries such as a PyInstaller-bundled Python API server [20]. Pitfalls: a large installer (Python + NumPy + Basilisk ≈ hundreds of MB), orphaned Python processes on exit, per-OS signing [21]. PyWebView is a lighter Python-only option [21]. **Verdict:** possible later for a "double-click installer", but not for v1. It triples the release engineering.

#### (b) Hosted server — platform choices

| Platform | Model | Price (Dec 2026) | Fit |
|---|---|---|---|
| **Google Cloud Run** (services + jobs) | Containers, scale to zero | $0.000018/vCPU-s, $0.000002/GiB-s; free tier 240k vCPU-s + 450k GiB-s/month for jobs [23]. Jobs fan out up to 10,000 tasks, each up to 7 days long [24] | **Best all-rounder** for demo + Monte Carlo |
| **Modal** | Python-native serverless functions | $0.0000131/physical-core-s (1 core = 2 vCPU), $0.00000222/GiB-s; **$30/month free credit**; 250 concurrent containers on the free plan; academic credits up to $10k [22] | **Easiest Monte Carlo fan-out from Python**; vendor lock-in |
| **AWS Fargate (+ AWS Batch)** | Containers | ~$0.0405/vCPU-h, ~$0.0044/GB-h (x86, us-east-1); Spot up to 70% off [25] | Fine; more setup (IAM, VPC) |
| **AWS Lambda (container)** | Functions | 10 GB image, 10,240 MB max memory; time limit 15 min (docs now mention up to 30 min — conflicting) [26] | Time limit is awkward for long sims |
| **Fly.io** | Micro-VMs, auto-stop | shared-cpu-1x 1 GB ≈ $6.70/mo if always on; stopped machines pay only rootfs at $0.15/GB/mo; $5/mo free usage once a card is added [27] | Good cheap demo host |
| **Railway** | Containers | Hobby $5/mo incl. $5 usage; ≈$20/vCPU-month, $10/GB-month [28] | Simple; fine for demo |
| **Render** | Containers | Free web service 512 MB (sleeps); paid from $7/mo [29] | OK for demo; free tier too small for Basilisk runs |
| **Hugging Face Spaces** | Docker containers | CPU Basic (2 vCPU, 16 GB) is free, **but creating Docker Spaces now requires PRO ($9/mo)** [30][31] | Nice for a public demo; sleeps when idle |
| **Plain VM (Hetzner)** | Always-on server | CX23 ≈ €5.49/mo + IPv4 (prices rose in 2026; availability patchy) [32] | Cheapest flat-rate; you run everything |

**Job queue options for the hosted backend**
- **None at first.** For a demo, run each simulation in a subprocess with a timeout and cap concurrency with a semaphore. This is the simplest option.
- **RQ (Redis Queue)** or **Celery** if we self-host workers. Celery is powerful but heavy. RQ is small and easy for AI tools to write.
- **Arq** is now in **maintenance-only mode** (October 2025 notice) [33]. Avoid it.
- **Managed fan-out:** Cloud Run Jobs [24] or Modal [22] act as both queue and workers, so there's no Redis to run. This is the recommended scaling path.
- **Prior art:** *BSK-Cloud* (a student final project) does exactly this: FastAPI + Pydantic API, RabbitMQ, Postgres, Redis, containerised Basilisk workers, KEDA autoscaling 0→16, JSON scenario templates with sweeps [6]. It's a useful design reference, but **it has no licence file, so legally it is "all rights reserved" and cannot be forked** [6].

#### (c) In-browser via WebAssembly — feasibility assessment
**What's newly possible (2026):**
- Pyodide can build out-of-tree C/C++ extension packages with `pyodide build` or `cibuildwheel` [8].
- **PEP 783 (Emscripten packaging) has been accepted.** PyPI started accepting `pyemscripten_*_wasm32` wheels in April 2026 [11][12][13]. Pyodide's version numbering is now tied to the Python version (Pyodide 314.x = Python 3.14) [85].

**Hard constraints for a codebase like Basilisk:**
- **No `-pthread`.** Libraries built with it won't load [9]. Any Basilisk threading would need to be compiled out. Basilisk has a multi-threaded process option [84], but its single-threaded default should be fine **(unverified)**.
- **C++ exceptions** must use WebAssembly exception handling (`-fwasm-exceptions`) at compile and link time [9].
- **`threading` and `multiprocessing` don't work** in Pyodide [10], so Monte Carlo would be serial, one browser tab at a time. A pool of Web Workers is possible, but each worker needs its own copy of the module.
- **Size and loading.** Every SWIG module becomes a WebAssembly side-module. Basilisk has dozens. These can't be lazy-loaded because Python imports are synchronous [8]. Expect tens of MB of download plus ephemeris data (~32 MB for `de440s` [67]) **(size unverified)**.
- **Build system.** Basilisk builds with CMake + Conan + SWIG [5]. Each would have to be persuaded to cross-compile with `emcc`.

**Evidence from similar projects:**
- **Nobody has published a WebAssembly build of Basilisk.** My searches found nothing.
- NASA-AMMOS's *timecraftjs* compiled CSPICE (NAIF's C toolkit) to JavaScript with Emscripten [17]. So the SPICE part is known to be doable.
- One developer reports `skyfield` + `sgp4` running in Pyodide [16]. `sgp4` falls back to pure Python when its C++ isn't available.
- **hapsira/poliastro** depend on Numba **(dependency unverified)**. Numba does *not* run in standard Pyodide; the tracking issue has been open since 2020 [15].
- **JupyterLite** runs on Pyodide and inherits all the same limits.
- A Rust port, **basilisk-rs** (ISC licence, v0.3.0, validated against Basilisk regression CSVs, 5 scenarios) [7], is a *potential* future route, since Rust compiles to WebAssembly easily. But it covers only a small subset of Basilisk and isn't official.

**Verdict:** Technically plausible but expert-level and unproven. Not for v1. Possible v2+ spike: "compile Basilisk's core + spacecraft + gravity + SPICE modules with pyodide-build; measure size and speed." Better still, ask AVS Lab whether they'd accept an upstream `pyemscripten` wheel build in their CI.

**What the browser *can* do in v1:** instant "preview" orbits with **satellite.js** (SGP4 in JavaScript, as used by satvis [57]). These must be clearly labelled *"Preview (SGP4) — not a Basilisk result"*.

### 1.3 Recommendation: local-first, plus an optional hosted demo, using one codebase

```
                        ┌────────────────────────────────────────────┐
                        │   BROWSER  (same static React app always)  │
                        │                                            │
                        │  Scenario editor (forms from JSON Schema)  │
                        │  3D globe: CesiumJS/Resium + CZML          │
                        │  Plots: Plotly (power, SoC, attitude,      │
                        │         pass Gantt, Monte Carlo histos)    │
                        │  Compare view (2+ runs side by side)       │
                        │  Preview orbit: satellite.js (labelled)    │
                        └───────────────┬────────────────────────────┘
                                        │ HTTPS/JSON  (REST + progress via SSE/WebSocket)
                     "Backend URL" =    │
          ┌─────────────────────────────┴───────────────────────────────┐
          │                                                             │
 ┌────────▼───────────────────────────┐         ┌───────────────────────▼──────────────────────┐
 │ MODE A: LOCAL (default, v1)         │         │ MODE B: HOSTED DEMO / TEAM SERVER (v1.x)      │
 │ `uvx ourtool`  → localhost:8765     │         │ Docker image of the SAME backend               │
 │                                     │         │ on Cloud Run / Fly.io / HF Space / VM          │
 │ FastAPI + Pydantic                  │         │ FastAPI + Pydantic (+ rate limits, quotas)     │
 │   ├─ scenario validate/translate    │         │   ├─ small jobs: in-process subprocess          │
 │   ├─ run → subprocess (Basilisk)    │         │   └─ Monte Carlo: fan-out to                    │
 │   ├─ Monte Carlo → ProcessPool      │         │        Cloud Run Jobs or Modal (v2)             │
 │   └─ post-process → CSV/Parquet,    │         │ Storage: Postgres/SQLite + object storage       │
 │        CZML, OEM/AEM, STK .e/.a     │         │ Auth: none (anon, expiring) → GitHub OAuth (v2) │
 │ Storage: ~/OurTool/ folders + SQLite│         └─────────────────────────────────────────────────┘
 │ Data cache: SPICE kernels, EOP,     │
 │   space weather, CelesTrak OMM (2h) │
 └─────────────────────────────────────┘
                 │
          Basilisk (`bsk` wheel, pinned version)  ← validated physics engine
```

Why this shape works:
- The **frontend is identical** in both modes; only the backend URL changes. That's one codebase for the AI assistant to maintain.
- **Local mode costs nothing and keeps sensitive team data on their own machine.** That matters for export-control-sensitive designs (see the legal report).
- **Hosted mode** reaches users who can't install. It also gives us a "try it in 30 seconds" link for the README and for recruiting other teams.
- **WebAssembly can be added later** as Mode C behind the same API shape.

---

## 2. Stack recommendation (optimised for AI-assisted building by a non-programmer)

Rule of thumb: **pick the most popular, most documented option.** AI assistants write better code for libraries they've seen millions of examples of.

| Layer | Recommendation | Why / licence | Alternatives |
|---|---|---|---|
| Frontend language/build | **TypeScript + React + Vite** | Largest ecosystem; Resium (React wrapper for Cesium) requires React [49] | Svelte (nicer but fewer examples); Vue (satvis uses it [57]) |
| UI components | **Mantine** or **shadcn/ui** | Both MIT; good forms, tabs, tables, dark mode **(licences from memory; check)** | MUI |
| Scenario forms | **react-jsonschema-form (RJSF)**, fed the JSON Schema exported by our Pydantic models | Apache-2.0, ~16k stars, React-only [34][35]. One source of truth: Python model → schema → form | JSON Forms (MIT, separate UI-schema for layout) [35] |
| Client state | Zustand (tiny) + TanStack Query (server calls) | Simple patterns AI handles well | Redux |
| 3D | **CesiumJS** (Apache-2.0) via **Resium** (MIT) [49][86] | Built for time-dynamic geospatial + CZML | globe.gl/three.js (MIT) [55] |
| Plots | **Plotly.js** (MIT) [62] with server-side downsampling; uPlot (MIT) [59] if speed issues | Plotly has hover, zoom, PNG export and Gantt-style bars built in | ECharts (Apache-2.0) [63], Observable Plot (ISC) [64] |
| Backend | **Python 3.11/3.12, FastAPI, Pydantic v2** | Basilisk is Python; Pydantic generates JSON Schema; FastAPI generates API docs | Flask, Litestar |
| Python packaging | **uv** + `pyproject.toml`; publish to PyPI | One-command install incl. Python [18][19] | pipx, conda |
| Simulation execution | Subprocess per run (isolation + timeout); `concurrent.futures.ProcessPoolExecutor` for Monte Carlo | Mirrors Basilisk's own multiprocessing MC design [4] | Basilisk's own MC controller directly |
| Result files | **Parquet** (fast, compact) + CSV export; CZML for 3D | Pandas/Polars read Parquet natively | HDF5 |
| Job queue (hosted) | None → Cloud Run Jobs or Modal → (if self-hosting) RQ + Redis | Avoid Arq (maintenance mode) [33] | Celery |
| Storage (local) | Folder per scenario/run + **SQLite** index | Zero setup; files are shareable | — |
| Storage (hosted) | SQLite on a volume (demo) → Postgres + object storage (teams) | — | Supabase |
| Auth | **None in v1** (local needs none; demo is anonymous with expiring results). v2: **GitHub OAuth** (every student has GitHub) | Avoids storing passwords | Clerk (free Pro via GitHub Student Pack [75]) |
| Testing | pytest (backend + physics regression), Playwright (UI) | — | — |
| CI/CD | GitHub Actions: tests, build UI, publish to PyPI, build Docker image | Free for public repos | — |
| Docs site | MkDocs Material on GitHub Pages | 1 GB site / 100 GB/month soft bandwidth, free [81] | Docusaurus |

---

## 3. Scenario file format

### 3.1 Survey of existing formats

| Format | What it is | Use for us |
|---|---|---|
| **CCSDS OPM / OMM / OEM** (CCSDS 502.0-B-3, 2023; also ISO 26900) [36] | International standard orbit messages. OPM = one state vector (+ optional Keplerian elements); OMM = mean elements (the modern replacement for TLE); OEM = time series of position/velocity | **Import** OPM/OMM as initial orbit. **Export** OEM as the trajectory result |
| **CCSDS APM / AEM** (CCSDS 504.0-B-2, Jan 2024) [37] | Attitude parameter/ephemeris messages (quaternion time series); AEM is used together with an ODM [37] | **Export** attitude history |
| **CZML** (Cesium) [38] | JSON stream of time-tagged "packets": position, orientation (unit quaternions, XYZW, body→Earth-fixed [38]), path, labels, polylines | **Export/render** 3D playback. Not a scenario format |
| **STK `.e` / `.a`** [39][40] | ASCII ephemeris (`EphemerisTimePosVel`, metres by default) and attitude (`AttitudeTimeQuaternions`, scalar last; rotation reference→body) files | **Export** so teams can cross-check in STK/GMAT/FreeFlyer (GMAT reads/writes STK ephemeris [41]) |
| **GMAT script** [41] | GMAT's text scripting language | Possible future *export* for cross-validation; not our native format |
| **TLE** | Legacy 2-line mean elements for SGP4 | Import only. **New objects since 11 July 2026 have no TLE** (6-digit catalogue numbers) [44] |
| **OMM via CelesTrak** (XML/KVN/JSON/CSV) [44] | Same content as a TLE but no catalogue-number limit | **Primary import path** for real satellites |
| **Sedaro model JSON (SedaroML)** [42][43] | JSON "blocks" with ID references, accessed through Sedaro's API; Sedaro open-sourced a Rust *model-exchange* translator [43] | Inspiration for structure (blocks + references). Don't copy it; a translator could come much later |
| **XTCE** (CCSDS/OMG) | Telemetry and command database definitions | Out of scope (flight software / ground ops), but worth naming so nobody adds it to v1 |

### 3.2 Recommended design: our own versioned scenario schema
- **One human-readable YAML (or JSON) file per scenario.** The schema is defined once as **Pydantic models**, which export **JSON Schema**. That schema drives the RJSF forms, validation, documentation and editor autocomplete (VS Code YAML extension). It's published at a stable URL, e.g. `https://<our-domain>/schema/scenario/v1.json`.
- **`schema_version`** uses semantic versioning. Migrations upgrade old files automatically, and we never silently reinterpret them.
- **Units:** SI internally. **Put the unit in every key name** (`mass_kg`, `altitude_km`, `capacity_Wh`). This is the most readable option for non-programmers and the least error-prone for AI-written code. Angles are in degrees in the file and converted to radians internally. Times are ISO-8601 UTC.
- **Provenance block:** author, created/modified timestamps, tool version, notes, and for imported orbits the OMM source + epoch + download time.
- **Reproducibility block in every *result* (not the scenario):**
  - our tool version + git commit
  - **Basilisk version** (`bsk==x.y.z`)
  - hashes of the data files used (SPICE kernel, EOP, space-weather file)
  - random seed(s)
  - SHA-256 of the exact scenario file
- **"Trust level" tag** set by the backend, not the user. Examples: `validated-module` (uses only Basilisk modules with published test coverage), `custom-model` (our own power/battery logic) and `preview-sgp4`. The validation report develops this.
- **Sharing:**
  1. download/upload the file
  2. GitHub Gist (one click via GitHub OAuth later)
  3. for small scenarios, a URL containing the compressed scenario (`#s=<base64(deflate(yaml))>`), so no server is needed
  4. hosted mode: a short link to a stored copy
- **Exports:**
  - CSV/Parquet: all time series
  - CCSDS OEM (KVN)
  - CCSDS AEM
  - CZML
  - STK `.e`/`.a`
  - a JSON "results manifest"
  - PNG/SVG plots

### 3.3 Draft example scenario file (design sketch only; not final)

```yaml
# PULSE-A style example — design sketch of schema v0.1
schema: https://example.org/schema/scenario/v0.1.json   # placeholder URL
schema_version: "0.1.0"
name: "PULSE-A nominal ops, sun-pointing"
provenance:
  author: "team member name"
  created: "2026-12-21T18:00:00Z"
  tool_version: "0.1.0"          # written by the app
  notes: "Baseline before solar panel trade study"

simulation:
  start_utc: "2027-03-01T00:00:00Z"
  duration_hours: 48
  step_s: 10                     # integrator/log step
  basilisk_version: "pinned-by-app"   # app records exact bsk version in results

environment:
  central_body: earth
  gravity: { model: spherical_harmonics, degree: 4 }   # or point_mass
  third_bodies: [sun, moon]
  ephemeris: de440s              # SPICE kernel id
  atmosphere: { enabled: true, model: exponential }    # v2: NRLMSISE with space weather
  eclipse: true

orbit:                           # exactly one of: keplerian | state_vector | omm
  keplerian:
    semi_major_axis_km: 6928.0   # ~550 km altitude
    eccentricity: 0.001
    inclination_deg: 97.6
    raan_deg: 120.0
    arg_perigee_deg: 0.0
    true_anomaly_deg: 0.0
  # omm:                         # alternative: imported from CelesTrak
  #   source: celestrak
  #   norad_cat_id: 100123       # 6-digit IDs have no TLE
  #   epoch_utc: "2027-02-28T21:14:05Z"
  #   retrieved_utc: "2027-03-01T00:00:00Z"

spacecraft:
  name: PULSE-A
  mass_kg: 4.0
  inertia_kg_m2: [[0.033, 0, 0], [0, 0.033, 0], [0, 0, 0.0067]]   # 3U-ish, about CoM, body frame
  attitude:
    mode: sun_pointing           # sun_pointing | nadir_pointing | inertial_fixed
    pointing_axis_body: [0, 0, 1]        # which body axis points at target
    control: ideal               # v1: ideal pointing; v2: reaction wheels + MRP feedback
  solar_panels:
    - name: deployable_+Z
      area_m2: 0.06
      efficiency: 0.29
      normal_body: [0, 0, 1]
  power:
    loads:
      - { name: bus_baseline, power_W: 2.5 }
      - { name: radio_tx, power_W: 6.0, during: ground_pass }
  battery:
    capacity_Wh: 40.0
    initial_soc_fraction: 0.9
    min_soc_fraction_alarm: 0.3

ground_stations:
  - { name: "Chicago (UChicago)", lat_deg: 41.789, lon_deg: -87.600, alt_m: 180, min_elevation_deg: 10 }
  - { name: "SatNOGS #XXXX",       lat_deg: 0.0,   lon_deg: 0.0,    alt_m: 0,   min_elevation_deg: 10 }

outputs:
  series: [position, attitude, power_generated, battery_soc, eclipse, ground_access]
  exports: [csv, czml, ccsds_oem, ccsds_aem]

monte_carlo:                     # optional
  runs: 500
  seed: 12345
  dispersions:
    - { path: spacecraft.mass_kg,             dist: normal,  sigma: 0.1 }
    - { path: spacecraft.solar_panels[0].efficiency, dist: uniform, low: 0.26, high: 0.30 }
    - { path: orbit.keplerian.raan_deg,       dist: uniform, low: 0, high: 360 }
  failure_criteria:
    - { name: battery_low, expr: "min(battery_soc) < 0.3" }
```

---

## 4. 3D and plotting

### 4.1 CesiumJS: what's free and whether we need Cesium ion
- **CesiumJS itself is Apache-2.0 and free** [86].
- **Cesium ion is a separate hosted service** (imagery, terrain, 3D tiles). Its free *Community* plan gives 10 GB storage, 15 GB/month streaming and 1,000 global-imagery sessions/month, and is individual accounts only [46].
- **Eligibility catch:** Community covers non-commercial personal projects, evaluation and **unfunded** educational activities. A paid licence ($149/mo individual) is required for **funded educational research**, government projects, or organisations with >$50k revenue/funding [46]. Many CubeSat teams are grant-funded (NASA CSLI, university funds), so **we shouldn't make ion a dependency.**
- **No account needed:** CesiumJS ships the **Natural Earth II** imagery tiles in `Assets/Textures/NaturalEarthII`. The official Offline Guide shows a viewer that uses them with the base-layer picker and geocoder turned off [47]. Natural Earth is **public domain**, with attribution optional [52].
- **Imagery upgrades:**
  - Self-host **NASA Blue Marble Next Generation** tiles (500 m/pixel; credit "NASA Earth Observatory") [53][54].
  - Or let advanced users paste their *own* ion token in Settings.
  - **OpenStreetMap tiles** are allowed for interactive apps with attribution and a proper User-Agent, but there's no SLA and bulk/offline prefetch is banned [51]. Fine as an optional layer; don't make it the default.
- **Terrain:** not needed at orbital scale. Use the plain ellipsoid.

### 4.2 CZML for playback
- **Position:** a sampled `position` in the inertial or Earth-fixed frame, with Lagrange interpolation. The orbit trail uses the `path` property.
- **Attitude:** `orientation` as sampled `unitQuaternion` **[x, y, z, w]**, meaning the rotation from body axes to Earth-fixed axes [38]. Basilisk outputs MRPs/quaternions in an inertial frame, so the backend must convert inertial→ECEF using the same Earth-orientation model **(a frame-conversion step to test carefully)**. Known pitfall: a model's `nodeTransformation` quaternion behaves differently from packet-level `orientation` [38].
- **Ground-station access lines:** a `polyline` packet between the satellite and station entities, shown only during pass intervals (from Basilisk's ground-location access output).
- **Sensor/antenna cones:** Cesium's proper sensor visualisers (`ConicSensor`, which handles occlusion) are in the **commercial Cesium ion SDK** [48]. Instead, we draw a simple translucent cone (a cylinder with top radius 0) that follows orientation, plus a ground footprint ellipse.
- **Spacecraft model:** a small glTF CubeSat (3U/6U) created by us or CC0 from a model library.
- **React integration:** Resium (MIT, actively maintained). Its docs recommend a plain Vite setup rather than the old `vite-plugin-cesium`, which appears discontinued [49][50].

### 4.3 Alternatives to Cesium
- **globe.gl / three-globe** (MIT, three.js) [55]: lighter and prettier for simple globes, but no built-in time-dynamic CZML, frames or ephemerides. We'd re-implement playback.
- **OpenSpace** (MIT) [56]: a gorgeous desktop C++/OpenGL 4.6 planetarium. Windows/Linux only, not macOS, not in the browser. Not suitable.
- **Vizard** (Basilisk's Unity visualiser): covered in the Basilisk report. It's a separate desktop app, not a browser component.
- **satvis** (MIT; CesiumJS + Vue + satellite.js) [57]: an open-source browser tracker with passes and sensor cones. **Good reference code we may legally learn from or reuse with attribution.**
- **KeepTrack** is **AGPL-3.0** [58]. Don't copy code from it unless we accept AGPL for our whole app.

### 4.4 Plots
- **Data volume:** 48 h at 10 s steps = 17,280 points per series. A week at 1 s = ~600k. **Always downsample on the server** (e.g. the LTTB algorithm to ~2–5k points per visible series) and fetch full resolution only when the user zooms. Vendor benchmarks disagree wildly: uPlot draws a 100k-point line in ~9 ms in one test [60], while another vendor's continuous-redraw benchmark shows Plotly holding up better than uPlot/ECharts at 50k points [61]. With downsampling, any of them is fine.
- **Recommendation: Plotly.js** (MIT) [62]. It's the best known to engineers and AI tools, has hover/zoom/export built in, and has timeline bars for pass Gantt charts. Swap the hot path to **uPlot** (MIT, very small and fast) [59] if performance bites. **ECharts** (Apache-2.0) [63] is a solid all-in-one alternative.
- **Ground-station pass timeline (Gantt):** horizontal bars per station (Plotly timeline), or **vis-timeline** (dual Apache-2.0/MIT) [65]. Clicking a bar should jump the 3D clock to that pass.
- **Monte Carlo views:**
  - histogram of minimum battery SoC with the threshold line
  - "spaghetti" overlay of SoC curves (downsampled)
  - failure-rate card with a confidence interval
  - a table of the worst runs, each with a "re-run this exact case" button (seeds saved)

---

## 5. Monte Carlo at scale

### 5.1 How
- Basilisk's built-in Monte Carlo controller already uses Python `multiprocessing`. It saves dispersed initial conditions and seeds as JSON per run, so any run can be reproduced bit-for-bit [4]. We can either call it or mirror the pattern in our own runner, which gives us simpler control over our scenario schema **(the Basilisk report should advise which)**.
- **Local:** `ProcessPoolExecutor(max_workers = cores − 1)`. Stream progress to the UI. Keep only summary metrics per run, plus full series for a sample of runs and the worst N, so disk use stays bounded.
- **Cloud (v2):** one container image. Each task processes a slice of run indices, using `CLOUD_RUN_TASK_INDEX` on Cloud Run Jobs (up to 10,000 tasks/job [24]) or `.map()` on Modal [22]. Batch ~10–50 runs per task to amortise container start-up.
- **Aggregation:** for each run compute scalar metrics (min SoC, energy balance per orbit, total pass minutes, max pointing error). The **failure rate** is p̂ = failures/N with a Wilson 95% interval. For example, 0 failures in 500 runs still only bounds the true rate below ~0.8%, and the UI should *say this* so teams don't over-trust small N.

### 5.2 Cost of 1,000 CPU-minutes (≈ 1,000 runs × 1 min, 1 GiB RAM each)

| Where | Calculation | ≈ Cost | Notes |
|---|---|---|---|
| Student laptop (8 cores) | — | **$0**, ~2 h wall clock | Default |
| **Modal** | 0.5 physical core (=1 vCPU) × 60,000 s × $0.0000131 + 1 GiB × 60,000 s × $0.00000222 | **≈ $0.53** | First $30/month free [22] |
| **Cloud Run Jobs** | 60,000 vCPU-s × $0.000018 + 60,000 GiB-s × $0.000002 | **≈ $1.20** | Free tier covers ~4,000 vCPU-min/month [23] |
| **AWS Fargate (x86)** | 1,000 min × ($0.0405/60) + 2 GB × 1,000 min × ($0.0044/60) | **≈ $0.82** (Spot ≈ $0.25–0.40) | 1 vCPU needs ≥2 GB on Fargate **(min sizes from memory)** [25] |
| Hetzner VM (flat) | 4–8 vCPU box ≈ €10–30/mo | Flat | Cheapest at steady load; availability patchy [32] |

**Takeaway:** compute isn't the bottleneck. The engineering (reliable fan-out, result storage, UI) is. Per-run runtime is the key unknown, so **benchmark it first**.

---

## 6. Data sources and access

| Data | Source | Cost / account | Licence / terms | How we use it |
|---|---|---|---|---|
| Orbital elements (GP) | **CelesTrak** | Free, no account | Data updates every 2 h. **Download once per update at most.** Repeat requests get HTTP 403 (enforced for large groups since 26 March 2026). >50 errors in 2 h or >100 MB/day can get an IP firewalled. Stop on any non-200. Prefer CSV (JSON is 3× larger). Organisations behind one IP should run a caching proxy [44][45]. **TLE format can't represent objects catalogued since 11 July 2026** [44] | Fetch **OMM** per NORAD ID on demand. Cache 2 h locally. Hosted mode uses one shared server-side cache. Identifying User-Agent |
| Orbital elements, more history | **Space-Track.org** (18th SDS / USSPACECOM) | Free individual account | <30 requests/min and <300/hour. GP queries about once per hour. Batch IDs; no per-satellite loops. The User Agreement forbids transferring data without approval, **but** the help docs grant "express blanket approval" to redistribute basic SSA data (TLE/OMM, SATCAT, decay) **with citation** [66]. Accounts are individual, so don't run one shared account for all users | Optional: users enter *their own* credentials locally. Not needed for v1 |
| Planetary ephemerides | **NASA/JPL NAIF SPICE** generic kernels | Free | NAIF says kernels on its server "may be downloaded and used by anyone" [68]. Generally described as public domain [69] **(no formal licence text found)**. `de440.bsp` ≈ 114 MB, `de440s.bsp` ≈ 32 MB [67] | Basilisk downloads what it needs via pooch [2]. Ship/cache `de440s` |
| Earth orientation (EOP) | **IERS** `finals2000A.all` (USNO Rapid Service) [70][71]; CelesTrak EOP files [45] | Free | Public scientific data; daily updates [71] | Precise ECI↔ECEF for CZML and ground passes (check what Basilisk uses internally) |
| Space weather (F10.7, Ap) | **CelesTrak SW files** (CSV + legacy; observed + NOAA SWPC/GFZ forecasts) [72] | Free | Update every 3 h; use the `SW-Last5Years` file [45] | v2 atmospheric drag (NRLMSISE-type models) |
| Magnetic field | **WMM2025** (NOAA NCEI / NGA; valid to late 2029) [73]; IGRF-14 (IAGA) | Free | WMM: public domain, not under copyright [73]. IGRF: freely distributed **(licence text unverified)** | Magnetometer/magnetorquer modelling (v2). Basilisk has magnetic-field modules (see Basilisk report) |
| Gravity models | EGM96/EGM2008 (NGA), GGM03S (UT CSR) | Free | Generally free for use **(unverified)**. Basilisk/basilisk-rs use GGM03S data [7] | Spherical-harmonic gravity; use what Basilisk bundles |
| Ground stations | **SatNOGS Network API** [74] | Free (some endpoints need a token) | **CC BY-SA** [74]. Attribute, and share-alike applies to the *data*, not our code | "Add a SatNOGS station" picker; users can also type their own |
| Base imagery | **Natural Earth II** (bundled with CesiumJS) [47][52] | Free | Public domain [52] | Default globe |
| Higher-res imagery | **NASA Blue Marble NG** [53] | Free | NASA media generally not copyrighted. Credit "NASA Earth Observatory"; don't imply NASA endorsement; NASA logo/insignia protected [53][54] | Optional self-hosted tiles |
| Street map | OpenStreetMap tiles | Free | Attribution, proper User-Agent, no bulk download, no SLA [51] | Optional layer only |

**Practical rules to build in from day one:**
1. Use a central `data_cache/` with timestamps.
2. Never fetch from CelesTrak more than once per 2 h per object.
3. Back off on errors.
4. Show data provenance (source + epoch) on every result.
5. Keep an "offline mode" that works with cached files only, for lab PCs without internet.

---

## 7. Costs

### 7.1 Monthly cost scenarios

| Item | (a) Local-first + docs site | (b) Small hosted demo | (c) ~50 student teams + Monte Carlo |
|---|---|---|---|
| Static frontend + docs | GitHub Pages: $0 [81] | $0 | $0 (or Cloudflare Pages free) |
| Backend compute | $0 (users' laptops) | Cloud Run scale-to-zero, likely inside the free tier: **$0–5** [23]; *or* Fly.io auto-stop: **$2–7** [27]; *or* HF Space: **$9** PRO [31]; *or* Hetzner: **~$7** [32] | API server always-on: **$7–15**. Sim compute (see assumptions below): **≈ $40–100** on Modal/Cloud Run [22][23] |
| Database/storage | $0 (local files) | SQLite on volume: **<$1** [27] | Managed Postgres + object storage: **$0–25** **(unverified; depends on provider)** |
| Domain name | ~$10–15/yr (.org/.com) **(typical retail; unverified)**; free .me/.tech/.app-type domain for 1 yr via GitHub Student Pack [75] | same | same |
| Cesium ion | $0 (not used) | $0 | $0 (not used; paid plan $149/mo if ever needed [46]) |
| AI coding assistant | **Claude Pro $20/mo ($17 annual), Max $100/mo, Ultra $200/mo; Claude Code included from Pro** [80] | same | same |
| **Total (excl. AI tool)** | **≈ $1/mo** | **≈ $0–10/mo** | **≈ $50–150/mo** (largely coverable by credits) |

**Assumptions for (c)** (an estimate to revisit after benchmarking):
- 50 teams × 20 single runs/day × 1 CPU-min ≈ 30,000 CPU-min/month.
- Plus 50 teams × 2 Monte Carlo batches × 500 runs ≈ 50,000 CPU-min/month.
- Total ≈ 80,000 CPU-min (1,333 CPU-h).
- On Cloud Run that's 80,000 × 60 × $0.000018 ≈ $86 + memory ≈ $10 [23]. On Modal (1 vCPU each) ≈ $42 before the $30 free credit [22].
- If runs take 10 s instead of 1 min, divide compute by 6.

### 7.2 Free credit programmes (apply early; they're slow)

| Programme | What | Eligibility | Source |
|---|---|---|---|
| **GitHub Student Developer Pack** | $100 Azure credit; Heroku $13/mo for 24 months; free domain (Name.com 1 yr, Namecheap .me 1 yr, .TECH 1 yr); Copilot Student; Codespaces; Sentry; Clerk Pro; MongoDB $50 | Verified students | [75] |
| **Azure for Students** | $100 credit/year, no credit card, renewable while a student | Full-time students 18+ | [76] |
| **Google Cloud research credits** | Up to $5,000 (faculty/postdoc); up to $1,000/yr (PhD students). Help pages say other graduate students aren't eligible | Faculty, postdocs, PhD students | [77] |
| **AWS Cloud Credit for Research** | Students up to $5,000; faculty/staff uncapped; 30–60 (or 90–120) day review; free-tier accounts ineligible since 16 Feb 2026 | Grad students/faculty/staff at accredited institutions; finite projects | [78] |
| **Modal** | $30/month free compute on Starter; academic credits up to $10k; startup credits | Anyone / academics / startups | [22] |
| **Fly.io** | $5/month usage once a card is added | Anyone | [27] |
| **NSF ACCESS** | Free national HPC. Explore tier up to 400,000 credits, reviewed in ~1–2 business days to 2 weeks | **Lead must be grad student+ at a US institution** (with advisor letter); undergrads can't lead; unaffiliated people ineligible since July 2025 | [79] |
| **Cesium ion Community** | 10 GB storage, 15 GB/month streaming | Non-commercial / **unfunded** education only | [46] |

**Suggestion:** ask a UChicago faculty sponsor (PULSE-A's advisor) to be PI on an AWS or Google research-credit application and an NSF ACCESS Explore request. That alone should cover hosted Monte Carlo for a year or more.

---

## 8. Recommended v1 architecture decisions (summary)

1. **Local-first Python package** (`uvx ourtool`), FastAPI on localhost, React UI bundled inside. Supports Windows x64, Apple Silicon and Linux via Basilisk wheels [2].
2. **Same backend in Docker** for a hosted demo on Cloud Run (or Fly.io) with scale-to-zero, anonymous use, run-time caps and 7-day result expiry.
3. **Scenario = versioned YAML** defined by Pydantic → JSON Schema → RJSF forms. Units in key names. Results carry the Basilisk version, data-file hashes and seeds.
4. **CesiumJS + Resium with bundled Natural Earth imagery (no ion)**, CZML for playback. **Plotly** with server-side downsampling.
5. **CelesTrak OMM import with 2-hour caching**, not TLE-only. Space-Track optional with the user's own credentials.
6. **Monte Carlo via local multiprocessing in v1**; Modal or Cloud Run Jobs fan-out in v2.
7. **WebAssembly Basilisk = research spike for v2+**, ideally with AVS Lab. satellite.js previews only, clearly labelled.

### Open questions / things to verify next
- Real Basilisk runtime for a 1–2 day CubeSat scenario with power + ground access (drives every cost number).
- Which Python versions current `bsk` wheels support. The PyPI page showed 2.11.1 while the docs show 2.12.2 [1][2]; check PyPI directly.
- Whether Basilisk's frames/EOP handling matches CesiumJS's ICRF→Fixed transform closely enough for attitude display.
- Exact Fargate minimum task sizes and current Lambda timeout [25][26].
- IGRF and gravity-model licence texts.

---

## Sources

1. bsk on PyPI — https://pypi.org/project/bsk/
2. Basilisk Install docs (2.12.2) — https://avslab.github.io/basilisk/Install.html
3. Basilisk GitHub repository — https://github.com/AVSLab/basilisk
4. Kenneally, Piggott, Schaub, "Basilisk: A Flexible, Scalable and Modular Astrodynamics Simulation Framework" (2018) — https://hanspeterschaub.info/Papers/Kenneally2018c.pdf
5. Gupta, "Basilisk and Docker for Reproducible GN&C Simulation: A Workflow Reference," arXiv:2605.12443 (May 2026) — https://arxiv.org/html/2605.12443v1
6. BSK-Cloud (Accommodus) — https://github.com/Accommodus/BSK-Cloud
7. basilisk-rs (Rust translation of Basilisk, ISC) — https://github.com/ephraim71/basilisk-rs
8. Pyodide: Building and testing Python packages out of tree — https://pyodide.org/en/0.27.6/usage/building-and-testing-packages.html
9. Pyodide: The PyEmscripten Platform (ABI) — https://pyodide.org/en/stable/development/abi.html
10. Pyodide: Python compatibility / Wasm constraints — https://pyodide.org/en/stable/usage/wasm-constraints.html
11. PEP 783 – Emscripten Packaging — https://peps.python.org/pep-0783/
12. "PEP 783 – Emscripten Packaging is accepted," discuss.python.org — https://discuss.python.org/t/pep-783-emscripten-packaging-is-accepted/107393
13. Simon Willison, "Publishing WASM wheels to PyPI for use with Pyodide" (June 2026) — https://simonwillison.net/2026/Jun/13/publishing-wasm-wheels/
14. "Enabling C threads in a Python/Wasm environment" — https://yosefk.com/blog/enabling-c-threads-in-a-python-wasm-environment.html
15. Pyodide issue #621: Add llvmlite/numba — https://github.com/pyodide/pyodide/issues/621
16. satellite_scheduler_web (skyfield + sgp4 in Pyodide) — https://github.com/pjh4859/satellite_scheduler_web
17. NASA-AMMOS timecraftjs (CSPICE via Emscripten) — https://github.com/NASA-AMMOS/timecraftjs
18. uv: Using tools — https://docs.astral.sh/uv/guides/tools/
19. uv: Installing and managing Python — https://docs.astral.sh/uv/guides/install-python/
20. Tauri v2: Embedding external binaries (sidecar) — https://v2.tauri.app/develop/sidecar/
21. RFC: Desktop app packaging (PyWebView, PWA, Tauri) — https://github.com/yevheniidehtiar/hyper-admin/issues/272
22. Modal pricing — https://modal.com/pricing
23. Google Cloud Run pricing — https://cloud.google.com/run/pricing
24. Cloud Run: Create jobs — https://docs.cloud.google.com/run/docs/create-jobs
25. AWS Fargate pricing — https://aws.amazon.com/fargate/pricing/
26. AWS Lambda quotas — https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html
27. Fly.io pricing — https://docs.fly.io/about/pricing
28. Railway pricing — https://railway.com/pricing
29. Render pricing — https://render.com/pricing
30. Hugging Face Spaces overview — https://huggingface.co/docs/hub/spaces-overview
31. Hugging Face PRO — https://huggingface.co/pro
32. Hetzner cloud price increases 2026 (Northflank, secondary) — https://northflank.com/blog/hetzner-cloud-server-price-increases ; price calculator — https://costgoat.com/pricing/hetzner
33. arq (maintenance-only notice) — https://github.com/python-arq/arq
34. react-jsonschema-form — https://github.com/rjsf-team/react-jsonschema-form
35. JSON Forms vs react-jsonschema-form comparison — https://faun.dev/toolbox/json-forms-vs-react-jsonschema-form/
36. CCSDS 502.0-B-3 Orbit Data Messages — https://ccsds.org/Pubs/502x0b3e1.pdf
37. CCSDS 504.0-B-2 Attitude Data Messages — https://ccsds.org/Pubs/504x0b2.pdf
38. CZML Orientation (czml-writer wiki) — https://github.com/AnalyticalGraphicsInc/czml-writer/wiki/Orientation
39. STK Ephemeris File Format (*.e) — https://help.agi.com/stk/Content/stk/importfiles-02.htm
40. STK Attitude File Format (*.a) — https://help.agi.com/stk/Content/stk/importfiles-01.htm
41. GMAT EphemerisFile documentation — https://documentation.help/GMAT/EphemerisFile.html
42. sedaro-python client — https://github.com/sedaro/sedaro-python
43. Sedaro model-exchange — https://github.com/sedaro/model-exchange
44. CelesTrak: A New Way to Obtain GP Data (formats, limits, catalogue-number exhaustion) — https://celestrak.org/NORAD/documentation/gp-data-formats.php
45. CelesTrak Usage Policy (updated 16 Nov 2026) — https://celestrak.org/usage-policy.php
46. Cesium ion pricing and Community eligibility — https://cesium.com/platform/cesium-ion/pricing/
47. CesiumJS Offline Guide — https://github.com/CesiumGS/cesium/blob/main/Documentation/OfflineGuide/README.md
48. Cesium ion SDK ConicSensor docs — https://cesium.com/learn/ion-sdk/ref-doc/ConicSensor.html ; ion SDK product page — https://cesium.com/platform/cesiumjs/ion-sdk/
49. Resium — https://github.com/reearth/resium
50. Resium installation guide — https://resium.reearth.io/installation/
51. OSM Foundation Tile Usage Policy — https://operations.osmfoundation.org/policies/tiles/
52. Natural Earth Terms of Use — https://www.naturalearthdata.com/about/terms-of-use/
53. NASA Blue Marble: Next Generation — https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/
54. NASA Images and Media Usage Guidelines — https://www.nasa.gov/nasa-brand-center/images-and-media/
55. globe.gl — https://github.com/vasturiano/globe.gl
56. OpenSpace — https://github.com/OpenSpace/OpenSpace
57. satvis — https://github.com/Flowm/satvis
58. KeepTrack (AGPL-3.0) — https://github.com/thkruz/keeptrack.space
59. uPlot — https://github.com/leeoniya/uPlot
60. ApexCharts, "Fastest JavaScript Chart Library: a 2026 Benchmark" (vendor) — https://apexcharts.com/blog/javascript-chart-library-benchmark/
61. SciChart, "Performance Comparison of JavaScript Chart Libraries in 2026" (vendor) — https://www.scichart.com/blog/chart-bench-compare-javascript-chart-libraries/
62. plotly.js (MIT) — https://github.com/plotly/plotly.js
63. Apache ECharts (Apache-2.0) — https://github.com/apache/echarts
64. Observable Plot (ISC) — https://github.com/observablehq/plot
65. vis-timeline licence (Apache-2.0 OR MIT) — https://github.com/visjs/vis-timeline/blob/master/LICENSE.md
66. Space-Track.org documentation (user agreement, rate limits, blanket redistribution approval) — https://www.space-track.org/documentation
67. NAIF generic kernels, planets SPK directory — https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/
68. NAIF Rules — https://naif.jpl.nasa.gov/naif/rules.html
69. PDS SBN: What is SPICE — https://sbn.psi.edu/pds/support/using-data/spice-intro.html
70. IERS Earth orientation data — https://datacenter.iers.org/eop.php
71. USNO Earth Orientation readme (finals2000A) — https://maia.usno.navy.mil/ser7/readme
72. CelesTrak Space Weather Data Documentation — https://celestrak.org/SpaceData/SpaceWx-format.php
73. NOAA NCEI World Magnetic Model — https://www.ncei.noaa.gov/products/world-magnetic-model
74. SatNOGS Network API docs (CC BY-SA) — https://docs.satnogs.org/projects/satnogs-network/en/stable/api.html
75. GitHub Student Developer Pack — https://education.github.com/pack
76. Azure for Students — https://azure.microsoft.com/en-us/free/students
77. Google Cloud research credits (Cloud for Education Help, application guidelines) — https://support.google.com/google-cloud-higher-ed/answer/10724468?hl=en ; programme page — https://edu.google.com/intl/ALL_us/programs/credits/research/
78. AWS Cloud Credit for Research — https://aws.amazon.com/government-education/research-and-technical-computing/cloud-credit-for-research/
79. NSF ACCESS Allocations Policy — https://allocations.access-ci.org/allocations-policy
80. Claude pricing — https://claude.com/pricing
81. GitHub Pages limits — https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
82. *(reserved)*
83. Basilisk: Process and Task Creation — https://avslab.github.io/basilisk/Learn/bskPrinciples/bskPrinciples-1.html
84. Basilisk 2.6.0 sim_model (threading architecture) — https://hanspeterschaub.info/bskOlderDocs/bsk_2_6_0/Documentation/architecture/system_model/sim_model.html
85. Pyodide 314.0 release notes — https://blog.pyodide.org/posts/314-release/
86. CesiumJS repository (Apache-2.0) — https://github.com/CesiumGS/cesium
