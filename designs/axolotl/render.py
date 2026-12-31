"""uv run --no-project --python 3.13 --with bpy --with numpy render.py <pressed|mono|frames> <out folder> [samples] [view ...]"""
import bpy, sys
from math import radians, cos, sin
from pathlib import Path
from mathutils import Vector, Matrix
import json
H = Path(__file__).resolve().parent; P = H / 'out' / 'parts'
KIND, OUT = sys.argv[1], Path(sys.argv[2]).resolve(); SAM = int(sys.argv[3]) if len(sys.argv) > 3 else 24; ONLY = sys.argv[4:]
JX = json.loads((H / 'out' / 'layout.json').read_text())['jx']; LEAN, CX = 30., 18.2
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
def mat(n, c, r=.42):
    x = bpy.data.materials.new(n); x.use_nodes = True; nt = x.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r
    # fine 0.2 mm layer lines, so the picture is not smoother than the print
    g = nt.nodes.new('ShaderNodeTexCoord'); w = nt.nodes.new('ShaderNodeTexWave'); w.bands_direction = 'Z'; w.inputs['Scale'].default_value = 1.57; u = nt.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .12; u.inputs['Distance'].default_value = .05
    nt.links.new(g.outputs['Object'], w.inputs['Vector']); nt.links.new(w.outputs['Fac'], u.inputs['Height']); nt.links.new(u.outputs['Normal'], b.inputs['Normal']); return x
BLACK, RED = mat('black', (.022, .022, .026)), mat('red', (.62, .028, .022), .5)
names = ['head' if KIND != 'mono' else 'head-mono', 'body-1', 'body-2', 'body-3', 'tail-1', 'tail-2', 'tail-3', 'paddle']
objs = []
def load(n, m):
    bpy.ops.wm.stl_import(filepath=str(P / (n + '.stl'))); o = bpy.context.object; o.data.materials.clear(); o.data.materials.append(m)
    bpy.ops.object.shade_auto_smooth(angle=radians(35)) if hasattr(bpy.ops.object, 'shade_auto_smooth') else None
    return o
body = [load(n, BLACK) for n in names]; red = []
if KIND != 'mono':
    f = load('face-red', RED); g = load('gills-red', RED); red = [f, g]; pup = load('pupils-black', BLACK)
    a = radians(LEAN); u = Vector((sin(a), 0, cos(a))); t = Vector((cos(a), 0, -sin(a)))
    G = Matrix(((u.x, 0, t.x, CX), (0, 1, 0, 0), (u.z, 0, t.z, 0), (0, 0, 0, 1)))
def pose(angles):
    T = Matrix.Identity(4); body[0].matrix_world = T
    if red: red[0].matrix_world = T; red[1].matrix_world = T @ G
    for i, a in enumerate(angles):
        c = Matrix.Translation((JX[i], 0, 0)); T = T @ c @ Matrix.Rotation(radians(a), 4, 'Z') @ c.inverted(); body[i + 1].matrix_world = T
    return T
bpy.ops.mesh.primitive_plane_add(size=3000, location=(0, 0, -.02)); bpy.context.object.data.materials.append(mat('desk', (.80, .77, .72), .8))
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.9, .94, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .55
def lamp(loc, e, s):
    l = bpy.data.lights.new('s', 'AREA'); l.energy = e; l.size = s; o = bpy.data.objects.new('s', l); S.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector((60, 0, 0)) - o.location).to_track_quat('-Z', 'Y').to_euler()
lamp((-140, -160, 260), 1.1e6, 120); lamp((60, 260, 180), 5e5, 160); lamp((-260, 60, 60), 1.6e5, 90)
S.render.engine = 'CYCLES'; S.cycles.samples = SAM; S.cycles.use_denoising = True; S.view_settings.view_transform = 'Standard'
CAM = bpy.data.cameras.new('c'); CO = bpy.data.objects.new('c', CAM); S.collection.objects.link(CO); S.camera = CO; CAM.clip_end = 5000
def shot(name, loc, at, lens, res=(1100, 700)):
    if ONLY and name not in ONLY: return
    S.render.resolution_x, S.render.resolution_y = res; CAM.lens = lens; CO.location = loc; CO.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    S.render.filepath = str(OUT / f'{KIND}-{name}.png'); bpy.ops.render.render(write_still=True)
OUT.mkdir(parents=True, exist_ok=True)
if KIND == 'frames':
    import math; N = 72; path = json.loads((H / 'out' / 'motion.json').read_text())['frames']
    for k, a in enumerate(path):
        if ONLY and k % int(ONLY[0]) != int(ONLY[1]): continue
        pose(a); S.render.resolution_x, S.render.resolution_y = 960, 720; CAM.lens = 46; CO.location = (20, -245, 290); CO.rotation_euler = (Vector((72, -4, 0)) - CO.location).to_track_quat('-Z', 'Y').to_euler()
        S.render.filepath = str(OUT / f'{k:03d}.png'); bpy.ops.render.render(write_still=True)
else:
    pose([0] * 7)
    shot('front', (-190, 0, 62), (14, 0, 11), 85, (1000, 700)); shot('top', (84, -.01, 420), (84, 0, 0), 68, (1300, 640)); shot('side', (84, -420, 40), (84, 0, 9), 70, (1300, 420))
    pose([14, 18, 6, -16, -22, -20, -14]); shot('hero', (-130, -120, 105), (52, 14, 4), 52, (1300, 860))
