"""Pack the Python code the online demo runs in the visitor's browser: frontend/public/engine/engine.zip.

    python scripts/build_browser_engine.py

It holds this app's own modules, four plain-Python utility files of Basilisk (ISC licence) and the sgp4 package's Python
files (MIT licence), each with its licence.
"""

from __future__ import annotations

import importlib.metadata
import importlib.util
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "public" / "engine" / "engine.zip"
UTILITIES = ("macros", "orbitalMotion", "RigidBodyKinematics", "tleHandling")


def main() -> None:
    bsk = Path(importlib.util.find_spec("Basilisk").origin).parent
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted((ROOT / "armaans_basilisk").glob("*.py")):
            z.write(f, f"armaans_basilisk/{f.name}")
        for f in sorted((ROOT / "armaans_basilisk" / "examples").glob("*.yaml")):
            z.write(f, f"armaans_basilisk/examples/{f.name}")
        z.write(ROOT / "armaans_basilisk" / "validation_report.json", "armaans_basilisk/validation_report.json")
        for name in UTILITIES:
            z.write(bsk / "utilities" / f"{name}.py", f"bsk_utilities/{name}.py")
        licence = [p for p in importlib.metadata.files("bsk") or [] if "licen" in p.name.lower()]
        for p in licence[:1]:
            z.write(p.locate(), "bsk_utilities/LICENSE")
        for p in importlib.metadata.files("sgp4") or []:
            if p.suffix == ".py" and p.name != "tests.py" or "licen" in p.name.lower():
                z.write(p.locate(), "sgp4/LICENSE" if p.suffix != ".py" else str(p))
        if not licence or "sgp4/LICENSE" not in z.namelist():
            raise SystemExit("A bundled package has no licence file")
    print(f"{OUT}: {OUT.stat().st_size / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
