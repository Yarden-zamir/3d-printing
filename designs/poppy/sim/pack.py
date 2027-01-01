"""One study as light meshes and collision hulls, in cm, sorted by the rigid part that carries them. Writes out/sim/<study>.json.
uv run --no-project --python 3.13 --with numpy --with scipy --with networkx --with trimesh --with fast-simplification designs/poppy/sim/pack.py flame"""
import sys, json, base64
from pathlib import Path
import numpy as np, trimesh
O = Path(__file__).resolve().parents[1] / 'out'; k = sys.argv[1]; D = O / 'looks' / k; spec = json.loads((D / 'model.json').read_text()); sim = json.loads((D / 'sim.json').read_text()); S = sim['seams']
load = lambda n: trimesh.load(D / f'{n}.stl')
d = np.random.default_rng(1).normal(size=(90, 3)); d = np.r_[d / np.linalg.norm(d, axis=1)[:, None], np.eye(3), -np.eye(3)]
def hull(v): return (v[np.unique(np.argmax(v @ d.T, 0))] / 10).round(4).tolist()
bodies = {n: dict(meshes=[], hulls=[]) for n in ['head', *[f'link-{i + 1}' for i in range(len(S))], 'arm-0-L', 'arm-0-R', 'arm-1-L', 'arm-1-R']}
def add(body, m, red, faces, hulls=True):
    if len(m.faces) > faces: m = m.simplify_quadric_decimation(face_count=faces)
    m = m.copy(); m.merge_vertices(); b = lambda a, t: base64.b64encode(np.asarray(a, t).tobytes()).decode()
    bodies[body]['meshes'].append(dict(red=red, v=b(np.round(m.vertices * 100), '<i2'), f=b(m.faces, '<u4')))       # 0.01 mm
    if hulls: bodies[body]['hulls'].append(hull(m.vertices))
def side(m, s): return trimesh.util.concatenate([c for c in m.split(only_watertight=False) if c.centroid[1] * s > 0])
for n, p in spec.items():
    m = load(n); red = p['red']
    if n == 'head': add('head', m, red, 14000)
    elif n == 'face': add('head', m, red, 5000, False)
    elif n in ('gills', 'stems'):
        for s in (1, -1): add('head', side(m, s), red, 9000, n == 'gills')
    elif n.startswith('link'): add(n, m, red, 7000)
    elif n in ('crest', 'stars'):
        for c in m.split(only_watertight=False): add(f'link-{max(1, int(np.searchsorted(S, c.centroid[0])))}', c, red, 1500, n == 'crest')
    elif n == 'fan':
        last = f'link-{len(S)}'; add(last, m, red, 9000, False); x = m.vertices[:, 0]; e = np.linspace(x.min(), x.max(), 6)
        for a, b in zip(e[:-1], e[1:]): bodies[last]['hulls'].append(hull(m.vertices[(x >= a - .3) & (x <= b + .3)]))
    else:
        t, j = n.split('-')
        for s, q in ((1, 'L'), (-1, 'R')):
            c = side(m, s); body = f'arm-{j}-{q}'; add(body, c, red, 4500 if t != 'mark' else 1500, t == 'hand')
            if t == 'arm':                     # bent, so two hulls
                y = np.abs(c.vertices[:, 1]); e = (y.min() + y.max()) / 2 + 1
                for w in (y < e, y > e - 1): bodies[body]['hulls'].append(hull(c.vertices[w]))
for i in range(len(S)): add('head' if i == 0 else f'link-{i}', load(f'pivot-{i}'), False, 2500, False)
sh = np.array(sim['shoulders']) / 10
joints = [dict(a='head' if i == 0 else f'link-{i}', b=f'link-{i + 1}', at=[x / 10, 0, sim['pivot'] / 10], kind='spine') for i, x in enumerate(S)]
joints += [dict(a=f"link-{sim['legs'][j]}", b=f'arm-{j}-{q}', at=[sh[j][0], s * sh[j][1], sh[j][2]], kind='arm', side=s) for j in (0, 1) for s, q in ((1, 'L'), (-1, 'R'))]
(O / 'sim').mkdir(exist_ok=True); f = O / 'sim' / f'{k}.json'; f.write_text(json.dumps(dict(name=k, bodies=bodies, joints=joints))); print(f.stat().st_size // 1024, 'KB', {n: (len(b['meshes']), len(b['hulls'])) for n, b in bodies.items()})
m = load('mark-0'); h = load('hand-0'); q = side(m, 1); print('pin head mm', q.extents.round(1), 'hand mm', side(h, 1).extents.round(1))
