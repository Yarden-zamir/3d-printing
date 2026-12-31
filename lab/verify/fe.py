"""Finite elements for printed parts: tetrahedra from the distance field, quadratic shape functions, direct solver.

The mesh is cut from a body-centred lattice where the distance field changes sign (isosurface stuffing). It takes any closed
STL, it cannot fail on a bad triangle, and a finer mesh is one number. Sharp edges become a chamfer of up to one cell."""

import hashlib
import os
import subprocess
import sys
import time
from importlib.metadata import files
from pathlib import Path

import numpy as np
import scipy.sparse as sp
from scipy.sparse.csgraph import connected_components

os.environ.setdefault("PYPARDISO_MKL_RT", str(next(f for f in files("mkl") if "mkl_rt" in f.name).locate().resolve()))
import pypardiso  # noqa: E402

EDGE = np.array([[0, 1], [1, 2], [0, 2], [0, 3], [1, 3], [2, 3]])


def lattice(lo, hi, h):
    """Body-centred cubic lattice: 12 equal tetrahedra per cell."""
    n = np.ceil((hi - lo) / h).astype(int) + 3
    lo = lo - h * (n - (hi - lo) / h) / 2
    i = np.stack(np.meshgrid(*[np.arange(k) for k in n], indexing="ij"), -1).reshape(-1, 3)
    corner = lo + i * h
    mid = corner + h / 2
    N = len(i)
    at = lambda j: (j[..., 0] * n[1] + j[..., 1]) * n[2] + j[..., 2]
    T = []
    for a in range(3):  # each pair of neighbouring centres and the four corners of the face between them
        b, c = (a + 1) % 3, (a + 2) % 3
        j = i[(i[:, a] < n[a] - 2) & (i[:, b] < n[b] - 1) & (i[:, c] < n[c] - 1)]
        s = np.zeros(3, int)
        s[a] = 1
        eb, ec = np.zeros(3, int), np.zeros(3, int)
        eb[b], ec[c] = 1, 1
        ring = [at(j + s), at(j + s + eb), at(j + s + eb + ec), at(j + s + ec)]
        for k in range(4):
            T.append(np.stack([at(j) + N, at(j + s) + N, ring[k], ring[(k + 1) % 4]], 1))
    return np.vstack([corner, mid]), np.vstack(T)


