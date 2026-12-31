"""Few-part version: one solid stand per half, one-piece trackpad easel, three-piece laptop riser. No rails, pegs or pins.
  uv run --no-project --python 3.13 --with bpy --with shapely python simple.py
Plate space as in model.py: u from the outer edge, y toward the palm, z away from the keyboard. Every part prints without support."""
import sys
from pathlib import Path
from math import radians, sin, cos, tan, degrees, atan
H = Path(__file__).resolve().parent; sys.argv_ = sys.argv[1:]
sys.argv = ['model.py', '--out', 'out/simple25' if '25' in sys.argv_ else 'out/simple']; src = (H/'model.py').read_text(encoding='utf8')
exec(compile(src, 'base', 'exec'))
for f in OUT.glob('*.stl'): f.unlink()                    # only this version's parts stay in the folder
U0 = 5.; DEG = 25 if '25' in sys.argv_ else 20; TILT = radians(DEG); D0 = 13.                             # printed tilt, depth of the stand at its outer end
Y0, Y1, IN = 26., 196., 10.                              # stand from top edge to palm; the inner wall leans out by IN
UE = 126.; WALLS = 5.; BUMP = 2.                         # stick-on rubber dots
g = lambda u: D0+(u-U0)*tan(TILT)                        # sole
xz = lambda pts, y0, y1: solid([[(u, y, z) for u, z in pts] for y in (y0, y1)])
yz = lambda pts, u0, u1: solid([[(u, y, z) for y, z in pts] for u in (u0, u1)])
ZE = g(UE+IN); lean = lambda z: UE+IN*z/ZE
POSTS = [(U0+7, Y0+7), (U0+7, Y1-7), (UE+IN-10, Y0+8), (UE+IN-10, Y1-8)]
# Link: two flat boards under the laptop. Board A lies on the desk and carries pegs, board B lies on it and has the holes.
# Board space: x toward the middle from the palm-side peg, y toward the top edge, z up from the underside of A.
TA, TB = 4., 5.; TL = TA+TB; PR, PF, PL = 4., .15, 4.6; PX = (UE+IN-10-U0)/cos(TILT); PY = (Y1-8, Y0+8); PS = PY[0]-PY[1]
TURNS = (0, 5, 10, 15); TIP = 233.; ROWS = (-6.5, 89.5); STEP = 12.; LAST = 225.; APEGS = (225., 213., 129., 57.); LOCKX, LOCKY = (195., 207., 219.), (0., 83.); PILOTS = [39.+36*i for i in range(6)]; BHOLES = [LAST-STEP*i for i in range(18)]
from shapely import LineString
from shapely.ops import unary_union

SOLE = Matrix.Rotation(-TILT, 4, 'Y') @ Matrix.Diagonal((1, -1, -1, 1)) @ Matrix.Translation((-U0, 0, -D0))   # sole on z=0, outer edge at x=0
def ring_(r, z): return [(r*cos(radians(q)), r*sin(radians(q)), z) for q in range(3, 363, 6)]
def peg_(r, h, root): return solid([ring_(r, -root), ring_(r, h-.8), ring_(r-.8, h)])        # z up, lead-in at the tip

