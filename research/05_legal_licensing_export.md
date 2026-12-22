# 05 — Legal, Licensing, Naming, Credits and Export Control

> **NOT LEGAL ADVICE.** This is desk research by an AI research assistant, written on 21 December 2026 for a non-technical founder. It is meant to help you ask the right questions and spot risks early. It is not a substitute for a lawyer or for the University of Chicago's Export Control Office. Laws, regulations and websites change; one big US space export rule was published **on the day this was written** (see Section 4). Items marked **[UNVERIFIED]** could not be confirmed from a primary source.

---

## TL;DR (read this if nothing else)

1. **Name:** Do **not** use "STK", "Systems Tool Kit", "Sedaro" or their logos anywhere in your product name, logo, domain or package names. It is generally fine to write descriptive sentences such as *"an open-source alternative to STK for student teams"*. That is "nominative fair use": use only the word, no logos, and no hint of endorsement [14][15][16]. Sedaro's "SEDARO TECHNOLOGIES" marks are **registered and live** at the USPTO for aerospace software design services [9][10]. AGI/Ansys lists STK® as a registered mark [11].
2. **"Basilisk" in your name:** Avoid it. You *may* say "powered by Basilisk" or "built on Basilisk". The ISC licence gives no trademark rights, and AVS Lab publishes no name policy. A name like "Basilisk Studio" could still suggest that CU Boulder endorses you. The word is also crowded: a Razer mouse, a web browser and a GPL-licensed fluid-dynamics code all use it [18][19][20]. If you really want it, ask AVS Lab in writing first.
3. **Licence:** Use **Apache-2.0** for the code. It is permissive, so students and companies will adopt it freely. It includes an explicit **patent grant**, it matches CesiumJS's licence [23], and it can absorb Basilisk's ISC code [1][30]. Its NOTICE-file mechanism also suits the credits you need. Put documentation under **CC-BY-4.0** and example scenarios and schemas under **CC0**. Ask contributors for a **DCO sign-off, not a CLA** [32].
4. **Stay away from AGPL code (e.g., KeepTrack)** in the main app. Copying it in would force the *whole* hosted web app under AGPL-3.0. Anyone using the website would then be entitled to its full source [17][31].
5. **Credit Basilisk properly:** Keep its ISC copyright and permission notice [1]. Ask users to cite Kenneally, Piggott & Schaub (2020), *JAIS* 17(9):496–507, DOI 10.2514/1.I010762 [3][4]. Show the Cesium logo in the viewer only if you use Cesium ion [24]. Credit data sources (CelesTrak/Space-Track, NASA imagery, Natural Earth, OpenStreetMap). A ready-to-paste NOTICE file is in Section 3.
6. **Export control, probably fine if you stay "published":** Open-source code posted publicly without restrictions is **"published" and not subject to the EAR** [40][41]. Ordinary HTTPS/TLS libraries no longer need a BIS email notice (2021 rule) [44][75]. The new **Combined Space Reform** rule (published 21 Dec 2026, effective 1 Jun 2027) narrows the new spacecraft-software control 9D515.c. It now covers only software used for *in-orbit spacecraft maneuvers or operational control*. Mission-planning software that *cannot change a spacecraft's movement* is expressly distinguished [47]. The real risks: (a) adding features that command real spacecraft or serve military purposes; (b) users uploading controlled technical data to a hosted server; (c) serving sanctioned countries. **Email UChicago's Export Control Office (exportcontrol@uchicago.edu) before launch** [55][56].
7. **Other legal items:** Add a strong **"no warranty / not for flight decisions"** disclaimer.
   - **Space-Track:** Never embed a shared Space-Track login. Their agreement bars transferring data without approval, apart from a blanket approval for basic TLE/OMM/SATCAT data with citation [58][59].
   - **Cesium ion:** Avoid depending on it. Its free plan excludes *funded* educational research [25].
   - **UChicago IP:** UChicago can own "device-like" software made with **substantial University resources or funds** [61][62]. Build on your own time and equipment, and get written confirmation from the Polsky Center.
   - **Entity:** You don't need a company yet. Later, use a fiscal sponsor such as Open Source Collective (10% fee) [67] or NumFOCUS [68].

---

## 0. Context: PULSE-A (the first users)

- **What it is:** PULSE-A (Polarization-modUlated Laser Satellite Experiment) is the University of Chicago's first student-built satellite. It is a **3U CubeSat** that will demonstrate space-to-ground **laser communication** using circular polarization shift keying, aiming for about 10 Mbps downlink [69][71].
- **Who runs it:** UChicago undergraduates in the **UChicago Space Program** CubeSat Division [72][70]. NASA selected it through the **CubeSat Launch Initiative**, and it is expected to fly under **ELaNa** [70].
- **Design details:** The bus uses BeagleBone Black Industrial computers and NASA Goddard's **core Flight System (cFS)** software. The ground segment pairs an optical ground station with an 11-inch telescope and an RF station [69][73].
- **Launch timing (sources disagree):** A 2024 UChicago news story said late summer 2026 [70]. A 2025 arXiv paper says **March 2027** [69]. Treat the date as **[UNVERIFIED / likely March 2027 or later]**.
- **Why this matters legally:**
  - PULSE-A is a NASA-supported project, so its use of hosted tools may count as "funded educational research" under some vendors' free tiers (see Cesium ion, Section 5).
  - Optical communication terminals can raise export-control questions. Your tool should **never become the place where PULSE-A stores controlled design data** (see Section 4.6).

---

## 1. Naming and trademarks

### 1.1 What is protected

| Mark | Owner | Status | What it means for you |
|---|---|---|---|
| **STK / Systems Tool Kit / Satellite Tool Kit** | Analytical Graphics, Inc. (AGI), now part of Ansys, itself part of Synopsys since July 2025 | AGI's Terms of Use list **STK®** and **Satellite Tool Kit®** as AGI trademarks [11]. The product was renamed from "Satellite Tool Kit" to "Systems Tool Kit" in v12.1 (2020) [12]. We could not pull the USPTO registration numbers; Justia/TSDR blocked automated access **[UNVERIFIED reg. numbers]**. Ansys publishes a trademark list covering subsidiaries [13]. | Never use "STK" in your product name, logo, domain, GitHub org, PyPI or npm package, or as a file extension that implies compatibility branding. Descriptive comparisons in text are OK (see 1.3). |
| **SEDARO TECHNOLOGIES** (word mark) | Sedaro Corporation (Arlington, VA) | **Registered and live.** Reg. No. **6489857**, registered 21 Sep 2021, Class 42: "hardware and software design, analysis, testing… for aerospace applications" [9] | Same rules. "Sedaro" is the distinctive part, so avoid any similar name ("Sedra", "Sedaro-lite" and so on). |
| **SEDARO TECHNOLOGIES** (design + words) | Sedaro Corporation | **Registered and live.** Reg. No. **6489858**, Class 42 [10] | Don't imitate their logo or visual style. |
| **Basilisk** (astrodynamics framework) | AVS Lab, CU Boulder (copyright holder) | **No trademark claim found.** The README, docs and licence have no trademark statement [1][2][8][74]. The ISC licence covers copyright only and says nothing about names. | Legally less risky than STK or Sedaro, but "false endorsement" law (Lanham Act §43(a)) still applies to any name implying CU Boulder backs you. The courteous and safe pattern is **"[YourName] — powered by Basilisk"**. |
| **Basilisk** (other users) | Razer (gaming mouse line) [20]; Basilisk web browser (Pale Moon lineage) [18]; Basilisk PDE/CFD solver by S. Popinet, **GPL-3.0** [19] | Razer's Class 9 registration not confirmed **[UNVERIFIED]**. | "Basilisk-anything" is a crowded, hard-to-search name, and searches for it pull in a GPL project. Avoid it. |
| **KeepTrack™ / KeepTrack.space™** | Kruczek Labs LLC | Claimed trademarks; their README allows "powered by KeepTrack" but forbids use in product names or domains [17] | A model for your own trademark policy (see 1.5). |
| **Cesium**, **Cesium ion** | Cesium GS (acquired by Bentley Systems, Sept 2024) [27] | Logo display required *if you use ion* [24] | Don't put "Cesium" in your name. |
| **NASA** insignia, logotype, "meatball" | NASA | Not public domain [39] | Never use NASA logos. NASA *imagery* (e.g., Blue Marble) is fine with credit. |

