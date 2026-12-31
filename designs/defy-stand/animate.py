"""Animation of the stand. python animate.py <frame folder> <first> <last> [step]
Every stop of a peg is a real hole. The skeleton, laptop and keycaps are illustrations."""
import bpy, sys, random, json
import numpy as np
from math import radians, sin, cos, asin, pi, tau
from pathlib import Path
from mathutils import Matrix, Vector as V
H = Path(__file__).resolve().parent; sys.path.insert(0, str(H))
import skeleton as sk
OUT = Path(sys.argv[1]); FIRST, LAST = int(sys.argv[2]), int(sys.argv[3]); STEP = int(sys.argv[4]) if len(sys.argv) > 4 else 1
FPS = 24
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
T, R = Matrix.Translation, Matrix.Rotation
FLIP = Matrix.Diagonal((-1, 1, 1, 1))

def mat(c, r=.5, m=0, e=0):
    x = bpy.data.materials.new('m'); x.use_nodes = True; b = x.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = m
    if e: b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = e
    return x
BLUE, ORANGE, TEAL = mat((.02, .12, .5)), mat((.95, .3, .02)), mat((.03, .42, .38))
RED = mat((.6, .02, .05)); PINK = mat((.7, .04, .3)); AMBER = mat((.98, .62, .06)); GREY = mat((.3, .33, .38)); GOLD = mat((.98, .55, .05)); DARK, CAP, PALM = mat((.05, .05, .06)), mat((.62, .62, .66)), mat((.02, .02, .025), .8)
ALU, BLACK, BONE, HOLE = mat((.6, .61, .63), .35, .7), mat((.012, .012, .015), .3), mat((.86, .8, .66), .6), mat((.01, .008, .008), .9)
WOOD, FLOOR = mat((.5, .3, .16), .55), mat((.62, .64, .68), .9)

def add(o, m, smooth=False):
    o.data.materials.clear(); o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o
def stl(path, m, shift=0):
    bpy.ops.wm.stl_import(filepath=str(path)); o = bpy.context.object; o.data.transform(T((shift, 0, 0))); return add(o, m)
