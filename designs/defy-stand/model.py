"""Modular stand for the Dygma Defy. Millimeters. Run with Python 3.13 + bpy + shapely:
  uv run --no-project --python 3.13 --with bpy --with shapely python model.py [--angles 10 20 30] [--gap 365]
Writes print-oriented STLs to out/ and an assembly to out/assembly/.

u runs from the outer edge of a half to its inner (thumb) edge, y from its top edge to the palm edge.
Defy sizes come from Dygma's public scale drawing, set to the published 19.5 mm M3 spacing.
"""
import argparse, json
from math import cos, sin, radians, asin, degrees
from pathlib import Path
import bpy, bmesh
from mathutils import Matrix, Vector
from shapely import Polygon, box
from shapely.affinity import scale as scaled

ap = argparse.ArgumentParser()
ap.add_argument('--angles', type=int, nargs='+', default=[20], help='angles that get their own frames; 25 is a 20 frame on a 5 degree wedge')
ap.add_argument('--show', type=int, default=20)
ap.add_argument('--out', default='out')
ap.add_argument('--gap', type=float, default=364)
ap.add_argument('--turn', type=int, default=1, help='holes between the top and palm pegs, about 5 degrees each')
ap.add_argument('--bars', type=int, default=3, help='bars per rail; 2 is the small-table setup')
A = ap.parse_args()
OUT = Path(__file__).resolve().parent / A.out
(OUT / 'assembly').mkdir(parents=True, exist_ok=True)

HOLES = [(u, y) for u in (74.1, 93.6) for y in (90.5, 110.0)]   # M3, 19.5 mm apart
INNER = 164.4                 # thumb cluster edge
RAILS = (38., 176.)           # y of the two frames
U0, U1 = 15., 120.            # frame contact along u
GRIP = 4.                     # plate under each screw head: M3x8 leaves 4 mm of thread
T, PLAY = 14., .2             # frame thickness, sliding play per side
WALL, CH = 4.9, 8.            # channel wall, channel depth
H0 = 10.                      # frame height at the outer end
BAR = (228., 36., 8.)
PITCH = 12.                   # one hole of offset turns a half by asin(12/138), about 5 degrees
PEG, PEGZ, PEGX, FIT = 4.5, 6.5, 50., .25   # radius, length, place along the frame, play
PEGC = 4.                     # peg axis above the print bed
PIN = (10., 4.3, 2.4)          # lock pin: from the outer end, below the contact face, hole radius
SHIM, SHIMH, CHEEK = 5, 8.6, 3.   # wedge angle, its height at the peg, side cheek that keeps the frame straight on it
LOCK, SLIDE = 2., 12.         # keyhole: lip thickness that holds the studs, travel to lock
FEET = [(x, y) for x in (8., 220.) for y in (-12.5, 12.5)]   # small holes for rubber feet, clear of every peg
CROSS = (42., 66., 150., 174.)          # holes that take a pin from the bar's side: places for the riser and the trackpad on a two-bar rail
HOLE_X = [18 + PITCH * i for i in range(17)]    # 18..210, in step across the joints


def solid(rings):
    n = len(rings[0]); v = [p for r in rings for p in r]
    f = [tuple(reversed(range(n)))]
    for i in range(1, len(rings)):
        for j in range(n):
            a, b = (i-1)*n+j, (i-1)*n+(j+1) % n
            f.append((a, b, b+n, a+n))
    f.append(tuple(range(len(v)-n, len(v))))
    m = bpy.data.meshes.new('part'); m.from_pydata(v, [], f); m.update()
    # Cutters must face outward, whichever way their rings were drawn.
    if sum(Vector(v[t.vertices[0]]).dot(Vector(v[t.vertices[1]]).cross(Vector(v[t.vertices[2]])))
           for t in (m.calc_loop_triangles() or m.loop_triangles)) < 0: m.flip_normals()
    o = bpy.data.objects.new('part', m); bpy.context.collection.objects.link(o)
    return o


def prism(shape, lo, hi):
    assert shape.geom_type == 'Polygon' and shape.is_valid and not shape.interiors, shape.geom_type
    p = list(shape.exterior.coords)[:-1]
    if not shape.exterior.is_ccw: p.reverse()
    return solid([[(x, y, z) for x, y in p] for z in (lo, hi)])


