"""Few-part version: one solid stand per half, one-piece trackpad easel, three-piece laptop riser. No rails, pegs or pins.
  uv run --no-project --python 3.13 --with bpy --with shapely python simple.py
Plate space as in model.py: u from the outer edge, y toward the palm, z away from the keyboard. Every part prints without support."""
import sys
from pathlib import Path
from math import radians, sin, cos, tan, degrees, atan
H = Path(__file__).resolve().parent; sys.argv_ = sys.argv[1:]
sys.argv = ['model.py', '--out', 'out/simple']; src = (H/'model.py').read_text(encoding='utf8')
exec(compile(src, 'base', 'exec'))
for f in OUT.glob('*.stl'): f.unlink()                    # only this version's parts stay in the folder
U0 = 5.; TILT = radians(20); D0 = 13.                             # printed tilt, depth of the stand at its outer end
Y0, Y1, IN = 26., 196., 10.                              # stand from top edge to palm; the inner wall leans out by IN
UE = 126.; WALLS = 5.; BUMP = 2.                         # stick-on rubber dots
g = lambda u: D0+(u-U0)*tan(TILT)                        # sole
xz = lambda pts, y0, y1: solid([[(u, y, z) for u, z in pts] for y in (y0, y1)])
yz = lambda pts, u0, u1: solid([[(u, y, z) for y, z in pts] for u in (u0, u1)])
ZE = g(UE+IN); lean = lambda z: UE+IN*z/ZE
POSTS = [(U0+7, Y0+7), (U0+7, Y1-7), (UE+IN-8, Y0+8), (UE+IN-8, Y1-8)]
# Link: two flat boards under the laptop. Board A lies on the desk and carries pegs, board B lies on it and has the holes.
# Board space: x toward the middle from the palm-side peg, y toward the top edge, z up from the underside of A.
TA, TB = 4., 5.; TL = TA+TB; PR, PF, PL = 4., .15, 4.6; PX = (UE+IN-8-U0)/cos(TILT); PY = (Y1-8, Y0+8); PS = PY[0]-PY[1]
TURNS = (0, 5, 10, 15); TIP = 241.; ROWS = (12., 124.); STEP = 12.; LAST = 233.; APEGS = (233., 209., 137., 65.); BHOLES = [LAST-STEP*i for i in range(19)]
LANDS = (7., 30.4, 53.8, 77.2, 100.6, 124.); GROOVE = (33., 38.4)                                     # y of the easel's hook

SOLE = Matrix.Rotation(-TILT, 4, 'Y') @ Matrix.Diagonal((1, -1, -1, 1)) @ Matrix.Translation((-U0, 0, -D0))   # sole on z=0, outer edge at x=0
def ring_(r, z): return [(r*cos(radians(q)), r*sin(radians(q)), z) for q in range(3, 363, 6)]
def peg_(r, h, root): return solid([ring_(r, -root), ring_(r, h-.8), ring_(r-.8, h)])        # z up, lead-in at the tip

def board(b):
    sil = Polygon([(-9, -17), (20, -17), (50, 2), (TIP, 2), (TIP, 134), (82, 134), (50, 163), (-9, 163)])
    zig = LineString([(10, 14), (62, 122), (114, 14), (166, 122), (218, 14), (246, 72)]).buffer(5); wins = box(12, 21.5, TIP-10, 114.5).difference(zig)
    lo, hi = (TA, TL) if b else (0, TA); o = prism(soft(sil, 2), lo, hi)
    for w in wins.geoms:
        if soft(w, 2.5).area > 150: boolean(o, prism(soft(w, 2.5), -1, TL+1))
    for q in (box(-9, -17, 8, 9), box(-9, 136, 50, 163)): boolean(o, prism(soft(q, 2), 0, TL), 'UNION')          # full height only where a stand rests
    spots = [(0, 0)]+[(PS*sin(radians(t)), PS*cos(radians(t))) for t in TURNS]
    for x, y in spots: boolean(o, prism(disc(x, y, PR+PF), -1, TL+1))
    for y in ROWS:
        if b:
            for x in BHOLES: boolean(o, prism(disc(x, y, PR+PF), -1, TL+1))
        else:
            for x in APEGS: boolean(o, move(peg_(PR, TB-.1, 1.5), Matrix.Translation((x, y, TA))), 'UNION')
    return o

