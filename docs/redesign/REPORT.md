# Report

The ten old tabs are now two: **Build** and **View**. Everything is on the local branch `redesign-build-view`. Nothing has been pushed, so the live site is unchanged.

## 1. What changed

1. **Build** shows a 3D satellite that changes as you drag. Simple has about 20 inputs. Advanced has all 138 settings in ten opening menus.
2. **View** says in one sentence what goes wrong first, names one change that fixes it, and shows the flight on a globe. The fix has been flown too, and holds in at least 9 of 10 test runs.
3. **Below the globe**, seven questions each have a short answer and a graph. Clicking a graph moves the satellite to that moment.
4. **Five new demos** open on the website with nothing to install. Changing one and pressing View shows how to install the engine, and keeps the design.
5. **The old pages** are out of the site, but their code is kept. Old links and old files still open.

| Before | After |
|---|---|
| ![Before, building](screenshots/before/build-1280.png) | ![Build](screenshots/readme-build.png) |
| ![Before, results](screenshots/before/results-1280.png) | ![View](screenshots/readme-view.png) |

## 2. How to see it

**The public version**, exactly as visitors would get it. Paste this into Terminal, then open http://localhost:8000 in Chrome, Edge, Firefox or Safari.

```bash
cd ~/Documents/DoDStartup/Claude_Projects/Basilisk
python3 -m http.server 8000 -d site
```

1. The first design is the 6U Earth imager. Drag **Total area** and watch the wings grow.
2. Press **Undo my changes**, then **View this satellite**. Read the red and green sentences on the left.
3. Under **What if**, choose **Faster radio**. The red sentence turns into "This design works."
4. Press **Close up**, then **Whole orbit**. Scroll down and click a graph: the satellite jumps to that moment.
5. Go back to **Build**, change anything and press **View this satellite**. You see what a visitor sees: how to install the engine.
6. **Open**, top right, has the other four demos. **Advanced** has every setting.

Press Ctrl+C in Terminal to stop it.

**Your own designs, with the engine.** This makes a separate copy in your home folder, because iCloud gets in the way of Python in Documents. It needs a few minutes for the downloads.

```bash
git clone -b redesign-build-view ~/Documents/DoDStartup/Claude_Projects/Basilisk ~/basilisk-try
cd ~/basilisk-try/frontend && npm ci && npm run build && cd ..
python3.12 -m venv .venv && .venv/bin/pip install -e .
.venv/bin/armaans-basilisk serve
```

It opens by itself. Change something and press **View this satellite**. It flies in a few seconds and the suggested fix follows in about ten. The test runs then take two to three minutes, or ten to fifteen for a long flight over many targets. The page says when a fix is still being checked, and its number can grow until then. Delete `~/basilisk-try` when you are done.

## 3. Decisions you might want to reverse

1. **Visitors can no longer fly their own designs inside the page.** Your unfinished work on `main` did that by downloading an engine from another site, which the specification rules out. The code is kept and saved in commit `79b6b66`.
2. **The globe is drawn with lines, not satellite photos.** It replaced Cesium, is about ten times smaller to download, and lets the camera go from the whole Earth to the satellite without a jump.
3. **The radar demo asks for more than a real radar would.** Running it over the whole daylight side is what makes power the problem.
4. **The Earth imager photographs 12 cities for three days at 510 km.** At 520 km it broke the US five-year rule as well, and a shorter flight made its headline depend on luck.
5. **A fix is only shown if it holds in 9 of 10 test runs.** That makes the suggested numbers larger than the bare minimum.
6. **Some engineering words are only in the small "i" tips**, next to everyday labels. Engineers may miss them at first.

## 4. What is unfinished or weak

- **The verdict on a tumbling satellite is a rule, not a simulation.** The engine still counts photos and downloads made while tumbling. The page says they cannot be relied on.
- **Installing the engine is still the hardest step.** It needs Python and four typed commands. A one-click app would help more than anything else on this list.
- **Safari blocks the website from reaching the engine.** The page the engine opens by itself does work in Safari.
- **Not tried on a real phone or on Windows.** Phone layouts were checked at phone size, and all browser tests pass in the engines of Chrome, Safari and Firefox on this Mac.
- **The laser demo only covers the laser's power and aim.** The data a laser would send is not simulated.
- **The quick estimates on Build are up to 10% off** what View says, so a design close to a limit can be green in one and red in the other.
- **Numbers from the older results on your computer** still open, but were not flown again with the corrected engine.
- **The harder cases use one unlucky tumble and one bad season each.** They are a screen, not proof.

## 5. What needs you

1. Click through it as in section 2 and say what feels wrong.
2. Check with the PULSE-A team that naming them in the laser demo is fine. It says the numbers are placeholders.
3. Decide on point 1 in section 3.
4. Publish it, or not.

## 6. How to publish it, or throw it away

**Publishing changes the live site.** A push to `main` starts it automatically. It takes up to an hour or two, because GitHub flies every demo a few hundred times.

```bash
git checkout main
git merge redesign-build-view
git push
```

**To throw it all away** and keep the old site, run these three lines. The first keeps your own unfinished work from before I started, which is otherwise only saved on this branch.

```bash
git branch my-unfinished-work 79b6b66
git checkout main
git branch -D redesign-build-view
```

The last line deletes the redesign for good.
