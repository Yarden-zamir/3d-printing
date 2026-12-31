"""One unattended plate with the most black PETG: right stand, trackpad shelf, the studs and two board corners to test the fit."""
import trimesh, numpy as np
from pathlib import Path
from shapely import affinity, box
from shapely.ops import unary_union
from trimesh.path.polygons import projected
O = Path('out/simple25'); L = lambda n: trimesh.load_mesh(O/f'{n}.stl')
def turned(m, deg): m.apply_transform(trimesh.transformations.rotation_matrix(np.radians(deg), [0, 0, 1])); return m
def put(m, x, y): m.apply_translation([x-m.bounds[0][0], y-m.bounds[0][1], -m.bounds[0][2]]); return m
def crop(n, lo, hi): return trimesh.boolean.intersection([L(n), trimesh.creation.box(bounds=[lo, hi])], engine='manifold')
sil = lambda m: projected(m, [0, 0, 1])
def outer(p): return unary_union([type(g)(g.exterior) for g in getattr(p, 'geoms', [p])])
big = [put(turned(L('shelf'), 10), 84+6, 6), put(turned(L('stand-right'), 90), 6, 94+6)]
ms, h = list(big), [outer(sil(m)) for m in big]
print('shelf to stand %.1f mm' % h[0].distance(h[1]))
small = [L('studs') for _ in range(4)]+[crop('board-left', (190, -17, -1), (233, 5, 12)), crop('board-right', (-233, -5, -20), (-190, 17, 20))]
for m in small:
    best = None
    for deg in (0, 90):
        q = outer(sil(put(turned(m.copy(), deg), 0, 0))); used = unary_union(h); w, d = q.bounds[2], q.bounds[3]
        for x in np.arange(6, 250-w, 4):
            for y in np.arange(6, 250-d, 4):
                g = affinity.translate(q, x, y).distance(used)
                if g >= 5 and (best is None or min(g, 9) > best[0]+1e-6): best = (min(g, 9), deg, x, y)
    assert best, 'no room'
    m = put(turned(m, best[1]), best[2], best[3]); ms.append(m); h.append(outer(sil(m))); print('small part', best)
gap = min(a.distance(b) for i, a in enumerate(h) for b in h[:i]); a = trimesh.util.concatenate(ms)
print('closest %.1f mm' % gap, 'size', a.extents.round(1), 'watertight', all(m.is_watertight for m in ms), 'parts', len(ms))
assert gap >= 4 and (a.bounds[0][:2] >= 4).all() and (a.bounds[1][:2] <= 252).all()
a.export(O/'plates'/'one.stl')
names = ['shelf', 'stand-right', 'studs-1', 'studs-2', 'studs-3', 'studs-4', 'test-pegs', 'test-holes']   # one object each, so one can be skipped
(O/'plates'/'one').mkdir(exist_ok=True)
for n, m in zip(names, ms): m.export(O/'plates'/'one'/f'{n}.stl')
from PIL import Image, ImageDraw
im = Image.new('RGB', (1024, 1024), 'white'); d = ImageDraw.Draw(im)
for p, c in zip(h, ['green', 'orange']+['teal']*6):
    for g in getattr(p, 'geoms', [p]): d.polygon([(x*4, 1024-y*4) for x, y in g.exterior.coords], fill=c)
im.save(O/'plates'/'one.png')
