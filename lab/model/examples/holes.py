"""Two individual sections: M3 counterbore, heat-set insert. Check supplier dimensions."""

from kit import Assembly
from parts import M, insert_pocket, screw_hole

PARAMETERS = [
    dict(
        name="gap",
        label="Screw radial clearance",
        value=0.2,
        min=0.1,
        max=0.5,
        step=0.05,
        unit="mm",
        why="Clear the screw without losing the seat",
    ),
    dict(
        name="pilot",
        label="Insert pilot diameter",
        value=4.2,
        min=3.5,
        max=5.5,
        step=0.1,
        unit="mm",
        why="Use the insert supplier’s drawing, not the thread size",
    ),
]


def build(gap=0.2, pilot=4.2):
    a = Assembly()
    plate = M.cube((18, 18, 5)).translate((-9, -9, 0)) - screw_hole(5, gap=gap)
    boss = M.cube((18, 18, 9)).translate((-9, -9, 0)) - insert_pocket(9, pilot, 5)
    a.add("plate", plate.translate((-11, 0, 0)), color="#5B94A3")
    a.add("boss", boss.translate((11, 0, 0)), color="#DD9858")
    return a