def board(b):
    sil = Polygon([(-9, -17), (TIP, -17), (TIP, 100), (66, 100), (50, 132), (50, 163), (-9, 163)])       # the narrow body lets a stand share the plate
    zig = LineString([(4, -4), (52, 87), (100, -4), (148, 87), (196, -4), (244, 87)]).buffer(5); wins = box(14, 4.5, TIP-10, 78.5).difference(zig)
    lo, hi = (TA, TL) if b else (0, TA); o = prism(soft(sil, 2), lo, hi)
    for w in wins.geoms:
        if soft(w, 2.5).area > 150: boolean(o, prism(soft(w, 2.5), -1, TL+1))
    for q in (box(-9, -17, 8, 9), box(-9, 136, 50, 163)): boolean(o, prism(soft(q, 2), 0, TL), 'UNION')          # full height only where a stand rests
    spots = [(0, 0)]+[(PS*sin(radians(t)), PS*cos(radians(t))) for t in TURNS]
    R_ = PR+PF
    # Socket, open at the top; its floor is a cone, so it prints either way up. A countersunk M3x8 comes from below, flush.
    for x, y in spots: boolean(o, move(solid([ring_(q, z) for q, z in ((3.3, -.01), (1.7, 1.6), (1.7, 1.7), (R_, 4.15), (R_, TL-.6), (R_+.65, TL+.05))]), Matrix.Translation((x, y, 0))))
    for y in ROWS:
        if b:
            for x in BHOLES: boolean(o, move(solid([ring_(q, z) for q, z in ((R_+.65, TA-.05), (R_, TA+.6), (R_, TL-.6), (R_+.65, TL+.05))]), Matrix.Translation((x, y, 0))))
        else:
            for x in APEGS: boolean(o, move(peg_(PR, TB-.1, 1.5), Matrix.Translation((x, y, TA))), 'UNION')
    for y in LOCKY:                                       # two countersunk M3x8 from below hold the boards together
        if b:
            for x in PILOTS: boolean(o, prism(disc(x, y, 1.3), -1, TL+1))
        else:
            for x in LOCKX: boolean(o, move(solid([ring_(q, z) for q, z in ((3.3, -.01), (1.7, 1.6), (1.7, TA+1))]), Matrix.Translation((x, y, 0))))
    return o

SCREWS = ((50., 11.), (124., 11.))                        # u and depth of the shelf's two screws in the stand's far wall
PILOT = []
def stand():
    o = solid([[(U0, Y0, z), (lean(z), Y0, z), (lean(z), Y1, z), (U0, Y1, z)] for z in (0, ZE+1)])
    w = WALLS                                             # hollow, open at the sole
    boolean(o, solid([[(U0+w, Y0+w, z), (lean(z)-w, Y0+w, z), (lean(z)-w, Y1-w, z), (U0+w, Y1-w, z)] for z in (4, ZE+9)]))
    for u in (58, 113): boolean(o, prism(box(u, Y0+1, u+5, Y1-1), 0, 14), 'UNION')
    for u, y in POSTS[2:]: boolean(o, prism(soft(box(u-7, y-7, UE-.5, y+7), 2), 0, ZE+1), 'UNION'); boolean(o, solid([[(u-7, y-7, z), (lean(z)-.2, y-7, z), (lean(z)-.2, y+7, z), (u-7, y+7, z)] for z in (0, ZE+1)]), 'UNION')
    for u, y in POSTS[:2]: boolean(o, prism(box(u-6.9, y-6.9, u+7, y+7), 0, ZE), 'UNION')
    boolean(o, xz([(-60, g(-60)), (300, g(300)), (300, 300), (-60, 300)], -50, 400))   # sole
    S_ = SOLE.inverted()                                  # the inner end stands on the link board: cut that much shorter, with two pegs into the board
    boolean(o, move(prism(box(76, -300, 300, 100), -.01, 60), S_ @ Matrix.Translation((0, 0, TL-60))))
    for y in PY: boolean(o, move(peg_(PR, PL, 1.5), S_ @ Matrix.Translation((PX, -y, TL)) @ Matrix.Diagonal((1, -1, -1, 1))), 'UNION')
    PILOT.append(S_)
    # Windows: every roof is a 45 degree peak, so nothing hangs while printing.
    def house(a0, a1, z0, z1): r = (a1-a0)/2; return [(a0, z0), (a1, z0), (a1, max(z0+1, z1-r)), (a0+r, z1), (a0, max(z0+1, z1-r))]
    for a, b in ((70, 110),): boolean(o, xz(house(a, b, 17, g(a)-7), Y0-20, Y0+w+1)); boolean(o, xz(house(a, b, 14, g(a)-7), Y1-w-1, Y1+20))
    for a, b in ((46, 84), (92, 130), (138, 176)): boolean(o, yz(house(a, b, 14, ZE-17), 108+10, UE+30))
    for a in ((23, 48, 55, 84), (23, 88, 55, 134), (23, 138, 55, 186), (66, 48, 110, 80), (66, 121, 110, 150), (66, 155, 110, 186)): boolean(o, prism(soft(box(*a), 4), -1, 5))   # weight out of the plate
    for y in PY: boolean(o, move(prism(disc(0, 0, 1.3), -3.6, 9), PILOT[-1] @ Matrix.Translation((PX, -y, TL)) @ Matrix.Diagonal((1, -1, -1, 1))))
    for u, z in SCREWS: boolean(o, move(prism(disc(0, 0, 1.3), -1, WALLS+2), Matrix(((1, 0, 0, u), (0, 0, 1, Y0), (0, 1, 0, z), (0, 0, 0, 1)))))   # trackpad shelf
    for y in sorted({y for _, y in HOLES}):                # the same click-on keyholes
        us = sorted({u for u, _ in HOLES})
        boolean(o, prism(box(us[0], y-3.65, us[-1]+SLIDE, y+3.65).union(disc(us[0], y, 3.65)).difference(unary_union([disc(u+1.9, y+k*(3.37+1), 1.) for u in us for k in (-1, 1)])), -1, GRIP+1))
        boolean(o, prism(box(us[0]-5.8, y-5.8, us[-1]+SLIDE, y+5.8), LOCK, GRIP+1))
        for u in us: boolean(o, prism(disc(u+SLIDE, y, 5.8), -1, GRIP+1))
    return o