def stuff(field, bounds, h, warp=0.28):
    """Tetrahedra that fill field < 0. Points close to the surface move onto it first, so no thin slivers stay."""
    P, T = lattice(np.asarray(bounds[0], float), np.asarray(bounds[1], float), h)
    d = field(P)
    near = d[T]
    T = T[(near.min(1) < 0)]
    e = np.unique(np.sort(T[:, EDGE].reshape(-1, 2), 1), axis=0)
    e = e[(d[e[:, 0]] < 0) != (d[e[:, 1]] < 0)]
    cut = d[e[:, 0]] / (d[e[:, 0]] - d[e[:, 1]])
    for _ in range(4):  # false position on the true field: a wall may be thin
        x = P[e[:, 0]] + cut[:, None] * (P[e[:, 1]] - P[e[:, 0]])
        f = field(x)
        slope = np.where(abs(d[e[:, 1]] - d[e[:, 0]]) > 1e-9, d[e[:, 1]] - d[e[:, 0]], 1e-9)
        cut = np.clip(cut - f / slope, 0.0, 1.0)
    # Move lattice points.
    best = np.full(len(P), np.inf)
    where = np.full(len(P), -1)
    for side, t in ((0, cut), (1, 1 - cut)):
        o = np.lexsort((t, e[:, side]))
        i, first = np.unique(e[o, side], return_index=True)
        k = o[first]
        better = t[k] < np.minimum(best[i], warp)
        best[i[better]], where[i[better]] = t[k[better]], k[better]
    move = where >= 0
    k = where[move]
    P[move] = P[e[k, 0]] + cut[k][:, None] * (P[e[k, 1]] - P[e[k, 0]])
    d[move] = 0.0
    sign = np.where(d < 0, -1, np.where(d > 0, 1, 0))
    # New points on the edges that still change sign.
    live = (sign[e[:, 0]] * sign[e[:, 1]]) < 0
    c = e[live]
    t = np.clip(d[c[:, 0]] / (d[c[:, 0]] - d[c[:, 1]]), 0.05, 0.95)
    # `cut` belongs to the unmoved edge, so solve once more on the moved one.
    for _ in range(4):
        x = P[c[:, 0]] + t[:, None] * (P[c[:, 1]] - P[c[:, 0]])
        t = np.clip(t - field(x) / (d[c[:, 1]] - d[c[:, 0]]), 0.05, 0.95)
    new = P[c[:, 0]] + t[:, None] * (P[c[:, 1]] - P[c[:, 0]])
    ids = sp.coo_matrix((np.arange(1, len(c) + 1) + 0, (c[:, 0], c[:, 1])), (len(P), len(P))).tocsr()
    base = len(P) - 1
    P = np.vstack([P, new])
    mid = lambda a, b: base + np.asarray(ids[np.minimum(a, b), np.maximum(a, b)]).ravel()
    s = sign[T]
    out = [T[(s <= 0).all(1) & (s < 0).any(1)]]
    T, s = T[(s > 0).any(1) & (s < 0).any(1)], s[(s > 0).any(1) & (s < 0).any(1)]
    order = np.argsort(s, axis=1, kind="stable")
    T, s = np.take_along_axis(T, order, 1), np.take_along_axis(s, order, 1)
    minus, plus = (s < 0).sum(1), (s > 0).sum(1)
    zero = 4 - minus - plus
    # An edge from a surface point to an outside point is cut at the surface point itself.
    for m in (1, 2, 3):
        for z in range(0, 4 - m):
            k = (minus == m) & (zero == z)
            if not k.any():
                continue
            t = T[k]
            q = 4 - m - z
            if m == 1:
                outs = [mid(t[:, 0], t[:, 1 + z + i]) for i in range(q)]
                out.append(np.stack([t[:, 0], *[t[:, 1 + i] for i in range(z)], *outs], 1))
            elif m == 2 and z == 1:
                out.append(split_pyramid(t[:, 2], t[:, 0], t[:, 1], mid(t[:, 1], t[:, 3]), mid(t[:, 0], t[:, 3])))
            elif m == 2 and z == 0:
                out.append(split_prism([t[:, 0], mid(t[:, 0], t[:, 2]), mid(t[:, 0], t[:, 3])], [t[:, 1], mid(t[:, 1], t[:, 2]), mid(t[:, 1], t[:, 3])]))
            elif m == 3:
                out.append(split_prism([t[:, 0], t[:, 1], t[:, 2]], [mid(t[:, i], t[:, 3]) for i in range(3)]))
    T = np.vstack(out)
    x = P[T]
    vol = np.einsum("ij,ij->i", np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]), x[:, 3] - x[:, 0]) / 6
    T[vol < 0] = T[vol < 0][:, [1, 0, 2, 3]]
    T = T[abs(vol) > 2e-4 * h**3]
    P, T = caps(P, T, field, h)
    T = T[whole(P, T)]
    u, inv = np.unique(T, return_inverse=True)
    return P[u], inv.reshape(-1, 4)


CACHE = Path(__file__).resolve().parents[2] / ".local" / "verify" / "tets"


def wild_job(job):
    """One part through fTetWild. Runs in its own process, so it takes plain arrays."""
    import pytetwild

    file, V, F, edge, eps, threads = job
    P, T = pytetwild.tetrahedralize(V, F, edge_length_fac=edge, epsilon=eps, optimize=True, quiet=True, num_threads=threads)[:2]
    P, T = np.asarray(P, float), np.asarray(T, int)
    x = P[T]
    vol = np.linalg.det(x[:, 1:] - x[:, :1]) / 6
    T[vol < 0] = T[vol < 0][:, [1, 0, 2, 3]]
    u, inv = np.unique(T[vol != 0], return_inverse=True)
    file.parent.mkdir(parents=True, exist_ok=True)
    part = file.with_suffix(f".{os.getpid()}.npz")
    np.savez(part, P=P[u], T=inv.reshape(-1, 4))
    os.replace(part, file)


