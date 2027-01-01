# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy","scipy","trimesh"]
# ///
"""Second half of tools/play.mjs: join mesh pieces into parts, find the joints, make convex solids. Units: mm, z up."""
import json
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import trimesh
from scipy.spatial import ConvexHull, cKDTree


def volume(v, f):
    a, b, c = (v[f[:, k]] for k in range(3))
    return abs(np.einsum("ij,ij->i", a, np.cross(b, c)).sum()) / 6000


# An even set of directions. The corner that reaches farthest in each of them describes a convex solid well.
_i = np.arange(54) + 0.5
_z, _a = 1 - 2 * _i / 54, np.pi * (1 + 5**0.5) * _i
WAYS = np.r_[np.c_[np.cos(_a) * np.sqrt(1 - _z**2), np.sin(_a) * np.sqrt(1 - _z**2), _z],
             np.eye(3), -np.eye(3), [[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]]


def filled(v, f, pitch):
    """Centers of the voxels inside the mesh. Counting signed crossings keeps overlapping pieces solid."""
    lo = v.min(0) - pitch * np.array([0.513, 0.487, 0.5])
    n = np.ceil((v.max(0) - lo) / pitch).astype(int) + 1
    t = (v[f] - lo) / pitch
    first, last = np.ceil(t[:, :, :2].min(1)).astype(int), np.floor(t[:, :, :2].max(1)).astype(int)
    count = np.maximum(last - first + 1, 0)
    total = count[:, 0] * count[:, 1]
    k = np.repeat(np.arange(len(f)), total)
    i = np.arange(len(k)) - np.repeat(np.cumsum(total) - total, total)
    x, y = first[k, 0] + i % np.maximum(count[k, 0], 1), first[k, 1] + i // np.maximum(count[k, 0], 1)
    a, b, c = t[k, 0], t[k, 1], t[k, 2]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    with np.errstate(divide="ignore", invalid="ignore"):
        s = ((x - a[:, 0]) * (c[:, 1] - a[:, 1]) - (y - a[:, 1]) * (c[:, 0] - a[:, 0])) / area
        r = ((b[:, 0] - a[:, 0]) * (y - a[:, 1]) - (b[:, 1] - a[:, 1]) * (x - a[:, 0])) / area
    hit = (area != 0) & (s >= 0) & (r >= 0) & (s + r <= 1)
    z = np.ceil((a[:, 2] + s * (b[:, 2] - a[:, 2]) + r * (c[:, 2] - a[:, 2]))[hit]).astype(int)
    grid = np.zeros(n + 1, np.int32)
    np.add.at(grid, (x[hit], y[hit], np.clip(z, 0, n[2])), -np.sign(area[hit]).astype(int))
    return np.argwhere(np.cumsum(grid, axis=2) > 0) * pitch + lo


def space(p):
    try:
        return ConvexHull(p).volume
    except Exception:
        return 0.0


def solids(v, f, most, breaks=()):
    """Cut the part with flat planes where that saves the most empty space, and wrap each cell."""
    size = np.ptp(v, axis=0)
    pitch = float(np.clip((size.prod() / 3e6) ** (1 / 3), 0.3, 1))
    inside = filled(v, f, pitch)
    some = inside[:: len(inside) // 40000 + 1]
    # Voxels make a thin wall too thick, so the mesh has the last word where it is one clean piece.
    real = max(1, len(inside)) * pitch**3
    exact = volume(v, f) * 1000
    real = exact if 0.5 * real < exact < real else real
    # The fourth number of a point is the plastic that it stands for, in mm3.
    skin = np.r_[v[np.unique(f)], sample(v, f, 40000)]
    p = np.r_[np.c_[skin, np.zeros(len(skin))], np.c_[some, np.full(len(some), real / max(1, len(some)))]]
    wrap = lambda q: q[np.unique(np.argmax(q[:, :3] @ WAYS.T, 0)), :3]

    def best(q):
        """The cheapest cut of one cell: (volume after it, axis, place)."""
        found = (np.inf, 0, 0.0)
        for axis in range(3):
            lo, hi = q[:, axis].min(), q[:, axis].max()
            # A plate has nothing to gain from slices through its thickness. It breaks across.
            if hi - lo < max(3 * pitch, 3):
                continue
            bins = np.clip(((q[:, axis] - lo) / (hi - lo) * 16).astype(int), 0, 15)
            slabs = [wrap(q[bins == i]) if (bins == i).any() else q[:0, :3] for i in range(16)]
            for i in range(1, 16):
                a, b = np.concatenate(slabs[:i]), np.concatenate(slabs[i:])
                if len(a) > 3 and len(b) > 3:
                    v1, v2 = space(a), space(b)
                    if v1 > 0 and v2 > 0 and v1 + v2 < found[0]:
                        found = (v1 + v2, axis, lo + (hi - lo) * i / 16)
        return found

    def through(q):
        """Straight through the largest void. One cut beside a window saves nothing, so `best` never starts on it."""
        found = (0, 0, 0.0)
        for axis in range(3):
            lo, hi = q[:, axis].min(), q[:, axis].max()
            if hi - lo < max(6 * pitch, 6):
                continue
            fill = np.bincount(np.clip(((q[:, axis] - lo) / (hi - lo) * 16).astype(int), 0, 15), q[:, 3], 16)
            i = 3 + int(np.argmin(np.convolve(fill, [1, 1, 1], "same")[3:13]))
            if (gain := np.median(fill) - fill[i]) > found[0]:
                found = (gain, axis, lo + (hi - lo) * (i + 0.5) / 16)
        return found

    cells, tree = [(p, space(wrap(p)), best(p))], [0]
    # Places where a calculation says that it breaks come first.
    asked = [("xyz".index(a), at) for a, at in breaks]
    while len(cells) < most and (asked or sum(w for _, w, _ in cells) > 1.04 * real):
        k = int(np.argmax([w - b[0] for _, w, b in cells]))
        q, w, (after, axis, place) = cells[k]
        if asked:
            axis, place = asked[0]
            k = next((i for i, (q, _, _) in enumerate(cells) if q[:, axis].min() < place - pitch and q[:, axis].max() > place + pitch), None)
            if k is None:
                asked.pop(0)
                continue
            q, w, _ = cells[k]
        elif w - after < 0.003 * real:
            k = int(np.argmax([w - q[:, 3].sum() for q, w, _ in cells]))
            q, w, _ = cells[k]
            gain, axis, place = through(q)
            if w - q[:, 3].sum() < 0.03 * real or gain <= 0:
                break
        low = q[:, axis] < place
        cells[k], more = [(x, space(wrap(x)), best(x)) for x in (q[low], q[~low])]
        cells.append(more)
        # The cuts as a tree: [axis, place in 0.01 mm, below, above]. A leaf is the number of its solid.
        grow = lambda t: [axis, round(float(place) * 100), k, len(cells) - 1] if t == k else t if isinstance(t, int) else [*t[:2], grow(t[2]), grow(t[3])]
        tree = [grow(tree[0])]
    # Where two solids meet: area, middle and spread of the plastic that holds them together.
    grid = np.round((inside - inside.min(0)) / pitch).astype(int) + 1
    owner = np.full(grid.max(0) + 2, -1)
    owner[tuple(grid.T)] = sort(tree[0], inside)
    seams = []
    for axis in range(3):
        a, b = (np.take(owner, range(i, owner.shape[axis] - 1 + i), axis) for i in (0, 1))
        spots = np.argwhere((a >= 0) & (b >= 0) & (a != b))
        pair = np.c_[a[tuple(spots.T)], b[tuple(spots.T)]]
        step = np.eye(3)[axis] / 2
        for i, j in np.unique(pair, axis=0):
            at = (spots[(pair == [i, j]).all(1)] + step - 1) * pitch + inside.min(0)
            m, d = at.mean(0), at - at.mean(0)
            c = d.T @ d / len(at)
            seams.append([int(i), int(j), axis, round(len(at) * pitch**2, 2), *m.round(2).tolist(),
                          *(round(float(c[x, y]), 2) for x, y in ((0, 0), (1, 1), (2, 2), (0, 1), (0, 2), (1, 2)))])
    return [np.unique(wrap(q).round(2), axis=0) for q, _, _ in cells], tree[0], seams


def sort(tree, p):
    """The solid that each point belongs to."""
    if isinstance(tree, int):
        return np.full(len(p), tree)
    axis, place, low, high = tree
    return np.where(p[:, axis] < place / 100, sort(low, p), sort(high, p))


def sample(v, f, n):
    return trimesh.sample.sample_surface(trimesh.Trimesh(v, f, process=False), n, seed=1)[0] if len(f) > 3 else v[f].reshape(-1, 3)


class Shape:
    """One part as surface points and as filled voxels, to see when it runs into its neighbor."""

    def __init__(self, v, f):
        self.points = sample(v, f, 2500)
        size = np.ptp(v[f].reshape(-1, 3), axis=0)
        self.pitch = float(np.clip((size.prod() / 1.2e6) ** (1 / 3), 0.2, 0.5))
        inside = filled(v, f, self.pitch)
        self.low = inside.min(0) - self.pitch
        cell = np.round((inside - self.low) / self.pitch).astype(int)
        self.grid = np.zeros(cell.max(0) + 2, bool)
        self.grid[tuple(cell.T)] = True

    def holds(self, p):
        i = np.round((p - self.low) / self.pitch).astype(int)
        ok = ((i >= 0) & (i < self.grid.shape)).all(1)
        return int(self.grid[tuple(i[ok].T)].sum())


def measure(a, b, at, heading, kind):
    """How far part b turns (degrees) or slides (mm) in its joint on part a before the two run into each other."""
    c, s = np.cos(np.radians(heading)), np.sin(np.radians(heading))
    axis = {"roll": [c, s, 0], "pitch": [-s, c, 0], "yaw": [0, 0, 1], "slide": [0, 0, 1]}[kind]
    # Nothing that we print turns further than this in one joint without leaving it.
    most = {"slide": 60, "roll": 25}.get(kind, 45)
    steps = (1, 0.1) if kind == "slide" else (3, 0.5)

    def hits(x):
        if kind == "slide":
            there, back = (lambda p: p + np.array(axis) * x), (lambda p: p - np.array(axis) * x)
        else:
            r = trimesh.transformations.rotation_matrix(np.radians(x), axis)[:3, :3]
            there, back = (lambda p: (p - at) @ r.T + at), (lambda p: (p - at) @ r + at)
        return a.holds(there(b.points)) + b.holds(back(a.points))

    limit, ends = hits(0) + 0.006 * (len(a.points) + len(b.points)), []
    for way in (-1, 1):
        x = 0
        for step in steps:
            while x < most and hits(way * (x + step)) <= limit:
                x += step
        ends.append(round(float(way * x), 1))
    return ends


def pivot(a, b, at, heading):
    """The point where a joint turns is the one that leaves it the most room. Look along the chain and up and down."""
    c, s = np.cos(np.radians(heading)), np.sin(np.radians(heading))
    room = lambda p: sum(np.ptp(measure(a, b, p, heading, k)) for k in ("yaw", "pitch"))
    best, most = at, room(at)
    for way in (np.array([c, s, 0]), np.array([0, 0, 1])):
        start = best
        for d in (-3, -2, -1, 1, 2, 3):
            if (r := room(start + way * d)) > most + 1:
                best, most = start + way * d, r
    return best


def ranges(job):
    j, a, b, heading, search, nested = job
    a, b = Shape(*a), Shape(*b)
    if search and "measure" in (j.get("yaw"), j.get("pitch")):
        j["at"] = pivot(a, b, np.array(j["at"]), heading).tolist()
    for kind in ("yaw", "pitch", "roll", "slide"):
        if j.get(kind) == "measure":
            # Each way alone. All at once leave less room, so a turn gets a little less.
            j[kind] = [round(x * (1 if kind == "slide" else 0.85), 1) for x in measure(a, b, np.array(j["at"]), heading, kind)]
    if nested and "roll" not in j:
        # Room between two rings lets them lean a little.
        far = np.hypot(*(b.points - j["at"])[:, :2].T).max()
        lean = round(float(min(4, np.degrees(np.arctan(0.25 * (j["slide"][1] - j["slide"][0]) / far)))), 1)
        j.update(roll=[-lean, lean], pitch=[-lean, lean], yaw=[-1, 1], arm=round(float(far), 1))
    for kind in ("yaw", "pitch", "roll", "slide"):
        if kind in j and j[kind][1] - j[kind][0] < (0.3 if kind == "slide" else 2):
            del j[kind]
    return j


def groups(v, faces):
    """Pieces that touch without a gap are one part, such as the two colors of a ring."""
    pts = [np.r_[v[np.unique(f)], sample(v, f, 1500)] for f in faces]
    trees, top = [cKDTree(p) for p in pts], list(range(len(faces)))
    root = lambda i: i if top[i] == i else root(top[i])
    for a in range(len(faces)):
        for b in range(a):
            if (pts[a].min(0) > pts[b].max(0) + 0.05).any() or (pts[b].min(0) > pts[a].max(0) + 0.05).any() or root(a) == root(b):
                continue
            small, large = (a, b) if len(pts[a]) < len(pts[b]) else (b, a)
            if (trees[large].query(pts[small])[0] < 0.06).sum() > 8:
                top[root(a)] = root(b)
    return [[i for i in range(len(faces)) if root(i) == r] for r in sorted({root(i) for i in range(len(faces))})]


def rings(v, faces, parts):
    """The parts from the inside out, if they lie around one upright axis like the rings of a cup that folds."""
    spread = []
    for p in parts:
        q = v[np.concatenate([faces[i] for i in p])].reshape(-1, 3)
        spread.append(((q.min(0) + q.max(0))[:2] / 2, np.hypot(*(q - (q.min(0) + q.max(0)) / 2)[:, :2].T).max(), np.ptp(q[:, 2])))
    order = sorted(range(len(parts)), key=lambda i: spread[i][1])
    size = spread[order[-1]][1]
    same = all(np.hypot(*(spread[i][0] - spread[order[-1]][0])) < 0.03 * size for i in order)
    grows = all(spread[b][1] > spread[a][1] * 1.01 for a, b in zip(order, order[1:]))
    return order if len(parts) > 2 and same and grows else None


if __name__ == "__main__":
    path = sys.argv[1]
    head = json.loads(open(path + ".json").read())
    notes = head["notes"]
    raw = open(path + ".bin", "rb").read()
    n, m = head["points"], head["faces"]
    v = np.frombuffer(raw, "<f4", n * 3).reshape(-1, 3).astype(float)
    f = np.frombuffer(raw, "<u4", m * 3, n * 12).reshape(-1, 3).astype(int)
    piece = np.frombuffer(raw, "<i4", m, n * 12 + m * 12)
    faces = [f[piece == i] for i in range(head["pieces"])]
    vol = np.array([volume(v, x) for x in faces])
    mid = np.array([(v[x].reshape(-1, 3).min(0) + v[x].reshape(-1, 3).max(0)) / 2 for x in faces])
    if head["look"]:
        for i in np.argsort(-vol)[:70]:
            ext = np.ptp(v[faces[i]].reshape(-1, 3), axis=0)
            print(i, f"{vol[i]:.3f} cm3", "middle", mid[i].round(1), "size", ext.round(1), len(faces[i]))
        sys.exit()

    if head.get("suggest"):
        parts = groups(v, faces)
        weight = np.array([vol[p].sum() for p in parts])
        big = [p for p, w in zip(parts, weight) if w > max(0.03, 0.002 * weight.sum())]
        if len(big) < 2:
            notes = None
        elif rings(v, faces, big):
            notes = {"nested": {"slide": "measure"}}
        else:
            # Links of a chain are of a size. The step down in volume after them is the largest one.
            w = np.sort(weight)[::-1]
            w = w[w > 0.02 * w[0]]
            count = int(np.argmax(w[1:-1] / w[2:])) + 2 if len(w) > 3 else len(w)
            notes = {"links": count, "find": {"yaw": "measure", "pitch": "measure", "roll": "measure"}}
        print(json.dumps({"pieces": len(faces), "parts": len(big), "notes": notes}))
        sys.exit()

    # 1. Which pieces move together
    links, bands, nested = notes.get("links"), notes.get("bands"), notes.get("nested")
    if nested:
        cores = [p for p in groups(v, faces) if vol[p].sum() > 0.03]
        order = rings(v, faces, cores)
        if not order:
            sys.exit("These parts are not nested around one upright axis")
        cores = [cores[i] for i in order]
        names = [f"ring-{k}" for k in range(len(cores))]
    elif bands:
        # A skin of many loose scales: join it into slices across the body, which bend against each other.
        way = np.array([np.cos(np.radians(bands["along"])), np.sin(np.radians(bands["along"])), 0])
        slot = np.floor((mid @ way) / bands["width"]).astype(int)
        names, cores = None, [np.flatnonzero(slot == s).tolist() for s in np.unique(slot)]
        # A slice without real weight, such as the tip of a nose, belongs to the next one.
        while len(cores) > 1 and (light := [k for k, c in enumerate(cores) if vol[c].sum() < bands.get("least", 1)]):
            k = light[0]
            cores[k - 1 if k else 1] += cores[k]
            del cores[k]
    elif links == "pieces" or isinstance(links, int):
        # `glue` names pieces that look like links and are not, such as horns.
        glued = {int(np.argmin(np.linalg.norm(mid - np.array(g), axis=1))) for g in notes.get("glue", [])}
        cores = [[i] for i in np.argsort(-vol) if i not in glued][: len(vol) if links == "pieces" else links]
        names = None
    elif "parts" in notes:
        near = {k: [s if isinstance(s, int) else int(np.argmin(np.linalg.norm(mid - np.array(s), axis=1))) for s in seeds] for k, seeds in notes["parts"].items()}
        names, cores = list(near), list(near.values())
        taken = [i for c in cores for i in c]
        if len(set(taken)) != len(taken):
            sys.exit(f"Two seeds name the same piece: {near}")
    else:
        names, cores = ["body"], [list(range(len(faces)))]
    label = np.full(len(faces), -1)
    for k, c in enumerate(cores):
        label[c] = k
    join = lambda ids: np.concatenate([faces[i] for i in ids])
    if len(cores) > 1:
        trees = [cKDTree(sample(v, join(c), 6000)) for c in cores]
        for i in np.flatnonzero(label < 0):
            p = sample(v, faces[i], 200)
            d = np.sort([t.query(p)[0] for t in trees], axis=1)
            label[i] = int(np.argmin(d[:, : max(1, d.shape[1] // 4)].mean(1)))

    # 2. Joints: given, or found where two links come within a printed gap
    joints = [dict(j) for j in notes.get("joints", [])]
    at = np.array([mid[c[np.argmax(vol[c])]] for c in cores]) if len(cores) > 1 else np.array([mid[int(np.argmax(vol))]])
    heading = np.zeros(len(cores))
    if nested:
        joints = [dict(a=k, b=k + 1, at=[*at[k + 1][:2].tolist(), float(at[k + 1][2])], **nested) for k in range(len(cores) - 1)]
        notes = {"solids": 1, "ghost": True, **notes}
    if bands:
        weigh = [np.average(mid[c], axis=0, weights=vol[c] + 1e-6) for c in cores]
        at, heading = np.array(weigh), np.full(len(cores), float(bands["along"]))
        bend = {k: bands[k] for k in ("yaw", "pitch", "roll", "holds") if k in bands}
        joints = [dict(a=k, b=k + 1, at=((weigh[k] + weigh[k + 1]) / 2).tolist(), **bend) for k in range(len(cores) - 1)]
    if "find" in notes:
        find = notes["find"]
        pts = [sample(v, join(c), 9000) for c in cores]
        trees = [cKDTree(p) for p in pts]
        edges = []
        for a in range(len(cores)):
            for b in range(a):
                if (pts[a].min(0) > pts[b].max(0) + 1).any() or (pts[b].min(0) > pts[a].max(0) + 1).any():
                    continue
                da, db = trees[b].query(pts[a])[0], trees[a].query(pts[b])[0]
                close = np.r_[pts[a][da < find.get("gap", 1)], pts[b][db < find.get("gap", 1)]]
                if len(close) > 20:
                    edges.append((len(close), a, b, (close.min(0) + close.max(0)) / 2))
        group = list(range(len(cores)))
        root = lambda i: i if group[i] == i else root(group[i])
        tree = []
        for w, a, b, c in sorted(edges, key=lambda e: -e[0]):
            if root(a) != root(b):
                group[root(a)] = root(b)
                tree.append((a, b, c))
        if len({root(i) for i in range(len(cores))}) > 1:
            print("Separate groups:", [[i for i in range(len(cores)) if root(i) == r] for r in {root(i) for i in range(len(cores))}], file=sys.stderr)
        # Walk from the biggest part. Number the parts in that order and turn each link along its chain.
        order, seen, queue = [], {int(np.argmax([vol[c].sum() for c in cores]))}, []
        queue = list(seen)
        while queue:
            a = queue.pop(0)
            order.append(a)
            for x, y, c in tree:
                b = y if x == a else x if y == a else None
                if b is not None and b not in seen:
                    seen.add(b)
                    queue.append(b)
                    joints.append(dict(a=a, b=b, at=c.tolist()))
        for i in range(len(cores)):
            # A link points from the link before it to the largest one after it.
            into = next((at[j["a"]] for j in joints if j["b"] == i), at[i])
            out = max((j["b"] for j in joints if j["a"] == i), key=lambda b: vol[cores[b]].sum(), default=i)
            d = at[out] - into
            heading[i] = np.degrees(np.arctan2(d[1], d[0]))
        # A leg that leaves the spine sideways rests at zero as it was printed.
        for j in joints:
            if abs((heading[j["b"]] - heading[j["a"]] + 180) % 360 - 180) > 45:
                heading[j["b"]] = heading[j["a"]]
        spot = {a: k for k, a in enumerate(order)}
        for j in joints:
            bend = {k: find[k] for k in ("yaw", "pitch", "roll") if k in find}
            j.update(a=spot[j["a"]], b=spot[j["b"]], **bend)
        label = np.array([spot[x] for x in label])
        cores, at, heading = [cores[a] for a in order], at[order], heading[order]
        names = [f"link-{k}" for k in range(len(order))]
    names = names or [f"piece-{k}" for k in range(len(cores))]
    for j in joints:
        for side in "ab":
            if isinstance(j[side], str):
                j[side] = names.index(j[side])
        j["at"] = [float(x) for x in j["at"]]

    # Ranges that nobody wrote down come from the shape itself.
    jobs = [(j, (v, join(np.flatnonzero(label == j["a"]))), (v, join(np.flatnonzero(label == j["b"]))), heading[j["a"]], "find" in notes, nested is not None) for j in joints]
    if any("measure" in j.values() for j in joints):
        with ProcessPoolExecutor(min(6, len(jobs))) as pool:
            joints = list(pool.map(ranges, jobs))

    # 3. Solids in the frame of each part
    most = notes.get("solids", 28 if len(cores) == 1 else 3)
    jobs = []
    for k in range(len(cores)):
        x = join(np.flatnonzero(label == k))
        used, x = np.unique(x, return_inverse=True)
        c, s = np.cos(np.radians(-heading[k])), np.sin(np.radians(-heading[k]))
        jobs.append(((v[used] - at[k]) @ np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]).T, x.reshape(-1, 3), most, [(a, p - at[k]["xyz".index(a)]) for a, p in notes.get("breaks", [])] if len(cores) == 1 else ()))
    hulls = [solids(*job) for job in jobs]
    json.dump(dict(label=label.tolist(), joints=joints, ghost=bool(notes.get("ghost")), parts=[
        dict(name=names[k], at=at[k].tolist(), heading=float(heading[k]), volume=max(1e-3, float(vol[label == k].sum())),
             hulls=[(h * 100).round().astype(int).ravel().tolist() for h in hulls[k][0]],
             cuts=hulls[k][1], seams=hulls[k][2]) for k in range(len(cores))]),
        open(path + "-out.json", "w"))
