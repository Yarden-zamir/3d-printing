"""Small test parts, good and broken on purpose. Every shape is made here: no mesh file is kept in Git."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import common  # noqa: E402, I001  first: it limits the threads
import manifold3d as md  # noqa: E402
import numpy as np  # noqa: E402
import trimesh  # noqa: E402


def box(x, y, z, at=(0, 0, 0)):
    """A box from its middle in x and y, and from z = at[2] upwards."""
    return md.Manifold.cube([x, y, z], False).translate([at[0] - x / 2, at[1] - y / 2, at[2]])


def rod(r, h, at=(0, 0, 0), n=96, r2=None):
    return md.Manifold.cylinder(h, r, r if r2 is None else r2, n).translate(at)


def mesh(solid):
    m = solid.to_mesh()
    return trimesh.Trimesh(np.asarray(m.vert_properties[:, :3], float), np.asarray(m.tri_verts, int), process=False)


def version(folder, parts, material="PETG", **assembly):
    """parts: name -> solid or mesh, or (solid, extra fields)."""
    folder = Path(folder)
    rows = []
    for k, p in parts.items():
        p, extra = p if isinstance(p, tuple) else (p, {})
        (p if isinstance(p, trimesh.Trimesh) else mesh(p)).export(folder / f"{k}.stl")
        rows.append({"id": k, "file": f"{k}.stl", "material": material, **extra})
    (folder / "assembly.json").write_text(json.dumps({"units": "mm", "parts": rows, **assembly}))
    return common.load(folder / "assembly.json")


def run(module, v, full=False):
    rep = common.Report(v, "full" if full else "quick")
    __import__(module).run(v, rep, full)
    return rep


def status(rep, name):
    return next(c for c in rep.checks if c["name"] == name)


def plate_with_hole(r=4.2):
    return box(30, 30, 10) - rod(r, 12, (0, 0, -1))


def hinge(stop=False, play=0.3, open_=False):
    """A cheek with a pin, and an arm that turns around it. `stop` puts a block in the way, `open_` cuts the eye open."""
    pin = box(20, 4, 20, (0, -4.3, -10)) + rod(3, 8.0).rotate([90, 0, 0]).translate([0, 4, 0]) + rod(4.5, 1.5).rotate([90, 0, 0]).translate([0, 4.0, 0])
    eye = rod(6, 4).rotate([90, 0, 0]).translate([0, 2, 0]) + box(30, 4, 6, (17, 0, -3))
    arm = eye - rod(3 + play, 12).rotate([90, 0, 0]).translate([0, 6, 0])
    if open_:
        arm = arm - box(12, 12, 2 * (3 + play) + 0.4, (-6, 0, -3.5))
    if stop:
        pin = pin + box(4, 9, 4, (20, -1.0, 6.0)) + box(14, 3, 4, (15, -4.3, 6.0))
    return {"cheek": pin, "arm": arm}