def wild_plan(part, edge, wall, threads=4):
    m = part.solid.simplify(min(0.05 * wall, 0.25)).to_mesh()
    V, F = np.asarray(m.vert_properties[:, :3], float), np.asarray(m.tri_verts, int)
    size = np.linalg.norm(np.ptp(V, axis=0))
    key = hashlib.sha256(V.tobytes() + F.tobytes() + np.array([edge, wall, 4]).tobytes()).hexdigest()[:24]
    return CACHE / f"{key}.npz", V, F, min(edge / size, 0.2), min(0.06 * wall, 0.3) / size, threads


def wild(part, edge, wall):
    """Few, well fitting tetrahedra for thin walls (fTetWild). A quadratic element bends right with one layer in the wall."""
    job = wild_plan(part, edge, wall)
    if not job[0].exists():
        wild_job(job)
    z = np.load(job[0])
    return z["P"], z["T"]


def wild_ahead(jobs):
    """Mesh several parts at the same time, on the four processors of this run."""
    jobs = [j for j in {j[0]: j for j in jobs}.values() if not j[0].exists()]
    if len(jobs) < 2:
        return
    CACHE.mkdir(parents=True, exist_ok=True)
    todo, busy = [(*j[:-1], 1) for j in jobs], []
    while todo or busy:
        while todo and len(busy) < 4:
            file, V, F, edge, eps, _ = todo.pop()
            job = file.with_suffix(".job.npz")
            np.savez(job, to=str(file), V=V, F=F, edge=edge, eps=eps)
            busy.append((job, subprocess.Popen([sys.executable, __file__, str(job)])))
        for job, p in [x for x in busy if x[1].poll() is not None]:
            busy.remove((job, p))
            job.unlink(missing_ok=True)
            if p.returncode:
                raise RuntimeError("fTetWild could not mesh a part")
        time.sleep(0.05)


def whole(P, T):
    """Elements of the pieces that hang together by faces. Crumbs under 1% of the volume would float free."""
    f = np.sort(T[:, [[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]]].reshape(-1, 3), 1)
    key = (f[:, 0] * len(P) + f[:, 1]) * len(P) + f[:, 2]
    order = np.argsort(key, kind="stable")
    same = np.flatnonzero(key[order][1:] == key[order][:-1])
    a, b = order[same] // 4, order[same + 1] // 4
    lab = connected_components(sp.coo_matrix((np.ones(len(a)), (a, b)), (len(T),) * 2), directed=False)[1]
    x = P[T]
    size = np.bincount(lab, abs(np.linalg.det(x[:, 1:] - x[:, :1])))
    return size[lab] > 0.01 * size.sum()


def skin(T):
    """Boundary triangles, turned outward."""
    F = T[:, [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]]].reshape(-1, 3)
    _, first, count = np.unique(np.sort(F, 1), axis=0, return_index=True, return_counts=True)
    return F[first[count == 1]]


