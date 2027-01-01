# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["numpy","trimesh"]
# ///
"""Turn a private 3MF of another maker into one posed mesh per color area.

  uv run tools/maker-models.py [id ...]

Reads private/originals/<id>/<file>, writes private/published/<id>[-N].stl and prints the
digest and size for the data files. Colors come from the slots painted in Bambu Studio.
The viewer needs X right, Y up and Z toward the camera. The prints use Z up."""
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

import numpy as np
import trimesh

turn = trimesh.transformations.rotation_matrix
UP = turn(-np.pi / 2, [1, 0, 0])


def tilt(degrees):
    return turn(np.radians(degrees), [1, 0, 0])


# File, scale on our plate, painted slots per area, pose. A missing slot stops the run.
# The star's paint changes at one height, so CUT it there. That keeps the edge clean and the mesh small.
CUT = {"makerworld-2034355": (13.6, 4.7)}  # mm above the plate; the handle inside this radius stays slot 1
MODELS = {
    "makerworld-2034355": ("Curved_star_10_sided_fidget.3mf", 1, [{1}, {2}], tilt(35) @ UP),
    # We printed slots 2, 3 and 4 from the same red spool.
    "makerworld-2825204": (
        "axolotl-multicolor.3mf", 1, [{1}, {2, 3, 4}],
        tilt(38) @ turn(np.radians(-60), [0, 1, 0]) @ UP,
    ),
    "makerworld-2880284": ("draks_1_color.3mf", 1.5, [{1}], tilt(8) @ UP),
    "makerworld-3784714": ("Drax_the_Destroyer.3mf", 1.6, [{1}], tilt(8) @ UP),
}


def area(t):
    return np.linalg.norm(np.cross(t[1] - t[0], t[2] - t[0]))


def leaves(code, corners, detail):
    """List (slot, triangle) from a paint_color string, as Studio's TriangleSelector writes it.

    A piece with one color stays whole. One smaller than detail (mm) takes its main color."""
    digits = iter(int(c, 16) for c in reversed(code))

    def walk(t):
        n = next(digits)
        sides, high = n & 3, n >> 2
        if not sides:
            return [((next(digits) + 3 if high == 3 else high) or 1, t)]
        a, b, c = np.roll(t, -high, axis=0)
        ab, bc, ca = (a + b) / 2, (b + c) / 2, (c + a) / 2
        children = {
            1: [(a, b, bc), (bc, c, a)],
            2: [(a, ab, ca), (ab, b, ca), (b, c, ca)],
            3: [(a, ab, ca), (ab, b, bc), (bc, c, ca), (ab, bc, ca)],
        }[sides]
        found = [leaf for child in reversed(children) for leaf in walk(np.array(child))]
        share = {}
        for slot, leaf in found:
            share[slot] = share.get(slot, 0) + area(leaf)
        if len(share) == 1 or np.ptp(t, axis=0).max() < detail:
            return [(max(share, key=share.get), t)]
        return found

    found = walk(corners)
    if next(digits, None) is not None:
        raise ValueError(f"Unread paint data in {code[:20]}")
    return found


def cut(slots, height, radius):
    """Split the whole mesh at a height instead of along the paint."""
    tris = np.concatenate(list(slots.values()))
    level = tris[:, :, 2].min() + height
    above = (tris[:, :, 2] > level).sum(axis=1)
    low, high = list(tris[above == 0]), list(tris[above == 3])
    for t, n in zip(tris[(above > 0) & (above < 3)], above[(above > 0) & (above < 3)]):
        # Turn the lone corner to the front; the winding stays.
        lone = np.flatnonzero((t[:, 2] > level) == (n == 1))[0]
        a, b, c = np.roll(t, -lone, axis=0)
        ab = a + (b - a) * (level - a[2]) / (b[2] - a[2])
        ac = a + (c - a) * (level - a[2]) / (c[2] - a[2])
        one, two = (high, low) if n == 1 else (low, high)
        one.append([a, ab, ac])
        two += [[ab, b, c], [ab, c, ac]]
    low, high = np.array(low), np.array(high)
    handle = np.hypot(*high.mean(axis=1)[:, :2].T) < radius
    return {1: np.concatenate([low, high[handle]]), 2: high[~handle]}


def read(path, detail):
    with zipfile.ZipFile(path) as z:
        text = "".join(z.read(n).decode() for n in z.namelist() if n.startswith("3D/") and n.endswith(".model"))
    if len(re.findall(r"<mesh>", text)) != 1:
        raise ValueError(f"Expected one mesh in {path.name}")
    v = np.array(re.findall(r'<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"', text), float)
    slots = {}
    for a, b, c, rest in re.findall(r'<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"([^>]*)>', text):
        t = v[[int(a), int(b), int(c)]]
        paint = re.search(r'paint_color="([0-9A-F]+)"', rest)
        for slot, leaf in leaves(paint[1], t, detail) if paint and detail else [(1, t)]:
            slots.setdefault(slot, []).append(leaf)
    return {slot: np.array(tris) for slot, tris in slots.items()}


root = Path(__file__).resolve().parents[1]
out = root / "private/published"
out.mkdir(parents=True, exist_ok=True)
for key in sys.argv[1:] or MODELS:
    name, scale, areas, pose = MODELS[key]
    slots = read(root / "private/originals" / key / name, None if key in CUT else 1 / scale)
    if key in CUT:
        slots = cut(slots, *CUT[key])
    if set(slots) != set().union(*areas):
        raise ValueError(f"{key}: painted slots {sorted(slots)} do not match the areas")
    digests, posed, flat = [], [], []
    for i, group in enumerate(areas, 1):
        tris = np.concatenate([slots[s] for s in sorted(group)]) * scale
        flat.append(tris.reshape(-1, 3))
        mesh = trimesh.Trimesh(tris.reshape(-1, 3), np.arange(len(tris) * 3).reshape(-1, 3), process=False)
        mesh.apply_transform(pose)
        path = out / (f"{key}-{i}.stl" if len(areas) > 1 else f"{key}.stl")
        mesh.export(path)
        digests.append(hashlib.sha256(path.read_bytes()).hexdigest())
        posed.append(mesh.vertices)
    size = np.ptp(np.vstack(flat), axis=0)
    mm = np.ptp(np.vstack(posed), axis=0)
    print(key, json.dumps(digests if len(areas) > 1 else digests[0]),
          "size", [round(float(x), 1) for x in size], "mm", [round(float(x), 2) for x in mm],
          "faces", {s: len(t) for s, t in sorted(slots.items())})
