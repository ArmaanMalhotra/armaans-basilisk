# LONG RUN: rebuild Armaan's Basilisk as a two-tab tool, Build and View

You are working in the `armaans-basilisk` repo. The owner is not a programmer and will be away for about a day. Work on your own, make your own decisions and log them. Do not stop to ask questions.

**First action:** create the branch below, save this whole prompt word for word to `docs/redesign/SPEC.md`, and commit it. Re-read that file every time you resume or your context is compacted. Then read `README.md`, `frontend/src/App.tsx`, `frontend/src/pages/Editor.tsx`, `frontend/src/pages/Results.tsx`, `frontend/src/components/CesiumView.tsx`, `armaans_basilisk/schema.py`, `armaans_basilisk/exports.py` and `scripts/build_demo.py`.

## 1. The goal

Today the site has 10 tabs, about 150 possible settings and far too many buttons. The owner cannot follow his own tool. Rebuild the interface so that someone can:

1. **Build** a satellite and watch it change beside the inputs as they type.
2. Click **View** and see that same satellite flying around the Earth, with one clear message about what is holding the design back.
3. Scroll down for the engineering detail.

**Who it is for:** founders, early-stage space startups, and student or company engineering teams who want to test and picture a satellite idea quickly. A smart person with no space background should understand every screen. An aerospace engineer should find nothing wrong or dumbed down.

**The test for every decision:** would a first-time visitor understand this in five seconds, and would an engineer trust it?

The physics engine is good. This job is about the interface. Do not rewrite the engine.

## 2. Decisions already made by the owner

- Two tabs only: **Build** and **View**.
- Build has a **Simple** mode (about 20 inputs) and an **Advanced** mode (every setting, in opening menus). Advanced must be as clear as Simple.
- The 3D satellite sits on the right in both modes and updates live.
- The tool covers **CubeSats and small satellites**, from 1U up to about 200 kg.
- **On the public website**, visitors can change anything on Build and see the satellite react. Going from Build to View with their own design needs the local install. The preloaded demos open in View straight away. Do not build a hosted server and do not fake results.
- The best parts of the other tabs move into View. The rest leave the interface, but **their code stays in the repo**.
- **3D look: mission control.** A simple, near-black Earth with a clear outline, and dots for ground stations and other important points. Detail goes where it matters: the satellite, the stations and the links between them. You must be able to see data leaving the satellite's actual antenna.

## 3. Ground rules

- Work on a new local branch, `redesign-build-view`. Run `git fetch` and `git status` first. If there is uncommitted work, commit it unchanged as the first commit on the branch. If local `main` is behind `origin/main`, fast-forward it. If they have diverged, branch from local `main` and log it.
- **Never push, merge to main or deploy.** A push to main publishes the live site automatically.
- Do not delete Python engine code, tests, research or validation files. Retired pages move to `frontend/src/legacy/` and are left out of the build.
- Old scenario files must still open. The schema rejects unknown fields, so any new field needs a sensible default, a line in `upgradeScenario`, and a test that loads all the old examples.
- New packages are allowed only if they are needed, well maintained and MIT, ISC, BSD or Apache licensed. Expected: `three`, and a small public-domain coastline file bundled into the repo. No API keys, paid services, accounts, trackers or files loaded from other sites.
- Before every commit run: `npm run typecheck`, `npm run build`, the frontend tests, and the `pytest` files your change touches. Run the full `pytest` and `armaans-basilisk validate` at the end of each milestone. All 24 validation checks must still pass.
- The folder may sit in iCloud. If a read fails with "Resource deadlock avoided", run `brctl download <path>`, wait and retry.
- Every number on screen must come from a calculation or a user input. Never invent, hard-code or smooth a number.

## 4. Staying on track

Keep `docs/redesign/PROGRESS.md` with: Backlog (ranked), In progress, Done (with commit hashes), Blocked (and why), Decisions I made, Needs the owner. Update it after every commit.

- Work in slices of 30 to 60 minutes. Each slice ends in a working commit.
- If a slice fails twice, move it to Blocked and pick the next one.
- If you hit a usage limit and have a tool that can schedule a wake-up, schedule one for just after the reset with the text: "Resume: read docs/redesign/SPEC.md and docs/redesign/PROGRESS.md and continue." If you have no such tool, bring both files up to date before you stop.
- On every resume: read both files, run `git status` and `git log -5`, run the checks, then continue.

## 5. The page frame

- Header: product name, **Build**, **View**, one **Open** menu, one **⋯** menu. Nothing else.
- **Open** holds: the demos, my saved designs, open a file (YAML, JSON or Satsheet).
- **⋯** holds: save, download the design file, install the engine, how accurate is this, about.
- Remove "Share link", "Connect engine", the Form/YAML switch, the sample mission banner, and the separate Run, Monte Carlo and Sweep buttons. If a local engine is running, connect to it silently and show a small "Engine ready" dot.
- At most one main button on any screen. On Build it is **View this satellite**.
- Old links such as `#/run/...` should redirect to the matching View page.

