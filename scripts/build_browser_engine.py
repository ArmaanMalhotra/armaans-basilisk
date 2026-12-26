"""Pack everything the website needs to fly a visitor's own design in their browser: frontend/public/engine/.

    python scripts/build_browser_engine.py

  engine.zip      this app's own modules, four plain-Python utility files of Basilisk (ISC licence) and the sgp4 package's
                  Python files (MIT licence), each with its licence
  python-<v>/     Python itself, built for browsers (Pyodide), with numpy, pydantic and PyYAML. Downloaded once, checked
                  against the hashes below, and served from our own site, so the page never loads code from anyone else's
  files.json      name and size of every file, for the progress bar, and a version that changes when anything does
  LICENSES.txt    who made the parts, their licences and where the source is
"""

from __future__ import annotations

import hashlib
import importlib.metadata
import importlib.util
import json
import shutil
import ssl
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "public" / "engine"
UTILITIES = ("macros", "orbitalMotion", "RigidBodyKinematics", "tleHandling")
PYODIDE = "314.0.8"
FROM = f"https://cdn.jsdelivr.net/pyodide/v{PYODIDE}/full/"
CACHE = Path.home() / ".cache" / "armaans-basilisk" / f"pyodide-{PYODIDE}"
# from the pyodide npm package. The lock file holds the hashes of the packages
CORE = {
    "pyodide.mjs": "1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70",
    "pyodide.asm.mjs": "22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972",
    "pyodide.asm.wasm": "e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329",
    "python_stdlib.zip": "2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28",
    "pyodide-lock.json": "5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010",
}
PACKAGES = ("numpy", "pydantic", "pyyaml")
LICENSES = f"""Everything in this folder is free software, unmodified except where noted.

Pyodide {PYODIDE}          MPL-2.0          source: https://github.com/pyodide/pyodide/tree/{PYODIDE}
Python 3.14             PSF-2.0          source: https://github.com/python/cpython (inside Pyodide)
numpy                   BSD-3-Clause     source: https://github.com/numpy/numpy
pydantic, pydantic-core MIT              source: https://github.com/pydantic/pydantic
PyYAML                  MIT              source: https://github.com/yaml/pyyaml
annotated-types         MIT              source: https://github.com/annotated-types/annotated-types
typing-extensions       PSF-2.0          source: https://github.com/python/typing_extensions
typing-inspection       MIT              source: https://github.com/pydantic/typing-inspection
Basilisk, four files    ISC              source: https://github.com/AVSLab/basilisk (engine.zip, bsk_utilities)
sgp4                    MIT              source: https://github.com/brandon-rhodes/python-sgp4 (engine.zip, sgp4)
Armaan's Basilisk       Apache-2.0       source: https://github.com/ArmaanMalhotra/armaans-basilisk

Each package carries its full licence text inside its own .whl or .zip file. MPL-2.0: https://www.mozilla.org/MPL/2.0/
"""


def fetch(name: str, sha256: str) -> bytes:
    """A file of Pyodide, from the cache or the web. Never used unless its hash is the expected one."""
    f = CACHE / name
    if f.exists() and hashlib.sha256(f.read_bytes()).hexdigest() == sha256:
        return f.read_bytes()
    try:
        import certifi  # Python from python.org on a Mac has no certificates of its own

        trusted = ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        trusted = ssl.create_default_context()
    with urllib.request.urlopen(urllib.request.Request(FROM + name, headers={"User-Agent": "armaans-basilisk-build"}), timeout=120, context=trusted) as r:
        data = r.read()
    got = hashlib.sha256(data).hexdigest()
    if got != sha256:
        raise SystemExit(f"{name} from {FROM} is not the expected file: sha256 {got}")
    CACHE.mkdir(parents=True, exist_ok=True)
    f.write_bytes(data)
    return data


def python_files() -> dict[str, bytes]:
    files = {name: fetch(name, sha) for name, sha in CORE.items()}
    lock, want = json.loads(files["pyodide-lock.json"])["packages"], [*PACKAGES]
    for name in want:  # grows as the packages these need are added
        p = lock[name.lower().replace("_", "-")]
        files[p["file_name"]] = fetch(p["file_name"], p["sha256"])
        want += [d for d in p["depends"] if d not in want]
    return files


def engine_files() -> dict[str, bytes]:
    bsk, app, out = Path(importlib.util.find_spec("Basilisk").origin).parent, ROOT / "armaans_basilisk", {}
    for f in sorted([*app.glob("*.py"), *app.glob("*.json"), *app.glob("examples/*.yaml")]):
        out[f"armaans_basilisk/{f.relative_to(app)}"] = f.read_bytes()
    for name in UTILITIES:
        out[f"bsk_utilities/{name}.py"] = (bsk / "utilities" / f"{name}.py").read_bytes()
    for p in [p for p in importlib.metadata.files("bsk") or [] if "licen" in p.name.lower()][:1]:
        out["bsk_utilities/LICENSE"] = p.locate().read_bytes()
    for p in importlib.metadata.files("sgp4") or []:
        if p.suffix == ".py" and p.name != "tests.py" or "licen" in p.name.lower():
            out["sgp4/LICENSE" if p.suffix != ".py" else str(p)] = p.locate().read_bytes()
    if not {"bsk_utilities/LICENSE", "sgp4/LICENSE"} <= out.keys():
        raise SystemExit("A bundled package has no licence file")
    return out


def pack(target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in engine_files().items():
            z.writestr(zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)  # the same input gives the same file


def main(out: Path = OUT) -> None:
    shutil.rmtree(out, ignore_errors=True)
    pack(out / "engine.zip")
    folder = out / f"python-{PYODIDE}"
    folder.mkdir()
    for name, data in python_files().items():
        (folder / name).write_bytes(data)
    (out / "LICENSES.txt").write_text(LICENSES)
    files = [f for f in [out / "engine.zip", *sorted(folder.iterdir())]]
    version = hashlib.sha256(b"".join(hashlib.sha256(f.read_bytes()).digest() for f in files)).hexdigest()[:12]
    (out / "files.json").write_text(json.dumps({"version": version, "python": folder.name + "/", "files": [
        {"name": str(f.relative_to(out)), "size": f.stat().st_size} for f in files]}))
    print(f"{out}: {sum(f.stat().st_size for f in files) / 1e6:.1f} MB, version {version}")


if __name__ == "__main__":
    main()
