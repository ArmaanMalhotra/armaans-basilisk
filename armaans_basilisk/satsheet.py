"""Turn a Satsheet project (spacecraft budgets: mass, power modes, link, data) into a scenario.

Satsheet works out one worst orbit from averages. The scenario built here starts from the same assumptions (same loads and
margins, same array output, same conversion losses), so differences in the first run come from the orbit, the passes and the
timing. Every value that had to be guessed or changed is listed in the notes.

Numbers in a Satsheet file are formulas ("2 * battery.mass", "1361 W/m^2"), so this module has a small evaluator for them.
"""

from __future__ import annotations

import math
import re

from .schema import Scenario

R_EQ_KM = 6378.1366
FLUX = 1361.0

# ------------------------------------------------------------------------------------------------ units and formulas
_DIMS = ("kg", "m", "s", "A", "K", "bit")


def _d(**k):
    return tuple(k.get(n, 0) for n in _DIMS)


_NONE = _d()
_PREFIX = {"p": 1e-12, "n": 1e-9, "u": 1e-6, "µ": 1e-6, "m": 1e-3, "c": 1e-2, "k": 1e3, "M": 1e6, "G": 1e9, "T": 1e12}
_PREFIXED = {"g": (1e-3, _d(kg=1)), "m": (1, _d(m=1)), "s": (1, _d(s=1)), "W": (1, _d(kg=1, m=2, s=-3)),
             "J": (1, _d(kg=1, m=2, s=-2)), "Wh": (3600, _d(kg=1, m=2, s=-2)), "A": (1, _d(A=1)), "Ah": (3600, _d(A=1, s=1)),
             "V": (1, _d(kg=1, m=2, s=-3, A=-1)), "Hz": (1, _d(s=-1)), "N": (1, _d(kg=1, m=1, s=-2)),
             "Pa": (1, _d(kg=1, m=-1, s=-2)), "bit": (1, _d(bit=1)), "b": (1, _d(bit=1)), "B": (8, _d(bit=1)),
             "bps": (1, _d(bit=1, s=-1)), "L": (1e-3, _d(m=3))}
_PLAIN = {"t": (1000, _d(kg=1)), "lb": (0.45359237, _d(kg=1)), "min": (60, _d(s=1)), "h": (3600, _d(s=1)), "d": (86400, _d(s=1)),
          "yr": (365.25 * 86400, _d(s=1)), "K": (1, _d(K=1)), "U": (0.1 * 0.1 * 0.1135, _d(m=3)), "deg": (math.pi / 180, _NONE),
          "rad": (1, _NONE), "%": (0.01, _NONE), "ppm": (1e-6, _NONE), "dB": (1, _NONE), "dBi": (1, _NONE)}
UNITS = {p + u: (f * s, d) for u, (s, d) in _PREFIXED.items() for p, f in {**_PREFIX, "": 1}.items()} | _PLAIN

_TOKEN = re.compile(r"\s*(?:(?P<num>(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|(?P<id>[A-Za-zµ_][A-Za-z0-9µ_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)"
                    r"|(?P<op><=|>=|==|!=|[-+*/^(),<>%])|(?P<str>\"[^\"]*\"))")


class FormulaError(ValueError):
    """Completes the sentence "the formula ..."."""


class InputError(ValueError):
    """Says which input is wrong; passed on unchanged by formulas that use it."""


def _same(a, b):
    if a[1] != b[1]:
        raise FormulaError("adds or compares different kinds of quantity")
    return a[1]


