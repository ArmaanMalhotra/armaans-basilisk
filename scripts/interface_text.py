"""List every piece of text a visitor can read, with the file it lives in.

    python scripts/interface_text.py > docs/redesign/COPY.md
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "frontend" / "src"
FILES = ["App.tsx", "OpenMenu.tsx", "Panels.tsx", "api.ts", "engine.ts", "engine.worker.ts", "build/BuildPage.tsx", "build/SimpleForm.tsx", "build/AdvancedForm.tsx", "build/Readouts.tsx", "build/SatelliteView.tsx",
         "ui/PlacePicker.tsx", "ui/controls.tsx", "model/defaults.ts", "model/simple.ts", "model/advanced.ts", "model/verdict.ts", "model/findings.ts", "three/buildScene.ts", "three/globeScene.ts",
         "view/ViewPage.tsx", "view/Globe.tsx", "view/Layers.tsx", "view/TimeBar.tsx", "view/Detail.tsx", "view/Chart.tsx", "view/Engineering.tsx", "view/result.ts"]
STRING = re.compile(r"'((?:[^'\\\n]|\\.)*)'|\"((?:[^\"\\\n]|\\.)*)\"|`((?:[^`\\]|\\.)*)`")
JSX = re.compile(r">\s*([^<>{}=;()\n]*[A-Za-z][^<>{}=;()\n]*?)\s*(?=[<{])")


def holes(t: str) -> str:
    """${...} becomes …, also when it holds more braces or quotes."""
    out, depth, i = "", 0, 0
    while i < len(t):
        if t.startswith("${", i):
            out, depth, i = out + ("…" if depth == 0 else ""), depth + 1, i + 2
            continue
        if depth:
            depth += {"{": 1, "}": -1}.get(t[i], 0)
        else:
            out += t[i]
        i += 1
    return out


def readable(t: str) -> bool:
    words = re.findall(r"[A-Za-z’']{2,}", t)
    if re.match(r"POST|DELETE|Content-Type|Enter$|Escape$|\(prefers|display:|const |spacecraft\.|…\.+json|…export", t):  # code, not text
        return False
    if not words or re.search(r"[#_/\\]|\.\w+\[|=>|\bvar\(|^\.|px\b|^M\d|\{|\}|\$|\bsource\b.*rev", t):
        return False
    return bool(re.match(r"^[A-Z…]", t) and len(t) > 2 and not re.fullmatch(r"[A-Z][a-z]+[A-Z]\w*", t)) or (len(words) >= 3 and "-" not in words[0])


def text_of(name: str) -> list[str]:
    code = (SRC / name).read_text()
    code = re.sub(r"/\*.*?\*/", "", code, flags=re.S)
    code = "\n".join(re.sub(r"(^|\s)//.*$", "", x) for x in code.split("\n") if not re.match(r"\s*(import|export \{)", x))
    code = re.sub(r"source: '(?:[^'\\]|\\.)*'", "", re.sub(r"className=(\"[^\"]*\"|\{`[^`]*`\})|const CDS = .*", "", code))
    found: list[tuple[int, str]] = []
    for m in STRING.finditer(code):
        found.append((m.start(), holes(next(g for g in m.groups() if g is not None))))
    for m in JSX.finditer(code):
        found.append((m.start(), m.group(1)))
    out: list[str] = []
    for _, t in sorted(found):
        t = re.sub(r"\s+", " ", t.replace("\\u00a0", " ").replace("\\'", "'")).strip()
        if readable(t) and t not in out:
            out.append(t)
    return out


def main() -> None:
    parts, count = [], 0
    for name in FILES:
        rows = text_of(name)
        if rows:
            parts.append(f"## {name}\n\n" + "\n".join(f"- {r}" for r in rows))
            count += sum(len(r.split()) for r in rows)
    rows = []
    for e in json.loads((SRC / "model/settings.json").read_text()):
        rows.append(f"- **{e['label']}** ({e['eng']}): {e['help']}")
        for _, label in e.get("options", []):
            rows.append(f"  - {label}")
    parts.append("## Advanced settings (settings.json)\n\n" + "\n".join(rows))
    count += sum(len(r.split()) - 1 for r in rows)
    demos = [yaml.safe_load(p.read_text()) for p in sorted((ROOT / "armaans_basilisk/demos").glob("*.yaml"))]
    rows = [f"- **{d['name']}**: {' '.join(d['description'].split())}" for d in demos]
    parts.append("## Demos\n\n" + "\n".join(rows))
    count += sum(len(r.split()) - 1 for r in rows)
    print(f"# Every piece of interface text\n\nMade by `scripts/interface_text.py`. {count} words. … marks a number or name filled in later.\n")
    print("\n\n".join(parts))


if __name__ == "__main__":
    main()
