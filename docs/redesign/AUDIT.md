# Audit of the interface before the redesign

Taken on 24 December 2026 from commit `79b6b66`. "Before" screenshots are in `screenshots/before/`.

Verdicts: **Keep** (stays, tidied), **Merge** (joined with something else), **Advanced** (only in the Advanced form), **Retire** (leaves the interface; the code stays in the repo).

## Pages

| Page today | Verdict | Reason |
|---|---|---|
| Build (Editor) | Keep, rebuilt | It is the start of everything, but it shows 18 sections and about 130 settings at once. |
| Results | Keep, rebuilt as View | 13 number tiles, up to 12 graphs, 3 tables and 7 export buttons with no order of importance. |
| Review | Merge into View | Its worst cases answer "What could go wrong?". The printable report becomes a download. |
| Stations (Network) | Merge into View | One useful answer survives: which extra station would help most. |
| Licensing | Merge into View | One useful answer survives: how long it stays up against the five-year rule. |
| Monte Carlo | Merge into View | Runs by itself after each flight. Becomes one line and one section. |
| Sweep | Merge into View | Its code finds the suggested fix. Nobody has to choose axes. |
| Validation | Merge into View | "Can I trust this?" plus a link to the full report. |
| Library | Merge into the Open menu | Demos and saved designs are a list, not a page. |
| About | Merge into the ⋯ menu | |
| Constellation | Retire | A different question (how many satellites) from "does this satellite work". |
| First days | Retire | Specialist launch-week files. The command line still makes them. |
| Compare | Retire | The What if switch compares the results that matter. |

## Buttons and controls in the frame

| Control | Verdict | Reason |
|---|---|---|
| 10 navigation tabs | Merge | Two tabs: Build and View. |
| Full engine / Connect engine | Retire | Connects silently. A small "Engine ready" dot says so. |
| Sample mission banner | Retire | The first demo is already filled in. |
| Form / YAML switch | Retire | Open and Download cover files. |
| Run simulation, Monte Carlo, Sweep | Merge | One button: View this satellite. |
| Save, Download YAML | Keep in ⋯ | |
| New, Open file | Keep in Open | |
| Share link | Retire | The owner asked for it to go. Old links still open. |
| Import notes | Keep | Shown once after opening a Satsheet file. |
| "Scenario is valid" card | Merge | Errors appear beside the setting they belong to. Nothing appears when all is well. |
| Quick budget card | Merge | Becomes four live readouts beside the satellite. |
| Trust badges on Build | Merge | Moves to "Can I trust this?". |
| Edit this scenario, Compare (Results) | Retire | The Build tab always holds the design. |

## Settings

There are 134 schema settings (listed by `tests/test_registry.py`, which walks the schema). Every one stays reachable. This table says where each group goes.

| Settings | Simple | Advanced menu | Notes |
|---|---|---|---|
| `name`, `description` | Name only | Simulation settings | The name is the title above the satellite. |
| `orbit.type`, `altitude_km`, `ltan_hours`, `inclination_deg` | Yes | Orbit, common | Four plain choices instead of four technical ones. |
| `semi_major_axis_km`, `eccentricity`, `raan_deg`, `arg_perigee_deg`, `true_anomaly_deg` | | Orbit, fine detail | |
| `orbit` TLE lines, name, note | | Orbit, fine detail | "Copy a real satellite's orbit". |
| `orbit` state vector: time, frame, position, velocity | | Orbit, fine detail | "Start from a launch provider's numbers". |
| `spacecraft.form_factor`, `mass_kg` | Yes | Body, common | Adds 16U, 50, 100 and 200 kg. |
| `inertia_kg_m2` | | Body, fine detail | Merged: worked out from size and mass unless overridden. |
| `solar_panels[]` area, efficiency, facing | Layout, total area, cell type | Solar panels, common | Three Simple inputs write the whole list. |
| `solar_panels[].name`, `panels_at_end_of_life` | | Solar panels, fine detail | |
| `attitude.mode` | Yes | Pointing, common | |
| `attitude.pointing_axis_body`, `plan[]`, `slew_rate_deg_s`, `target_station`, `tumble_rate_deg_s` | | Pointing, common | Simple works these out from the payload side. |
| `attitude.secondary_axis_body`, `inertial_mrp`, `tumble_start_mrp`, `control`, `wheel_*`, `control_gain_*` | | Pointing, fine detail | |
| `battery.capacity_Wh`, always-on load | Yes | Power, common | |
| `battery.initial_soc`, `min_soc_alarm`, `power_losses.*` | | Power, fine detail | Textbook losses are the default. |
| `loads[]` | One payload | Payload, common | A short list you can add to. |
| `comms.enabled`, `downlink_rate_kbps`, `transmitter_power_W`, `storage_capacity_MB` | Yes | Radio, common | |
| `comms.initial_storage_MB`, `housekeeping_kbps`, `min_soc`, `stations`, `acquisition_s` | | Radio, fine detail | |
| `comms.link.*` (18 settings) | | Radio, fine detail | Off unless switched on. |
| `ground_stations[]`, `targets[]` | Pick from a map or list | Places, common | Masks and G/T are fine detail. |
| `failures[]` | | Things that go wrong | |
| `simulation.*`, `environment.*` | | Simulation settings | |
| `monte_carlo.*`, `sweep.*` | | Simulation settings, fine detail | |
| `mission.*` | | Simulation settings, fine detail | Used only for "How long will it stay up?". |

## Graphs and tables on Results

| Today | Verdict | Where it goes |
|---|---|---|
| Battery state of charge | Keep | 1. Will the battery last? |
| Power (made, used, net) | Keep | 2. Where does the power go? |
| Power per load | Merge | 2, as a ranked bar of who uses the most |
| Onboard data | Keep | 3. Does the data get down? |
| Mission timeline | Merge | 4. When can we talk to it? (contacts only) |
| Monte Carlo spread and drivers | Keep, simplified | 5. What could go wrong? |
| Orbital decay (Licensing) | Keep | 6. How long will it stay up? |
| Power per panel, link margin, link rate, elevation, pointing angles, altitude and beta, wheel momentum, wheel power | Move | All engineering data (closed) |
| Pass, eclipse, target and energy tables | Move | All engineering data (closed) |
| Provenance table | Move | All engineering data (closed) |
| 7 export cards | Merge | One Downloads menu |
| 13 number tiles | Merge | 3 or 4 that matter for this design. The rest go to All engineering data. |

## What was hardest to follow

1. Nothing says what to do first. Ten equal tabs and six equal buttons.
2. Typing a number changes nothing you can see. The satellite only appears after a run, as a grey box.
3. The result opens with 13 numbers. The verdict sits below them and lists everything, good and bad, at the same weight.
4. Plain questions are answered in specialist words: LTAN, MRP, RAAN, SOC, dispersions.
5. The 3D view draws a 30 km grey box with a pink arrow. It does not look like the satellite that was designed.
