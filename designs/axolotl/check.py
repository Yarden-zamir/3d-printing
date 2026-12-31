"""Mesh, clearance, motion, capture, fit and overhang checks on the finished STL files. sh run.sh check.py
Exits 1 when a limit is broken. Writes out/check.json."""
import json, sys, numpy as np, trimesh, manifold3d as m3
from concurrent.futures import ProcessPoolExecutor
from math import radians, sin, cos, degrees
from model import *
def load(n):
    t = trimesh.load(O / 'parts' / (n + '.stl')); return m3.Manifold(m3.Mesh(t.vertices.astype(np.float32), t.faces.astype(np.uint32))), t
def turn(m, x, a): return m.translate((-x, 0, 0)).rotate((0, 0, a)).translate((x, 0, 0))
def hit(a, b): return max((a ^ b).volume(), 0.)
def job(k):
    kind, a = k
    if kind == 'mesh':
        m, t = load(a); return k, dict(watertight=bool(t.is_watertight), winding=bool(t.is_winding_consistent), status=str(m.status()).split('.')[-1], solids=len(m.decompose()), bottom=round(float(t.bounds[0][2]), 3), size=[round(float(v), 1) for v in t.extents])
    if kind == 'joint':   # one joint through its turn, then how far it can be pulled in every direction
        A, B, x, tn = load(NAMES[a])[0], load(NAMES[a + 1])[0], JX[a], JOINTS[a].turn
        r = {'gap_at_rest': round(A.min_gap(B, 2), 3)}; sw = np.arange(0, tn + 6.1, 2.); v = {s * d: hit(A, turn(B, x, s * d)) for d in sw for s in (-1, 1)}
        r['clash_mm3_inside_range'] = round(max(q for d, q in v.items() if abs(d) <= tn - 1.9), 4); r['gap_in_range'] = round(min(A.min_gap(turn(B, x, d), 2) for d in (-tn + 4, -10, 10, tn - 4)), 3)
        r['stop_deg'] = next((float(d) for d in np.arange(tn - 3, tn + 8, .5) if hit(A, turn(B, x, d)) > .3), None)
        free, held = {}, {}
        for n, d in dict(rear=(1, 0, 0), left=(0, 1, 0), up=(0, 0, 1), down=(0, 0, -1), rear_up=(.7, 0, .7), rear_down=(.7, 0, -.7), rear_left=(.7, .7, 0)).items():
            for ang in (0, tn - 4):
                q = turn(B, x, ang); vol = [hit(A, q.translate([c * s for c in d])) for s in np.arange(.1, 6.01, .3)]; f = next((i for i, u in enumerate(vol) if u > .05), None)
                free[n] = max(free.get(n, 0), round(.1 + .3 * f, 1) if f is not None else 99); held[n] = min(held.get(n, 1e9), round(max(vol[:14]), 1))
        r['free_travel_mm'], r['blocking_mm3'] = free, held
        return k, r
    if kind == 'curl':    # whole body: everything curled one way, and random poses
        P = [load(n)[0] for n in NAMES]; red = red_parts()[1]; rng = np.random.default_rng(a)
        if a == 6: P[0] = load('head-mono')[0]; rng = np.random.default_rng(0)
        worst = ('', 0.)
        for c in range(26):
            if a in (0, 6) and c < 2: ang = [(1 - 2 * c) * (j.turn - 2) for j in JOINTS]
            else: ang = [rng.uniform(-1, 1) * (j.turn - 2) for j in JOINTS]
            Q, T = [P[0]], []
            for i in range(7):
                m = P[i + 1]; m = turn(m, JX[i], ang[i])
                for h in range(i - 1, -1, -1): m = turn(m, JX[h], ang[h])
                Q.append(m)
            for x in range(8):
                for y in range(x + 1, 8):
                    v = hit(Q[x], Q[y]); worst = max(worst, (f'{NAMES[x]} / {NAMES[y]} at {[round(q) for q in ang]}', v), key=lambda t: t[1])
            for y in range(1, 8): v = hit(red, Q[y]); worst = max(worst, (f'gills / {NAMES[y]} at {[round(q) for q in ang]}', v), key=lambda t: t[1])
        return k, dict(poses=26, worst_clash=worst[0], worst_mm3=round(worst[1], 4))
    if kind == 'fit':
        H = load('head')[0]; F, G, B = red_parts(); u = (sin(radians(LEAN)), 0, cos(radians(LEAN))); mv = lambda m, d, s: m.translate([c * s for c in d])
        r = dict(face_vs_head_mm3=round(hit(F, H), 2), gills_vs_head_mm3=round(hit(G, H), 2), gills_vs_face_mm3=round(hit(G, F), 2))
        r['face_goes_in_mm3'] = round(max(hit(mv(F, (0, 0, 1), -s), H) for s in np.arange(.5, 26, .75)), 2)
        g = [(round(float(s), 1), hit(mv(G, u, -s), H), hit(mv(G, u, -s), F)) for s in np.arange(.25, 24, .5)]
        r['gills_go_in_mm3'] = round(max(q[1] for q in g), 2); r['gills_bump_at_mm'] = [q[0] for q in g if q[1] > .5]; r['gills_past_face_mm3'] = round(max(q[2] for q in g), 2)
        r['face_locked_by_gills_mm3'] = {str(s): round(hit(mv(F, (0, 0, 1), -s), G), 1) for s in (.5, 1, 2)}
        r['eyes_pull_up_blocked_mm3'] = {str(s): round(hit(mv(F, (0, 0, 1), s), H), 1) for s in (.3, .6, 1)}
        r['gills_pull_sideways_blocked_mm3'] = {str(s): round(hit(mv(G, (0, 1, 0), s), H), 1) for s in (.5, 1, 2)}
        r.update(pupils_vs_face_mm3=round(hit(B, F), 2), pupils_vs_head_mm3=round(hit(B, H), 2), pupils_vs_gills_mm3=round(hit(B, G), 2), pupils_go_in_mm3=round(max(hit(mv(B, (0, 0, 1), -s), F) for s in np.arange(.5, 26, .75)), 2),
                 face_with_pupils_goes_in_mm3=round(max(hit(mv(B, (0, 0, 1), -s), H) for s in np.arange(.5, 26, .75)), 2), gills_past_pupils_mm3=round(max(hit(mv(G, u, -s), B) for s in np.arange(.25, 24, .5)), 2),
                 pupils_locked_by_gills_mm3={str(s): round(hit(mv(B, (0, 0, 1), -s), G), 1) for s in (.5, 1, 2)}, pupils_pull_up_blocked_mm3={str(s): round(hit(mv(B, (0, 0, 1), s), F + H), 1) for s in (.5, 1, 2)}, gap_pupils_face=round(B.min_gap(F, 2), 3), gap_face_head=round(F.min_gap(H, 2), 3))
        q = (F + B).to_mesh().vert_properties[:, :3].astype(float); w = -head_skin(*q.T); lo = q[:, 2] < 12.5; j = np.argmin(np.where(lo, w, 9)); r['thinnest_head_wall_mm'] = [round(float(w[j]), 2), [round(float(v), 1) for v in q[j]]]
        return k, r
    if kind == 'layers':  # what each layer rests on
        from shapely.ops import unary_union
        t = trimesh.util.concatenate([load(n)[1] for n in a[1]]); zs = np.arange(.1, t.bounds[1][2], .2); prev, starts, steep, bridges = None, [], 0., []
        for z, s in zip(zs, t.section_multiplane((0, 0, 0), (0, 0, 1), zs)):
            if s is None: continue
            T = s.to_2D()[0] if False else s; ps = [p for p in moved(T)]; now = unary_union(ps).buffer(0)
            if prev is not None:
                for g in getattr(now, 'geoms', [now]):
                    if g.area > .02 and g.intersection(prev).area < .01: starts.append((round(float(z), 1), round(g.area, 2), [round(c, 1) for c in g.centroid.coords[0]]))
                air = now.difference(prev.buffer(.36)); 
                for g in getattr(air, 'geoms', [air]):
                    if g.area > .3:
                        lo, hi = 0., 12.
                        for _ in range(9): mid = (lo + hi) / 2; lo, hi = (mid, hi) if not g.buffer(-mid).is_empty else (lo, mid)
                        if lo > .35: bridges.append((round(2 * lo, 1), round(float(z), 1), [round(c, 1) for c in g.centroid.coords[0]]))
            prev = now
        return k, dict(starts_in_air=starts, widest_unsupported_mm=sorted(bridges, reverse=True)[:6])
