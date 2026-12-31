"""Picture guide: the right half alone on its stand. uv run --no-project --python 3.13 --with bpy --with pillow python guide.py <step>"""
import bpy, sys
from math import radians, sin, cos, atan, degrees
from pathlib import Path
from mathutils import Vector, Matrix
from bpy_extras.object_utils import world_to_camera_view as wcv
import json
STEP = sys.argv[1]; A = Path('out/simple25/desk/assembly'); O = Path('out/guide'); O.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
def mat(n, c, r=.5):
    x = bpy.data.materials.new(n); x.use_nodes = True; b = x.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; return x
M = dict(stand=mat('a', (.03, .42, .38)), defy=mat('b', (.09, .09, .10)), keys=mat('c', (.5, .5, .53)), palm=mat('d', (.03, .03, .035), .8), stud=mat('e', (1., .35, .02)), screw=mat('f', (.75, .75, .8), .25), mat=mat('g', (.85, .65, .1), .9))
yaw = Matrix.Rotation(radians(-10), 4, 'Z')                    # undo the 10 degree toe-in
drop = atan(4.4/133.5); T = radians(25)-drop
P = {}
for n in ('stand-R', 'defy-R', 'keys-R', 'palm-R', 'stud-0-R', 'stud-1-R'):
    bpy.ops.wm.stl_import(filepath=str(A/f'{n}.stl')); o = bpy.context.object; o.data.materials.clear(); o.data.materials.append(M[n.split('-')[0]]); P[n[:-2]] = o; o.data.transform(yaw)
vs = [v.co for v in P['stand'].data.vertices]; low = min(v.z for v in vs); e = [v for v in vs if v.z < low+.05]; xe = max(v.x for v in e); y0 = (min(v.y for v in vs)+max(v.y for v in vs))/2
assert max(v.y for v in e)-min(v.y for v in e) > 150, 'toe-in undone the wrong way'
fit = Matrix.Rotation(-drop, 4, 'Y') @ Matrix.Translation((-xe, -y0, -low))
for o in P.values(): o.data.transform(fit)
z = min(v.co.z for v in P['stand'].data.vertices); [o.data.transform(Matrix.Translation((0, 0, -z))) for o in P.values()]
U = Vector((cos(T), 0, -sin(T))); N = Vector((sin(T), 0, cos(T)))   # downhill to the outer edge; away from the plate
low2 = sorted(v.co.z for v in P['stand'].data.vertices)[0]; pegs = [v.co for v in P['stand'].data.vertices if v.co.x < -100 and v.co.z < .6]; print('peg tips on desk', len(pegs), 'tilt', round(degrees(T), 1))
level = Matrix.Rotation(-T, 4, 'Y')
def add(kind, r, h, m, r2=None):
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=r, radius2=r if r2 is None else r2, depth=h); o = bpy.context.object; o.data.transform(Matrix.Translation((0, 0, h/2))); o.data.transform(m); o.data.materials.append(M[kind]); return o
KB = ['defy', 'keys', 'palm', 'stud-0', 'stud-1']; marks = {}
def shift(ns, v): [P[n].data.transform(Matrix.Translation(v)) for n in ns]
floor = -.05
if STEP == '1':        # keyboard lying on its keys, underside up
    P['stand'].hide_render = True; f = Matrix.Rotation(radians(180), 4, 'X') @ level
    for n in KB: P[n].data.transform(f)
    floor = min(v.co.z for n in KB for v in P[n].data.vertices)
    for i, n in enumerate(('stud-0', 'stud-1')):
        c = [v.co.copy() for v in P[n].data.vertices]; lo = [min(q[k] for q in c) for k in range(3)]; hi = [max(q[k] for q in c) for k in range(3)]
        print(n, [round(b-a, 1) for a, b in zip(lo, hi)]); up = 26 if i == 0 else 0
        for x in (lo[0]+5.5, hi[0]-5.5):
            m = Matrix.Translation((x, (lo[1]+hi[1])/2, hi[2]+(up+20 if up else 0))); add('screw', 1.5, 8, m @ Matrix.Translation((0, 0, -8))); add('screw', 1.6, 1.6, m @ Matrix.Translation((0, 0, -1.6)), 2.9)
        if up: shift([n], (0, 0, up))
        marks[n] = Vector(((lo[0]+hi[0])/2, (lo[1]+hi[1])/2, hi[2]+up))
    s = Vector([sum(marks[n][k] for n in marks)/2 for k in range(3)]); cam = (s+Vector((-60, -330, 270)), s+Vector((0, 0, 0)), 62)
