# Validation report

Generated 2026-12-22T00:21:22.528029+00:00 with Basilisk 2.12.2, Armaan's Basilisk 0.1.0.

**15 / 18 checks passed.**

| Check | Result | Tolerance | Pass |
|---|---|---|---|
| **Scenario compiler reproduces Basilisk's scenarioPowerDemo**<br><sub>Hand-written copy of Basilisk's examples/scenarioPowerDemo.py vs the same mission written as a scenario file.</sub> | max |panel power diff| = 0.00e+00 W, |battery diff| = 0.00e+00 Wh, |position diff| = 0.00e+00 m over 5554 samples | power < 1e-3 W, battery < 1e-4 Wh, position < 1 mm | ✅ |
| **Two-body orbit vs analytic Kepler solution (24 h, e=0.1)**<br><sub>Point-mass gravity run compared with Kepler's equation solved analytically from the same initial state.</sub> | final position error 2.891e+00 m (RK4, 2 s step) | < 1 m | ❌ |
| **Two-body specific energy conserved**<br><sub>Specific orbital energy along the trajectory.</sub> | max relative energy drift 2.63e-09 | < 1e-8 | ✅ |
| **J2 nodal regression vs analytic secular rate (i=60 deg)**<br><sub>10-day J2 run; node rate from orbit-averaged RAAN at start and end vs first-order secular theory.</sub> | simulated -3.47597 deg/day vs expected -3.46035 deg/day (0.45% difference) | < 2% | ✅ |
| **Sun-synchronous orbit precesses ~0.9856 deg/day**<br><sub>10-day J2 run; node rate from orbit-averaged RAAN at start and end vs first-order secular theory.</sub> | simulated 0.99690 deg/day vs expected 0.98565 deg/day (1.14% difference) | < 2% | ✅ |
| **Eclipse entry/exit vs independent shadow model + Skyfield Sun (24 h)**<br><sub>Independent conical shadow geometry using Skyfield's JPL DE421 Sun position (Basilisk uses DE430 + its own eclipse module).</sub> | 16 Basilisk eclipses vs 16 independent; worst entry/exit difference 0.00 s; max illumination-fraction difference 0.000 | same count, edges within 5 s | ✅ |
| **Ground-station passes vs Skyfield/WGS84 (72 h, Chicago, 10 deg mask)**<br><sub>Basilisk groundLocation (spherical Earth, IAU_EARTH rotation) vs Skyfield station on the WGS84 ellipsoid with IERS-based Earth rotation, using the same spacecraft positions.</sub> | 8 Basilisk passes vs 8 independent; worst AOS/LOS difference 12.5 s; worst max-elevation difference 0.651 deg | pass count within 1 (grazing passes), AOS/LOS within 30 s, max elevation within 0.5 deg | ❌ |
| **check_solar_panel**<br><sub>-</sub> | EOFError: No data left in file | - | ❌ |
| **Battery charge equals integrated net power (with capacity limits)**<br><sub>Independent Euler integration of (generated - consumed) power, clamped to [0, capacity].</sub> | max difference 0.0091 Wh (capacity 20.0 Wh) | < 0.05 Wh | ✅ |
| **Ideal pointing laws: sun, nadir (+flight direction), ground-station tracking**<br><sub>Pointing-axis angles recomputed from the recorded attitude; the station check also validates the body->Earth-fixed quaternion conversion that drives the 3D viewer.</sub> | sun 2.56e-06 deg, nadir 4.68e-06 deg, flight-direction 4.69e-02 deg, station line-of-sight 1.61e-01 deg (via the body->ECEF quaternion used by the 3D view) | sun/nadir < 0.01 deg, flight direction < 0.1 deg, station < 0.25 deg (5 s step; reference extrapolated one step by finite differences) | ✅ |
| **Reaction-wheel MRP feedback settles on the sun-pointing target**<br><sub>Closed-loop example 03 (Basilisk mrpFeedback + rwMotorTorque + reaction wheels).</sub> | max pointing error after 20 min 0.000 deg; mean wheel power 0.90 W | < 0.5 deg after 20 min | ✅ |
| **Conditional loads switch with passes / eclipse / sunlight**<br><sub>Load power compared with the access and illumination flags.</sub> | mismatched samples: radio 6, heater 30, camera 30 of 17280 (edge samples only) | <= 2 edge samples per pass/eclipse | ✅ |
| **Monte Carlo cases are exactly reproducible from the seed**<br><sub>Same scenario + seed planned and run twice.</sub> | identical plans: True; identical results: True | bit-for-bit | ✅ |
| **CCSDS OEM export round-trips the trajectory**<br><sub>Parse the exported OEM and compare with the internal series.</sub> | 721 records for 721 samples; max position error 0.0005 m | < 1 cm | ✅ |
| **Data budget closes: initial + generated = downlinked + stored + lost**<br><sub>Bookkeeping identity checked at every output sample.</sub> | max imbalance 4.97e-14 MB over 8641 samples | < 1e-6 MB | ✅ |
| **Downlink happens only during usable passes (and never in an outage)**<br><sub>Transmitter state vs pass windows from groundLocation and the injected outage window.</sub> | 614 transmitting samples; outside passes: 0; during outage: 0 | 0 and 0 | ✅ |
| **Injected panel failure removes that panel's power only in its window**<br><sub>Panel power series from Basilisk's simpleSolarPanel with the node status switched off.</sub> | max power in window 0.000 W; after recovery 8.23 W | 0 W inside, > 1 W after | ✅ |
| **Payload is shed below its minimum charge (with hysteresis)**<br><sub>Load power vs battery state of charge from the previous step.</sub> | samples on while below 60 %: 0; payload shed for 17.2% of the run | 0 samples on below threshold, and shedding occurs | ✅ |