def stand():
    o = solid([[(U0, Y0, z), (lean(z), Y0, z), (lean(z), Y1, z), (U0, Y1, z)] for z in (0, ZE+1)])
    w = WALLS                                             # hollow, open at the sole
    boolean(o, solid([[(U0+w, Y0+w, z), (lean(z)-w, Y0+w, z), (lean(z)-w, Y1-w, z), (U0+w, Y1-w, z)] for z in (4, ZE+9)]))
    boolean(o, prism(box(U0+1, Y0+1, UE, 43), 0, 12.5), 'UNION')                      # beam that takes the easel's hook
    for u in (58, 113): boolean(o, prism(box(u, Y0+1, u+5, Y1-1), 0, 14), 'UNION')
    for u, y in POSTS[2:]: boolean(o, prism(soft(box(u-7, y-7, UE-.5, y+7), 2), 0, ZE+1), 'UNION'); boolean(o, solid([[(u-7, y-7, z), (lean(z)-.2, y-7, z), (lean(z)-.2, y+7, z), (u-7, y+7, z)] for z in (0, ZE+1)]), 'UNION')
    for u, y in POSTS[:2]: boolean(o, prism(box(u-6.9, y-6.9, u+7, y+7), 0, ZE), 'UNION')
    boolean(o, xz([(-60, g(-60)), (300, g(300)), (300, 300), (-60, 300)], -50, 400))   # sole
    S_ = SOLE.inverted()                                  # the inner end stands on the link board: cut that much shorter, with two pegs into the board
    boolean(o, move(prism(box(76, -300, 300, 100), -.01, 60), S_ @ Matrix.Translation((0, 0, TL-60))))
    for y in PY: boolean(o, move(peg_(PR, PL, 1.5), S_ @ Matrix.Translation((PX, -y, TL)) @ Matrix.Diagonal((1, -1, -1, 1))), 'UNION')
    # Windows: every roof is a 45 degree peak, so nothing hangs while printing.
    def house(a0, a1, z0, z1): r = (a1-a0)/2; return [(a0, z0), (a1, z0), (a1, max(z0+1, z1-r)), (a0+r, z1), (a0, max(z0+1, z1-r))]
    for a, b in ((70, 110),): boolean(o, xz(house(a, b, 17, g(a)-7), Y0-20, Y0+w+1)); boolean(o, xz(house(a, b, 14, g(a)-7), Y1-w-1, Y1+20))
    for a, b in ((46, 84), (92, 130), (138, 176)): boolean(o, yz(house(a, b, 14, ZE-17), 108+10, UE+30))
    for a in ((23, 48, 55, 84), (23, 88, 55, 134), (23, 138, 55, 186), (66, 48, 110, 80), (66, 121, 110, 150), (66, 155, 110, 186)): boolean(o, prism(soft(box(*a), 4), -1, 5))   # weight out of the plate
    for y in sorted({y for _, y in HOLES}):                # the same click-on keyholes
        us = sorted({u for u, _ in HOLES})
        boolean(o, prism(box(us[0]-3.75, y-3.75, us[-1]+SLIDE, y+3.75).union(disc(us[0], y, 3.75)), -1, GRIP+1))
        boolean(o, prism(box(us[0]-5.8, y-5.8, us[-1]+SLIDE, y+5.8), LOCK, GRIP+1))
        for u in us: boolean(o, prism(disc(u+SLIDE, y, 5.8), -1, GRIP+1))
    # Hook groove. Its front rim stands on small lands, so it prints from the bed; they also stop the easel sliding along.
    boolean(o, prism(box(U0-9, GROOVE[0], UE+9, GROOVE[1]), -1, 9.2)); ends = [U0-9, *LANDS, UE+9]
    for i in range(len(ends)-1): boolean(o, prism(box(ends[i]+(2 if i else 0), Y0-9, ends[i+1]-(2 if i < len(ends)-2 else 0), GROOVE[0]+.1), -1, 3.6))
    return o

TW, TD, T0_, T1_, FACE = 160., 115., 4.9, 10.9, float(sys.argv_[sys.argv_.index('--lean')+1]) if '--lean' in sys.argv_ else 125.     # over 90 leans over the keys
BASE = FACE-degrees(atan((T1_-T0_)/TD)); c, s = cos(radians(BASE)), sin(radians(BASE))
EDGE, RISE = 6., 55.; qx, qy = EDGE+T0_*s, RISE-T0_*c; line = lambda d, n=0.: (qx+d*c-n*s, qy+d*s+n*c)
UA, UB, BACK, LEG, SW, FW = -4., 136., 72., 8., 4.6, 7.   # easel from the outer end to the inner, rear foot, thicknesses, front wall
from shapely import LineString
from shapely.ops import unary_union

