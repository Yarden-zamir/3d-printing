"""Does each face assemble? sh run.sh variants_check.py [letters]. Lengths in mm; 'press' is how far a part has to squeeze."""
import sys, json, numpy as np, trimesh, variants as v, model as m
from concurrent.futures import ProcessPoolExecutor
D = v.OUT / 'parts'; L = lambda n: trimesh.load(D / f'{n}.stl')
def pts(t, n=6000): return np.r_[np.asarray(t.vertices)[::max(1, len(t.vertices) // n)], trimesh.sample.sample_surface(t, n, seed=1)[0]]
def deep(p): d = v.head(p[:, 0], p[:, 1], p[:, 2]); return round(float(max(0, -d.min())), 2)
def one(k):
    v.use(k); R = {}; T = {n: L(f'{k}-{n}') for n in ('head', 'eyes', 'gills', 'cores') if (D / f'{k}-{n}.stl').exists()}
    R['closed'] = all(t.is_watertight and t.is_winding_consistent for t in T.values())
    eyes = pts(T['eyes']); R['press_seated'] = {n: deep(pts(t)) for n, t in T.items() if n != 'head'}
    up = eyes[(eyes[:, 1] > 0) & (eyes[:, 2] > 3.2)]; n = v.EYE['n']; path = []
    for dz in np.arange(-14, .1, 1.): path.append(min((deep(up + np.r_[-n * f, dz]), round(float(f), 1)) for f in np.arange(0, 6.1, .5)))
    R['eyes_in'] = dict(squeeze=max(q[0] for q in path[:-1]), arms_bend=max(q[1] for q in path))
    for n in ('gills', 'cores'):
        if n in T: p = pts(T[n]); R[n + '_in'] = max(deep(p - v.s_ * f) for f in np.arange(1, 24, 1.))
    X, Y, Z = np.meshgrid(np.arange(0, 36, .4), np.arange(0, 22, .4), np.arange(.2, 24, .4), indexing='ij'); room = v.fork_room(X, Y, Z); sl = v.slot(X, Y, Z); sk = v.shell(X, Y, Z); cv = m.cavity(X, Y, Z, m.JX[0], m.JOINTS[0]); u, w = v.eye_uv(X, Y)
    nub = v.nub(X, Y, Z, .6); arm = (room < 0) & (nub > 0); R['wall_eye_room'] = round(float(-sk[arm].max()), 2); R['slot_to_joint'] = round(float(cv[(sl < 0) & (sk < 0)].min()), 2)
    R['eye_room_to_slot'] = round(float(sl[(room < 0) & (Z > 3.4)].min()), 2)
    a, b = np.meshgrid(np.arange(0, 26, .2), np.arange(0, 32, .2)); q = [o + a * i + b * j for o, i, j in zip((v.P['x0'], 0, 0), v.w_, v.e_)]; ok = (q[1] > 0) & (q[2] > 0) & (v.shell(*q) < 0); R['gill_plane_mm2'] = round(float((ok & (v.slot(*q) > 0)).sum() * .08))
    hits = {}
    for ang in (0, 10, 20):
        M = trimesh.transformations.rotation_matrix(np.radians(ang), (0, 0, 1), (m.JX[0], 0, 0)); 
        for n in ('gills', 'cores'):
            if n in T:
                for o in ('arms-1', 'hands-1'): t = T[n].copy(); t.apply_transform(M); hits[f'{n}/{o}/{ang}'] = round(abs(trimesh.boolean.intersection([t, L(o)], engine='manifold').volume), 2)
    R['turn_overlap_mm3'] = {a: b for a, b in hits.items() if b > .01}
    P = list(T); R['overlap_mm3'] = {f'{a}/{b}': q for i, a in enumerate(P) for b in P[i + 1:] if (q := round(abs(trimesh.boolean.intersection([T[a], T[b]], engine='manifold').volume), 2)) > .01}
    return k, R
if __name__ == '__main__':
    with ProcessPoolExecutor(5) as ex:
        for k, R in ex.map(one, sys.argv[1] if len(sys.argv) > 1 else 'ABCDE'): print(k, json.dumps(R))
    cur = lambda X, Y, Z: m.smin(m.head_skin(X, Y, Z), m.hood(m.polar(X, Y, m.JX[0])[0], Z, m.JOINTS[0]), 2.)
    y, s = np.meshgrid(np.arange(-26, 26, .2), np.arange(0, 32, .2)); q = (m.CREST_X + s * .5, y, s * .866); print('now: gill plane mm2', round(float(((cur(*q) < 0) & (m.slot(*q) > 0)).sum() * .04)))
