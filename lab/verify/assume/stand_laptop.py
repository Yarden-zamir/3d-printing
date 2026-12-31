"""The stand with the laptop between the halves, as `simple.py` draws it in its folder `mac`, ready for the bench.

  uv run python assume/stand_laptop.py <out/simple25/mac/assembly> <new folder>
  node lab/verify/run.mjs <new folder>/assembly.json --full

It is not a stored version. The rubber between the laptop and the boards is not in the sources: they only leave 2 mm for it. So its
weight cannot pass through a drawn part, and each load stands on the board itself, in the worst place: the middle of the free span."""

import json
import shutil
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import common  # noqa: E402, F401  first: it limits the threads
import trimesh  # noqa: E402

LAPTOP = 2.14 * 9.81  # N. 1.54 kg of base and 0.6 kg of lid, the numbers in extras.py
HAND = 100.0  # N, assumed: about 10 kg on one hand, as when someone gets up
KEEP = ("board", "stand", "screw", "foot-0", "foot-1", "foot-b", "mac")


def main(source, out):
    out.mkdir(parents=True, exist_ok=True)
    ups = {p["id"]: p["print_up"] for p in json.loads((Path(__file__).parent / "defy-stand.json").read_text())["parts"]}
    parts = []
    for f in sorted(source.glob("*.stl")):
        if not f.stem.startswith(KEEP):
            continue
        k, use, T = f.stem, f, np.eye(4)
        same = source.parents[1] / "desk" / "assembly" / f.name
        if same.exists():  # the same part without the laptop, only shifted. The right board is a closed mesh there and has a crack here
            have, want = (trimesh.load_mesh(x).bounds for x in (same, f))
            if np.abs(have + want[0] - have[0] - want).max() < 0.01:
                use, T[:3, 3] = same, want[0] - have[0]
        shutil.copy(use, out / f.name)
        parts.append({"id": k, "file": f.name, "material": "steel" if k.startswith("screw") else "rubber" if k.startswith("foot") else "existing device" if k == "mac" else "PETG", "context": k == "mac", "transform": T.ravel(order="F").tolist()})
        if k in ups:
            parts[-1] |= {"print_up": ups[k], "infill": 0.15}
    board = trimesh.load_mesh(source / "board-R.stl")
    top = np.flatnonzero((board.face_normals[:, 2] > 0.99) & (board.triangles_center[:, 2] > board.bounds[1, 2] - 0.01))
    p, _ = trimesh.sample.sample_surface(board.submesh([top], append=True), 40000, seed=1)

    def spot(x, y):
        """The place on top of the right board nearest to a point where a 12 mm rubber dot finds the most plastic."""
        near = p[np.linalg.norm(p[:, :2] - (x, y), axis=1) < 25]
        full = [(np.linalg.norm(p[:, :2] - q[:2], axis=1) < 6).sum() for q in near[:300]]
        return near[int(np.argmax(full))].round(2).tolist()

    middle, front = spot(115, -85), spot(115, -155)
    load = lambda k, at, n, why: {"id": k, "part": "board-R", "at": at, "force_n": [0, 0, -n], "radius": 6, "why": why}
    loads = [
        load("laptop", middle, LAPTOP, "2.14 kg laptop, all of it in the middle of the right board"),
        load("lean", middle, LAPTOP + HAND, "laptop and 100 N of a leaning hand, middle of the right board"),
        load("lean-front", front, LAPTOP + HAND, "laptop and 100 N of a leaning hand, front edge of the right board"),
    ]
    (out / "assembly.json").write_text(json.dumps({"units": "mm", "parts": parts, "joints": [], "mates": [], "loads": loads}, indent=1))
    print(json.dumps(loads, indent=1))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