def caps(P, T, field, h):
    """Give convex edges and corners back: small tetrahedra from the chamfer up to the true edge."""
    F = skin(T)
    v = np.unique(F)
    n = np.zeros_like(P)
    n[v] = field.normal(P[v])
    E = np.sort(F[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), 1)
    u, inv = np.unique(E, axis=0, return_inverse=True)
    a, b = u.T
    na, nb = n[a], n[b]
    c = (na * nb).sum(1)
    mid = (P[a] + P[b]) / 2
    da, db = ((P[a] - mid) * na).sum(1), ((P[b] - mid) * nb).sum(1)
    det = np.maximum(1 - c**2, 1e-6)
    s = mid + ((da - c * db) / det)[:, None] * na + ((db - c * da) / det)[:, None] * nb  # nearest point on both planes
    ok = (c < 0.85) & (c > -0.95) & (((s - mid) * (na + nb)).sum(1) > 0.04 * h) & (np.linalg.norm(s - mid, axis=1) < 0.9 * h)
    ok[ok] = abs(field(s[ok])) < 0.03 * h
    if not ok.any():
        return P, T
    num = np.full(len(u), -1)
    num[ok] = len(P) + np.arange(ok.sum())
    P = np.vstack([P, s[ok]])
    m = num[inv.reshape(-1, 3)]
    k = (m >= 0).sum(1)
    new = []
    F1, m1 = F[k == 1], m[k == 1]
    r = (np.arange(3) + (m1 >= 0).argmax(1)[:, None]) % 3
    f = np.take_along_axis(F1, r, 1)
    new.append(np.hstack([f, m1.max(1)[:, None]]))
    F2, m2 = F[k == 2], m[k == 2]  # turn so that the free edge is the one from node 1 to node 2
    r = (np.arange(3) + (m2 < 0).argmax(1)[:, None] + 2) % 3
    f, g = np.take_along_axis(F2, r, 1), np.take_along_axis(m2, r, 1)
    new += [np.stack([f[:, 0], f[:, 1], f[:, 2], g[:, 2]], 1), np.stack([f[:, 0], f[:, 1], g[:, 2], g[:, 0]], 1)]
    F3, m3 = F[k == 3], m[k == 3]
    if len(F3):
        N, d = n[F3], (n[F3] * P[F3]).sum(2)
        mean = P[m3].mean(1)
        good = abs(np.linalg.det(N)) > 0.2
        top = mean.copy()
        top[good] = np.linalg.solve(N[good], d[good][..., None])[..., 0]
        top = np.where((np.linalg.norm(top - mean, axis=1) < h)[:, None], top, mean)
        t = len(P) + np.arange(len(F3))
        P = np.vstack([P, top])
        new += [np.hstack([F3, t[:, None]])] + [np.stack([F3[:, i], F3[:, (i + 1) % 3], m3[:, i], t], 1) for i in range(3)]
    new = np.vstack(new)
    x = P[new]
    vol = np.linalg.det(x[:, 1:] - x[:, :1]) / 6
    new[vol < 0] = new[vol < 0][:, [1, 0, 2, 3]]
    e2 = sum(((x[:, i] - x[:, j]) ** 2).sum(1) for i in range(4) for j in range(i)) / 6
    return P, np.vstack([T, new[6 * 2**0.5 * abs(vol) > 0.04 * e2**1.5]])  # a flat sliver adds nothing and spoils large deformation


def split_pyramid(top, a, b, c, d):
    """Pyramid on the four-sided face a b c d. The diagonal starts at the lowest number, so neighbours agree."""
    ac = np.minimum(a, c) < np.minimum(b, d)
    w = lambda x, y: np.where(ac, x, y)
    return np.vstack([np.stack([top, a, b, w(c, d)], 1), np.stack([top, w(a, b), c, d], 1)])


def split_prism(A, B):
    A, B = np.stack(A, 1), np.stack(B, 1)
    V = np.hstack([A, B])
    low = V.argmin(1)
    turn = low % 3
    r = (np.arange(3) + turn[:, None]) % 3
    up = (low >= 3)[:, None]
    A2, B2 = np.where(up, np.take_along_axis(B, r, 1), np.take_along_axis(A, r, 1)), np.where(up, np.take_along_axis(A, r, 1), np.take_along_axis(B, r, 1))
    a, b, c = A2.T
    d, e, f = B2.T  # a is the lowest: diagonals a-e and a-f, the third face b c f e by its lowest
    bf = np.minimum(b, f) < np.minimum(c, e)
    w = lambda x, y: np.where(bf, x, y)
    return np.vstack([np.stack([a, d, e, f], 1), np.stack([a, b, c, w(f, e)], 1), np.stack([a, w(b, c), e, f], 1)])