# --- trackpad shelf: low behind the number row, glass 25 degrees to the keyboard. a runs away from the hands, n up from the plate.
TW, TD, T0_, T1_, FACE = 160., 115., 4.9, 10.9, 25.
BASE = FACE-degrees(atan((T1_-T0_)/TD)); c, s = cos(radians(BASE)), sin(radians(BASE))
EDGE, RISE = 2., 34.; qx, qy = EDGE+T0_*s, RISE-T0_*c; line = lambda d, n=0.: (qx+d*c-n*s, qy+d*s+n*c)
UA, UB, BACK, SW = -4., 142., 92., 4.6
def shelf():
    """One profile, extruded along u and printed standing on its outer end. Two screws hold it to the stand; its leg stands on the desk."""
    P4 = lambda *q: Polygon([line(*p) for p in q]); top = TD+.6; A0 = -Y0+.3
    slab_ = P4((-3., -SW), (top+3.6, -SW), (top+3.6, 0), (-3., 0)); lo = P4((-3., -1), (-.2, -1), (-.2, 3.2), (-3., 2.4)); hi = P4((top, -1), (top+3.6, -1), (top+3.6, 6), (top, 6))
    y_ = lambda a: qy+(a-qx)*s/c-SW/2/c                    # middle of the slab at a
    front = box(5, -5, 5+SW, y_(5)); rear = box(BACK-SW, -130, BACK, y_(BACK)); base_ = box(A0, -6, BACK, -.4); tab = box(A0, -30, A0+SW, -1)
    ring = unary_union([slab_, lo, hi, front, rear, base_, tab]).buffer(-.02).buffer(.02).simplify(.01); holes = [q for q in ring.interiors if Polygon(q).area > 50]; assert len(holes) == 1
    o = prism(Polygon(ring.exterior), UA, UB); boolean(o, prism(Polygon(holes[0]), UA-1, UB+1))
    boolean(o, prism(P4((-3, -1), (top+3, -1), (top+3, T1_-1.5), (-3, T0_-1.5)), UA, -.5), 'UNION')      # the trackpad rests against this end
    P = Matrix(((0, 0, 1, 0), (-1, 0, 0, 0), (0, -1, 0, 0), (0, 0, 0, 1))); move(o, P)
    for u0, u1 in ((8, 26), (113, UB)):                      # full landing for each rubber dot
        boolean(o, solid([[(u, -BACK, g(u)-8), (u, -a, g(u)-8), (u, -a, g(u)+3), (u, -BACK, g(u)+3)] for u, a in ((u0, BACK-SW+.1), (u0+6, 83.), (u1, 83.))]), 'UNION')
    boolean(o, xz([(-60, g(-60)), (300, g(300)), (300, 400), (-60, 400)], -300, 100))                    # stands on its dots
    boolean(o, xz([(-60, max(6.1, 0)), (U0+(6.1+TL+3-D0)/tan(TILT), 6.1), (300, g(300)-TL-3), (300, 400), (-60, 400)], 5, 100))   # the tab stays clear of the link board
    boolean(o, xz([(28, g(28)-5), (119, g(119)-5), (129, g(129)+1), (300, 400), (28, 400)], -300, -40))      # two feet only
    def win(p, q, d0, d1, u0, u1):                            # flat bottom, 45 degree peak along u
        L = ((q[0]-p[0])**2+(q[1]-p[1])**2)**.5; e = ((q[0]-p[0])/L, (q[1]-p[1])/L); d1 = L+d1 if d1 <= 0 else d1; r_ = (d1-d0)/2
        boolean(o, move(prism(Polygon([(d0, u0), (d1, u0), (d1, u1-r_), (d0+r_, u1), (d0, u1-r_)]), -5, 5), P @ Matrix(((e[0], 0, e[1], p[0]), (e[1], 0, -e[0], p[1]), (0, 1, 0, 0), (0, 0, 0, 1)))))
    m_ = lambda d: line(d, -SW/2)
    win(m_(0), m_(TD), 14, 52, 10, 128); win(m_(0), m_(TD), 62, 100, 10, 128)
    win((BACK-SW/2, -1), (BACK-SW/2, y_(BACK)), 8, -10, 10, 126); win((16, -3), (BACK-SW-6, -3), .1, 30, 10, 126); win((16, -3), (BACK-SW-6, -3), 36, -.1, 10, 126)
    along = lambda u, z: Matrix(((1, 0, 0, u), (0, 0, 1, 0), (0, 1, 0, z), (0, 0, 0, 1)))
    for u, z in SCREWS:
        boolean(o, move(prism(disc(0, 0, 1.7), 5, 40), along(u, z))); boolean(o, move(solid([ring_(k, y) for k, y in ((3.3, -A0-SW-.01), (1.7, -A0-SW+1.6))]), along(u, z)))
        boolean(o, move(prism(Polygon([(-4, -4), (4, -4), (4, 4), (0, 8), (-4, 4)]) if 0 else disc(0, 0, 4.2), -BACK-9, -BACK+SW+9), along(u, z)))     # way in for the screwdriver
    return o

