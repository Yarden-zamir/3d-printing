"""Printed parts as elastic bodies: infill, layers, contact between parts, large deformation, and the safety factor."""

import numpy as np
import scipy.sparse as sp
from scipy.spatial import cKDTree

import fe
from common import BOOK, LAYER, LINE, WALLS

DEBUG = False
SKIN = WALLS * LINE
ROOF = 4 * LAYER


def infill_scale(rho, k="nominal"):
    c, n = BOOK["infill"][k]
    return min(1.0, c * rho**n) if rho < 0.99 else 1.0


class Body:
    """One part as a mesh with its stiffness. `move` shifts a free part, `up` is the print direction."""

    def __init__(self, part, h, e="nominal", up=None, infill=None, solid=False):
        self.part, self.h = part, h
        i = {"low": 0, "nominal": 1, "high": 2}[e]
        m = part.material
        self.E, self.Ez, self.nu = m.e_xy[i], (m.e_z or m.e_xy)[i], m.nu
        self.up = part.up if up is None else np.asarray(up, float)
        P, T = fe.stuff(part.field, part.mesh.bounds, h)
        self.mesh = M = fe.Mesh(P, T)
        self.volume_error = float(M.vol.sum() / part.mesh.volume - 1)
        rho = part.infill if infill is None else infill
        self.scale = np.ones((len(T), 4))
        self.weak = np.ones((len(T), 4))  # factor on the load index of the infill
        if rho < 0.99 and not solid:
            q = M.qp.reshape(-1, 3)
            d = -part.field(q)
            n = part.field.normal(q) @ self.up
            deep = d > np.where(abs(n) > 0.7, ROOF, SKIN)
            self.scale.ravel()[deep] = infill_scale(rho, e)
            self.weak.ravel()[deep] = infill_scale(rho, e) / rho ** BOOK["infill"]["strength_exponent"]
        self.C = fe.layered(self.E, self.Ez, self.nu, self.up)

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
        self.rows, self.a, self.b, self.tie = rows, a, b, tie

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

    def __init__(self, bodies, reach=0.6, ties=()):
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
                    c = Contacts(a, b, reach, frozenset((a.part.id, b.part.id)) in ties)
                    if c.rows:
                        self.pairs.append(c)
        self.tied_points = []

    def hold(self, body, nodes):
        self.fixed[(self.start[body] + np.asarray(nodes)[:, None] * 3 + np.arange(3)).ravel()] = True

    def load(self, body, nodes, weight, force):
        f = np.zeros(self.size)
        w = np.asarray(weight) / np.sum(weight)
        for a in range(3):
            f[self.start[body] + np.asarray(nodes) * 3 + a] += w * force[a]
        return f

    def solve(self, f, most=30):
        """Linear elastic with one-sided contact. Contact only pushes: a bond between two materials is never assumed."""
        free = ~self.fixed
        E = max(b.E for b in self.bodies)
        h = min(b.h for b in self.bodies)
        soft = sp.diags(np.full(self.size, 1e-7 * E * h))  # keeps a loose part from flying off
        built = [(c, c.build(self.start, self.size)) for c in self.pairs]
        built = [(c, b) for c, b in built if b is not None]
        K0 = self.K + soft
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
        tie = np.concatenate([np.full(len(b[1]), c.tie) for c, b in built])
        kp = 30 * E / h * area
        on = tie | (gap < gap.min() + 0.05)
        u = np.zeros(self.size)
        settled = False
        for step in range(most):
            Ga = G[on]
            A = K0 + Ga.T @ sp.diags(kp[on]) @ Ga
            S = fe.Solver(A[free][:, free])
            u = np.zeros(self.size)
            u[free] = S((f - Ga.T @ (kp[on] * np.where(tie[on], 0, gap[on])))[free])
            S.free()
            new = tie | (gap + G @ u < 0)
            change = (new != on).sum()
            if change <= max(1, 0.01 * on.sum()):
                settled = True
                break
            if step > 8:  # damp a set that jumps between two states
                new = np.where(np.random.default_rng(step).random(len(new)) < 0.5, new, on)
            on = new
        press = np.where(on, kp * -(np.where(tie, 0, gap) + G @ u), 0)
        out, i = [], 0
        for c, b in built:
            k = slice(i, i + len(b[1]))
            i += len(b[1])
            out.append({"a": c.a.part.id, "b": c.b.part.id, "push_n": float(np.maximum(press[k], 0).sum()), "force_n": (b[4] * press[k][:, None]).sum(0), "at": b[3][press[k] > 0].mean(0) if (press[k] > 0).any() else None})
        return u, {"steps": step + 1, "settled": settled, "contacts": out}

    def of(self, body, u):
        return u[self.start[body] : self.start[body] + 3 * body.nodes]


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
