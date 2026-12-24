# Progress

Read `SPEC.md` first, then this file.

## How to work on this (for a resumed session)

- Edit in the repo. Build and test in a mirror outside iCloud, because iCloud evicts `.venv` and `node_modules`.
- Node comes from nvm: `. ~/.nvm/nvm.sh`.

## In progress

- Milestone 5: View first screen. The page, verdict text, switches, time bar and What if are in place; finish wording, phone layout, tests, then the reviewer.

## Backlog (ranked)

5. View first screen: verdict, fix finder, random runs, layer switches, time bar
6. View detail sections
7. Advanced mode
8. Five demos, changed-design path on the website, new frame, old pages retired
9. Known faults, writing pass, phone layout, speed
10. README and screenshots

## Done

| What | Commit |
|---|---|
| Carried over the uncommitted browser-engine work, unchanged | `79b6b66` |
| Saved the specification | `0f90d12` |
| 1. Audit and "before" screenshots | `f137d19` |
| 2. Setting registry, defaults, schema additions, design model, quick estimate, five demo designs, tests | `c03b5ef` |
| Milestone 3: Build in Simple mode with the live satellite | `eecbcab` |
| Milestone 3 review: 12 findings fixed on Build. Engine: verdict, tested fix, random runs, what-if cases, compact flight data, demo builder | `3dfadca` |
| Milestone 4: Three.js globe with the satellite, orbit, stations and data beam, tested against the old view | this commit |

## Blocked

Nothing.

## Decisions I made

1. **The in-browser simulator is retired from the site.** The uncommitted work on `main` let visitors run their own designs inside the page. The spec says a changed design needs the local install, and that nothing may load from other sites; that engine loads from a CDN. The code stays in the repo and its tests still run.
2. **New demos live in `armaans_basilisk/demos/`.** The eight old examples stay in `examples/`, because the tests and the validation suite use them.

3. **Radar demo asks for more than a real radar would.** Real ones run for minutes per orbit. This one wants the whole daylight half, which is what makes power the problem. The file says so.
4. **Quick estimate.** The browser runs a small simulation of its own on a simplified orbit. Against Basilisk it is within 10% on every demo, usually 1 to 3%. The largest gap is data the 6U imager can send (9%), because the estimate guesses how long each turn takes.

## Needs the owner

Nothing yet.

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
