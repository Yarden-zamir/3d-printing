"""Clash and floor check on the exact poses the film uses.
uv run --no-project --python 3.13 --with bpy --with numpy --with manifold3d --with trimesh videocheck.py [every nth frame]"""
import sys, bpy, numpy as np, manifold3d as m3, trimesh, video
from studio import P, NAMES
from mathutils import Matrix
step = int(sys.argv[1]) if len(sys.argv) > 1 else 5
class Part: matrix_world = Matrix.Identity(4)
allp = NAMES + ['face-red', 'gills-red', 'pupils-black']; obj = {n: Part() for n in allp}; solid = {}
for n in allp: t = trimesh.load(P / (n + '.stl')); solid[n] = m3.Manifold(m3.Mesh(t.vertices.astype(np.float32), t.faces.astype(np.uint32)))
video.body = [obj[n] for n in NAMES]; video.face, video.gills, video.pup = obj['face-red'], obj['gills-red'], obj['pupils-black']; video.cam = lambda *a: None
for s, L in video.LEN.items():
    worst, low = (0, ''), (9, '')
    for f in range(0, round(L * video.FPS), step):
        video.SHOT[s](f / video.FPS, L); W = {n: solid[n].transform(np.array(obj[n].matrix_world)[:3]) for n in allp}; b = {n: np.array(w.bounding_box()) for n, w in W.items()}
        for i, x in enumerate(allp):
            low = min(low, (round(float(b[x][2]), 3), f'{x} frame {f}'))
            for y in allp[i + 1:]:
                if (b[x][:3] < b[y][3:]).all() and (b[y][:3] < b[x][3:]).all(): worst = max(worst, (round((W[x] ^ W[y]).volume(), 3), f'{x} / {y} frame {f}'))
    print(s, 'largest overlap mm3', worst, 'lowest point mm', low, flush=True)
