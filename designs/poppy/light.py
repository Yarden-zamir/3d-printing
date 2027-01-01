"""Lighter copies of out/real for the site: same parts, same places, within a few hundredths of a mm. Writes out/light and prints the notes for the playground, data/play/poppy-flame.json.
uv run --no-project --python 3.13 --with numpy --with scipy --with scikit-image --with trimesh --with networkx --with fast-simplification designs/poppy/light.py"""
import json
import numpy as np, trimesh
import real as r
D = r.OUT.parent / 'light'; D.mkdir(exist_ok=True); [f.unlink() for f in D.glob('*.stl')]; spec = json.loads((r.OUT / 'model.json').read_text()); N = dict(head=22000, link=9000, arm=7000, hand=6000, pin=2200, crest=1600, fan=9000, gill=7000, vein=2400, eye=1800, mouth=1200); lo, hi, mid, tri = [], [], {}, 0
for n in spec:
    m = trimesh.load(r.OUT / f'{n}.stl'); m.merge_vertices(); q = m.simplify_quadric_decimation(face_count=min(N[n.split('-')[0]], len(m.faces))); q.merge_vertices(); d = np.abs(trimesh.proximity.closest_point(q, m.vertices[::max(1, len(m.vertices) // 1500)])[1]).max(); q.export(D / f'{n}.stl'); lo.append(q.bounds[0]); hi.append(q.bounds[1]); tri += len(q.faces); mid[n] = [c.bounds.mean(0) for c in q.split(only_watertight=False) if abs(c.volume) > .3]
    if d > .06: print(n, 'off by', round(float(d), 3))
lo, hi = np.min(lo, 0), np.max(hi, 0); o = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]); at = lambda p: [round(float(v), 2) for v in np.subtract(p, o)]
body = {'head': ['head', 'gill', 'vein', 'eye', 'mouth']}; parts = {}
for n, c in mid.items():
    k, *t = n.split('-'); own = 'head' if k in body['head'] else f'link-{int(t[0]) + 2}' if k == 'crest' else 'link-7' if k == 'fan' else n if k == 'link' else f'arm-{t[0]}-{t[1].lower()}'
    parts.setdefault(own, []).extend(at(p) for p in c)
holds = [42, 49, 50, 35, 40, 44, 37]; chain = ['head', *[f'link-{i}' for i in range(1, 8)]]
joints = [dict(a=chain[i], b=chain[i + 1], at=at((r.PX[i], 0, r.PZ[i])), pitch=[-r.BACK, r.DOWN], holds=holds[i]) for i in range(7)]
for j, a in enumerate(r.ARMS):
    for q, s in (('L', 1), ('R', -1)): joints.append(dict(a=f"link-{a['link']}", b=f'arm-{j}-{q.lower()}', at=at((a['x'], s * r.AY, r.AZ)), roll=[-104, 4] if s > 0 else [-4, 104], holds=[35, 30][j], hang=-90 * s))
(D / 'play.json').write_text(json.dumps(dict(undo=[['x', -38], ['y', 35], ['x', 90], ['z', -90]], grams=86, parts=parts, joints=joints))); print(tri, 'triangles', len(mid), 'parts', sum(map(len, mid.values())), 'pieces, size', (hi - lo).round(1))
