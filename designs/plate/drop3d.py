"""The plate falls on a hard floor, in full 3D and in time.

  node lab/slots.mjs uv run --project lab/verify python designs/plate/drop3d.py <floor,wall,crown,rim> <tilt> [height m] [--slap] [--fine 1.2] [--ms 6] [--young 2900]

tilt: 0 lands on its foot, 90 on its edge, 180 on its rim. --slap: one edge already lies on the floor and the rest comes
down after it, at 1.6 times the speed on the far side. The floor is rigid and nothing is lost in it, so this is a stone
floor. Linear: it ignores that a strongly bent plate gets stiffer. Prints the highest pull along and across the layers."""
import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
import scipy.sparse as sp
from scipy.spatial import Delaunay, cKDTree

HERE = Path(__file__).parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "lab/verify")]
import fe  # noqa: E402
from plate import profile  # noqa: E402

p = argparse.ArgumentParser()
p.add_argument("sizes", type=lambda t: [float(x) for x in t.split(",")])
p.add_argument("tilt", type=float)
p.add_argument("height", type=float, nargs="?", default=3.0)
p.add_argument("--slap", action="store_true")
p.add_argument("--fine", type=float, default=1)
p.add_argument("--ms", type=float, default=7)
p.add_argument("--dt", type=float, default=0.015)
p.add_argument("--young", type=float, default=2900)
p.add_argument("--ball", type=float, default=1.0)
a = p.parse_args()
began = time.time()
E, EZ, NU, RHO = a.young, a.young * 0.86, 0.35, 1.24e-9  # N, mm, s, t
k = a.fine  # 1.3: a third more points along, around and, with the layers, across
low, up = profile(*a.sizes, n=tuple(round(x * k) for x in (13, 8, 6, 3)))
rings, around, layers = len(low), round(96 * k), 3 if k > 1.15 else 2

# Half of the plate: every fall here is the same on both sides of y = 0.
# A flat half disc of triangles, then every point of it gets its place between the lower and the upper outline.
disc, ring = [[0.0, 0.0]], [0]
for i in range(1, rings):
    n = min(around, 6 * i) // 2
    t = np.arange(n + 1) / n
    for q in np.pi * t - 0.35 * np.sin(2 * np.pi * t):  # three times closer together where it hits, on both ends
        disc.append([i * np.cos(q), i * np.sin(q) if 0 < q < 3.14159 else 0.0])
        ring.append(i)
disc, ring = np.array(disc), np.array(ring)
tri = Delaunay(disc + 1e-7 * np.random.default_rng(1).normal(size=disc.shape)).simplices
d = disc[tri]
e, f = d[:, 1] - d[:, 0], d[:, 2] - d[:, 0]
size = e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]
tri = tri[abs(size) > 1e-3]
far = np.maximum(np.hypot(*disc.T), 1e-9)
way = disc / far[:, None]
P = []
for j in range(layers + 1):
    rz = low[ring] + (up - low)[ring] * j / layers
    P.append(np.column_stack([way * rz[:, :1], rz[:, 1]]))
P, m = np.vstack(P), len(disc)
T = []
for j in range(layers):
    t = np.sort(tri, 1)
    A, B = t + j * m, t + (j + 1) * m
    T += [np.column_stack(c) for c in ([A[:, 0], A[:, 1], A[:, 2], B[:, 2]], [A[:, 0], A[:, 1], B[:, 1], B[:, 2]], [A[:, 0], B[:, 0], B[:, 1], B[:, 2]])]
T = np.vstack(T)
v = np.einsum("ij,ij->i", np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), P[T[:, 3]] - P[T[:, 0]])
T[v < 0] = T[v < 0][:, [0, 2, 1, 3]]
assert abs(v).min() > 1e-4, "flat element"
mesh = fe.Mesh(P, T)
C = fe.layered(E, EZ, NU, [0, 0, 1])
K = fe.stiffness(mesh, C, np.ones((len(T), 4)))