class Mesh:
    """Quadratic tetrahedra: 4 corners and 6 edge middles, 4 integration points."""

    def __init__(self, P, T):
        e = np.sort(T[:, EDGE].reshape(-1, 2), 1)
        u, inv = np.unique(e, axis=0, return_inverse=True)
        self.P = np.vstack([P, P[u].mean(1)])
        self.T = np.hstack([T, len(P) + inv.reshape(-1, 6)])
        self.corners = len(P)
        x = P[T]
        J = (x[:, 1:] - x[:, :1]).transpose(0, 2, 1)
        self.vol = np.linalg.det(J) / 6
        G = np.linalg.inv(J)
        self.g = np.concatenate([-G.sum(1)[:, None], G], 1)  # gradient of the 4 corner coordinates
        a, b = 0.58541019662496852, 0.13819660112501048
        self.L = np.full((4, 4), b) + np.eye(4) * (a - b)
        self.dN = np.stack([self.gradient(L) for L in self.L], 1)  # element, point, node, axis
        self.qp = np.einsum("qi,eia->eqa", self.L, x)
        f = np.sort(T[:, [[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]]].reshape(-1, 3), 1)
        _, first, count = np.unique(f, axis=0, return_index=True, return_counts=True)
        k = first[count == 1]
        el, side = k // 4, k % 4
        c = np.array([[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]])[side]
        tri = np.take_along_axis(T[el], c, 1)
        mids = {frozenset(q): 4 + i for i, q in enumerate(EDGE.tolist())}
        m = np.array([[mids[frozenset((a_, b_))] for a_, b_ in ((q[0], q[1]), (q[1], q[2]), (q[0], q[2]))] for q in ([1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1])])[side]
        self.tri = np.hstack([tri, np.take_along_axis(self.T[el], m, 1)])
        self.tri_el = el
        p = P[tri]
        n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
        self.tri_area = np.linalg.norm(n, axis=1) / 2
        self.tri_normal = n / np.maximum(2 * self.tri_area, 1e-30)[:, None]

    def gradient(self, L):
        g = self.g
        d = [g[:, i] * (4 * L[i] - 1) for i in range(4)] + [4 * (g[:, i] * L[j] + g[:, j] * L[i]) for i, j in EDGE]
        return np.stack(d, 1)

    @property
    def nodes(self):
        return len(self.P)

    def node_area(self):
        """Surface area that belongs to each surface node. For a flat quadratic face the load sits on the edge middles."""
        a = np.zeros(self.nodes)
        np.add.at(a, self.tri[:, 3:], self.tri_area[:, None] / 3)
        return a


def bmatrix(dN):
    B = np.zeros((*dN.shape[:-2], 6, 3 * dN.shape[-2]))
    x, y, z = dN[..., 0], dN[..., 1], dN[..., 2]
    B[..., 0, 0::3], B[..., 1, 1::3], B[..., 2, 2::3] = x, y, z
    B[..., 3, 0::3], B[..., 3, 1::3] = y, x
    B[..., 4, 1::3], B[..., 4, 2::3] = z, y
    B[..., 5, 0::3], B[..., 5, 2::3] = z, x
    return B


def layered(E, Ez, nu, up):
    """Stiffness (6x6) of a print: E along the layers, Ez across them. Shear across the layers follows the softer one."""
    S = np.zeros((6, 6))
    n = nu * Ez / E
    S[:3, :3] = [[1 / E, -nu / E, -n / Ez], [-nu / E, 1 / E, -n / Ez], [-n / Ez, -n / Ez, 1 / Ez]]
    S[3, 3] = 2 * (1 + nu) / E
    S[4, 4] = S[5, 5] = (1 + nu) * (1 / E + 1 / Ez)
    C = np.linalg.inv(S)
    return rotate(C, frame(up))


def frame(up):
    """Rows: two directions along the layers, then the one across."""
    up = np.asarray(up, float) / np.linalg.norm(up)
    a = np.cross(up, [1, 0, 0] if abs(up[0]) < 0.9 else [0, 1, 0])
    a /= np.linalg.norm(a)
    return np.array([a, np.cross(up, a), up])