### 1.2 Can we call it "Basilisk Studio"?

- **Legally:** There is probably no registered trademark stopping you, and the ISC licence neither grants nor forbids name use [1].
- **Practically, we recommend against it:**
  - It implies the product comes from or is endorsed by AVS Lab or CU Boulder.
  - If your tool ever gives a wrong answer, it damages *their* reputation, and you want them as allies.
  - The name is crowded and unsearchable (Section 1.1).
  - AVS Lab may launch its own front-end one day and want the name.
- **What to do:** Pick an independent name and use the tagline *"powered by Basilisk (AVS Lab, CU Boulder)"*. If you really want "Basilisk" in the name, email Prof. Hanspeter Schaub and AVS Lab and get **written** permission.

### 1.3 Nominative fair use: what you CAN say

US courts let you use someone else's trademark to *refer to their product* when you meet three tests. They come from the Ninth Circuit's *New Kids on the Block* case [14][15][16]:

1. You need the word to identify the product; there is no other practical way to name it.
2. You use only as much as needed: the plain word, **not their logo, fonts or colours**.
3. You do nothing that suggests sponsorship or endorsement.

Circuits differ on the details [16], so keep comparisons factual.

| Probably OK (descriptive, in body text) | Not OK |
|---|---|
| "A free, open-source alternative to STK for student teams." | "OpenSTK", "STK Lite", "FreeSTK", "Sedaro Student" |
| "Import scenarios exported from GMAT/STK (CCSDS OEM)." | Using the STK or Sedaro logo, or screenshots that mimic their UI branding |
| "Compared with Sedaro's free tier, we …" (factual, accurate) | Domains like stk-free.org, sedaro-alt.com |
| A footnote: "STK is a registered trademark of Analytical Graphics, Inc./Ansys. Sedaro is a trademark of Sedaro Corporation. This project is not affiliated with or endorsed by either." | Google Ads bidding on "STK" with ad copy implying you *are* STK (a common dispute area) |

### 1.4 Process for checking a candidate name (about 1–2 hours per name)

1. **USPTO:** Search [tmsearch.uspto.gov](https://tmsearch.uspto.gov/) [21] for the exact word *and* sound-alikes. Focus on Class 9 (downloadable software) and Class 42 (SaaS and software design). Look at "LIVE" marks.
2. **Space-industry web search:** Search "*name* satellite", "*name* spacecraft software", "*name* space company".
3. **Namespaces:** Check GitHub org/user (`github.com/name`), PyPI (`pypi.org/project/name`), npm (`npmjs.com/package/name`), and Docker Hub.
4. **Domains:** Check .org, .dev and .io. The .com is usually parked or taken.
5. **Social handles:** Check X, Bluesky and LinkedIn page names.
6. **App stores:** Search Apple and Google for apps with that name in Education or Science.
7. **Pronounce-and-spell test:** Can a student spell it after hearing it once?
8. **Shortlist 3 names.** Before spending money on branding, consider a one-hour knockout search by a trademark attorney. UChicago Law's clinics may help for free **[UNVERIFIED: check the Kirkland & Ellis Entrepreneurship Clinic's current intake]**.

### 1.5 Candidate names (quick screen done 21 Dec 2026, not a legal clearance)

Method: one web search per name for space-software conflicts, plus automated checks of PyPI, npm, GitHub and whois.

| # | Name | Meaning | Space-software conflict found? | PyPI / npm / GitHub | Domains (.org/.io) | Verdict |
|---|---|---|---|---|---|---|
| 1 | **Cubewright** | "a maker of cubes(ats)" | None found | all free | .org free, .io free (.com taken) | **Green, top pick** |
| 2 | **Hillframe** | the Hill (orbit-relative) reference frame | None found | PyPI/npm free; GitHub user exists | .io free (.org taken) | Green |
| 3 | **Nadirline** | line to nadir | None found ("NadIR" guitar plugin and "nadir" MAVLink ground station are different names) | all free | .org free, .io free | Green |
| 4 | **Perifocal** | the perifocal orbital frame | None found (near-spelling "Perfocal" is a photography marketplace) | PyPI/npm free; GitHub user exists | .org free, .io free | Green |
| 5 | **Umbriel** | moon of Uranus | No software product; only game/planetarium references | npm name taken; PyPI free; GitHub user exists | .org/.io taken | Amber (namespace) |
| 6 | **Stationkeep** | station-keeping | "StationKeep LLC" makes marine anchoring hardware (different field) | all free | .org free (.io taken) | Amber, low risk |
| 7 | **Analemma** (e.g., "Analemma Studio") | the figure-8 Sun path | Small Python sundial/orbit package `analemma` on PyPI; a solar-tracker program | PyPI taken | — | Amber |
| 8 | **Orbitwright** | orbit-maker | Hobby projects only; a CC BY-NC Blender model pack uses it | PyPI/npm free; GitHub user exists | — | Amber |
| 9 | **Penumbra Studio** | partial shadow (eclipse) | None for space software; "Penumbra" is heavily used elsewhere (medical devices, games) | PyPI/npm "penumbra" taken | — | Amber, weak |
| 10 | **Sunpoint** | sun-pointing mode | "Sunpoint Software Inc." exists (enterprise software, potential Class 9/42 overlap) | all free | — | Amber/Red |

**Rejected (conflicts found):**

| Name | Conflict |
|---|---|
| Periapsis | Periapsis Labs is a space computing company, plus several orbital sims |
| Apoapsis / Apsis | Apsis Space already sells "web-native mission design and orbital analysis", a direct competitor worth watching [22] |
| Halyard | The Halyard Project is a space nuclear/CubeSat company |
| Orbiteer | A space-industry networking platform |
| MissionForge | Optimal Satcom product and a space-mission game |
| OrbitDeck | Active amateur satellite-tracking apps |
| Orbitarium | Several satellite-map apps |
| Sunsight | Sunsight Instruments makes satellite antenna alignment tools |
| Skyfold | Registered brand for retractable walls |
| True Anomaly | A defence space company **[from general knowledge]** |
| OpenOrbiter | The open-source Orbiter simulator's repository name **[UNVERIFIED]** |
| Anything with STK, Sedaro, Basilisk, Cesium or NASA | See Section 1.1 |

