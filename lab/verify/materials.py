"""Works out `use` in materials.json from its sources. Run it after a change of a source: uv run python materials.py"""

import json
import re
from pathlib import Path
from statistics import median

FILE = Path(__file__).with_name("materials.json")
QUANTITIES = {"strength": "tensile_strength", "elongation": "elongation", "flexural_strength": "flexural_strength", "flexural_modulus": "flexural_modulus"}


def rows(sources, quantity, direction):
    return [(t["mean"], t["spread"] or 0) for s in sources for t in s["tests"] if t["quantity"] == quantity and t["direction"] == direction]


def use(book, m):
    kin = [s for k in m.get("range_also_from", []) for s in book[k]["sources"]]
    near = m.get("range_only_sources", []) + [s for k in m.get("range_also_from", []) for s in book[k].get("range_only_sources", [])]
    wide, own = m["sources"] + kin + near, m["sources"] or kin

    def triple(quantity, direction, also=None):
        mid, all_ = rows(own, quantity, direction), rows(wide, also or quantity, direction) + (rows(wide, quantity, direction) if also else [])
        return [round(min(a - b for a, b in all_), 3), round(median(a for a, _ in mid), 3), round(max(a + b for a, b in all_), 3)] if mid else None

    out = {}
    for d in ("xy", "z"):
        kind = "tensile_modulus" if rows(own, "tensile_modulus", d) else "flexural_modulus"
        out[f"modulus_{d}_mpa"] = triple(kind, d, "tensile_modulus")
        for name, q in QUANTITIES.items():
            v = triple(q, d)
            if v:
                out[f"{name}_{d}_{'pct' if name == 'elongation' else 'mpa'}"] = v
    soft = rows(wide, "stress_at_20pct", "xy")
    if soft:
        out["secant_20pct_mpa"] = [round(f(a / 0.2 for a, _ in soft), 3) for f in (min, median, max)]
    out["modulus_kind"] = "tensile" if rows(own, "tensile_modulus", "xy") else "bending"
    # No range-only source gives the z direction: widen z by the same share as xy.
    xy, z = out["modulus_xy_mpa"], out["modulus_z_mpa"]
    if xy and z and rows(near, "tensile_modulus", "xy"):
        z[0], z[2] = round(min(z[0], z[1] * xy[0] / xy[1]), 3), round(max(z[2], z[1] * xy[2] / xy[1]), 3)
    return {k: v for k, v in out.items() if v}


def read():
    return json.loads(FILE.read_text(encoding="utf8"))


def fill(data):
    for m in data["materials"].values():
        if m["sources"] or m.get("range_also_from"):
            m["use"] = use(data["materials"], m)
    return data


def text(data):
    """JSON with short lists and test rows on one line, so that a change is easy to read."""
    s = json.dumps(data, ensure_ascii=False, indent=1)
    return re.sub(r"(\[|\{)\s*\n\s*([^\[\]{}]*?)\s*\n\s*(\]|\})", lambda m: m[1] + re.sub(r"\s*\n\s*", " ", m[2]) + m[3], s) + "\n"


if __name__ == "__main__":
    FILE.write_text(text(fill(read())), encoding="utf8", newline="\n")
