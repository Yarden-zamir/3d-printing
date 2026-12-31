"""Fit checks: overlap at rest, clearance, the chance that a real print is too tight or too loose, and a way to put the parts together."""

import heapq
from dataclasses import replace
from itertools import combinations

import numpy as np
import trimesh
from scipy.optimize import linprog

from common import BOOK, Field

TOL = BOOK["tolerance"]
FAR = 40.0  # mm. A part that can move this far before it meets the other is not held in that direction
PRESS = 0.35  # mm. The largest squeeze that our printed snaps used so far is 0.27
MOVES = ("revolute", "prismatic", "ball")


def press_depth(X, p):
    """How far points lie inside X, square to its faces. Beside a sharp inner edge the distance to that edge is longer than
    the press on either face: 0.1 mm on both sides of a dovetail reads as 0.28 mm at its tip."""
    d = X.field.depth(p)
    k = np.flatnonzero(d > 0.01)
    if not len(k):
        return d
    q, f = X.field.closest(p[k])
    way = (p[k] - q) / np.maximum(np.linalg.norm(p[k] - q, axis=1), 1e-9)[:, None]
    edge = np.flatnonzero(np.abs((way * X.mesh.face_normals[f]).sum(1)) < 0.99)
    if len(edge):
        k, q, best = k[edge], q[edge], np.zeros(len(edge))
        for j in np.random.default_rng(0).normal(0, 1, (24, 3)):  # the faces that meet at this edge
            _, f = X.field.closest(q + 0.02 * j / np.linalg.norm(j))
            best = np.maximum(best, np.abs(((p[k] - q) * X.mesh.face_normals[f]).sum(1)))
        d[k] = np.minimum(d[k], best)
    return d


def shared(A, B):
    """What two parts have in common: volume, greatest depth, its place, and points on its skin with their depth.
    It comes from the solids alone, so no choice of contact faces can hide it. Where that skin does not explain the volume, the depth is the thickness
    of what they share: two parts at the same place have all their skin on each other, and no point of it lies inside."""
    both = A.solid ^ B.solid
    vol = both.volume()
    if vol < 1e-4:
        return 0.0, 0.0, None, np.zeros((0, 3)), np.zeros(0)
    m = both.to_mesh()
    m = trimesh.Trimesh(m.vert_properties[:, :3], m.tri_verts, process=False)
    p = np.vstack([m.vertices, m.triangles_center, trimesh.sample.sample_surface(m, 4000, seed=1)[0]])
    d = np.maximum(press_depth(A, p), press_depth(B, p))  # each point lies on the skin of one part and inside the other
    i = int(d.argmax())
    deep, at = float(d[i]), p[i]
    if vol > 0.01:
        thick, middle = ball(m)
        if thick > 2 * deep + 0.02:  # a skin that really lies inside is at least half as deep
            deep, at = thick, middle
    return vol, deep, at, p, d


def ball(m, n=3000):
    """Diameter and middle of about the largest ball inside a solid, from the middles of straight ways through it."""
    f = Field(m)
    p, k = trimesh.sample.sample_surface(m, n, seed=2)
    way = -m.face_normals[k]
    t, _, _ = f.rays(p + 1e-4 * way, way)
    ok = np.isfinite(t)
    if not ok.any():
        return 0.0, None
    q = p[ok] + way[ok] * t[ok, None] / 2
    r = f.depth(q)
    i = int(r.argmax())
    return 2 * float(r[i]), q[i]


def play(v, a, b, skip=()):
    """How far part a can really move in each direction in which b stops it on both sides: half of the whole way, so per side.
    The even gap of `centred` is the least one. A square pin in a long slot has a small one and still rattles along the slot.
    `skip`: directions in which it is meant to move."""
    skip = [np.asarray(s, float) / np.linalg.norm(s) for s in skip]
    A, B = v.parts[a], v.parts[b]
    lo, hi = np.maximum(A.mesh.bounds[0], B.mesh.bounds[0]) - FAR / 2, np.minimum(A.mesh.bounds[1], B.mesh.bounds[1]) + FAR / 2
    flat = []  # directions of the faces of each part near the other, with their area
    for p in (A, B):
        m = p.mesh
        k = ((m.triangles.min(1) < hi) & (m.triangles.max(1) > lo)).all(1)
        n, which = np.unique(np.round(m.face_normals[k], 1) + 0.0, axis=0, return_inverse=True)
        flat.append((n / np.linalg.norm(n, axis=1)[:, None], np.bincount(which.ravel(), m.area_faces[k], len(n))))
    (na, wa), (nb, wb) = flat
    pair = na @ nb.T < -0.98  # only faces that look at each other stop a part. The corner of a square hole has none
    weight = np.minimum(wa, np.where(pair, wb, 0).max(1))
    faces = []
    for k in np.argsort(-weight):
        if weight[k] > 0.1 * weight.max() and all(abs(na[k] @ e) < 0.9 for e in faces):
            faces.append(na[k])
        if len(faces) == 6:
            break
    # A far wall has no close points. The model axes stand in for it, but not where they would run into a corner between two walls.
    ways = faces + [e for e in np.eye(3) if all(abs(e @ d) < 0.05 for d in faces)]
    m, out = Mover(v, [a], [b], 8000), []
    s = np.concatenate([np.arange(0.05, 3, 0.05), np.arange(3, FAR, 0.25)])[:, None]
    for d in ways:
        if any(abs(d @ e) > 0.9 for e in skip):
            continue
        ends = []
        for e in (d, -d):
            q = m.depth(s * e, 0.02)
            hit = np.flatnonzero(q > 0.02)
            if not len(hit):
                break
            i = int(hit[0])  # between the last free step and this one
            near = np.linspace(float(s[i - 1, 0]) if i else 0.0, float(s[i, 0]), 9)[1:, None]
            ends.append(max(float(near[np.flatnonzero(m.depth(near * e) > 0.02)[0], 0]) - 0.02, 0.0))
        if len(ends) == 2:
            out.append((sum(ends) / 2, d))
    return max(out, key=lambda x: x[0], default=(0.0, None))


