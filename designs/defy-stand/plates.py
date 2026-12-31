"""Ready plates and the small test print, as single STL files. Run after `simple.py 25`."""
import trimesh, numpy as np
from pathlib import Path
from shapely import MultiPoint
O = Path('out/simple25'); (O/'plates').mkdir(exist_ok=True); L = lambda n: trimesh.load_mesh(O/f'{n}.stl')
def at(m, x, y, lo=True): m.apply_translation([(x if lo else x-m.extents[0])-m.bounds[0][0], (y if lo else y-m.extents[1])-m.bounds[0][1], -m.bounds[0][2]]); return m
def save(n, ms):
    from trimesh.path.polygons import projected
    h = [projected(m, [0, 0, 1]) for m in ms]; gap = min([a.distance(b) for i, a in enumerate(h) for b in h[:i]] or [99]); a = trimesh.util.concatenate(ms); print(n, 'size', a.extents.round(1).tolist(), 'closest parts %.1f mm' % gap)
    assert gap > 2 and (a.extents < 252).all(), n; a.export(O/'plates'/f'{n}.stl')
def turned(m, deg): m.apply_transform(trimesh.transformations.rotation_matrix(np.radians(deg), [0, 0, 1])); return m
# Two plates make the whole locked keyboard stand; the shelf is a third.
def put(m, x, y): m.apply_translation([x-m.bounds[0][0], y-m.bounds[0][1], -m.bounds[0][2]]); return m
b1, b2 = turned(L('board-left'), -90), turned(L('board-right'), 90)          # wide end at the far edge, over the stand
if b2.vertices[b2.vertices[:, 1].argmax()][1] - b2.bounds[0][1] < 200: raise SystemExit('board turned the wrong way')
s1, s2 = L('stand-left'), L('stand-right')
save('plate-1', [put(b1, 3, 10), put(s1, 253-s1.extents[0], 3)])
save('plate-2', [put(b2, 3, 10), put(s2, 253-s2.extents[0], 3)]+[put(L('studs'), 188+33*(i % 2), 182+15*(i//2)) for i in range(4)])
save('plate-3', [L('shelf')])
def crop(n, lo, hi): b = trimesh.creation.box(bounds=[lo, hi]); return trimesh.boolean.intersection([L(n), b], engine='manifold')
A, B, Sd = L('board-left'), L('board-right'), L('stand-left'); t = Sd.bounds[1][2]
bx = B.bounds                                                # board-right lies mirrored: its tip is at -x, its rows at -y
save('test', [at(crop('stand-left', (62, 81, -1), (113, 120, 5)), 0, 0), at(L('studs'), 0, 44), at(L('studs'), 0, 58), at(crop('stand-left', (108, 178, t-26), (140, 197, t+1)), 56, 0),
              at(crop('board-left', (-9, -17, -1), (12, 9, 12)), 92, 0), at(crop('board-left', (190, -17, -1), (233, 5, 12)), 56, 32), at(crop('board-right', (-233, -5, -20), (-190, 17, 20)), 56, 58)])
