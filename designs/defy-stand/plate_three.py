"""Third plate: the right board alone, centred, as exported (pegs/holes orientation unchanged)."""
import trimesh
from pathlib import Path
O = Path('out/simple25'); m = trimesh.load_mesh(O/'board-right.stl'); c = m.bounds.mean(axis=0)
m.apply_translation([128-c[0], 128-c[1], -m.bounds[0][2]]); d = O/'plates'/'three'; d.mkdir(exist_ok=True)
print(m.bounds.round(1).tolist(), 'watertight', m.is_watertight, 'bodies', m.body_count, 'on bed %.0f mm2' % m.area_faces[(m.face_normals[:, 2] < -.99) & (m.triangles_center[:, 2] < .01)].sum())
down = m.area_faces[(m.face_normals[:, 2] < -.75) & (m.triangles_center[:, 2] > .05)].sum(); print('overhang area above bed %.0f mm2' % down)
assert m.is_watertight and (m.bounds[0][:2] >= 3).all() and (m.bounds[1][:2] <= 253).all(); m.export(d/'board-right.stl')