## 6. Build tab

Left side: inputs, about 40% of the width. Right side: the satellite, always in sight while the inputs scroll.

### Simple mode: about 20 inputs in 7 groups

| Group | Inputs |
|---|---|
| **Orbit** | Altitude; orbit type (passes over at the same time each day / follows the space station's angle / over the poles / custom angle); local time of day it passes over, shown only when it applies |
| **Body** | Size (1U, 3U, 6U, 12U, 16U, about 50 kg, about 100 kg, about 200 kg); mass, filled in from size |
| **Solar panels** | Layout (on the body / two wings / four wings); total area in m²; cell type |
| **Pointing** | What it normally faces: the Sun, the Earth, or tumbling with no control |
| **Power** | Battery size; power that is always on |
| **Payload** | Type (camera, radar, radio, laser link, sensor); side it is mounted on; power; data rate; when it runs |
| **Radio** | Type (UHF, S-band, X-band); download speed; transmit power; storage |
| **Places** | Ground stations and targets, picked from a small map or a list |

Merge or reword to keep it near 20. Everything else uses a documented default. Put every default, with its source, in one file, `frontend/src/model/defaults.ts`.

- **Solar area:** people type or drag one total area. Work out the wing shape from the layout and body size, so 6 m² to 9 m² visibly lengthens the wings. Scale the slider range to the body size. Warn, but do not block, when the area looks unrealistic for that body.
- Use sliders with a number box for quantities, and picture buttons for choices such as layout.
- Sizes beyond 12U are new. Add them to the schema with typical dimensions, mass and inertia taken from public sources, and record those sources.

### Advanced mode

- Use the **same groups in the same order** as Simple, as opening menus. One is open at a time by default.
- Each closed menu shows a one-line summary of what is inside, such as "Two wings, 0.14 m², up to 54 W".
- Inside a menu, the common settings come first, then a "Fine detail" fold for the rest. Two extra menus at the end: **Things that go wrong** (failures) and **Simulation settings** (time step, gravity, drag, random runs).
- **Every one of the schema's settings must be reachable.** Create one registry file that lists each setting with: plain label, engineering name, unit, one-sentence explanation, sensible range, default, group, and whether it is common or fine detail. Generate the form from it. Add a test that fails if a schema field is missing from the registry.
- Combine measurements where one number will do. For example, work out the three inertia values from size and mass, and let people override them in Fine detail. Panels and power users stay as short lists you can add to.
- Simple and Advanced edit the same design. If someone sets something in Advanced that Simple cannot show, Simple displays "Custom, set in Advanced". It must never overwrite it. Test switching back and forth on every demo.

### The live satellite

- Build it in Three.js from the design: body, solar wings or body panels, payload (a lens for a camera, a flat panel for radar, a small telescope for a laser), antenna (rod for UHF, patch for S-band, small dish or patch for X-band), and battery visible when that group is open.
- Mission control look: dark background, crisp edges, clean materials, a size marker in cm or m, and slow rotation that stops when the user drags.
- **Every relevant input must cause a visible change**, animated over about 0.3 seconds. Panel area changes the wings. Battery size changes the battery. Pointing turns the satellite against small Sun and Earth arrows. Payload side moves the payload. Radio type changes the antenna.
- Hovering over an input highlights its part. Clicking a part opens its group.
- Beside the satellite show four live readouts at most: power in against power used, how long the battery lasts in Earth's shadow, data collected against data sent per day, total mass. Colour them good, tight or not enough, and use a word or icon as well as colour.
- These readouts are quick estimates, so label them "Quick estimate". Calculate them in the browser with standard formulas. Write a test comparing them with the full Basilisk result for every demo. Aim for within 10%. If one cannot reach that, explain why in the tooltip and in PROGRESS.md.
- Dragging a slider must feel instant: the satellite and readouts update in under 100 ms.

### Clicking "View this satellite"

- **Engine running:** run Basilisk, show real progress, then open View. A 48-hour mission takes about 6 seconds.
- **Website, unchanged demo:** open its saved result at once.
- **Website, changed design:** show one short panel: "To fly your own design, run the free engine on your computer." Give the copyable install commands, a button that downloads the design file, and a second option to see the original demo fly. Keep their design. No error styling.

## 7. View tab, first screen: the hook

It fills the whole window on load, with no scrolling needed. The globe takes the right two thirds and text takes the left third.

### Left side

1. The satellite's name.
2. **One verdict sentence** on the biggest problem or, if there is none, the tightest margin. Example: "Your data is piling up. The satellite collects 6.5 GB a day but can only send down 2.8 GB."
3. **One suggested fix with a number,** such as "A download speed of about 5 Mbit/s would clear it." Find it by actually testing alternatives with the engine, never by guessing. Reuse the sweep code.
4. Three or four key numbers, no more. Choose the ones that matter for this design.
5. **One line on chance of failure:** "Worked in 98 of 100 test runs with small random changes." Start this automatically in the background after the main run and fill it in when ready.
6. A quiet hint to scroll for the detail.

Rank problems in a documented, tested order: runs out of power, then loses data, then data backlog, then too little ground contact, then comes down too early or stays up too long.

### Globe

- **Earth:** near-black sphere, thin clear coastlines, a soft edge glow and a visible day and night side. No satellite photo texture.
- **Orbit:** one clean line, brighter in sunlight and dimmer in shadow.
- **Satellite:** the exact model from Build. When zoomed out, draw it larger than life so it reads as a satellite and never as a dot. Zooming in moves smoothly to a close view where you can orbit around it with the Earth behind. Say somewhere that it is enlarged when zoomed out. Double-click or a small button moves between "Whole orbit" and "Close up".
- **Ground stations and targets:** crisp labelled dots. A station lights up when it is in contact. Hovering shows its name, the next pass and data received.
- **Data beam:** it starts at the antenna on the model and ends at the station, with small pulses moving down it. Pulse speed or density follows the real data rate. It appears only when the simulation says data is being sent. Draw a narrow beam for a directional antenna and a wide cone for a simple one. If the antenna is not facing the station, show that honestly.
- A slim time bar with play, pause and speed. Mark shadow periods, passes and failures on it.

### Layer switches

At most six small switches, with Data and Solar on at the start:

1. **Data:** beams, stations and how full the storage is.
2. **Solar power:** rays from the Sun, with each panel glowing by the power it is making at that moment, falling to nothing in shadow. Show live watts.
3. **Battery:** charge level and which parts are switched on now.
4. **Camera view:** the patch of ground the payload can see, and when it is working.
5. **Earth's shadow:** the shadow the satellite flies through.
6. **What if:** switch between the original result and saved alternatives (the suggested fix, a dead panel, a lost station).

All of these must be driven by the simulation output. Extend `viz_payload` with what is missing: Sun direction, power per panel, data rate, storage, loads on or off, antenna direction. Keep the file for each demo small enough to load quickly.

### Which 3D library

Default: use Three.js for the globe as well, so both tabs share one satellite model and one look. Cesium is large and its photo-style globe is not needed. Spend at most 90 minutes on a trial that proves: correct satellite and station positions against the existing data, smooth zoom from the whole Earth to a 30 cm satellite without shaking, and a beam that stays fixed to the antenna. If that fails, keep Cesium, restyle it, and load the Build model into it. Log the choice and the evidence. If you switch, check station contact times and positions against the old view with a test.

## 8. View tab, below the first screen: the detail

Each section title is a question. Each graph has a one-sentence finding above it, written from the actual result. **No more than eight graphs are visible by default.** If you cannot say what decision a graph helps with, cut it or put it in "All engineering data".

1. **Will the battery last?** Charge over time, with shadow periods shaded and the lowest point marked.
2. **Where does the power go?** Made, used and lost, and which parts use the most.
3. **Does the data get down?** Collected, sent and stored over time.
4. **When can we talk to it?** Contact timeline by station, the longest gap, and which extra station would help most (reuse the station planner).
5. **What could go wrong?** Results of the random runs, the input that matters most, and the worst cases from the design review as a short table.
6. **How long will it stay up?** Years until it falls back to Earth, against the US five-year rule. This is all that remains of the licensing page.
7. **Can I trust this?** What is checked, what is simplified and what is left out, in plain words, with a link to the full validation report.

Finish with two closed panels: **All engineering data** (the remaining useful graphs and tables, tidied) and **Downloads** (one menu with all existing export formats).

Clicking a moment on any graph moves the globe to that time.

## 9. Demos

Ship five, each telling one clear story. Show them as cards with a small picture of the satellite and one line of text. Someone who opens the site for the first time lands on Build with the first demo already filled in.

1. **6U Earth imager:** collects more than it can send. Fix the current example, which wrongly counts night-time photos, by setting a minimum Sun height for each target.
2. **3U laser link,** the existing PULSE-A-like example. Keep the wording "inspired by" and "not team data".
3. **3U tumbling after launch:** will it survive until someone gets control?
4. **About 100 kg radar satellite** with several square metres of panels: power is the problem.
5. **A design that fails:** its battery runs out, so people see what a bad result looks like.

Check each story against the real simulation. If the result does not support the story, change the design or the story, never the numbers. Use realistic values from public sources and record them. Mark all demos as illustrative.

For every demo, `scripts/build_demo.py` must also save the suggested fix, the random runs and at least one failure case, so the What if switch works on the public site.

## 10. Known faults to fix

- The results page goes blank in browsers without 3D graphics. Show the text and graphs with a short note in place of the globe.
- The 6U example reports its lowest battery charge as 85% in every random run, because that is just its starting charge. Report the deepest dip after the battery has settled instead. Check every verdict and random run result for the same mistake.
- Example 01 has no conversion losses set, so its power results are optimistic. Use textbook values and say so.
- Large numbers are hard to read. Use GB, hours and days where they fit, and no more than three significant figures on the first screen.

## 11. Writing

Write as a clear-headed engineer talking to a colleague. Apply this to every label, tooltip, error and heading.

- Short sentences and everyday words. Give the engineering term after the plain one when it helps: "Local time it passes over (LTAN)", "Deepest battery dip (depth of discharge)".
- Say what happens and what to do: "The battery runs flat after 9 hours. Add panel area or cut power use."
- One idea per sentence, sentence case for headings, units on every number.
- Do not use: seamless, robust, powerful, leverage, unlock, insights, comprehensive, elevate, journey, delve, "it's not just X, it's Y", exclamation marks, or emoji as icons. Avoid em dashes.
- No text that explains the interface itself. If a screen needs instructions, simplify the screen.
- No paragraph over two sentences outside "Can I trust this?".

At the end, list every piece of interface text in `docs/redesign/COPY.md`, read it top to bottom, and cut at least a fifth.

## 12. Design

- One dark theme, near-black. One accent colour, plus one colour for each of power and data, used the same way on the globe and in the graphs. Good, tight and not-enough colours are kept for those meanings only.
- Generous spacing, one font family, no more than four text sizes. Few boxes and borders.
- Works at 1440×900, 1280×720 and on a phone (satellite on top, inputs below).
- Keyboard usable, readable contrast, and respects the reduced-motion setting.
- Aim for a smooth 60 frames a second on a MacBook Air and a first load under 3 seconds on normal broadband.

## 13. Order of work

1. **Audit.** Write `docs/redesign/AUDIT.md`: every current setting, button, graph and page, marked keep, merge, move to Advanced or retire, with a reason. Take "before" screenshots.
2. **Setting registry, defaults and schema additions,** with tests.
3. **Satellite model component,** then Build in Simple mode with one demo. This matters most, so make it excellent before moving on.
4. **3D library trial,** then the globe with the satellite, orbit, stations and data beam.
5. **View first screen:** verdict, fix finder, random runs, layer switches, time bar.
6. **View detail sections.**
7. **Advanced mode.**
8. **All five demos,** the changed-design path on the website, and the new frame with old pages retired.
9. **Known faults, writing pass, phone layout, speed.**
10. **README** rewritten to match, with new screenshots.

If you finish early, go round again: take fresh screenshots, find the ten weakest things and fix them. Do not add new tabs or features. Improving and removing always beats adding.

## 14. Checking your work

- Add Playwright tests in headless Chromium with software 3D rendering switched on. Cover: each demo opens in View; changing panel area from 6 m² to 9 m² on the radar satellite changes the wings and the power readout; Simple to Advanced and back loses nothing; a changed design on the website shows the install panel; the page still works without 3D graphics.
- After each milestone, save screenshots to `docs/redesign/screenshots/` at all three sizes. **Open and look at them.** Write down what looks crowded, unclear or ugly, then fix it.
- After milestones 3, 5, 7 and 9, start a separate reviewer agent, if you can, that has not seen your work. Give it only the running site or screenshots, and these two roles: (a) a founder with no space background who has 60 seconds; (b) an aerospace engineer looking for errors. Fix what they find. If you cannot start one, do both reviews yourself and write them up.
- Test the no-engine website build as well as the local version.

## 15. Done means

- [ ] Two tabs, two menus and one main button per screen.
- [ ] Simple has roughly 20 inputs, and Advanced reaches every schema setting.
- [ ] Every relevant input visibly changes the satellite straight away.
- [ ] View's first screen fits at 1440×900 and 1280×720 without scrolling, and states one problem and one tested fix.
- [ ] You can zoom from the whole Earth to the satellite you built and see data leave its antenna.
- [ ] No more than eight graphs by default, each with a finding.
- [ ] Five demos work on the static site with no engine.
- [ ] Old scenario files still open, all tests pass, and validation is 24 of 24.

## 16. Report

Keep `docs/redesign/REPORT.md` current throughout, in plain English for a non-programmer:

1. What changed, in five lines, with before and after screenshots.
2. How to see it: the exact commands to run it locally, then what to click, in under five minutes.
3. Decisions I made that you might want to reverse.
4. What is unfinished or weak. Be honest.
5. What needs you.
6. How to publish it, with a warning that pushing main updates the live site, and how to throw it all away.