def easel():
    """One profile, extruded along u and printed standing on its outer end. a runs away from the hands, n up."""
    P4 = lambda *q: Polygon([line(*p) for p in q]); top = TD+.6
    slab_ = P4((-3.6, -SW), (top+3.6, -SW), (top+3.6, 0), (-3.6, 0))
    lo = P4((-3.6, -1), (0, -1), (0, T0_+.5), (2.6, T0_+.6), (2.6, T0_+2.6), (-3.6, T0_+2.6)); hi = P4((top, -1), (top+3.6, -1), (top+3.6, T1_+2.6), (top-2.6, T1_+2.6), (top-2.6, T1_+.4), (top, T1_+.5))
    strut = LineString([(BACK-SW/2, -3), line(96, -SW/2)]).buffer(SW/2, cap_style='square')
    wall = Polygon([(FW, -5), (FW+SW, -5), (FW+SW, qy-5), line(-1, -SW/2), line(-3.4, 2), (FW, qy-9)])
    hook = Polygon([(-GROOVE[1]+.3, -.3), (0, -.3), (0, -3.3), (-GROOVE[0]-.3, -3.3), (-GROOVE[0]-.3, -8.8), (-GROOVE[1]+.3, -8.8)])
    ring = unary_union([q.buffer(0) for q in (slab_, lo, hi, strut, wall, hook, box(-Y0+.3, -6, BACK, -.3), box(BACK-LEG, -75, BACK, -2))]).difference(P4((0, 0), (top, 0), (top, T1_+.5), (0, T0_+.5))).buffer(-.02).buffer(.02).simplify(.01)
    holes = [r for r in ring.interiors if Polygon(r).area > 50]; assert len(holes) == 1, [(round(Polygon(r).area, 1), [round(v) for v in r.bounds]) for r in ring.interiors]                       # front wall, plate and brace close a triangle
    o = prism(Polygon(ring.exterior), UA, UB)
    for r in holes: boolean(o, prism(Polygon(r), UA-1, UB+1))
    boolean(o, prism(P4((-3, -1), (top+3, -1), (top+3, T1_+2), (-3, T0_+2)), UA, -.4), 'UNION')   # the trackpad slides in from the inner end and rests against this
    P = Matrix(((0, 0, 1, 0), (-1, 0, 0, 0), (0, -1, 0, 0), (0, 0, 0, 1))); move(o, P)      # now in plate space
    boolean(o, xz([(-60, D0-(60+U0)*tan(TILT+radians(5))), (U0, D0), (300, g(300)), (300, 300), (-60, 300)], -300, 100))
    boolean(o, xz([(30, g(30)-3), (118, g(118)-3), (121.5, g(121.5)+.5), (121.5, 300), (30, 300)], -300, -BACK+LEG+1))     # stands on its two ends only
    for u in LANDS: boolean(o, prism(box(u-2.3, Y0-.7, u+2.3, GROOVE[0]+.4), -1, 3.55))
    def win(p, q, d0, d1, u0, u1, n0, n1):                                        # window in the wall that runs from p to q; flat bottom, 45 degree peak along u
        L = ((q[0]-p[0])**2+(q[1]-p[1])**2)**.5; e = ((q[0]-p[0])/L, (q[1]-p[1])/L); d1 = L+d1 if d1 <= 0 else d1; r = (d1-d0)/2
        boolean(o, move(prism(Polygon([(d0, u0), (d1, u0), (d1, u1-r), (d0+r, u1), (d0, u1-r)]), n0, n1), P @ Matrix(((e[0], 0, e[1], p[0]), (e[1], 0, -e[0], p[1]), (0, 1, 0, 0), (0, 0, 0, 1)))))
    win(line(0), line(TD), 16, 72, 12, 122, -5, 5)
    win((BACK-SW/2, -3), line(96, -SW/2), 18, -34, 12, 122, -5, 5)
    win((FW+SW/2, 0), (FW+SW/2, qy), 6, 40, 8, 64, -5, 5); win((FW+SW/2, 0), (FW+SW/2, qy), 6, 40, 72, 127, -5, 5)
    win((FW+SW+3, -3), (BACK-LEG-3, -3), .1, -.1, 10, 125, -8, 8)
    e = Matrix(((c, 0, s, 0), (s, 0, -c, 0), (0, 1, 0, 0), (0, 0, 0, 1))); e.translation = (qx, qy, 0)      # cable and switch; the roof closes from the back wall out to the lip
    boolean(o, move(prism(Polygon([(top-6, 58), (top+8, 58), (top+8, 90), (top-6, 104)]), -16, .3), P @ e))
    return o