def rotate(C, R):
    """C in the print frame to C in the space frame."""
    pair = [(0, 0), (1, 1), (2, 2), (0, 1), (1, 2), (0, 2)]
    M = np.zeros((6, 6))  # strain (engineering shear) in the print frame from strain in space
    for i, (a, b) in enumerate(pair):
        for j, (c, d) in enumerate(pair):
            M[i, j] = R[a, c] * R[b, d] if c == d else (R[a, c] * R[b, d] + R[a, d] * R[b, c]) / 2
        if a != b:
            M[i] = [2 * R[a, 0] * R[b, 0], 2 * R[a, 1] * R[b, 1], 2 * R[a, 2] * R[b, 2], *[R[a, c] * R[b, d] + R[a, d] * R[b, c] for c, d in pair[3:]]]
    return M.T @ C @ M


def stiffness(mesh, C, scale):
    """C: 6x6. `scale`: element x point factor, for the infill."""
    n = len(mesh.T)
    Ke = np.zeros((n, 30, 30))
    for q in range(4):
        B = bmatrix(mesh.dN[:, q])
        w = mesh.vol / 4 * scale[:, q]
        Ke += np.einsum("eji,ejk->eik", B * w[:, None, None], np.einsum("ij,ejk->eik", C, B), optimize=True)
    return scatter(mesh, Ke)


def dofs(mesh):
    return (mesh.T[:, :, None] * 3 + np.arange(3)).reshape(len(mesh.T), -1)


def scatter(mesh, Ke):
    d = dofs(mesh)
    m = d.shape[1]
    return sp.coo_matrix((Ke.ravel(), (np.repeat(d, m, 1).ravel(), np.tile(d, (1, m)).ravel())), (3 * mesh.nodes,) * 2).tocsr()


class Solver:
    """Direct solver for a symmetric positive matrix. One factorisation serves many loads."""

    def __init__(self, K):
        self.p = pypardiso.PyPardisoSolver(mtype=2)
        self.p.set_iparm(1, 1)
        self.p.set_iparm(2, 3)
        self.K = sp.triu(K, format="csr")
        self.K.sort_indices()
        self.p.factorize(self.K)

    def __call__(self, b):
        b = np.asfortranarray(b)
        return np.asarray(self.p.solve(self.K, b)).reshape(b.shape)

    def free(self):
        self.p.free_memory(everything=True)


def answers(K, rows):
    """How each of these rows moves for a unit push on each of them. One factorisation gives the stiffness that the rest of
    the part leaves between them (Schur complement), and its inverse is the answer. Solving push by push takes gigabytes."""
    A = sp.triu(K, format="csr")
    A.sort_indices()
    n, m = A.shape[0], len(rows)
    p = pypardiso.PyPardisoSolver(mtype=2)
    for i, x in ((1, 1), (2, 3), (36, 1)):
        p.set_iparm(i, x)
    p.perm = np.zeros(n, np.int32)
    p.perm[rows] = 1
    p.set_phase(12)
    out = p._call_pardiso(A, np.zeros((n, -(-m * m // n)), order="F")).ravel(order="F")[: m * m].reshape(m, m)
    p.free_memory(everything=True)
    S = np.triu(out) if np.abs(np.triu(out, 1)).sum() >= np.abs(np.tril(out, -1)).sum() else np.tril(out).T
    S = S + np.triu(S, 1).T
    order = np.argsort(rows)  # Pardiso keeps the order of the matrix
    C = np.empty((m, m))
    C[np.ix_(order, order)] = np.linalg.inv(S)
    return C


def stress(mesh, C, u):
    """Stress of the solid material at the integration points: xx yy zz xy yz xz."""
    U = u.reshape(-1, 3)[mesh.T].reshape(len(mesh.T), -1)
    return np.stack([np.einsum("ij,ejk,ek->ei", C, bmatrix(mesh.dN[:, q]), U, optimize=True) for q in range(4)], 1)


if __name__ == "__main__":  # one meshing job, started by wild_ahead
    z = np.load(sys.argv[1])
    wild_job((Path(str(z["to"])), z["V"], z["F"], float(z["edge"]), float(z["eps"]), 1))