elif STEP == '2':
    shift(KB, -12*U+42*N); cam = (Vector((-330, -560, 330)), Vector((-78, 0, 62)), 48)
    c = Vector((-75, -98, 62)); marks = {'a0': c+34*N-12*U, 'a1': c+6*N-12*U, 'b0': c+6*N-12*U, 'b1': c+6*N+22*U}
elif STEP == '2b':     # the stand from above: round openings
    [setattr(P[n], 'hide_render', True) for n in ('defy', 'keys', 'palm')]; shift(['stud-0', 'stud-1'], -12*U+24*N); cam = (Vector((-150, -250, 330)), Vector((-85, 0, 45)), 75)
    c = sum((v.co for v in P['stud-0'].data.vertices), Vector())/len(P['stud-0'].data.vertices); marks = {'s': c}
elif STEP == '3': cam = (Vector((-330, -560, 300)), Vector((-78, 0, 50)), 48)
elif STEP == '4':      # no screws: grip mat between
    [setattr(P[n], 'hide_render', True) for n in ('stud-0', 'stud-1')]
    top = max(v.co.dot(N) for v in P['stand'].data.vertices); shift(['defy', 'keys', 'palm'], 45*N)
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.data.materials.append(M['mat']); mid = -72*U; 
    o.data.transform(Matrix.Translation(mid+N*(top-mid.dot(N)+18)) @ Matrix.Rotation(T, 4, 'Y') @ Matrix.Diagonal((118, 150, 1.5, 1))); marks = {'m': mid+N*(top-mid.dot(N)+18)-75*Vector((0, 1, 0))}
    cam = (Vector((-330, -560, 330)), Vector((-78, 0, 62)), 48)
bpy.ops.mesh.primitive_plane_add(size=6000, location=(0, 0, floor)); bpy.context.object.data.materials.append(mat('desk', (.8, .78, .75), .8))
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; b = w.node_tree.nodes['Background']; b.inputs[0].default_value = (.85, .9, 1, 1); b.inputs[1].default_value = .6
l = bpy.data.lights.new('s', 'AREA'); l.energy = 1.1e7; l.size = 500; lo = bpy.data.objects.new('s', l); S.collection.objects.link(lo); lo.location = (-500, -500, 900); lo.rotation_euler = (-lo.location).to_track_quat('-Z', 'Y').to_euler()
S.render.engine = 'CYCLES'; S.cycles.samples = 40; S.cycles.use_denoising = True; S.render.resolution_x, S.render.resolution_y = 1000, 720; S.view_settings.view_transform = 'Standard'; S.render.threads_mode = 'FIXED'; S.render.threads = 6
c = bpy.data.cameras.new('c'); c.lens = cam[2]; c.clip_end = 9000; co = bpy.data.objects.new('c', c); S.collection.objects.link(co); co.location = cam[0]; co.rotation_euler = (cam[1]-cam[0]).to_track_quat('-Z', 'Y').to_euler(); S.camera = co
bpy.context.view_layer.update(); json.dump({k: [wcv(S, co, v).x*1000, 720-wcv(S, co, v).y*720] for k, v in marks.items()}, open(O/f'{STEP}.json', 'w'))
S.render.filepath = str((O/f'{STEP}.png').resolve()); bpy.ops.render.render(write_still=True)
