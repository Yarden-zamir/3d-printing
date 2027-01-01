"""Pictures of the studies. Same camera and scale for all.
uv run --no-project --python 3.13 --with bpy --with numpy designs/poppy/look.py b side,top,front,hero [samples]
A study can also be a folder that holds model.json and STL files."""
import bpy, sys, json
from math import radians
from pathlib import Path
from mathutils import Vector
O = Path(__file__).resolve().parent / 'out'; BACK = (.80, .755, .70)
CAM = {'side': ((111, -500, 32), (111, 0, 15), 246, 1680, 380), 'top': ((111, 0, 500), (111, 0, 0), 246, 1680, 760), 'front': ((-400, 0, 42), (20, 0, 14), 106, 1000, 480),
       'hero': ((-330, -330, 250), (96, 0, 6), 204, 1680, 1060), 'face': ((-250, -170, 105), (24, 0, 17), 92, 1200, 860), 'hand': ((-20, -230, 330), (52, -38, 4), 34, 800, 640), 'palm': ((-210, -250, 420), (84, 0, -6), 250, 1200, 1000), 'steps': ((-330, -330, 230), (100, 0, 8), 236, 1900, 1240), 'back': ((330, -300, 230), (120, 0, 6), 200, 1680, 1060)}
def mat(n, c, r, lines=True):
    m = bpy.data.materials.new(n); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r
    if lines:                                  # 0.2 mm layers
        g = t.nodes.new('ShaderNodeTexCoord'); w = t.nodes.new('ShaderNodeTexWave'); w.bands_direction = 'Z'; w.inputs['Scale'].default_value = 1.571; u = t.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .1; u.inputs['Distance'].default_value = .05
        t.links.new(g.outputs['Object'], w.inputs['Vector']); t.links.new(w.outputs['Fac'], u.inputs['Height']); t.links.new(u.outputs['Normal'], b.inputs['Normal'])
    return m
study, views, samples = sys.argv[1], sys.argv[2].split(','), int(sys.argv[3]) if len(sys.argv) > 3 else 96
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
S.cycles.device = 'GPU'; S.cycles.samples = samples; S.cycles.use_denoising = True; S.view_settings.view_transform = 'Standard'; S.cycles.max_bounces = 5; S.render.use_persistent_data = True
M = {False: mat('black', (.022, .021, .025), .34), True: mat('red', (.60, .022, .022), .42)}; fl = mat('floor', BACK, .9, False)
bpy.ops.mesh.primitive_plane_add(size=9000, location=(0, 0, -.1)); floor = bpy.context.object; floor.data.materials.append(fl)
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True; W.node_tree.nodes['Background'].inputs[0].default_value = (*BACK, 1); W.node_tree.nodes['Background'].inputs[1].default_value = .62
for loc, e, size in (((-190, -190, 250), 4.6e5, 120), ((-120, 260, 170), 2.2e5, 160), ((300, 40, 230), 3.2e5, 130), ((110, -330, 120), 1.4e5, 150)):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = size; q = bpy.data.objects.new('l', l); S.collection.objects.link(q); q.location = loc; q.rotation_euler = (Vector((90, 0, 5)) - q.location).to_track_quat('-Z', 'Y').to_euler()
D = Path(study) if Path(study).is_absolute() else O / 'looks' / study; spec = json.loads((D / 'model.json').read_text())
parts = {n: q['red'] for n, q in spec.items()} if 'red' in next(iter(spec.values())) else {n: q['red'] for g in spec.values() for n, q in g['parts'].items()}
for n, red in parts.items():
    bpy.ops.wm.stl_import(filepath=str(D / f'{n}.stl')); o = bpy.context.object; o.data.materials.clear(); o.data.materials.append(M[red]); bpy.ops.object.shade_auto_smooth(angle=radians(40))
c = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', c); S.collection.objects.link(cam); S.camera = cam; c.type = 'ORTHO'; c.clip_end = 9000
if 'palm' in views:                            # simple hand, about 190 mm, only for scale
    bpy.ops.wm.stl_import(filepath=str(O / 'palm.stl')); hand = bpy.context.object; hand.data.materials.clear(); hand.data.materials.append(mat('skin', (.62, .36, .22), .6, False)); bpy.ops.object.shade_auto_smooth(angle=radians(40)); hand.hide_render = True
name = Path(study).name if Path(study).is_absolute() else study; (O / 'pictures').mkdir(parents=True, exist_ok=True)
for k in views:
    loc, at, width, w, h = CAM[k]; cam.location = loc; cam.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); c.ortho_scale = width; S.render.resolution_x, S.render.resolution_y = w, h
    if 'palm' in views: hand.hide_render = k != 'palm'
    floor.location.z = -70 if k in ('side', 'front', 'palm', 'steps') else -.1
    S.render.filepath = str(O / 'pictures' / f'{k}-{name}.png'); bpy.ops.render.render(write_still=True)
