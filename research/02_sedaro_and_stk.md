# 02 — The commercial incumbents: STK, Sedaro, and comparable products

*Research date: 21 December 2026. Written for a non-technical founder. Every important claim has a numbered source [n]; full URLs are listed at the bottom. Anything I could not confirm from a primary source is marked **unverified**.*

---

## TL;DR (read this if nothing else)

1. **Free STK was real, it was generous, and it ended in 2021.** From 1997 [1] until version 12.2 (released 12 April 2021 [6]), AGI gave away a permanently licensed base version of STK [2]. It could model satellites, aircraft and ground sites, propagate orbits with two-body, J2, J4 and SGP4 (the TLE propagator), compute "access" (when a satellite can see a ground station), make reports and graphs, and show everything on a time-animated 3D globe and 2D map [3]. Starting with **STK 12.3 (20 October 2021)** [6], the free base was dropped. Licensing moved to Ansys's licensing system, and the product was repackaged into paid bundles (Pro, Premium Air, Premium Space, Enterprise; the four-bundle line-up was in place by 12.4 in February 2022) [4][5][7][19]. I found **no official public announcement** of the change. The best explicit statement comes from a reseller, LSAS Tec: the free base "was discontinued after STK Version 12.2", when Ansys introduced bundles that "lowered the cost of modules but eliminated the free base model" [5]. AGI's own FAQs confirm the split ("STK 12.2 and lower" could run "most add-on modules ... with the free version"; 12.3+ is Pro/Premium only) [4].
2. **Why it ended:** the timing lines up with Ansys buying AGI. The deal was announced on 26 October 2020 and completed on 1 December 2020 for $700M [13][14]. The first release without the free base was also the first to move fully to "Ansys Common Licensing" [5]. Neither company gave a public reason (**unverified**). Ansys is now itself owned by Synopsys (deal completed 17 July 2025) [15].
3. **What replaced it:** nothing equivalent. What remains:
   - **STK Viewer** is free but read-only: it can open shared scenarios, but can't build or compute anything [5].
   - **14-day evaluation licences** and **14-day licences for the certification courses** [5][32].
   - **Ansys Academic Partner Program** licences. These are one-year, institution-only, "For Unfunded Educational Use" STK Enterprise bundles (5/25/50 seats). Students cannot get them directly: "AGI does not give out licenses directly to students" [8][9][10].
   - **STK Cloud** was the only way to run STK in a browser or on a Mac. It was itself **discontinued on 31 December 2025** (paid access ended 1 March 2026) [11][12].
4. **Price:** STK has no public list price; it's "contact sales" [16][29]. The only public figures are:
   - A rival vendor says STK Pro/Premium seats cost "tens of thousands of dollars per seat per year" [29].
   - A 2011 forum post claimed a full toolset with Astrogator and ODTK "will exceed $200K for one seat" [28].
   
   Both are **unverified and dated**. Small student teams can realistically get STK only through a university that pays for an Ansys academic site licence (e.g. UCI's CubeSat team has a team-restricted licence [35]; MIT's satellite team downloads STK Pro over the campus network [34]).
5. **STK's big gaps for CubeSat teams:**
   - STK Desktop is **Windows-only** [12].
   - It has **no built-in battery model**. Students export solar-panel power to Excel/MATLAB to work out battery state of charge [23][R1]. Full power/attitude subsystem simulation needs the paid **STK SOLIS** add-on [22].
   - Even in the old free version, the solar-panel power tool and lighting constraints were **Pro (paid) features** [3][23].
6. **Sedaro** started as a browser-based spacecraft digital-twin tool ("Sedaro Satellite": power, thermal, attitude, CesiumJS 3D playback) [42]. By 2026 it has pivoted to **national-security "mission engineering"**: customers are the Space Force, SDA, AFRL and the intelligence community, plus a $45M STRATFI award in September 2026 [40][44]. **It has no public pricing and no free, academic or student tier**; pricing is "provided upon request", with "unlimited authorized users" per licence [41][51]. Its open-source pieces are:
   - Python client (`sedaro` on PyPI), **GPLv3** [48]
   - `model-exchange`, **GPL-3.0** [49]
   - `safe` autonomy framework, **Apache-2.0** [49]
   - "Sedaro Nano", a recruiting take-home mock-up, **no licence file**, so it is not legally forkable [50]
   
   **There is no open-source Sedaro simulation engine.**
7. **The free, CubeSat-focused niche STK left behind is real, but it is not empty in 2026.** Several closed-source browser tools now target it, among them **Space Mission Designer** (Orekit-based, free tier plus $25/month Pro, has a battery state-of-charge model) [29][63] and **Defiant Smallsat** [64]. FreeFlyer is free for students with a .edu email [54]. **Our angle should be what none of them offer together:** fully open source, Basilisk's validated physics, Monte Carlo, and a coupled attitude–power–battery simulation.
8. **Names to avoid:** "STK", "Systems Tool Kit", "Satellite Tool Kit", "Analytical Graphics", "AGI", "Ansys", and "Sedaro"/"Sedaro Satellite" (the last is USPTO Reg. No. 6,593,222 [52]). Also avoid anything confusingly similar, e.g. "OpenSTK" or "FreeSTK".

---

## 1. STK (Systems Tool Kit) — the product today

### 1.1 Ownership and history

