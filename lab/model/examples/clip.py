"""Local snap cross-section. Add the clip to the outside of a lid at its upper end."""

from kit import Assembly
from parts import M, snap_clip, snap_pocket

PARAMETERS = [
    dict(
        name="gap",
        label="Gap per side",
        value=0.3,
        min=0.15,
        max=0.6,
        step=0.05,
        unit="mm",
        why="Play around the hooked end of the beam",
    ),
]


def build(gap=0.3):
    a = Assembly()
    wall = M.cube((4, 16, 16)).translate((-4, -8, -5)) - snap_pocket(gap=gap)
    a.add("wall", wall, color="#477F97")
    a.add("latch", snap_clip(gap=gap), color="#ED9850", explode=(12, 0, 6))
    a.mate("wall", "latch", gap)
    return a
