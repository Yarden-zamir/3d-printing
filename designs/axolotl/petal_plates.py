"""Exact print orientations and placed plates for Mochi (F) or Poppy (G).
Local slicing only. Use the CLI in slice.mjs with black and red."""

import json
import sys

import numpy as np
import trimesh

import model as m
import petal as p


def select(k):
    global DESIGN, A, D
    p.use(k)
    DESIGN = k
    A = p.OUT / k
    D = m.O / "plates" if k == "F" else m.O / "poppy" / "plates"


select("F")
BLACK = m.NAMES
RED = ["face", "gills", "hands-1", "hands-3"]


def load(n):
    return trimesh.load(A / (n + ".stl"))


def flat(n):
    T = load(n)
    if n in RED or n == "veins":
        pose = {"gills": p.FLAT_GILL, "face": p.FLAT_FACE, "veins": p.FLAT_VEIN}.get(n, p.PLANE)
        T.apply_transform(np.linalg.inv(pose))
    # The nominal first layer is exactly on the bed.
    assert abs(T.bounds[0, 2]) < 0.02, (n, T.bounds)
    T.vertices[np.abs(T.vertices[:, 2]) < 0.00002, 2] = 0.0
    return T


def place(T, x, y):
    T = T.copy()
    T.apply_translation(np.r_[np.array([x, y]) - T.bounds.mean(axis=0)[:2], 0])
    assert np.all(T.bounds[0, :2] > 5) and np.all(T.bounds[1, :2] < 251)
    return T


def plates():
    body = trimesh.util.concatenate([flat(n) for n in BLACK])
    layout = {
        "black": {"linked": place(body, 128, 128)},
        "red": {"gills": place(flat("gills"), 105, 128), "face": place(flat("face"), 140, 128)},
    }
    if DESIGN == "G":
        combs = sorted(flat("veins").split(), key=lambda s: s.bounds[0, 1])
        assert len(combs) == 2
        for j, comb in enumerate(combs):
            layout["black"][f"vein-{j}"] = place(comb, 110 + 36 * j, 87)
    for i in (1, 3):
        pair = sorted(flat("hands-" + str(i)).split(), key=lambda s: s.bounds[0, 1])
        assert len(pair) == 2
        for j, part in enumerate(pair):
            layout["red"][f"paw-{i}-{j}"] = place(part, 140 + 20 * j, 100 if i == 1 else 156)
    plan = {}
    for color, parts in layout.items():
        (D / color).mkdir(exist_ok=True, parents=True)
        for n, t in parts.items():
            assert t.is_volume
            for b, u in parts.items():
                if n != b:
                    assert np.any(
                        np.maximum(t.bounds[0], u.bounds[0]) - np.minimum(t.bounds[1], u.bounds[1]) > 3
                    )
            t.export(D / color / (n + ".stl"))
        plan[color] = {
            "parts": [[n, 1] for n in parts],
            "filaments": ["petg" if color == "black" else "tpu"],
            "process": {"wall_loops": "3", "sparse_infill_density": "10%"},
        }
    if DESIGN == "G":
        plan["black"]["petgBed"] = 75
        black = trimesh.util.concatenate(list(layout["black"].values()))
        assert black.is_volume and len(black.split()) == 10
        black.export(D / "black-set.stl")
        # Plate -> assembled coordinates, for rendering from the exact
        # slicer inputs. Undo XY placement, then restore the print pose.
        matrices = {}
        for name, pose, pieces in [
            ("linked", np.eye(4), [body]),
            ("face", p.FLAT_FACE, [flat("face")]),
            ("gills", p.FLAT_GILL, [flat("gills")]),
            ("vein", p.FLAT_VEIN, combs),
            *(
                (f"paw-{i}", p.PLANE, sorted(flat(f"hands-{i}").split(), key=lambda part: part.bounds[0, 1]))
                for i in (1, 3)
            ),
        ]:
            for j, obj in enumerate(pieces):
                n = name if len(pieces) == 1 else f"{name}-{j}"
                staged = (layout["black"] | layout["red"])[n]
                matrix = np.eye(4)
                matrix[:2, 3] = obj.bounds.mean(axis=0)[:2] - staged.bounds.mean(axis=0)[:2]
                matrices[n] = (pose @ matrix).tolist()
        (D / "assembly.json").write_text(json.dumps(matrices, indent=2))
    # Standalone import of the exact same six separated red shells. Do not
    # add this to the slicer's manifest in addition to the individual pieces.
    red = trimesh.util.concatenate(list(layout["red"].values()))
    assert red.is_volume and len(red.split()) == 6
    red.export(D / "red-set.stl")
    (D / "plates.json").write_text(json.dumps(plan, indent=2))


if __name__ == "__main__":
    select(sys.argv[1] if len(sys.argv) > 1 else "F")
    plates()
