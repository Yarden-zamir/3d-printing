"""Bend every hinge of out/real through its range and measure the least distance and any overlap.
uv run --no-project --python 3.13 --with numpy --with scipy --with scikit-image --with trimesh --with manifold3d --with rtree --with fast-simplification designs/poppy/gaps.py"""
import sys, json
from concurrent.futures import ThreadPoolExecutor
import numpy as np, trimesh, manifold3d as mf
from scipy.spatial import cKDTree
import real as r
L = {}; WHERE = {}
class Part:                                    # a closed solid, and its skin as points with normals
    def __init__(s, m, p, n, t, R=None, o=0, d=0): s.m, s.p, s.n, s.t, s.R, s.o, s.d = m, p, n, t, R, o, d
    def turn(s, c, ax, deg): R = trimesh.transformations.rotation_matrix(np.radians(deg), ax, c); return Part(s.m.transform(R[:3]), s.p @ R[:3, :3].T + R[:3, 3], s.n @ R[:3, :3].T, s.t, R[:3, :3], np.array(c, float), 0)
def solid(n):
    if n not in L:
        t = trimesh.load(r.OUT / f'{n}.stl'); t.merge_vertices(); q = t.simplify_quadric_decimation(face_count=max(6000, len(t.faces) // 5)) if len(t.faces) > 9000 else t
        full = mf.Manifold(mf.Mesh(t.vertices.astype(np.float32), t.faces.astype(np.uint32)))
        L[n] = Part(mf.Manifold(mf.Mesh(q.vertices.astype(np.float32), q.faces.astype(np.uint32))), t.vertices, t.vertex_normals, (t.vertices, t.faces)); L[n].full = full      # every facet, for small things such as the ridge
    return L[n]
def exact(a, b, at, guess):                     # the quick way reads low at sharp corners: measure tight places on the faces
    if not .02 < guess < .44: return guess
    def near(q): v, f = q.t; v = (v - q.o) @ q.R.T + q.o + q.d if q.R is not None else v; t = v[f]; return t[np.linalg.norm(t.mean(1) - at, axis=1) < 2.5]
    A, B = near(a), near(b); u = np.random.default_rng(1).dirichlet((1, 1, 1), (len(B), 12)); P_ = np.einsum('ijk,ikl->ijl', u, B).reshape(-1, 3); return float(trimesh.proximity.closest_point(trimesh.Trimesh(A.reshape(-1, 3), np.arange(len(A) * 3).reshape(-1, 3), process=False), P_)[1].min()) if len(A) and len(B) else guess
def turn(m, c, ax, deg): return m.turn(c, ax, deg)
def row(a, b):
    o = (a.m ^ b.m).volume(); lo, hi = a.p.min(0) - 2, a.p.max(0) + 2; k = np.all((b.p > lo) & (b.p < hi), 1)
    if not k.any(): return 2., o
    d, i = cKDTree(a.p).query(b.p[k], distance_upper_bound=2.); g = np.isfinite(d)
    if not g.any(): return 2., o
    v = b.p[k][g] - a.p[i[g]]; n = np.abs((v * a.n[i[g]]).sum(1)); side = np.sqrt(np.maximum(d[g] ** 2 - n ** 2, 0)); e = np.where(side < .3, n, d[g]); m = e.argmin(); WHERE[id(b)] = b.p[k][g][m].round(1).tolist(); return exact(a, b, b.p[k][g][m], float(e.min())), o      # to the face of the nearest point, not to the point
group = lambda i: ['head', 'gill-L', 'gill-R'] if i == 0 else [f'link-{i}'] + ([f'crest-{i - 2}'] if 2 <= i <= 6 else ['fan'] if i == 7 else [])
def jobs():
    for i in range(7):
        for d in (0, -r.BACK, -3, 10, 20, 30, 36, r.DOWN): yield f'spine {i} {d:+d}', [solid(n) for n in group(i)], [turn(solid(n), (r.PX[i], 0, r.PZ[i]), (0, 1, 0), d) for n in group(i + 1)]
    for j, a in enumerate(r.ARMS):
        for d in (0, -4, 15, 30, 45, 60, 75, 90, 104): yield f'arm {j} {d:+d}', [solid(f"link-{a['link']}"), *([solid('head'), solid('gill-L')] if j == 0 else []), solid(f"link-{a['link'] + 1}")], [turn(solid(f'{n}-{j}-L'), (a['x'], r.AY, r.AZ), (-1, 0, 0), d) for n in ('arm', 'hand', 'pin')]
    still = {'head': ['gill-L', 'vein-L', 'eye-L', 'mouth'], 'gill-L': ['vein-L'], 'link-7': ['fan'], **{f'link-{k + 2}': [f'crest-{k}'] for k in range(5)}, 'arm-0-L': ['hand-0-L', 'pin-0-L'], 'hand-0-L': ['pin-0-L'], 'arm-1-L': ['hand-1-L', 'pin-1-L'], 'hand-1-L': ['pin-1-L']}
    for a, bs in still.items():
        for b in bs: yield f'seat {a} {b}', [solid(a)], [solid(b)]
if __name__ == '__main__':
    for n in {*json.loads((r.OUT / 'model.json').read_text())}: solid(n)
    def one(j):
        q = [(*row(a, b), WHERE.get(id(b))) for a in j[1] for b in j[2]]; m = min(q, key=lambda e: e[0] - 9 * (e[1] > 1e-3)); return j[0], m[0], sum(e[1] for e in q), f"{m[2]} pair {q.index(m)}"
    with ThreadPoolExecutor(8) as ex: rows = list(ex.map(one, jobs()))
    # expected: the back flames jam at their front end, veins are printed into the gill, and the hand has a thin skin under the pin that is cut by hand
    for n, g, o, w in rows: print(f"{'BAD ' if (o > 1e-3 and not ('gill-L vein' in n or ('crest' in n and o < 3) or ('hand' in n and 'pin' in n and 'arm' not in n))) or (g < .42 and 'seat' not in n) else '    '}{n:26} gap {g:.3f}  overlap {o:.3f}  {w}")