def moved(s):
    from shapely.affinity import affine_transform
    M = s.metadata.get('to_3D', np.eye(4)); return [affine_transform(p, [M[0, 0], M[0, 1], M[1, 0], M[1, 1], M[0, 3], M[1, 3]]) for p in s.polygons_full]
def red_parts():
    a = radians(LEAN); g = load('gills-red')[0].transform(np.array([[sin(a), 0, cos(a), CREST_X], [0, 1, 0, 0], [cos(a), 0, -sin(a), 0]])); return load('face-red')[0], g, load('pupils-black')[0]
if __name__ == '__main__':
    allp = NAMES + ['head-mono', 'face-red', 'pupils-black', 'gills-red', 'test-slot', 'test-tab'] + [f'test-link-{i}' for i in range(4)]
    jobs = [('mesh', n) for n in allp] + [('joint', i) for i in range(7)] + [('curl', i) for i in range(7)] + [('fit', 0)] + [('layers', ('body', tuple(NAMES)))] + [('layers', ('mono head', ('head-mono',))), ('layers', ('red face', ('face-red',))), ('layers', ('pupils', ('pupils-black',))), ('layers', ('red gills', ('gills-red',))), ('layers', ('test', tuple(f'test-link-{i}' for i in range(4)) + ('test-slot',)))]
    R, bad = {}, []
    with ProcessPoolExecutor(10) as ex:
        for (kind, a), r in ex.map(job, sorted(jobs, key=lambda q: q[0] == 'mesh')): n = a if isinstance(a, str) else a[0] if isinstance(a, tuple) else (f'{NAMES[a]} - {NAMES[a + 1]}' if kind == 'joint' else str(a)); R.setdefault(kind, {})[n] = r
    for n, r in R['mesh'].items(): bad += [f'mesh {n}'] * (not (r['watertight'] and r['winding'] and r['solids'] == 1 and r['status'] == 'No error'))
    for n, r in R['joint'].items(): bad += [f'gap {n}'] * (r['gap_at_rest'] < .35) + [f'clash {n}'] * (r['clash_mm3_inside_range'] > .01) + [f'capture {n}'] * (min(r['blocking_mm3'].values()) < 3)
    f = R['fit']['0']; bad += [f'fit {k}' for k in ('face_vs_head_mm3', 'gills_vs_head_mm3', 'gills_vs_face_mm3', 'pupils_vs_face_mm3', 'pupils_vs_head_mm3', 'pupils_vs_gills_mm3', 'face_goes_in_mm3', 'pupils_go_in_mm3', 'face_with_pupils_goes_in_mm3', 'gills_past_face_mm3', 'gills_past_pupils_mm3') if f[k] > .05] + ['thin wall'] * (f['thinnest_head_wall_mm'][0] < 1.1)
    for n, r in R['curl'].items(): bad += [f'curl {n}: ' + r['worst_clash']] * (r['worst_mm3'] > .01)
    for n, r in R['layers'].items(): bad += [f'air start {n}'] * bool(r['starts_in_air'])
    R['problems'] = bad; (O / 'check.json').write_text(json.dumps(R, indent=1))
    for k in ('joint', 'curl', 'fit', 'layers'): [print(k, n, json.dumps(r)) for n, r in R[k].items()]
    print('meshes', all(not b.startswith('mesh') for b in bad)); print('PROBLEMS', bad); sys.exit(bool(bad))
