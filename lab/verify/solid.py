"""Printed parts as elastic bodies: infill, layers, contact between parts, large deformation, and the safety factor."""

import os
from types import SimpleNamespace

import numpy as np
import scipy.sparse as sp
import trimesh
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

import fe
from common import BOOK, LAYER, LINE, WALLS, Field

DEBUG = bool(os.environ.get("BENCH_DEBUG"))
SKIN = WALLS * LINE
ROOF = 4 * LAYER


# Barycentric places: for each integration point the middles of a finer split of its corner of the element.
_g = np.array([[i, j, k, 7 - i - j - k] for i in range(8) for j in range(8 - i) for k in range(8 - i - j)], float) + 0.25
_own = (_g + 1e-6 * np.arange(4)).argmax(1)
_n = min(np.bincount(_own))
SUB = np.stack([_g[_own == q][:: max(1, (_own == q).sum() // 8)][:8] for q in range(4)])


def infill_scale(rho, k="nominal"):
    c, n = BOOK["infill"][k]
    return min(1.0, c * rho**n) if rho < 0.99 else 1.0


class Body:
    """One part as a mesh with its stiffness. `move` shifts a free part, `up` is the print direction."""

    def __init__(self, part, h, lattice=True, e="nominal", up=None, infill=None, solid=False):
        self.part, self.h = part, h
        i = {"low": 0, "nominal": 1, "high": 2}[e]
        m = part.material
        self.E, self.Ez, self.nu = m.e_xy[i], (m.e_z or m.e_xy)[i], m.nu
        self.up = part.up if up is None else np.asarray(up, float)
        P, T = part.lattice(h) if lattice else fe.wild(part, h, part.wall)
        self.mesh = M = fe.Mesh(P, T)
        self.volume_error = float(M.vol.sum() / part.mesh.volume - 1)
        rho = part.infill if infill is None else infill
        self.scale = np.ones((len(T), 4))
        self.weak = np.ones((len(T), 4))  # factor on the load index of the infill
        if rho < 0.99 and not solid:
            # An element may hold skin and infill: 8 places around each integration point give its share of each.
            sub = SUB / SUB.sum(2, keepdims=True)
            q = np.einsum("qsi,eia->eqsa", sub, P[T]).reshape(-1, 3)
            d = -part.field(q)
            n = part.field.normal(q) @ self.up
            deep = (d > np.where(abs(n) > 0.7, ROOF, SKIN)).reshape(len(T), 4, -1).mean(2)
            soft = infill_scale(rho, e)
            self.scale = 1 - deep * (1 - soft)
            self.weak = np.where(deep > 0.5, soft / rho ** BOOK["infill"]["strength_exponent"], 1.0)
        self.C = fe.layered(self.E, self.Ez, self.nu, self.up)

    def pieces(self):
        """Nodes of each separate piece. One printed part may be a pair of paws."""
        T, n = self.mesh.T, self.mesh.nodes
        lab = connected_components(sp.coo_matrix((np.ones(9 * len(T)), (np.repeat(T[:, 0], 9), T[:, 1:].ravel())), (n, n)), directed=False)[1]
        return [np.flatnonzero(lab == k) for k in range(lab.max() + 1)]

    def filled(self, points):
        """Which places on the true surface lie deep in the mesh: a notch or hole that the elements are too big for."""
        M = self.mesh
        skin = Field(trimesh.Trimesh(M.P[: M.corners], M.tri[:, :3], process=False))
        return skin(points) < -max(0.12 * self.h, 0.1)

    @property
    def nodes(self):
        return self.mesh.nodes

    def matrix(self):
        return fe.stiffness(self.mesh, self.C, self.scale)

    def near(self, at, radius):
        """Loads for a patch: surface nodes near a point with their area."""
        a = self.mesh.node_area()
        d = np.linalg.norm(self.mesh.P - at, axis=1)
        k = (a > 0) & (d < max(radius, d[a > 0].min() + 0.8 * self.h))
        return np.flatnonzero(k), a[k]

    def nodal(self, values):
        """From integration points to the corners, averaged per node. Reads the surface value, not one inside."""
        M = self.mesh
        inv = np.linalg.inv(M.L)
        v = np.einsum("nq,eq...->en...", inv, values)
        out = np.zeros((M.corners, *values.shape[2:]))
        w = np.zeros(M.corners)
        np.add.at(w, M.T[:, :4], np.repeat(M.vol[:, None], 4, 1))
        np.add.at(out, M.T[:, :4], v * M.vol.reshape(-1, *[1] * (v.ndim - 1)))
        return out / w.reshape(-1, *[1] * (out.ndim - 1))


def tensor(s):
    t = np.zeros((*s.shape[:-1], 3, 3))
    for i, (a, b) in enumerate([(0, 0), (1, 1), (2, 2), (0, 1), (1, 2), (0, 2)]):
        t[..., a, b] = t[..., b, a] = s[..., i]
    return t


def index(s, up, s_xy, s_z):
    """Share of the strength that is used, along the layers and across them. 1 is failure.
    Along: von Mises against the yield strength of flat bars. Across: pull and shear on the layer plane against upright bars."""
    d = s[..., :3].sum(-1) / 3
    mises = np.sqrt(np.maximum(1.5 * ((s[..., :3] - d[..., None]) ** 2).sum(-1) + 3 * (s[..., 3:] ** 2).sum(-1), 0))
    t = np.einsum("...ij,j->...i", tensor(s), np.asarray(up))
    pull = t @ np.asarray(up)
    shear2 = np.maximum((t**2).sum(-1) - pull**2, 0)
    across = np.sqrt(np.maximum(pull, 0) ** 2 + 3 * shear2)
    return mises / s_xy, across / s_z, mises, np.maximum(pull, 0)


class Contacts:
    """Places where body a may press on body b. Nodes of one side against the true surface of the other side."""

    def __init__(self, a, b, reach, tie=False):
        rows = []
        for X, Y, s in ((a, b, 1), (b, a, -1)):
            w = X.mesh.node_area()
            k = np.flatnonzero(w > 0)
            lo, hi = Y.part.mesh.bounds
            p = X.mesh.P[k]
            near = ((p > lo - reach) & (p < hi + reach)).all(1)
            k, p = k[near], p[near]
            if not len(k):
                continue
            # Chamfers of the mesh must not open or close a gap: use the node on the true surface.
            q, _ = X.part.field.closest(p)
            g = Y.part.field(q)
            ok = g < reach
            k, q, g = k[ok], q[ok], g[ok]
            if not len(k):
                continue
            c, f = Y.part.field.closest(q)
            n = q - c
            L = np.linalg.norm(n, axis=1)
            n = np.where(L[:, None] > 0.02, n / np.maximum(L, 1e-9)[:, None] * np.where(g < 0, -1, 1)[:, None], Y.part.mesh.face_normals[f])
            own = X.part.field.normal(q)
            face = (n * own).sum(1) < -0.5  # the two faces look at each other
            k, q, g, n, c = k[face], q[face], g[face], n[face], c[face]
            if len(k):
                rows.append((s, X, Y, k, w[k] / 2, g, n, on_skin(Y.mesh, c), q))
        self.rows, self.a, self.b, self.screws = rows, a, b, tie

    def tied(self, at):
        """A bond holds everywhere. A screw holds within 3 mm around it."""
        if isinstance(self.screws, bool):
            return np.full(len(at), self.screws)
        return np.min([f(at) for f in self.screws], 0) < 3

    def build(self, start, size):
        """Rows G with G u = change of each gap, plus gaps, areas and places."""
        R, C, V, gap, area, at, normal = [], [], [], [], [], [], []
        m = 0
        for s, X, Y, k, w, g, n, (tri, sh), q in self.rows:
            i = np.arange(len(k)) + m
            R += [np.repeat(i, 3), np.repeat(i, 18)]
            C += [(start[X] + k[:, None] * 3 + np.arange(3)).ravel(), (start[Y] + tri[:, :, None] * 3 + np.arange(3)).ravel()]
            V += [n.ravel(), -(sh[:, :, None] * n[:, None]).ravel()]
            gap.append(g)
            area.append(w)
            at.append(q)
            normal.append(n * s)
            m += len(k)
        if not m:
            return None
        return sp.csr_matrix((np.concatenate(V), (np.concatenate(R), np.concatenate(C))), (m, size)), np.concatenate(gap), np.concatenate(area), np.vstack(at), np.vstack(normal)


class Table:
    """The table under a body, as one more surface that only pushes. For parts that bend down to it."""

    screws = False

    def __init__(self, a, z, reach=20.0):
        w = a.mesh.node_area()
        down = a.part.field.normal(a.mesh.P)[:, 2] < -0.5
        self.a, self.z = a, z
        self.k = np.flatnonzero((w > 0) & down & (a.mesh.P[:, 2] < z + reach))
        self.w, self.b = w[self.k], SimpleNamespace(part=SimpleNamespace(id="table"))
        self.rows = len(self.k)

    def tied(self, at):
        return np.zeros(len(at), bool)

    def build(self, start, size):
        m = np.arange(len(self.k))
        P = self.a.mesh.P[self.k]
        return sp.csr_matrix((np.ones(len(m)), (m, start[self.a] + 3 * self.k + 2)), (len(m), size)), P[:, 2] - self.z, self.w, P, np.tile([0, 0, 1.0], (len(m), 1))


def on_skin(M, c):
    """Boundary triangle and quadratic weights for points on the surface."""
    cen = M.P[M.tri[:, :3]].mean(1)
    _, near = cKDTree(cen).query(c, k=min(12, len(cen)))
    near = near.reshape(len(c), -1)
    x = M.P[M.tri[near][:, :, :3]]
    e1, e2, r = x[:, :, 1] - x[:, :, 0], x[:, :, 2] - x[:, :, 0], c[:, None] - x[:, :, 0]
    a, b, d = (e1 * e1).sum(2), (e1 * e2).sum(2), (e2 * e2).sum(2)
    p, q = (r * e1).sum(2), (r * e2).sum(2)
    det = np.maximum(a * d - b * b, 1e-12)
    u, v = (d * p - b * q) / det, (a * q - b * p) / det
    L = np.maximum(np.stack([1 - u - v, u, v], 2), 0)
    L /= L.sum(2, keepdims=True)
    miss = np.linalg.norm((L[..., None] * x).sum(2) - c[:, None], axis=2)
    i = miss.argmin(1)
    L = L[np.arange(len(c)), i]
    tri = M.tri[near[np.arange(len(c)), i]]
    sh = np.concatenate([L * (2 * L - 1), 4 * L[:, [0, 1, 0]] * L[:, [1, 2, 2]]], 1)
    return tri, sh


class Scene:
    """Bodies, what holds them, and the contacts between them."""

    def __init__(self, bodies, reach=0.6, ties=None):
        self.bodies = bodies
        self.start, n = {}, 0
        for b in bodies:
            self.start[b] = n
            n += 3 * b.nodes
        self.size = n
        self.K = sp.block_diag([b.matrix() for b in bodies], format="csr")
        self.fixed = np.zeros(n, bool)
        self.pairs = []
        for i, a in enumerate(bodies):
            for b in bodies[i + 1 :]:
                if (a.part.mesh.bounds[0] - reach < b.part.mesh.bounds[1]).all() and (b.part.mesh.bounds[0] - reach < a.part.mesh.bounds[1]).all():
                    c = Contacts(a, b, reach, (ties or {}).get(frozenset((a.part.id, b.part.id)), False))
                    if c.rows:
                        self.pairs.append(c)
        self.guides, self.hands, self.base = [], [], None
        self.pressed = np.zeros((0, 3))

    def guide(self, body, nodes, force, k=20.0):
        """A hand that pulls also steers: weak springs (k N/mm in all) across the pull, so that a free joint cannot swing away."""
        d = np.asarray(force, float) / np.linalg.norm(force)
        q = np.asarray(nodes)
        self.hands.append((body, q, d, k))
        for a in range(3):
            for b in range(3):
                self.guides.append((self.start[body] + 3 * q + a, self.start[body] + 3 * q + b, np.full(len(q), k / len(q) * ((a == b) - d[a] * d[b]))))

    def hold(self, body, nodes):
        self.fixed[(self.start[body] + np.asarray(nodes)[:, None] * 3 + np.arange(3)).ravel()] = True

    def load(self, body, nodes, weight, force):
        f = np.zeros(self.size)
        w = np.asarray(weight) / np.sum(weight)
        for a in range(3):
            f[self.start[body] + np.asarray(nodes) * 3 + a] += w * force[a]
        return f

    def tethers(self, k):
        """Four weak springs on each piece that nothing holds, or the equations have no answer while it is out of contact."""
        out = np.zeros(self.size)
        for b in self.bodies:
            i, held, P = self.start[b], self.fixed[self.start[b] :: 3], b.mesh.P
            for q in b.pieces():
                h = P[q[held[q]]]
                if len(h) > 2 and np.linalg.matrix_rank(h - h.mean(0), tol=0.05) > 1:  # held along one line it still turns
                    continue
                x = P[q]
                a = np.linalg.norm(x - x.mean(0), axis=1).argmax()
                c = np.linalg.norm(x - x[a], axis=1).argmax()
                d = np.linalg.norm(np.cross(x - x[a], x[c] - x[a]), axis=1).argmax()
                e = abs((x - x[a]) @ np.cross(x[c] - x[a], x[d] - x[a])).argmax()
                for n in q[[a, c, d, e]]:
                    out[i + 3 * n : i + 3 * n + 3] = k
        return out

    def steer(self):
        """The guide springs as a few rows on the shift and turn of the guided nodes, so that a new pull keeps the factors."""
        rows, S = [], self.size
        for body, q, d, k in self.hands:
            x = body.mesh.P[q]
            c = x - x.mean(0)
            R = np.zeros((len(q), 3, 6))
            R[:, :, :3] = np.eye(3)
            for i in range(3):
                R[:, :, 3 + i] = np.cross(np.eye(3)[i], c)
            side = np.einsum("ij,njk->nik", np.eye(3) - np.outer(d, d), R).reshape(-1, 6)
            w, V = np.linalg.eigh(k / len(q) * side.T @ side)
            back = np.linalg.pinv(R.reshape(-1, 6))
            at = (self.start[body] + 3 * q[:, None] + np.arange(3)).ravel()
            for s, u in zip(w, V.T):
                if s > 1e-9 * w.max():
                    rows.append(sp.csr_matrix((np.sqrt(s) * (u @ back), (np.zeros(len(at), int), at)), (1, S)))
        return sp.vstack(rows).tocsr() if rows else sp.csr_matrix((0, S))

    def solve(self, f, most=60, wide=12000):
        """Linear elastic with one-sided contact. Contact only pushes: a bond between two materials is never assumed.
        The parts without contact are factorised once for all loads. The unknowns are then the pushes. With more than
        `wide` places the full equations are cheaper."""
        E, h = max(b.E for b in self.bodies), min(b.h for b in self.bodies)
        free = ~self.fixed
        if self.base is None:
            built = [(c, c.build(self.start, self.size)) for c in self.pairs]
            built = [(c, b) for c, b in built if b is not None]
            if not built:
                return self.newton(f, most)
            G = sp.vstack([b[0] for _, b in built]).tocsr()
            m = G.shape[0]
            if m > wide or np.concatenate([c.tied(b[3]) for c, b in built]).sum() > wide / 2:
                return self.newton(f, most)
            K = (self.K + sp.diags(self.tethers(1e-6 * E * h)))[free][:, free].tocsr()
            self.base = {"S": fe.Solver(K), "built": built, "G": G, "A": np.zeros((m, 0)), "col": np.full(m, -1)}
        B = self.base
        built, extra = B["built"], self.steer()
        m0 = B["G"].shape[0]
        m = m0 + extra.shape[0]
        G = sp.vstack([B["G"], extra]).tocsr()[:, free]
        gap = np.maximum(np.concatenate([b[1] for _, b in built]), 0)
        tie0 = np.concatenate([c.tied(b[3]) for c, b in built])
        area = np.concatenate([b[2] for _, b in built])
        tie = np.r_[tie0, np.ones(m - m0, bool)]
        kp = np.r_[5 * E / h * area, np.ones(m - m0)]
        g0 = np.r_[np.where(tie0, 0, gap), np.zeros(m - m0)]
        hand = G @ B["S"](G[m0:].T.toarray()) if m > m0 else np.zeros((m, 0))

        def learn(on):
            """Columns of G K^-1 G^T for places that push for the first time. They stay for the next load."""
            on = on[on < m0]
            on = on[B["col"][on] < 0]
            for new in np.array_split(on, max(1, -(-len(on) // 96))):
                if len(new):
                    B["col"][new] = np.arange(len(new)) + B["A"].shape[1]
                    B["A"] = np.hstack([B["A"], B["G"][:, free] @ B["S"](G[new].T.toarray())])

        def times(j, x):
            """The part of G K^-1 G^T for the places j, times x."""
            c = j[j < m0]
            return np.r_[B["A"][:, B["col"][c]] @ x[: len(c)], hand[c, :].T @ x[: len(c)]] + hand[:, j[len(c) :] - m0] @ x[len(c) :]

        def among(i):
            c = i[i < m0]
            return np.block([[B["A"][np.ix_(c, B["col"][c])], hand[c]], [hand[c].T, hand[m0:]]])

        x0 = B["S"](f[free])
        c0 = g0 + G @ x0
        y = np.zeros(m)  # the pushes, negative
        on, settled, steps = tie | np.r_[gap < gap.min() + 0.05, np.zeros(m - m0, bool)], False, 0
        off = lambda c, tol: np.linalg.norm(G.T @ (y - np.where(tie | (c < 0) & use, kp * c, 0))) < tol * max(np.linalg.norm(f), np.linalg.norm(G.T @ y))
        # While the parts still fly towards each other, many places seem to touch. A rough round with few of them, each
        # stiffer, finds the true contact first. The rounds after it use all places.
        every, stiff, use = max(1, m0 // 300) if (B["col"] < 0).any() else 1, kp, np.ones(m, bool)
        if every > 1:
            use[:m0] = np.arange(m0) % every == 0
            use |= tie
            kp = np.where(tie, kp, every * kp)
            on &= use
        for _ in range(8):
            j = np.flatnonzero(y)
            Ay = times(j, y[j])
            for step in range(most // 2):
                c = c0 - Ay
                if steps:
                    on = tie | (c < 0) & use
                if step and off(c, 1e-5):
                    break
                steps += 1
                i = np.flatnonzero(on)
                learn(i)
                goal = np.zeros(m)
                M = among(i)
                goal[i] = np.linalg.solve((M + M.T) / 2 + np.diag(1 / kp[i]), c0[i])
                dy = goal - y
                j = np.flatnonzero(dy)
                learn(j)
                Ady = times(j, dy[j])
                # The slope of the energy along this step, as in `newton`, written with the pushes.
                slope = lambda t: (y + t * dy) @ Ady + np.where(tie | (c - t * Ady < 0), kp * (c - t * Ady), 0) @ -Ady
                lo, hi = 0.0, 1.0
                while slope(hi) < 0 and hi < 64:
                    lo, hi = hi, 2 * hi
                for _ in range(50):
                    t = (lo + hi) / 2
                    lo, hi = (t, hi) if slope(t) < 0 else (lo, t)
                y, Ay = y + hi * dy, Ay + hi * Ady
            # The small equations are rounded. The full ones judge the pushes, and what they find goes into the next round.
            free_u = x0 - B["S"](G.T @ y)
            c = g0 + G @ free_u
            if every > 1:
                every, kp, use = 1, stiff, np.ones(m, bool)
                on, steps, y = tie | (c < 0), 0, np.zeros(m)
                continue
            settled = bool(off(c, 1e-4))
            if settled:
                break
            j = np.flatnonzero(y)
            c0 = c + times(j, y[j])
        u = np.zeros(self.size)
        u[free] = free_u
        on = tie | (c < 0)
        return u, {"steps": steps, "solves": B["A"].shape[1], "settled": settled, "contacts": self.pushes(built, np.where(on, kp * c, 0)[:m0], tie0)}

    def free(self):
        if self.base:
            self.base["S"].free()
            self.base = None

    def pushes(self, built, press, tie):
        """How much each pair pushes, and where."""
        press = np.maximum(-press, np.where(tie, -np.inf, 0))
        self.pressed = np.vstack([b[3] for _, b in built])[press > 0.02 * press.max()] if press.max() > 0 else np.zeros((0, 3))
        out, i = [], 0
        for c, b in built:
            k = slice(i, i + len(b[1]))
            i += len(b[1])
            out.append({"a": c.a.part.id, "b": c.b.part.id, "push_n": float(np.maximum(press[k], 0).sum()), "force_n": (b[4] * press[k][:, None]).sum(0), "at": b[3][press[k] > 0].mean(0) if (press[k] > 0).any() else None})
        return out

    def newton(self, f, most=60):
        """The same answer from the full equations: a new factorisation whenever the contact changes much."""
        free = ~self.fixed
        E = max(b.E for b in self.bodies)
        h = min(b.h for b in self.bodies)
        soft = sp.diags(self.tethers(1e-6 * E * h))
        built = [(c, c.build(self.start, self.size)) for c in self.pairs]
        built = [(c, b) for c, b in built if b is not None]
        K0 = self.K + soft
        if self.guides:
            i, j, x = (np.concatenate(y) for y in zip(*self.guides))
            K0 = (K0 + sp.csr_matrix((x, (i, j)), K0.shape)).tocsr()
        if not built:
            S = fe.Solver(K0[free][:, free])
            u = np.zeros(self.size)
            u[free] = S(f[free])
            S.free()
            return u, {"steps": 1, "settled": True, "contacts": []}
        G = sp.vstack([b[0] for _, b in built]).tocsr()
        gap = np.concatenate([b[1] for _, b in built])
        gap = np.maximum(gap, 0)  # an intended press is handled by the snap check
        area = np.concatenate([b[2] for _, b in built])
        tie = np.concatenate([c.tied(b[3]) for c, b in built])
        kp = 5 * E / h * area  # 1 MPa of pressure pushes the faces less than 1% of a cell into each other
        g0 = np.where(tie, 0, gap)
        # The energy of springs that only push is convex. Newton with an exact line search therefore always goes down.
        A0, G = K0[free][:, free], G[:, free]
        b, u = f[free], np.zeros(free.sum())
        on, S, settled, solves = tie | (gap < gap.min() + 0.05), None, False, 0
        for step in range(most):
            c = g0 + G @ u
            if step:
                on = tie | (c < 0)
            press = np.where(on, kp * c, 0)
            r = b - A0 @ u - G.T @ press
            Gn = sp.diags(np.sqrt(kp * on)) @ G
            A = lambda x, Gn=Gn: A0 @ x + Gn.T @ (Gn @ x)
            if step and np.linalg.norm(r) < 1e-4 * max(np.linalg.norm(b), np.linalg.norm(G.T @ press)):
                settled = True
                break
            d = None
            moved = (on != made).sum() if S is not None else 0
            if S is not None and moved < 0.04 * made.sum() + 10:  # the set changed at few places: the old factors still steer well
                d, its = conjugate(A, r, S)
                solves += its
            if d is None:
                if S is not None:
                    S.free()
                S, made = fe.Solver((A0 + Gn.T @ Gn).tocsr()), on
                d = S(r)
                solves += 1
            Gd, dKd, slope0 = G @ d, d @ (A0 @ d), (b - A0 @ u) @ d
            slope = lambda t, c=c, Gd=Gd, q=dKd, p=slope0: t * q - p + (np.where(tie | (c + t * Gd < 0), kp * (c + t * Gd), 0) @ Gd)
            lo, hi = 0.0, 1.0
            while slope(hi) < 0 and hi < 64:
                lo, hi = hi, 2 * hi
            for _ in range(40):
                t = (lo + hi) / 2
                lo, hi = (t, hi) if slope(t) < 0 else (lo, t)
            u = u + hi * d
            left = hi * (r @ d) / max(b @ u, 1e-12)  # energy won by this step
            if DEBUG:
                print("step", step, "left %.1e" % left, "changed", int(moved), "of", int(on.sum()), "u", abs(u).max(), flush=True)
            if step and left < 1e-4:
                settled = True
                break
        S.free()
        full = np.zeros(self.size)
        full[free] = u
        out = self.pushes(built, np.where(on, kp * (g0 + G @ u), 0), tie)
        u = full
        return u, {"steps": step + 1, "solves": solves, "settled": settled, "contacts": out}

    def of(self, body, u):
        return u[self.start[body] : self.start[body] + 3 * body.nodes]


def conjugate(A, r, S, tol=1e-8, most=25):
    """Conjugate gradients with the factors of a similar matrix. None when these factors no longer fit."""
    x, z = np.zeros_like(r), S(r)
    p, rz, r0 = z, r @ z, np.linalg.norm(r)
    r = r.copy()
    for i in range(most):
        Ap = A(p)
        a = rz / (p @ Ap)
        x += a * p
        r -= a * Ap
        if np.linalg.norm(r) < tol * r0:
            return x, i + 1
        z = S(r)
        rz, old = r @ z, rz
        p = z + rz / old * p
    return None, most


def green(mesh, u, q):
    H = np.einsum("eni,enj->eij", u.reshape(-1, 3)[mesh.T], mesh.dN[:, q])
    return np.eye(3) + H


def large(body, fixed, f, steps=8, neo=True, given=None, tol=1e-6):
    """Large deformation with a neo-Hookean material (or a linear law on Green strain) for one body. Newton steps.
    `given`: moved nodes as (dofs, values). Returns u and the reaction."""
    M, nu, E = body.mesh, body.nu, body.E
    mu, lam = E / 2 / (1 + nu), E * nu / (1 + nu) / (1 - 2 * nu)
    n = 3 * M.nodes
    u = np.zeros(n)
    held = fixed.copy()
    if given:
        held[given[0]] = True
    free = ~held
    d = fe.dofs(M)
    pairs = [(0, 0), (1, 1), (2, 2), (0, 1), (1, 2), (0, 2)]

    def assemble(u):
        Ke, Re = np.zeros((len(M.T), 30, 30)), np.zeros((len(M.T), 30))
        for q in range(4):
            F = green(M, u, q)
            C = np.einsum("eki,ekj->eij", F, F)
            dN = M.dN[:, q]
            w = M.vol / 4 * body.scale[:, q]
            if neo:
                J = np.linalg.det(F)
                if (J <= 0).any():
                    return None
                Ci, lj = np.linalg.inv(C), np.log(J)
                S = mu * (np.eye(3) - Ci) + (lam * lj)[:, None, None] * Ci
                D = np.zeros((len(M.T), 6, 6))
                m2 = 2 * (mu - lam * lj)
                for i, (a, b) in enumerate(pairs):
                    for j, (c, e) in enumerate(pairs):
                        D[:, i, j] = lam * Ci[:, a, b] * Ci[:, c, e] + m2 / 2 * (Ci[:, a, c] * Ci[:, b, e] + Ci[:, a, e] * Ci[:, b, c])
            else:
                g = (C - np.eye(3)) / 2
                D = np.broadcast_to(body.C, (len(M.T), 6, 6))
                s = np.stack([g[:, a, b] * (1 if a == b else 2) for a, b in pairs], 1) @ body.C
                S = tensor(s)
            B = np.zeros((len(M.T), 6, 30))
            for i, (a, b) in enumerate(pairs):
                t = np.einsum("en,ek->enk", dN[:, :, a], F[:, :, b])
                if a != b:
                    t = t + np.einsum("en,ek->enk", dN[:, :, b], F[:, :, a])
                B[:, i] = t.reshape(len(M.T), 30)
            sv = np.stack([S[:, a, b] for a, b in pairs], 1)
            Re += np.einsum("eji,ej->ei", B, sv) * w[:, None]
            Ke += np.einsum("eji,ejk,ekl->eil", B * w[:, None, None], D, B, optimize=True)
            geo = np.einsum("eni,eij,emj->enm", dN, S, dN, optimize=True) * w[:, None, None]
            for a in range(3):
                Ke[:, a::3, a::3] += geo
        r = np.zeros(n)
        np.add.at(r, d, Re)
        return fe.scatter(M, Ke), r

    size, t, dt, tries = np.abs(f).sum() + 1e-9, 0.0, 1.0 / steps, 0
    while t < 1 - 1e-9:
        dt = min(dt, 1 - t)
        x = u.copy()
        good = False
        for it in range(14):
            got = assemble(x)
            if got is None:
                break
            K, r = got
            res = f * (t + dt) - r
            scale = max(size * (t + dt), np.abs(r).sum(), 1e-9)
            step = np.zeros(n)
            if given and it == 0:
                step[given[0]] = given[1] * dt
                res = res - K @ step
            if np.abs(res[free]).sum() < tol * scale and it:
                good = True
                break
            A = K[free][:, free]
            p = fe.pypardiso.PyPardisoSolver(mtype=11)
            dx = p.solve(A.tocsr(), res[free])
            p.free_memory(everything=True)
            if DEBUG: print(t, dt, it, np.abs(res[free]).sum() / scale, np.abs(dx).max())
            if not np.isfinite(dx).all():
                break
            step[free] = dx
            x += step
        if good:
            u, t = x, t + dt
            dt *= 1.5
        else:
            dt /= 3
            tries += 1
            if tries > 8:
                return None, t
    return u, r
