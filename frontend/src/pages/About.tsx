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
            <li><b>Scenario builder</b> — orbit (sun-synchronous, Keplerian, or a real satellite's TLE from CelesTrak), mass & inertia, attitude mode, solar panels, loads and payloads, battery, data storage and downlink, ground stations, imaging targets.</li>
            <li><b>Basilisk physics</b> — numerical orbit propagation with J2 / spherical harmonics, Sun and Moon gravity, atmospheric drag; DE430 ephemerides; conical eclipse model; ideal or reaction-wheel closed-loop attitude control; solar panel, power sink and battery modules; ground-station access.</li>
            <li><b>Operations</b> — loads that switch with sunlight, eclipse, passes or targets; low-battery load shedding; data budget with storage overflow; downlink only during usable passes.</li>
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
            <li>Not flight software and not flight-qualified. Treat results as design-phase estimates with margin.</li>
            <li>Power models are first order: no cell voltage, temperature, MPPT, self-shadowing or degradation over life (use the failure tools for that).</li>
            <li>Comms are a data-rate budget, not a link budget: use your effective (net) data rate.</li>
            <li>Imaging access uses an elevation mask, not a sensor field of view; no cloud or sun-angle constraints.</li>
            <li>Ground passes use Basilisk's spherical-Earth model: edges agree with an ellipsoidal reference to within about 15 s.</li>
          </ul>
          <p>Each result page has a <b>trust panel</b> that says which parts are validated, which are first-order models, and which are this app's own logic. The <a href="#/validation">validation report</a> lists every check.</p>
          <h3>Run it yourself</h3>
          <pre className="code">{`pip install -e .        # installs Basilisk (bsk) too
armaans-basilisk serve  # http://127.0.0.1:8765
armaans-basilisk run my_mission.yaml --csv out.csv
armaans-basilisk mc my_mission.yaml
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
