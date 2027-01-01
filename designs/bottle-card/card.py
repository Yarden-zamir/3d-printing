# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy","scipy","shapely","trimesh","mapbox-earcut","manifold3d","matplotlib"]
# ///
"""The lightest bottle opener in the outline of a credit card.

  uv run designs/bottle-card/card.py [thickness mm]     # writes out/card.stl and out/card.json

The shape is the clean version of what `solve.py` leaves over. x along the card, the hand at +x, print it flat."""
import json
import sys
from pathlib import Path

import numpy as np
import trimesh
from shapely.geometry import Polygon, box

import solve

OUT = Path(__file__).parent / "out"
THICK = 2.4
LENGTH, WIDTH = 85.6, 53.98
FULCRUM, TAB, HALF = 7.0, 22.0, 15.05  # the window: far edge, near edge, half its width
NOSE = 1.2  # the tab is this thin, so it gets under the skirt
mirror = lambda pts: [*pts, *[(x, -y) for x, y in reversed(pts)]]


def outline():
    h = WIDTH / 2
    outer = Polygon(mirror([(0, 11), (3.5, h), (31, h), (70, 12.6), (LENGTH, 12.6)])).buffer(-4).buffer(8).buffer(-4).intersection(box(0, -h, LENGTH, h))
    window = Polygon(mirror([(FULCRUM, HALF - 7.5), (FULCRUM + 4.5, HALF), (TAB - 4.5, HALF), (TAB, HALF - 7.5)])).buffer(-2.6).buffer(2.6)
    hole = Polygon(mirror([(42, 3.4), (68.5, 7.2)])).buffer(-2.4).buffer(2.4)
    return outer - window - hole, window


def solid(t):
    flat, window = outline()
    body = trimesh.creation.extrude_polygon(flat, t)
    # A ramp under the tab: full thickness 3 mm behind the edge, NOSE at the edge. The flat top side goes under the cap.
    ramp = Polygon([(TAB - 1, NOSE), (TAB + 3, t + 0.01), (TAB + 3, t + 1), (TAB - 1, t + 1)])
    cut = trimesh.creation.extrude_polygon(ramp, 13)
    cut.apply_transform(np.array([[1, 0, 0, 0], [0, 0, 1, -6.5], [0, 1, 0, 0], [0, 0, 0, 1]], float))
    return trimesh.boolean.difference([body, cut]) if t > NOSE + 0.1 else body


if __name__ == "__main__":
    t = float(sys.argv[1]) if len(sys.argv) > 1 else THICK
    OUT.mkdir(exist_ok=True)
    flat, _ = outline()
    import shapely

    cells = shapely.contains_xy(flat, solve.X, solve.Y)
    peak, top, bend, lift = solve.measure(cells, int(TAB), int(TAB - FULCRUM))
    part = solid(t)
    part.export(OUT / "card.stl")
    row = dict(thickness_mm=t, volume_cm3=round(part.volume / 1000, 2), moment_per_n=round(top, 3), hand_n=[round(lift * r, 1) for r in solve.RELEASE], watertight=part.is_watertight)
    for stuff, (strength, young, density) in solve.STUFF.items():
        row[stuff] = dict(thinnest_mm=[round(solve.thickness(top, r, strength, 1), 2) for r in solve.RELEASE], grams=round(part.volume * density / 1000, 1),
                          opens_up_to_n=round(strength * t**2 / 6 / top), bend_mm=round(float(bend * 60 / (young * t**3 / 12 / (1 - solve.NU**2))), 1))
    print(json.dumps(row, indent=1))
    (OUT / "card.json").write_text(json.dumps(row, indent=1))
