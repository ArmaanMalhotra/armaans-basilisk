# 03: Alternatives and prior art

*What student and small teams use today, and who has already tried to build something like our tool*

Research date: 21 December 2026. GitHub numbers (stars, last push, latest release) were pulled live with the `gh` CLI that day and will drift. Licence IDs are SPDX identifiers taken from GitHub's licence detection, cross-checked against the LICENSE file where GitHub said "NOASSERTION" or "none". Anything I could not confirm from a primary source is marked **(unverified)**.

---

## 0. Plain-English primer: what the licence words mean for us

Our plan is to release our tool under a **permissive** licence (MIT, Apache-2.0 or ISC, the same family as Basilisk's ISC). Under a permissive licence anyone may reuse our code, including companies, as long as they keep the copyright notice. That only works if every piece we copy in is also permissive, or is a "weak copyleft" library we use without changing it.

| Licence family | Examples | What it means if we copy or link the code |
|---|---|---|
| **Permissive** | MIT, Apache-2.0, ISC, BSD-3-Clause | **Safe.** Keep their copyright notice (Apache-2.0 also asks us to keep any NOTICE file and to state what we changed). |
| **Weak copyleft** | MPL-2.0, LGPL | **Usually safe if we use it unmodified as a separate library.** If we *edit* their files, we must publish those edited files under the same licence. For MPL-2.0 this applies per file [94]. |
| **Strong copyleft** | GPL-2.0, GPL-3.0 | **Not safe to copy into our code.** If we distribute software that includes GPL code, the whole combined program must be released under GPL. That rules out a permissive licence for the combined work. |
| **Network copyleft** | AGPL-3.0 | **The strictest, and the most dangerous for a web app.** Like GPL, plus: if users interact with a modified version **over a network** (for example a website we host), we must offer them the **complete source code of the whole combined program**, including server-side code, under AGPL [93]. |
| **NASA Open Source Agreement (NOSA 1.3)** | NASA 42, NOS3 | OSI has approved it, but the Free Software Foundation calls it non-free and incompatible with the GPL [93]. It carries unusual obligations (for example, you must document changes, and the US Government is a named third-party beneficiary). **Treat it as "use as a separate tool, do not copy code into ours."** |
| **No licence / "all rights reserved"** | Sedaro Nano, some student repos | **Not safe.** With no licence file, the default is full copyright: we may look at it but may not copy it. |
| **Proprietary / freemium** | STK, FreeFlyer, MATLAB, Space Mission Designer, CMAT, Defiant Smallsat | Not reusable. These are competitors or reference points only. |

---

## Part A: What students and small teams use today

### A.1 Comparison table

"Browser?" means it runs in a web browser with nothing to install. "Activity" reflects the 21 Dec 2026 snapshot.

| Tool | Maintainer | Licence (SPDX) | Language / platform | Browser or desktop | Latest release (date) | Activity | No-code GUI? | Power / battery? | Attitude? | Ground passes? | Monte Carlo? |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Basilisk** (our engine) | CU Boulder AVS Lab + LASP | ISC | C/C++ core, Python API, `pip install bsk` | Desktop library (no GUI) | v2.12.2 (1 Nov 2026) [1][2] | Very high (pushed today, 440 stars) | No | Yes (modules) | Yes, high fidelity | Yes (ground-location module) | Yes (built-in MC framework) |
| **NASA GMAT** | NASA Goddard | Apache-2.0 [3] | C++, scripting language, Python API | Desktop (Win/Mac/Linux) | R2026a (May 2026) [4][5] | Active (pushed 10 Nov 2026) | Partial (desktop GUI and script) | No native battery model | Basic (kinematic) | Yes (contact locator) | Via scripting only |
| **FreeFlyer** | a.i. solutions (commercial) | Proprietary | Windows (Linux headless only) | Desktop | n/a | Commercial | Yes | (unverified) | Yes | Yes | (unverified) |
| **KeepTrack** | Theodore Kruczek / Kruczek Labs LLC | **AGPL-3.0** [14][15] | TypeScript, WebGL | **Browser** | v14.0.0 (21 Dec 2026) | Very high (1,651 stars) | Yes (tracking, not design) | No | No | Yes (sensor passes) | No |
| **Orekit** | CS Group (France) | Apache-2.0 [18] | Java; Python via `orekit-jpype` [19] | Library | 14.0 (9 Dec 2026) | High | No | No | Yes | Yes | Via code |
| **poliastro** | (archived) | MIT | Python | Library | 0.17.0 (Jul 2022) | **Archived Oct 2023** [20] | No | No | No | No | No |
| **hapsira** (poliastro fork) | pleiszenburg | MIT | Python | Library | 0.18.0 (Dec 2023) | **Dormant** (last commit Jan 2024) [21] | No | No | No | No | No |
| **boinor** (another poliastro fork) | boinor project | MIT | Python | Library | 0.20.0 (Jun 2026) | Low-moderate (24 stars) [22] | No | No | No | No | No |
| **NASA 42** | Eric Stoneking, NASA Goddard | **NOSA 1.3** [23] | C, OpenGL visualiser | Desktop | no tagged releases | Active (pushed 21 Oct 2026, 474 stars) | No (text input files) | No | **Yes, very strong** | Partial | No |
| **NASA NOS3** | NASA IV&V | **NOSA 1.3** [24] | C, Docker VMs; bundles 42 + cFS + COSMOS | Desktop / VM | v1_07_06 (30 Oct 2026) | Active (690 stars) | No | Simulated hardware | Via 42 | Via 42 | No |
| **Skyfield** | Brandon Rhodes | MIT [26] | Python | Library | 1.55 (Aug 2026) | Active (1,827 stars) | No | No | No | Yes (rise/set) | No |
| **sgp4** | Brandon Rhodes | MIT [27] | Python/C++ | Library | 2.27 (Jul 2026) | Active | No | No | No | No | No |
| **Nyx** | Nyx Space (C. Rabotin) | **AGPL-3.0** (+ revenue-gated "premium") [28] | Rust, Python | Library | 2.6.0 (Sep 2026) | Active (516 stars) | No | No | Partial | Yes | Yes |
| **ANISE** | Nyx Space | MPL-2.0 [29] | Rust, Python | Library (SPICE replacement) | 1.0.0-rc (17 Dec 2026) | Very high | No | No | Frames only | Yes (visibility) | No |
| **tudat / tudatpy** | TU Delft | BSD-3-Clause [30] | C++ core, Python (conda) | Library | v1.1.0 (26 Oct 2026) | Active (C++ repo now archived and merged into tudatpy) | No | No | Yes | Partial | Via code |
| **Celestia** | Celestia Project | **GPL-2.0** [31] | C++ | Desktop | 1.6.4 (Nov 2023) | Active dev, slow releases (2,437 stars) | Visualiser only | No | No | No | No |
| **OpenSpace** | AMNH / Linköping / NASA-funded | MIT [76] | C++ | Desktop (planetarium-grade) | v0.22.1 (5 Nov 2026) | Very high | Visualiser only | No | No | No | No |
| **Ansys STK** | Ansys (now part of Synopsys) | Proprietary | Windows desktop; STK Cloud ended 31 Dec 2025 [37] | Desktop | STK 13.x | Commercial | Yes | Yes (add-on) | Yes | Yes | Yes (add-on) |
| **MATLAB satelliteScenario** | MathWorks | Proprietary (Aerospace Toolbox) | MATLAB | Desktop / MATLAB Online | R2021a+ | Commercial | Code (simple API) + viewer | No (DIY) | Basic pointing | Yes [42][43] | Via code |
| **Valispace** | Valispace (now part of Altium, unverified) | Proprietary | Web | Browser | n/a | Commercial | Yes (budgets, not physics) | Spreadsheet-style budgets | No | No | No |
| **cFS** | NASA Goddard | Apache-2.0 [46] | C flight software | n/a (flight software) | v7.0.2-rc1 (Oct 2026) | Very high (1,630 stars) | No | n/a | n/a | n/a | n/a |
| **OpenSatKit** | OpenSatKit (NASA-affiliated) | none detected (unverified) [47] | C, cFS + COSMOS + 42 | Desktop / VM | v2.2.1 (2020) | Dormant (pushed Mar 2024) | No | No | Via 42 | No | No |
| **SatNOGS** | Libre Space Foundation | **AGPL-3.0** [33] | Python/Django web + ground stations | Browser network | rolling | Active | n/a (real ground-station network) | No | No | Real passes | No |
| **gr-satellites** | Daniel Estévez | **GPL-3.0** [48] | GNU Radio | Desktop | rolling | Active | n/a (radio decoding) | No | No | No | No |
| **CesiumJS Sandcastle demos** | Cesium GS | Apache-2.0 [35][36] | JavaScript | Browser | 1.148.1 (Dec 2026) | Very high (16,105 stars) | Code samples | No | No | No | No |
| **Space Mission Designer (SMD)** | "SMD Team" (company unclear) | **Proprietary, freemium** | Web, Orekit + Skyfield backend | **Browser** | n/a | New, commercial | **Yes** | **Yes** | Pointing modes | Yes | Not advertised [57] |
| **CMAT (CubeSat Mission Analysis Tool)** | Firas Jarrar | **Proprietary, freemium** | Web | **Browser** | n/a | New | Yes | Orbit-average power | Disturbance torques, detumble | Yes | No [59] |
| **Defiant Smallsat** | unnamed | **Proprietary, free** | Web | **Browser** | n/a | New | Yes | Budgets | ADCS budget | Yes | No [58] |

### A.2 Tool-by-tool notes

**NASA GMAT (General Mission Analysis Tool).** Apache-2.0, maintained by NASA Goddard. Desktop app with a GUI plus its own scripting language and a Python API. R2026a shipped in spring 2026, adding MSISE-00 atmosphere, a revamped 2D ground-track view and OpenFrames as the default 3D view [5]. The GitHub mirror is active (last push 10 Nov 2026) [3]. **Funding status:** I found no GMAT-specific cut. The Goddard capability page carries a banner saying it is not being updated "due to the lapse in federal government funding" (the 2025-26 shutdown) [6]. Congress enacted roughly flat FY2026 NASA funding [7]. The FY2027 request (April 2026) proposed a 47% cut to the Science Mission Directorate [8], which is a real medium-term risk to Goddard tool teams **(impact on GMAT unverified)**. *Strengths:* free, trusted, broad trajectory and optimisation features, lunar and deep space. *Weaknesses:* dated UI, steep learning curve, no spacecraft power, battery or attitude-control simulation, desktop-only, release notes behind a JIRA login. *Student use:* common for orbit and eclipse analysis that then feeds a MATLAB or spreadsheet power budget. Examples: the Warsaw PW-Sat2 CDR called GMAT "a versatile tool" they were adopting [52]; a SmallSat 2019 paper built a MATLAB + GMAT CubeSat power tool [53]; a public GitHub pipeline couples MATLAB and GMAT for EPS analysis. Community Python wrappers exist: `gmatpyplus` (MIT) [9] and `gmatpy` (independent derivative) [10].

**FreeFlyer (a.i. solutions).** Commercial, closed-source. "Available for FREE for university use" [11]. Students register with a .edu address; the licence is reportedly valid about one semester, and non-funded-schoolwork licences have an instance limit of 2 [12][13]. Windows desktop; Linux is headless only [12]. *Strengths:* professional-grade, used in operations, good scripting. *Weaknesses:* Windows-only GUI, closed, academic-only free tier (small teams and non-students are excluded), and the licence lapses when a student graduates. *Student use:* mostly coursework and science-fair projects.

**KeepTrack (keeptrack.space).** **AGPL-3.0 confirmed** from the LICENSE file and README [14][15]. Older npm versions (before 10.1.0) were GPL-3.0 [16]. Its maths library **ootk is also AGPL-3.0** [17]. The hosted app adds features from a **private "Pro" module**, and "KeepTrack" is a trademark: you may say "based on KeepTrack" but not use the name in a product or domain [14]. Very active: v14.0.0 shipped on the day of this research, 1,651 stars. *Strengths:* polished, fast, browser-based, made for non-engineers, sensor and pass views. *Weaknesses for us:* it is a catalogue tracker based on public TLEs, not a spacecraft design tool (no mass, attitude or power), and its licence blocks reuse in a permissive project.

**Orekit + orekit-jpype.** Orekit is Apache-2.0 Java, maintained by CS Group, release 14.0 on 9 Dec 2026 [18]. The Python route is `pip install orekit-jpype` (Apache-2.0, needs Java 11+, latest 13.1.9.1 on 4 Dec 2026) [19]. *Strengths:* flight-proven, very rigorous, permissive licence. It is the engine behind the closed-source Space Mission Designer [57] and the open-source JSatOrb [55]. *Weaknesses:* a library rather than an app; Java dependency; no power or battery models.

**poliastro, hapsira, boinor.** poliastro (MIT) was **archived in October 2023** [20]. Its fork **hapsira** (MIT) released once (0.18.0, Dec 2023) and has had no commits since January 2024 [21], so it is effectively dormant. A second fork, **boinor** (MIT), released 0.20.0 in June 2026 and keeps a validation repo [22]. *Student use:* teaching orbital mechanics in Jupyter. Not a mission simulator: no power, no attitude.

**NASA 42.** Eric Stoneking's attitude and orbit dynamics simulator, in C with an OpenGL visualiser. The repo's `License/` folder contains the **NASA Open Source Software Agreement** plus a notice reading "No copyright is claimed in the United States… All Other Rights Reserved" [23]. Active (last push 21 Oct 2026), but no tagged releases. *Strengths:* gold-standard attitude-control (ADCS) dynamics, flexible bodies, multiple spacecraft, a socket interface. *Weaknesses:* configured with text files, desktop-only, no power model, NOSA licence. **Key finding:** **PULSE-A, our first target user, uses NASA 42** for ADCS and orbit simulation, linked with Zemax for pointing, plus CubeSpace's D2S2 tool for ADCS power estimates and Thermal Desktop for thermal [49]. Their flight software is NASA cFS [49][50]. That makes 42 the "incumbent" we would have to beat or complement for them.

**NASA NOS3.** Licensed under **NOSA 1.3** (LICENSE file checked) [24]. A software-only test bed of virtual machines that bundles cFS flight software, COSMOS ground software and 42 dynamics, built for the STF-1 CubeSat [25]. Active (v1_07_06, Oct 2026). *Strengths:* flight-software-in-the-loop testing. *Weaknesses:* heavy (VMs, Docker), aimed at flight-software engineers rather than mission planners. Overlaps with our tool only through 42.

**Skyfield and sgp4.** Both MIT, both by Brandon Rhodes, both active [26][27]. The standard Python tools for propagating satellites from TLEs and predicting passes. *Use for us:* a cross-check for ground-station pass predictions, and the obvious way to import real TLEs.

**Nyx and ANISE.** **Nyx is AGPL-3.0** [28]. Its README says "any software that incorporates, links to, or depends on Nyx must also be released under the AGPLv3 license, even if you distribute an unmodified version." A "premium" feature set is banned for companies with more than $1M revenue unless they buy a licence [28]. **ANISE** (its SPICE-replacement library) is **MPL-2.0** [29], which is fine to use unmodified. It is TRL 9: it flew operations for Firefly's Blue Ghost lunar lander [29].

**tudat / tudatpy (TU Delft).** BSD-3-Clause, v1.1.0 in Oct 2026 [30]. Research-grade propagation and estimation, installed via conda. The C++ `tudat` repo is now archived into tudatpy. Good permissive cross-validation engine; not a GUI.

**Celestia** (GPL-2.0) [31] and **OpenSpace** (MIT) [76] are visualisers, not mission analysis tools. OpenSpace is the more interesting: MIT, very active, planetarium-quality, but a heavy C++ desktop app.

**OreSat (Portland State).** Open-hardware and open-software CubeSat programme. Their software repos are mostly **GPL-3.0** and their hardware uses CERN-OHL-S [32]. I found no OreSat mission-analysis tool. Their "getting-started" repo is a good model for student documentation.

**SatNOGS.** A global volunteer ground-station network, AGPL-3.0 [33]. Not a simulator, but potentially a later data source for real pass and observation data.

**Ansys STK.** The free base version was discontinued after STK 12.2 when Ansys re-bundled licences, according to a reseller FAQ [38] **(secondary source, now behind a login; corroborate in the STK section)**. STK Cloud (browser-streamed) ended 31 Dec 2025, with paid access ending 1 Mar 2026 [37]. The Ansys free student bundle does not include STK; students are told to ask AGI for a trial or to get it through a campus licence [39][40]. A free, read-only STK Viewer remains. Student CubeSat courses still teach power-budget labs in STK [51], and PW-Sat2 noted that the free licence limited propagators to J2, J4 and SGP4 [52]. Ansys publishes `pystk` (MIT), but it only drives a licensed STK [41].

**MATLAB Aerospace Toolbox `satelliteScenario`.** Commercial, usually free to students through campus licences. A simple API for satellites, ground stations, access intervals and a 3D viewer [42][43]. Uses a smooth-Earth model; no built-in power or battery model. *Student use:* very common in coursework because campus licences make it "free". Downsides: proprietary, the licence ends at graduation, and results are hard to share.

**Valispace.** A web-based systems-engineering database (mass and power budgets as linked values), not a physics simulator. Used by KTH's MIST and Sherbrooke's QMSat student CubeSats [44]. Institutional and student access is by request [45] **(free-tier terms unverified)**. It shows that student teams value a shared, always-current budget database that survives the yearly turnover of members [44].

**cFS / OpenSatKit / gr-satellites.** cFS (Apache-2.0) is flight software, used by PULSE-A, not mission analysis [46][49]. OpenSatKit is dormant [47]. gr-satellites (GPL-3.0) decodes radio signals [48]. All are out of scope except as integrations a long way off.

**CesiumJS Sandcastle.** Apache-2.0 [35]. The Sandcastle gallery has CZML demos (`czml`, `czml-path`, `czml-point-time-dynamic`, `time-dependent-path-graphics`) that show exactly the time-animated orbit-path playback we need [36]. The Cesium library itself is free. **Using Cesium ion's hosted imagery and terrain needs an access token and may count against a free-tier quota (unverified; see 04_architecture_data_costs.md).**

### A.3 New browser competitors (important)

Since the free STK went away and STK Cloud shut down, at least three **closed-source, browser-based** CubeSat and mission tools have appeared:

- **Space Mission Designer (spacemissiondesigner.com).** Browser-based and collaborative, running Orekit, Skyfield and SGP4 on cloud workers. A coupled power budget with battery state of charge and depth-of-discharge alerts, Nadir/Spotlight/StripScan pointing, ground access, link budgets and launch dispersion. Pricing: **Free ($0, monthly compute quota) / Pro $25 a month** [57]. **This is the closest existing product to our vision**, but it is proprietary, its maker is not named, and it uses Orekit rather than Basilisk.
- **CMAT (cubesatmission.com).** By Firas Jarrar. Browser, LEO CubeSats only. Covers orbit lifetime, beta angle, eclipse, thermal hot/cold cases, orbit-average power, disturbance torques, detumbling and ground passes. Students get 12 months free with 10 analyses a day [59]. Closed.
- **Defiant Smallsat (defiantsmallsat.com).** "Free, all-in-one CubeSat & SmallSat design software": budgets, 3D orbit, passes, link budget, ADCS, thermal. Closed, maker not named, business model apparently hardware and 3D printing [58].

None of the three is open source, none publishes which test cases its physics is validated against, and none uses Basilisk. That is our differentiation: **open, auditable, Basilisk-validated, self-hostable.**

### A.4 Browser tools from papers and theses

- **JSatOrb (ISAE-SUPAERO, ICATT 2018).** A teaching tool with an **Angular + Cesium front end on an Orekit back end**, developed with CS Group. It builds satellites, constellations, ground stations and links; handles SSO, repeat-ground-track and Molniya orbits and TLE import; and computes eclipses, visibility and ground coverage. Licence reported as **MIT** in the paper [55]. Code is on ISAE's GitLab [56] (**the GitLab was unreachable during this research, so licence and last activity are unverified**). **The best architectural precedent: a university-built "web UI + validated engine" tool.**
- **"Satellite Visualization in Web Browsers"** (Theseus thesis, Finland): CesiumJS + satellite.js, tracking only [60].
- **orbit-mapper** (MIT, JavaScript/Node + Cesium, Docker): access intervals between satellites and ground stations in the browser [61]. Tiny (1 star) but the right scope for a pass-calculation reference.
- **NASA S3VI tool list**: NASA's own catalogue of free and open tools for small-sat mission design [54]. Worth getting our tool listed there.

---

## Part B: Who has already tried to build an open-source front end like this?

### B.1 Basilisk-specific front ends (the most relevant)

**There is no mature, hosted, no-code web front end for Basilisk.** What exists:

1. **basilisk-mcp** by Recep Suluker. **ISC**, 2 stars, created 19 Nov 2026, last push 18 Dec 2026, PyPI 0.6.0 [62]. An MCP server lets Claude build and run Basilisk scenarios from plain language. It also ships a **local browser dashboard** (edit and run any Basilisk script, live plots, timeline, parameter panel) and **"Orbit Review"**, a local browser viewer for Basilisk recordings and constellations, both ISC. Data layers are NASA Blue Marble (MIT-licensed basemap package) and Natural Earth (public domain) [62]. **Closest prior art, and an exact philosophical match (vibe-coded, Basilisk, ISC).** Limits: one-person project, weeks old, local-only, script-centric rather than form-based. **Safe to borrow from; worth contacting the author.**
2. **basilisk-tools** by Cp557. **MIT**, 1 star, Sep 2026 [63]. A `bsk` CLI plus an "agent skill" that inspects, runs and verifies Basilisk scenarios, built to catch AI mistakes such as km/m unit errors, wrong frames or unconnected messages. Useful ideas for our validation layer.
3. **basilisk-docker** by abruan-aerospace. **MIT**, Basilisk 2.12.2 pinned, with an arXiv workflow paper [64][65]. The paper says the authors are developing a **"YAML-driven simulation orchestration framework… enabling declarative specification of Basilisk simulation scenarios without direct scripting"** as a separate open-source tool [65]. **That is essentially our scenario file format. Watch for it, or collaborate.**
4. **AVS Lab's own projects:** **bsk_rl** (MIT, 132 stars, v1.4.0 Dec 2026), which wraps Basilisk spacecraft as Gymnasium environments for reinforcement learning, with Python-level satellite and task configuration we can learn from [68]. **Vizard** (see B.3).
5. **bsk-ros2-bridge** (BSD-3-Clause, 23 stars) streams Basilisk states into ROS 2 [66]. **basilisk-rs** (ISC) is an in-progress Rust port of Basilisk validated module by module [67]. Possibly relevant later for in-browser WebAssembly, since Rust compiles to WASM easily **(speculative)**.

GitHub searches for "basilisk gui", "basilisk web", "basilisk streamlit" and "basilisk dashboard" returned nothing beyond the projects above.

### B.2 Non-Basilisk open front ends and visualisers

| Project | What it does | Stack |
|---|---|---|
| **satvis** [72] | Polished browser tracker: 16,000+ satellites, pass prediction for saved locations, ground tracks, sensor cones, ground-station links, **shareable URL state**, offline PWA, serverless deploy | CesiumJS + satellite.js + Vue/Nuxt + Cloudflare Workers |
| **Stuff in Space** [75] | Original WebGL catalogue viewer (KeepTrack's ancestor) | Plain JS/WebGL |
| **JSatOrb** [55][56] | University mission-analysis web app | Angular + Cesium + Orekit |
| **Open Space Toolkit (Loft Orbital)** [78][79] | Industrial astrodynamics: flight profiles, orbit, attitude, **access computation** | C++ with Python bindings (pip) |
| **satellite-visualizer (OSTK)** [80] | Grafana panel showing a satellite in 3D | CesiumJS + TypeScript |
| **czml-writer (AGI/Ansys)** [73] | Official library for writing Cesium CZML | Java / .NET |
| **czml3** [74] | Python CZML writer (originally poliastro) | Python |
| **SODA** [83] | Local web app: propagate, swaths, passes on a 3D globe | TypeScript |
| **world-sat-monitor** [90] | Self-hosted Docker situational-awareness platform | Python + 3D globe |
| **Elodin** [89] | Physics simulation and flight-software framework (Show HN, 167 points) | Rust |
| **lox** [85] | "Oxidized astrodynamics" library | Rust/Python |
| **gmatpyplus** [9] | Easier wrapper around the GMAT Python API | Python |
| **OpenSpace** [76] | Planetarium-grade visualisation | C++ desktop |
| **Stellarium Web Engine** [77] | Browser planetarium engine | C → WASM/JS |
| **TLEscope** [86] | Native tracker ("modern Gpredict") | C/C++ |
| **gpredict** [87] | Classic desktop tracker | C/GTK |
| **satkit** (egemenimre) [84] | Orekit-based mission analysis toolkit | Python |
| **CubeSatSim (AMSAT)** [88] | Physical CubeSat simulator hardware kit | C |
| **Sedaro Nano** [81] | Sedaro's tiny recruiting mock-up of its simulation engine | Python backend + TypeScript front end |
| **Sedaro model-exchange** [82] | Translation tool between engineering models | Rust |

**Hacker News / Reddit:** searches of HN (Algolia API) for "STK alternative", "satellite mission simulator", "Basilisk spacecraft" and "cubesat" turned up **no "free STK alternative" launch posts**. The relevant hits were Elodin (2024) [89] and AR satellite trackers. I found no Reddit threads through web search **(direct Reddit search unverified, since Reddit blocks automated fetching)**. AlternativeTo's STK page lists mainly GMAT and trackers [97]. **The "open-source STK replacement for students" niche looks unclaimed.**

### B.3 Vizard (Basilisk's visualiser), briefly

AVS Lab published the **Vizard Unity project as open source under ISC** in 2026 (repo created 1 Apr 2026, 14 stars, last push Jun 2026) [69]. Prebuilt desktop binaries remain on the Basilisk docs site [70]. Building it requires the proprietary **Unity 6 editor** (free personal tier), Git LFS assets, and optionally a **paid** Unity Asset Store file browser [69]. An Australian group has already forked it ("Scarlet" demo builds) [69]. Implications: we *may* reuse Vizard's code (ISC), but it is a desktop app driven by Basilisk's message stream [71]. Shipping it inside a website would mean a **Unity WebGL build, which AVS Lab has not documented as supported (unverified, needs a test)**. For a browser product, CesiumJS + CZML exported from Basilisk results is the lower-risk path, with "Open in Vizard" kept as a power-user button, as basilisk-mcp does [62].

### B.4 Fork / borrow candidates

"Safe in a permissive project?" assumes we release under MIT, Apache-2.0 or ISC.

| Candidate | URL | Licence | Stars | Last push | Stack | What we could take | Safe in a permissive project? |
|---|---|---|---|---|---|---|---|
| Basilisk | github.com/AVSLab/basilisk [1] | ISC | 440 | 2026-12-21 | C/C++/Python | The physics engine itself | **Yes** (keep the ISC notice and cite the papers) |
| Vizard | github.com/AVSLab/vizard [69] | ISC | 14 | 2026-06-16 | Unity/C# | Spacecraft 3D models, colour and label conventions, optional desktop viewer | **Yes for the code.** Unity editor is proprietary; check third-party asset licences inside |
| bsk_rl | github.com/AVSLab/bsk_rl [68] | MIT | 132 | 2026-12-16 | Python | Satellite and task configuration patterns, ground-target and pass logic, data/power models | **Yes** |
| basilisk-mcp (+ Orbit Review) | github.com/recepsuluker/basilisk-mcp [62] | ISC | 2 | 2026-12-18 | Python + HTML/JS | Run-a-Basilisk-script web backend, live plots, recording viewer, module catalogue | **Yes** (check the NOTICE for data layers) |
| basilisk-tools | github.com/Cp557/basilisk-tools [63] | MIT | 1 | 2026-09-14 | Python | Scenario sanity checks (units, frames, message wiring) | **Yes** |
| basilisk-docker | github.com/abruan-aerospace/basilisk-docker [64] | MIT | 0 | 2026-11-16 | Docker | Pinned Basilisk container for our server | **Yes** |
| bsk-ros2-bridge | github.com/DISCOWER/bsk-ros2-bridge [66] | BSD-3-Clause | 23 | 2026-10-13 | Python/ROS2 | Message streaming patterns (later) | **Yes** |
| CesiumJS | github.com/CesiumGS/cesium [35] | Apache-2.0 | 16,105 | 2026-12-21 | JavaScript | 3D globe, time-animated playback, CZML | **Yes** (ion hosted data has separate terms, unverified) |
| satvis | github.com/Flowm/satvis [72] | MIT | 413 | 2026-12-17 | Vue + Cesium + satellite.js | Cesium scene setup, pass list UI, ground-station links, **shareable-URL scenario state**, serverless deploy | **Yes. Best front-end borrow candidate** |
| satellite.js | github.com/shashwatak/satellite-js [34] | MIT | 1,100 | 2026-11-11 | TypeScript | In-browser SGP4 for previews and TLE import | **Yes** |
| czml3 | github.com/Stoops-ML/czml3 [74] | BSD-3-Clause (PyPI 4.0.0); old poliastro repo MIT | 47 | 2026-10 (PyPI) | Python | Write Basilisk outputs as CZML | **Yes** |
| czml-writer | github.com/AnalyticalGraphicsInc/czml-writer [73] | Apache-2.0 (file says "Copyright Ansys Government Initiatives") | 427 | 2026-12-07 | Java/.NET | CZML spec reference | **Yes**, but don't use AGI/Ansys names or logos |
| Stuff in Space | github.com/jeyoder/StuffInSpace [75] | MIT (per KeepTrack README; no LICENSE file in the repo, so **unverified**) | 834 | 2024-01-09 | JS/WebGL | Catalogue rendering ideas | **Probably**; confirm with the author |
| Open Space Toolkit (astrodynamics) | github.com/open-space-collective/open-space-toolkit-astrodynamics [79] | Apache-2.0 | 83 | 2026-12-18 | C++/Python | Independent access/pass cross-check | **Yes** |
| OSTK satellite-visualizer | github.com/open-space-collective/satellite-visualizer [80] | Apache-2.0 | 16 | 2026-09-28 | TS + Cesium | Satellite-attitude 3D panel | **Yes** |
| Orekit / orekit-jpype | github.com/CS-SI/Orekit [18][19] | Apache-2.0 | 328 | 2026-12-11 | Java/Python | Independent cross-validation of orbits and passes | **Yes** |
| Skyfield / sgp4 | [26][27] | MIT | 1,827 / 487 | 2026-09 / 2026-11 | Python | TLE import, pass cross-check | **Yes** |
| tudatpy | github.com/tudat-team/tudatpy [30] | BSD-3-Clause | 106 | 2026-12-21 | C++/Python | Cross-validation engine | **Yes** |
| GMAT | github.com/nasa/GMAT [3] | Apache-2.0 | 168 | 2026-11-10 | C++ | Validation reference scenarios; GMAT-script import (later) | **Yes** |
| gmatpyplus | github.com/weasdown/gmatpyplus [9] | MIT | 25 | 2026-10-14 | Python | GMAT cross-checks | **Yes** |
| JSatOrb | gitlab.isae-supaero.fr/nanostar/jsatorb [55][56] | MIT (per paper; repo **unverified**) | n/a | unverified | Angular + Cesium + Orekit | UI layout for a satellite / ground station / link builder | **Probably**; verify the LICENSE file |
| orbit-mapper | github.com/santiagohenn/orbit-mapper [61] | MIT | 1 | 2026-04-22 | Node + Cesium | Access-interval UI | **Yes** |
| SODA | github.com/messy-snail/SODA [83] | MIT | 9 | 2026-10-20 | TypeScript | Swath and pass UI ideas | **Yes** |
| OpenSpace | github.com/OpenSpace/OpenSpace [76] | MIT (GitHub shows NOASSERTION; LICENSE.md is MIT text) | 1,351 | 2026-12-21 | C++ | Assets, ideas | **Yes** (check THIRD_PARTY_LICENSES) |
| Elodin | github.com/elodin-sys/elodin [89] | Apache-2.0 / MIT dual (per LICENSE files) | 556 | 2026-12-18 | Rust | Telemetry and plot-viewer ideas | **Yes** |
| ANISE | github.com/nyx-space/anise [29] | **MPL-2.0 (weak copyleft)** | 301 | 2026-12-21 | Rust/Python | Fast frames and ephemeris | **Yes if used unmodified**; any edited ANISE files must stay MPL-2.0 |
| lox / pykep | [85][91] | **MPL-2.0** | 391 / 438 | 2026-12 | Rust / C++ | Libraries | **Yes if unmodified** (same MPL rule) |
| **KeepTrack** | github.com/thkruz/keeptrack.space [14] | **AGPL-3.0** ⚠ | 1,651 | 2026-12-21 | TypeScript | Nothing to copy | **NO** |
| **ootk** | github.com/thkruz/ootk [17] | **AGPL-3.0** ⚠ | 85 | 2026-12-21 | TypeScript | Nothing to copy | **NO** |
| **Nyx** | github.com/nyx-space/nyx [28] | **AGPL-3.0** ⚠ (+ revenue-gated premium) | 516 | 2026-12-16 | Rust/Python | Nothing to copy | **NO**, not even as an unmodified dependency, per its own README |
| **SatNOGS network** | gitlab.com/librespacefoundation/satnogs [33] | **AGPL-3.0** ⚠ | 61 | 2026-12-21 | Python/Django | Use its public **API/data** only, never its code | **NO** (code); data use is separate |
| **Stellarium Web Engine** | github.com/Stellarium/stellarium-web-engine [77] | **AGPL-3.0** ⚠ (+ CLA) | 676 | 2026-12-15 | C/WASM | n/a | **NO** |
| **TLEscope** | github.com/aweeri/TLEscope [86] | **AGPL-3.0** ⚠ | 173 | 2026-12-06 | C/C++ | n/a | **NO** |
| **Celestia** | github.com/CelestiaProject/Celestia [31] | **GPL-2.0** ⚠ | 2,437 | 2026-12-18 | C++ | n/a | **NO** |
| **gpredict** | github.com/csete/gpredict [87] | **GPL-2.0** ⚠ | 1,226 | 2026-12-12 | C | n/a | **NO** |
| **gr-satellites** | github.com/daniestevez/gr-satellites [48] | **GPL-3.0** ⚠ | 1,007 | 2026-12-11 | GNU Radio | n/a | **NO** |
| **satkit (egemenimre)** | github.com/egemenimre/satkit [84] | **GPL-3.0** ⚠ (LICENSE.rst) | 27 | 2026-10-02 | Python/Orekit | n/a | **NO** |
| **CubeSatSim** | github.com/alanbjohnston/CubeSatSim [88] | **GPL-3.0** ⚠ | 424 | 2026-12-18 | C | n/a | **NO** |
| **OreSat software** | github.com/oresat [32] | mostly **GPL-3.0** ⚠ | various | 2026 | C/Python | n/a | **NO** |
| **Sedaro model-exchange** | github.com/sedaro [82] | **GPL-3.0** ⚠ | 13 | 2025-02-28 | Rust | n/a | **NO** |
| **Sedaro Nano** | github.com/sedaro/recruiting [81] | **No licence (all rights reserved)** ⚠ | 6 | 2026-08-24 | Python + TS | n/a. It is a recruiting exercise, not open source | **NO** |
| **NASA 42** | github.com/ericstoneking/42 [23] | **NOSA 1.3** ⚠ (non-standard) | 474 | 2026-10-21 | C | Run as a separate cross-check or import its input files; never copy its code | **Not for copying.** Running it side by side is fine |
| **NASA NOS3** | github.com/nasa/nos3 [24] | **NOSA 1.3** ⚠ | 690 | 2026-12-09 | C/VMs | Same as 42 | **Not for copying** |
| **OpenSatKit** | github.com/OpenSatKit/OpenSatKit [47] | **None detected** ⚠ | 306 | 2024-03-25 | C | n/a | **No** until a licence is confirmed |
| STK / FreeFlyer / MATLAB / SMD / CMAT / Defiant | various | Proprietary ⚠ | n/a | n/a | n/a | Feature ideas only; never their names, logos, docs or screenshots | **NO** |
| ansys/pystk | github.com/ansys/pystk [41] | MIT | 41 | 2026-12-21 | Python | Only useful with an STK licence | Code yes, but pointless for us |

### B.5 Copyleft red flags, with practical consequences

1. **KeepTrack (AGPL-3.0) and its library ootk (AGPL-3.0).** If we forked KeepTrack, or pasted any of its code into our front end, and hosted it as a website, AGPL section 13 would require us to offer **every user the complete corresponding source of the whole combined program, server code included, under AGPL-3.0** [93]. That cannot coexist with an MIT/Apache/ISC licence: the whole project would become AGPL. Companies that ban AGPL (many do) could not adopt it, and trademark rules forbid "KeepTrack" in our name [14]. **Use it as inspiration only; write our own code.**
2. **Nyx (AGPL-3.0).** Its own README says even depending on an *unmodified* Nyx forces AGPL on our software [28], and the "premium" features are banned for companies above $1M revenue without a paid licence. **Do not use it as a dependency.** Its sister library ANISE is MPL-2.0 and fine to use unmodified.
3. **SatNOGS, Stellarium Web Engine, TLEscope (all AGPL-3.0).** Same consequence as KeepTrack. Calling SatNOGS's *public API* for data is a different matter from copying its code, but check its data terms before relying on it.
4. **GPL-2.0/3.0 projects** (Celestia, gpredict, gr-satellites, satkit, CubeSatSim, OreSat software, Sedaro model-exchange): copying code would force GPL on anything we *distribute*, including a desktop or offline version. Plain GPL does not trigger on hosted websites, but it would contaminate any downloadable build. **Avoid.**
5. **NOSA 1.3 (NASA 42, NOS3).** OSI-approved but FSF-non-free and GPL-incompatible, with change-documentation duties and a US-Government third-party-beneficiary clause [93]. Running 42 *as a separate program* to cross-check results is fine. Copying its source into ours would bring NOSA terms in. **Important nuance for PULSE-A:** they already use 42 [49], so an "import your 42 input files" or "compare against 42" feature would be valuable, provided we write the parser ourselves.
6. **No-licence code (Sedaro Nano, many student repos such as `can-my-cubesat-survive`, and OpenSatKit as GitHub sees it):** legally "look but don't copy".
7. **Weak copyleft (MPL-2.0: ANISE, lox, pykep):** safe as unmodified dependencies. If we patch one of their files, we must publish that file under MPL-2.0 [94].

---

## The gap in the market

| Need (from the brief) | GMAT | 42 | KeepTrack | MATLAB | STK (paid) | SMD / CMAT / Defiant | **Our tool** |
|---|---|---|---|---|---|---|---|
| Free for students *and* small teams after graduation | ✔ | ✔ | ✔ | ✘ | ✘ | Freemium (quota) | ✔ |
| Open source (auditable) | ✔ | ✔ (NOSA) | ✔ (AGPL) | ✘ | ✘ | ✘ | ✔ (permissive) |
| Runs in a browser, no install | ✘ | ✘ | ✔ | Partial (Online) | ✘ (Cloud ended) | ✔ | ✔ |
| No-code scenario builder | Partial | ✘ | n/a | ✘ | ✔ | ✔ | ✔ |
| Attitude modes + power + battery in one run | ✘ | Attitude only | ✘ | DIY | ✔ (add-ons) | ✔ (SMD) | ✔ (Basilisk) |
| Monte Carlo with "how often does it fail" | Script | ✘ | ✘ | DIY | Add-on | ✘ | ✔ |
| Published validation evidence | ✔ | ✔ | n/a | ✔ | ✔ | Claims only | ✔ (Basilisk test suite) |
| Save / share / compare scenarios | Files | Files | URL views | Files | Files | Accounts | ✔ |

**Bottom line:** the only tools that combine browser + no-code + power/battery + attitude are the new **closed, freemium** startups (SMD, CMAT, Defiant). The open tools are either powerful desktop engines without a friendly UI (GMAT, 42, Basilisk, Orekit) or polished browser trackers without spacecraft design (KeepTrack, satvis). **Nobody offers an open-source, browser-based, Basilisk-backed mission simulator, and no one appears to have publicly claimed the "free STK replacement" niche.**

---

## Sources

1. AVSLab/basilisk (GitHub, ISC, v2.12.2): https://github.com/AVSLab/basilisk
2. bsk on PyPI: https://pypi.org/project/bsk/
3. nasa/GMAT (GitHub, Apache-2.0): https://github.com/nasa/GMAT
4. GMAT R2026a release: https://github.com/nasa/GMAT/releases/tag/R2026a
5. GMAT R2026a announcement (SourceForge): https://sourceforge.net/p/gmat/news/2026/04/announcing-gmat-r2026a-release/
6. Goddard ETD GMAT capability page (funding-lapse banner): https://etd.gsfc.nasa.gov/capabilities/capabilities-listing/general-mission-analysis-tool-gmat/
7. Planetary Society, FY2026 NASA budget outcome: https://www.planetary.org/articles/advocacy-success-fy2026-nasa-budget
8. Wikipedia, Budget of NASA (FY2027 request): https://en.wikipedia.org/wiki/Budget_of_NASA
9. weasdown/gmatpyplus: https://github.com/weasdown/gmatpyplus
10. dcajacob/gmatpy: https://github.com/dcajacob/gmatpy
11. a.i. solutions, University Students: https://ai-solutions.com/university-students/
12. FreeFlyer University Guide, Installing FreeFlyer: https://ai-solutions.com/_freeflyeruniversityguide/installing_freeflyer.htm
13. FreeFlyer Licensing Options: https://ai-solutions.com/_help_Files/licensing_options.htm
14. thkruz/keeptrack.space (GitHub README, licence and trademarks): https://github.com/thkruz/keeptrack.space
15. KeepTrack LICENSE (AGPL-3.0): https://github.com/thkruz/keeptrack.space/blob/main/LICENSE
16. Snyk, keeptrack.space npm licence history: https://security.snyk.io/package/npm/keeptrack.space
17. thkruz/ootk (AGPL-3.0): https://github.com/thkruz/ootk
18. CS-SI/Orekit (Apache-2.0): https://github.com/CS-SI/Orekit
19. orekit-jpype on PyPI: https://pypi.org/project/orekit-jpype/
20. poliastro/poliastro (archived): https://github.com/poliastro/poliastro
21. pleiszenburg/hapsira: https://github.com/pleiszenburg/hapsira
22. boinor/boinor: https://github.com/boinor/boinor
23. ericstoneking/42 (License folder: NASA Open Source Software Agreement): https://github.com/ericstoneking/42
24. nasa/nos3 (LICENSE: NOSA 1.3): https://github.com/nasa/nos3
25. NOS3: the STF-1 CubeSat case study (arXiv): https://arxiv.org/abs/1901.07583
26. skyfielders/python-skyfield: https://github.com/skyfielders/python-skyfield
27. brandon-rhodes/python-sgp4: https://github.com/brandon-rhodes/python-sgp4
28. nyx-space/nyx (AGPL-3.0 and premium licence terms): https://github.com/nyx-space/nyx
29. nyx-space/anise (MPL-2.0): https://github.com/nyx-space/anise
30. tudat-team/tudatpy (BSD-3-Clause): https://github.com/tudat-team/tudatpy
31. CelestiaProject/Celestia (GPL-2.0): https://github.com/CelestiaProject/Celestia
32. OreSat GitHub organisation: https://github.com/oresat
33. SatNOGS network (AGPL-3.0 LICENSE): https://gitlab.com/librespacefoundation/satnogs/satnogs-network
34. shashwatak/satellite-js (MIT): https://github.com/shashwatak/satellite-js
35. CesiumGS/cesium (Apache-2.0): https://github.com/CesiumGS/cesium
36. Cesium Sandcastle (CZML gallery): https://sandcastle.cesium.com/
37. AGI, STK Cloud discontinued: https://www.agi.com/stk-cloud-discontinued
38. LSAS TEC, "Free STK Options" (reseller FAQ; now login-walled, seen via search snippet): https://lsas-tec.freshdesk.com/support/solutions/articles/150000140879-free-stk-options
39. Ansys Learning Forum, STK free trial question: https://innovationspace.ansys.com/forum/forums/topic/downloading-stk-free-trial-question/
40. Ansys Student versions: https://ansys.synopsys.com/academic/students
41. ansys/pystk: https://github.com/ansys/pystk
42. MathWorks, satelliteScenario: https://www.mathworks.com/help/aerotbx/ug/satellitescenario.html
43. MathWorks, Satellite Mission Analysis: https://www.mathworks.com/help/aerotbx/satellite-mission-analysis.html
44. Valispace, KTH MIST student satellite story: https://www.valispace.com/how-engineering-students-at-kth-keep-track-of-their-satellite-design-data/
45. Valispace pricing: https://www.valispace.com/pricing/
46. nasa/cFS (Apache-2.0): https://github.com/nasa/cFS
47. OpenSatKit/OpenSatKit: https://github.com/OpenSatKit/OpenSatKit
48. daniestevez/gr-satellites (GPL-3.0): https://github.com/daniestevez/gr-satellites
49. "Development of an Open-Source Spacecraft Bus for the PULSE-A CubeSat" (arXiv 2506.20014): https://arxiv.org/abs/2506.20014
50. "PULSE-A Mission Overview: Optical Communications for Undergraduate Students" (arXiv 2507.05684): https://arxiv.org/html/2507.05684v1
51. Univ. of Hawaii, "Software Lab for Power Systems" (STK power lab): https://pressbooks-dev.oer.hawaii.edu/epet302/chapter/software-lab-for-power-systems/
52. PW-Sat2 Mission Analysis CDR: https://pw-sat.pl/wp-content/uploads/2014/07/PW-Sat2-C-00.01-MA-CDR.pdf
53. Etchells et al., SmallSat 2019 SSC19-WP1-16 (MATLAB/GMAT power tool): https://digitalcommons.usu.edu/cgi/viewcontent.cgi?article=4336&context=smallsat
54. NASA S3VI, Space Mission Design Tools: https://www.nasa.gov/smallsat-institute/space-mission-design-tools/
55. JSatOrb paper, ICATT 2018: https://indico.esa.int/event/224/papers/4080/files/211-paper.pdf
56. JSatOrb GitLab (ISAE-SUPAERO): https://gitlab.isae-supaero.fr/nanostar/jsatorb
57. Space Mission Designer, home and "SMD vs STK" post: https://spacemissiondesigner.com/ and https://spacemissiondesigner.com/blog/smd-vs-stk-comparison/
58. Defiant Smallsat: https://defiantsmallsat.com/
59. CubeSat Mission Analysis Tool (CMAT): https://cubesatmission.com/
60. Awale & Bidari, "Satellite Visualization in Web Browsers" (Theseus thesis): https://www.theseus.fi/bitstream/10024/344839/2/Satellite_Visualization_Thesis.pdf
61. santiagohenn/orbit-mapper: https://github.com/santiagohenn/orbit-mapper
62. recepsuluker/basilisk-mcp (ISC; dashboard and Orbit Review): https://github.com/recepsuluker/basilisk-mcp
63. Cp557/basilisk-tools: https://github.com/Cp557/basilisk-tools
64. abruan-aerospace/basilisk-docker: https://github.com/abruan-aerospace/basilisk-docker
65. "Basilisk and Docker for Reproducible GN&C Simulation" (arXiv 2605.12443): https://arxiv.org/html/2605.12443v1
66. DISCOWER/bsk-ros2-bridge: https://github.com/DISCOWER/bsk-ros2-bridge
67. ephraim71/basilisk-rs: https://github.com/ephraim71/basilisk-rs
68. AVSLab/bsk_rl: https://github.com/AVSLab/bsk_rl
69. AVSLab/vizard (ISC Unity project) and fork list: https://github.com/AVSLab/vizard
70. Vizard download page (Basilisk docs): https://avslab.github.io/basilisk/Vizard/VizardDownload.html
71. Wood et al., "Flexible Basilisk Astrodynamics Visualization" (AAS 18-093): https://hanspeterschaub.info/Papers/Wood2018.pdf
72. Flowm/satvis (MIT): https://github.com/Flowm/satvis
73. AnalyticalGraphicsInc/czml-writer (Apache-2.0): https://github.com/AnalyticalGraphicsInc/czml-writer
74. Stoops-ML/czml3 (PyPI 4.0.0): https://github.com/Stoops-ML/czml3
75. jeyoder/StuffInSpace: https://github.com/jeyoder/StuffInSpace
76. OpenSpace/OpenSpace (MIT LICENSE.md): https://github.com/OpenSpace/OpenSpace
77. Stellarium/stellarium-web-engine (LICENSE-AGPL-3.0.txt): https://github.com/Stellarium/stellarium-web-engine
78. open-space-collective/open-space-toolkit (Loft Orbital): https://github.com/open-space-collective/open-space-toolkit
79. open-space-collective/open-space-toolkit-astrodynamics: https://github.com/open-space-collective/open-space-toolkit-astrodynamics
80. open-space-collective/satellite-visualizer: https://github.com/open-space-collective/satellite-visualizer
81. sedaro/recruiting ("Sedaro Nano", no licence): https://github.com/sedaro/recruiting
82. Sedaro GitHub organisation (model-exchange GPL-3.0, SAFE Apache-2.0): https://github.com/sedaro
83. messy-snail/SODA: https://github.com/messy-snail/SODA
84. egemenimre/satkit (GPL-3.0 LICENSE.rst): https://github.com/egemenimre/satkit
85. lox-space/lox (MPL-2.0): https://github.com/lox-space/lox
86. aweeri/TLEscope (AGPL-3.0): https://github.com/aweeri/TLEscope
87. csete/gpredict (GPL-2.0): https://github.com/csete/gpredict
88. alanbjohnston/CubeSatSim (GPL-3.0): https://github.com/alanbjohnston/CubeSatSim
89. elodin-sys/elodin and Show HN thread: https://github.com/elodin-sys/elodin and https://news.ycombinator.com/item?id=39622006
90. ExoSpaceLabs/world-sat-monitor: https://github.com/ExoSpaceLabs/world-sat-monitor
91. esa/pykep (MPL-2.0): https://github.com/esa/pykep
92. Orbital Index, awesome-space list: https://github.com/orbitalindex/awesome-space
93. GNU AGPL-3.0 text, and FSF licence list (NOSA entry): https://www.gnu.org/licenses/agpl-3.0.html and https://www.gnu.org/licenses/license-list.html#NASA ; OSI NOSA 1.3: https://opensource.org/license/nasa1-3-php
94. Mozilla MPL-2.0 FAQ: https://www.mozilla.org/en-US/MPL/2.0/FAQ/
95. Nyx pricing / AGPL FAQ: https://nyxspace.com/pricing/
96. Hacker News Algolia search API (used for HN searches): https://hn.algolia.com/api
97. AlternativeTo, Systems Tool Kit alternatives: https://alternativeto.net/software/systems-tool-kit/

### Unverified items (to re-check before relying on them)
- Whether the free base STK really ended after v12.2 (single secondary source [38]).
- JSatOrb's current licence file and last activity (GitLab unreachable during research).
- Whether Vizard can be built for Unity WebGL (browser).
- GMAT's budget exposure under the FY2027 request.
- Stuff in Space's licence (no LICENSE file in the repo; MIT per KeepTrack's README).
- OpenSatKit's licence (none detected by GitHub).
- Valispace's current free/student terms and corporate ownership.
- Cesium ion free-tier terms for a hosted, public, non-commercial app.
- The FreeFlyer student licence duration and limits (third-party guide, not the official page).
- Whether a SmartSat CRC (Australia) technical report on multi-spacecraft simulation and visualisation (https://smartsatcrc.lbcdn.io/uploads/FINAL_Technical-Report-9-Assessing-and-Enhancing-Multi-spacecraft-MIssion-Simulation-and-Visualisation.pdf) covers Basilisk front ends. The PDF could not be text-extracted in this session.

---

## Addendum (added by the lead researcher during synthesis, 21 Dec 2026)

Two Basilisk front ends turned up in the Basilisk research (01) but were missing from Part B above. Both were checked with `gh` on 21 Dec 2026:

- **basilisk-SpaceMissionStudio** (github.com/0h3xn4/basilisk-SpaceMissionStudio). **This is the closest prior art found anywhere.**
  - **What it is:** a desktop app (Windows and Linux only, no macOS) built on Basilisk from PyPI. The README says Claude, through Claude Code, wrote its code, tests and docs.
  - **Features:** a no-code form scenario editor plus JSON scenarios and 48 templates; orbits, manoeuvres, attitude, power/link/data, budgets, lifetime, 3D model, thermal, operations planning, Monte Carlo, results, run comparison, CCSDS OPM/OMM/OEM and TLE, flight-software export, a command line and a Python API.
  - **Activity:** version 2.30.0, released 19 Dec 2026. The repo was created 21 Sep 2026 and has 1 star.
  - **Licence: EUPL-1.2 (copyleft) for the app from the release after 2.6.0.** Releases 1.0.0 to 2.6.0 (2.6.0 released 10 Nov 2026) stay under ISC. GitHub's licence badge shows ISC because the root LICENSE file is Basilisk's.
  - **EUPL consequences:** EUPL-1.2 counts making the software available over a network as distribution, so a hosted fork must publish its source. Its compatibility clause also allows relicensing combined works under GPL, AGPL, MPL and others. In practice, treat versions after 2.6.0 like AGPL for a permissive project. The ISC-era 2.6.0 snapshot is legally reusable if its notices are kept.
- **BSK-Cloud** (github.com/Accommodus/BSK-Cloud, "Spacecraft Simulation as a Service", created 4 Dec 2026, 0 stars).
  - **Stack:** FastAPI, RabbitMQ, Postgres and child-process Basilisk workers.
  - **Licence:** none. **No licence file means it cannot be reused.** It is a useful architectural precedent only.
