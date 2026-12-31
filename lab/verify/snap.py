"""Snap and press fits: force to put in and to pull out, as a range, and the stress on the way.

Both parts bend. Their answer to a push at each possible contact point is solved once (a compliance matrix), so each step
of the way is a small contact problem with friction."""

from functools import cached_property

import numpy as np
import scipy.sparse as sp
from scipy.spatial import cKDTree

import fe
from common import BOOK
from solid import Body, index


def friction(*mats):
    f = BOOK["friction"]
    if any(m and m.soft for m in mats):
        f = f["tpu"]
    return [f["low"], f["nominal"], f["high"]]


MOST = 160  # contacts in one step


class Apart(Exception):
    """The two parts never meet on this way."""


def even(P, k, most):
    """At most `most` of the nodes k, evenly spread: always the one farthest from those already taken. No random choice,
    because which nodes were taken once changed a force by a factor of two."""
    if len(k) <= most:
        return k
    got, d = [0], np.linalg.norm(P[k] - P[k[0]], axis=1)
    while len(got) < most:
        got.append(int(d.argmax()))
        d = np.minimum(d, np.linalg.norm(P[k] - P[k[got[-1]]], axis=1))
    return np.sort(k[got])


class Side:
    """One part, held at `hold` nodes, with its compliance at the nodes around the places `touch`."""

    def __init__(self, part, h, hold, touch, most, body=None):
        self.rigid = part.material is None or part.material.rigid
        self.part = part
        if self.rigid:
            return
        self.body = B = body or Body(part, *(h[part.id] if isinstance(h, dict) else (h, True)))
        M = B.mesh
        w = M.node_area()
        skin = np.flatnonzero(w > 0)
        k = skin[np.unique(cKDTree(M.P[skin]).query(touch, k=3)[1])] if len(touch) else skin[:0]
        if not len(k):
            raise Apart
        k = even(M.P, k, most)
        self.k, self.held = k, hold(M.P)
        free = np.repeat(~self.held, 3)
        self.free = free
        self.K = B.matrix()[free][:, free]
        self.C = np.zeros((3 * len(k),) * 2)
        own = free[(k[:, None] * 3 + np.arange(3)).ravel()]  # a held node never moves
        self.C[np.ix_(own, own)] = fe.answers(self.K, (np.cumsum(free) - 1)[(k[:, None] * 3 + np.arange(3)).ravel()[own]])
        self.P = M.P[k]
        self.tree = cKDTree(self.P)

    @cached_property
    def solver(self):
        return fe.Solver(self.K)

    def full(self, f):
        """Displacement of the whole part for forces (n, 3) on the touching nodes."""
        b = np.zeros(3 * self.body.nodes)
        b[(self.k[:, None] * 3 + np.arange(3)).ravel()] = f.ravel()
        x = np.zeros_like(b)
        x[self.free] = self.solver(b[self.free])
        return x


def spread_to(side, at):
    """Weights that share a force at a point between the three nearest touching nodes."""
    i = np.array(range(1, min(3, len(side.P)) + 1))
    d, i = side.tree.query(at, k=i)
    w = 1 / np.maximum(d, 0.05) ** 2
    return i, w / w.sum(1, keepdims=True)


def contact(gap, N, T, CA, WA, CB, WB, mu, scale):
    """Least pushes f >= 0 with gap + A f >= 0. A push also drags along with friction mu."""
    m = len(gap)
    F = N + mu * T  # direction of the total force on the moving part
    A = np.zeros((m, m))
    for C, W in ((CA, WA), (CB, WB)):
        if C is None:
            continue
        i, w = W
        k = i.shape[1]
        row = np.repeat(np.arange(m), 3 * k)
        col = (3 * i[:, :, None] + np.arange(3)).ravel()
        L = sp.csr_matrix(((w[:, :, None] * N[:, None]).ravel(), (row, col)), (m, len(C)))
        R = sp.csr_matrix(((w[:, :, None] * F[:, None]).ravel(), (row, col)), (m, len(C)))
        A += (R @ (L @ C).T).T
    A += np.eye(m) * scale  # local give of one node, keeps the system solvable
    f = np.zeros(m)
    on = gap < 0
    for _ in range(40):
        f[:] = 0
        if on.any():
            f[on] = np.linalg.solve(A[np.ix_(on, on)], -gap[on])
        g = gap + A @ f
        new = (on & (f > 0)) | (~on & (g < -1e-6))
        if (new == on).all():
            return np.maximum(f, 0)
        on = new
    return lemke(A, gap)  # the simple way went round in circles, as it does for a press all around


