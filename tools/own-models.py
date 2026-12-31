# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["numpy","trimesh"]
# ///
"""Join the assembled parts of our own designs into one posed mesh per color area.

  uv run tools/own-models.py <defy assembly folder> <poppy parts folder>

Writes private/published/<id>[-N].stl and prints the digest and size for the data files.
The viewer needs X right, Y up and Z toward the camera. The designs use Z up."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import trimesh

turn = trimesh.transformations.rotation_matrix
UP = turn(-np.pi / 2, [1, 0, 0])


def tilt(degrees):
    return turn(np.radians(degrees), [1, 0, 0])


DESIGNS = {
    # As used on the desk. Leave out keyboard, trackpad, screws and rubber feet: we did not print them.
    "defy-stand": (
        sys.argv[1],
        ["board-L board-R stand-L stand-R shelf stud-0-L stud-0-R stud-1-L stud-1-R"],
        tilt(38) @ UP,
    ),
    # Version G, the one we printed. The face turns toward the viewer.
    "poppy-axolotl": (
        sys.argv[2],
        ["head veins body-1 body-2 body-3 tail-1 tail-2 tail-3 paddle", "gills face hands-1 hands-3"],
        tilt(38) @ turn(np.radians(-35), [0, 1, 0]) @ UP @ turn(np.pi / 2, [0, 0, 1]),
    ),
}
out = Path(__file__).resolve().parents[1] / "private/published"
out.mkdir(parents=True, exist_ok=True)
for key, (folder, groups, pose) in DESIGNS.items():
    meshes, digests, bounds = [], [], []
    for i, group in enumerate(groups, 1):
        parts = [trimesh.load_mesh(Path(folder) / f"{p}.stl", process=False) for p in group.split()]
        mesh = trimesh.util.concatenate(parts)
        bounds.append(mesh.bounds)
        mesh.apply_transform(pose)
        path = out / (f"{key}-{i}.stl" if len(groups) > 1 else f"{key}.stl")
        mesh.export(path)
        digests.append(hashlib.sha256(path.read_bytes()).hexdigest())
        meshes.append(trimesh.load_mesh(path, process=False))
    model = trimesh.util.concatenate(meshes)
    # Measure the assembled design in its working position, before the display tilt.
    size = np.ptp(np.vstack(bounds), axis=0)
    print(key, json.dumps(digests if len(groups) > 1 else digests[0]),
          "size", [round(float(x), 1) for x in size],
          "mm", [round(float(x), 2) for x in model.extents], len(model.faces))
