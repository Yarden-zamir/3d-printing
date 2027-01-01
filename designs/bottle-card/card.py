# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy","shapely","trimesh","mapbox-earcut","manifold3d","matplotlib","networkx","scipy"]
# ///
"""A bottle opener with the size and the look of a bank card (ID-1: 85.6 x 53.98 mm, corners of 3.18 mm).

  uv run designs/bottle-card/card.py [thickness mm] [--plain]     # writes out/card.stl

x along the card, the hand at +x. Print it flat with the chip up. `--plain` leaves out chip and text, for the solver."""
import sys
from pathlib import Path

import numpy as np
import trimesh
from matplotlib.font_manager import FontProperties
from matplotlib.textpath import TextPath
from shapely import affinity
from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

OUT = Path(__file__).parent / "out"
LENGTH, WIDTH, CORNER = 85.6, 53.98, 3.18
BAR, ROUND = 7.0, 15.1  # the window is a half moon: its straight side lies on the cap, its arc follows the skirt
NOSE, DEEP = 1.1, 0.3  # thickness of the tab at its edge; depth of chip and text, in the face that is pressed together
THICK = 2.0

rounded = lambda x0, y0, x1, y1, r: box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, quad_segs=24)


def window():
    half = Point(BAR, 0).buffer(ROUND, quad_segs=48).intersection(box(BAR, -ROUND, BAR + ROUND, ROUND))
    return half.buffer(-4.2, quad_segs=24).buffer(4.2, quad_segs=24)


def text(words, x, y, high, bold=True):
    path = TextPath((0, 0), words, size=high / 0.72, prop=FontProperties(family="DejaVu Sans Mono", weight="bold" if bold else "normal"))
    shape = Polygon()
    for loop in path.to_polygons():
        if len(loop) > 3:
            shape = shape.symmetric_difference(Polygon(loop).buffer(0))
    return affinity.translate(shape, x, y)


def chip(x, y):
    """The contacts of a chip card: a plate with the lines between its eight fields."""
    plate = rounded(x, y, x + 12.4, y + 9.8, 1.6)
    lines = [box(x, y + k, x + 3.6, y + k + 0.5) for k in (3.0, 6.3)] + [box(x + 8.8, y + k, x + 12.4, y + k + 0.5) for k in (3.0, 6.3)]
    lines += [box(x + 3.6, y, x + 4.1, y + 9.8), box(x + 8.3, y, x + 8.8, y + 9.8)]
    middle = rounded(x + 4.1, y + 2.6, x + 8.3, y + 7.2, 1)
    return plate.difference(unary_union([*lines, middle.buffer(0.5).difference(middle)]))


def card(t, plain=False):
    body = trimesh.creation.extrude_polygon(rounded(0, -WIDTH / 2, LENGTH, WIDTH / 2, CORNER) - window(), t)
    cuts = []
    if t > NOSE + 0.1:
        # A ramp on top along the arc, so the edge gets under the skirt: NOSE at the edge, full 3.2 mm behind it.
        side = np.array([[ROUND - 1, NOSE], [ROUND, NOSE], [ROUND + 3.2, t + 0.001], [ROUND + 3.2, t + 1], [ROUND - 1, t + 1]])
        steps = np.radians(np.linspace(-38, 38, 27))
        for a, b in zip(steps[:-1], steps[1:] + 0.004):
            wedge = [[BAR + r * np.cos(q), r * np.sin(q), z] for q in (a, b) for r, z in side]
            cuts.append(trimesh.convex.convex_hull(np.array(wedge)))
    if not plain:
        # "0330 0490" is 0.33 l at 4.9 %. No number, name or mark of a real card.
        flat = unary_union([chip(29.5, 3.4), text("0330 0490 0220 2027", 29.5, -8.2, 3.15), text("GOOD FOR ONE BEER", 29.5, -18.6, 2.3, False), text("OPENER", 61.5, 16.4, 3.4)])
        for piece in getattr(flat, "geoms", [flat]):
            if piece.area > 0.05:
                cut = trimesh.creation.extrude_polygon(piece, DEEP + 1)
                cut.apply_translation([0, 0, t - DEEP])
                cuts.append(cut)
    return trimesh.boolean.difference([body, *cuts]) if cuts else body


if __name__ == "__main__":
    sizes = [a for a in sys.argv[1:] if not a.startswith("-")]
    t = float(sizes[0]) if sizes else THICK
    OUT.mkdir(exist_ok=True)
    part = card(t, "--plain" in sys.argv)
    part.export(OUT / "card.stl")
    print(f"{t} mm, {part.volume / 1000:.2f} cm3, {part.volume * 1.24 / 1000:.1f} g of PLA, closed {part.is_watertight}, size {part.extents.round(2)}")
