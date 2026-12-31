"""Public mechanical interfaces, in mm assembled Z up. Fixtures never enter the print."""

from pathlib import Path

import manifold3d as md
import trimesh

M = md.Manifold
ROLES = {
    "case": ["tray", "lid", "bumper"],
    "gauge": ["base", "arm", "dial", "spring"],
    "stand": ["west", "east", "deck", "pad"],
    "pet": ["head"],
}
SOFT = {"bumper", "spring", "pad"}
LIMIT = {
    "case": (32, 22, 24),
    "stand": (50, 30, 40),
    "gauge": (48, 48, 14),
    "pet": (24, 22, 35),
}
BORES = {"gauge": 6, "pet": 8}


def box(w, d, h, x=0, y=0, z=0):
    return M.cube((w, d, h)).translate((x - w / 2, y - d / 2, z))


def rod(d, h, z=0, x=0, y=0):
    return M.cylinder(h, d / 2, d / 2, 128).translate((x, y, z))


def fixture(obj, stage, bias=0):
    if obj == "case":
        module = box((42 if stage else 36) + bias, 22 + bias, 10 + bias, z=5)
        return module + box(8, 21, 4, 0, -20, 7) if stage == 2 else module
    if obj == "stand":
        return box((60 if stage else 46) + bias, 26 + bias, 20, z=36)
    diameter = BORES[obj] + bool(stage) + bias
    if obj == "gauge":
        return rod(diameter, 14) + rod(12, 2, -2) + rod(12, 2, 14)
    return rod(24, 3) + rod(diameter, 7, 3) + box(9, 9, 3, 0, 13) + box(9, 4, 10, 0, 16)


def mesh(m):
    data = m.to_mesh()
    return trimesh.Trimesh(data.vert_properties[:, :3], data.tri_verts, process=False)


def supply(dst, obj, stage):
    for side, bias in (("small", -0.1), ("nominal", 0), ("large", 0.1)):
        mesh(fixture(obj, stage, bias)).export(Path(dst) / f"fixture-{side}.stl")