| Date | Event | Source |
|---|---|---|
| 1989 | Analytical Graphics, Inc. (AGI) founded by ex-GE Aerospace engineers to build "Satellite Tool Kit" | [38] |
| 1997 | AGI releases a **free** version of STK ("a bold and risky move", says the CEO) | [1] |
| 2011 | AGI starts the CesiumJS project internally (the 3D web globe we'll probably use) | [58b] |
| 2012 | 3D graphics added to the free version | [1] |
| July 2019 | Cesium spun out of AGI as an independent company | [58b] |
| 2020 (v12.1) | Renamed "Satellite Tool Kit" → "Systems Tool Kit" | [38] |
| 26 Oct 2020 | Ansys agrees to buy AGI for $700M | [13] |
| 1 Dec 2020 | Acquisition completed; "AGI" now means "Ansys Government Initiatives" | [14][39] |
| 12 Apr 2021 | **STK 12.2: last version with the free base** | [6][4][5] |
| 20 Oct 2021 | STK 12.3: first version without the free base; moves to Ansys licensing | [6][5] |
| 14 Feb 2022 | STK 12.4: licensing "simplified" into four bundles: Pro, Premium (Air), Premium (Space), Enterprise | [6][7] |
| 9 Jul 2024 | STK offered on AWS Marketplace (bring-your-own-licence; a Viewer edition is billed hourly) | [27] |
| 17 Jul 2025 | **Synopsys completes acquisition of Ansys** (≈$35B); STK stays with Ansys/Synopsys | [15][39] |
| 31 Dec 2025 | STK Cloud (browser STK) discontinued; paid access ended 1 Mar 2026 | [11] |
| 5 Mar 2026 | STK 13.1 released (current) | [6] |

### 1.2 What STK does (features)

STK is the industry-standard desktop tool for "digital mission engineering." Per Ansys's product page [16] and AGI help [19], it offers:

- **Orbit propagation** at three fidelity levels [19]:
  - *Analytic (fast, low fidelity):* Two-Body, J2, J4, SGP4 (for TLEs), 11-Parameter, GPS almanac
  - *Semi-analytic:* LOP (long-term orbit propagator)
  - *Numerical (high fidelity):* HPOP (High-Precision Orbit Propagator) and Astrogator (manoeuvre and trajectory design)
  
  "Available propagators depend on the STK capabilities for which you are licensed" [19]. A reseller says HPOP and Astrogator need STK Premium (Space) [18] (third-party claim).
- **Access and coverage:** when object A can see object B under constraints such as elevation, range and lighting; coverage over areas and grids [3][16].
- **Attitude:** standard profiles such as nadir alignment, plus "Aligned and Constrained" and "Fixed in Axes" [3]. Detailed attitude-control simulation (reaction wheels, magnetorquers, controllers) lives in the separate **STK SOLIS** add-on [22][70].
- **Power:** the **Solar Panel tool** computes panel power from geometry and sunlight [20]. **STK has no built-in battery model.** Battery state of charge needs SOLIS [22] or a spreadsheet/MATLAB workaround [23][R1].
- **SEET (Space Environment and Effects Tool):** radiation, particles, debris, and a simple thermal balance. **It is not a power/battery model** [21].
- **Communications and RF link budgets, radar, EO/IR sensors, conjunction analysis** [16].
- **Visualisation:** its own time-dynamic 3D globe and 2D map, a timeline view, and glTF models [3]. Scenarios can be exported to Cesium [1].
- **Automation APIs:**
  - "Connect" (command strings) and the "Object Model" [16][3]
  - A modern Python API, **PySTK (`ansys-stk`)**: MIT-licensed, v0.4.0 released 21 Dec 2026, Python ≥3.11. It still needs a licensed STK Desktop or STK Engine to run [25][26].
  - MATLAB is also supported [16].
  - Embedding STK in another application requires the separately licensed **STK Engine** [16][38].
- **Platforms:**
  - **STK Desktop is Windows-only** ("STK Desktop is only supported on Windows operating systems"). AGI's suggested Mac workarounds were Parallels/CrossOver or STK Cloud [12], and STK Cloud is now gone [11].
  - STK Engine (no GUI) runs on Linux [26][39].

### 1.3 Product tiers (STK 12.4 onward)

Each tier includes the one below it [7][17]:

| Tier | What it adds (simplified) |
|---|---|
| **STK Pro** | Core modelling, 2D/3D visualisation, access, sensors, comms/radar basics, analysis tools. Parallel computing capped at 8 cores [7][17] |
| **STK Premium (Space)** | Astrogator (trajectory design), SatPro (incl. HPOP/LOP), space environment, conjunction analysis [7][17] |
| **STK Premium (Air)** | Aviator aircraft/missile performance [7][17] |
| **STK Enterprise** | Everything, plus Test & Evaluation Tool Kit, Behavior Execution Engine (SysML/Cameo), Geospatial Content Server [7][17] |
| Separately sold | STK Engine (embedding), ODTK (orbit determination), STK SOLIS (requires Premium Space [4]), Scheduler, MTK, RF Channel Modeler [4][16][65] |

### 1.4 Pricing

- **No public price list.** Ansys and AGI say "contact sales" or "custom quote" [16]. A rival vendor confirms Ansys "does not list public prices for STK on its website" [29].
- **Public estimates (all unverified):**
  - "Commercial and government seats of STK Pro and STK Premium typically cost in the tens of thousands of dollars per seat per year." This is from Space Mission Designer, a competitor, so it may be biased [29].
  - "A full-up toolset with astrogator and odtk will exceed $200K for one seat." This is a NASASpaceflight forum user in 2011, seen via search excerpt only [28].
- **Government buying:** STK is sold via Ansys's GSA Schedule (GS-35F-056DA). One example is a 2025 Space Development Agency sole-source notice for STK licences [30]. NASA has an agency-wide enterprise agreement (80NSSC21A0003, Dec 2020–Nov 2025) whose information sheet points to a price list that isn't public [31].
- **AWS Marketplace:** the full STK listing is "bring your own licence". Only STK Viewer is billed hourly [27][69].

### 1.5 Education programme (what replaced free STK for students)

- **Ansys Academic Partner Program** (formerly AGI's "Educational Alliance Program"):
  - **Schools** apply, not students. A faculty member submits course outlines, and use must be "strictly as an educational tool in a structured academic environment" [8].
  - Licences are **STK Enterprise**, last **one year**, and display a "For Unfunded Educational Use" banner. They come in 5/25/50 concurrent-seat bundles priced "for academic budgets"; actual prices are **not public** [8][9].
  - Students must go through their professor or Ansys Support Coordinator: "AGI does not give out licenses directly to students" [10].
  - Since the 2022–23 school year, these licences require STK 12.4+ ("If you were running STK 12.2 or lower in the past, you will need to upgrade") [8].
- **Free certification licences:** registering for the STK Level 1 certification gives a **14-day** demo licence; the exam is free (US/Canada) [32][5].
- **14-day STK Enterprise evaluation:** once only, on request [5].
- **Ansys Student** (the free Ansys download) covers Workbench/mechanical/CFD tools, **not STK** [R2].
- One 2026 education website claims STK still has "a free Level 1 license — no school email required, no time limit" [36]. **This contradicts AGI's own documentation (14 days)** and looks wrong; treat it as unreliable.

---

## 2. Free STK — exactly what it was, and how it ended

### 2.1 What the free version included

The best primary source is AGI's own **June 2019 STK data sheet**, which marks Pro-only features in italics [3]. Everything *not* italicised was in the free version. I also cross-checked a University of Hawaiʻi CubeSat course, which lists "STK Basic/Free – Orbit Reporting" versus "STK Pro – Solar Panel Reporting" [23], and AGI's 2017 blog [1].

**Included free (permanent licence after account validation; first 7 days provisional [2]):**

| Area | Free STK (≤ v12.2) |
|---|---|
| Objects | Satellites, aircraft, ships, ground vehicles, launch vehicles, missiles; facilities, targets, area/line targets [3] |
| Orbit propagators | **Two-body, J2, J4, SGP4 (TLEs)**, ballistic, great-arc, SPICE, external ephemeris files [3]. *(GPS and 11-Parameter were Pro.)* HPOP/LOP/Astrogator were always separate paid modules (**unverified** for pre-2021 packaging, but consistent with [4][19]) |
| Satellite databases | Import standard objects (thousands of satellites, ground station networks) from AGI's online/local databases [3] |
| Attitude | Basic profiles: nadir alignment with velocity constraint, velocity alignment, etc. *("Fixed in Axes" and "Aligned and Constrained" were Pro)* [3] |
| Access | **Access tool** (when one object can see another) with basic constraints: altitude, azimuth, elevation, line of sight, field of view, range [3]. *(Lighting/sun constraints, rates and terrain masks were Pro)* |
| Sensors | Basic sensor pointing and az-el masks; *sensor shape types were Pro* [3] |
| Reports & graphs | Reports and graphs from STK's data providers, exportable to CSV [3][23] |
| Visualisation | **Time-dynamic 3D globe and 2D map**, timeline view, 3D model database (glTF/COLLADA), streaming terrain and imagery, KML/shapefile import and export [3][1] |
| Tools | Walker-constellation generator, swath, import/export of ephemeris and attitude, VDF export for the free Viewer, Calculation and Vector Geometry tools [3] |
| Automation | Connect and Object Model APIs, Analysis Workbench, UI plug-ins listed as non-Pro [3]. *Wikipedia says controlling STK from outside or embedding it required the Integration module [38]; treat external scripting as possibly paid (**unverified**)* |
| Add-on modules | On ≤12.2, "you can run most add-on modules directly with the free version of STK", with exceptions such as EOIR, which needed Pro [4] |

**Not in free STK (Pro or modules):** the Solar Panel power tool [23], lighting/sun-exclusion constraints, terrain-based analysis, deck access, area and obscuration tools [3], HPOP/Astrogator [19], comms link budgets (Comm module, **unverified**), coverage grids (Coverage module, **unverified**), and SOLIS subsystem simulation [22].

**In plain English:** free STK let a student put a CubeSat in orbit from a TLE or orbital elements, add ground stations, find every pass, plot latitude, longitude, altitude and range, and watch it all in 3D. It **did not** compute solar power, battery charge, or proper attitude control. Those were the paid layers, which is exactly where our Basilisk-based tool can be *better* than free STK ever was.

### 2.2 When and how it ended

- **Last free version:** STK 12.2, released 12 April 2021 [6]. AGI's own FAQ talks about the free version only in the past tense, "STK 12.2 and lower" [4].
- **First paid-only version:** STK 12.3, released 20 October 2021 [6]. "Starting with version 12.3, STK transitioned to using the Ansys Common Licensing" [5]. The academic FAQ says anyone "running STK 12.2 or lower in the past ... will need to upgrade" [8].
- **Announcement wording:** **I could not find any AGI or Ansys press release, blog post or release note announcing the end of free STK.** The STK 12.2 "Important Announcements" page mentions only licence-server upgrades [R3]. The clearest wording is from reseller LSAS Tec: *"the base STK model was provided at no cost with the modules sold separately as add-ons. This was discontinued after STK Version 12.2, when the ANSYS released new STK bundling packages that ultimately lowered the cost of modules but eliminated the free base model for later STK versions"* [5]. (Quoted from search-engine excerpts; the page itself sits behind a login when fetched directly. Dated November 2024 per the excerpt.)
- **Reason:** no official reason is published (**unverified**). The circumstantial evidence points to the Ansys acquisition: the change came in the first full release cycle after the deal closed in December 2020 [14], it coincided with the move to Ansys licensing [5], and the products were repackaged into bundles four months later [7].
- **Replacement:** none equivalent; see §1.5. **STK Viewer** remains free but "read-only ... users will not be able to make changes to the scenario, compute new analysis, or generate new reports" [5].
- **Archived copies:** web.archive.org was not reachable from my research tools. If the founder wants the original "Get STK Free" page wording, it is worth checking archived snapshots of `agi.com/products/stk` and `licensing.agi.com/stk/` from 2019–2021 by hand. (The licensing URL now redirects to AGI's contact page.)

---

## 3. What users miss and complain about

**Research caveat:** Reddit (r/aerospace, r/AerospaceEngineering, r/cubesat) **blocks automated access from my tools**, and the Ansys forum pages render only in a browser. So I could collect only a few verbatim user quotes. A human should spend 30 minutes searching Reddit for "STK free", "STK alternative" and "STK license" to gather more quotes. Below is what I could verify.

### Complaints (with evidence)

| Theme | Evidence |
|---|---|
| **Free version gone; students now need an institution** | AGI: "AGI does not give out licenses directly to students" [10]. A student on the Ansys forum, Feb 2026: *"Does anyone know how to download STK for free as a student?"*; the only reply pointed to AGI support for trial access [33]. UCI: *"The UCI CubeSAT team has acquired special licensing ... This license is limited to the CubeSAT team"* [35] |
| **Cost / opaque pricing** | No public prices [16][29]; competitor estimate of "tens of thousands of dollars per seat per year" [29]; 2011 forum: full toolset "will exceed $200K for one seat" [28] |
| **Windows-only; Mac users stuck** | MIT Satellite Team's wiki page is literally titled *"Ansys STK (Windows Only)"* [34]. AGI: "STK Desktop is only supported on Windows" [12]. STK Cloud, the browser and Mac route, was killed on 31 Dec 2025 [11] |
| **Licence hassle** | Licence files tied to machines and licence servers. UCI's process requires collecting each student's hostname and university ID for the licence-server options file [35]. Ansys forum threads titled "A current STK license could not be found" (multiple) [R4]. One-year academic licences that must be renewed and need version upgrades [8] |
| **Short trial windows** | Evaluation and certification licences last only 14 days [5][32] |
| **Learning curve** | Embry-Riddle student: *"the first certification took me about one week to learn and consisted of an 8-hour exam at the end"* [37]. STK is a large professional tool with thousands of data providers [3] |
| **No battery / power-budget workflow** | Hawaiʻi CubeSat course: export STK reports "to a .csv file" and finish the power budget in Google Sheets/Excel [23]. A 2017 study exported STK solar-panel power into MATLAB to compute battery energy [R1] |

### What users liked (and we should copy)

- **It was free and "good enough"** for orbits, passes and 3D visuals. AGI itself credits free STK with building its user base and making it the industry standard [1].
- **Trusted, industry-standard results.** Students learn the tool employers use, and the certifications (with pin and lanyard!) are CV items [32].
- **The New Scenario wizard and satellite database:** pick a real satellite by name and have it appear on the globe in seconds [R5].
- **3D animation for presentations** and movie export [3].
- **Lots of free tutorials and training** [1][32].

**Implication for us:** students miss a *free, legitimate, cross-platform* way to do orbit, pass and 3D work, and they never had an easy power and battery workflow. A browser tool that does both, with no licence server, directly answers the top complaints.

---

## 4. Sedaro

### 4.1 Company

- **Legal entity:** Sedaro Corporation (Delaware), Arlington, Virginia. Earlier "Sedaro Technologies LLC" [43][52].
- **Leadership:** Robbie Robertson, co-founder and CEO [44].
- **Founded:** development began in **2019** with a Python physics-engine prototype; the beta launched **August 2021** [42]. One directory says it was founded in 2016 (**unverified**).
- **Size:** 28 employees per SBIR.gov [43] (**unverified**; self-reported and may be out of date).
- **Funding** (no Series A found):
  - Virginia Venture Partners bridge round, Nov 2023 [46]
  - Noblis Ventures strategic investment, Apr 2024, terms undisclosed [47]
- **Government money:**
  - 20 SBIR/STTR awards since 2020, several Phase II awards above $1.7M in 2025 [43]
  - $1.5M Space Force Orbital Prime SBIR Phase II, Aug 2023 [45]
  - **Up to $45M SpaceWERX STRATFI** for Space Force enterprise mission engineering, announced 18 Sept 2026 [44]
- **Customers shown:** AFRL, USSF, SDA, US Air Force, CDAO, Microsoft Federal, Shield AI, Noblis, Arcfield. The company says it is "actively deployed across Department of War and Intelligence Community programs" [40].

### 4.2 Product

- **Original product, "Sedaro Satellite" (2021–2023):** a cloud, browser-based **spacecraft digital twin**. It simulated power generation and storage, thermal flows and attitude control as interacting subsystem models, with shareable browser "analytics boards" combining **CesiumJS 3D playback** with time-series charts [42]. Planned delivery was multi-tenant SaaS (Q1 2023) plus dedicated enterprise instances; about 30 organisations, including JPL, used the beta [42].
- **Modelling concepts** (from the Python client docs) [48]:
  - Workspaces → projects → repositories → **branches** (Git-like version control of models)
  - **Agent Templates** (a spacecraft or ground-station design) and **Scenarios** (which agents fly, and when)
  - Models built from typed **Blocks** (components)
  - **ExternalState** blocks for co-simulation with outside software
  - Results API for downloading simulation output
  
  (I did not find Monte Carlo or "study" features in the public client README; **unverified** whether the platform offers them.)
- **2026 positioning:** "cloud-based digital engineering and simulation software" for "National Security Enterprise Integration" [40]. Three offerings:
  - **Agile Mission Engineering**
  - **Digital Test & Training**
  - **Trusted Autonomy** (including SAFE)
  
  Pitched as "CI/CD for mission engineering" that orchestrates AFSIM, Python and Sedaro-native simulations at scale [40][53]. In short, Sedaro has **moved away from the student and small-team spacecraft-design market**.

### 4.3 Pricing and free tier

- **No public pricing.** "Pricing is provided upon request based on license configuration, deployment environment, and implementation requirements." Fixed-price, "unlimited authorized users", "standardized configurations and complexity tiers" [41].
- An annual SaaS licence lets an organisation "sign up as many individuals as they would like" [51].
- **No free, academic or student tier** is mentioned anywhere on sedaro.com or in its docs [40][41]. I found no university course using Sedaro. The closest is a 2023 R&D partnership with Space Dynamics Laboratory and Draper [45].

### 4.4 Open-source components (licences matter for us)

| Repo / package | What it is | Licence | Can we reuse? |
|---|---|---|---|
| `sedaro` (PyPI), v4.19.15, 19 Mar 2026 | Python client for Sedaro's paid API. Needs an API key from Sedaro's Management Console [48] | **GPLv3** [48] | No need, and **GPL ⚠️**: don't copy its code into our project unless we choose GPL. Its GitHub repo now returns 404 (Dec 2026) |
| `sedaro/model-exchange` | Model-translation tool (SedaroML/SedaroQL), Rust [49] | **GPL-3.0** ⚠️ | Ideas only |
| `sedaro/safe` | Flight-software autonomy framework, Rust [49] | Apache-2.0 | Not relevant to v1 |
| `sedaro/recruiting` ("Sedaro Nano") | "The tiniest possible mockup of our system, used for engineering recruiting." Python/Flask backend, React/TypeScript frontend, Docker Compose, toy N-body simulation [50] | **No licence file**, so all rights reserved by default | **Do not fork.** Interesting only as a reference architecture, and it mirrors what we plan (Python simulation + React front end) |

**Answer to the brief:** "sedaro-nano" exists only as a recruiting mock-up (plus many candidates' forks). It is **not an open-source simulation engine** and has no licence.

### 4.5 What users say

I found no independent user reviews (no G2/Capterra listings, and Reddit was inaccessible). Public commentary is mostly press releases. **Gap:** ask PULSE-A and other teams directly whether anyone has used Sedaro.

---

## 5. Other commercial comparables (brief)

| Product | Owner | Relevance to us | Free/student access |
|---|---|---|---|
| **FreeFlyer** | a.i. solutions | Mature mission-analysis tool used by NASA; scripting, Monte Carlo, coverage [54][R6] | **Free for university students with a .edu email**; "some restrictions apply"; non-funded schoolwork licence limited to 2 instances [54][55]. Desktop, not browser |
| **ODTK** | Ansys | Orbit determination; outside our scope [65] | Paid, quote only |
| **CesiumJS / Cesium ion** | Cesium (owned by **Bentley Systems** since 6 Sept 2024) [58] | **CesiumJS is Apache-2.0, "free for both commercial and non-commercial use"** [57]. It's our likely 3D engine | Cesium ion "Community" plan is free (10 GB storage, 15 GB/month streaming, 1,000 imagery sessions/month), but **not** for government projects, **"funded educational research"**, or organisations with more than $50K revenue or funding [56]. ⚠️ A grant-funded CubeSat team may *not* qualify, so plan for CesiumJS with free or open imagery that doesn't depend on ion, or budget $149+/month [56] |
| **Space Mission Designer (SMD)** | unnamed team | **Closest direct competitor**: browser-based, Orekit-powered, SGP4 plus numerical propagation, access, **power with battery state of charge**, link and data budgets, 3D [63]. Doesn't mention Monte Carlo or attitude simulation [63] | Free tier "$0 forever" with compute quota; Pro **$25/month** [29]. Closed source (**unverified**; no repo found) |
| **Defiant Smallsat** | Defiant Smallsat | Browser CubeSat design: mass, power and link budgets, ADCS, thermal, orbit and passes, AI copilot [64] | Says it is free; licence and engine not stated [64] |
| **Slingshot Laboratory** | Slingshot Aerospace (bought Numerica's space division and Seradata, Aug 2022) [60] | No-code browser "orbital sandbox" for *teaching* orbital mechanics; began as a Space Force SBIR [59] | Aimed at academia; pricing **unverified** |
| **Kayhan Pathfinder** | Kayhan Space | Conjunction and space-traffic coordination for operators, not design [61] | Free "Pathfinder Essentials" tier [61] |
| **Valispace** | Altium (acquired Feb 2024, ≈$20M; Altium itself bought by Renesas) [62] | Requirements and systems-engineering budgets; complements rather than competes | Commercial |

---

## 6. Feature checklist: STK Free (former) vs STK paid vs Sedaro vs our planned tool

Key: ✅ = yes · ◐ = partial/limited · ❌ = no · ? = unverified. "Our tool" uses **v1 / Later / Never**, judged on what Basilisk provides.

| Feature | STK Free (≤12.2) | STK paid (Pro → Enterprise) | Sedaro | **Our tool** |
|---|---|---|---|---|
| Runs in a web browser, any OS | ❌ Windows only | ❌ (STK Cloud killed 2025) [11] | ✅ [42] | **v1** |
| Free, no licence server | ✅ (until 2021) | ❌ | ❌ | **v1** (open source) |
| Open source | ❌ | ❌ | ❌ (client GPL only) | **v1** |
| Orbit from Keplerian elements | ✅ [3] | ✅ | ✅ | **v1** |
| Orbit from TLE / CelesTrak catalogue | ✅ SGP4 + database [3] | ✅ | ? | **v1** (TLE import → initial state; Basilisk itself does numerical propagation) |
| Two-body / J2 propagation | ✅ [3] | ✅ | ✅ | **v1** (Basilisk gravity with J2 / spherical harmonics) |
| High-fidelity propagation (drag, SRP, third body, high-order gravity) | ❌ | ✅ HPOP (Premium Space) [18] | ✅ | **v1 partial** (J2 + drag + Sun/Moon); **Later** for full model selection |
| Manoeuvre / trajectory design (Astrogator-style targeting) | ❌ | ✅ Premium Space [7] | ◐ | **Later** (simple burns); targeting optimiser **Never/far later** |
| Ground stations and pass (access) prediction | ✅ basic constraints [3] | ✅ | ✅ | **v1** (elevation mask) |
| Lighting / eclipse constraints | ❌ Pro [3] | ✅ | ✅ | **v1** (eclipse is needed for power anyway) |
| Area / grid coverage analysis | ❌ (module) | ✅ [16] | ✅ | **Later** |
| Attitude: nadir / Sun-pointing profiles | ◐ basic profiles [3] | ✅ | ✅ | **v1** (Basilisk attitude guidance) |
| Attitude **dynamics and control** (reaction wheels, magnetorquers, controllers) | ❌ | ◐ only via SOLIS add-on [22] | ✅ [42] | **v1 simplified** (Basilisk's core strength); detailed actuator tuning **Later** |
| Mass / inertia properties | ◐ | ✅ | ✅ | **v1** |
| Solar panel power generation | ❌ Pro tool [23] | ✅ Solar Panel tool [20] | ✅ [42] | **v1** |
| Battery state of charge / energy balance | ❌ | ◐ SOLIS only [22] (otherwise export to Excel/MATLAB [23]) | ✅ [42] | **v1** (headline feature) |
| Thermal | ❌ | ◐ SEET simple thermal balance [21] | ✅ [42] | **Later** |
| Comms link budget | ❌ (module, ?) | ✅ [16] | ✅ [53] | **Later** (simple link budget early in v2) |
| Data / storage budget | ❌ | ◐ | ✅ | **Later** |
| Sensors / fields of view | ◐ [3] | ✅ | ✅ | **Later** |
| EO/IR, radar, RF channel modelling | ❌ | ✅ [16] | ◐ | **Never** (out of scope) |
| Conjunction / collision analysis | ❌ | ✅ Premium Space [17] | ? | **Never/far later** |
| Aircraft, missiles, ships, ground vehicles | ✅ objects [3] | ✅ Aviator etc. | ✅ multi-domain [40] | **Never** (space only; also avoids export-control sensitivity) |
| Time-animated 3D globe | ✅ [3] | ✅ | ✅ CesiumJS [42] | **v1** (CesiumJS) |
| 2D ground-track map | ✅ [3] | ✅ | ✅ | **v1** |
| Reports, graphs, CSV export | ✅ [3] | ✅ | ✅ | **v1** |
| Monte Carlo / dispersions | ❌ | ◐ via Analyzer/ModelCenter (paid) [16] | ? (not public) | **v1 basic** (vary parameters; "% of runs where battery < X") |
| Save / share / compare scenarios | ◐ files and VDF for Viewer [3] | ✅ | ✅ Git-like branches [48] | **v1** (JSON/YAML scenario files + share links); branching **Later** |
| Python API / scripting | ◐ (? Integration module) [3][38] | ✅ PySTK, MATLAB, Connect [25] | ✅ `sedaro` client [48] | **Later** (scenario file is scriptable from day 1) |
| Hardware/software-in-the-loop, flight-software co-simulation | ❌ | ◐ SOLIS | ✅ [41] | **Never/far later** |
| Validation statement / trust labels | n/a (trusted brand) | n/a | ? | **v1** (badge each result with its Basilisk-validated status) |

---

## 7. Trademarks: names to avoid

| Mark | Owner | Evidence | Status |
|---|---|---|---|
| **SEDARO SATELLITE** | Sedaro Corporation (assignment record shows Sedaro Technologies LLC) | USPTO TSDR: Reg. No. **6,593,222**, registered **21 Dec 2021**, Class 42 "SaaS featuring software for spacecraft mission design, engineering, and implementation", status "LIVE/REGISTRATION/Issued and Active" [52] | **Verified** |
| **SEDARO** (word mark alone) | Sedaro | Crunchbase says the company holds 3 trademarks [R7]; I could not pull the TSDR record | Unverified; assume protected (it's also their trade name) |
| **STK**, **STK Systems Tool Kit**, **STK Satellite Tool Kit**, **Satellite Tool Kit**, **Systems Tool Kit**, **Analytical Graphics** | AGI, now Ansys | An indexed version of AGI's Terms of Use listed "Analytical Graphics®, ... STK Satellite Tool Kit®, STK Systems Tool Kit®, Satellite Tool Kit®, Systems Tool…" as registered marks [67]. Ansys's standard notice says all "Ansys ... brand, product, service and feature names, logos and slogans are registered trademarks or trademarks of ANSYS, Inc. or its subsidiaries" [66]. Older tutorials say "Satellite Tool Kit and STK are Registered Trademarks of Analytical Graphics, Inc." [R8] | Registration numbers **unverified**; treat as registered |
| **Ansys**, **AGI** | ANSYS, Inc. | e.g. ANSYS Reg. No. 3,514,936, "Registered and Renewed" [R9] | Verified for "ANSYS" |
| **Cesium**, **CesiumJS** | Cesium GS / Bentley | Fine to say "built with CesiumJS" (Apache-2.0 [57]), but don't put "Cesium" in our product name | Assume protected |

Notes:
- Other companies own unrelated "STK" marks, e.g. Sterling Tek's STK for consumer goods [R10]. That shows "STK" registrations are class-specific, but **in software and space, STK clearly belongs to Ansys. Avoid it entirely**, including puns like "OpenSTK", "STK-Lite", "FreeSTK", or "Satellite Toolkit".
- Comparative statements are generally fine *if accurate and non-confusing* (e.g. "an open-source alternative for teams who used to rely on free STK"), but don't use their logos and don't imply endorsement. **Confirm with a lawyer or law-school IP clinic before launch.**
- **To do (human, 15 minutes):** search https://tmsearch.uspto.gov/ for "STK", "SYSTEMS TOOL KIT" and "SEDARO" in Classes 9 and 42, and check our chosen name against the same classes [72].

---

## 8. Decision-relevant takeaways for our project

1. **Positioning is credible and specific.** Free STK covered orbit, passes and 3D only, and ended in October 2021 with no announcement. Students today need an institutional licence, a Windows PC, and a licence server. Sedaro has no free tier and has moved to defence enterprise. So the slogan "free, open-source, browser-based, validated physics, with power and battery" has no direct open-source competitor among the incumbents.
2. **Beat free STK where it was weakest.** Make power, battery state of charge, and attitude modes (coupled together) v1 features. Free STK never had them, and paid STK needs Excel exports or the SOLIS add-on.
3. **Watch the closed-source browser upstarts.** Space Mission Designer has the same pitch minus open source, Basilisk and Monte Carlo. Our differentiators must be: **open source + Basilisk validation + Monte Carlo + attitude-coupled power**.
4. **Cesium ion licence trap.** Funded student teams may not qualify for ion's free tier. Use CesiumJS (Apache-2.0) with imagery that doesn't depend on ion, or check eligibility per team.
5. **Steer clear of GPL code from Sedaro** (client and model-exchange). Don't fork "Sedaro Nano" (it has no licence).
6. **Naming:** pick something with no "STK", "Tool Kit", "Sedaro", "Cesium" or "Ansys" in it, and run a USPTO search on it.

---

## Sources

1. AGI blog, J. Baxter, "How Free STK Changed Aerospace & Defense," 23 Mar 2017. https://www.agi.com/blog/2017/03/how-free-stk-changed-aerospace-defense
2. AGI STK 12.2 Help, "Licensing" ("License files are required to run the free version of STK ... valid for seven (7) days ... will become permanent"). https://help.agi.com/stk/12.2.0/content/licensing/licensing.htm
3. AGI, "Systems Tool Kit (STK)" data sheet, 2 Jun 2019 (STK Pro features in italics), hosted by reseller LSAS Tec. https://lsas-tec.co.jp/wp-content/themes/lsas-tec/pdf/2_STK_ProProductSpecsheet.pdf
4. AGI Knowledge Base, "What License Dependencies are There for STK Modules, ODTK, SSA products, and Components Libraries?" https://analyticalgraphics.my.site.com/faqs/articles/Knowledge/What-license-dependencies-are-there-for-STK-modules-and-Components-Libraries
5. LSAS Tec (AGI reseller) support article, "Free STK Options" (c. Nov 2024; quoted via search-engine excerpts, page is login-walled). https://lsas-tec.freshdesk.com/support/solutions/articles/150000140879-free-stk-options
6. AGI Knowledge Base, "Which is the Oldest Version of the STK Application that AGI Officially Supports?" (release-date table). https://analyticalgraphics.my.site.com/faqs/articles/Knowledge/What-is-the-oldest-version-of-STK-that-is-officially-supported
7. AGI, "STK 12.4" (licensing simplified into Pro / Premium Air / Premium Space / Enterprise). https://www.agi.com/new-stk/stk-12-4
8. AGI Knowledge Base, "Ansys Academic Partner Program (Formerly EAP)" FAQ. https://analyticalgraphics.my.site.com/faqs/articles/Knowledge/Educational-Alliance-Program-FAQ
9. AGI, "Ansys Academic Program." https://www.agi.com/about/eap
10. AGI Knowledge Base, "I'm a Student. How Do I Get My STK Educational Licenses?" https://analyticalgraphics.my.site.com/faqs/articles/Knowledge/I-m-a-student-how-do-I-get-my-STK-Educational-Licenses
11. AGI, "STK Cloud software discontinued." https://www.agi.com/stk-cloud-discontinued
12. AGI Knowledge Base, "Is STK Supported on a MAC?" https://analyticalgraphics.my.site.com/faqs/articles/Knowledge/Is-STK-supported-on-the-MAC
13. Ansys press release, "Ansys and Analytical Graphics, Inc. Sign Definitive Acquisition Agreement," 26 Oct 2020. https://ansys.synopsys.com/news-center/press-releases/10-26-20-ansys-analytical-graphics-inc-sign-definitive-acquisition-agreement
14. Fairmount Partners, "Fairmount Partners Advises Analytical Graphics in its $700 Million Sale to Ansys," 4 Dec 2020 (reproduces 1 Dec 2020 completion release). https://fairmountpress.wordpress.com/2020/12/04/analyticalgraphics/
15. Synopsys, "Synopsys Completes Acquisition of Ansys," 17 Jul 2025. https://news.synopsys.com/2025-07-17-Synopsys-Completes-Acquisition-of-Ansys
16. Ansys/Synopsys, "Ansys STK | Digital Mission Engineering Software." https://ansys.synopsys.com/products/missions/ansys-stk
17. Black Knight Space, "STK Pro vs. Premium vs. Enterprise," 29 May 2026. https://www.blacknightspace.com/blog/stk-pro-vs.-premium-vs.-enterprise
18. LSAS Tec, "Understanding Different Orbit Propagators" (Jun 2024; via search excerpt). https://lsas-tec.freshdesk.com/support/solutions/articles/150000185686-understanding-different-orbit-propagators
19. AGI STK Help, "Satellites – Orbits – Propagators." https://help.agi.com/stk/Content/stk/vehSat_orbitProp_choose.htm
20. AGI STK Help, "Solar Panel" tool. https://help.agi.com/stk/Content/vo/solarpan.htm
21. AGI STK Help, "STK Space Environment and Effects Tool (SEET) Capability." https://help.agi.com/stk/Content/seet/seet_overview.htm
22. AGI, "STK SOLIS" product page. https://www.agi.com/products/stk-specialized-modules/stk-solis
23. University of Hawaiʻi OER, *A Guide to CubeSat Mission and Bus Design*, "Software Lab for Power Systems." https://pressbooks-dev.oer.hawaii.edu/epet302/chapter/software-lab-for-power-systems/
24. University of Hawaiʻi OER, "Systems Tool Kit (STK) Labs." https://pressbooks-dev.oer.hawaii.edu/epet302/chapter/systems-tool-kit-stk-labs/
25. PyPI, `ansys-stk` (PySTK), v0.4.0, MIT. https://pypi.org/project/ansys-stk/
26. PySTK docs, "Prerequisites." https://stk.docs.pyansys.com/version/stable/getting-started/prerequisites.html
27. Ansys press release, "Ansys Launches STK Availability in AWS Marketplace," 9 Jul 2024. https://ansys.synopsys.com/en-in/news-center/press-releases/7-9-24-stk-in-aws-marketplace ; listing: https://aws.amazon.com/marketplace/pp/prodview-5aaoj52vg2x4g
28. NASASpaceflight Forum, "Satellite Tool Kit" thread (2011; via search excerpt, page blocks automated access). https://forum.nasaspaceflight.com/index.php?topic=26298.0
29. Space Mission Designer, "SMD vs STK: An Honest Engineering Comparison," 13 Nov 2026 (competitor; potentially biased). https://spacemissiondesigner.com/blog/smd-vs-stk-comparison/
30. HigherGov, "Ansys STK Licenses and Services" (SDA sole-source notice, GSA GS-35F-056DA). https://www.highergov.com/contract-opportunity/ansys-stk-licenses-and-services-sda-sn-25-0018-s-4cb4f/
31. NASA NSSC ELMT, "AGI – STK Information Sheet #80NSSC21A0003," 10 Feb 2021. https://searchpub.nssc.nasa.gov/servlet/sm.web.Fetch/AGI_Contract_Information_Sheet_2016.01.12.pdf?did=1959146&rhid=1000&type=released
32. AGI STK Help, "Certification Overview" (14-day demo licence on registration; free Level 1 test). https://help.agi.com/stk/Content/training/CertificationOverview.htm
33. Ansys Learning Forum, "Downloading STK free trial question," 21 Feb 2026. https://innovationspace.ansys.com/forum/forums/topic/downloading-stk-free-trial-question/
34. MIT Satellite Team wiki, "Ansys STK (Windows Only)." https://wikis.mit.edu/confluence/pages/viewpage.action?pageId=329003425
35. UC Irvine Engineering Labs & Laptops, "ANSYS STK." https://laptops.eng.uci.edu/engineering-software/ansys-stk
36. AeroEd, "Ansys STK — Tools & Platforms," Mar 2026 (contradicts AGI; unreliable). https://www.aeroed.ai/synthesis/tools-and-platforms/ansys-stk/
37. Embry-Riddle "My Life @ Riddle" blog, tag "Systems Tool Kit." https://riddlenationaz.erau.edu/tag/systems-tool-kit/
38. Wikipedia, "Systems Tool Kit." https://en.wikipedia.org/wiki/Systems_Tool_Kit
39. SimTool, "Ansys STK (Systems Tool Kit), formerly AGI" (facts checked Nov 2026). https://www.simtool.com/tools/ansys-stk/
40. Sedaro homepage. https://sedaro.com/
41. Sedaro, "Use Cases" (pricing and licensing statements). https://sedaro.com/use-cases
42. Cesium blog, "Sedaro Satellite Visualizes Spacecraft Digital Twins in CesiumJS," 11 Aug 2022. https://cesium.com/blog/2022/08/11/sedaro-satellite-visualizes-spacecraft-digital-twins-cesiumjs/
43. SBIR.gov, firm portfolio: Sedaro Corporation. https://www.sbir.gov/portfolio/1628131
44. Sedaro, "Sedaro Selected for $45M STRATFI to Scale Enterprise Mission Engineering for the U.S. Space Force," 18 Sep 2026. https://sedaro.com/news/sedaro-stratfi-selection
45. SpaceNews, "Sedaro wins Space Force contract to develop spacecraft digital twins," Aug 2023. https://spacenews.com/sedaro-wins-space-force-contract-to-develop-spacecraft-digital-twins/
46. EIN Presswire, "VIPC's Virginia Venture Partners Invests in Sedaro...," Nov 2023. https://world.einnews.com/pr_news/669388288/vipc-s-virginia-venture-partners-invests-in-sedaro-to-scale-saas-platform-for-digital-twins-and-cloud-based-simulation
47. Noblis, "Noblis Invests in Sedaro to Bolster Digital Engineering Capabilities," Apr 2024. https://noblis.org/news/news-sedaro/
48. PyPI, `sedaro` Python client, v4.19.15 (19 Mar 2026), GPLv3. https://pypi.org/project/sedaro/
49. GitHub, Sedaro organisation (safe: Apache-2.0; model-exchange: GPL-3.0; recruiting). https://github.com/sedaro
50. GitHub, `sedaro/recruiting` ("Sedaro Nano"). https://github.com/sedaro/recruiting
51. Sedaro Docs, Introduction (annual SaaS licence statement; via search excerpt; docs.sedaro.com now redirects). https://docs.sedaro.com/
52. USPTO TSDR, Serial 90209879, "SEDARO SATELLITE," Reg. No. 6593222. https://tsdr.uspto.gov/statusview/sn90209879
53. Sedaro engineering docs landing page. https://test.sedaro.us/docs
54. a.i. solutions, "FreeFlyer University." https://freeflyer.com/freeflyer-university/
55. a.i. solutions, FreeFlyer "Licensing Options." https://ai-solutions.com/_help_Files/licensing_options.htm
56. Cesium, "Cesium ion Pricing Plans." https://cesium.com/platform/cesium-ion/pricing/
57. GitHub, CesiumGS/cesium (Apache-2.0). https://github.com/CesiumGS/cesium
58. Cesium blog, "Cesium Joins Bentley Systems," 6 Sep 2024. https://cesium.com/blog/2024/09/06/cesium-joins-bentley/
58b. AGI blog, "AGI spins off Cesium as an independent company," Jul 2019. https://www.agi.com/blog/2019/07/agi-spins-off-cesium-as-an-independent-company
59. Slingshot Aerospace, "Slingshot Laboratory | Orbital Sandbox." https://www.slingshot.space/product-laboratory
60. Via Satellite, "Slingshot Aerospace Makes Double Acquisition...," 3 Aug 2022. https://www.satellitetoday.com/technology/2022/08/03/slingshot-aerospace-makes-double-acquisition-acquiring-numericas-space-division-and-seradata/
61. Payload, "Kayhan Space Closes $7M Seed Extension, Updates Pathfinder," Sep 2023. https://payloadspace.com/kayhan-space-closes-7m-seed-extension-updates-pathfinder/
62. Valispace, "Valispace Joins Forces with Altium in a Strategic Acquisition," Feb 2024. https://www.valispace.com/valispace-joins-forces-with-altium/
63. Space Mission Designer homepage. https://spacemissiondesigner.com/
64. Defiant Smallsat homepage. https://defiantsmallsat.com/
65. Ansys/Synopsys, "Ansys ODTK." https://ansys.synopsys.com/products/missions/ansys-odtk
66. PR Newswire, "Analytical Graphics and ANSYS Launch Joint Technology Partnership," May 2019 (Ansys trademark notice). https://www.prnewswire.com/news-releases/analytical-graphics-and-ansys-launch-joint-technology-partnership-300855529.html
67. AGI/Ansys, Terms of Use (trademark list quoted from search-indexed older version; the current Sept 2022 PDF no longer lists marks). https://www.agi.com/legal/tou
69. AWS Marketplace, "Ansys Systems Tool Kit (STK) Viewer 12.7.1." https://aws.amazon.com/marketplace/pp/prodview-e4wsvier2oc2a
70. AGI STK Help, "SOLIS Tutorial." https://help.agi.com/stk/Subsystems/solis/Content/Key%20Concepts/Getting%20Started/SOLIS%20Tutorial.htm
72. USPTO Trademark Search. https://tmsearch.uspto.gov/

**Supplementary references (R-numbers):**
- R1. ResearchGate, "Development of the Power Simulation Tool for Energy Balance Analysis of Nanosatellites" (2017; STK solar power exported to MATLAB for battery). https://www.researchgate.net/publication/320107842_Development_of_the_Power_Simulation_Tool_for_Energy_Balance_Analysis_of_Nanosatellites
- R2. Ansys, "Ansys Student Versions." https://ansys.synopsys.com/academic/students
- R3. AGI STK 12.2 Help, "Important Announcements." https://help.agi.com/stk/12.2.0/content/releasenotes/announcements.htm
- R4. Ansys Learning Forum, "A current STK license could not be found." https://innovationspace.ansys.com/forum/forums/topic/a-current-stk-license-could-not-be-found/
- R5. AGI, "STK Start Training Manual" (Level 1 tutorials: New Scenario Wizard, online object database). https://help.agi.com/stk/LinkedDocuments/Printed%20Manual%20-%20Comprehensive.pdf
- R6. SYNERGY S&T, "a.i. solutions" (FreeFlyer Engineer vs Mission tiers). https://synergy-simulation.com/a-i-solutions/
- R7. Crunchbase, "Sedaro Technologies." https://www.crunchbase.com/organization/sedaro-technologies
- R8. Civil Air Patrol, "Satellites and Satellite Tool Kit" course PDF (trademark notice). https://www.gocivilairpatrol.com/media/cms/Revised_ssm2_Mar_06_CB027ECC040F0.pdf
- R9. Justia Trademarks, ANSYS Reg. No. 3514936. https://trademarks.justia.com/772/60/ansys-77260219.html
- R10. Justia Trademarks, STK (Sterling Tek) Reg. No. 4241112. https://trademarks.justia.com/855/53/stk-85553274.html
