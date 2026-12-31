"""Pip, a sleepy seedling. Separate pieces, +Z peg, front toward -Y, mm."""

import numpy as np
from kit import Assembly
from parts import M, N, field, pin


PARAMETERS = [
    dict(
        name="blush",
        label="Cheek projection",
        value=0,
        min=0,
        max=3,
        step=0.5,
        unit="mm",
        why="Change the cheeks without moving the swivel",
    ),
    dict(
        name="gap",
        label="Radial play",
        value=0.4,
        min=0.25,
        max=0.6,
        step=0.05,
        unit="mm",
        why="Clearance on each side of the peg",
    ),
]


def blend(a, b, width):
    return np.minimum(a, b) - np.maximum(width - np.abs(a - b), 0) ** 2 / (4 * width)


def face(x, y, z, blush):
    u = np.abs(x)

    def oval(a, b, c, rx, ry, rz):
        return (
            np.sqrt(((u - a) / rx) ** 2 + ((y - b) / ry) ** 2 + ((z - c) / rz) ** 2) - 1
        ) * min(rx, ry, rz)

    seed = oval(0, -1, 13, 15.8, 11.5, 13.3)
    cheeks = oval(8.5, -10.8, 12, 6, 4.25 + blush, 4.75)
    seed = blend(seed, cheeks, 2.6)
    # Two upward leaves on one bud. Turn the local axes rather than the mesh.
    stem = oval(0, -1, 25.9, 2.2, 2.15, 3.5)
    along = 0.84 * (u - 5) + 0.54 * (z - 29)
    across = 0.54 * (u - 5) - 0.84 * (z - 29)
    leaf = (
        np.sqrt((along / 6.85) ** 2 + (across / 3.0) ** 2 + ((y + 1) / 2.85) ** 2) - 1
    ) * 2.85
    seed = blend(seed, blend(leaf, stem, 1.1), 1.5)
    # Beak and sunken smiling eyes on the front surface.
    seed = blend(seed, oval(0, -12.5, 14.5, 2.2, 2, 1.5), 0.75)
    lid = np.hypot(np.maximum(np.abs(u - 6) - 2.1, 0), z - 18.3 + 0.20 * (u - 6) ** 2)
    smile = np.hypot(np.maximum(u - 2.1, 0), z - 11.3 - 0.13 * u**2)
    vein = np.hypot(np.maximum(np.abs(along) - 3.4, 0), across)
    groove = np.maximum.reduce(
        np.broadcast_arrays(0.83 - lid, 0.68 - smile, 0.65 - vein)
    )
    # Shallow relief follows the curved skin instead of cutting back to a plane.
    cut = np.minimum(blend(groove, seed + 1.05, 0.42), -y - 1.5)
    return -blend(-seed, -cut, 0.46)


def build(blush=0, gap=0.4):
    # Keep a fixed sampling grid between revisions. Machine the seat and bore last.
    head = field(
        lambda x, y, z: face(x, y, z, blush), [-19, -21, -2], [19, 14, 36], 0.31
    )
    r = 4 + gap
    # Relieve the bore edge for the first layer. Retain the flat contact and bearing.
    lead = M.cylinder(0.7, r + 0.7, r, N).translate((0, 0, 2.9))
    head = head.simplify(0.008).trim_by_plane((0, 0, 1), 3) - (
        lead + pin(2 * r, 8.5, 2)
    )
    perch = pin(24, 3) + pin(8, 8, 2)
    a = Assembly()
    a.add("head", head, color="#E89D61", explode=(0, 0, 20))
    a.add("perch", perch, color="#458578", explode=(0, 0, -12))
    a.joint("perch", "head", [-60, 60])
    a.mate("perch", "head")  # rests on the disk; the bore has radial clearance
    return a
