export default function About() {
  return (
    <div className="about">
      <h2>About Armaan's Basilisk</h2>
      <p className="lead">
        A free, open-source mission-simulation workbench for student teams and small satellite companies. Describe a
        spacecraft in a form (no code), simulate it with <b>Basilisk</b> — the astrodynamics framework from CU Boulder's AVS Lab
        and LASP that has flown on real missions — and get the answers you'd otherwise buy from commercial tools:
        will the battery survive, how much data gets down, when are the passes, what if a panel fails, and how likely
        is it all to go wrong.
      </p>

      <div className="two-col">
        <div className="card">
          <h3>What it does</h3>
          <ul>
            <li><b>Scenario builder</b> — orbit (sun-synchronous, Keplerian, a real satellite's TLE from CelesTrak, or a launch provider's separation state), mass & inertia, attitude mode, solar panels, loads and payloads, battery, data storage and downlink, ground stations, imaging targets.</li>
            <li><b>Import from Satsheet</b> — open a Satsheet project file to turn its mass, power, link and data budgets into a scenario.</li>
            <li><b>Basilisk physics</b> — numerical orbit propagation with J2 / spherical harmonics, Sun and Moon gravity, atmospheric drag; DE430 ephemerides; conical eclipse model; ideal or reaction-wheel closed-loop attitude control; solar panel, power sink and battery modules; ground-station access.</li>
            <li><b>Operations</b> — loads that switch with sunlight, eclipse, passes or targets; low-battery load shedding; data budget with storage overflow; downlink only during usable passes.</li>
            <li><b>Turning to work</b> — charge on the Sun, turn the camera to a target or the antenna to a station when one is in reach, then turn back, within your turn rate.</li>
            <li><b>Link budget</b> — data rate from range, elevation and antenna direction at every step, with several coding modes.</li>
            <li><b><a href="#/review">Design review</a></b> — seasons, launch errors, end of life, lost hardware and safe mode in one click, with the limiting case and a printable report.</li>
            <li><b><a href="#/network">Stations</a></b> — which ground stations are worth paying for, at your quoted prices.</li>
            <li><b><a href="#/constellation">Constellation</a></b> — how many satellites, in how many planes, for the revisit your customers want.</li>
            <li><b><a href="#/licensing">Licensing pre-check</a></b> — orbital lifetime against the FCC 5-year rule, launch slip, power flux density, and the inputs NASA DAS asks for.</li>
            <li><b><a href="#/firstdays">First days after launch</a></b> — passes with uncertainty and ephemerides with covariance from a separation state.</li>
            <li><b>Failure injection</b> — panel failure/degradation, battery capacity loss, stuck or dead loads, ground-station outages, transmitter failure, each in a time window.</li>
            <li><b>Monte Carlo</b> — disperse up to 16 inputs, run hundreds of cases in parallel on your CPU cores, get a failure rate with confidence interval, sensitivity ranking and re-runnable worst cases.</li>
            <li><b>Parameter sweeps</b> — 1-D and 2-D trade studies (battery size × panel area, downlink rate × storage, …) with heat maps and a best-feasible-design pick.</li>
            <li><b>Results</b> — 3D/2D CesiumJS playback, mission timeline, synchronised engineering plots, pass and eclipse tables, side-by-side comparison of up to four runs.</li>
            <li><b>Export</b> — CSV time series, CZML, CCSDS OEM/AEM, STK .e ephemeris, scenario YAML, summary JSON. Scenarios are plain YAML files you can version in git and share as links.</li>
          </ul>
        </div>
        <div className="card">
          <h3>What it is not</h3>
          <ul>
            <li>In the online demo your own runs use a Python copy of the engine, inside this page. It has no reaction wheels and no detailed (GGM03S) gravity. Results stay in this browser.</li>
            <li>Not flight software and not flight-qualified. Treat results as design-phase estimates with margin.</li>
            <li>Power models are first order: fixed conversion efficiencies, no cell voltage, temperature or self-shadowing. The design review covers end of life with two factors you choose.</li>
            <li>The link budget uses a simple antenna pattern and no interference. Replace it with your measured pattern before you commit.</li>
            <li>Imaging access uses an elevation mask, not a sensor field of view; no clouds, and no Sun or star-tracker keep-out angles while turning.</li>
            <li>Pass times match an independent reference to under 1 s for the same orbit. Real pass times also depend on how well you know the orbit.</li>
            <li>Licensing is a pre-check, not legal advice or a filing. First-days files are for rehearsal until you have your own orbit solution.</li>
          </ul>
          <p>Each result page has a <b>trust panel</b> that says which parts are validated, which are first-order models, and which are this app's own logic. The <a href="#/validation">validation report</a> lists every check.</p>
          <h3>Run it yourself</h3>
          <pre className="code">{`pip install -e .        # installs Basilisk (bsk) too
armaans-basilisk serve  # http://127.0.0.1:8765
armaans-basilisk run my_mission.yaml --csv out.csv
armaans-basilisk mc my_mission.yaml
armaans-basilisk review my_mission.yaml --out review.html
armaans-basilisk validate`}</pre>
          <p className="muted small">Everything runs locally: no accounts, no cloud costs, no licence server. Monte Carlo uses all your CPU cores.</p>
        </div>
      </div>
      <div className="card">
        <h3>Credits</h3>
        <p>
          Physics: <a href="https://hanspeterschaub.info/basilisk/" target="_blank" rel="noreferrer">Basilisk</a> (ISC licence), AVS Lab, University of Colorado Boulder & LASP.
          If you publish results, cite: P. W. Kenneally, S. Piggott, H. Schaub, "Basilisk: A Flexible, Scalable and Modular Astrodynamics Simulation Framework",
          <i> Journal of Aerospace Information Systems</i> 17(9):496–507, 2020, doi:10.2514/1.I010762.
          3D: <a href="https://cesium.com/platform/cesiumjs/" target="_blank" rel="noreferrer">CesiumJS</a> (Apache-2.0) with Natural Earth II imagery.
          Plots: Plotly.js (MIT). Validation reference: Skyfield (MIT) with JPL DE421. TLEs: CelesTrak.
        </p>
        <p className="muted small">Armaan's Basilisk is an independent project, not affiliated with or endorsed by CU Boulder, LASP, AGI/Ansys or Sedaro.</p>
      </div>
    </div>
  )
}