class _Parser:
    """value = (number in SI, dimension)."""

    def __init__(self, text: str, lookup):
        self.lookup, self.toks, pos = lookup, [], 0
        if len(text) > 2000:
            raise FormulaError("is too long")
        text = text.rstrip()
        while pos < len(text):
            m = _TOKEN.match(text, pos)
            if not m:
                raise FormulaError(f"has something unreadable at '{text[pos:pos + 10]}'")
            self.toks.append((m.lastgroup, m.group(m.lastgroup)))
            pos = m.end()
        self.i, self.depth = 0, 0

    def peek(self, k=0):
        return self.toks[self.i + k] if self.i + k < len(self.toks) else (None, None)

    def take(self, op=None):
        t = self.peek()
        if op is not None and t[1] != op:
            raise FormulaError(f"is missing '{op}'")
        self.i += 1
        return t

    def run(self):
        v = self.sum()
        if self.i != len(self.toks):
            raise FormulaError(f"has an unexpected '{self.peek()[1]}'")
        return v

    def sum(self):
        self.depth += 1
        if self.depth > 60:
            raise FormulaError("is nested too deeply")
        v = self.product()
        while self.peek()[1] in ("+", "-"):
            sign = 1 if self.take()[1] == "+" else -1
            w = self.product()
            v = (v[0] + sign * w[0], _same(v, w))
        self.depth -= 1
        return v

    def product(self):
        v = self.unary()
        while self.peek()[1] in ("*", "/"):
            k = 1 if self.take()[1] == "*" else -1
            w = self.unary()
            if k < 0 and w[0] == 0:
                raise FormulaError("divides by zero")
            v = (v[0] * w[0] if k > 0 else v[0] / w[0], tuple(a + k * b for a, b in zip(v[1], w[1])))
        return v

    def unary(self):
        if self.peek()[1] in ("+", "-"):
            s = -1 if self.take()[1] == "-" else 1
            v = self.unary()
            return (s * v[0], v[1])
        return self.power()

    def power(self):
        v = self.atom()
        if self.peek()[1] == "^":
            self.take()
            n = self.unary()
            if n[1] != _NONE or (v[1] != _NONE and n[0] != int(n[0])) or abs(n[0]) > 100:
                raise FormulaError("has an exponent that is not allowed")
            p = v[0] ** n[0]
            if isinstance(p, complex):
                raise FormulaError("takes a root of a negative number")
            v = (p, tuple(a * int(n[0]) for a in v[1]) if v[1] != _NONE else _NONE)
        return v

    def _unit_at(self, k):
        kind, t = self.peek(k)
        return kind in ("id", "op") and t in UNITS and self.peek(k + 1)[1] != "("

    def _unit(self):
        scale, dim = UNITS[self.take()[1]]
        n = 1
        if self.peek()[1] == "^":
            self.take()
            neg = self.peek()[1] == "-" and self.take() is not None
            kind, t = self.take()
            if kind != "num" or not float(t).is_integer() or float(t) > 9:
                raise FormulaError("has a unit with an unusual exponent")
            n = -int(float(t)) if neg else int(float(t))
        return scale**n, tuple(a * n for a in dim)

    def atom(self):
        kind, t = self.take()
        if t == "(":
            v = self.sum()
            self.take(")")
            return v
        if kind == "num":
            v, dim = float(t), _NONE
            if self._unit_at(0):
                s, dim = self._unit()
                v *= s
                while self.peek()[1] in ("*", "/") and self._unit_at(1):
                    k = 1 if self.take()[1] == "*" else -1
                    s, d2 = self._unit()
                    v, dim = v * s**k, tuple(a + k * b for a, b in zip(dim, d2))
            return v, dim
        if kind == "id":
            if self.peek()[1] == "(":
                return self.call(t)
            return self.lookup(t)
        raise FormulaError("is incomplete" if t is None else f"has an unexpected '{t}'")

    def call(self, name):
        self.take("(")
        if name == "to":
            v = self.sum()
            self.take(",")
            self.take()
            self.take(")")
            return v
        if name == "if":
            a = self.sum()
            op = self.take()[1]
            b = self.sum()
            _same(a, b)
            tests = {"<": a[0] < b[0], "<=": a[0] <= b[0], ">": a[0] > b[0], ">=": a[0] >= b[0], "==": a[0] == b[0], "!=": a[0] != b[0]}
            if op not in tests:
                raise FormulaError("has an if() without a comparison")
            self.take(",")
            x = self.sum()
            self.take(",")
            y = self.sum()
            self.take(")")
            return x if tests[op] else y
        args = [self.sum()]
        while self.peek()[1] == ",":
            self.take()
            args.append(self.sum())
        self.take(")")
        v = [a[0] for a in args]
        for a in args[1:] if name in ("min", "max", "sum") else []:
            _same(args[0], a)
        if name in ("min", "max", "sum"):
            return {"min": min, "max": max, "sum": sum}[name](v), args[0][1]
        if name == "abs":
            return abs(v[0]), args[0][1]
        if name in ("ceil", "floor", "round"):
            n = 10.0 ** max(-15, min(15, int(v[1]))) if name == "round" and len(v) > 1 else 1
            f = {"ceil": math.ceil, "floor": math.floor, "round": lambda x: math.floor(x + 0.5)}[name]
            return f(v[0] * n) / n, args[0][1]
        if name == "sqrt":
            if any(x % 2 for x in args[0][1]):
                raise FormulaError("takes the square root of an odd unit")
            return math.sqrt(v[0]), tuple(x // 2 for x in args[0][1])
        fn = {"sin": math.sin, "cos": math.cos, "tan": math.tan, "asin": math.asin, "acos": math.acos, "atan": math.atan,
              "exp": math.exp, "ln": math.log, "log10": math.log10, "db": lambda x: 10 * math.log10(x), "undb": lambda x: 10 ** (x / 10)}
        if name not in fn:
            raise FormulaError(f"uses an unknown function {name}()")
        if args[0][1] != _NONE:
            raise FormulaError(f"gives {name}() a value with units")
        return fn[name](v[0]), _NONE


# ------------------------------------------------------------------------------------------------ the project
_POLICY = {"cubesat-simple": {"estimate": 30, "new": 20, "modified": 15, "cots": 10, "measured": 5},
           "esa-sre-pa": {"estimate": 20, "new": 20, "modified": 10, "cots": 5, "measured": 5},
           "aiaa-s120a-like": {"estimate": 35, "new": 30, "modified": 20, "cots": 5, "measured": 0}, "none": {}}
_W, _KG, _BPS, _BIT, _M2 = _d(kg=1, m=2, s=-3), _d(kg=1), _d(bit=1, s=-1), _d(bit=1), _d(m=2)
_WH = _d(kg=1, m=2, s=-2)


def is_satsheet(data) -> bool:
    return isinstance(data, dict) and isinstance(data.get("components"), list) and isinstance(data.get("modes"), list) \
        and "marginPolicy" in data


class Project:
    """Evaluates a Satsheet project's formulas: roll-up of component values with quantities and margins."""

    def __init__(self, p: dict):
        self.p = p
        self.comps = {c["slug"]: c for c in p["components"]}
        self.kids: dict = {}
        for c in p["components"]:
            self.kids.setdefault(c.get("parentId"), []).append(c)
        roots = self.kids.get(None, [])
        if len(roots) != 1:
            raise ValueError("The Satsheet project must have exactly one top-level component")
        self.root = roots[0]
        seen, todo = set(), [self.root["id"]]
        while todo:
            i = todo.pop()
            if i not in seen:
                seen.add(i)
                todo += [c["id"] for c in self.kids.get(i, [])]
        lost = [c.get("name", c["slug"]) for c in p["components"] if c["id"] not in seen]
        if lost:
            raise ValueError(f"These components are not connected to the spacecraft: {', '.join(lost[:5])}. Fix the product tree in Satsheet")
        self.params = {q["slug"]: q["expr"] for q in p.get("parameters", [])}
        self.modes = {m["slug"]: m for m in p["modes"]}
        self.props = {q["key"]: q for q in p.get("properties", [])}
        self.busy: list = []
        self.cache: dict = {}
        orb = p["orbit"]
        if orb.get("source") == "elements":
            alt, inc = orb["elements"]["altitudeKm"], orb["elements"]["inclinationDeg"]
        else:
            if orb.get("source") == "omm":
                revs, inc = float(orb["omm"]["MEAN_MOTION"]), float(orb["omm"]["INCLINATION"])
            else:
                revs, inc = float(orb["tle"]["line2"][52:63]), float(orb["tle"]["line2"][8:16])
            if not 0.01 < revs < 20:
                raise ValueError(f"The orbit's mean motion ({revs:g} revolutions a day) is not possible")
            alt = (3.986004418e14 * (86400 / revs / (2 * math.pi)) ** 2) ** (1 / 3) / 1e3 - R_EQ_KM
        self.alt_km = alt
        self.orbit = {"altitude": (alt * 1e3, _d(m=1)), "inclination": (math.radians(inc), _NONE),
                      "period": (2 * math.pi * math.sqrt(((R_EQ_KM + alt) * 1e3) ** 3 / 3.986004418e14), _d(s=1))}

    def _memo(self, key, fn):
        if key in self.cache:
            return self.cache[key]
        if key in self.busy:
            raise FormulaError("depends on itself")
        if len(self.busy) > 100:
            raise RecursionError
        self.busy.append(key)
        try:
            self.cache[key] = fn()
        finally:
            self.busy.pop()
        return self.cache[key]

    def eval(self, expr, dim=None, what=""):
        """SI value of a formula; dim checks what kind of quantity it is."""
        try:
            v = _Parser(str(expr), self.ref).run()
            if dim is not None and v[1] != dim and v[0] != 0:
                raise FormulaError("has the wrong units")
        except InputError:
            raise
        except RecursionError:
            raise InputError(f"{what or 'A formula'}: too many formulas refer to each other in a chain") from None
        except (ValueError, ArithmeticError, TypeError) as e:
            if what:
                raise InputError(f"{what}: the formula '{str(expr)[:80]}' {e if isinstance(e, FormulaError) else 'has no result'}") from None
            raise
        if isinstance(v[0], complex) or not math.isfinite(v[0]):
            raise InputError(f"{what or 'A formula'}: '{str(expr)[:80]}' has no finite result")
        return v

    def total(self, comp, prop, mode=None, basis="cbe"):
        """Roll-up of one property: own value with its margin, plus children, times quantity."""
        def go():
            own = self.own(comp, prop, mode)
            k = 1 + self.margin(comp, prop) if basis == "mev" else 1
            return ((own * k + sum(self.total(c, prop, mode, basis) for c in self.kids.get(comp["id"], []))) * comp.get("quantity", 1))
        return self._memo((comp["id"], prop, mode, basis), go)

    def own(self, comp, prop, mode):
        return self._memo((comp["id"], prop, mode, "own"), lambda: self._own(comp, prop, mode))

    def _own(self, comp, prop, mode):
        e = (comp.get("values") or {}).get(prop)
        if not e:
            return 0.0
        expr = (e.get("byMode") or {}).get(self.modes[mode]["id"]) if mode else None
        expr = e.get("expr") if expr is None else expr
        if expr is None or str(expr).strip() == "":
            return 0.0
        dim = {"mass": _KG, "power": _W, "data_rate": _BPS}.get(prop)
        return self.eval(expr, dim, f"{comp.get('name', comp['slug'])}, {prop.replace('_', ' ')}")[0]

    def margin(self, comp, prop):
        if not self.props.get(prop, {}).get("applyMargin", prop in ("mass", "power")):
            return 0.0
        e = (comp.get("values") or {}).get(prop) or {}
        pct = e.get("marginPct")
        return (pct if pct is not None else _POLICY.get(self.p["marginPolicy"], {}).get(comp.get("maturity"), 0)) / 100

    def ref(self, name):
        if name in self.params:
            return self._memo(("param", name), lambda: self.eval(self.params[name], None, f"Parameter {name}"))
        head, *rest = name.split(".")
        if head == "orbit" and rest and rest[0] in self.orbit:
            return self.orbit[rest[0]]
        comp = self.root if head == "system" else self.comps.get(head)
        if comp is None or not rest:
            raise FormulaError(f"refers to {name}, which only Satsheet can work out")
        prop, *rest = rest
        mode = rest.pop(0) if self.props.get(prop, {}).get("modeDependent") and rest and rest[0] in self.modes else None
        basis = rest[0] if rest else "cbe"
        dim = {"mass": _KG, "power": _W, "data_rate": _BPS}.get(prop)
        if dim is None or basis not in ("cbe", "mev", "own", "margin", "total") or len(rest) > 1:
            raise FormulaError(f"refers to {name}, which this importer does not support")
        if basis == "own":
            return self.own(comp, prop, mode), dim
        if basis == "margin":
            cbe = self.total(comp, prop, mode)
            return (self.total(comp, prop, mode, "mev") / cbe - 1 if cbe else 0.0), _NONE
        v = self.total(comp, prop, mode, "cbe" if basis == "cbe" else "mev")
        return v * (1 + self.p.get("systemMarginPct", 0) / 100 if basis == "total" else 1), dim


# ------------------------------------------------------------------------------------------------ conversion
def _true_anomaly_deg(m_deg, e):
    m = math.radians(m_deg)
    x = m
    for _ in range(50):
        x -= (x - e * math.sin(x) - m) / (1 - e * math.cos(x))
    return math.degrees(2 * math.atan2(math.sqrt(1 + e) * math.sin(x / 2), math.sqrt(1 - e) * math.cos(x / 2)))


def _wrap(deg):
    return (deg + 180) % 360 - 180


def _unique(names):
    out: list = []
    for n in names:
        base, k = n, 2
        while n in out:
            n, k = f"{base} ({k})", k + 1
        out.append(n)
    return out


_FORMS = [(2.0, "1U", (0.1, 0.1, 0.1135)), (6.0, "3U", (0.1, 0.1, 0.3405)), (14.0, "6U", (0.2263, 0.1, 0.366)),
          (24.0, "12U", (0.2263, 0.2263, 0.366))]


def to_scenario(p: dict, margins: str = "total") -> dict:
    """{'scenario': ..., 'notes': [{'kind': 'copied' | 'changed' | 'assumed', 'text': ...}], 'budget': {...}}

    margins: 'total' = loads and mass with maturity and system margins, as in Satsheet's own budgets; 'cbe' = best estimates."""
    if p.get("schemaVersion") != 1:
        raise ValueError(f"This importer reads Satsheet project files of version 1, not {p.get('schemaVersion')}")
    try:
        return _convert(p, margins)
    except (KeyError, TypeError, AttributeError, IndexError) as e:
        raise ValueError(f"This does not look like a complete Satsheet project file (problem at {e})") from None


def _convert(p, margins):
    pr = Project(p)
    notes = []

    def note(kind, text):
        notes.append({"kind": kind, "text": text})

    k_sys = 1 + p.get("systemMarginPct", 0) / 100 if margins == "total" else 1.0
    basis = "mev" if margins == "total" else "cbe"
    mass = pr.total(pr.root, "mass", None, basis) * k_sys
    if mass <= 0:
        raise ValueError("The Satsheet project has no mass yet; add it before importing")
    note("copied", f"Mass {mass:.2f} kg and all loads " + ("include Satsheet's maturity and system margins." if margins == "total"
                                                          else "are best estimates without margins."))

    # ---- orbit
    o, an = p["orbit"], p["orbit"].get("analysis") or {}
    start = an.get("startUtc")
    if o["source"] == "elements":
        el = o["elements"]
        e = el.get("eccentricity", 0)
        if el.get("ssoLtanHours") is not None:
            orbit = {"type": "sun_synchronous", "altitude_km": el["altitudeKm"], "ltan_hours": el["ssoLtanHours"] % 24,
                     "true_anomaly_deg": _wrap(el.get("argPerigeeDeg", 0) + el.get("meanAnomalyDeg", 0))}
            if e > 0:
                note("changed", f"The Sun-synchronous orbit is circular here (Satsheet has eccentricity {e:g}).")
        else:
            orbit = {"type": "keplerian", "altitude_km": el["altitudeKm"], "eccentricity": e, "inclination_deg": el["inclinationDeg"],
                     "raan_deg": _wrap(el["raanDeg"]), "arg_perigee_deg": _wrap(el.get("argPerigeeDeg", 0)),
                     "true_anomaly_deg": _wrap(_true_anomaly_deg(el.get("meanAnomalyDeg", 0), e))}
            start = el.get("epoch") or start
        note("copied", f"Orbit: {el['altitudeKm']:g} km. Satsheet treats these as mean elements; here they are the exact state at the "
                       "start, so pass times can differ by minutes after a few days.")
    else:
        tle = o.get("tle")
        if o["source"] == "omm":
            from sgp4 import exporter, omm
            from sgp4.api import Satrec

            sat = Satrec()
            fields = {k: str(v) for k, v in o["omm"].items()}
            for k, v in (("CLASSIFICATION_TYPE", "U"), ("EPHEMERIS_TYPE", "0"), ("ELEMENT_SET_NO", "999"), ("REV_AT_EPOCH", "0")):
                fields.setdefault(k, v)
            try:
                omm.initialize(sat, fields)
                l1, l2 = exporter.export_tle(sat)
            except (ValueError, KeyError) as e:
                raise ValueError(f"The project's OMM orbit cannot be written as a TLE ({e})") from None
            tle = {"line1": l1, "line2": l2, "name": fields.get("OBJECT_NAME")}
        orbit = {"type": "tle", "line1": tle["line1"], "line2": tle["line2"], "name": tle.get("name")}
        note("changed", "The orbit comes from orbital elements (TLE/OMM). The run starts at their epoch, not at Satsheet's analysis date.")
    if not start:
        note("assumed", "The file has no dates, so the run starts on 21 March 2027.")
    elif o["source"] == "elements" and o["elements"].get("ssoLtanHours") is not None and o["elements"].get("epoch") not in (None, start):
        note("changed", "The run starts at Satsheet's analysis date. The local time of the node is kept, so the elements' own date is not needed.")
    sim = {"duration_hours": 24, "step_s": 10, **({"start_utc": start} if start else {})}

    # ---- ground stations and targets
    gs = p.get("groundStations", [])
    names = _unique([g["name"] for g in gs])
    stations = [{"name": n, "lat_deg": g["latDeg"], "lon_deg": _wrap(g["lonDeg"]), "alt_m": g.get("altM", 0),
                 "min_elevation_deg": max(0, g["minElevationDeg"])} for n, g in zip(names, gs)]
    dl_names = [n for n, g in zip(names, gs) if g.get("useForData", True) is not False]
    targets = []
    r_orb = R_EQ_KM + pr.alt_km
    for n, t in zip(_unique(names + [t["name"] for t in p.get("targets") or []])[len(names):], p.get("targets") or []):
        x = r_orb * math.sin(math.radians(t["maxOffNadirDeg"])) / R_EQ_KM
        targets.append({"name": n, "lat_deg": t["latDeg"], "lon_deg": _wrap(t["lonDeg"]), "min_sun_elevation_deg": t.get("minSunElevationDeg"),
                        "min_elevation_deg": round(math.degrees(math.acos(x)), 2) if x < 1 else 0.0})
    if targets:
        note("changed", "Each target's largest off-nadir angle became the smallest elevation of the satellite seen from the target.")

    # ---- loads from modes
    P = {s: pr.total(pr.root, "power", s, basis) * k_sys for s in pr.modes}
    D = {s: pr.total(pr.root, "data_rate", s) / 1e3 for s in pr.modes}
    duty = {s: (m.get("duty") or {}) for s, m in pr.modes.items()}
    kind = {s: d.get("kind", "none") for s, d in duty.items()}
    rest = [s for s in pr.modes if kind[s] == "remainder"]
    base_W = sum(P[s] for s in rest) / len(rest) if rest else 0.0
    base_D = sum(D[s] for s in rest) / len(rest) if rest else 0.0
    if rest:
        note("copied", f"Base load {base_W:.2f} W, always on: mode {' and '.join(pr.modes[s]['name'] for s in rest)}.")
    else:
        note("assumed", "No mode fills the remaining time, so nothing runs between the other modes (as in Satsheet's budget). "
                        "Check that a base load is not missing.")
    links = {x["id"]: x for x in p.get("links", [])}
    dc = p.get("data") or {}
    link_in = links.get(dc.get("downlinkLinkId"))
    rate_bps = link_in["dataRateBps"] if link_in else pr.eval(dc["downlinkRateExpr"], _BPS, "Downlink rate")[0] if dc.get("downlinkRateExpr") else 0
    comms_on = bool(rate_bps > 0 and dl_names)

    side = {"sunlight": 0.0, "eclipse": 0.0}  # extra watts in each part of the orbit
    side_D = {"sunlight": 0.0, "eclipse": 0.0}
    loads, tx_W, spread = [], 0.0, 0.0
    period_min = pr.orbit["period"][0] / 60

    def share(s):  # part of the orbit, for modes set by time
        v = max(0, duty[s].get("value") or 0) / (100 if kind[s] == "fraction" else period_min)
        return v if kind[s] in ("fraction", "minutesPerOrbit") else 0.0
    asked = sum(share(s) for s in pr.modes)
    if asked > 1:
        note("changed", f"The modes ask for {asked:.0%} of the orbit; each was scaled down to fit, as in Satsheet.")
    for s, m in pr.modes.items():
        k, v = kind[s], duty[s].get("value")
        dW, dD = P[s] - base_W, D[s] - base_D
        if k in ("eclipse", "sunlit"):
            f = min(100, max(0, 100 if v is None else v)) / 100
            w = "eclipse" if k == "eclipse" else "sunlight"
            side[w] += f * dW
            side_D[w] += f * dD
            note("copied" if f == 1 else "changed", f"Mode {m['name']} runs in {'eclipse' if k == 'eclipse' else 'sunlight'}"
                 + ("." if f == 1 else f" for {f:.0%} of it; its extra load is spread evenly over that time."))
        elif k == "contact":
            if comms_on:
                tx_W += dW
                if dD > 0:
                    loads.append({"name": f"{m['name']} data", "power_W": 0.0, "when": "ground_pass", "data_rate_kbps": dD})
                    note("copied", f"Mode {m['name']} also makes {dD:.3g} kbit/s more data, during every contact.")
                note("changed", f"Mode {m['name']} uses less than the base load; the difference is ignored." if dW < 0 else
                                f"Mode {m['name']}: {dW:.2f} W on top of the base load is drawn while transmitting. The simulation "
                                "transmits only while data is waiting and the link closes, not for every contact.")
            elif dW < 0 and dD <= 0:
                note("changed", f"Mode {m['name']} uses less than the base load; the difference is ignored.")
            else:
                loads.append({"name": m["name"], "power_W": max(0.0, dW), "when": "ground_pass", "data_rate_kbps": max(0.0, dD)})
        elif k in ("fraction", "minutesPerOrbit"):
            f = share(s) / max(1.0, asked)
            if targets and dD > 0 and dW >= 0:
                loads.append({"name": m["name"], "power_W": dW, "when": "target_access", "data_rate_kbps": dD})
                note("changed", f"Mode {m['name']} now runs when a target is in view, instead of {f:.1%} of every orbit. The data volume "
                                "will differ; that is the point of simulating it.")
            else:
                spread += f * dW
                side_D["sunlight"] += f * dD
                side_D["eclipse"] += f * dD
                note("changed", f"Mode {m['name']} ({f:.0%} of the orbit) is spread out as an average load. For its real timing, give it its own "
                                "load tied to sunlight, eclipse, passes or targets.")
        elif k == "none" and P[s] > 0:
            note("copied", f"Mode {m['name']} ({P[s]:.2f} W) is not part of the normal scenario and was left out.")
    lo = min(side.values())
    always = base_W + spread + lo
    if always < 0:
        note("assumed", "The base load would be negative, so it was set to zero. Check the mode powers.")
        always = 0.0
    lo_D = max(0.0, base_D + min(side_D.values()))
    loads.insert(0, {"name": "base load", "power_W": always, "when": "always", "data_rate_kbps": 0.0 if comms_on else lo_D})
    for w in ("sunlight", "eclipse"):
        extra, extra_D = side[w] - lo, side_D[w] - min(side_D.values())
        if extra > 1e-9 or extra_D > 1e-9:
            loads.append({"name": f"{w} load", "power_W": extra, "when": w, "data_rate_kbps": extra_D})
    for ld, n in zip(loads, _unique([("transmitter mode" if ld["name"] == "transmitter" else ld["name"]) for ld in loads])):
        ld["name"] = n
        ld["power_W"], ld["data_rate_kbps"] = round(ld["power_W"], 6), round(ld["data_rate_kbps"], 6)

    for s, m in pr.modes.items():
        if "safe" in f"{s} {m['name']}".lower():
            note("changed", f"The design review's safe mode keeps the base load, {always:.3g} W. Satsheet's mode '{m['name']}' uses {P[s]:.3g} W: "
                            "enter that as the safe-mode power on the Review page.")

    # ---- arrays, battery, losses
    pw = p["power"]
    years, aged = 2.0, False
    if pw["arrayMode"] == "panels":
        a = pw["panels"]
        ev = {k: pr.eval(a[k], dim, f"Solar array, {k}")[0] for k, dim in (
            ("areaM2", _M2), ("cellEfficiency", _NONE), ("packingFactor", _NONE), ("avgCosineFactor", _NONE),
            ("degradationPerYearPct", _NONE), ("solarFluxWm2", _d(kg=1, s=-3)))}
        years = pr.eval(a["missionYears"], None, "Solar array, missionYears")
        years = years[0] / (UNITS["yr"][0] if years[1] == _d(s=1) else 1)
        eff = ev["cellEfficiency"] * ev["packingFactor"] * (1 - ev["degradationPerYearPct"]) ** years * ev["solarFluxWm2"] / FLUX
        area = ev["areaM2"] * ev["avgCosineFactor"]
        aged = True
        note("assumed", f"The solar array is one Sun-facing panel of {area:.3f} m²: Satsheet's {ev['areaM2']:g} m² times its average angle factor "
                        f"{ev['avgCosineFactor']:g}, at end-of-life output. Replace it with your real panels and attitude to find out whether "
                        "that factor holds.")
    else:
        w = pr.eval(pw["sunlitGenerationW"], _W, "Array output")[0]
        eff, area = 0.28, w / (FLUX * 0.28)
        note("assumed", f"The solar array is one Sun-facing panel sized to give Satsheet's {w:g} W. Replace it with your real panels and attitude.")
    if not (area > 0 and 0 < eff <= 0.5):
        raise ValueError(f"The solar array works out as {area:.3g} m² at {eff:.1%} efficiency; check its values in Satsheet")
    cap = pr.eval(pw["batteryCapacityWh"], None, "Battery capacity")
    cap_Wh = cap[0] / 3600 if cap[1] == _WH else cap[0] if cap[1] == _NONE else 0
    if cap_Wh <= 0:
        raise ValueError("The battery capacity is zero or not an energy; check it in Satsheet")

    def fraction(expr, what, low=0.0):
        x = pr.eval(expr, _NONE, what)[0]
        if not low < x <= 1:
            raise ValueError(f"{what} is '{expr}', which means {x:.0%}; it must be above {low:.0%} and at most 100 %. Did you leave out the % sign?")
        return x
    dod = fraction(pw["maxDodPct"], "Maximum depth of discharge")
    xe = fraction(pw["eclipsePathEfficiency"], "Eclipse path efficiency", 0.1)
    xd = fraction(pw["daylightPathEfficiency"], "Daylight path efficiency", 0.1)
    n_b = fraction(pw.get("batteryEfficiency") or "0.9", "Battery efficiency", 0.1)
    if xe / xd >= n_b:  # no room for a charging loss: put what loss there is into the discharge
        losses = {"array_to_bus": xd, "battery_charge": 1.0, "battery_discharge": min(1.0, xe / xd)}
    else:
        losses = {"array_to_bus": xd, "battery_charge": max(0.101, xe / (xd * n_b)), "battery_discharge": n_b}
    losses = {k: round(v, 5) for k, v in losses.items()}
    through = losses["array_to_bus"] * losses["battery_charge"] * losses["battery_discharge"]
    if abs(through - xe) > 0.002:
        note("changed", f"The path through the battery is {through:.0%} efficient here, not Satsheet's {xe:.0%}: it cannot be better than "
                        "the direct path, nor have more than 90 % charging loss.")
    note("copied", f"Battery {cap_Wh:g} Wh, starting full, with an alarm at {1 - dod:.0%} charge (Satsheet's {dod:.0%} depth-of-discharge limit). Conversion "
                   f"losses: {xd:.0%} reaches the loads by day and {through:.0%} through the battery.")

    # ---- radio and data
    comms = {"enabled": comms_on}
    if comms_on:
        usable = pr.eval(dc.get("usableContactFraction") or "1", _NONE, "Usable contact fraction")[0]
        comms |= {"downlink_rate_kbps": rate_bps / 1e3, "transmitter_power_W": round(max(0.0, tx_W), 6), "housekeeping_kbps": round(lo_D, 6)}
        if len(dl_names) < len(names):
            comms["stations"] = dl_names
        if dc.get("storageExpr"):
            comms["storage_capacity_MB"] = pr.eval(dc["storageExpr"], _BIT, "Storage")[0] / 8e6
            if comms["storage_capacity_MB"] <= 0:
                raise ValueError("The onboard storage is zero; correct it in Satsheet, or clear it")
        else:
            comms["storage_capacity_MB"] = 8000.0
            note("assumed", "Storage is not in the file; 8 GB is assumed.")
        if link_in:
            q = link_in
            comms["link"] = {
                "frequency_MHz": q["frequencyMHz"], "tx_power_W": q["txPowerW"], "tx_line_loss_dB": q["txLineLossDb"],
                "tx_gain_dBi": q["txAntennaGainDbi"], "antenna_beamwidth_deg": None, "tx_pointing_loss_dB": q["txPointingLossDb"],
                "polarization_loss_dB": q["polarizationLossDb"], "atmospheric_loss_dB": q.get("atmosphericLossDb"),
                "ionospheric_loss_dB": q["ionosphericLossDb"], "rain_loss_dB": q["rainLossDb"], "other_loss_dB": q["rxPointingLossDb"],
                "station_g_over_t_dBK": round(q["rxAntennaGainDbi"] - q["rxLineLossDb"] - 10 * math.log10(q["systemNoiseTempK"]), 3),
                "implementation_loss_dB": q["implementationLossDb"], "protocol_efficiency": max(0.01, min(1.0, usable)),
                "occupied_bandwidth_kHz": q["dataRateBps"] / 1e3,
                "modes": [{"rate_kbps": q["dataRateBps"] / 1e3, "required_ebn0_dB": q["requiredEbN0Db"]}]}
            note("copied", f"Link budget: {q['name']}. The antenna is assumed to point well enough all the time, as in Satsheet; give it a "
                           "beamwidth to include the attitude. The simulation transmits only with at least 3 dB of margin.")
            note("assumed", "Occupied bandwidth is set to the data rate. Correct it before you use the power-flux-density check.")
            if usable < 1:
                note("copied", f"The usable share of contact time ({usable:.0%}) became the protocol efficiency.")
        else:
            comms["downlink_rate_kbps"] *= max(0.01, min(1.0, usable))
            note("changed", f"The downlink rate is multiplied by the usable share of contact time ({usable:.0%}).")
        others = [x["name"] for x in links.values() if x is not link_in]
        if others:
            note("changed", f"Only one downlink is simulated. Left out: {', '.join(others)}.")
    else:
        note("changed", "No downlink is simulated: the project's data budget has no link or rate, or no ground station is used for data.")

    # ---- body
    ff, dims = next(((f, d) for m_max, f, d in _FORMS if mass <= m_max), ("custom", None))
    if dims is None:
        side_m = (mass / 300) ** (1 / 3)
        dims = (side_m,) * 3
    x, y, z = dims
    inertia = [mass / 12 * (y * y + z * z), mass / 12 * (x * x + z * z), mass / 12 * (x * x + y * y)]
    note("assumed", f"Satsheet has no shape: the body is taken as {ff if ff != 'custom' else 'a cube'}, from the mass. Correct it in the spacecraft "
                    "section if you use reaction wheels or tumbling.")
    lt = p.get("lifetime") or {}
    env = {}
    if lt:
        env = {"drag_area_m2": pr.eval(lt["dragAreaM2"], _M2, "Drag area")[0], "drag_coefficient": pr.eval(lt["cd"], _NONE, "Drag coefficient")[0]}
        note("copied", "Drag area and coefficient, used by the lifetime and licensing checks. Turn drag on to include it in the run.")
    if p.get("propulsion"):
        note("changed", "Propulsion and manoeuvres are not simulated. If you will de-orbit with it, tick that on the Licensing page.")
    if p.get("thermal"):
        note("changed", "The thermal budget is not simulated.")

    sc = Scenario.model_validate({
        "name": f"{p['name']} (from Satsheet)"[:120], "description": p.get("description") or "", "simulation": sim, "environment": env,
        "orbit": orbit, "ground_stations": stations, "targets": targets, "mission": {"primary_mission_years": min(30.0, max(0.0, years))},
        "spacecraft": {
            "name": pr.root["name"], "form_factor": ff, "mass_kg": round(mass, 4),
            "dimensions_m": [round(v, 4) for v in dims] if ff == "custom" else None,
            "inertia_kg_m2": [[round(inertia[0], 6), 0, 0], [0, round(inertia[1], 6), 0], [0, 0, round(inertia[2], 6)]],
            "attitude": {"mode": "sun_pointing", "pointing_axis_body": [0, 0, 1]},
            "solar_panels": [{"name": "equivalent array", "normal_body": [0, 0, 1], "area_m2": round(area, 6), "efficiency": round(eff, 6)}],
            "loads": loads, "battery": {"capacity_Wh": cap_Wh, "initial_soc": 1.0, "min_soc_alarm": round(min(1.0, max(0.0, 1 - dod)), 4)},
            "power_losses": losses, "comms": comms, "panels_at_end_of_life": aged}})
    return {"scenario": sc.model_dump(mode="json"), "notes": notes,
            "budget": {"mass_kg": mass, "mode_power_W": P, "mode_data_kbps": D, "sunlit_generation_W": area * eff * FLUX}}