def lemke(A, gap):
    """f >= 0, gap + A f >= 0, and no push where there is a gap. Returns None when friction locks the parts and no answer exists."""
    m = len(gap)
    if (gap >= 0).all():
        return np.zeros(m)
    T = np.hstack([np.eye(m), -A, -np.ones((m, 1)), gap[:, None]])
    basis = np.arange(m)
    row, enter = int(gap.argmin()), 2 * m
    for _ in range(20 * m):
        leave = basis[row]
        T[row] /= T[row, enter]
        col = T[:, enter].copy()
        col[row] = 0
        T -= col[:, None] * T[row]
        basis[row] = enter
        if leave == 2 * m:
            f = np.zeros(2 * m + 1)
            f[basis] = T[:, -1]
            return np.maximum(f[m : 2 * m], 0)
        enter = leave + m if leave < m else leave - m
        up = T[:, enter] > 1e-11
        if not up.any():
            return None
        ratio = np.where(up, T[:, -1] / np.where(up, T[:, enter], 1), np.inf)
        near = np.flatnonzero(ratio <= ratio.min() + 1e-12)
        row = int(next((i for i in near if basis[i] == 2 * m), near[T[near, enter].argmax()]))
    return None


def touch_points(part, box, n=700):
    """Points that may touch: on smooth faces (one normal) and along convex sharp edges (the normals of both faces)."""
    m = part.mesh
    lo, hi = box
    rng = np.random.default_rng(3)
    f = np.flatnonzero(((m.triangles.max(1) > lo) & (m.triangles.min(1) < hi)).all(1))
    if not len(f):
        return np.zeros((0, 3)), np.zeros((0, 2, 3))
    pick = f[rng.choice(len(f), 40 * n, p=m.area_faces[f] / m.area_faces[f].sum())]
    r, q = np.sqrt(rng.random((len(pick), 1))), rng.random((len(pick), 1))
    t = m.triangles[pick]
    p = (1 - r) * t[:, 0] + r * (1 - q) * t[:, 1] + r * q * t[:, 2]
    c = np.repeat(m.face_normals[pick][:, None], 2, 1)
    sharp = (m.face_adjacency_angles > 0.35) & m.face_adjacency_convex
    x = m.vertices[m.face_adjacency_edges[sharp]]
    ok = ((x.max(1) > lo) & (x.min(1) < hi)).all(1)
    x, two = x[ok], m.face_normals[m.face_adjacency[sharp][ok]]
    if len(x):
        L = np.linalg.norm(x[:, 1] - x[:, 0], axis=1)
        k = rng.choice(len(x), 20 * n, p=L / L.sum())
        i = rng.random((len(k), 1))
        p, c = np.vstack([p, x[k, 0] + i * (x[k, 1] - x[k, 0])]), np.vstack([c, two[k]])
    ok = ((p > lo) & (p < hi)).all(1)
    return p[ok], c[ok]


def in_cone(push, cone, tol=0.42):
    """Can a point with these two normals take a push in this direction? tol is the sine of the allowed error."""
    a, b = cone[:, 0], cone[:, 1]
    ab = (a * b).sum(1)
    flat = ab > 0.999
    pa, pb = (push * a).sum(1), (push * b).sum(1)
    det = np.maximum(1 - ab**2, 1e-6)
    x, y = (pa - ab * pb) / det, (pb - ab * pa) / det
    x, y = np.maximum(x, 0), np.maximum(y, 0)
    near = np.where(flat[:, None], np.maximum(pa, 0)[:, None] * a, x[:, None] * a + y[:, None] * b)
    near /= np.maximum(np.linalg.norm(near, axis=1), 1e-9)[:, None]
    return (near * push).sum(1) > np.sqrt(1 - tol**2)


