"""Shared Blender scene: the finished STL files, soft light, pastel backdrop."""
import bpy, json
from math import radians, sin, cos
from pathlib import Path
from mathutils import Vector, Matrix
H = Path(__file__).resolve().parent; P = H / 'out' / 'parts'; S = None
if (H / 'out' / 'layout.json').exists():
    JX = json.loads((H / 'out' / 'layout.json').read_text())['jx']
else:   # Standalone Poppy renders don't rebuild the older face sets.
    from model import JX
NAMES = ['head', 'body-1', 'body-2', 'body-3', 'tail-1', 'tail-2', 'tail-3', 'paddle']
M = {}
def srgb(h): return [((c / 255 + .055) / 1.055) ** 2.4 if c / 255 > .04 else c / 255 / 12.92 for c in bytes.fromhex(h)]
def material(n, c, r, layers=True, spec=.5):
    x = bpy.data.materials.new(n); x.use_nodes = True; t = x.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; b.inputs['Specular IOR Level'].default_value = spec
    if layers:   # 0.2 mm layer lines
        g = t.nodes.new('ShaderNodeTexCoord'); w = t.nodes.new('ShaderNodeTexWave'); w.bands_direction = 'Z'; w.inputs['Scale'].default_value = 1.571; u = t.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .10; u.inputs['Distance'].default_value = .05
        t.links.new(g.outputs['Object'], w.inputs['Vector']); t.links.new(w.outputs['Fac'], u.inputs['Height']); t.links.new(u.outputs['Normal'], b.inputs['Normal'])
    M[n] = x
def setup(w, h, samples, back='BFE4D6'):
    global S
    bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    S.cycles.device = 'GPU'; S.cycles.samples = samples; S.cycles.use_denoising = True; S.cycles.denoiser = 'OPTIX'; S.render.use_persistent_data = True; S.view_settings.view_transform = 'Standard'; S.view_settings.exposure = -.22
    S.render.resolution_x, S.render.resolution_y = w, h; S.cycles.max_bounces = 5
    material('black', (.018, .017, .02), .30); material('red', (.60, .022, .022), .42); material('floor', srgb(back), .9, False, .1)
    # floor that blends into the backdrop with distance, so there is no horizon line
    import bmesh; me = bpy.data.meshes.new('f'); bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, radius=6000, segments=64); bm.to_mesh(me); o = bpy.data.objects.new('floor', me); o.location.z = -.02; S.collection.objects.link(o); me.materials.append(M['floor'])
    n = M['floor'].node_tree; g = n.nodes.new('ShaderNodeNewGeometry'); ln = n.nodes.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'; mr = n.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value = 170; mr.inputs[2].default_value = 520; mr.interpolation_type = 'SMOOTHSTEP'
    e = n.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*srgb(back), 1); mx = n.nodes.new('ShaderNodeMixShader'); L = n.links.new
    L(g.outputs['Position'], ln.inputs[0]); L(ln.outputs['Value'], mr.inputs[0]); L(mr.outputs[0], mx.inputs[0]); L(n.nodes['Principled BSDF'].outputs[0], mx.inputs[1]); L(e.outputs[0], mx.inputs[2]); L(mx.outputs[0], n.nodes['Material Output'].inputs[0])
    W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True; b = W.node_tree.nodes['Background']; b.inputs[0].default_value = (*srgb(back), 1); b.inputs[1].default_value = 1.
    n = W.node_tree; lp = n.nodes.new('ShaderNodeLightPath'); b2 = n.nodes.new('ShaderNodeBackground'); b2.inputs[0].default_value = (1, .97, .95, 1); b2.inputs[1].default_value = .5; mx = n.nodes.new('ShaderNodeMixShader'); n.links.new(lp.outputs['Is Camera Ray'], mx.inputs[0]); n.links.new(b2.outputs[0], mx.inputs[1]); n.links.new(b.outputs[0], mx.inputs[2]); n.links.new(mx.outputs[0], n.nodes['World Output'].inputs[0])
    for loc, e, size, c in (((-190, -170, 240), 8.5e5, 120, (1, .94, .88)), ((-120, 260, 170), 3.2e5, 160, (1, .93, .95)), ((260, 60, 220), 4e5, 120, (1, .95, .92))):
        l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = size; l.color = c; q = bpy.data.objects.new('l', l); S.collection.objects.link(q); q.location = loc; q.rotation_euler = (Vector((50, 0, 5)) - q.location).to_track_quat('-Z', 'Y').to_euler()
    c = bpy.data.cameras.new('c'); q = bpy.data.objects.new('c', c); S.collection.objects.link(q); S.camera = q; c.clip_end = 9000; c.dof.use_dof = False
def load(n, m, root=None):
    bpy.ops.wm.stl_import(filepath=str((root or P) / (n + '.stl'))); o = bpy.context.object; o.data.materials.clear(); o.data.materials.append(M[m]); bpy.ops.object.shade_auto_smooth(angle=radians(35)); return o
def gill_matrix():
    a = radians(30); return Matrix(((sin(a), 0, cos(a), 18.2), (0, 1, 0, 0), (cos(a), 0, -sin(a), 0), (0, 0, 0, 1)))
def camera(loc, at, lens):
    c = S.camera; c.data.lens = lens; c.location = loc; c.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
def still(path): S.render.filepath = str(path); bpy.ops.render.render(write_still=True)