D5 = radians(5)
PX5 = PX*cos(D5)-TL*sin(D5); h5 = lambda x: x*tan(D5)        # where the stand's pegs end up when it leans 25
def strip():
    """Between the board and the inner feet: 20 becomes 25 degrees. Pegs below, sockets above. Prints upside down."""
    w = 15.; x0 = PX5-w/2; up = TL*(1/cos(D5)-1); top = lambda x: h5(x)+up
    o = solid([[(0, -y, 0), (w, -y, 0), (w, -y, top(x0+w)), (0, -y, top(x0))] for y in (Y0+1.5, Y1-1.5)])
    boolean(o, prism(soft(box(9, -Y1+24, 30, -Y0-24), 3), -1, 40))
    for y in PY:
        boolean(o, move(prism(disc(0, 0, PR+PF), -PL-.5, 9), Matrix.Translation((-x0, -y, -TL)) @ Matrix.Rotation(-D5, 4, 'Y') @ Matrix.Translation((PX, 0, TL))))
        boolean(o, move(peg_(PR, PL, 1.5), Matrix.Translation((w/2, -y, 0)) @ Matrix.Diagonal((1, -1, -1, 1))), 'UNION')
    return o, x0
def shoe():
    """Cup under the easel's inner foot, only for the trackpad at 25 degrees."""
    q = lambda u: (u-U0)/cos(TILT); x0, x1, y0, y1 = q(121)-3, q(UB)+4, BACK-LEG-3., BACK+3.
    o = prism(soft(box(x0, y0, x1, y1), 2), 0, h5(x0)+9)
    return boolean(o, solid([[(x0-2, y, h5(x0-2)), (x1-2, y, h5(x1-2)), (x1-2, y, 60), (x0-2, y, 60)] for y in (y0+2.6, y1-2.6)]))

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

sd = stand(); es = easel(); ss, X0_ = strip(); cup = shoe(); ba, bb = board(0), board(1)
def out_(o, m, n): q = o.copy(); q.data = o.data.copy(); bpy.context.collection.objects.link(q); move(q, m); export(q, OUT/f'{n}.stl'); bpy.data.objects.remove(q, do_unlink=True)
I = Matrix.Identity(4); out_(sd, I, 'stand-left'); out_(sd, flip, 'stand-right')
out_(es, flip @ Matrix(((1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1))), 'easel-x')
out_(es, Matrix(((0, 1, 0, 0), (0, 0, 1, 0), (1, 0, 0, -UA), (0, 0, 0, 1))) @ Matrix.Identity(4), 'easel-left')
out_(es, Matrix(((0, -1, 0, 0), (0, 0, 1, 0), (1, 0, 0, -UA), (0, 0, 0, 1))), 'easel'); (OUT/'easel-x.stl').unlink(); (OUT/'easel-left.stl').unlink()
over_ = Matrix.Diagonal((1, -1, -1, 1)) @ Matrix.Rotation(D5, 4, 'Y')
for m, n in ((I, 'left'), (flip, 'right')): out_(ss, m @ over_, f'strip-{n}')
out_(cup, flip, 'shoe'); out_(ba, I, 'board-left'); out_(bb, flip @ Matrix.Diagonal((1, -1, -1, 1)), 'board-right'); out_(st, I, 'stud')
out_(pl, I, 'riser-left'); out_(pr, I, 'riser-right'); out_(cr, I, 'riser-cross')

