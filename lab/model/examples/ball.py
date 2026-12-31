"""Section of a split socket. Secure both halves around the ball in the host."""

from kit import Assembly
from parts import ball_joint

PARAMETERS = [
    dict(
        name="gap",
        label="Spherical clearance",
        value=0.3,
        min=0.15,
        max=0.6,
        step=0.05,
        unit="mm",
        why="Leave play between the two spherical surfaces",
    ),
]


def build(gap=0.3):
    a = Assembly()
    ball, east, west = ball_joint(gap=gap)
    a.add("east", east, color="#75A8AC", explode=(14, 0, 0))
    a.add("west", west, color="#548393", explode=(-14, 0, 0))
    a.add("ball", ball, color="#E88D50", explode=(0, 0, 12))
    a.mate("west", "east")
    a.joint("west", "east", [0, 0], kind="fixed")
    for side in ("east", "west"):
        a.mate(side, "ball", gap)
    a.joint("west", "ball", [-20, 20], kind="ball", axis=(0, 1, 0))
    return a
