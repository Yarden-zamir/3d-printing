"""CAD template for precise radii and native STEP."""

import build123d as b
from kit import Assembly


def build():
    width = 46
    with b.BuildPart() as plate:
        with b.BuildSketch():
            b.RectangleRounded(width, 24, 3)
        b.extrude(amount=5)
        with b.Locations((-15, 0, 5), (15, 0, 5)):
            b.CounterBoreHole(1.7, 3.25, 2)
    a = Assembly(engine="build123d")
    a.add("plate", plate.part, color="#8BAA9D")
    return a