def near_pairs(v, reach=1.0):
    for a, b in combinations(v.parts, 2):
        A, B = v.parts[a], v.parts[b]
        if A.context and B.context or not (A.good and B.good):
            continue
        if (A.mesh.bounds[0] - reach < B.mesh.bounds[1]).all() and (B.mesh.bounds[0] - reach < A.mesh.bounds[1]).all():
            yield a, b


def cloud(part, box, n):
    """Surface points of a part inside a box: its vertices and evenly spread points. The third list tells which are not vertices."""
    lo, hi = box
    s, nrm, _ = part.samples(max(n, int(part.mesh.area * 4) if part.mesh.area < 20000 else n))
    p = np.vstack([part.mesh.vertices, s])
    k = np.vstack([part.mesh.vertex_normals, nrm])
    face = np.arange(len(p)) >= len(part.mesh.vertices)
    ok = ((p > lo) & (p < hi)).all(1)
    p, k, face = p[ok], k[ok], face[ok]
    if len(p) > n:
        rng, corners = np.random.default_rng(0), np.flatnonzero(~face)
        keep = corners if len(corners) <= n // 2 else rng.choice(corners, n // 2, replace=False)  # a small stop on a big part has little area
        rest = np.flatnonzero(face)
        i = np.concatenate([keep, rng.choice(rest, min(len(rest), n - len(keep)), replace=False)])
        p, k, face = p[i], k[i], face[i]
    return p, k, face


class Zone:
    """The places where part A and part B are close. `gap` is negative in an overlap. Moving A by u changes a gap by grad . u."""

    def __init__(self, A, B, reach=0.8, n=20000):
        lo = np.maximum(A.mesh.bounds[0], B.mesh.bounds[0]) - reach
        hi = np.minimum(A.mesh.bounds[1], B.mesh.bounds[1]) + reach
        P, Q, G, D = [], [], [], []
        for X, Y, s in ((A, B, 1), (B, A, -1)):
            p, own, inner = cloud(X, (lo, hi), n)
            if not len(p):
                continue
            d = Y.field(p)
            k = d < reach
            p, d, own, inner = p[k], d[k], own[k], inner[k]
            if not len(p):
                continue
            # A point in the plane where two flat faces touch can read as inside. Just under its own surface the answer is clear.
            low = np.flatnonzero(d < 0)
            low = low[Y.field(p[low] - 0.01 * own[low]) > 0]
            d[low] = -d[low]
            q, f = Y.field.closest(p)
            g = p - q
            L = np.linalg.norm(g, axis=1)
            face = Y.mesh.face_normals[f]
            g = np.where(L[:, None] > 0.02, g / np.maximum(L, 1e-9)[:, None] * np.sign(d)[:, None], face)
            # Only faces that look at each other hold a part. A flat face beside the edge of a hole does not push sideways.
            # A corner counts only when it is inside: two edges that pass each other in one plane do not touch.
            k = ((own * g).sum(1) < np.where(L > 0.02, -0.3, -0.8)) & (inner | (d < 0))
            p, q, g, d = p[k], q[k], g[k], d[k]
            P.append(p if s > 0 else q)
            Q.append(q if s > 0 else p)
            G.append(s * g)
            D.append(d)
        self.p, self.q, self.grad, self.gap = (np.concatenate(x) if x else np.zeros((0, 3)[: 2 - (i == 3)]) for i, x in enumerate((P, Q, G, D)))
        self.A, self.B = A, B

    def __len__(self):
        return len(self.gap)

    def thin(self, n=220):
        """Fewer points that keep the tightest ones in each direction."""
        if len(self) <= n:
            return np.arange(len(self))
        key = np.round(self.grad * 1.5).astype(int) @ [1, 7, 49]
        cell = np.floor(self.p / max(1.0, np.ptp(self.p, 0).max() / 6)).astype(int) @ [1, 97, 97 * 97]
        order = np.lexsort((self.gap, cell * 1000 + key))
        _, first = np.unique((cell * 1000 + key)[order], return_index=True)
        k = order[first]
        return k[np.argsort(self.gap[k])[:n]]


