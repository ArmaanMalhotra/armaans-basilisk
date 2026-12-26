# Progress

Read `SPEC.md` first, then this file.

## How to work on this (for a resumed session)

- Edit in the repo. Build and test in a mirror outside iCloud, because iCloud evicts `.venv` and `node_modules`.
- Node comes from nvm: `. ~/.nvm/nvm.sh`.

## In progress

Nothing. All ten milestones are done, and so is the follow-up below.

## Backlog (ranked)

1. Another round of the ten weakest things, if there is time

## Done

| What | Commit |
|---|---|
| Carried over the uncommitted browser-engine work, unchanged | `79b6b66` |
| Saved the specification | `0f90d12` |
| 1. Audit and "before" screenshots | `f137d19` |
| 2. Setting registry, defaults, schema additions, design model, quick estimate, five demo designs, tests | `c03b5ef` |
| Milestone 3: Build in Simple mode with the live satellite | `eecbcab` |
| Milestone 3 review: 12 findings fixed on Build. Engine: verdict, tested fix, random runs, what-if cases, compact flight data, demo builder | `3dfadca` |
| Milestone 4: Three.js globe with the satellite, orbit, stations and data beam, tested against the old view | `495fe2d` |
| Milestones 5 to 8: View's text, What if, seven detail sections, menus, install panel, old links, Advanced mode, browser tests for all of it | `514288b` |
| Milestone 9, first half: 23 review findings fixed, a fifth of the text cut, phone layout | `155092a` |
| Browser tests in the engines of Chrome, Safari and Firefox; REPORT.md | `ed0cd17` |
| Milestone 9, second half: 25 more findings fixed | `18aefed` |
| Milestone 10: README pictures, final screenshots, built site, faster flights | `6c3f524`, `e7f669e` |
| Follow-up: designs fly in the browser, a Starlink-style satellite replaces the laser demo | see `git log` |

## Blocked

Nothing.

## Decisions I made

1. **Reversed after milestone 10, at the owner's request: designs fly in the browser again.** All files now come from our own site, which removes the reason below. See "Flying in the browser" at the end. The first decision was: **The in-browser simulator is retired from the site.** The uncommitted work on `main` let visitors run their own designs inside the page. The spec says a changed design needs the local install, and that nothing may load from other sites; that engine loads from a CDN. The code stays in the repo and its tests still run.
2. **New demos live in `armaans_basilisk/demos/`.** The eight old examples stay in `examples/`, because the tests and the validation suite use them.

3. **Radar demo asks for more than a real radar would.** Real ones run for minutes per orbit. This one wants the whole daylight half, which is what makes power the problem. The file says so.
4. **Quick estimate.** The browser runs a small simulation of its own on a simplified orbit. Against Basilisk it is within 10% on every demo, usually 1 to 3%. The largest gap is data the 6U imager can send (9%), because the estimate guesses how long each turn takes.

## Needs the owner

See section 5 of `REPORT.md`.

### Review after milestone 3, and what changed

| Found | Changed |
|---|---|
| A very low orbit was accepted without comment | A note says how long drag lets it stay up; impossible orbits are blocked with a reason |
| "Longest shadow" was only right for the start date | It is now the longest of the whole year |
| Size gave different results depending on click order | A size always sets its usual mass, panel area and battery |
| Storage had no visible effect | The data readout says when storage fills up and how much is lost |
| Big satellites were cropped, wing span measured the wrong pair | The camera refits, the longest pair is measured |
| Odd values passed silently | Notes for very light mass and very fast radios |
| Readouts gave numbers, not answers | They lead with "spare", "short", "too much", and clicking one opens the inputs that change it |
| The laser's own data link looked simulated | A note says only its power and aim are |

### Decisions in this step

- A fix must clear the problem with 10% to spare, and is the smallest of the values tried. All values are full simulations.
- The random runs use the design's own spreads, or a short list of usual ones (`insight.spreads`) if it has none.
- The next ground station is chosen by flying the mission again with each place added, not with a separate planner.
- Downloads on the website have one row every 30 s (10 s for the tumbling satellite) to stay small. The engine on a computer gives every row.

### Which 3D library: Three.js (trial passed)