def move(o, m):
    o.data.transform(m)
    if m.determinant() < 0: o.data.flip_normals()
    return o


def boolean(a, b, op='DIFFERENCE'):
    bpy.context.view_layer.objects.active = a
    m = a.modifiers.new('b', 'BOOLEAN'); m.operation, m.solver, m.object = op, 'EXACT', b
    assert 'FINISHED' in bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(b, do_unlink=True)
    m = bmesh.new(); m.from_mesh(a.data)
    bmesh.ops.remove_doubles(m, verts=m.verts, dist=1e-4)
    bmesh.ops.triangulate(m, faces=m.faces)
    bmesh.ops.dissolve_degenerate(m, edges=m.edges, dist=1e-4)
    m.to_mesh(a.data); m.free()
    return a


def soft(s, r): return s.buffer(-r).buffer(r, quad_segs=8)
def disc(x, y, r): return Polygon([(x + r*cos(radians(a)), y + r*sin(radians(a))) for a in range(3, 363, 6)])


DOCK, DOCKD, DOCKZ = (45., 110.), 12., 9.     # sockets for the trackpad's dock: u, depth, floor


def saddle(dock=False):
    """Keyboard face at z=0, channels up. This is the half whose outer edge is at u=0."""
    w = T/2 + PLAY + WALL
    end = U1 + 6
    o = prism(soft(box(U0, RAILS[0]-w, end, RAILS[0]+w), 3), 0, GRIP+CH)
    boolean(o, prism(soft(box(U0, RAILS[1]-w, end, RAILS[1]+w), 3), 0, GRIP+CH), 'UNION')
    boolean(o, prism(box(58, RAILS[0], 118, RAILS[1]), 0, GRIP), 'UNION')
    for u in (58, 112):
        boolean(o, prism(box(u, RAILS[0]+w-1, u+6, RAILS[1]-w+1), 0, GRIP+CH), 'UNION')
    for y in RAILS:
        h = T/2 + PLAY
        sec = [(-h, GRIP), (h, GRIP), (h, GRIP+2), (h-3, GRIP+5), (h, GRIP+8), (h+.2, GRIP+8.2),
               (-h-.2, GRIP+8.2), (-h, GRIP+8), (-h+3, GRIP+5), (-h, GRIP+2)]
        boolean(o, solid([[(u, y+a, z) for a, z in sec] for u in (U0-5, U1)]))
    # Keyholes: studs stay on the keyboard, drop in, and slide downhill to lock. Weight and typing hold them there.
    for y in sorted({y for _, y in HOLES}):
        us = sorted({u for u, _ in HOLES})
        boolean(o, prism(box(us[0]-3.75, y-3.75, us[-1]+SLIDE, y+3.75).union(disc(us[0], y, 3.75)), -1, GRIP+1))
        boolean(o, prism(box(us[0]-5.8, y-5.8, us[-1]+SLIDE, y+5.8), LOCK, GRIP+1))
        for u in us: boolean(o, prism(disc(u+SLIDE, y, 5.8), -1, GRIP+1))
    if dock:                                              # same dovetail as the bars; the keyboard on top keeps the dock down
        edge = RAILS[0]-w
        for u in DOCK:
            boolean(o, prism(soft(box(u-13.5, edge-DOCKD, u+13.5, edge+3), 2), 0, GRIP+CH), 'UNION')
            boolean(o, solid([[(u+x, edge-DOCKD+y, z) for y, x in list(tail(0, g).exterior.coords)[:-1]] for z, g in ((-.1, .5), (DOCKZ, 0.))]))
    for y in RAILS:                                       # lock pin through both channel walls
        boolean(o, move(prism(disc(U0+PIN[0], -GRIP-PIN[1], PIN[2]), -w-1, w+1), Matrix.Translation((0, y, 0)) @ Matrix.Rotation(radians(90), 4, 'X') @ Matrix.Diagonal((1, -1, 1, 1))))
    return o


