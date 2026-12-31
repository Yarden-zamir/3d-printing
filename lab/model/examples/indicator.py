"""Original two-position bench indicator. Separate prints; add an M3 screw and washer."""

from kit import Assembly
from parts import M, journal, pin, screw_hole, soft_rivet


PARAMETERS = [
    dict(
        name="gap",
        label="Radial play",
        value=0.35,
        min=0.2,
        max=0.6,
        step=0.05,
        unit="mm",
        why="Allow rotation without touching the pivot",
    ),
    dict(
        name="travel",
        label="Pointer reach",
        value=33,
        min=33,
        max=45,
        step=1,
        unit="mm",
        why="Keep the button beyond the mounting plate",
    ),
]


def build(gap=0.35, travel=33):
    a = Assembly()
    deck = M.cube((52, 22, 5)).translate((-26, -11, 0))
    for x in (-19, 19):
        deck -= screw_hole(5).translate((x, 0, 0))
    axle, bore = journal(7, 4, gap=gap, axial=0.35)
    z = 5.35
    base = deck + axle.translate((0, 0, z))
    base -= pin(2.5, 12, -1)
    a.add("base", base, color="#416382", explode=(0, 0, -15))
    lever = (pin(14, 4) + M.cube((travel + 6, 12, 4)).translate((0, -6, 0))) - bore
    stud, hole = soft_rivet(panel=4)
    lever -= hole.translate((travel, 0, 0))
    # Overhang the deck beyond radius 29, keeping the pull-through lip clear.
    a.add("pointer", lever.translate((0, 0, z)), color="#E8B45A")
    knob = (stud + pin(9, 3, 4)).translate((travel, 0, z))
    a.add("button", knob, material="TPU", explode=(0, 0, 16))
    a.joint("base", "pointer", [-20, 20])
    a.joint("pointer", "button", [0, 0], kind="fixed")
    a.mate("pointer", "button")
    a.mate("base", "pointer", min(gap, 0.35))
    a.load("pointer", [travel, 0, 9.35], [0, 1, 0], "Thumb moving the pointer")
    return a