def ride(a, b, d, s, mu, points, back=False):
    """Moves part a by s * d for each s, outwards or (back) from outside inwards. The parts keep their bent shape from
    step to step, so every overlap is small and its direction is clear. Returns the axial force on a against the motion
    for each s, and the pushes of the hardest step."""
    out, peak, open_ = np.zeros(len(s)), (0, None), np.zeros(len(s))
    way = -d if back else d
    bent = {1: None if a.rigid else np.zeros_like(a.P), -1: None if b.rigid else np.zeros_like(b.P)}  # node displacements
    side = {1: a, -1: b}
    own = {k: None if side[k].rigid or not len(p) else spread_to(side[k], p) for k, (p, _) in zip((1, -1), points, strict=True)}
    give = lambda k, W: 0.0 if bent[k] is None or W is None else (W[1][:, :, None] * bent[k][W[0]]).sum(1)
    for i in np.arange(len(s))[:: -1 if back else 1]:
        x = s[i]
        last = None
        for turn in range(30):
            rows = []
            for (p, cone), k in zip(points, (1, -1), strict=True):
                if not len(p):
                    continue
                other = side[-k]
                q = p + k * x * d + give(k, own[k])  # where the point is now, seen by the other part at rest
                W2 = None if other.rigid else spread_to(other, q)
                u2 = give(-k, W2)
                q = q - u2
                g = other.part.field(q)
                j = np.flatnonzero(g < 0.12)
                if not len(j):
                    continue
                c, tri = other.part.field.closest(q[j])
                n = q[j] - c
                L = np.linalg.norm(n, axis=1)
                n = np.where(L[:, None] > 0.02, n / np.maximum(L, 1e-9)[:, None] * np.where(g[j] < 0, -1, 1)[:, None], other.part.mesh.face_normals[tri])
                ok = in_cone(-n, cone[j])
                j, n = j[ok], n[ok]
                # The gap without any bending: the present one minus what the present bending gives.
                rel = (give(k, own[k]) - u2) * np.ones((len(p), 3))
                rest = g[j] - (n * rel[j]).sum(1)
                pick = lambda W: None if W is None else (W[0][j], W[1][j])
                mine, its = pick(own[k]), pick(W2)
                rows.append((rest, k * n, *((mine, its) if k > 0 else (its, mine))))
            if not rows or not sum(len(r[0]) for r in rows):
                F = None
            else:
                gap, N = (np.concatenate([r[m] for r in rows]) for m in (0, 1))
                join = lambda m: None if rows[0][m] is None else tuple(np.concatenate([r[m][z] for r in rows]) for z in (0, 1))
                WA, WB = join(2), join(3)
                m = np.argsort(gap)[:MOST]
                gap, N = gap[m], N[m]
                WA, WB = (None if W is None else (W[0][m], W[1][m]) for W in (WA, WB))
                T = -(way - (N @ way)[:, None] * N)
                L = np.linalg.norm(T, axis=1)
                T = np.where(L[:, None] > 1e-3, T / np.maximum(L, 1e-9)[:, None], 0)
                CA, CB = None if a.rigid else a.C, None if b.rigid else b.C
                diag = [np.diag(C).mean() for C in (CA, CB) if C is not None]
                push = contact(gap, N, T, CA, WA, CB, WB, mu, 0.02 * np.mean(diag))
                if push is None:  # locked: no force moves it at this friction
                    out[i] = np.inf
                    return out, peak[1], open_
                F = push[:, None] * (N + mu * T)
            now = 0.0 if F is None else float(-(F @ way).sum())
            open_[i] = 0 if last is None else abs(now - last)  # how much the force still changes between two rounds
            last, done = now, True
            for k, C, W in ((1, a, None if F is None else WA), (-1, b, None if F is None else WB)):
                if bent[k] is None:
                    continue
                f = np.zeros_like(C.P)
                if W is not None:
                    for j in range(W[0].shape[1]):
                        np.add.at(f, W[0][:, j], k * W[1][:, j : j + 1] * F)
                new = (C.C @ f.ravel()).reshape(-1, 3)
                done &= np.abs(new - bent[k]).max() < 0.002
                bent[k] = new if turn < 3 else (new + bent[k]) / 2
            if done and turn:
                break
        if F is None:
            continue
        out[i] = float(-(F @ way).sum())
        if out[i] > peak[0]:
            peak = (out[i], (x, F, WA, WB))
    return out, peak[1], open_