| Question | Evidence |
|---|---|
| Is it in the right place? | Within 100 m of the file the old Cesium view drew, at 61 moments in two flights (`tests/unit/flight.test.ts`) |
| Is it turned the right way? | Within 3 degrees at the same moments |
| Do contacts match? | Every rise and set is within 3 s of Basilisk's own contact times |
| Does it shake when zoomed in? | The largest movement between pictures 1/60 s apart is 0.09 pixel, from the whole Earth down to 2 m away (`tests/e2e/view.spec.ts`) |
| Does the beam stay on the antenna? | Yes, at three zoom levels and through a whole contact |
| Size | The globe is 67 kB zipped plus 157 kB of coastlines, and shares the 3D library with Build. Cesium was several MB |

How: everything is placed relative to the camera in double precision, and Earth is worked out per pixel, so there are no large numbers to round.

- The satellite is drawn larger than life when far away, and the page says by how much. Angles, beams and contacts always use its true position.
- A fix that holds in fewer than 9 of 10 random runs is replaced by a larger one, which is flown the same way. The imager's first fix only held in 53 of 100 runs.
- The browser tests need the saved demos: `python scripts/build_demo.py` first.

### Milestones 5 to 8

- **Graphs are drawn by the page itself**, not by Plotly. They share the globe's clock, and the page is about 1 MB smaller. Cesium and Plotly are no longer installed; the retired pages in `frontend/src/legacy/` need them and are not built.
- **Power is yellow and data is cyan in graphs too**, as the specification asks. A colour checker finds them easy to tell apart for colour-blind readers, but brighter than its usual range for a dark page. Kept, because matching the globe matters more.
- **The imager flies at 510 km, not 520.** At 520 km it stayed up slightly longer than the US five-year rule allows, so fixing its data problem only revealed a second problem.
- **The install commands fetch a zip from GitHub**, so visitors do not need git. They install whatever is on `main`, so they give the new version only after this branch is published.
- **Advanced has all 138 settings.** A browser test opens every menu on five designs and checks that each one appears. Another changes every setting of all 13 designs and checks Simple never overwrites it. The engine accepted all 2,157 designs made this way.
- Turning on reaction wheels also sets the time step to 1 s, because the engine refuses anything longer.
- In Advanced, choosing a size fills in its usual mass, panels and battery, as it does in Simple.
- Example 01 now has textbook wiring and battery losses. Examples 02 to 05 and 08 still have none; they are only reachable from the command line.
- **Fixed a bug found while testing:** a satellite that burned up during a flight could carry on flying when progress was being reported. It now stops, and a test covers it.
- The harder cases are flown on the fixed design when there is a fix. Before, a design that already failed simply failed all of them.
- Verdict numbers add up: power shown for a flat battery is what the panels deliver after losses.
- Building the five demos takes about 30 minutes on 8 cores, so the publishing job may now take up to 3 hours before it gives up (it was 90 minutes).
- Checks at this commit: 273 Python tests, 24 of 24 validation checks, 461 page tests, 21 browser tests. The install commands were run from a zip in a clean environment and flew a design.

### Review after milestones 5 to 7, and what changed

| Found | Changed |
|---|---|
| The imager's headline depended on where in its orbit the flight began | It now photographs 12 cities over three days and falls short from every starting point. The random runs also start anywhere in the orbit |
| "A panel fails" looked fine, because the panel worked for the first 12 hours | It is out from the start |
| What if did not change "What could go wrong?" or the lifetime | Both follow the choice, or say "As designed" |
| 27 test runs had room to spare but only 12 counted as working | A run fails when more data is made than can be sent, not by what happens to be on board at the last moment |
| Needed minus delivered did not equal the shortfall | One definition of delivered, and a test that it adds up |
| A satellite facing the Sun seemed to spin at 6.9° a second, and its first attitude was arbitrary | Fixed in the engine. The guidance was reading back its own first jump |
| "Lost in wiring and charging" was mostly unused power | Unused power has its own bar |
| Battery 0, mass 0 or altitude 50 still got a rating | Every limit of the engine is checked while typing. No rating until the design can fly |
| "abc" or 25:00 was silently changed back | It says so |
| The first screen did not say what the site is | One line does, with a link to the other demos |
| The globe was dark and Earth's shadow glowed | Brighter day side, grey shadow |
| Phone: too much above the fold, switches far down | Smaller picture and readouts, switches and time bar under the globe |
| "Meets the US rule" was a close call | It says when a quiet Sun would break it |
| Smaller wording and axis faults | Fixed |

