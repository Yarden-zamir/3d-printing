"""Second plate: left board and left stand, laid out as plate-1 in plates.py but as separate objects."""
import trimesh, numpy as np
from pathlib import Path
from trimesh.path.polygons import projected
O = Path('out/simple25'); L = lambda n: trimesh.load_mesh(O/f'{n}.stl')
def put(m, x, y): m.apply_translation([x-m.bounds[0][0], y-m.bounds[0][1], -m.bounds[0][2]]); return m
b, s = L('board-left'), L('stand-left'); b.apply_transform(trimesh.transformations.rotation_matrix(np.radians(-90), [0, 0, 1]))
ms = dict(zip(['board-left', 'stand-left'], [put(b, 3, 11), put(s, 253-s.extents[0], 3)])); h = [projected(m, [0, 0, 1]) for m in ms.values()]
(O/'plates'/'two').mkdir(exist_ok=True); print('gap %.1f mm' % h[0].distance(h[1]))
for n, m in ms.items():
    print(n, m.bounds.round(1).tolist(), 'watertight', m.is_watertight, 'on bed %.0f mm2' % m.area_faces[(m.face_normals[:, 2] < -.99) & (m.triangles_center[:, 2] < .01)].sum())
    assert m.is_watertight and (m.bounds[0][:2] >= 2.99).all() and (m.bounds[1][:2] <= 253.01).all(); m.export(O/'plates'/'two'/f'{n}.stl')
assert h[0].distance(h[1]) >= 3