# Mass that fits the same elements, from a rule that is exact for it.
g1, w1 = np.polynomial.legendre.leggauss(4)
g1, w1 = (g1 + 1) / 2, w1 / 2
Me = np.zeros((10, 10))
for x, wx in zip(g1, w1):
    for y, wy in zip(g1, w1):
        for z, wz in zip(g1, w1):
            L = [x, (1 - x) * y, (1 - x) * (1 - y) * z]
            L = [*L, 1 - sum(L)]
            s = np.array([l * (2 * l - 1) for l in L] + [4 * L[i] * L[j] for i, j in fe.EDGE])
            Me += 6 * wx * wy * wz * (1 - x) ** 2 * (1 - y) * np.outer(s, s)
big = np.kron(Me, np.eye(3))
M = fe.scatter(mesh, RHO * mesh.vol[:, None, None] * big)
mass = float(RHO * mesh.vol.sum())
# The cut stays in its plane.
free_dof = np.ones(3 * mesh.nodes)
free_dof[3 * np.flatnonzero(abs(mesh.P[:, 1]) < 1e-6) + 1] = 0
Z, shut = sp.diags(free_dof), sp.diags(1 - free_dof)
M = (Z @ M @ Z + shut * M.diagonal().mean()).tocsr()
K = (Z @ K @ Z + shut * K.diagonal().mean()).tocsr()

# The plate keeps its frame; the floor is tilted instead. n points up, out of the floor.
q = np.radians(a.tilt)
n = np.array([np.sin(q), 0, np.cos(q)])
if a.slap:
    n = np.array([np.sin(np.radians(0.5)), 0, np.cos(np.radians(0.5))]) * (1 if a.tilt < 90 else -1)
speed = (2 * 9810 * a.height * 1000) ** 0.5  # mm/s
X = mesh.P
high = X @ n
skin = mesh.node_area() > 0
skin[np.unique(mesh.tri[:, :3])] = True
gap = high - high[skin].min()
vel = np.tile(-n * speed, (len(X), 1))
if a.slap:
    side = np.array([n[2], 0, -n[0]])
    s = X @ side
    s0 = s[skin & (gap < 0.05)].mean()
    vel = -np.outer(abs(s - s0) / (s.max() - s.min()) * 1.6 * speed, n)
reach = 3 + 1.15 * speed * (1.6 if a.slap or a.tilt % 180 < 12 or a.tilt % 180 > 168 else 1) * a.ms / 1000
near = np.flatnonzero(skin & (gap < reach))
# All of them: with only some, the floor pushes in spikes, and these look like tension between the layers.
if a.slap or min(a.tilt, 180 - a.tilt) < 20:
    near = near[near >= mesh.corners]  # a flat side pushes at the middles of the edges

h = a.dt / 1000
# The push of the floor is taken as it is at the end of each step, apart from the elastic forces (Kane and others, 2000).
# So a contact can take energy away but never add any. gamma above 0.5 damps a little what the mesh cannot follow.
gamma = 0.55
beta = (0.5 + gamma) ** 2 / 4
solve = fe.Solver(M / (beta * h * h) + K)
slow = fe.Solver(M)
touch = lambda u: u.reshape(-1, 3)[near] @ n


def push(lam):
    f = np.zeros((len(X), 3))
    f[near] = lam[:, None] * n
    return f.ravel()


W = np.zeros((len(near), len(near)))
for c in range(0, len(near), 100):
    R = np.zeros((3 * len(X), min(100, len(near) - c)))
    for k in range(R.shape[1]):
        R[3 * near[c + k] : 3 * near[c + k] + 3, k] = n
    W[:, c : c + R.shape[1]] = np.einsum("nac,a->nc", solve(R).reshape(len(X), 3, -1)[near], n) / (2 * beta)
W = (W + W.T) / 2
diag = np.diag(W).copy()

# Stress at the integration points, as one sparse matrix.
dof = fe.dofs(mesh)
rows, cols, vals = [], [], []
for g in range(4):
    S = np.einsum("ij,ejk->eik", C, fe.bmatrix(mesh.dN[:, g]), optimize=True)
    r = (np.arange(len(T)) * 24 + g * 6)[:, None, None] + np.arange(6)[None, :, None]
    rows.append(np.broadcast_to(r, S.shape).ravel())
    cols.append(np.broadcast_to(dof[:, None, :], S.shape).ravel())
    vals.append(S.ravel())
