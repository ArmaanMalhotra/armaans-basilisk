# Progress

Read `SPEC.md` first, then this file.

## How to work on this (for a resumed session)

- Edit in the repo. Build and test in a mirror outside iCloud, because iCloud evicts `.venv` and `node_modules`.
- Node comes from nvm: `. ~/.nvm/nvm.sh`.

## In progress

- Milestone 1: audit and "before" screenshots.

## Backlog (ranked)

2. Setting registry, defaults, schema additions, tests
3. Satellite model component, Build in Simple mode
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

## Blocked

Nothing.

## Decisions I made

1. **The in-browser simulator is retired from the site.** The uncommitted work on `main` let visitors run their own designs inside the page. The spec says a changed design needs the local install, and that nothing may load from other sites; that engine loads from a CDN. The code stays in the repo and its tests still run.
2. **New demos live in `armaans_basilisk/demos/`.** The eight old examples stay in `examples/`, because the tests and the validation suite use them.

## Needs the owner

Nothing yet.
