# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy","trimesh"]
# ///
"""A plate that should survive a fall of 3 m.

  uv run designs/plate/plate.py [floor] [wall] [crown] [rim], in mm     # writes out/plate.stl

It prints as it stands, without supports: a flat foot, and a wall that leans out by 45 degrees. All solid."""
import sys
from pathlib import Path

import numpy as np

OUT = Path(__file__).parent / "out"
RADIUS, HIGH = 100.0, 17.0
BASE, WALL, BEND = 3.0, 4.8, 24.0  # floor at the bend; wall at its foot; radius of the bend inside
CROWN, BEAD = 1.0, 3.6  # how much thicker the middle is; thickness of the round rim
D = np.array([1, 1]) / 2**0.5  # the way the wall goes, and across it
N = np.array([-1, 1]) / 2**0.5


def profile(base=BASE, wall=WALL, crown=CROWN, bead=BEAD, bend=BEND, high=HIGH, n=(26, 12, 12, 5)):
    """Lower and upper outline, point by point opposite each other: floor, bend, wall, rim. n: steps in each."""
    FOOT = RADIUS - high  # the wall leans out by 45 degrees
    # Inside, the line of the wall meets the floor here; the bend touches both.
    meet = np.array([FOOT - wall * 2**0.5 + base, base])
    cut = bend * np.tan(np.pi / 8)
    centre = np.array([meet[0] - cut, base + bend])
    angle = np.linspace(0, np.pi / 4, n[1] + 1)
    up_bend = centre + bend * np.stack([np.sin(angle), -np.cos(angle)], 1)
    # The corner below is rounded a little: a sharp one would be the first to chip.
    r = 3.0
    c = r * np.tan(np.pi / 8)
    a = np.linspace(0, np.pi / 4, n[1] + 1)
    low_bend = np.array([FOOT - c, r]) + r * np.stack([np.sin(a), -np.cos(a)], 1)
    k = np.linspace(0, 1, n[1] + 1)[:, None]
    lead = np.array([up_bend[0, 0], 0.0])  # the corner spreads over the length of the bend
    low_bend = np.where(k < 0.6, lead + (low_bend[0] - lead) * (k / 0.6), 0)
    arc = np.clip((k[:, 0] - 0.6) / 0.4, 0, 1) * np.pi / 4
    low_bend[k[:, 0] >= 0.6] = (np.array([FOOT - c, r]) + r * np.stack([np.sin(arc), -np.cos(arc)], 1))[k[:, 0] >= 0.6]
    half = bead / 2
    tip = np.array([RADIUS - half, high - half])  # middle of the round rim
    top = [tip - N * half, tip + N * half]
    s = np.linspace(0, 1, n[2] + 1)[:, None]
    low_wall = low_bend[-1] + (top[0] - low_bend[-1]) * s
    # The rim grows out of the upper half of the wall, on the inside: outside it stays one straight line.
    grow = np.clip((s - 0.4) / 0.6, 0, 1)
    up_wall = up_bend[-1] + (top[1] - N * (bead - wall) - up_bend[-1]) * s + N * (bead - wall) * grow**2 * (3 - 2 * grow)
    q = np.linspace(0, np.radians(72), n[3] + 1)[:, None]
    low_rim, up_rim = tip + half * (D * np.sin(q) - N * np.cos(q)), tip + half * (D * np.sin(q) + N * np.cos(q))
    x = np.linspace(0, up_bend[0, 0], n[0] + 1)
    low = np.vstack([np.stack([x, 0 * x], 1), low_bend[1:], low_wall[1:], low_rim[1:]])
    up = np.vstack([np.stack([x, base + crown * (1 - (x / x[-1]) ** 2) ** 2], 1), up_bend[1:], up_wall[1:], up_rim[1:]])
    return low, up


def solid(*sizes, round_=240):
    import trimesh

    low, up = profile(*sizes, n=(24, 24, 24, 10))
    return trimesh.creation.revolve(np.vstack([low, up[::-1]]), sections=round_)


if __name__ == "__main__":
    size = [float(a) for a in sys.argv[1:]] or [BASE, WALL, CROWN, BEAD]
    OUT.mkdir(exist_ok=True)
    part = solid(*size)
    part.export(OUT / "plate.stl")
    print(f"{size} mm, {part.volume / 1000:.1f} cm3, {part.volume * 1.24 / 1000:.0f} g of PLA, closed {part.is_watertight}, size {part.extents.round(1)}")