def centred(z, k, change=0.0, room=0.5, where=False):
    """Best even gap when A may shift and turn a little inside B: a small linear program. `room` back means that nothing holds it."""
    g, G = z.gap[k] + change, z.grad[k]
    r = z.p[k] - z.p[k].mean(0)
    size = max(np.abs(r).max(), 1.0)
    A = np.hstack([-G, -np.cross(r / size, G), np.ones((len(k), 1))])
    s = linprog([0] * 6 + [-1], A_ub=A, b_ub=g, bounds=[(-room, room)] * 6 + [(None, room)], method="highs")
    if where:  # the place that stops the part from finding more room, not a seat that it can lift off
        return z.p[k[int(np.argmin(s.ineqlin.marginals))]]
    return float(s.x[6]) if s.status == 0 else np.nan


def drift(z, k, rng=None, face=None, foot=True):
    """Change of each gap for one random print of both parts, or for a fixed growth of all printed faces."""
    out = np.zeros(len(k))
    shrink = rng.uniform(*TOL["shrink"]) if rng else 0
    for X, x, s in ((z.A, z.p[k], 1), (z.B, z.q[k], -1)):
        if X.context or (X.material and X.material.rigid):
            continue
        n = -s * z.grad[k]  # outward normal of this part
        if rng is None:
            out -= face * np.sqrt(np.maximum(1 - (n @ X.up) ** 2, 0))
            continue
        out -= rng.normal(TOL["face_mean"], TOL["face_sd"])
        e = shrink * rng.uniform(0.85, 1.15)
        out += (z.grad[k] * (-e * (x - X.mesh.bounds.mean(0)))).sum(1) * s
        h = (x @ X.up) - (X.mesh.vertices @ X.up).min()
        # The first layer spreads sideways over the plate, never below it, so a slope that faces a seat stays clear.
        out -= np.where((h < TOL["foot_height"]) & (abs(n @ X.up) < 0.5), rng.uniform(*TOL["foot"]) * foot, 0)
    return out


def apart(j):
    """The joint is put together after the print, so its parts must also come off again. Without the field a joint counts as printed in place."""
    return j.get("print_in_place") is False


def groups(v):
    """Parts that are printed together in a moving joint stay together."""
    g = {k: {k} for k in v.printed if v.parts[k].good}
    for j in v.assembly.get("joints", []):
        if j.get("type") in MOVES and not apart(j) and j["parent"] in g and j["child"] in g:
            u = g[j["parent"]] | g[j["child"]]
            for k in u:
                g[k] = u
    return list({id(x): frozenset(x) for x in g.values()}.values())