Sources for these checks are in the Sources list ([76]–[84]).

---

## 2. Licence choice

### 2.1 Licences we must live with (verified)

- **Basilisk:** ISC License, "Copyright (c) 2016, Autonomous Vehicle Systems Lab, University of Colorado at Boulder". It allows any use if "the above copyright notice and this permission notice appear in all copies", and comes with no warranty [1].
  - The repo also has a `LICENSES/RUST-THIRD-PARTY.txt` file for bundled Rust dependencies [8]. Ship it alongside if you redistribute Basilisk wheels or containers.
  - The latest release is **v2.12.2 (1 Nov 2026)** and the repo is actively pushed [8].
- **Vizard (Basilisk's visualiser):** The source is **ISC**. The prebuilt binaries are "Freeware under **CC BY 4.0**" [5][6]. The Unity project depends on the proprietary Unity editor and one optional paid Asset Store plugin [6]. You can link to Vizard or reuse its ideas, but don't make your browser app depend on it.
- **CesiumJS:** **Apache-2.0** ("2011–2026 CesiumJS Contributors"). It is free for commercial and non-commercial use [23]. **Cesium ion** (the hosted imagery and terrain service) is a *separate* commercial service with its own terms [24][25].
- **KeepTrack:** **AGPL-3.0**. It was originally derived from the MIT-licensed "Stuff in Space" [17].
- **NAIF SPICE (used inside Basilisk):** NAIF's own rules. Packaging SPICE inside a tool is "entirely appropriate"; mirroring the unmodified toolkit is not. Unmodified kernels may be redistributed [34].

### 2.2 Comparison

| Licence | Type | Patent grant? | Stops someone closing a fork? | Works with Basilisk (ISC) + CesiumJS (Apache-2.0)? | Company and student adoption | Notes |
|---|---|---|---|---|---|---|
| **MIT** | Permissive | No explicit grant | No | Yes | Excellent | Shortest; very familiar |
| **ISC** | Permissive | No explicit grant | No | Yes (same as Basilisk) | Excellent | Functionally the same as MIT; matches Basilisk |
| **BSD-3-Clause** | Permissive | No explicit grant | No | Yes | Excellent | Adds a "don't use our name to endorse" clause |
| **Apache-2.0** | Permissive | **Yes**, explicit, with patent retaliation | No | **Yes**: ISC code can be included [30]; same licence as CesiumJS [23] | **Excellent** (preferred by many companies' legal teams) | NOTICE-file mechanism; §6 grants no trademark rights; compatible with GPLv3, not GPLv2 [28][29] |
| **MPL-2.0** | Weak (file-level) copyleft | Yes | Partly: modified MPL *files* must stay open; new files can be closed | Yes | Good (some companies hesitate) | Middle ground |
| **GPL-3.0** | Strong copyleft | Yes | Yes for *distributed* software, **but not for a hosted website** (the "SaaS loophole") | Yes: can include ISC and Apache-2.0 code | Moderate: many companies avoid it | Downstream projects must also be GPL |
| **AGPL-3.0** | Strong network copyleft | Yes | **Yes, even for hosted services:** users interacting over a network must be offered the source (§13) [31] | Yes (ISC/Apache code can be absorbed, but the result becomes AGPL) | **Poor** with companies; many ban it outright | Conflicts with the "maximum adoption" goal |

### 2.3 What happens if we include AGPL code (e.g., KeepTrack)?

- If you copy KeepTrack source files into your web app, or tightly link them, the combined program is a derivative work, and you must license the **entire** combined program under AGPL-3.0.
- Because AGPL §13 covers "remote network interaction", **anyone who runs a modified copy as a website must offer every user the complete source** [31].
- You could no longer offer the main app under Apache-2.0. Companies that ban AGPL could not use or contribute.
- **Options:**
  - Don't copy the code. Ideas and features are not copyrighted, only code is.
  - Re-implement from scratch using public algorithms such as SGP4 via MIT- or Apache-licensed libraries.
  - Use only the pre-AGPL MIT "Stuff in Space" code, keeping its notice.
  - Ask Kruczek Labs for a separate licence.
- Also respect KeepTrack's trademark rules [17].
- **Vibecoding warning:** AI assistants can reproduce chunks of code they have seen, including GPL/AGPL code. Run a licence scanner (e.g., ScanCode, FOSSA or `licensee`) in CI, and never tell the AI to "port KeepTrack".

### 2.4 Recommendation: Apache-2.0 for code

1. **Adoption:** As permissive as MIT, which suits student teams, small companies and universities.
2. **Patent grant:** Contributors grant users patent rights and lose them if they sue. That matters in an industry with defence contractors.
3. **Same licence as CesiumJS**, and it can absorb Basilisk's ISC code (keep the ISC notice) [30].
4. **NOTICE file:** Apache §4(d) requires redistributors to carry your NOTICE file forward. Your credits to Basilisk, NAIF, data providers and so on travel with every fork.
5. **No trademark grant (§6):** Forks can't use your name, so your name is protected even though the code is free.
6. **Trade-off:** Someone *can* build a closed commercial product on top. That is the price of maximum adoption.
   - If that worries you more than adoption does, choose **MPL-2.0**, which keeps modified files open but lets companies add closed modules.
   - Avoid GPL and AGPL for the core.

**Other content:**

- **Documentation and tutorials:** **CC-BY-4.0**. People can reuse them with credit.
- **Example scenarios, JSON schemas and validation test cases:** **CC0-1.0** (public domain dedication). Teams can paste them into reports and theses without attribution friction.
- **User-created scenarios** belong to the users. Your Terms must grant you only a licence to store and display them, and to publish them if the user clicks "share publicly".

### 2.5 DCO vs CLA

| | **DCO (Developer Certificate of Origin) v1.1** | **CLA (Contributor Licence Agreement)** |
|---|---|---|
| What it is | Contributors add `Signed-off-by: Name <email>` to each commit, certifying they wrote it or have the right to submit it under the project licence, and that the record is public [32] | A signed legal agreement granting the project (often an entity) broad rights, sometimes including the right to relicense |
| Friction | Very low; a GitHub app can enforce it | Higher; puts off casual student contributors |
| Needs an entity? | No | Usually yes (someone has to receive the rights) |
| Lets you relicense later? | No; you would need every contributor's consent | Yes, if the CLA says so |
| Recommendation | **Use DCO** | Only if you later form a company that wants to dual-license |

- Basilisk itself has no CLA requirement in its CONTRIBUTING.md (none found). It does have an **AI-assisted development policy**: humans are fully responsible for AI-generated code, contributions must comply with "export-control… requirements", and **AI tools must not be listed as authors or co-authors in commit metadata** [7].
- If you ever contribute fixes upstream to Basilisk, follow that policy. That means no "Co-Authored-By: Claude" lines in commits you send to Basilisk.

### 2.6 A note on AI-generated code and copyright

- The US Copyright Office (Jan 2025) concluded that AI outputs are copyrightable **only where a human determined sufficient expressive elements**. Prompting alone is not enough [33].
- **Practical effect:** Parts of a heavily vibecoded codebase may not be copyrightable. That doesn't stop you open-sourcing it, because the licence still covers whatever *is* protected.
- **What to do:** Keep real human review, editing and architectural decisions in the loop (good for quality anyway), and keep the git history.

---

## 3. Crediting Basilisk and everyone else

### 3.1 What is legally required vs. polite

| Who | Requirement | Required or requested? |
|---|---|---|
| **Basilisk (ISC)** | Keep "Copyright (c) 2016, Autonomous Vehicle Systems Lab, University of Colorado at Boulder" plus the full ISC permission and disclaimer text in all copies you distribute, including Docker images and bundled wheels [1]. Also include `LICENSES/RUST-THIRD-PARTY.txt` [8]. | **Required** by licence |
| **Basilisk citation** | The docs have no formal "how to cite" page. The Related Publications page lists the reference paper: **P. W. Kenneally, S. Piggott, H. Schaub, "Basilisk: A Flexible, Scalable and Modular Astrodynamics Simulation Framework," *Journal of Aerospace Information Systems*, Vol. 17, No. 9, Sept 2020, pp. 496–507, DOI 10.2514/1.I010762** [3][4]. Its conference predecessor was presented at ICATT 2018. | Academic courtesy; strongly recommended (put a "Cite" button in the app) |
| **Vizard** (only if you redistribute its binaries) | CC BY 4.0 attribution to AVS Lab, or ISC notice for source [5] | Required if redistributed |
| **NAIF SPICE** | "Acknowledgement… of use of SPICE or NAIF/PDS resources is encouraged", including the teams that made the kernels [34]. Don't mirror the unmodified toolkit; unmodified kernels may be redistributed; modified kernels must carry the modifier's name [34]. | Encouraged (plus redistribution rules) |
| **CesiumJS** | Apache-2.0: keep the licence and NOTICE in distributions [23]. | Required |
| **Cesium ion** (only if used) | The "Cesium ion" logo must be "prominently viewable" in the app's main window. Don't strip credits. You can't store or redistribute ion data for offline use [24][26]. | Required if you use ion |
| **CelesTrak** | The usage policy is mostly about download etiquette: download once per update, query directories at most hourly, back off 15 min after errors. It says nothing explicit about redistribution or attribution [60]. Credit "CelesTrak (Dr T.S. Kelso)" anyway. | Courtesy; rate limits are mandatory in practice |
| **Space-Track / USSPACECOM** | Basic SSA data (TLE/OMM, SATCAT, decay) may be redistributed under a blanket approval "conditioned on appropriate citation" [58] | Required if you redistribute |
| **Natural Earth** | Public domain; credit not needed; suggested "Made with Natural Earth" [35] | Optional |
| **NASA Blue Marble** | Credit NASA Earth Observatory (Reto Stöckli); must not imply NASA endorsement; don't use NASA logos [38][39] | Requested |
| **OpenStreetMap** (only if used) | ODbL: "© OpenStreetMap" visible, with "OpenStreetMap" linked to openstreetmap.org/copyright. Derived databases must stay ODbL [36][37] | Required if used. Avoid OSM unless needed; a globe for orbits rarely needs street data |

### 3.2 Draft `NOTICE` file (paste into repo root; review before launch)

```text
[ProjectName]
Copyright 2026–present [Founder Name] and [ProjectName] contributors.
Licensed under the Apache License, Version 2.0 (see LICENSE).

[ProjectName] is an independent project. It is NOT affiliated with, sponsored by,
or endorsed by the Autonomous Vehicle Systems (AVS) Laboratory, the University of
Colorado Boulder, LASP, NASA, Ansys/AGI, Sedaro Corporation, or Cesium GS / Bentley.
STK and Systems Tool Kit are trademarks of Analytical Graphics, Inc. (Ansys).
Sedaro is a trademark of Sedaro Corporation. All other marks belong to their owners.

------------------------------------------------------------------------------
This product includes / depends on the following third-party software:

Basilisk Astrodynamics Simulation Framework
  https://github.com/AVSLab/basilisk
  Copyright (c) 2016, Autonomous Vehicle Systems Lab, University of Colorado at Boulder
  Licensed under the ISC License (full text in third_party/basilisk/LICENSE).
  Basilisk's bundled third-party licences are reproduced in
  third_party/basilisk/LICENSES/.
  If you publish results produced with [ProjectName], please cite:
    P. W. Kenneally, S. Piggott, and H. Schaub, "Basilisk: A Flexible, Scalable
    and Modular Astrodynamics Simulation Framework," Journal of Aerospace
    Information Systems, Vol. 17, No. 9, 2020, pp. 496-507.
    https://doi.org/10.2514/1.I010762

SPICE Toolkit and kernels
  NASA/JPL Navigation and Ancillary Information Facility (NAIF)
  https://naif.jpl.nasa.gov/  -- use of SPICE is gratefully acknowledged.

CesiumJS
  Copyright 2011-2026 CesiumJS Contributors. Apache License 2.0.
  https://github.com/CesiumGS/cesium

[...list every other runtime dependency with its licence; generate with a tool
 such as `pip-licenses` and `license-checker` and review by hand...]

------------------------------------------------------------------------------
Data sources (displayed in the app's "Data & Credits" panel):
  - Orbital element data: CelesTrak (Dr. T.S. Kelso), https://celestrak.org,
    derived from U.S. Space Force / USSPACECOM data via Space-Track.org.
  - Earth imagery: NASA Earth Observatory "Blue Marble: Next Generation"
    (R. Stöckli). Use does not imply NASA endorsement.
  - Coastlines/borders: Made with Natural Earth (public domain).
  - Planetary ephemerides: NASA/JPL (via NAIF SPICE kernels).

------------------------------------------------------------------------------
NO WARRANTY. Simulation results are approximations and may be wrong.
[ProjectName] is provided for education and preliminary analysis only and must
not be the sole basis for flight, safety, licensing, or operational decisions.
```

---

## 4. Export control (US)

### 4.1 Bottom line

- A **public, open-source, general-purpose mission-analysis tool** like the one planned is, in our reading, **"published" and therefore not subject to the EAR**. It is also not ITAR technical data, *as long as* it stays generic.
- What could change that answer:
  1. Features specially designed for military spacecraft or for commanding real spacecraft in orbit.
  2. Users storing controlled data on your hosted service.
  3. Providing a hosted service to sanctioned places or people.
  4. Code or data that comes from a restricted (non-fundamental) research contract.
- **Get a short written opinion from UChicago's Export Control Office.** It is free for students and is the single most valuable step in this section.

### 4.2 ITAR or EAR?

- **ITAR (State Dept, USML Category XV, Spacecraft):** This now covers mainly spacecraft and parts with specific military or intelligence capabilities, plus "technical data" and "defense services" *directly related* to them.
  - Software not listed on the USML is ITAR-controlled only if it is "specially designed" for a USML item [49]. University export offices generally advise researchers not to self-classify without them.
  - A generic orbit, power and attitude simulator for CubeSats is not specially designed for a defence article.
- **EAR (Commerce Dept, Commerce Control List, Category 9):** Since the 2014 reform, most commercial and civil spacecraft items sit here under the "**9x515**" entries.
  - **9A515** covers spacecraft, **9D515** their software and **9E515** their technology [46][49].
  - **9A004** covers ground control systems and training simulators specially designed for telemetry, tracking *and* control (all three functions), and simulators for "verification of operational procedures" (command-sequence confirmation, operator training, rehearsals) [47].
- **The newest change, published 21 Dec 2026 (today):**
  - **What it is:** BIS's **Combined Space Reform (CSR) interim final rule** (91 FR 84322, RIN 0694-AJ87), alongside a companion State Department ITAR rule. It moves more items off USML Categories IV/XV and onto the EAR.
  - **Dates:** Effective **1 June 2027**. Comments are due about **19 Feb 2027** [47][48].
  - **What it does to spacecraft software:** It populates **9D515.c** for "Ground system Space Situational Awareness (SSA), Resident Space Object (RSO) or Space Domain Awareness (SDA) analysis Software used to model, simulate, optimize, or perform spacecraft operations beyond trajectory planning and analysis" [47].
  - **The key point for you:** In answering comments (Topic 49), BIS "limits the scope of 9D515.c to software used for in orbit spacecraft maneuvers, or for operational control of the spacecraft when in orbit". This explicitly answers a request to distinguish "**mission planning software that is incapable of changing the movement of a spacecraft in orbit**" [47].
  - **Bottom line:** A planning and simulation tool that never commands a real spacecraft is on the safe side of that line. Even if it weren't, the "published" exclusion below would still apply.

### 4.3 The "published" carve-out (EAR)

- **15 CFR 734.3(b)(3):** Information and software that "are published, as described in § 734.7" or "arise during, or result from, fundamental research" (734.8) are **not subject to the EAR** [40].
- **15 CFR 734.7(a):** Software is "published" when "made available to the public without restrictions upon its further dissemination". This includes "**posting on the Internet on sites available to the public**" [41].
  - A public GitHub repo under Apache-2.0 fits squarely.
  - Don't add "no foreign use" or "US persons only" restrictions; they would defeat this.
- **The CSR rule restates the same principle:** Items within 734.3 (published items; fundamental research) remain outside the EAR [47].
- **Encryption caveat (734.7(b)):** Published encryption software classified under 5D002 stays subject to the EAR unless the source code meets 742.15(b) [41][45].
  - **Since BIS's 29 March 2021 rule,** publicly available source code using **standard** cryptography (e.g., calling OpenSSL or TLS libraries for HTTPS) **no longer needs the email notification**. Only code implementing **"non-standard cryptography"** (proprietary or unpublished algorithms) must still be notified [44][75].
  - BIS's FAQ page still says publicly available encryption source code is not subject to the EAR "once the email notification per section 742.15(b) is sent" and doesn't mention the 2021 narrowing [43]. Treat the law-firm reading as **[VERIFY with ECO]**.
  - **Practical rule:** Never write your own crypto; use standard libraries.
  - Separately, the BIS FAQ notes that a *new* item does not become "publicly available" merely because it calls open-source code [43]. That is mostly relevant to closed products.

### 4.4 The ITAR "public domain" rule is narrower; don't rely on it

- **22 CFR 120.34** defines public domain as information that is published and generally accessible through listed channels:
  - newsstands, libraries, patents, open conferences;
  - "public release… after approval by the cognizant U.S. Government department or agency";
  - **fundamental research** at accredited US universities where results are ordinarily published [42].
- **The internet is not on the list.** A 2015/2016 State Department proposal to address internet posting was never finalised as far as we could find **[UNVERIFIED]**.
- **Lesson:** If something *were* ITAR technical data, **you could not make it legal by posting it yourself**. Keep anything ITAR-flavoured out of the project entirely.

### 4.5 Fundamental research exclusion

- Work done at US universities whose results are ordinarily published is excluded under both regimes [40][42].
- It is lost if the University or researchers accept publication restrictions, or sponsor-imposed access and dissemination controls [42].
- UChicago's policy is **not** to accept sponsored agreements with publication restrictions, precisely to keep this exclusion [55].
- If the project ever takes a grant or contract (DoD, NASA, a company), **read it for publication or foreign-national restrictions** before signing.

### 4.6 Hosting a service: sanctions and user data

- **OFAC sanctions:** Publishing code is one thing; *operating a service* for people in comprehensively sanctioned jurisdictions, or for listed parties, is another.
  - GitHub restricts some services for users in places such as Cuba, Iran, North Korea, Syria, Russia, Belarus and occupied regions of Ukraine. It keeps public open-source repositories available for personal use and holds specific OFAC licences (e.g., Iran) [50].
  - The list changes.
  - For a hosted version:
    - Add a Terms clause banning use from embargoed regions and by restricted parties.
    - Consider IP geo-blocking for comprehensively sanctioned regions.
    - Ask the ECO whether screening is needed.
    - Payments (donations) bring in more screening.
- **User-uploaded data (more realistic risk):** A team could type real design details of a sensitive spacecraft or payload into a hosted scenario. Examples are precise optical terminal parameters or a defence customer's spacecraft.
  - If that data is export-controlled, storing it on servers abroad, or letting foreign-national admins see it, could be an unlicensed export by *them*, and your service is part of the story.
  - **Mitigations:**
    - **Local-first design:** Scenarios are saved in the browser or as files. The server stores only what users choose to share.
    - A Terms clause: "Do not upload export-controlled (ITAR/EAR) or classified information."
    - US-region hosting.
    - A clear "public share = world-readable" warning.

### 4.7 How comparable projects handle it

| Project | Licence | Export notice? | What we found |
|---|---|---|---|
| **Basilisk** | ISC [1] | None in README or licence [8] | Its CONTRIBUTING.md says AI-assisted contributions must comply with "export-control" and other legal requirements [7] |
| **NASA GMAT** | Apache-2.0 [52] | None on GitHub README [52] | NASA policy (NPR 2210.1E) requires a Center Export Administrator assessment before any open-source release, and bars contributing ITAR/export-controlled/CUI material to open-source projects [51] |
| **NASA 42** | NASA Open Source Agreement (PDF in `License/`), with `HowToCite.txt`, `Credits.txt` [53] | None visible | Released through NASA's software release process [51] |
| **NASA SPICE** | NAIF rules | **Yes:** designated "Technology and Software Publicly Available (TSPA)". NASA's export official found it is not used for spacecraft design, fabrication or operations, so it is not ITAR-restricted. Derived products need their own designation [34] | The clearest model of an export statement |
| **Orekit** | Apache-2.0 [54] | None found | French/EU origin (CS GROUP) |
| **KeepTrack** | AGPL-3.0 [17] | None noted | — |

**Suggested README line (have the ECO approve it):**

> "This software is published as open source and made publicly available without restriction under 15 CFR 734.7; it is intended for education and preliminary mission analysis. It does not contain, and contributors must not add, ITAR-controlled technical data, classified information, or software for commanding spacecraft. Users are responsible for complying with export-control and sanctions laws when entering their own data."

### 4.8 Red-flag features: ask the ECO **before** building any of these

- Software that **commands or uplinks to a real spacecraft**, plans and executes real in-orbit maneuvers, or acts as an operations console (the 9D515.c / 9A004 territory) [47].
- **Flight software** or GNC code meant to run *on* a spacecraft, especially attitude or flight control laws specially designed for 9A515 spacecraft (9D515 territory) [47].
- **Operator training simulators** for "verification of operational procedures" of a specific spacecraft (9A004.f.2) [47].
- **SSA/SDA** analytics: tracking, characterising or targeting other nations' satellites; rendezvous and proximity operations against non-cooperative objects.
- **Military-specific capability:** ISR planning against targets, anti-satellite, missile trajectories, hardened or radiation-hardened design specifics, propulsion design detail beyond textbook level.
- **Detailed design data for real controlled hardware** (e.g., a specific laser terminal's export-classified parameters).
- **Anything built under a contract with publication or foreign-national restrictions.**

---

## 5. Other legal items

### 5.1 Terms of Use and warranty disclaimer

- Apache-2.0 §7–8 already disclaim warranty and liability for the *code*. A **hosted service** also needs short Terms of Use with:
  - no warranty, results "as is";
  - **"not for flight, safety, licensing or operational decisions; verify with independent tools"**;
  - limitation of liability;
  - acceptable use: no export-controlled or classified data, no sanctioned users, no abuse of data providers;
  - a user-content licence (so you can store and display scenarios);
  - a DMCA/takedown contact;
  - US (Illinois) governing law.
- Show a one-line banner on every results page: *"Simulation output. Validated components are labelled; see the Trust page."* This also supports the trust and validation strategy covered elsewhere in the research.
- Use a reputable open-source Terms template. Have a lawyer (or UChicago's law clinic) review it before accounts launch **[recommendation]**.

### 5.2 Privacy

- **Best option:** **no accounts in v1**. Scenarios are saved locally or exported as files; sharing happens through public links or GitHub. Privacy risk is then near zero.
- **If you add accounts:**
  - Collect the minimum (email, display name).
  - Publish a privacy policy, use a reputable auth provider, and keep no analytics trackers, or use privacy-friendly ones.
  - Allow deletion.
  - Use a 13+ age gate. COPPA applies to under-13s, and high-school teams may try the tool **[general knowledge]**.
- **GDPR:** It applies to a non-EU service that *offers services to people in the EU*, even free ones (Art. 3(2)(a)) [64]. "Mere accessibility" of a website is not enough; signs of targeting include EU languages or currencies, or mentioning EU users [65].
  - If you actively court EU student teams (likely), plan basic GDPR compliance: privacy notice, lawful basis, deletion and access rights, and possibly an EU representative (Art. 27) [65].
  - Local-first design makes this far easier.
- **FERPA:** It governs *schools* receiving US Department of Education funds and the "education records" they keep. It reaches a vendor only when the school outsources a function to it under "direct control", the "school official" exception [66].
  - A free public tool that students sign up for themselves is generally **not** subject to FERPA.
  - If a university or course formally adopts the hosted service and shares student records with you, you would need a FERPA-compliant agreement.
  - Don't market it as a gradebook or LMS.

### 5.3 Data-provider terms

- **Space-Track.org:**
  - The User Agreement: "The User agrees not to transfer any data or technical information received from this website… to any other entity without prior express approval."
  - Accounts are **individual** and may not be shared [58][59].
  - USSPACECOM gives "**express blanket approval for transfer/redistribution of basic SSA data**" (TLE/OMM, SATCAT, decay/reentry) "conditioned on appropriate citation" [58]. Anything beyond that needs an Orbital Data Request.
  - **Implications:**
    1. **Never embed one shared Space-Track login** in the app or server.
    2. Prefer CelesTrak for public GP/TLE data, or let each user enter their own Space-Track credentials client-side.
    3. Always cite the source on screen.
    4. Don't redistribute conjunction messages (CDMs) or other advanced data.
- **CelesTrak:**
  - The usage policy is about not hammering the servers: download each update once, poll directories at most once an hour, back off on errors [60]. It warns CelesTrak cannot serve "millions of users" without charging.
  - Our design implication: the server should **cache** CelesTrak data centrally (one fetch per update), not have every browser hit CelesTrak.
  - No explicit redistribution terms were found. Credit CelesTrak, and email Dr Kelso before bulk redistribution or a large launch [60].
- **Cesium ion:**
  - The Terms (updated Aug 2025) require the Cesium ion logo in the main window, forbid storing or redistributing ion data for offline use, and forbid operating ion "as a service for others" without the right licence [24].
  - The free Community plan is for "personal and non-commercial use" and "**unfunded** educational activities". **Funded educational research needs a paid account**, as does any organisation with more than $50K revenue or funding, or government work [25].
  - **Recommendation:** Make the app work fully **without ion**. Use CesiumJS (Apache-2.0) with bundled, self-hosted NASA Blue Marble imagery and Natural Earth vectors, and make ion an optional user-supplied token.
- **NAIF/JPL ephemerides:** Unmodified kernels may be redistributed; don't mirror the toolkit [34].

### 5.4 UChicago intellectual property: who owns the code?

- **The rule (Statute 18):** The University may own inventions, discoveries and software "supported by **substantial aid from University resources** or from funds the University administers".
  - It does **not** own student work merely because the student is enrolled or developed it while in residence.
  - Authors using substantial University support must disclose, "even if there is uncertainty" [61].
- **Which software counts:** UChicago treats "**device-like**" software (software "primarily intended and likely to result in the accomplishment of a task") as University-owned property *when Statute 18 applies*. "Textual" software is treated like published materials [62].
  - A simulation tool is device-like.
  - The policy promises it "will [not] be used to interfere with the free publication of research results" [62].
- **Graduate students** sign a patent assignment agreement. **Undergraduates in certain sponsored projects** sign one too [61].
- **Questions go first to the Polsky Center.** Disputes go to the Committee on Intellectual Property [61][63].
- **Practical advice:**
  1. Build on **personal laptops, personal cloud accounts and personal time**. Don't use lab servers, grant-paid compute, University-paid AI subscriptions or PULSE-A funds. **Keep a short log.**
  2. Keep the open-source project **separate from PULSE-A deliverables**. PULSE-A can be a *user*, not the *owner*.
  3. Before public launch, email the Polsky Center: describe the project and that it will be Apache-2.0 open source, and ask for written confirmation that Statute 18 doesn't apply (or that the University consents to the open-source release).
  4. If a class or independent study is involved, check the syllabus or agreement for IP terms.

### 5.5 Entity or fiscal sponsor

- **Now (v1):** No entity needed. Hold the GitHub org and domain personally. Add 1–2 co-maintainers as GitHub org owners so the project survives you.
- **When you take donations or grants:** Use a **fiscal sponsor** instead of forming a nonprofit.
  - **Open Source Collective:** A flat **10% host fee** on incoming funds; open-source software projects only [67].
  - **NumFOCUS:** Focused on scientific computing.
    - "Affiliated" projects stay legally separate and are a lower bar.
    - "Fiscally sponsored" projects need a higher bar: governance documents, a code of conduct, a 3–5 person oversight team, and often multi-institution leadership [68].
    - Fees on grants are reportedly around 15% **[UNVERIFIED for current terms]**.
  - Both let US donors make tax-deductible gifts.
- **Later:** If you run a sizeable hosted service, take paid contracts, or want liability protection, form an LLC (cheap) or a nonprofit.
  - Consider **registering your own trademark**: Classes 9 and 42, a few hundred dollars per class in USPTO fees **[UNVERIFIED current fee]**.
  - Adopt a KeepTrack-style trademark policy: "'powered by X' OK; no X in your product name".

---

## 6. Action checklist

**Before writing code**
- [ ] Shortlist 3 names; run the Section 1.4 process; reserve the GitHub org, PyPI and npm names, and a .org/.dev domain.
- [ ] Decide the licence (recommended: Apache-2.0 for code, CC-BY-4.0 for docs, CC0 for examples).
- [ ] Email the **UChicago Export Control Office** (exportcontrol@uchicago.edu; [policy page](https://ura.uchicago.edu/policy-library/export-controls-compliance), [guidance](https://ura.uchicago.edu/policy-library/export-control-guidance-procedures), [FAQ](https://ura.uchicago.edu/resource-library/export-controls-frequently-asked-questions)) with a one-page description. Ask them to confirm "published / not subject to EAR" and review the README export line [55][56][57]. They also run export-control drop-in hours.
- [ ] Email the **Polsky Center** about Statute 18 and get written confirmation (Section 5.4) [61][63].
- [ ] Optional but kind: email AVS Lab / Prof. Schaub to introduce the project and confirm they're happy with "powered by Basilisk" wording.

**When creating the repo**
- [ ] `LICENSE` (Apache-2.0), `NOTICE` (Section 3.2), `third_party/basilisk/LICENSE` (ISC text), Basilisk's `LICENSES/` folder.
- [ ] `CONTRIBUTING.md` with **DCO** sign-off (install the DCO GitHub app), a code of conduct, and the rules "no ITAR/controlled data" and "no copying GPL/AGPL code".
- [ ] A licence scanner in CI; add a `CITATION.cff` for your project that also lists the Basilisk paper.
- [ ] README: trademark disclaimer, "not affiliated", export statement (ECO-approved), "not for flight decisions".

**Before any hosted public service**
- [ ] Terms of Use and Privacy Policy (Section 5.1–5.2); local-first storage by default.
- [ ] Server-side CelesTrak caching that respects the usage policy; no shared Space-Track credentials.
- [ ] No Cesium ion dependency by default; an in-app "Data & Credits" panel.
- [ ] Sanctions clause plus a geo-block decision (with the ECO); US hosting region.
- [ ] A "Trust" page labelling which models are validated against Basilisk's tests.

**Ongoing**
- [ ] Re-check with the ECO before adding any Section 4.8 red-flag feature.
- [ ] Watch the CSR rule (effective 1 Jun 2027) and the ITAR companion rule.
- [ ] Re-run name and trademark checks before any rebrand or registration.
- [ ] When money arrives: fiscal sponsor (OSC or NumFOCUS); later an LLC or nonprofit and your own trademark.

---

## Sources

1. Basilisk LICENSE (ISC), AVSLab/basilisk — https://github.com/AVSLab/basilisk/blob/develop/LICENSE
2. Basilisk documentation home (v2.12.x) — https://avslab.github.io/basilisk/
3. Basilisk "Related Publications" page — https://avslab.github.io/basilisk/relatedPublications.html
4. Kenneally, Piggott, Schaub (2020), JAIS, DOI page — https://doi.org/10.2514/1.I010762 (AIAA: https://arc.aiaa.org/doi/10.2514/1.I010762)
5. "About Vizard", Basilisk docs (ISC source; binaries CC BY 4.0) — https://avslab.github.io/basilisk/Vizard/Vizard.html
6. AVSLab/vizard repository — https://github.com/AVSLab/vizard
7. Basilisk CONTRIBUTING.md (AI-assisted development section) — https://github.com/AVSLab/basilisk/blob/develop/CONTRIBUTING.md
8. AVSLab/basilisk repository (README, LICENSES/, release v2.12.2 of 2026-11-01 via GitHub API) — https://github.com/AVSLab/basilisk
9. USPTO TSDR, Serial 90209873 / Reg. 6489857, SEDARO TECHNOLOGIES — https://tsdr.uspto.gov/statusview/sn90209873
10. USPTO TSDR, Serial 90209881 / Reg. 6489858, SEDARO TECHNOLOGIES (design) — https://tsdr.uspto.gov/statusview/sn90209881
11. AGI Terms of Use (lists STK®, Satellite Tool Kit® as AGI trademarks; Sept 2022 version per search snippet) — https://www.agi.com/legal/tou
12. Wikipedia, "Systems Tool Kit" — https://en.wikipedia.org/wiki/Systems_Tool_Kit
13. Ansys Trademarks List — https://www.ansys.com/content/dam/legal/ansys-trademarks-list.pdf
14. INTA Bulletin, "Not All Is Fair (Use) in Trademarks and Copyrights" — https://www.inta.org/INTABulletin/Pages/NotAllIsFair(Use)inTrademarksandCopyrights.aspx
15. New Kids on the Block v. News America Publishing (case summary, Harvard Berkman) — https://cyber.harvard.edu/metaschool/fisher/domain/tmcases/newkids.htm
16. Wikipedia, "Nominative use" — https://en.wikipedia.org/wiki/Nominative_use
17. KeepTrack repository (AGPL-3.0; trademark policy) — https://github.com/thkruz/keeptrack.space
18. Wikipedia, "Basilisk (web browser)" — https://en.wikipedia.org/wiki/Basilisk_(web_browser)
19. Basilisk PDE solver (S. Popinet, GPL) — https://basilisk.fr/
20. Razer Basilisk mouse line — https://www.razer.com/pc/gaming-mice/basilisk-line
21. USPTO Trademark Search — https://tmsearch.uspto.gov/
22. Apsis Space ("Web-native mission design and orbital analysis") — https://apsisspace.com/
23. CesiumJS LICENSE.md (Apache-2.0) — https://github.com/CesiumGS/cesium/blob/main/LICENSE.md
24. Cesium ion Terms of Service (updated Aug 2025) — https://cesium.com/legal/terms-of-service/
25. Cesium ion pricing / Community plan — https://cesium.com/platform/cesium-ion/pricing/
26. Cesium Content Usage and Attribution Guide — https://cesium.com/learn/ion/content-usage-and-attribution-guide/
27. "Cesium Joins Bentley Systems" (Sept 2024) — https://cesium.com/blog/2024/09/06/cesium-joins-bentley/
28. FSF, Various Licenses and Comments — https://www.gnu.org/licenses/license-list.html
29. Apache Software Foundation, Apache License v2.0 and GPL Compatibility — https://www.apache.org/licenses/GPL-compatibility.html
30. FSF, License Compatibility and Relicensing — https://www.gnu.org/licenses/license-compatibility.en.html
31. GNU Affero General Public License v3 (Section 13) — https://www.gnu.org/licenses/agpl-3.0.html
32. Developer Certificate of Origin v1.1 — https://developercertificate.org/
33. US Copyright Office, Copyright and AI Part 2: Copyrightability (Jan 2025) — https://www.copyright.gov/ai/Copyright-and-Artificial-Intelligence-Part-2-Copyrightability-Report.pdf
34. NAIF SPICE rules (redistribution, acknowledgement, TSPA export designation) — https://naif.jpl.nasa.gov/naif/rules.html
35. Natural Earth Terms of Use — https://www.naturalearthdata.com/about/terms-of-use/
36. OpenStreetMap Copyright and License — https://www.openstreetmap.org/copyright
37. OSMF Attribution Guidelines — https://osmfoundation.org/wiki/Licence/Attribution_Guidelines
38. NASA, Blue Marble: Next Generation — https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/
39. NASA Images and Media Usage Guidelines — https://www.nasa.gov/nasa-brand-center/images-and-media/
40. 15 CFR 734.3 (Items subject to the EAR; (b)(3) exclusions) — https://www.law.cornell.edu/cfr/text/15/734.3
41. 15 CFR 734.7 (Published) — https://www.law.cornell.edu/cfr/text/15/734.7
42. 22 CFR 120.34 (ITAR public domain) — https://www.law.cornell.edu/cfr/text/22/120.34
43. BIS, Encryption items not subject to the EAR — https://www.bis.gov/learn-support/encryption-controls/encryption-items-not-subject-to-ear
44. Goodwin, "Spring Cleaning: Commerce Eliminates Certain Reporting Requirements for Encryption Software" (Mar 2021) — https://www.goodwinlaw.com/en/insights/publications/2021/03/03_31-spring-cleaning-us-department-of-commerce
45. 15 CFR 742.15 (Encryption items) — https://www.law.cornell.edu/cfr/text/15/742.15
46. BIS IFR, Revisions to Space-Related Export Controls (23 Oct 2024) — https://www.federalregister.gov/documents/2024/10/23/2024-23958/export-administration-regulations-revisions-to-space-related-export-controls
47. BIS IFR, Combined Space Reform (CSR), published 21 Dec 2026, effective 1 Jun 2027 (9D515.c text; Topic 49 response; 9A004; 734.7 restatement) — https://www.federalregister.gov/documents/2026/12/21/2026-25903/export-administration-regulations-combined-space-reform-csr ; public-inspection PDF: https://public-inspection.federalregister.gov/2026-25903.pdf
48. Office of Space Commerce, "Commerce, State Modernize U.S. Space-Related Export Controls" — https://space.commerce.gov/commerce-state-modernize-u-s-space-related-export-controls/
49. Dept. of Commerce, Introduction to U.S. Export Controls for the Commercial Space Industry (2017) — https://www.space.commerce.gov/wp-content/uploads/2017-export-controls-guidebook.pdf
50. GitHub and Trade Controls — https://docs.github.com/en/site-policy/other-site-policies/github-and-trade-controls
51. NASA NPR 2210.1E, Release of NASA Software, Chapter 3 — https://nodis3.gsfc.nasa.gov/displayDir.cfm?Internal_ID=N_PR_2210_001E_&page_name=Chapter3
52. NASA GMAT repository (Apache-2.0) — https://github.com/nasa/GMAT
53. NASA 42, License folder (NOSA, HowToCite, Credits) — https://github.com/ericstoneking/42/tree/master/License
54. Orekit licence (Apache-2.0) — https://www.orekit.org/license.html
55. UChicago URA, Export Controls Compliance — https://ura.uchicago.edu/policy-library/export-controls-compliance
56. UChicago URA, Export Control Guidance & Procedures — https://ura.uchicago.edu/policy-library/export-control-guidance-procedures
57. UChicago URA, Export Controls FAQ — https://ura.uchicago.edu/resource-library/export-controls-frequently-asked-questions
58. Space-Track.org Documentation (User Agreement; ODR; blanket approval for basic SSA data) — https://www.space-track.org/documentation#/user_agree
59. Space-Track.org account creation / user agreement — https://www.space-track.org/auth/createAccount
60. CelesTrak Usage Policy — https://celestrak.org/usage-policy.php
61. UChicago Student Manual, Inventions and Discoveries (Statute 18) — https://studentmanual.uchicago.edu/university-policies/inventions-and-discoveries/
62. UChicago URA, Patents & Software (device-like software) — https://ura.uchicago.edu/policy-library/patents-software
63. Polsky Center, Tech Commercialization Policies — https://polsky.uchicago.edu/tech-commercialization/policies/
64. GDPR Art. 3, Territorial scope — https://gdpr-info.eu/art-3-gdpr/
65. EDPB Guidelines 3/2018 on territorial scope — https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_3_2018_territorial_scope_after_public_consultation_en_1.pdf
66. US Dept. of Education, Responsibilities of Third-Party Service Providers under FERPA — https://studentprivacy.ed.gov/sites/default/files/resource_document/file/Vendor%20FAQ.pdf
67. Open Source Collective, Fees — https://docs.oscollective.org/welcome-and-introduction-to-osc/fees
68. NumFOCUS, Projects Overview (sponsored vs affiliated) — https://numfocus.org/projects-overview
69. PULSE-A Concept of Operations (arXiv 2506.20014) — https://arxiv.org/html/2506.20014v1
70. UChicago News, "NASA selects UChicago undergraduates' proposal to build a 'nano-satellite'" — https://news.uchicago.edu/story/nasa-selects-uchicago-undergraduates-proposal-build-nano-satellite
71. SmallSat 2025, "Development of a Compact Optical Communications Terminal for the PULSE-A CubeSat" — https://digitalcommons.usu.edu/smallsat/2025/all2025/56/
72. UChicago Space Program, CubeSat Division — https://www.uchicagospaceprogram.org/cubesat
73. PULSE-A paper (arXiv 2507.05684) — https://arxiv.org/html/2507.05684v1
74. Basilisk docs (older host; name origin statement, credits) — https://hanspeterschaub.info/basilisk/index.html
75. Kelley Drye, "BIS eliminates most reporting requirements for open source and mass market encryption" (Mar 2021) — https://www.ustrademonitor.com/2021/03/bis-eliminates-most-reporting-requirements-for-open-source-and-mass-market-encryption/
76. Name screens: Halyard Project — https://halyard.space/ ; Orbiteer — https://orbiteer.space/ ; Optimal Satcom MissionForge — https://www.optimalsatcom.com/missionforge/
77. Name screens: OrbitDeck — https://github.com/prstoetzer/OrbitDeck ; Orbitarium — https://orbitarium.org/
78. Name screens: Periapsis Labs — https://periapsislabs.com/ ; periapsis sandbox — https://github.com/dsribalaji/periapsis
79. Name screens: Sunsight Instruments — https://www.sunsight.com/ ; Skyfold — https://skyfold.com/en-US/blog/featured-project-sap
80. Name screens: Sunpoint Software Inc (Bloomberg profile) — https://www.bloomberg.com/research/stocks/private/snapshot.asp?privcapid=100793573
81. Name screens: StationKeep LLC patent note — https://www.swansonreed.com/patent-of-the-month/maine/2026-01/
82. Name screens: analemma Python package — https://analemma.readthedocs.io/en/stable/
83. Name screens: Orbitwright Blender models — https://github.com/sort-tech/orbitwright-blender
84. Name screens: Perfocal (near-spelling of Perifocal) — https://www.crunchbase.com/organization/perfocal
