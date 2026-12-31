"""Pack every part for travel, prove that nothing overlaps, and report size. Writes out/packed/assembly/.
  uv run --no-project --python 3.13 --with trimesh --with manifold3d --with scipy --with networkx python pack.py"""
import trimesh, itertools, sys, numpy as np
from pathlib import Path
from trimesh.transformations import rotation_matrix as R
O = Path(__file__).resolve().parent/'out'; D = O/'packed'/'assembly'; D.mkdir(parents=True, exist_ok=True)
load = lambda n: trimesh.load_mesh(O/f'{n}.stl')
P = {}
def put(name, part, at, turn=0, over=False):
    m = load(part)
    if over: m.apply_transform(R(np.pi, (0, 1, 0)))
    m.apply_transform(R(np.radians(turn), (0, 0, 1)))
    m.apply_translation(np.array(at)-m.bounds[0]); P[name] = m
def nest(a, b, gap=1.):
    """Slide the second wedge along y until it just clears the first."""
    from shapely.geometry import Polygon; from shapely.ops import unary_union; from shapely.affinity import translate
    flat = lambda m: unary_union([Polygon(q) for q in m.triangles[:, :, :2] if Polygon(q).area > 1e-6]).buffer(.01)
    A, B = flat(a), flat(b); d = 0
    while A.distance(translate(B, 0, d)) < gap: d += .5
    return d
# No tray: bars below, riser panels with the keyboard plates inside, then the small flat parts. Two straps and a sleeve hold it.
for i in range(6): put(f'bar-{i}', 'bar', (3, i*36.2, 0))
Z = 8.1; w0 = load('riser-left').bounds[0][1]                  # the drawing starts at the peg tip
put('riser-left', 'riser-left', (3, 5, Z)); put('riser-right', 'riser-right', (3, 5, Z+12.05), over=True); w = P['riser-left'].bounds
for i, n in enumerate(('saddle-left', 'saddle-right')): put(n, n, (w[0][0]+16.7, w[0][1]+16.2-w0, Z+i*12.05), 90)
def pair(i, side, x, y, z):
    """Two wedges side by side, second one turned round and slid in until it just clears."""
    f = f'wedge-5-{side}'; put(f'wedge-{i}-a', f, (x, y, z), 90); put(f'wedge-{i}-b', f, (x, y, z), -90); A, B = P[f'wedge-{i}-a'], P[f'wedge-{i}-b']
    while trimesh.boolean.intersection([A, B], engine='manifold').volume > 0: B.apply_translation((.5, 0, 0))
    B.apply_translation((.3, 0, 0)); return B.bounds[1][0]
put('wedge-0-a', 'wedge-5-left', (w[0][0]+204, w[0][1]+27-w0, Z), 90)       # one wedge in the riser's rear opening
Z += 24.2
for i, side in enumerate(('left', 'right')):
    f = f'frame-20-{side}'; x = 4+i*121
    put(f'frame-{i}-a', f, (x, 2, Z)); put(f'frame-{i}-b', f, (x+4, 2, Z), 180)
    P[f'frame-{i}-b'].apply_translation((0, nest(P[f'frame-{i}-a'], P[f'frame-{i}-b']), 0))
Y = max(P[k].bounds[1][1] for k in P if k.startswith('frame'))+1
put('riser-tie', 'riser-tie', (3, Y, Z)); put('riser-shelf', 'riser-shelf', (3, Y+91, Z))
x = pair(1, 'right', 184.5, Y, Z); put('wedge-0-b', 'wedge-5-left', (x+.5, Y, Z), 90)
for i, x in enumerate((40, 101)): P[f'pouch-{i}'] = trimesh.creation.box(bounds=[[x+2, Y+17, Z], [x+43, Y+73, Z+15]])   # feet, clips, pins, stoppers
if '--trackpad' in sys.argv:                                   # the trackpad module is one more 14 mm layer
    Z = max(m.bounds[1][2] for m in P.values())+.2
    for n, x, y in (('cradle', 3, 3), ('dock', 3, 109), ('arm-left', 166, 3), ('arm-right', 166, 105), ('brace', 3, 158)): put(f'track-{n}', f'track-{n}', (x, y, Z))
bad = 0
for a, b in itertools.combinations(P, 2):
    A, B = P[a], P[b]
    if (A.bounds[0] > B.bounds[1]).any() or (B.bounds[0] > A.bounds[1]).any(): continue
    v = trimesh.boolean.intersection([A, B], engine='manifold').volume
    if v > .5: bad += 1; print('CLASH', a, b, round(v, 1))
for n, m in P.items(): m.export(D/f'{n}.stl')
lo = np.min([m.bounds[0] for m in P.values()], 0); hi = np.max([m.bounds[1] for m in P.values()], 0); e = hi-lo
print('packed size', e.round(1), 'liters', round(np.prod(e)/1e6, 2), 'clashes', bad)
sys.exit(bad > 0)
