"""Unretained shaft and bearing. Add shoulders and retainers in the host."""

from kit import Assembly
from parts import M, journal

PARAMETERS = [
    dict(
        name="gap",
        label="Radial play",
        value=0.3,
        min=0.15,
        max=0.6,
        step=0.05,
        unit="mm",
        why="Leave clearance on each side of the shaft",
    ),
]


def build(gap=0.3):
    a = Assembly()
    axle, cutter = journal(gap=gap)
    bearing = M.cube((18, 18, 4)).translate((-9, -9, 0)) - cutter
    a.add("bearing", bearing, color="#518C9F")
    a.add("axle", axle, color="#F09543", explode=(0, 0, 12))
    a.mate("bearing", "axle", gap)
    a.joint("bearing", "axle", [-180, 180])
    return a