def stress_of(side, F, W, sign):
    """Highest share of the strength in one part for the pushes F."""
    if side.rigid:
        return None
    i, w = W
    f = np.zeros((len(side.P), 3))
    for j in range(i.shape[1]):
        np.add.at(f, i[:, j], sign * w[:, j : j + 1] * F)
    u = side.full(f)
    B = side.body
    s = B.nodal(fe.stress(B.mesh, B.C, u))
    m = B.part.material
    out = []
    beyond = float(np.maximum(*index(s, B.up, m.s_xy[1], (m.s_z or m.s_xy)[1])[:2])[~side.held[: B.mesh.corners]].max())
    limits = (m.s_xy, m.s_z or m.s_xy)
    if m.soft and m.strain_xy:  # a snap forces a movement, not a load: rubber breaks at a strain, long after the straight part of its curve
        limits = [[e[1] * x / 100 for x in y] for e, y in ((m.e_xy, m.strain_xy), (m.e_z or m.e_xy, m.strain_z or m.strain_xy))]
    for q in range(3):
        along, across, *_ = index(s, B.up, limits[0][q], limits[1][q])
        share = np.maximum(along, across)
        # The point under a push is a local dent, not a break.
        near = np.zeros(len(share), bool)
        hit = side.P[np.linalg.norm(f, axis=1) > 1e-9]
        if len(hit):
            near = cKDTree(hit).query(B.mesh.P[: B.mesh.corners])[0] < 0.6 * B.h
        held = side.held[: B.mesh.corners]
        ok = ~near & ~held
        k = np.flatnonzero(ok)[share[ok].argmax()]
        out.append((float(share[k]), B.mesh.P[k], "across layers" if across[k] > along[k] else "along layers"))
    return {"share_low_mid_high_strength": [o[0] for o in out], "at": out[1][1], "kind": out[1][2], "judged_by": "strain" if m.soft else "stress", "stress_over_strength": beyond, "u": u}


def meet(points, other, d, s, most=700):
    p, n = points
    if not len(p):
        return points
    hit = np.zeros(len(p), bool)
    for x in s:
        hit |= other.field.depth(p + x * d) > 0
    k = np.flatnonzero(hit)
    if len(k) > most:
        k = np.random.default_rng(1).choice(k, most, replace=False)
    return p[k], n[k]


def meeting(a, b, d, length, s):
    """Points that ever meet the other part on the way along d, and how deep."""
    lo = np.maximum(a.mesh.bounds[0] - 1 + np.minimum(0, length * d), b.mesh.bounds[0] - 1)
    hi = np.minimum(a.mesh.bounds[1] + 1 + np.maximum(0, length * d), b.mesh.bounds[1] + 1)
    lo_a = np.maximum(a.mesh.bounds[0], b.mesh.bounds[0] - np.maximum(0, length * d)) - 0.5
    hi_a = np.minimum(a.mesh.bounds[1], b.mesh.bounds[1] - np.minimum(0, length * d)) + 0.5
    points = touch_points(a, (lo_a, hi_a)), touch_points(b, (lo, hi))
    # Only points that ever meet the other part matter: sample again among those.
    points = tuple(meet(p, o, d * k, s) for p, o, k in ((points[0], b, 1), (points[1], a, -1)))
    return points, max([o.field.depth(p + k * x * d).max() for x in s for (p, _), o, k in ((points[0], b, 1), (points[1], a, -1)) if len(p)] or [0])


