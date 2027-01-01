"""Test pieces cut out of the real parts, for every joint that is a guess: gill slot with its screw, eye with filament, rail of a back flame, hand with flame pin, and three sizes of filament hole. One black and one red plate.
Run after plate.py, in the same environment plus manifold3d."""
import json
import numpy as np, trimesh, manifold3d as mf
import real as r
from plate import lay, disc, put, fl, load, O
M = lambda m: mf.Manifold(mf.Mesh(m.vertices.astype(np.float32), m.faces.astype(np.uint32)))
def back(s): q = s.to_mesh(); return trimesh.Trimesh(q.vert_properties[:, :3], q.tri_verts)
def crop(n, lo, hi): m = load(n); m.merge_vertices(); return back(M(m) ^ mf.Manifold.cube(tuple(np.subtract(hi, lo))).translate(tuple(lo)))
P = json.loads((O / 'plates.json').read_text()); P = {k: v for k, v in P.items() if k in ('black', 'red')}; P['test-black'], P['test-red'] = [], []
def add(plate, name, m, spool): m.export(O / f'{plate}-{name}.stl'); P[plate].append(dict(file=f'{plate}-{name}.stl', ids=[name], spool=spool, bounds=m.bounds.round(3).tolist())); print(plate, name, m.extents.round(1), m.is_watertight)
m, = put([crop('head', (3, 1.5, 0), (41, 23, 27))], 90, 100); add('test-black', 'head', m, 'petg')
m, = put([crop('link-6', (140.5, -12, 0), (158, 12, 20))], 135, 100); add('test-black', 'link', m, 'petg')
m, = put([crop('arm-0-L', (40, 26, 0), (60, 60, 20))], 90, 130); add('test-black', 'arm', m, 'petg')
p = trimesh.load(O / 'black-pin-0-L.stl'); m, = put([p], 112, 128); add('test-black', 'pin', m, 'petg')
r.K.STEP = r.STEP = .15; ax, X = r.K.grid((-.6, -.6, -.6), (27.6, 9.6, 8.6)); f = r.rbox(X, (13.5, 4.5, 4), (13.5, 4.5, 4), .5)
for k, w in enumerate((1.72, 1.80, 1.88)):
    r.WIRE = w; c = 4.5 + 9 * k; f = np.maximum(f, -r.wire(X, (c, 5.8, 0), (0, 0, 1), -1, 9))
    for d in range(k + 1): f = np.maximum(f, -np.maximum(np.hypot(X[0] - c - 2 * d + k, X[1] - 1.8) - .6, 7.4 - X[2]))      # one, two, three dots
m, = put([r.K.mesh(ax, f)], 132, 134); add('test-black', 'holes', m, 'petg')
g, v = put([lay(load(f'{n}-L'), [r.GM, r.GE, r.GN]) for n in ('gill', 'vein')], 90, 100); add('test-red', 'gill', g, 'tpu'); add('test-red', 'vein', v, 'petg')
for n, m, x, y in (('crest', fl(load('crest-4')), 138, 100), ('hand', load('hand-0-L'), 136, 122), ('eye', lay(load('eye-L'), [r.ES, r.EU, r.EN]), 100, 142)): m, = put([m], x, y); add('test-red', n, m, 'tpu')
(O / 'plates.json').write_text(json.dumps(P))
