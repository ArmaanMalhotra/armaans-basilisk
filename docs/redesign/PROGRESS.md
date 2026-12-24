# Progress

Read `SPEC.md` first, then this file.

## How to work on this (for a resumed session)

- Edit in the repo. Build and test in a mirror outside iCloud, because iCloud evicts `.venv` and `node_modules`.
- Node comes from nvm: `. ~/.nvm/nvm.sh`.

## In progress

- Milestone 4: the globe (3D library trial, orbit, stations, data beam). The engine side of milestone 5 is already in: `insight.py` (verdict, tested fix, random runs), `/api/runs/{id}/study`, `viz_payload`.

## Backlog (ranked)

4. 3D library trial, globe with satellite, orbit, stations, data beam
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
| Milestone 3 review: 12 findings fixed on Build. Engine: verdict, tested fix, random runs, what-if cases, compact flight data, demo builder | this commit |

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