def cube(size, at, m, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object
    o.data.transform(T(at) @ Matrix.Diagonal((*size, 1)))
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 3
    return add(o, m)
def ball(r, at, m, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=32, ring_count=20); o = bpy.context.object
    o.data.transform(T(at) @ Matrix.Diagonal((*scale, 1))); return add(o, m, True)
def join(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.convert(target='MESH'); bpy.ops.object.join(); return bpy.context.object

# --- the stand: each half is stored about its top peg, so a pose is one matrix ---
parts = {}
for a in (20, 25):
    d = H/'out'/f'anim-{a}'/'assembly'
    bpy.ops.wm.stl_import(filepath=str(d/'frame-38-L.stl')); o = bpy.context.object
    top = json.load(open(H/'out'/f'anim-{a}'/'facts.json'))['shown']['peg']; bpy.data.objects.remove(o)
    for s, k in (('L', -1), ('R', 1)):
        # 25 degrees is the same frame on a wedge, so only the wedge is new there.
        parts['frame' if a == 20 else 'wedge', a, s] = join([stl(d/f'{"frame" if a == 20 else "wedge"}-{r}-{s}.stl', ORANGE if a == 20 else PINK, k*top) for r in (38, 176)])
        if a == 20: parts['saddle', s] = join([stl(d/f'saddle-{s}.stl', TEAL, k*top), *[stl(d/f'pin-{r}-{s}.stl', RED, k*top) for r in (38, 176)]])
bars = [[stl(H/'out'/'bar.stl', BLUE) for _ in range(3)] for _ in range(2)]
RUBBER = mat((.015, .015, .015), .9)
RAISED = H/'out'/'raised'/'assembly'
def piece(*names): return join([stl(RAISED/f'{n}.stl', RED if n[:3] == 'pin' else RUBBER if n[:4] in ('foot', 'grip') else AMBER) for n in names])
riser = {'panels': piece('riser-panel-L', 'riser-panel-R', 'grip-top--1', 'grip-top-1'), 'rear': join([*[stl(RAISED/f'bar-rear-{i}.stl', BLUE) for i in range(2)], *[stl(RAISED/f'foot-rear-{i}-{j}.stl', RUBBER) for i in range(2) for j in range(4)]]),
         'pins': piece(*[f'pin-riser-{n}-{k}' for n in ('front', 'rear') for k in (-1, 1)]),
         'tie': piece('riser-tie'), 'shelf': piece('riser-shelf', 'foot-shelf--1', 'foot-shelf-1', 'grip-lip--1', 'grip-lip-1')}
rubber = [[join([stl(RAISED/f'foot-0-0-{j}.stl', RUBBER, 222) for j in range(4)]) for _ in range(3)] for _ in range(2)]
PK = {'tray': GREY, 'frame': GOLD, 'riser': AMBER, 'wedge': PINK, 'pouch': mat((.1, .12, .15), .9), 'bar': BLUE, 'saddle': TEAL}
packed = {f.stem: stl(f, PK[f.stem.split('-')[0]], -123) for f in sorted((H/'out'/'packed'/'assembly').glob('*.stl')) if f.stem[:5] != 'track'}
ORDER = [*[f'bar-{i}' for i in range(6)], 'riser-left', 'riser-right', 'wedge-0-a', 'saddle-left', 'saddle-right', 'riser-tie', 'riser-shelf', *[f'frame-{i}-{q}' for i in range(2) for q in 'ab'], 'wedge-1-a', 'wedge-1-b', 'wedge-0-b', 'pouch-0', 'pouch-1']
SEAT = T((-50, 35, 18))                                  # frame origin seen from the top peg
def rise(q): return T((0, -3*min(1, q), 8+8.6*min(1, q))) @ R(-radians(5*q), 4, 'Y') @ T((0, 0, -8))   # q: how far the wedge is in
def tilt(a): return rise((a-20)/5) @ SEAT @ R(-radians(20), 4, 'Y') @ T((-15, 0, 4))   # keyboard (u, -y, height above its underside) to half
def slab(poly, low, high, m, bevel):
    """Prism over (u, y) with a top that follows high(y)."""
    n = len(poly); area = sum(poly[i][0]*poly[(i+1) % n][1]-poly[(i+1) % n][0]*poly[i][1] for i in range(n))
    if area > 0: poly = poly[::-1]                    # y is negated below, which turns the ring over
    v = [(u, -y, low) for u, y in poly]+[(u, -y, high(y)) for u, y in poly]
    f = [tuple(range(n))[::-1], tuple(range(n, 2*n))]+[(i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]
    d = bpy.data.meshes.new('s'); d.from_pydata(v, [], f); o = bpy.data.objects.new('s', d); S.collection.objects.link(o)
    b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = radians(50); return add(o, m)
# Heights read from the side view of Dygma's scale drawing.
deck = lambda y: 17-10.3*y/210
rows = json.load(open(H/'defy-outline.json')); k = 14.9652/14.72
outline = [(r[1]*k, r[0]*k) for r in rows]+[(r[2]*k, r[0]*k) for r in rows[::-1]]
shell = [slab(outline, 1, deck, DARK, 2.5), slab([(8, 128), (101, 128), (128, 158), (119, 204), (11, 204)], 6, lambda y: 18.6-5*max(0, y-128)/80, PALM, 4)]
def cap(u, y, top, turn=0, w=17, h=17, tall=9):
    p = [(sx*w/2, sy*h/2, top-tall) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]+[(sx*(w/2-2.3), sy*(h/2-2), top) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    d = bpy.data.meshes.new('cap'); d.from_pydata(p, [], [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
    d.transform(T((u, -y, 0)) @ R(radians(turn), 4, 'Z')); o = bpy.data.objects.new('cap', d); S.collection.objects.link(o)
    b = o.modifiers.new('b', 'BEVEL'); b.width = 1; b.segments = 3
    sw = cube((13, 13, 10), (u, -y, top-tall-3), BLACK); shell.append(sw); return add(o, CAP)
fixed, live = [], {}
HOME = {(4, 2): 1, (3, 2): 2, (2, 2): 3, (1, 2): 4}   # column, row: finger
for c, (u, y, n) in enumerate([(24, 28, 4), (43, 28, 4), (62, 21, 4), (80.6, 17.3, 4), (99, 21, 4), (118, 21, 4), (137, 31, 3)]):
    for i in range(n):
        o = cap(u, y+18.7*i, (35, 31, 30, 30)[i])
        if (c, i) in HOME: live[HOME[c, i]] = o
        else: fixed.append(o)
for u, y, t, w in ((83, 96, 0, 24), (107, 96, -3, 17), (127, 98, -20, 18), (143, 108, -40, 18), (86, 115, 0, 18), (106, 115, -5, 17), (123, 121, -28, 17), (140, 131, -55, 19)):
    o = cap(u, y, 20.5, t, w, 17, 7)
    if u == 107: live[0] = o
    else: fixed.append(o)
def mirror(o):
    c = bpy.data.objects.new('r', o.data.copy()); S.collection.objects.link(c); c.data.transform(FLIP); c.data.flip_normals(); return c
studs = {s: join([stl(H/'out'/'anim-20'/'assembly'/f'stud-{i}-{s}.stl', ALU, k*json.load(open(H/'out'/'anim-20'/'facts.json'))['shown']['peg']) for i in range(4)]) for s, k in (('L', -1), ('R', 1))}
moving = {'shell': join(shell), 'caps': join(fixed), **{('key', i): join([o]) for i, o in live.items()}}
for n, o in moving.items(): parts[n, 'L'] = o; parts[n, 'R'] = mirror(o)

# --- laptop: 355.7 x 248.1 x 16.8 closed ---
base = [cube((355.7, 248.1, 11.5), (0, 0, 5.75), ALU, 4), cube((285, 112, .6), (0, 38, 11.7), BLACK), cube((160, 98, .5), (0, -70, 11.7), mat((.5, .51, .53), .3, .6))]
base += [cube((17, 15, 1), (-126+19*i, 78-19*j, 12.3), mat((.03, .03, .035), .5)) for i in range(14) for j in range(5)]
base = join(base)
lid = [cube((355.7, 248.1, 4.8), (0, -124, 2.6), ALU, 2), cube((345, 232, .4), (0, -124, 0), BLACK)]
glow = [mat(c, .5, 0, 3) for c in ((.1, .6, .9), (.9, .5, .1), (.2, .8, .4), (.7, .7, .75))]
lid += [cube((30+(i*47) % 130, 5, .3), (-140+(i*23) % 60+(30+(i*47) % 130)/2, -30-13*i, -.3), glow[i % 4]) for i in range(15)]
lid = join(lid)

# --- skeleton: BodyParts3D bones on solved joints, see skeleton.py ---
body = sk.Body(H/'out'/'anim'/'bones.npz', back=-370); bones = {}
CART, DISC, TOOTH = mat((.62, .66, .62), .45), mat((.55, .6, .6), .5), mat((.93, .91, .84), .25)
for key in body.d.files:
    if key[:2] != 'v_': continue
    n = key[2:]; d = bpy.data.meshes.new(n); d.from_pydata(body.d[key].tolist(), [], body.d['f_'+n].tolist())
    o = bpy.data.objects.new(n, d); S.collection.objects.link(o)
    bones[n] = add(o, CART if n == 'cart' else DISC if n[0] == 'd' and n[1] in 'CL' else TOOTH if n == 'teeth' else BONE, True)

# --- room: seat height is the survey's popliteal height plus a shoe ---
DK, ST = sk.DESK, -sk.DESK+sk.SEAT; HY = body.back
METAL, FABRIC = mat((.16, .17, .19), .35, .6), mat((.07, .1, .16), .85)
desk = [cube((1500, 740, 22), (0, 138, -11), WOOD, 3)]
for k in (-1, 1): desk += [cube((70, 70, DK-50), (k*560, 180, -22-(DK-50)/2), METAL, 5), cube((70, 640, 28), (k*560, 150, -DK+14), METAL, 6)]
chair = [cube((490, 470, 60), (0, HY+45, ST-30), FABRIC, 24), cube((60, 60, 260), (0, HY-10, ST-190), METAL, 8), cube((55, 30, 330), (0, HY-232, ST+90), METAL, 6), cube((55, 240, 25), (0, HY-125, ST-70), METAL, 6)]
rest = cube((420, 45, 230), (0, 0, 0), FABRIC, 20); rest.data.transform(T((0, HY-195, ST+225)) @ R(radians(6), 4, 'X')); chair.append(rest)
for i in range(5):
    g = radians(90+72*i); arm = cube((300, 42, 28), (150, 0, 0), METAL, 8); arm.data.transform(T((0, HY-10, -DK+82)) @ R(g, 4, 'Z')); chair += [arm, ball(28, (290*cos(g), HY-10+290*sin(g), -DK+28), BLACK)]
floor = cube((14000, 14000, 10), (0, 0, -DK-5), FLOOR)
people = [*bones.values(), *chair]
# Beside the pack, to scale: the official travel case, 365 x 245 x 53 mm, and two 25 mm straps round the pack.
case = join([cube((365, 245, 53), (-345, -20, 26.5), mat((.035, .035, .04), .85), 18), cube((366, 246, 1.5), (-345, -20, 27), METAL)])
top_z = max(v.co.z for o in packed.values() for v in o.data.vertices)
straps = join([q for x in (-61, 92) for q in (cube((25, 221, 1.5), (x, 108.5, top_z+.8), RUBBER), cube((25, 1.5, top_z), (x, -1.5, top_z/2), RUBBER), cube((25, 1.5, top_z), (x, 218.5, top_z/2), RUBBER))])
for o in (*packed.values(), straps): o.data.transform(T((0, -130, 0)))
extras = [*packed.values(), case, straps]

# Keystrokes, one finger at a time on each hand. Same every run.
rng = random.Random(4); strokes = {s: [] for s in 'LR'}; clock = .5
while clock < 12:
    s = rng.choice('LR'); f = rng.choices(range(5), (3, 5, 5, 3, 2))[0]; strokes[s].append((clock, f)); clock += rng.uniform(.11, .24) if rng.random() > .12 else .55
def finger(s, f, t):
    """Height of a fingertip above its resting key: a small lift, the press, the return."""
    z = 0
    for at, g in strokes[s]:
        if g == f and -.13 < t-at < .13:
            q = t-at; z += 9*sin(pi*(q+.13)/.10) if q < -.03 else -3.6*(1 if q < .04 else 1-(q-.04)/.09) if q >= 0 else -3.6*(q+.03)/.03
    return max(-3.6, z)

w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.75, .83, 1, 1); bg.inputs[1].default_value = .55
def lamp(at, to, e, size, c=(1, 1, 1)):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = size; l.color = c; o = bpy.data.objects.new('l', l); S.collection.objects.link(o)
    o.location = at; o.rotation_euler = (V(to)-V(at)).to_track_quat('-Z', 'Y').to_euler()
lamp((-1000, -700, 1500), (0, -100, 0), 3.2e7, 800, (1, .95, .87)); lamp((1300, 600, 1100), (0, -200, 100), 1.6e7, 700, (.8, .88, 1))
cam = bpy.data.cameras.new('c'); cam.clip_end = 20000; co = bpy.data.objects.new('c', cam); S.collection.objects.link(co); S.camera = co

def ease(t, a, b):
    x = max(0, min(1, (t-a)/(b-a))); return x*x*(3-2*x)
def hop(t, a, b, vals, up=14):
    """Walk through stops between a and b, lifting off the holes on the way. Returns value, lift."""
    n = len(vals)-1; x = max(0, min(.99999, (t-a)/(b-a)))*n; i = int(x); f = ease(x-i, .15, .8)
    return vals[i]+(vals[i+1]-vals[i])*f, up*sin(pi*f)
BUILD = 15.5; SCENE = 23; CLOSE = 29; CLICK = 33; PACK = 38; END = 47
TILT = 12.0

def pose(t):
    # Distance: peg from hole to hole.
    gap, l1 = hop(t, 2, 5, [-144, -192, -240, -276], 16)
    n, l2 = hop(t, 7.3, 10.6, [0, 1, 2, 3, 2, 1, 1], 11) if t < 10.6 else (1, 0)
    if t < 7.3: n = 0
    phi = asin(n*12/138)
    u = TILT-1
    lift = 70*ease(t, u, u+.7)*(1-ease(t, u+3, u+3.6))
    in25 = 1-ease(t, u+.7, u+1.6)
    a = 20+5*ease(t, u+1.7, u+2.5)
    late = SCENE <= t < CLICK; click = CLICK <= t < PACK; high = t >= BUILD; pack = t >= PACK
    if high: gap, l1, l2, n, lift, in25, a = -168, 0, 0, 1, 0, 0, 25; phi = asin(12/138)
    for s, k in (('L', 1), ('R', -1)):
        half = T((k*gap, 0, l1+l2+lift)) @ R(-k*phi, 4, 'Z')
        # Clicking on: down onto the plate 12 mm uphill of the lock, then slide.
        q = t-CLICK; off = T((12*(1-ease(q, 2.2, 3)), 0, 150*(1-ease(q, 1.1, 2.1)))) if click else T((0, 0, 0))
        board = tilt(a); change = board @ tilt(20).inverted(); held = board @ off; st = held @ tilt(20).inverted()
        if k < 0: held, st = FLIP @ held @ FLIP, FLIP @ st @ FLIP
        studs[s].matrix_world = half @ st; studs[s].hide_render = pack
        if k < 0: change, board = FLIP @ change @ FLIP, FLIP @ board @ FLIP
        parts['saddle', s].matrix_world = half @ change
        for p in moving: parts[p, s].matrix_world = half @ held
        up = rise((a-20)/5); up = up if k > 0 else FLIP @ up @ FLIP
        o = parts['frame', 20, s]; o.matrix_world = half @ up; o.hide_render = pack
        ground = T((k*gap, 0, 0)) @ R(-k*phi, 4, 'Z')
        o = parts['wedge', 25, s]; o.matrix_world = ground @ T((-k*260*in25, 0, 45*in25)); o.hide_render = in25 > .995 or pack
    for q in (0, 1):
        for i in range(3):
            bars[q][i].matrix_world = rubber[q][i].matrix_world = T(((-222 if high else -342)+228*i, -138*cos(phi)*q, 0))
            bars[q][i].hide_render = rubber[q][i].hide_render = pack or (high and i == 2)
    m = ease(t, 5.1, 6.2); mz = 9.5+420*(1-m); my = -90
    base.hide_render = lid.hide_render = t < 5.1 or BUILD <= t < BUILD+4.3 or click
    if high:
        # The riser goes together in the order you would build it.
        for name, at, way in (('rear', .3, (0, 260, 0)), ('panels', 1.2, (0, 0, 260)), ('pins', 2.1, None), ('tie', 2.5, (0, 0, 260)), ('shelf', 3.3, (0, -60, 220))):
            e = 1-ease(t, BUILD+at, BUILD+at+.9); o = riser[name]
            o.hide_render = pack or click or t < BUILD+at or (name == 'pins' and e > .3)
            o.matrix_world = T(V(way)*e) if way else T((0, 0, 0))
        mz = 300*(1-ease(t, BUILD+4.3, BUILD+5.5))
    else:
        for o in riser.values(): o.hide_render = True
    for o in extras: o.hide_render = not pack
    for (kind, *_), o in parts.items():
        if kind not in ('frame', 'wedge'): o.hide_render = pack
    if pack:
        for i, name in enumerate(ORDER):
            at = PACK+.2+i*.24; e = 1-ease(t, at, at+.5); packed[name].hide_render = t < at; packed[name].matrix_world = T((0, 0, 260*e))
        straps.hide_render = t < PACK+6; case.matrix_world = T((0, 0, 0)); case.hide_render = t < PACK+6.2
        for (kind, *_), o in parts.items(): o.hide_render = True
        base.hide_render = lid.hide_render = t < PACK+6.2
    if pack: mz, my = 1.5, -20
    side = 350 if pack else 0
    # Raised, the laptop leans 8 degrees toward the front, like the riser's top edge.
    lean = T((0, -20, 210-248.1*sin(radians(8))+mz)) @ R(radians(8), 4, 'X') @ T((0, 124.05, 1.5)) if high and not pack else T((side, my, mz))
    base.matrix_world = lean
    opened = 0 if pack or not high else 113*ease(t, BUILD+5.6, BUILD+7)
    lid.matrix_world = lean @ T((0, 124, 12)) @ R(-radians(opened), 4, 'X')
    for o in people: o.hide_render = not late
    if pack:
        e = ease(t, PACK+5.4, PACK+6.8); ang = radians(-118+26*ease(t, PACK, END)); at = V((0, -20, 25)); rad = 560+640*e
        co.location = at+V((rad*cos(ang), rad*sin(ang), 430+330*e)); cam.lens = 42
    elif click:
        e = ease(t, CLICK, PACK); ang = radians(250+14*e); at = V((-215, -65, 105))
        co.location = at+V((560*cos(ang), 560*sin(ang), 330)); cam.lens = 42
    elif high and not late:
        e = ease(t, BUILD, SCENE); ang = radians(-125+38*e); at = V((0, 20, 110+70*e))
        r = 1150+230*e; co.location = at+V((r*cos(ang), r*sin(ang), 470)); cam.lens = 38
    elif not late:
        # Slow drift, and closer for the frame swap.
        c = ease(t, 10.6, 11.8); ang = radians(-90-16+20*ease(t, 0, 10.6)-38*c)
        rad = 1130-130*c; at = V((-40*c, -60, 30+45*c))
        co.location = at+V((rad*cos(ang), rad*sin(ang), 760-420*c)); cam.lens = 42
    else:
        if t < CLOSE:
            e = ease(t, SCENE-1, CLOSE+1); ang = radians(160+70*e); at = V((0, -150, 90))
            co.location = at+V((2480*cos(ang), 2480*sin(ang), 560+120*e)); cam.lens = 36
        else:
            e = (t-CLOSE)/(END-CLOSE); ang = radians(128+34*e); at = V((-160, -72, 88))
            co.location = at+V((430*cos(ang), 430*sin(ang), 270)); cam.lens = 42
        skeleton(t-SCENE, phi)
    co.rotation_euler = (at-co.location).to_track_quat('-Z', 'Y').to_euler()

def skeleton(t, phi):
    tr4 = lambda m: Matrix(m.tolist()); B = sk.HOME
    pose = body.trunk(pitch=-7+2.5*sin(t*.9), yaw=7*sin(t*.55), breathe=.5*sin(t*1.5)); body.leg(pose)
    kb = np.array(T((-168, 0, 0)) @ R(-phi, 4, 'Z') @ tilt(25))
    for s in 'LR':
        q = dict(pose); lift = {f: finger(s, f, t) for f in range(5)}; drift = 1.2*sin(t*1.9+(s == 'R'))
        body.arm(q, kb, (B['wrist'][0], B['wrist'][1], B['wrist'][2]+drift), (B['knuckle'][0]+drift, B['knuckle'][1], B['knuckle'][2]+drift),
                 [(u, y, z+lift[i+1]) for i, (u, y, z) in enumerate(B['tips'])], (*B['thumb'][:2], B['thumb'][2]+lift[0]*.7))
        for n, m in q.items():
            if n in pose and n[-1] != 'L': bones[n].matrix_world = tr4(m)
            elif n[-1] == 'L': bones[n[:-1]+s].matrix_world = tr4(m) if s == 'L' else FLIP @ tr4(m) @ FLIP
        for f in range(5):
            o = parts[('key', f), s]; low = min(0, lift[f]*(.7 if f == 0 else 1))
            m = tr4(kb) @ T((0, 0, low)); o.matrix_world = m if s == 'L' else FLIP @ m @ FLIP

S.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try: pr.compute_device_type = kind; pr.get_devices(); break
    except TypeError: pass
for d in pr.devices: d.use = d.type != 'CPU'
print('devices', [(d.name, d.type) for d in pr.devices if d.use])
S.cycles.device = 'GPU'; S.cycles.samples = 40; S.cycles.use_denoising = True; S.cycles.denoiser = 'OPTIX'; S.cycles.max_bounces = 5
S.render.use_persistent_data = True; S.render.resolution_x, S.render.resolution_y = 1280, 720; S.view_settings.view_transform = 'AgX'; S.view_settings.exposure = .45
OUT.mkdir(parents=True, exist_ok=True)
for f in range(FIRST, min(LAST, int(END*FPS)), STEP):
    pose(f/FPS); S.render.filepath = str(OUT/f'{f:04d}.png'); bpy.ops.render.render(write_still=True)