# --- laptop riser: two panels splayed like a V and one cross piece, half-lapped
BOOST, LEAN, PSI, RT = 210., radians(8), radians(10.5), 10.; MACY, XF, YF, YR = -20., 80., -28., 217.; TY, TH, TT = 150., 92., 8.
mz = lambda y: BOOST-248.1*sin(LEAN)+(y-MACY)*tan(LEAN)
def spot(k): return Matrix.Translation((k*(XF-YF*tan(PSI)*-1), 0, 0)) @ Matrix(((k*sin(PSI)/cos(PSI), 0, k, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
def place_panel(k):
    e = 1/cos(PSI); a = -k*PSI                              # drawing x is length along the panel
    return Matrix.Translation((k*XF, YF, 0)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix(((0, 0, 1, -RT/2), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
def panel():
    e = 1/cos(PSI); L = (YR-YF)*e; z = lambda x, n=0.: mz(YF+x/e)+n; f = (MACY-YF)*e
    s_ = Polygon([(26, 0), (L, 0), (L, 105), (L-8, 150), (L-8, z(L-8)), (f+.3, z(f)), (f+.3, z(f)+11), (0, z(f)+11), (0, z(f)-12), (26, z(f)-34)])
    wins = [soft(Polygon([(39, 14), (157, 14), (157, z(157)-15), (39, z(39)-17)]), 4), soft(Polygon([(197, 14), (L-12, 14), (L-12, 102), (L-20, z(L-20)-15), (197, z(197)-15)]), 4)]
    o = prism(s_, 0, RT)
    for w in wins: boolean(o, prism(w, -1, RT+1))
    return o
def cross():
    x = XF+(TY-YF)*tan(PSI); L = x+RT/2+6.5; o = prism(box(-L, 0, L, TH), 0, TT)
    boolean(o, prism(soft(box(-x+22, 15, -6, TH-15), 8), -1, TT+1)); boolean(o, prism(soft(box(6, 15, x-22, TH-15), 8), -1, TT+1)); return o
ZT = mz(TY-TT/2)-3; CR = Matrix(((1, 0, 0, 0), (0, 0, -1, TY+TT/2), (0, 1, 0, ZT-TH), (0, 0, 0, 1)))
def slab(t, x0, x1, z0, z1, d0): return prism(box(x0, z0, x1, z1), -d0, t+d0)
pl, cr = panel(), cross()
boolean(pl, move(slab(TT, -300, 300, TH/2-.2, 400, .15), place_panel(1).inverted() @ CR))           # panel slot opens upward
for k in (-1, 1): boolean(cr, move(slab(RT, 0, 400, -50, ZT-TH/2+.2, .15), CR.inverted() @ place_panel(k)))   # cross slot opens downward
pr = pl.copy(); pr.data = pl.data.copy(); bpy.context.collection.objects.link(pr); move(pr, Matrix.Translation((0, 0, RT)) @ Matrix.Diagonal((1, 1, -1, 1)))

def pair():
    """The two studs of one slot, joined by a web that runs in the slot."""
    o = stud(); q = stud(); move(q, Matrix.Translation((19.5, 0, 0))); boolean(o, q, 'UNION'); return boolean(o, prism(box(3, -2.25, 16.5, 2.25), 0, 2), 'UNION')
pr2 = pair(); sd = stand(); es = shelf(); ba, bb = board(0), board(1)
def out_(o, m, n): q = o.copy(); q.data = o.data.copy(); bpy.context.collection.objects.link(q); move(q, m); export(q, OUT/f'{n}.stl'); bpy.data.objects.remove(q, do_unlink=True)
I = Matrix.Identity(4); out_(sd, I, 'stand-left'); out_(sd, flip, 'stand-right')
out_(es, Matrix(((0, -1, 0, 0), (0, 0, 1, 0), (1, 0, 0, -UA), (0, 0, 0, 1))), 'shelf'); out_(ba, I, 'board-left'); out_(bb, flip @ Matrix.Diagonal((1, -1, -1, 1)), 'board-right'); out_(pr2, I, 'studs')
out_(pl, I, 'riser-left'); out_(pr, I, 'riser-right'); out_(cr, I, 'riser-cross')

# --- assemblies. A half stands on its rubber dots; the outer sole edge is the pivot for the 5 degree strip.
def put(folder, D, turn=10, laptop=False, riser=False, pad=True):
    """D: distance between the palm-side pegs of the two halves; a multiple of STEP away from the longest."""
    global OUT
    assert any(abs(D-LAST-x) < .01 for x in BHOLES) and D <= 2*LAST-12
    keep = OUT; OUT = OUT/folder; (OUT/'assembly').mkdir(parents=True, exist_ok=True)
    for f in (OUT/'assembly').glob('*.stl'): f.unlink()
    up = Matrix.Translation((0, 0, BUMP))
    BD = Matrix.Translation((-D/2, (14 if riser else 38)-PY[0], BUMP)); HL = Matrix.Translation((-D/2, (14 if riser else 38)-PY[0], 0)) @ Matrix.Rotation(-radians(turn), 4, 'Z') @ Matrix.Translation((-PX, PY[0], 0))
    A_ = HL @ up @ SOLE; edge = max((A_ @ Vector((x, -y, z))).x for x, y in kb.exterior.coords for z in (0, -17)); gap = -2*edge
    def screw(at, L, n):                                  # core of a countersunk M3, 2.5 mm; the thread bites in 2.6 to 3
        q = solid([ring_(k, z) for k, z in ((2.9, .02), (1.3, 1.62), (1.25, L))]); copy(q, at, n); bpy.data.objects.remove(q)
    for F, n in ((I, 'L'), (flip, 'R')):
        for i, (x, y) in enumerate(((0, 0), (PS*sin(radians(turn)), PS*cos(radians(turn))))): screw(F @ BD @ Matrix.Translation((x, y, 0)), 8, f'screw-{i}-{n}')
    for i, y in enumerate(LOCKY): screw(BD @ Matrix.Translation((next(x for x in LOCKX if min(abs(D-x-q) for q in PILOTS) < .01), y, 0)), 8, f'screw-b{i}')
    copy(ba, BD, 'board-L'); copy(bb, flip @ BD, 'board-R'); d = prism(disc(0, 0, 4), 0, BUMP)
    for sd_, F in (('L', I), ('R', flip)):
        for i, (x, y) in enumerate(((-3, -11.5), (-3, 142))+(((TIP-5, 18), (TIP-5, 60)) if sd_ == 'L' else ())): copy(d, F @ BD @ Matrix.Translation((x, y, -BUMP)), f'foot-b{i}-{sd_}')
    bpy.data.objects.remove(d)
    dots = [(u, y) for u, y in POSTS[:2]]
    for sd_, F in (('L', I), ('R', flip)):
        copy(sd, F @ A_, f'stand-{sd_}')
        for n, (z0, z1, sh) in {'defy': (0, 17, kb), 'keys': (17, 33, keyrect), 'palm': (17, 25, soft(scaled(box(12, 130, 122, 205), 1, -1, origin=(0, 0)), 12))}.items():
            b = prism(sh, z0, z1); copy(b, F @ A_ @ Matrix.Diagonal((1, -1, -1, 1)) , f'{n}-{sd_}'); bpy.data.objects.remove(b)
        for i, (u, y) in enumerate(HOLES[:2]): copy(pr2, F @ A_ @ Matrix.Translation((u, y, GRIP+.2)) @ Matrix.Diagonal((1, 1, -1, 1)), f'stud-{i}-{sd_}')
        dl = dots
        d = prism(disc(0, 0, 4), 0, BUMP)
        for i, (u, y) in enumerate(dl): copy(d, F @ A_ @ Matrix.Translation((u, y, g(u))) @ Matrix.Rotation(-TILT, 4, 'Y'), f'foot-{i}-{sd_}')
        bpy.data.objects.remove(d)
    if pad:
        copy(es, flip @ A_, 'shelf'); d = prism(disc(0, 0, 4), 0, BUMP)
        for i, u in enumerate((20, UB-6)): copy(d, flip @ A_ @ Matrix.Translation((u, -BACK+4.2, g(u))) @ Matrix.Rotation(-TILT, 4, 'Y'), f'foot-s{i}-R')
        bpy.data.objects.remove(d)
        for i, (u, z) in enumerate(SCREWS):
            q = solid([ring_(k, y) for k, y in ((2.9, .02), (1.3, 1.62), (1.25, 8))]); copy(q, flip @ A_ @ Matrix(((1, 0, 0, u), (0, 0, 1, Y0-.3-SW), (0, 1, 0, z), (0, 0, 0, 1))), f'bolt-{i}'); bpy.data.objects.remove(q)
        r_ = [(x, y) for x, y in list(box(0, 0, TW, TD).buffer(-6).buffer(6, quad_segs=6).exterior.coords)[:-1]]
        t = solid([[(x, *line(y, .1)) for x, y in r_], [(x, *line(y, T0_+(T1_-T0_)*y/TD+.1)) for x, y in r_]])
        copy(t, flip @ A_ @ Matrix(((1, 0, 0, 0), (0, -1, 0, 0), (0, 0, -1, 0), (0, 0, 0, 1))), 'trackpad'); bpy.data.objects.remove(t)
    if riser:
        for k, o in ((-1, pl), (1, pr)): copy(pl, place_panel(k), f'riser-panel-{k}') if k > 0 else copy(pr, place_panel(k), f'riser-panel-{k}')
        copy(cr, CR, 'riser-cross'); SL_ = Matrix(((1, 0, 0, 0), (0, cos(LEAN), -sin(LEAN), MACY+3.6), (0, sin(LEAN), cos(LEAN), mz(MACY)+2), (0, 0, 0, 1)))
        copy(mac, SL_ @ Matrix.Translation((0, 248.1/2, 0)), 'mac')
    elif laptop: copy(mac, Matrix.Translation((0, -85, BUMP+TL+BUMP)), 'mac')
    if laptop and not riser:                                         # open screen, 110 degrees, for the clash check
        b = prism(box(-355.7/2, 0, 355.7/2, 248), 0, 4.8); copy(b, Matrix.Translation((0, 34, BUMP+TL+BUMP+17.2)) @ Matrix.Rotation(radians(70), 4, 'X'), 'lid'); bpy.data.objects.remove(b)
    print(folder, 'tilt', DEG, 'turn', turn, 'clear gap', round(gap, 1)); json.dump({'edge': edge, 'gap': gap, 'A': [list(v) for v in flip @ A_], 'g': [D0, U0, tan(TILT)]}, open(OUT/'facts.json', 'w')); OUT = keep
put('desk', 342 if DEG == 20 else 330); put('mac', 438, laptop=True); put('up', 258, riser=True, pad=False)
for D_, t_ in ((246, 0), (246, 15), (438, 15), (330, 5)): put(f'lim-{D_}-{t_}', D_, t_)
print('sole inner depth', round(ZE, 1))