Sig = sp.csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), (24 * len(T), 3 * len(X)))
qp = mesh.qp.reshape(-1, 3)
# A peak at the contact grows with every finer mesh and says nothing. A crack needs stress over a length, (K / strength)^2 / pi,
# 1 to 2 mm in printed PLA. So each number is the mean over a ball of 1 mm, in the plate and in its mirror image.
both = np.vstack([qp, qp * [1, -1, 1]])
weight = np.repeat(mesh.vol, 4)
ball = cKDTree(both).query_ball_point(qp, a.ball, workers=4)
i = np.repeat(np.arange(len(qp)), [len(b) for b in ball])
j = np.concatenate([np.asarray(b) for b in ball])
mirror = np.where(j >= len(qp), -1.0, 1.0)
j = j % len(qp)
Mean = [sp.csr_matrix((weight[j] * f, (i, j)), (len(qp),) * 2) for f in (1, mirror)]
whole = np.asarray(Mean[0].sum(1)).ravel()


def press(free, was):
    """Forces that keep the nodes out of the floor: no pull, and none where there is a gap."""
    lam = was.copy()
    r = free + W @ lam
    on = (lam > 0) | (r < 0)
    for _ in range(60):
        lam[:] = 0
        i = np.flatnonzero(on)
        if len(i):
            lam[i] = np.linalg.solve(W[np.ix_(i, i)] + np.diag(diag[i] * 1e-6), -free[i])
        r = free + W @ lam
        new = (on & (lam > 0)) | (~on & (r < -1e-9))
        if (new == on).all():
            return lam
        on = new
    return np.maximum(lam, 0)


u, vu, acc, lam = np.zeros(3 * len(X)), free_dof * vel.ravel(), np.zeros(3 * len(X)), np.zeros(len(near))
best = {"along": (0, 0, None), "across": (0, 0, None)}
top, peak, hits, start = 0, 0, [], 0.5 * vu @ (M @ vu)
for step in range(1, round(a.ms / a.dt) + 1):
    guess = u + h * vu + h * h * (0.5 - beta) * acc
    free = solve(M @ guess / (beta * h * h))
    lam = press(gap[near] + touch(free), lam)
    if lam.any():
        f = push(lam)
        new, c = free + solve(f) / (2 * beta), slow(f)
    else:
        new, c = free, 0
    acc_new = (new - guess - h * h / 2 * c) / (beta * h * h)
    vu = vu + h * ((1 - gamma) * acc + gamma * acc_new + c)
    u, acc = new, acc_new
    force = lam.sum()
    peak = max(peak, force)
    if step % 3:
        continue
    s = (Sig @ u).reshape(-1, 6)
    flip = Mean[1] @ s[:, 3:5]  # xy and yz change sign in the mirror
    s = Mean[0] @ s
    s[:, 3:5] = flip
    s /= whole[:, None]
    xx, yy, zz, xy, yz, xz = s.T
    along = (xx + yy) / 2 + np.hypot((xx - yy) / 2, xy)
    across = np.maximum(zz, 0) / 2 + np.sqrt((zz / 2) ** 2 + yz**2 + xz**2)
    across[zz < 0] = 0  # pressed together, layers do not open
    for name, value in (("along", along), ("across", across)):
        worst = value.max()
        if worst > best[name][0]:
            best[name] = (float(worst), step * a.dt, qp[value.argmax()].round(1).tolist())
if not a.slap:
    assert abs(start / (mass * 9810 * a.height * 1000) - 1) < 0.01, "the energy is not that of the fall"
end = 0.5 * vu @ (M @ vu) + 0.5 * u @ (K @ u)
assert end < 1.02 * start, f"energy came from nowhere: {end / start:.2f}"
print(json.dumps(dict(sizes=a.sizes, tilt=a.tilt, slap=a.slap, fine=a.fine, dt=a.dt, young=a.young, height_m=a.height, grams=round(mass * 2e6, 1), joule=round(start / 500, 2), energy_left=round(float(end / start), 3),
                      force_n=round(float(2 * peak)), along=round(best["along"][0], 1), along_ms=best["along"][1], along_at=best["along"][2], across=round(best["across"][0], 1), across_ms=best["across"][1], across_at=best["across"][2], nodes=len(X), contacts=len(near), seconds=round(time.time() - began))), flush=True)
