# Research note 06: what satellite startups must hand over, and the licensing numbers

*Researched 23 December 2026 by two research agents working from primary sources. "Read" means the primary text was opened;
"excerpt" means only search text was seen. Not legal advice.*

## Priorities this research set

| Rank | Feature | Who needs it, and when | Evidence |
|---|---|---|---|
| 1 | Rideshare first-days pack | Flight-dynamics lead, integration to 24 h after first contact | SpaceX Rideshare Guide v11, section 9.5.7 (read): predicted ephemeris with covariance within 24 h of first contact, then at least every 24 h until catalogued |
| 2 | De-orbit lifetime and launch slip | Mission lead choosing altitude or slipping a year | FCC 5-year rule (read) |
| 3 | FCC orbital exhibit, DAS input sheet | Regulatory lead before filing | 47 CFR 25.114(d)(14); Part 100.111 (read) |
| 4 | Power flux density | RF engineer preparing a filing | ITU RR Table 21-4 (read) |
| 5 | Imaging coverage and revisit | EO founder answering a customer; NOAA application | 15 CFR 960 App. A (read) |
| 6 | Orbit robustness check | Systems engineer at the rideshare orbit selection | Inferred, no direct request found |
| 7 | Design-review evidence pack | Systems lead before PDR/CDR | GSFC-STD-1000 Rev I margins (read) |
| 8 | Ground-network trade | Ops lead before signing a station contract | Inferred |

Rejected: live conjunction screening (free from SpaceX and Kayhan, and it carries operational liability); our own casualty or
collision probabilities (the rules require NASA DAS or a higher-fidelity tool); automatic filing.

**Not verified:** willingness to pay for any of these. Test ranks 1 and 3 with 3-5 startups.

## Rules in force (23 December 2026)

- **Part 25 still applies.** The FCC adopted Part 100 (FCC 26-47, 22 July 2026) but it is not effective until OMB review and a
  Federal Register notice (DA 26-1080, 7 October 2026).
- **Five-year disposal, 47 CFR 25.283(e).** LEO craft with uncontrolled re-entry: no later than five years after end of mission.
  End of mission is when the craft can no longer avoid collisions or, if it never could, when its primary mission ends.
- **NASA-STD-8719.14C still says 25 years.** Do not use it for the FCC limit. It asks for low solar-activity projections.
- **47 CFR 25.122 small-satellite process:** at most 10 satellites; total in-orbit lifetime at most 6 years; deployed at or below
  600 km, or able to avoid collisions and de-orbit with propulsion; smallest dimension at least 10 cm; at most 180 kg; zero
  casualty risk. Part 100 removes this track.
- **Risk statements, 25.114(d)(14):** large-object collision < 0.001, small-debris <= 0.01, casualty < 0.0001, disposal success
  >= 0.9. DAS or a higher-fidelity tool is needed. DAS is at version 3.2.7 (5 December 2025).
- **Power flux density, ITU RR 2024 No. 21.16, Table 21-4,** dB(W/m2) per 4 kHz, arrival angle 0-5 / 5-25 / 25-90 deg:
  2200-2300 MHz: -154 / -154+0.5(d-5) / -144. 8025-8500 MHz: -150 / -150+0.5(d-5) / -140.
  X-band Earth-exploration satellites must also stay at or below -174 per 4 kHz at the geostationary orbit (No. 22.5).

## Comparison case

NASA Orbital Debris Quarterly News 21-2 worked example: area/mass 0.146 m2/kg, 850 km circular, 51.6 deg, start 2019.0; DAS 2.1
gives 24.99 years.

## Sources

- eCFR: https://www.ecfr.gov/current/title-47/section-25.283 (also 25.114, 25.122), https://www.ecfr.gov/current/title-15/part-960
- FCC: https://docs.fcc.gov/public/attachments/FCC-26-47A1.pdf, DA-26-1080A1.pdf, FCC-22-74A1.pdf, FCC-20-54A1.pdf
- NASA standard: https://standards.nasa.gov/standard/NASA/NASA-STD-871914
- DAS: https://orbitaldebris.jsc.nasa.gov/mitigation/debris-assessment-software.html
- ITU: https://search.itu.int/history/HistoryDigitalCollectionDocLibrary/1.49.48.en.101.pdf
- SpaceX: https://storage.googleapis.com/rideshare-static/Rideshare_Payload_Users_Guide.pdf
- NASA example: https://www.nasa.gov/wp-content/uploads/2026/11/odqnv21i2.pdf