def profile(deg):
    t = radians(deg); S = U1 - U0 - .3
    c, s = cos(t), sin(t)
    top = (S*c, H0 + S*s); lip = (top[0] + 12*s, top[1] - 12*c); B = lip[0]
    body = Polygon([(0, 0), (B, 0), lip, top, (0, H0)])
    # Keep a solid band behind the sliding rail and all round the outside.
    band = Polygon([(-9, H0-9*s/c-17/c), (400, H0+400*s/c-17/c), (400, -50), (-9, -50)])
    core = body.buffer(-10).intersection(band)
    windows = []
    if core.area > 250:
        mid = core.centroid.x
        parts = [core] if core.area < 1300 else [core.intersection(box(-9, -9, mid-4, 400)),
                                                core.intersection(box(mid+4, -9, 400, 400))]
        windows = [soft(p, 3) for p in parts if soft(p, 3).area > 80]
    return body, windows, B


def frame(deg, right=False):
    """x along the bar, y up, z across the frame: this is also the print orientation."""
    body, windows, _ = profile(deg)
    o = prism(body.simplify(.001), 0, T)
    for w in windows: boolean(o, prism(w, -1, T+1))
    c, s = cos(radians(deg)), sin(radians(deg))
    boolean(o, prism(disc(PIN[0]*c+PIN[1]*s, H0+PIN[0]*s-PIN[1]*c, PIN[2]).union(disc((PIN[0]+.5)*c+PIN[1]*s, H0+(PIN[0]+.5)*s-PIN[1]*c, PIN[2])).convex_hull, -1, T+1))
    for z0, k in ((0, 1), (T, -1)):
        tri = [(1.8, z0-k*.2), (8.2, z0-k*.2), (5, z0+k*3)]
        o = boolean(o, solid([[(r*c + d*s, H0 + r*s - d*c, z) for d, z in (tri if k > 0 else tri[::-1])]
                              for r in (-40, 160)]))
    # One round peg, so the frame can turn on the bar. 45 degree flanks print without support.
    e = PEG*sin(radians(45)); low = PEGC - e
    ring = [(PEG*cos(radians(q)), PEGC+PEG*sin(radians(q))) for q in range(-45, 226, 5)]
    ring += [(-2.05, 0), (2.05, 0)]                       # flat on the bed, still inside the peg's circle
    peg = solid([[(PEGX+k*x, y, PEGC+k*(z-PEGC) if z > .01 else 0) for x, z in ring]
                 for y, k in ((-PEGZ, .86), (-PEGZ+1, 1), (1, 1))])
    boolean(o, peg, 'UNION')
    if right: move(o, Matrix.Diagonal((-1, 1, 1, 1)))
    cu = bpy.data.curves.new('n', 'FONT'); cu.body = f'{deg}'; cu.size = 6; cu.extrude = .6
    n = bpy.data.objects.new('n', cu); bpy.context.collection.objects.link(n)
    bpy.context.view_layer.update()
    m = bpy.data.meshes.new_from_object(n.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    label = bpy.data.objects.new('label', m); bpy.context.collection.objects.link(label)
    bpy.data.objects.remove(n, do_unlink=True)
    boolean(o, move(label, Matrix.Translation((-24 if right else 16, 1.8, T))))
    return o


def across(deg): return Matrix.Translation((PEGX, SHIMH, CHEEK)) @ Matrix.Rotation(radians(deg), 4, 'Z') @ Matrix.Translation((-PEGX, 0, 0))


def shim(right=False):
    """5 degree wedge. Pegs into the bar like a frame, and takes the frame's own peg. Prints on its side."""
    t = radians(SHIM); L = 102.; h = lambda x: SHIMH+(x-PEGX)*sin(t)/cos(t)
    o = prism(Polygon([(0, 0), (L, 0), (L, h(L)), (0, h(0))]), 0, CHEEK+T)
    boolean(o, prism(Polygon([(28, .5), (L-4, .5), (L-4, h(L-4)+5), (28, h(28)+5)]), 0, CHEEK-.15), 'UNION')
    # Socket for the frame's peg, square to the sloped top.
    boolean(o, move(prism(disc(PEGX, PEGC, PEG+FIT), 0, 9), across(SHIM) @ Matrix(((1, 0, 0, 0), (0, 0, 1, -6.8), (0, 1, 0, 0), (0, 0, 0, 1)))))
    boolean(o, move(prism(disc(PEGX, PEGC, PEG+FIT+.6), 0, 9), across(SHIM) @ Matrix(((1, 0, 0, 0), (0, 0, 1, -.7), (0, 1, 0, 0), (0, 0, 0, 1)))))
    for q in (60, 180, 300):                              # crush ribs: the wedge stays on the frame when a half is lifted
        x, z = PEGX+(PEG+FIT+.15)*cos(radians(q)), PEGC+(PEG+FIT+.15)*sin(radians(q))
        boolean(o, move(prism(disc(x, z, .5), 0, 4.6), across(SHIM) @ Matrix(((1, 0, 0, 0), (0, 0, 1, -6.9), (0, 1, 0, 0), (0, 0, 0, 1)))), 'UNION')
    ring = [(PEG*cos(radians(q)), PEGC+PEG*sin(radians(q))) for q in range(-45, 226, 5)] + [(-2.05, 0), (2.05, 0)]
    boolean(o, solid([[(PEGX+k*x, y, PEGC+k*(z-PEGC) if z > .01 else 0) for x, z in ring] for y, k in ((-PEGZ, .86), (-PEGZ+1, 1), (.6, 1))]), 'UNION')
    return move(o, Matrix.Diagonal((-1, 1, 1, 1))) if right else o


def stud():
    """Stays on the keyboard under a countersunk M3x8, which leaves 3.8 mm of thread. Prints with the wide side down."""
    o = boolean(prism(disc(0, 0, 5.5), 0, GRIP-LOCK), prism(disc(0, 0, 3.5), 1, GRIP+.2), 'UNION')
    boolean(o, prism(disc(0, 0, 1.7), -1, 9))
    return boolean(o, solid([[(r*cos(radians(q)), r*sin(radians(q)), z) for q in range(3, 363, 6)] for z, r in ((-.1, 3.2), (1.5, 1.6))]))


def plug():
    """Rubber stopper for one entry hole, so a lifted half cannot slide off its plate."""
    flange = disc(0, 0, 7.5).intersection(box(-6, -9, 6, 9)).union(soft(box(-6, -19, 6, 0), 2))      # flat sides clear the rib and the stud; a tab to pull
    return boolean(prism(flange, 0, 1.5), prism(disc(0, 0, 5.95), 1, 5), 'UNION')


def tail(x, grow):
    return Polygon([(x-1, -5-grow), (x, -5-grow), (x+10+grow, -8-grow), (x+10+grow, 8+grow), (x, 5+grow), (x-1, 5+grow)])


def bar():
    L, W, H = BAR
    s = box(0, -W/2, L, W/2).union(tail(L, 0)).difference(tail(0, .18))
    for x in HOLE_X: s = s.difference(disc(x, 0, PEG+FIT))
    for x, y in FEET: s = s.difference(disc(x, y, 2.5))
    outer = prism(Polygon(s.exterior), 0, H)
    for r in s.interiors: boolean(outer, prism(Polygon(r), -1, H+1))
    boolean(outer, prism(tail(0, .55), -1, .5))                                # the first layers spread; keep them out of the joint
    for x in CROSS:                                                            # pin hole from the near side, and room for its barbs
        boolean(outer, prism(box(x-1.9, -W/2-1, x+1.9, 9), H/2-1.7, H/2+1.7)); boolean(outer, prism(box(x-2.9, 6.2, x+2.9, W/2+1), H/2-1.7, H/2+1.7))
    return outer


def pad():
    """Rubber foot. The same part plugs in from below (desk) and from above (laptop rest)."""
    return boolean(prism(disc(0, 0, 5.2), 0, 1.5), prism(disc(0, 0, 2.6), 1, 5), 'UNION')


def pin():
    """Lock pin, printed lying down: stops the frames sliding out when a half is lifted."""
    s = box(0, -1.6, 29.5, 1.6).union(box(-3, -5, 0, 5))
    for k in (-1, 1): s = s.union(Polygon([(24.6, k*1.5), (24.9, k*2.5), (26.4, k*2.5), (29.5, k*1.3), (29.5, k*1)]))
    return prism(s.difference(box(16.5, -.6, 40, .6)), 0, 2.8)                 # split tip with two barbs


def export(o, path):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.wm.stl_export(filepath=str(path), export_selected_objects=True, forward_axis='Y', up_axis='Z')


def copy(o, m, name):
    c = o.copy(); c.data = o.data.copy(); bpy.context.collection.objects.link(c)
    move(c, m); export(c, OUT/'assembly'/f'{name}.stl'); bpy.data.objects.remove(c, do_unlink=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
flip = Matrix.Diagonal((-1, 1, 1, 1))
sad = saddle()
export(sad, OUT/'saddle-left.stl')
sadr = saddle(True)                                       # only the right plate takes the trackpad
other = sadr.copy(); other.data = sadr.data.copy(); bpy.context.collection.objects.link(other)
move(other, Matrix.Translation((141, 0, 0)) @ flip); export(other, OUT/'saddle-right.stl')
frames = {}
for a in sorted(A.angles):
    frames[a] = frame(a), frame(a, True)
    for o, side in zip(frames[a], ('left', 'right')): export(o, OUT/f'frame-{a}-{side}.stl')
b = bar(); export(b, OUT/'bar.stl')
shims = shim(), shim(True)
for o, side in zip(shims, ('left', 'right')): export(o, OUT/f'wedge-5-{side}.stl')
st = stud(); export(st, OUT/'stud.stl')
pg = plug(); export(pg, OUT/'plug-tpu.stl')
p = pad(); export(p, OUT/'pad-tpu.stl')
pn = pin(); export(pn, OUT/'pin.stl')

rows = json.load(open(Path(__file__).with_name('defy-outline.json')))
k = 14.9652/14.72
kb = Polygon([(r[1]*k, r[0]*k) for r in rows] + [(r[2]*k, r[0]*k) for r in rows[::-1]]).buffer(0)
kb = scaled(kb, 1, -1, origin=(0, 0))
keyrect = soft(scaled(box(20, 14, 150, 88), 1, -1, origin=(0, 0)), 3)

SPAN = RAILS[1] - RAILS[0]
TOTAL = A.bars*BAR[0]
X0 = -TOTAL/2 + (6 if A.bars % 2 == 0 else 0)     # keeps the holes symmetric about the middle
ALL = [i*BAR[0] + x + X0 for i in range(A.bars) for x in HOLE_X]


def base(deg): return deg if deg in frames else deg-SHIM
def rise(deg):
    """What the wedge does to a frame standing on the bar."""
    if deg in frames: return Matrix.Identity(4)
    up = Matrix.Translation((0, 0, BAR[2])) @ Matrix.Rotation(radians(90), 4, 'X'); return up @ across(SHIM) @ up.inverted()
def tilt(deg): return rise(deg) @ Matrix.Translation((0, 0, BAR[2]+H0)) @ Matrix.Rotation(-radians(base(deg)), 4, 'Y')


def turned(deg, n):
    """Left half about its top peg: the top edge turns toward the middle by n holes."""
    phi = asin(n*PITCH/SPAN)
    peg = Matrix.Translation((-PEGX, RAILS[0]-T/2+PEGC, 0))
    return Matrix.Rotation(-phi, 4, 'Z') @ peg, phi


def reach(deg, n):
    m = turned(deg, n)[0] @ tilt(deg) @ Matrix.Translation((-U0, 0, 0))
    pts = [(x, y, z) for x, y in kb.exterior.coords for z in (GRIP, GRIP+17)]
    pts += [(x, y, z) for x, y in keyrect.exterior.coords for z in (GRIP+17, GRIP+33)]
    return max((m @ Vector(q)).x for q in pts)


def places(deg, n):
    """Every top peg hole whose palm peg hole also exists, with the clear gap it gives."""
    holes = [round(h, 3) for h in ALL]
    return [(h, -2*(h + reach(deg, n))) for h in holes if h < 0 and all(round(q, 3) in holes for q in (h-n*PITCH, -h, n*PITCH-h))]


facts = {}
for a in (*frames, max(frames)+SHIM):
    facts[a] = {f'{degrees(asin(n*PITCH/SPAN)):.0f} deg turn': round(max([g for _, g in places(a, n)] or [0])) for n in range(7)}
a, n = A.show, A.turn
top, gap = min((q for q in places(a, n) if q[1] >= A.gap), key=lambda q: q[1], default=max(places(a, n), key=lambda q: q[1]))
spin, phi = turned(a, n)
facts['shown'] = {'tent': a, 'turn': round(degrees(phi), 1), 'gap': round(gap, 1), 'peg': top}
json.dump(facts, open(OUT/'facts.json', 'w'), indent=1); print(json.dumps(facts, indent=1))

for f in (OUT/'assembly').glob('*.stl'): f.unlink()
half = Matrix.Translation((top, 0, 0)) @ spin
for q, y in enumerate((0, -SPAN*cos(phi))):
    for i in range(A.bars):
        at = Matrix.Translation((X0 + i*BAR[0], y, 0)); copy(b, at, f'bar-{q}-{i}')
        for j, (fx, fy) in enumerate(FEET): copy(p, at @ Matrix.Translation((fx, fy, -1.5)), f'foot-{q}-{i}-{j}')
for y in RAILS:
    f = half @ Matrix.Translation((0, -y+T/2, BAR[2])) @ Matrix.Rotation(radians(90), 4, 'X')
    g = f @ across(SHIM) if a not in frames else f
    copy(frames[base(a)][0], g, f'frame-{int(y)}-L'); copy(frames[base(a)][1], flip @ g @ flip, f'frame-{int(y)}-R')
    if a not in frames: copy(shims[0], f, f'wedge-{int(y)}-L'); copy(shims[1], flip @ f @ flip, f'wedge-{int(y)}-R')
# Saddle: print z=GRIP is the contact with the frame. Turn it over, tilt, then place.
over = Matrix(((1, 0, 0, -U0), (0, -1, 0, 0), (0, 0, -1, GRIP), (0, 0, 0, 1)))
place = half @ tilt(a)
for y in RAILS:
    lie = Matrix.Translation((PIN[0], -y+T/2+PLAY+WALL+.1, -PIN[1])) @ Matrix(((0, 1, 0, 0), (-1, 0, 0, 0), (0, 0, 1, -1.4), (0, 0, 0, 1)))
    copy(pn, place @ lie, f'pin-{int(y)}-L'); copy(pn, flip @ place @ lie, f'pin-{int(y)}-R')
for i, (u, y) in enumerate(HOLES):
    at = place @ over @ Matrix.Translation((u, y, GRIP+.2)) @ Matrix.Diagonal((1, 1, -1, 1))
    copy(st, at, f'stud-{i}-L'); copy(st, flip @ at, f'stud-{i}-R')
at = place @ over @ Matrix.Translation((HOLES[-1][0]+SLIDE, HOLES[0][1], GRIP+1.5)) @ Matrix.Diagonal((1, 1, -1, 1))
copy(pg, at, 'plug-L'); copy(pg, flip @ at, 'plug-R')
copy(sad, place @ over, 'saddle-L'); copy(sadr, flip @ place @ over, 'saddle-R')
body = prism(kb, GRIP, GRIP+17); keys = prism(keyrect, GRIP+17, GRIP+33)
palm = prism(soft(scaled(box(12, 130, 122, 205), 1, -1, origin=(0, 0)), 12), GRIP+17, GRIP+25)
for n, o in (('defy', body), ('keys', keys), ('palm', palm)):
    m = place @ Matrix.Translation((-U0, 0, 0)); copy(o, m, f'{n}-L'); copy(o, flip @ m, f'{n}-R')
mac = prism(box(-355.7/2, -248.1/2, 355.7/2, 248.1/2).buffer(-12).buffer(12), 0, 16.8)
for q in (0, 1):
    if A.bars == 3:                                       # rubber on top of the middle bar
        for x in (-106, 106): copy(p, Matrix.Translation((x, -SPAN*cos(phi)*q-12.5, BAR[2]+1.5)) @ Matrix.Diagonal((1, 1, -1, 1)), f'foot-top-{q}-{x}')
# The laptop sits 24 mm toward the hands, so an open lid stays over the far bar.
copy(mac, Matrix.Translation((0, -SPAN*cos(phi)/2-24, BAR[2]+1.5)), 'mac')