def snap(a, b, d, length, h, hold_a=None, hold_b=None, steps=40, sides=None, ways=(), most=400):
    """Forces to pull part a out along d, and to push it back in. `ways`: other directions that a hand may take. The easiest
    push of all of them counts, and `by_way` keeps the middle push of each."""
    size = lambda p: np.linalg.norm(p.mesh.extents)
    s = np.linspace(0, length, steps)

    mus = friction(a.material, b.material)
    ways = [d, *ways]
    course = [meeting(a, b, e, length, s) for e in ways]
    ways, course = zip(*[(e, c) for e, c in zip(ways, course) if c[1] >= 0.01]) if any(c[1] >= 0.01 for c in course) else ((), ())

    def touch(me, other, i, sign):
        """Places on `me` that push or are pushed on any of the ways: its own points, and where points of the other part arrive."""
        out = [c[0][i][0] for c in course]
        for e, c in zip(ways, course):
            for x in s[:: max(1, steps // 25)]:
                q = c[0][1 - i][0] - sign * x * e
                q = q[me.field(q) < 0.12] if len(q) else q
                if len(q):
                    out.append(me.field.closest(q)[0])
        return np.vstack(out)

    def far(me, other):
        def f(P):
            t = other.field(P)
            return t > 0.6 * t.max()

        return f

    nothing = {"press_mm": 0.0, "pull_out": None, "push_in": None}, None, size
    if not ways:
        return nothing
    try:
        A, B = sides or (Side(a, h, hold_a or far(a, b), touch(a, b, 0, 1), most), Side(b, h, hold_b or far(b, a), touch(b, a, 1, -1), most))
    except Apart:
        return nothing
    push = [float(ride(A, B, e, s[::2], mus[1], c[0], back=True)[0].max()) for e, c in zip(ways, course)] if len(ways) > 1 else [0]
    i = int(np.argmin(push))
    d, (points, deep) = ways[i], course[i]
    es = [m.material.e_xy for m in (a, b) if m.material and not m.material.rigid]
    ratio = [min(e[0] / e[1] for e in es), 1, max(e[2] / e[1] for e in es)]
    out = {"travel_mm": s, "friction": mus, "press_mm": float(deep), "way": d, "by_way": sorted(push) if len(ways) > 1 else None}
    for name, way in (("pull_out", d), ("push_in", None)):
        rows = []
        for i, mu in enumerate(mus):
            F, peak, loose = ride(A, B, d, s, mu, points, back=name == "push_in")
            rows.append(F * ratio[i])
            if i == 0 or i == 1 and np.isfinite(F).all():
                mid, k = peak, int(F.argmax())
                shaky = float(loose[k] / F[k]) if 0 < F[k] < np.inf else 0.0
        out[name] = {"low": float(rows[0].max()), "nominal": float(rows[1].max()), "high": float(rows[2].max()), "curve": rows[1], "still_changes": shaky}
        if mid:
            _, F, WA, WB = mid
            out[name]["stress"] = {k: {q: r[q] for q in ("share_low_mid_high_strength", "at", "kind", "judged_by", "stress_over_strength")} for k, r in ((a.id, stress_of(A, F, WA, 1)), (b.id, stress_of(B, F, WB, -1))) if r}
    return out, (A, B), size


def beam_hook(E, b, t, L, y, alpha, mu):
    """Hand formula: a cantilever of width b, thickness t and length L that must bend by y. alpha is the ramp angle.
    Returns the axial force and the strain at the root in %."""
    P = E * b * t**3 * y / (4 * L**3)
    tan = np.tan(np.radians(alpha))
    return (P * (mu + tan) / (1 - mu * tan) if mu * tan < 1 else np.inf), 150 * t * y / L**2

