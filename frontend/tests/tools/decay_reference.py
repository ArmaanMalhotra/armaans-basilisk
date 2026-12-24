"""Reference values for the browser's time-to-fall note: python frontend/tests/tools/decay_reference.py"""
import json
from pathlib import Path

from armaans_basilisk.lifetime import RE_KM, decay

rows = [{"altitude_km": h, "mass_kg": m, "area_m2": a, "years": round(decay(RE_KM + h, 0, m, a, 2.2, "moderate")["years"], 6)}
        for h, m, a in ((200, 10, 0.14), (300, 4, 0.04), (400, 10, 0.14), (450, 100, 3.6), (500, 4, 0.064))]
(Path(__file__).parents[1] / "fixtures" / "decay_reference.json").write_text(json.dumps(rows, indent=1) + "\n")
