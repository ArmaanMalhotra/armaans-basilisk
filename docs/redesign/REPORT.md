# Report

The ten old tabs are now two: **Build** and **View**. Visitors can build a satellite and fly it on the site, with nothing to install. The live site is https://armaanmalhotra.github.io/armaans-basilisk/.

## 1. What changed

1. **Build** shows a 3D satellite that changes as you drag. Simple has about 20 inputs. Advanced has all 138 settings in ten opening menus.
2. **View** says in one sentence what goes wrong first, names one change that fixes it, and shows the flight on a globe. The fix has been flown too, and holds in at least 9 of 10 test runs.
3. **Below the globe**, seven questions each have a short answer and a graph. Clicking a graph moves the satellite to that moment.
4. **Five new demos** open at once. Change anything and press View, and your own design flies in the browser. No server, account or cost is involved.
5. **The old pages** are out of the site, but their code is kept. Old links and old files still open.

| Before | After |
|---|---|
| ![Before, building](screenshots/before/build-1280.png) | ![Build](screenshots/readme-build.png) |
| ![Before, results](screenshots/before/results-1280.png) | ![View](screenshots/readme-view.png) |

## 2. How to see it

**The live site** is the easiest way. To see the same thing from this computer, paste this into Terminal, then open http://localhost:8000 in Chrome, Edge, Firefox or Safari.

```bash
cd ~/Documents/DoDStartup/Claude_Projects/Basilisk
python3 -m http.server 8000 -d site
```

1. The first design is the 6U Earth imager. Drag **Total area** and watch the wings grow.
2. Press **Undo my changes**, then **View this satellite**. Read the red and green sentences on the left.
3. Under **What if**, choose **Faster radio**. The red sentence turns into "This design works."
4. Press **Close up**, then **Whole orbit**. Scroll down and click a graph: the satellite jumps to that moment.
5. Go back to **Build**, change anything and press **View this satellite**. It flies in the page. The first time, the browser fetches the simulator, about 19 MB.
6. **Open**, top right, has the other four demos. **Advanced** has every setting.

Press Ctrl+C in Terminal to stop it.

**Your own designs, with the engine.** This makes a separate copy in your home folder, because iCloud gets in the way of Python in Documents. It needs a few minutes for the downloads.

```bash
git clone ~/Documents/DoDStartup/Claude_Projects/Basilisk ~/basilisk-try
cd ~/basilisk-try/frontend && npm ci && npm run build && cd ..
python3.12 -m venv .venv && .venv/bin/pip install -e .
.venv/bin/armaans-basilisk serve
```

It opens by itself. Change something and press **View this satellite**. It flies in a few seconds and the suggested fix follows in about ten. The test runs then take two to three minutes, or ten to fifteen for a long flight over many targets. The page says when a fix is still being checked, and its number can grow until then. Delete `~/basilisk-try` when you are done.

## 3. Decisions you might want to reverse

1. **Designs flown on the site use a Python copy of Basilisk's models**, because Basilisk itself cannot run in a browser. On the five demos the copy is within 1 % of Basilisk, and a test checks that. Reaction wheels and the full gravity map still need the installed engine, and the page says so.
2. **The globe is drawn with lines, not satellite photos.** It replaced Cesium, is about ten times smaller to download, and lets the camera go from the whole Earth to the satellite without a jump.
3. **The radar demo asks for more than a real radar would.** Running it over the whole daylight side is what makes power the problem.
4. **The Earth imager photographs 12 cities for three days at 510 km.** At 520 km it broke the US five-year rule as well, and a shorter flight made its headline depend on luck.
5. **A fix is only shown if it holds in 9 of 10 test runs.** That makes the suggested numbers larger than the bare minimum.
6. **Some engineering words are only in the small "i" tips**, next to everyday labels. Engineers may miss them at first.

## 4. What is unfinished or weak

- **The verdict on a tumbling satellite is a rule, not a simulation.** The engine still counts photos and downloads made while tumbling. The page says they cannot be relied on.
- **The test runs are slow in a browser.** The verdict takes seconds, but the full set takes about five minutes on a laptop and longer on a phone. Phones and computers with few cores fly 30 random runs instead of 100, and the page says how many.
- **Installing the engine still needs Python and four typed commands.** Few visitors need it now.
- **Safari blocks the website from reaching the engine.** The page the engine opens by itself does work in Safari.
- **Not tried on a real phone or on Windows.** Phone layouts were checked at phone size, and all browser tests pass in the engines of Chrome, Safari and Firefox on this Mac.
- **The Starlink-style satellite is not SpaceX's design.** Its orbit, size and mass are published. Its power, battery, radio and ground stations are guesses, and the page says so. Links between satellites are not simulated.
- **The quick estimates on Build are up to 10% off** what View says, so a design close to a limit can be green in one and red in the other.
- **Numbers from the older results on your computer** still open, but were not flown again with the corrected engine.
- **The harder cases use one unlucky tumble and one bad season each.** They are a screen, not proof.

## 5. What needs you

1. Click through it as in section 2 and say what feels wrong.
2. Open it on your own phone, fly one changed design, and say how long it took.

## 6. How to change or undo it

A push to `main` updates the live site by itself. It takes up to an hour or two, because GitHub flies every demo a few hundred times.

The site as it was before the redesign is commit `b6dd58b`. To go back, ask for that commit to be restored, or run `git revert -m 1` with the merge commit on `main`, and push.
