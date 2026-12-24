"""The form is generated from frontend/src/model/settings.json. This keeps that file in step with the schema."""

import json
from pathlib import Path
from typing import Literal, get_args, get_origin

import annotated_types as at
import pytest
from pydantic import BaseModel
from pydantic_core import PydanticUndefined

from armaans_basilisk.schema import RfLink, Scenario

ENTRIES = json.loads((Path(__file__).resolve().parents[1] / "frontend/src/model/settings.json").read_text())
BY_PATH = {e["path"]: e for e in ENTRIES}
GROUPS = {"orbit", "body", "panels", "pointing", "power", "payload", "radio", "places", "failures", "sim"}


def models(ann):
    """Pydantic models inside an annotation, and whether they sit in a list."""
    if isinstance(ann, type) and issubclass(ann, BaseModel):
        return [ann], False
    if get_origin(ann) is Literal:
        return [], False
    found, many = [], False
    for x in get_args(ann):
        m, k = models(x)
        found, many = found + m, many or k
    return found, many or (get_origin(ann) is list and bool(found))


def walk(model, prefix=""):
    """(path, field) for every setting a person can change."""
    for name, f in model.model_fields.items():
        inner, many = models(f.annotation)
        if not inner:
            if not (prefix.startswith("orbit<") and name == "type"):  # one choice, listed once as orbit.type
                yield prefix + name, f
            continue
        if RfLink in inner:  # the switch that turns the whole block on is a setting too
            yield prefix + name, f
        for m in inner:
            tag = f"<{m.model_fields['type'].default}>" if name == "orbit" else ""
            yield from walk(m, f"{prefix}{name}{tag}{'[]' if many else ''}.")


FIELDS = dict(walk(Scenario))


def test_every_schema_setting_is_in_the_registry():
    assert len(FIELDS) > 130
    assert sorted(set(FIELDS) - set(BY_PATH)) == [], "add these to settings.json"
    assert sorted(set(BY_PATH) - set(FIELDS) - {"orbit.type"}) == [], "these are no longer in the schema"
    assert len(BY_PATH) == len(ENTRIES), "a path is listed twice"


@pytest.mark.parametrize("path", sorted(set(FIELDS) & set(BY_PATH)))
def test_entry_agrees_with_the_schema(path):
    e, f = BY_PATH[path], FIELDS[path]
    assert e["group"] in GROUPS
    assert e["label"] and e["eng"] and e["help"].endswith("."), "needs a label, an engineering name and a sentence"
    if f.default is not PydanticUndefined and path != "simulation.start_utc":
        assert e["default"] == f.default
    if f.default is None:
        assert e.get("nullable") or e["kind"] == "link"
    low = max([m.ge for m in f.metadata if isinstance(m, at.Ge)] + [m.gt for m in f.metadata if isinstance(m, at.Gt)], default=None)
    high = min([m.le for m in f.metadata if isinstance(m, at.Le)] + [m.lt for m in f.metadata if isinstance(m, at.Lt)], default=None)
    if "min" in e and low is not None:
        assert e["min"] >= low
    if "max" in e and high is not None:
        assert e["max"] <= high
    if e["kind"] in ("number", "integer", "percent", "rate", "bytes") and not path.startswith("monte_carlo.dispersions"):
        assert "min" in e and "max" in e and "step" in e
    if e["kind"] in ("number", "integer", "percent", "rate", "bytes"):  # the page refuses the same numbers as the engine
        assert {k: e.get(k) for k in ("gt", "ge", "lt", "le")} == {k: next((getattr(m, k) for m in f.metadata if isinstance(m, c)), None) for k, c in (("gt", at.Gt), ("ge", at.Ge), ("lt", at.Lt), ("le", at.Le))}
    literal = next((a for a in [f.annotation, *get_args(f.annotation)] if get_origin(a) is Literal), None)
    if literal and e["kind"] == "select":
        assert {o[0] for o in e["options"]} == set(get_args(literal))


def test_orbit_choices_match():
    kinds = {t.model_fields["type"].default for t in models(Scenario.model_fields["orbit"].annotation)[0]}
    assert {o[0] for o in BY_PATH["orbit.type"]["options"]} == kinds


def test_no_forbidden_words():
    text = " ".join(e["label"] + " " + e["help"] for e in ENTRIES).lower()
    for w in ("seamless", "robust", "powerful", "leverage", "unlock", "insight", "comprehensive", "elevate", "journey", "delve", "!", "—"):
        assert w not in text