class Mover:
    """How deep a moved group presses into the parts around it."""

    def __init__(self, v, move, rest, n=2500):
        self.M, self.R = [v.parts[k] for k in move], [v.parts[k] for k in rest]
        lo = np.min([p.mesh.bounds[0] for p in self.M], 0)
        hi = np.max([p.mesh.bounds[1] for p in self.M], 0)
        rl = np.min([p.mesh.bounds[0] for p in self.R], 0)
        rh = np.max([p.mesh.bounds[1] for p in self.R], 0)
        self.away = float(np.linalg.norm(np.minimum(hi - lo, rh - rl)) + 2)
        self.size = np.maximum(rh - lo, hi - rl)
        # Many points where the parts are close now, and as many again over all of them: a stop may wait at the far end of the way.
        far = (np.full(3, -np.inf), np.full(3, np.inf))
        points = lambda ps, box: [np.vstack([cloud(p, w, n // len(ps) + 300)[0] for w in (box, far)]) for p in ps]
        self.own = points(self.M, (rl - 1, rh + 1))
        self.other = points(self.R, (lo - 1, hi + 1))
        self.sides = [(r, np.vstack(self.own), 1) for r in self.R] + [(m, np.vstack(self.other), -1) for m in self.M]

    def depth(self, T, stop=np.inf):
        """T: shifts (n, 3). Returns the greatest press of each. It gives up a way as soon as one shift presses more than
        `stop`: the shifts after it stay 0, and the greatest value already says that this way is worse."""
        T = np.atleast_2d(T)
        worst = np.zeros(len(T))
        for i in range(0, len(T), 8):
            t = T[i : i + 8]
            for part, cl, s in self.sides:
                lo, hi = part.mesh.bounds
                near = np.flatnonzero(((cl + s * t.min(0) < hi) | (cl + s * t.max(0) < hi)).all(1) & ((cl + s * t.min(0) > lo) | (cl + s * t.max(0) > lo)).all(1))
                if not len(near):
                    continue
                q = cl[near][None] + s * t[:, None]
                inside = ((q > lo) & (q < hi)).all(2)
                row, _ = np.nonzero(inside)
                if len(row):
                    worst[i : i + 8] = np.maximum(worst[i : i + 8], part.field.deepest(q[inside], row, len(t)))
            if worst[i : i + 8].max() > stop:
                break
        return worst

    def out(self, d):
        """Distance along d until the boxes part."""
        with np.errstate(divide="ignore"):
            t = np.where(d > 1e-6, self.size_pos / np.maximum(d, 1e-9), np.where(d < -1e-6, self.size_neg / np.maximum(-d, 1e-9), np.inf))
        return float(t.min()) + 0.5

    def prepare(self):
        lo = np.min([p.mesh.bounds[0] for p in self.M], 0)
        hi = np.max([p.mesh.bounds[1] for p in self.M], 0)
        rl = np.min([p.mesh.bounds[0] for p in self.R], 0) if self.R else lo
        rh = np.max([p.mesh.bounds[1] for p in self.R], 0) if self.R else hi
        self.size_pos, self.size_neg = np.maximum(rh - lo, 0), np.maximum(hi - rl, 0)
        return self


def free_directions(v, move, rest, most=8):
    """Directions that the near faces block least. A flat slot or a peg shows its own axis here."""
    k = np.arange(600) + 0.5
    phi, th = np.arccos(1 - 2 * k / 600), np.pi * (1 + 5**0.5) * k
    S = np.vstack([np.eye(3), -np.eye(3), np.c_[np.cos(th) * np.sin(phi), np.sin(th) * np.sin(phi), np.cos(phi)]])
    normals = [np.zeros((0, 3))]
    for a in move:
        for b in rest:
            A, B = v.parts[a], v.parts[b]
            if (A.mesh.bounds[0] - 1 < B.mesh.bounds[1]).all() and (B.mesh.bounds[0] - 1 < A.mesh.bounds[1]).all():
                z = Zone(A, B, 0.6, 3000)
                normals.append(z.grad)
    G = np.vstack(normals)
    if len(G):
        axes = np.linalg.eigh(G.T @ G)[1].T  # a slot or a peg points along one of these
        S = np.vstack([S[:6], axes, -axes, S[6:]])
    block = np.maximum(-(G @ S.T), 0).mean(0) if len(G) else np.zeros(len(S))
    # A finer look around the best ones, because a slot allows only a degree or two.
    pick = []
    for i in np.argsort(block):
        if all(S[i] @ S[j] < 0.93 for j in pick):
            pick.append(i)
        if len(pick) == most:
            break
    return np.vstack([S[:12], S[pick]])


def polish(mover, d, step=0.5, reach=6.0):
    """Turn a direction by small angles towards the least press on the first millimetres."""
    s = np.arange(step, reach, step)
    best, score = d, mover.depth(s[:, None] * d).max()
    for angle in (4, 2, 1, 0.5):
        a = np.cross(best, [1, 0, 0] if abs(best[0]) < 0.9 else [0, 1, 0])
        a /= np.linalg.norm(a)
        b = np.cross(best, a)
        for t in np.linspace(0, 2 * np.pi, 8, endpoint=False):
            e = best + np.tan(np.radians(angle)) * (np.cos(t) * a + np.sin(t) * b)
            e /= np.linalg.norm(e)
            q = mover.depth(s[:, None] * e, score).max()
            if q < score - 1e-4:
                best, score = e, q
    return best


def escape(v, move, rest, budget=0, step=0.25):
    """The way out of an assembly with the least press: straight first, then with turns when `budget` poses are allowed.
    Returns press in mm and the path as shifts."""
    m = Mover(v, move, rest).prepare()
    if not m.R:
        return 0.0, np.zeros((2, 3))
    best = (np.inf, None)
    dirs = free_directions(v, move, [p.id for p in m.R])
    s = np.array([0.5, 1, 2, 3, 5, 8, 12])[:, None]
    trial = sorted((m.depth(s * d).max(), i) for i, d in enumerate(dirs))
    for n, (first, i) in enumerate(trial[:4]):
        # Small turns can save a slot that is a few degrees off. They cannot save a way that a wall blocks.
        for e in (dirs[i], *((polish(m, dirs[i]),) if 0.02 < first < (1.5 if n else 3) else ())):
            L = m.out(e)
            t = np.concatenate([np.arange(step, min(8, L), step), np.arange(min(8, L), L, 2 * step)])
            q = m.depth(t[:, None] * e, best[0])
            if q.max() < best[0] - 1e-3:
                best, near = (float(q.max()), t[:, None] * e), q
        if best[0] < 0.02:
            break
    if best[0] > 0.02 and budget:
        found = wander(m, dirs, budget, best[0])
        if found:
            best, near = found, m.depth(found[1])
    if best[0] <= PRESS:  # measure the chosen way again with all points, or a small snap ridge is missed
        k = np.unique(np.concatenate([np.argsort(-near)[:12], np.arange(min(12, len(near)))]))
        best = (float(Mover(v, move, rest, 30000).depth(best[1][k]).max()), best[1])
    return best


def wander(m, dirs, budget, limit, step=0.6):
    """Best-first search over shifts. It always follows the way with the least press so far."""
    start = (0, 0, 0)
    heap, seen, parent = [(0.0, 0.0, start)], {start: 0.0}, {}
    D = np.array([d for i, d in enumerate(dirs) if i < 6 or True])
    used = 0
    while heap and used < budget:
        press, _, k = heapq.heappop(heap)
        if press > seen[k]:
            continue
        x = np.array(k) * step / 4
        if (x > m.size_pos).any() or (-x > m.size_neg).any():
            path = [x]
            while k in parent:
                k = parent[k]
                path.append(np.array(k) * step / 4)
            return press, np.array(path[::-1])
        nxt = x + step * D
        q = np.maximum(m.depth(nxt), press)
        used += len(D)
        for y, p in zip(nxt, q, strict=True):
            j = tuple(np.round(y / step * 4).astype(int))
            p = round(float(p), 2)
            if p < limit - 0.01 and p < seen.get(j, np.inf):
                seen[j], parent[j] = p, k
                heapq.heappush(heap, (p, -float(np.abs(y).max()), j))
    return None


def take_apart(v, full):
    """Take the parts off one by one. The reverse is a way to assemble them."""
    left, order = groups(v), []
    contact = {frozenset(p) for p in near_pairs(v)}
    touch = lambda a, b: any(frozenset((x, y)) in contact for x in a for y in b)
    known = {}

    def way(move, rest, budget):
        """A part keeps its result while the parts that touch it stay the same."""
        key = (move, frozenset(r for r in rest if any(frozenset((r, k)) in contact for k in move)), budget)
        if key not in known:
            known[key] = escape(v, move, rest, budget)
        return known[key]

    while len(left) > 1:
        singles = [(g,) for g in left]
        pairs = [c for c in combinations(left, 2) if touch(*c)] if len(left) > 2 else []
        found = []
        for trial, budget in ((singles, 0), (pairs, 0), (singles, 3000 if full else 700), (pairs, 3000 if full else 0)):
            if budget:  # turns cost time: only for small parts that a straight way does not free
                trial = sorted(trial, key=lambda c: sum(len(g) for g in c))[: 12 if full else 3]
            for c in trial:
                move = frozenset().union(*c)
                rest = frozenset().union(*(g for g in left if g not in c))
                if rest:
                    found.append((*way(move, rest, budget), c))
                    if budget and found[-1][0] <= PRESS:
                        break
            if any(f[0] <= PRESS for f in found):
                break
        found.sort(key=lambda f: (round(f[0], 2), len(f[2])))
        gone = set()
        # All parts that come off now are off: a later one can only have more room.
        for press, path, c in [f for f in found if f[0] <= 0.02] or [f for f in found if f[0] <= PRESS] or found[:1]:
            if gone & set(c) or len(gone) + len(c) >= len(left):
                continue
            gone |= set(c)
            end, one = path[-1], path[min(3, len(path) - 1)]
            side = np.linalg.norm(path - np.outer(path @ end, end) / max(end @ end, 1e-9), axis=1).max()
            order.append({"parts": sorted(frozenset().union(*c)), "press_mm": round(press, 3), "first_move": one / max(np.linalg.norm(one), 1e-9), "straight": bool(side < 0.3), "path": path})
            if len(c) > 1:  # they left together: part them on their own afterwards
                order.append({"parts": sorted(c[0]), "from": sorted(c[1]), "press_mm": round(escape(v, c[0], c[1], 3000 if full else 700)[0], 3)})
        left = [g for g in left if g not in gone]
    return order


class Two:
    """Only these two parts, for the search of the way out."""

    def __init__(self, a, b):
        self.parts = {a.id: a, b.id: b}


def closed(solid):
    m = solid.to_mesh()
    return trimesh.Trimesh(m.vert_properties[:, :3], m.tri_verts, process=False)


TURNS = (0.5, 1, 2, 3, 4, 6, 8, 12, 20, 30, 45, 60, 90)  # degrees


def seat(v, a, b, mate, full):
    """A pressed part in its place, piece by piece: how far it moves and turns before anything stops it, and how far a turn goes that
    presses no more than the way in did. A hand that pushed it in can also make that turn."""
    A, B = v.parts[a], v.parts[b]
    cut = [A.solid.decompose(), B.solid.decompose()]
    if len(cut[0]) == 1 < len(cut[1]):
        A, B, cut = B, A, cut[::-1]
    out = []
    for i, piece in enumerate(cut[0][: None if full else 4]):
        P = replace(A, mesh=closed(piece)) if len(cut[0]) > 1 else A
        two = Two(P, B)
        z = Zone(P, B, 0.6, 8000)
        if not len(z):
            continue
        d = mate.get("insert")
        d = np.asarray(d, float) * (1 if P.id == mate["a"] else -1) if d is not None else escape(two, frozenset([P.id]), frozenset([B.id]))[1][-1]
        if not np.linalg.norm(d) > 0:
            continue
        d, m = d / np.linalg.norm(d), Mover(two, [P.id], [B.id], 12000)
        own, other = np.vstack(m.own), np.vstack(m.other)
        o = z.p.mean(0)

        def turned(x, d=d, o=o, own=own, other=other, P=P):
            T = trimesh.transformations.rotation_matrix(np.radians(x), d, o)
            back = np.linalg.inv(T)
            return max(B.field.depth(own @ T[:3, :3].T + T[:3, 3]).max(), P.field.depth(other @ back[:3, :3].T + back[:3, 3]).max())

        rest, way = turned(0), float(m.depth(np.arange(0, 4, 0.1)[:, None] * d).max())
        press = [max(turned(x), turned(-x)) for x in TURNS]
        until = lambda most, press=press: next((float(x) for x, q in zip(TURNS, press, strict=True) if q > most), None)
        most, along = play(two, P.id, B.id)
        out.append({"a": P.id, "b": B.id, "piece": f"{i + 1} of {len(cut[0])}", "press_in_place_mm": float(rest), "press_on_the_way_mm": way, "play_mm": most, "play_along": along, "free_turn_deg": until(rest + 0.03), "turn_by_hand_deg": until(max(way, rest) + 0.03), "at": o})
    return out


def seats(v, rep, pairs, mates, full):
    """Does a pressed part sit still? The bench knows the drawn shapes. It does not know how loose a hand finds them."""
    rows = [r for a, b in pairs for r in seat(v, a, b, mates.get(frozenset((a, b)), {}), full)]
    if not rows:
        return rep.check("fit.seat", "unknown", method="No press fit is declared and none was found.", reason="does_not_apply")
    pivots = {frozenset((j["parent"], j["child"])) for j in v.assembly.get("joints", []) if j.get("type") in ("revolute", "ball")}
    for r in rows:
        key = frozenset((r["a"], r["b"]))
        mate, why = mates.get(key, {}), []
        most = (mate.get("clearance_mm") or [None, None])[1]
        if r["press_in_place_mm"] <= 0.02 and r["play_mm"] > (0.1 if most is None else most + 0.02):  # less than 0.1 mm is within the error of a print
            why.append(f"nothing presses on it in its place, it can move {r['play_mm']:.2f} mm to each side")
        if not (mate.get("may_turn") or key in pivots):
            if r["turn_by_hand_deg"] is None:
                why.append("no edge stops it from turning, only friction does")
            elif r["free_turn_deg"] >= 2:
                why.append(f"it turns freely by almost {r['free_turn_deg']:g}°, and by {r['turn_by_hand_deg']:g}° with no more press than its way in")
        r["why"] = "; ".join(why) or None
    open_ = [r for r in rows if r["why"]]
    for r in open_:
        rep.problem(38, "fit.seat", f"{r['a']} / {r['b']}, piece {r['piece']}", f"it may sit loose: {r['why']}", "Let it press a little in its place, or give it an edge that stops the turn. If this play is wanted, declare `clearance_mm` and `may_turn` on the mate.", r["at"], r["play_mm"])
    rep.check("fit.seat", "unknown" if open_ else "pass", max(r["play_mm"] for r in rows), None, "mm", "The pressed part in its place: shifts and turns until the drawn shapes touch.", "It cannot say if a hand finds a part loose or pulls it off: printed size, friction and the stretch of a soft hole decide that. Four paws of the axolotl came off in use although their push-in force looked high.", reason="unsure" if open_ else None, seats=rows)


def run(v, rep, full=False):
    mates = {frozenset((m["a"], m["b"])): m for m in v.assembly.get("mates", []) if m.get("a") in v.parts and m.get("b") in v.parts}
    moving = [j for j in v.assembly.get("joints", []) if j.get("type") in MOVES]
    joints = {frozenset((j["parent"], j["child"])) for j in moving}  # two parts may have more than one joint
    skipped = [k for k, p in v.parts.items() if not p.good]
    if skipped:
        rep.assume(f"Not tested for fit because the mesh is not a closed solid: {', '.join(skipped)}.")
    if not mates:
        rep.assume("No mates are declared. No overlap is allowed, and an overlap up to 0.35 mm deep is reported as a press fit to confirm.")
    rows, over, presses, other = [], [], [], []
    draws = 200 if full else 60
    pairs = list(near_pairs(v))
    pairs += [k for k in map(tuple, map(sorted, mates)) if set(k) <= set(v.parts) and len(k) == 2 and frozenset(k) not in {frozenset(p) for p in pairs} and all(v.parts[x].good for x in k)]
    for a, b in pairs:
        A, B = v.parts[a], v.parts[b]
        key = frozenset((a, b))
        mate = mates.get(key, {})
        asked, designed = mate.get("clearance_mm"), mate.get("gap_mm")
        room = max([0.5, *(2 * x + 1.0 for x in (*(asked or ()), designed) if x)])
        allowed = float(mate.get("allowed_overlap_mm") or 0)
        vol, depth, deepest, skin, deep = shared(A, B)
        z = Zone(A, B, max(0.8, 2 * room), n=20000 if full else 8000)
        if not len(z) and vol < 1e-3 and not asked:
            continue
        i = int(z.gap.argmin()) if len(z) else 0
        row = {"a": a, "b": b, "overlap_mm3": vol, "overlap_depth_mm": depth, "gap_mm": float(max(z.gap.min(), 0)) if len(z) else None, "at": deepest if vol > 0.05 or not len(z) else z.p[i], "allowed_mm": allowed, "declared": key in mates}
        rigid = any(p.context or (p.material and p.material.rigid) for p in (A, B))
        if vol > 0.05 and depth > allowed + 0.02:
            row["kind"] = "thread or pad" if rigid and depth <= 0.5 else "press fit?" if depth <= PRESS and not allowed else "clash"
            over.append(row)
            hit = deep > 0.02
            rep.points("fit.overlap", "Overlap", skin[hit], deep[hit], "mm", 0, None, f"{a}/{b}", 600)
        if not len(z):
            if asked:
                away = float(np.abs(B.field(A.samples(4000)[0])).min())
                row.update(gap_mm=away, chance_too_tight=0.0, chance_too_loose=1.0, gap_low_high_mm=[away, away], tight_at=A.mesh.bounds.mean(0), first_layer_takes_mm=0.0, why="the parts of this mate do not meet", at=A.mesh.bounds.mean(0))
                presses.append(row)
            rows.append(row)
            continue
        # Variation: only where at least one printed face holds the other part on several sides.
        k = z.thin()
        m0 = centred(z, k, room=room)
        row["centred_gap_mm"] = m0
        if designed and designed > 0 and abs(min(m0, room) - designed) > 0.1:
            row["designed_gap_mm"] = designed
            other.append(row)
        soft = any(p.material and p.material.soft for p in (A, B))
        pressed = vol > 0.01 and depth > 0.02 and (allowed > 0 or soft and depth <= PRESS)
        if asked or m0 < 0.45 and not rigid:  # a declared range is always judged
            fits = asked or ([-allowed, 0.0 if depth > 0.02 else None] if allowed else [0.0, None])  # a snap sits free after its ridge
            tight, loose = fits[0] or 0.0, fits[1]
            # The same prints with and without the spread first layer: what is left is the fit itself.
            m, clean = (np.array([centred(z, k, drift(z, k, np.random.default_rng([7, i]), foot=foot), room) for i in range(draws)]) for foot in (True, False))
            row["first_layer_takes_mm"] = float(np.median(clean) - np.median(m))
            row["chance_too_tight_without_first_layer"] = float((clean < tight - 0.02).mean())
            spread = [drift(z, k, np.random.default_rng([7, 0]), foot=foot) for foot in (True, False)]
            row["first_layer_at"] = z.p[k[np.where(spread[0] < spread[1] - 1e-9, z.gap[k], np.inf).argmin()]]
            row["tight_at"] = centred(z, k, drift(z, k, face=0.2), room, where=True)
            row["cases_mm"] = {f"{x:+.1f}": centred(z, k, drift(z, k, face=x), room) for x in (-0.2, -0.1, 0.1, 0.2)}
            row["gap_low_high_mm"] = np.percentile(m, [5, 95])
            row["chance_too_tight"] = float((m < tight - 0.02).mean())
            if loose is not None:
                row["chance_too_loose"] = float((m > loose).mean())
                if asked:
                    slides = [j["axis"] for j in moving if {j["parent"], j["child"]} == {a, b} and j["type"] == "prismatic" and j.get("axis") is not None]
                    most, way = play(v, a, b, [*slides, *([mate["insert"]] if mate.get("insert") is not None else [])])
                    if way is not None and most > m0 + 0.05:
                        row["play_mm"], row["play_along"] = most, way
                        chance = float((most + m - m0 > loose).mean())
                        if chance > max(row["chance_too_loose"], 0.05):
                            row["why"] = f"It can move {most:.2f} mm to each side along {np.round(way, 2).tolist()}, and {loose:g} mm is allowed"
                        row["chance_too_loose"] = max(chance, row["chance_too_loose"])
            row["kind_of_fit"] = "moving joint" if key in joints else "press" if allowed or pressed else "loose fit"
            presses.append(row)
            near = z.gap < 0.5
            rep.points("fit.gap", "Gap between parts", z.p[near], z.gap[near], "mm", 0, 0.5, f"{a}/{b}", 500)
            if pressed and not asked:  # its tightness is a question of force and strain, which strength.snap answers
                row["press_low_high_mm"] = [max(0.0, -x) for x in np.percentile(m, [95, 5])]
                row["chance_too_tight"], row["chance_too_loose"] = 0.0, float((m > 0).mean())
        rows.append(row)
    clash = [r for r in over if r["kind"] == "clash"]
    maybe = [r for r in over if r["kind"] == "press fit?"]
    for r in clash:
        rep.problem(85, "fit.overlap", f"{r['a']} / {r['b']}", f"they share {r['overlap_mm3']:.1f} mm3, {r['overlap_depth_mm']:.2f} mm deep", f"Take {r['overlap_depth_mm'] - r['allowed_mm'] + 0.15:.2f} mm off one of the faces.", r["at"], r["overlap_depth_mm"])
    for r in maybe:
        rep.problem(40, "fit.overlap", f"{r['a']} / {r['b']}", f"undeclared press of {r['overlap_depth_mm']:.2f} mm, {r['overlap_mm3']:.1f} mm3", "Declare a mate with allowed_overlap_mm if this is a press fit. If not, take the overlap off.", r["at"], r["overlap_depth_mm"])
    worst = max(over, key=lambda r: r["overlap_depth_mm"] - r["allowed_mm"], default=None)
    rep.check("fit.overlap", "fail" if clash else "warn" if maybe else "pass" if rows or len(v.parts) < 2 or not skipped else "unknown", worst["overlap_depth_mm"] if worst else 0, worst["allowed_mm"] if worst else 0, "mm", "Shared volume of each pair from manifold3d. Depth is the greatest distance of a point of its skin inside the other part (Open3D).", "Parts are rigid here. A pair with a steel or rubber part up to 0.5 mm deep counts as a thread or pad.", reason="stopped" if not rows and len(v.parts) > 1 and skipped else None, pairs=rows)
    for r in other:
        rep.problem(48, "fit.variation", f"{r['a']} / {r['b']}", f"the mate declares a gap of {r['designed_gap_mm']:.2f} mm, the model has {r['centred_gap_mm']:.2f} mm", "Correct the model or the declared gap.", r["at"], abs(r["designed_gap_mm"] - r["centred_gap_mm"]))
    bad = [r for r in presses if r["chance_too_tight"] > 0.05 or r.get("chance_too_loose", 0) > 0.05]
    edge = [r for r in presses if r["first_layer_takes_mm"] > 0.05]
    for r in edge:
        r["cause"] = "sharp edge at the first layer"
        alone = r["chance_too_tight"] > 0.05 >= r["chance_too_tight_without_first_layer"]  # the fit is fine but for this edge
        rep.problem(55 * r["chance_too_tight"] + 10 if alone else 12, "fit.variation", f"{r['a']} / {r['b']}", f"sharp edge at the first layer: when that layer spreads it takes about {r['first_layer_takes_mm']:.2f} mm of the play" + (f", {r['chance_too_tight']:.0%} chance of too tight" if alone else ""), "Add a chamfer of about 0.6 mm to the edge that lies on the plate.", r["first_layer_at"], r["first_layer_takes_mm"])
        if alone and r in bad and not r.get("chance_too_loose", 0) > 0.05:
            bad = [x for x in bad if x is not r]
    for r in bad:
        t, lo = r["chance_too_tight"], r.get("chance_too_loose", 0)
        need = max(0.0, -r["gap_low_high_mm"][0])
        rep.problem(55 * max(t, lo) + 10, "fit.variation", f"{r['a']} / {r['b']}", f"{t:.0%} chance of too tight" + (f", {lo:.0%} of too loose" if lo else ""), f"Open the fit by {need + 0.02:.2f} mm per side." if t >= lo else (r.get("why") or "The gap is wider than its declared range") + ". Close the fit, or correct `clearance_mm`.", r["tight_at"], need)
    top = max(presses, key=lambda r: max(r["chance_too_tight"], r.get("chance_too_loose", 0)), default=None)
    chance = max(top["chance_too_tight"], top.get("chance_too_loose", 0)) if top else None
    rep.check("fit.variation", ("warn" if other else "unknown") if top is None else "fail" if chance > 0.5 else "warn" if chance > 0.05 or other else "pass", None if top is None else 100 * chance, 5, "%", f"{draws} random prints of both parts: face error, shrinkage and elephant's foot. In each, the part may shift and turn to its best place (linear program).", "The spread is from published test prints and assumptions, not from Carl. A chance is a rank, not a promise.", reason="does_not_apply" if top is None and not other else None, worst=top and f"{top['a']} / {top['b']}", tolerance=TOL)
    seats(v, rep, [(r["a"], r["b"]) for r in rows if r["allowed_mm"] > 0 or r.get("kind") == "press fit?"], mates, full)
    if any("print_in_place" not in j for j in moving):
        rep.assume("Joints without `print_in_place` count as printed in place: nobody puts them together.")
    if len(groups(v)) < 2:
        return rep.check("fit.assembly", "unknown", method="Needs two or more printed parts that are put together after the print.", reason="does_not_apply")
    order = take_apart(v, full)
    stuck = [o for o in order if o["press_mm"] > PRESS]
    for o in stuck:
        rep.problem(90, "fit.assembly", " + ".join(o["parts"]), f"cannot be put in without {o['press_mm']:.2f} mm of press", "Open a way in, split the part, or make the blocking lip springy.", v.parts[o["parts"][0]].mesh.bounds.mean(0), o["press_mm"])
    for n, o in enumerate(order):
        if "path" in o:
            p = o.pop("path")
            k = np.unique(np.linspace(0, len(p) - 1, 16).astype(int))[::-1]
            rep.motions.append({"id": f"assemble-{len(order) - n}", "kind": "assembly", "title": f"Step {len(order) - n}: " + ", ".join(o["parts"]), "parts": o["parts"], "frames": [{"value": i, "shift": np.round(p[j], 2).tolist()} for i, j in enumerate([*k, 0])]})
    rep.motions[-1]["frames"][-1]["shift"] = [0, 0, 0]
    big = max(o["press_mm"] for o in order)
    rep.check("fit.assembly", "fail" if stuck else "pass", big, PRESS, "mm", "Take the parts off one after the other along the way with the least press: straight ways first, then a search with turns.", "Shifts only, no rotation on the way. Parts do not bend. Screws, pads and existing devices are left out. The order given is reversed for assembly.", take_apart=order)