# --- assemblies. A half stands on its rubber dots; the outer sole edge is the pivot for the 5 degree strip.
def put(folder, deg, D, turn=10, pad=True, riser=False, laptop=True):
    """D: distance between the palm-side pegs of the two halves; a multiple of STEP away from the longest."""
    global OUT
    assert any(abs(D-LAST-x) < .01 for x in BHOLES)
    keep = OUT; OUT = OUT/folder; (OUT/'assembly').mkdir(parents=True, exist_ok=True)
    for f in (OUT/'assembly').glob('*.stl'): f.unlink()
    up = Matrix.Translation((0, 0, BUMP)) @ (Matrix.Rotation(-D5, 4, 'Y') if deg == 25 else I); px = PX5 if deg == 25 else PX
    BD = Matrix.Translation((-D/2, (14 if riser else 38)-PY[0], BUMP)); HL = Matrix.Translation((-D/2, (14 if riser else 38)-PY[0], 0)) @ Matrix.Rotation(-radians(turn), 4, 'Z') @ Matrix.Translation((-px, PY[0], 0))
    A_ = HL @ up @ SOLE; edge = max((A_ @ Vector((x, -y, z))).x for x, y in kb.exterior.coords for z in (0, -17)); gap = -2*edge
    copy(ba, BD, 'board-L'); copy(bb, flip @ BD, 'board-R'); d = prism(disc(0, 0, 4), 0, BUMP)
    for sd_, F in (('L', I), ('R', flip)):
        for i, (x, y) in enumerate(((0, -11), (0, 141))+(((TIP-6, 28), (TIP-6, 108)) if sd_ == 'L' else ())): copy(d, F @ BD @ Matrix.Translation((x, y, -BUMP)), f'foot-b{i}-{sd_}')
    bpy.data.objects.remove(d)
    dots = [(u, y) for u, y in POSTS[:2]]
    for sd_, F in (('L', I), ('R', flip)):
        copy(sd, F @ A_, f'stand-{sd_}')
        for n, (z0, z1, sh) in {'defy': (0, 17, kb), 'keys': (17, 33, keyrect), 'palm': (17, 25, soft(scaled(box(12, 130, 122, 205), 1, -1, origin=(0, 0)), 12))}.items():
            b = prism(sh, z0, z1); copy(b, F @ A_ @ Matrix.Diagonal((1, -1, -1, 1)) , f'{n}-{sd_}'); bpy.data.objects.remove(b)
        for i, (u, y) in enumerate(HOLES): copy(st, F @ A_ @ Matrix.Translation((u+SLIDE, y, GRIP+.2)) @ Matrix.Diagonal((1, 1, -1, 1)), f'stud-{i}-{sd_}')
        dl = dots+([(U0+8, -BACK+4), (UB-7, -BACK+4)] if pad and sd_ == 'R' else [])
        d = prism(disc(0, 0, 4), 0, BUMP)
        for i, (u, y) in enumerate(dl): copy(d, F @ A_ @ Matrix.Translation((u, y, g(u))) @ Matrix.Rotation(-TILT, 4, 'Y'), f'foot-{i}-{sd_}')
        bpy.data.objects.remove(d)
        if deg == 25: copy(ss, F @ HL @ Matrix.Translation((X0_, 0, BUMP+TL)), f'strip-{sd_}')
        if deg == 25 and pad and sd_ == 'R': copy(cup, F @ HL, 'shoe')
    if pad:
        copy(es, flip @ A_, 'easel')
        r = [(x, y) for x, y in list(box(0, 0, TW, TD).buffer(-6).buffer(6, quad_segs=6).exterior.coords)[:-1]]
        t = solid([[(x, *line(y, .1)) for x, y in r], [(x, *line(y, T0_+(T1_-T0_)*y/TD+.1)) for x, y in r]])
        copy(t, flip @ A_ @ Matrix(((1, 0, 0, 0), (0, -1, 0, 0), (0, 0, -1, 0), (0, 0, 0, 1))), 'trackpad'); bpy.data.objects.remove(t)
    if riser:
        for k, o in ((-1, pl), (1, pr)): copy(pl, place_panel(k), f'riser-panel-{k}') if k > 0 else copy(pr, place_panel(k), f'riser-panel-{k}')
        copy(cr, CR, 'riser-cross'); SL_ = Matrix(((1, 0, 0, 0), (0, cos(LEAN), -sin(LEAN), MACY+3.6), (0, sin(LEAN), cos(LEAN), mz(MACY)+2), (0, 0, 0, 1)))
        copy(mac, SL_ @ Matrix.Translation((0, 248.1/2, 0)), 'mac')
    elif laptop: copy(mac, Matrix.Translation((0, -85, BUMP+TL+BUMP)), 'mac')
    if laptop and not riser:                                         # open screen, 110 degrees, for the clash check
        b = prism(box(-355.7/2, 0, 355.7/2, 248), 0, 4.8); copy(b, Matrix.Translation((0, 34, BUMP+TL+BUMP+17.2)) @ Matrix.Rotation(radians(70), 4, 'X'), 'lid'); bpy.data.objects.remove(b)
    print(folder, 'tilt', deg, 'turn', turn, 'clear gap', round(gap, 1)); json.dump({'edge': edge, 'gap': gap, 'A': [list(v) for v in flip @ A_], 'g': [D0, U0, tan(TILT)]}, open(OUT/'facts.json', 'w')); OUT = keep
put('d20', 20, 442); put('d25', 25, 442); put('desk', 20, 334, laptop=False)      # desk: as in the photo, with a separate monitor
put('up', 25, 262, pad=False, riser=True)
for d_, D_, t_ in ((20, 250, 0), (25, 250, 15), (20, 442, 15), (25, 334, 5)): put(f'lim-{d_}-{D_}-{t_}', d_, D_, t_, laptop=False)
print('sole inner depth', round(ZE, 1), 'strip', round(X0_*tan(D5), 1))
