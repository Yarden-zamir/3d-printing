"""Picture guide: whole desk set-up. uv run --no-project --python 3.13 --with bpy python guide_build.py <j|t|p|u|z>"""
import bpy, sys, json
from pathlib import Path
from mathutils import Vector, Matrix
from bpy_extras.object_utils import world_to_camera_view as wcv
STEP = sys.argv[1]; A = Path('out/simple25/desk/assembly'); O = Path('out/guide'); D = 330.
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
C = {'board-L': (.05, .3, .75), 'board-R': (1., .35, .02), 'stand': (.03, .42, .38), 'shelf': (.22, .62, .1), 'defy': (.09, .09, .1), 'keys': (.5, .5, .53), 'palm': (.03, .03, .035), 'trackpad': (.9, .9, .93), 'screw': (.85, .02, .03), 'bolt': (.85, .02, .03), 'foot': (1., .85, .05), 'stud': (1, .35, .02)}
def mat(n, c, r=.5):
    x = bpy.data.materials.new(n); x.use_nodes = True; b = x.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; return x
want = {'j': ['board'], 't': ['board'], 'p': ['board', 'stand'], 'u': ['board', 'stand', 'screw', 'foot', 'shelf'], 'z': ['board', 'stand', 'shelf', 'defy', 'keys', 'palm', 'trackpad']}[STEP]
P = {}
for f in sorted(A.glob('*.stl')):
    k = f.stem.split('-')[0]
    if k not in want: continue
    bpy.ops.wm.stl_import(filepath=str(f)); o = bpy.context.object; o.data.materials.clear(); o.data.materials.append(mat(f.stem, C.get(f.stem) or C[k])); P[f.stem] = o
mv = lambda n, v: P[n].data.transform(Matrix.Translation(v)); marks = {}
cen = lambda o: sum((v.co for v in o.data.vertices), Vector())/len(o.data.vertices)
box = lambda o: [(round(min(v.co[i] for v in o.data.vertices)), round(max(v.co[i] for v in o.data.vertices))) for i in range(3)]
for n in P:
    if n[:5] in ('board', 'stand', 'shelf', 'screw'): print(n, box(P[n]), [round(q) for q in cen(P[n])])
y0 = 38-188.                                                   # palm-side peg of the left stand: board zero
L = lambda x, y, z=8.: Vector((-D/2+x, y0+y, z)); R = lambda x, y, z=11.: Vector((D/2-x, y0+y, z))
floor = -.05; res = (1100, 780)
if STEP == 'j':
    mv('board-R', (0, 0, 70)); marks = {'a1': R(201, -6.5, 76), 'b1': L(129, -6.5, 14), 'a2': R(105, -6.5, 76), 'b2': L(225, -6.5, 14), 'free': L(57, -6.5, 14), 'tip': R(225, -6.5, 80)}; cam = (Vector((-60, -620, 430)), Vector((0, -85, 30)), 48)
elif STEP == 't': marks = {'h1': R(225, -6.5), 'h2': R(213, -6.5), 'h3': R(201, -6.5), 'free': L(57, -6.5), 'k1': L(57, 89.5), 'q3': R(201, 89.5)}; cam = (Vector((0, -88, 900)), Vector((0, -80, 0)), 68)
elif STEP == 'p':
    from math import radians, sin, cos
    [mv(n, (0, 0, 75)) for n in ('stand-L', 'stand-R')]
    for s, F in (('L', L), ('R', R)):
        marks['palm'+s] = F(0, 0, 11); marks['arc'+s] = F(154*sin(radians(10)), 154*cos(radians(10)), 11)
    cam = (Vector((-40, -760, 520)), Vector((0, -50, 45)), 45)
elif STEP == 'u':
    P['shelf'].hide_render = False; floor = None
    for n in P:
        if n.startswith(('screw', 'foot')): marks[n] = cen(P[n])
    for n in P:
        if n.startswith('screw'): mv(n, (0, 0, -1.2))
    cam = (Vector((0, -420, -860)), Vector((0, -52, 0)), 54)
else: cam = (Vector((-120, -760, 520)), Vector((0, -30, 45)), 42)
if floor is not None: bpy.ops.mesh.primitive_plane_add(size=6000, location=(0, 0, floor)); bpy.context.object.data.materials.append(mat('desk', (.8, .78, .75), .8))
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; b = w.node_tree.nodes['Background']; b.inputs[0].default_value = (.85, .9, 1, 1); b.inputs[1].default_value = .6 if floor is not None else .75
l = bpy.data.lights.new('s', 'AREA'); l.energy = 1.1e7; l.size = 500; lo = bpy.data.objects.new('s', l); S.collection.objects.link(lo); lo.location = (-500, -500, 900 if floor is not None else -900); lo.rotation_euler = (-lo.location).to_track_quat('-Z', 'Y').to_euler()
S.render.engine = 'CYCLES'; S.cycles.samples = 32; S.cycles.use_denoising = True; S.render.resolution_x, S.render.resolution_y = res; S.view_settings.view_transform = 'Standard'; S.render.threads_mode = 'FIXED'; S.render.threads = 4
c = bpy.data.cameras.new('c'); c.lens = cam[2]; c.clip_end = 9000; co = bpy.data.objects.new('c', c); S.collection.objects.link(co); co.location = cam[0]; co.rotation_euler = (cam[1]-cam[0]).to_track_quat('-Z', 'Y').to_euler(); S.camera = co
bpy.context.view_layer.update(); json.dump({k: [wcv(S, co, v).x*res[0], res[1]-wcv(S, co, v).y*res[1]] for k, v in marks.items()}, open(O/f'b{STEP}.json', 'w'))
S.render.filepath = str((O/f'b{STEP}.png').resolve()); bpy.ops.render.render(write_still=True)
