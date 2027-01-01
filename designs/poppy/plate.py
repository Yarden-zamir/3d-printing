"""Lay the parts of out/real on two plates, in plate millimetres: black PETG and red TPU. Writes out/plates/*.stl and plates.json.
uv run --no-project --python 3.13 --with numpy --with scipy --with scikit-image --with trimesh --with networkx designs/poppy/plate.py"""
import json, sys
import numpy as np, trimesh
import real as r
O = r.OUT.parent / 'plates'; O.mkdir(exist_ok=True); load = lambda n: trimesh.load(r.OUT / f'{n}.stl')
def lay(m, rows, right=False):                 # rows: the directions that become x, y and up on the plate
    A = np.array(rows, float); A /= np.linalg.norm(A, axis=1)[:, None]; A = A * [1, -1, 1] if right else A; A[0] *= np.sign(np.linalg.det(A)); m = m.copy(); m.vertices = m.vertices @ A.T; return m
def disc(x, y, rad): return trimesh.creation.cylinder(rad, .2, sections=40, transform=trimesh.transformations.translation_matrix([x, y, .1]))
def put(group, x, y): lo = np.min([m.bounds[0] for m in group], 0); return [m.apply_translation([x - lo[0], y - lo[1], -lo[2]]) or m for m in group]
plates = {'black': [], 'red': []}
def add(plate, name, m, spool): m.export(O / f'{plate}-{name}.stl'); plates[plate].append(dict(file=f'{plate}-{name}.stl', ids=[name], spool=spool, bounds=m.bounds.round(3).tolist()))
fl = lambda m: lay(m, [[1, 0, 0], [0, 0, 1], [0, -1, 0]])
if __name__ == '__main__':
    chain = ['head', *[f'link-{i}' for i in range(1, 8)], *[f'arm-{j}-{q}' for j in (0, 1) for q in 'LR']]
    for n in chain: m = load(n); m.apply_translation([36, 128, 0]); add('black', n, m, 'petg')
    for k, (j, q) in enumerate((j, q) for j in (0, 1) for q in 'LR'):
        h, d, sd, wr = r.hframe(j); m = lay(load(f'pin-{j}-{q}'), [sd, [0, 0, 1], d], q == 'R'); m = put([m], 172 + 22 * (k % 2), 60 + 17 * (k // 2))[0]; c = m.bounds.mean(0)
        lo, hi = m.bounds[0][:2], m.bounds[1][:2]; foot = m.vertices[m.vertices[:, 2] < .1]; w = foot[:, 0]; x0, x1 = w.min(), w.max(); y0, y1 = foot[:, 1].min(), foot[:, 1].max()
        add('black', f'pin-{j}-{q}', trimesh.util.concatenate([m, *[disc(x + e * 2.3, y, 2.6) for x, e in ((x0, -1), (x1, 1)) for y in (y0 + 1.6, y1 - 1.6)]]), 'petg')     # ears outside the legs, never across the slot
    m, = put([fl(load('fan'))], 52, 60); add('red', 'fan', m, 'tpu')
    for k, q in enumerate('LR'):
        g, v = put([lay(load(f'{n}-{q}'), [r.GM, r.GE, r.GN], q == 'R') for n in ('gill', 'vein')], 118 + 48 * k, 54); z = .2 * round((2 * r.THICK - 1.) / .2); v.apply_translation([0, 0, 0]); add('red', f'gill-{q}', g, 'tpu'); add('red', f'vein-{q}', v, 'petg')
    for k, n in enumerate([f'hand-{j}-{q}' for j in (0, 1) for q in 'LR']): m, = put([load(n)], 52 + 30 * k, 112); add('red', n, m, 'tpu')
    for k in range(5): m, = put([fl(load(f'crest-{k}'))], 50 + 28 * k, 145); add('red', f'crest-{k}', m, 'tpu')
    for k, q in enumerate('LR'): m, = put([lay(load(f'eye-{q}'), [r.ES, r.EU, r.EN], q == 'R')], 178 + 20 * k, 114); add('red', f'eye-{q}', m, 'tpu')
    m, = put([lay(load('mouth'), [[0, 1, 0], [-1, 0, .8], [-.8, 0, -1]])], 196, 146); add('red', 'mouth', m, 'tpu')
    for p, objs in plates.items():
        for o in objs:
            b = np.array(o['bounds'])
            if p == 'red' or 'pin' in o['ids'][0]: print(p, o['ids'][0], b.round(1).tolist())
    (O / 'plates.json').write_text(json.dumps(plates))
