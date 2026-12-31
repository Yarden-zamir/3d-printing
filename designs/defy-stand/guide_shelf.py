"""Picture guide: trackpad shelf on the right stand. uv run --no-project --python 3.13 --with bpy python guide_shelf.py <step>"""
import bpy, sys, json
from math import radians
from pathlib import Path
from mathutils import Vector, Matrix
from bpy_extras.object_utils import world_to_camera_view as wcv
STEP = sys.argv[1]; A = Path('out/simple25/desk/assembly'); O = Path('out/guide')
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
def mat(n, c, r=.5):
    x = bpy.data.materials.new(n); x.use_nodes = True; b = x.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; return x
C = {'stand': (.03, .42, .38), 'defy': (.09, .09, .1), 'keys': (.5, .5, .53), 'palm': (.03, .03, .035), 'shelf': (.22, .62, .1), 'trackpad': (.9, .9, .93), 'bolt': (.8, .06, .04), 'board': (1., .35, .02)}
names = ['stand-R', 'shelf', 'bolt-0', 'bolt-1']+(['trackpad'] if STEP != 's1' else [])+(['defy-R', 'keys-R', 'palm-R', 'board-R'] if STEP == 's3' else [])
P = {}
for n in names:
    bpy.ops.wm.stl_import(filepath=str(A/f'{n}.stl')); o = bpy.context.object; o.data.materials.clear(); k = n.split('-')[0]; o.data.materials.append(mat(n, C[k])); o.data.transform(Matrix.Rotation(radians(-10), 4, 'Z')); P[n] = o
cen = lambda o: sum((Vector(q) for q in o.bound_box), Vector())/8
bpy.context.view_layer.update(); st = cen(P['stand-R']); st.z = 0
for o in P.values(): o.data.transform(Matrix.Translation(-st))
bpy.context.view_layer.update(); mv = lambda n, v: P[n].data.transform(Matrix.Translation(v)); marks = {}
bc = [cen(P[f'bolt-{i}']) for i in (0, 1)]; print('bolts', [tuple(round(q) for q in b) for b in bc], 'shelf', [round(q) for q in cen(P['shelf'])])
if STEP == 's1':
    mv('shelf', (0, 60, 0))
    for i in (0, 1): mv(f'bolt-{i}', (0, 190, 0)); marks[f'a{i}'] = bc[i]+Vector((0, 180, 0)); marks[f'b{i}'] = bc[i]+Vector((0, 152, 0))
    cam = (Vector((300, 620, 300)), Vector((0, 110, 32)), 50)
elif STEP == 's2':
    f = max(P['trackpad'].data.polygons, key=lambda q: q.area*(q.normal.z > 0)); n = f.normal.copy(); t = cen(P['trackpad']); mv('trackpad', 55*n); print('glass normal', [round(q, 2) for q in n]); marks = {'a': t+45*n, 'b': t+5*n}
    cam = (Vector((-420, -330, 420)), Vector((0, 80, 60)), 50)
else: cam = (Vector((-330, -620, 420)), Vector((-15, 25, 45)), 45)
bpy.ops.mesh.primitive_plane_add(size=6000, location=(0, 0, -.05)); bpy.context.object.data.materials.append(mat('desk', (.8, .78, .75), .8))
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; b = w.node_tree.nodes['Background']; b.inputs[0].default_value = (.85, .9, 1, 1); b.inputs[1].default_value = .6
l = bpy.data.lights.new('s', 'AREA'); l.energy = 1.1e7; l.size = 500; lo = bpy.data.objects.new('s', l); S.collection.objects.link(lo); lo.location = (-500, 600 if STEP == 's1' else -500, 900); lo.rotation_euler = (-lo.location).to_track_quat('-Z', 'Y').to_euler()
S.render.engine = 'CYCLES'; S.cycles.samples = 40; S.cycles.use_denoising = True; S.render.resolution_x, S.render.resolution_y = 1000, 778; S.view_settings.view_transform = 'Standard'; S.render.threads_mode = 'FIXED'; S.render.threads = 8
c = bpy.data.cameras.new('c'); c.lens = cam[2]; c.clip_end = 9000; co = bpy.data.objects.new('c', c); S.collection.objects.link(co); co.location = cam[0]; co.rotation_euler = (cam[1]-cam[0]).to_track_quat('-Z', 'Y').to_euler(); S.camera = co
bpy.context.view_layer.update(); json.dump({k: [wcv(S, co, v).x*1000, 778-wcv(S, co, v).y*778] for k, v in marks.items()}, open(O/f'{STEP}.json', 'w'))
S.render.filepath = str((O/f'{STEP}.png').resolve()); bpy.ops.render.render(write_still=True)
