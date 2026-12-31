"""Lay the parts out on the 256 mm plate for every candidate and write out/plates. sh run.sh plates.py"""
import json, shutil, numpy as np, trimesh
from model import O, NAMES, CREST_T
P, Q = O / 'parts', O / 'plates'; L = lambda n: trimesh.load(P / (n + '.stl'))
def at(m, dx, dy): m = m.copy(); m.apply_translation((dx, dy, 0)); return m
def flat(m): m = m.copy(); m.apply_translation((0, 0, -m.bounds[0][2])); return m
black = [L(n) for n in NAMES]; mono = [L('head-mono')] + black[1:]; face, gills, pup = flat(L('face-red')), flat(L('gills-red')), at(flat(L('pupils-black')), 95, 45)
# one mesh per colour keeps the linked segments where they are; the shells never touch
B, M = trimesh.util.concatenate(black), trimesh.util.concatenate(mono)
def split():
    """The old colouring on our shape: red gills, eyes, feet and tail end, printed in place."""
    import manifold3d as m3; from model import EYE, HALFW, JX
    ma = lambda t: m3.Manifold(m3.Mesh(t.vertices.astype(np.float32), t.faces.astype(np.uint32)))
    tr = lambda m: (lambda q: trimesh.Trimesh(q.vert_properties[:, :3], q.tri_verts, process=False))(m.to_mesh())
    bx = lambda a, b: m3.Manifold.cube([q - p for p, q in zip(a, b)]).translate(a); both = lambda m: m + m.mirror((0, 1, 0))
    gill = both(bx((0, 20.6, -1), (60, 50, 9))); eyes = both(m3.Manifold.cylinder(12, EYE[2] + .1, EYE[2] + .1, 64).translate((EYE[0], EYE[1], 18.6)))
    feet = lambda i: both(bx((0, HALFW[i] + 1.5, -1), (120, 50, 12))); h, b1, b3 = ma(mono[0]), ma(black[1]), ma(black[3])
    low = tr(h ^ gill), tr(b1 ^ feet(1)), tr(b3 ^ feet(3)); eye = tr(h ^ eyes)
    full = [tr(h - gill), tr(b1 - feet(1)), black[2], tr(b3 - feet(3)), black[4], black[5]]
    return full, [*low, black[6], black[7]], eye, [tr(h - gill), *full[1:], black[6], black[7]], list(low)
plan = {}
WALLS = dict(wall_loops='3', sparse_infill_density='10%')
def plate(name, parts, filaments, **k):
    d = Q / name; d.mkdir(parents=True); lo = np.min([m.bounds[0] for _, m, _ in parts], 0); hi = np.max([m.bounds[1] for _, m, _ in parts], 0); s = 128 - (lo + hi) / 2 + np.array(k.pop('shift', (0, 0, 0)))
    for n, m, f in parts: at(m, s[0], s[1]).export(d / (n + '.stl'))
    plan[name] = dict(parts=[[n, f] for n, _, f in parts], filaments=filaments, process={**WALLS, **k.pop('process', {})}, **k)
if __name__ == '__main__':
    if Q.exists(): shutil.rmtree(Q)
    r = lambda m, a: (lambda c: (c.apply_transform(trimesh.transformations.rotation_matrix(np.radians(a), (0, 0, 1))), c)[1])(m.copy())
    G = lambda x, y: at(gills, x, y); F = lambda x, y: at(face, x, y)
    plate('black', [('body', B, 1), ('pupils', pup, 1)], ['petg']); plate('red', [('face', F(0, 0), 1), ('gills', G(30, 0), 1)], ['tpu'])
    plate('mono-petg', [('body', M, 1)], ['petg']); plate('mono-tpu', [('body', M, 1)], ['tpu'])
    plate('together', [('body', B, 1), ('pupils', pup, 1), ('face', F(20, 70), 2), ('gills', G(60, 80), 2)], ['petg', 'tpu'])
    plate('one-by-one', [('body', trimesh.util.concatenate([B, pup]), 1), ('red', trimesh.util.concatenate([F(60, 192), at(r(gills, 90), 125, 178)]), 2)], ['petg', 'tpu'], sequential=True)
    a, b, e, c, d = split(); J = trimesh.util.concatenate
    plate('in-place', [('body', J(a), 1), ('red', J(b), 2)], ['petg', 'tpu'], shift=(0, -45, 0)); plate('in-place-low', [('body', J(c), 1), ('red', J(d), 2)], ['petg', 'tpu'])
    plate('black-4-walls', [('body', B, 1), ('pupils', pup, 1)], ['petg'], process=dict(wall_loops='4'))
    plate('test-black', [('joints', J([L(f'test-link-{i}') for i in range(4)]), 1), ('slot', at(L('test-slot'), 10, 12), 1)], ['petg']); plate('test-red', [('tab', flat(L('test-tab')), 1)], ['tpu'])
    pass
    (Q / 'plates.json').write_text(json.dumps(plan, indent=1))