### Decisions in this step

- **The quick estimate corrects the size of the orbit.** Earth's bulge makes it swing by 9 km within each turn. Uncorrected, the estimate was minutes off after three days and missed 18% of the imager's photos. It is now within 5%.
- **Failures in What if last the whole flight**, so their averages are not flattered by healthy hours.
- **Wheel designs still start with a turn** from an arbitrary direction. That is real motion, simulated with real wheels.
- **The text went from 5160 to about 4120 words.** `scripts/interface_text.py` counts them the same way before and after.

### Second review of the finished site (milestone 9), and what changed

| Found | Changed |
|---|---|
| Reloading your own flight gave a blank page | The page waits for the engine, says what to do without one, and can no longer go blank |
| A tumbling camera satellite was told it works | "The camera cannot be aimed" now comes first, with controlled turning as the tested fix. The same for a narrow radio beam |
| Out of reach of its only station: wrong reason, no fix | It says it can never talk to the ground, and tests another station |
| The test-run graph could show the wrong quantity | No graph when the problem is not a number |
| Changes made during a flight were lost | The settings are locked until it has flown |
| A slow engine was taken for no engine | It answers in milliseconds, and the page keeps asking for up to 28 s |
| Radio calculation started with the antenna on the wrong side | It starts on the side aimed at stations |
| "8.25 hours. In shadow" could be read two ways | "Lasts 8.25 hours", and "the longest all year" |
| Losses had two definitions | One, on Build and View. The bars add up to what the panels make |
| The CSV mixed two frames | Position and attitude share one, and a test turns one into the other |
| The US rule was unclear | "US rules allow 7 years: 2 at work and 5 to come down" |
| The headline looked milder than most test runs | It says how short a typical run was |
| The laser demo did not mention the laser | Time on per day, and what is not simulated |
| Phone: hidden switches, commands nobody can run there | Two columns. The install panel says it needs a computer |
| Engineering graphs were solid blocks or too coarse | They open on three orbits, with five times the points |
| Smaller wording, label, keyboard and graph faults | Fixed |

- Ctrl+C now stops the engine at once. Before, it could print a page of errors.
- Background flights run at lower priority, so the page stays quick.
- Flights are 10 to 25% faster. Switch messages are only written when a switch changes, and places that cannot be in view yet are not checked. Every number is byte for byte the same on 11 designs, among them very stretched and very high orbits.
- Last full check: 281 Python tests, 24 of 24 validation checks, 476 page tests, and 27 browser tests in each of the engines of Chrome, Safari and Firefox. The steps in `REPORT.md` were followed as written, in a clean folder.

### Flying in the browser (after milestone 10)

The owner asked for a way to host the Python so that visitors can build their own satellite, for PULSE-A to go, and for everything to be published.

| Choice | Why |
|---|---|
| Python runs in the visitor's browser (Pyodide), not on a server | GitHub Pages is free and cannot run Python. A server needs an account and shares one processor between all visitors |
| The site serves every file itself, checked against known fingerprints when packed | The spec allows nothing from other sites |
| One worker answers the page, up to six fly the test runs | The page stays quick, and the study uses the computer's cores |
| A study is flown in batches by replaying `insight.study` | The browser and the installed engine share one study, so their answers cannot drift apart. A test compares them |
| 30 random runs on phones and small computers | 100 would take too long there. The page always shows the real count |
| Finished flights are kept in the browser, the newest 24 | Reloading and sharing a link on the same computer work |
| Unchanged demos still show real Basilisk results | They are better, and open at once |
| A Starlink V1.5-style satellite replaces the laser link | Its orbit and size are published. Power figures are not, so the file and the page call them guesses |

- Last full check: 287 Python tests, 24 of 24 validation checks, 483 page tests, and 30 browser tests in each of the engines of Chrome, Safari and Firefox. Two tests leaned on the old laser demo and now use the laser example. One speed test failed in Firefox while the computer was busy, and passed three times out of three alone.
