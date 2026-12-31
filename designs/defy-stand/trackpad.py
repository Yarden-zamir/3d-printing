"""Magic Trackpad behind the number row, on the stand's own joints: dovetail, peg, pin and V slide.
  python trackpad.py [--show 25] [--turn 1] [--stop 0]"""
import sys
from pathlib import Path
from math import radians, sin, cos, tan, degrees, atan
H = Path(__file__).resolve().parent; args = sys.argv[1:]
val = lambda n, d: type(d)(args[args.index(n)+1]) if n in args else d
STOP, NAME = val('--stop', 0), val('--out', 'track')
sys.argv = ['model.py', '--show', str(val('--show', 25)), '--turn', str(val('--turn', 1)), '--out', 'out/'+NAME]; src = (H/'model.py').read_text(encoding='utf8')
exec(compile(src, 'base', 'exec'))
TW, TD, T0_, T1_ = 160., 115., 4.9, 10.9       # trackpad: width, depth, height front and back
FACE = 50.                                      # slope of its glass against the keyboard
BASE = FACE-degrees(atan((T1_-T0_)/TD))         # slope of its underside
EDGE, RISE = 1., 47.                            # lower edge of the glass: behind the keyboard's top edge, above its underside
c, s = cos(radians(BASE)), sin(radians(BASE))
SPAN2, MID = 48., 80.                           # arms at +-48 from the middle, which is above the fingers
RUB = 1.5                                       # rubber under the trackpad
c, s = cos(radians(BASE)), sin(radians(BASE))
off = T0_+RUB+GRIP; qx, qy = EDGE+off*s, RISE-off*c
line = lambda d, n=0.: (qx+d*c-n*s, qy+d*s+n*c)  # arm drawing: x runs away from the hands, y up from the dock
FRONT = RAILS[0]-T/2-PLAY-WALL-DOCKD            # y of the plate's dock face
DEEP, HOLE, TOPD, STOPS, PINAT = 36., 11.7, 72., 3, 30.
RT = 12.                                        # brace thickness
CX = SPAN2+T/2-PEGC                             # middle of an arm

def dock():
    """A short bar with two tails. Drops into the plate before the keyboard clicks on; the keyboard then holds it down."""
    y1 = FRONT-.2; y0 = y1-DEEP; o = prism(soft(box(MID-70, y0, MID+70, y1), 4), 0, BAR[2])
    for u in DOCK: boolean(o, solid([[(u+b, FRONT+a, z) for a, b in list(tail(0, g-.12).exterior.coords)[:-1]] for z, g in ((0, .49), (BAR[2], .05))]), 'UNION')
    for k in (-1, 0, 1):                                  # two arms on top, the brace below
        u = MID+k*SPAN2; boolean(o, prism(disc(u, -HOLE, PEG+FIT), -1, 9))
        boolean(o, prism(box(u-1.9, y0-1, u+1.9, y0+24.6), BAR[2]/2-1.7, BAR[2]/2+1.7)); boolean(o, prism(box(u-2.9, y0+24.2, u+2.9, y1+1), BAR[2]/2-1.7, BAR[2]/2+1.7))
    return o

def ground(deg, u):
    """Depth from the dock's underside to the desk, square to the dock, at u."""
    m = half @ tilt(deg) @ over @ Matrix.Translation((0, 0, .15)); p, q = m @ Vector((u, 0, BAR[2])), m @ Vector((u, 0, BAR[2]+1))
    return p.z/(p.z-q.z)

REST = (46., 78.)                                # where the brace stands, behind the dock's front
def brace():
    """Keeps the half from tipping back when the trackpad is pushed. Pegs up into the dock."""
    m = CUT; o = prism(Polygon([(2, 0), (22, 0), (22, -m+30), (REST[0]-4, -m+12), (REST[1], -m+12), (REST[1], -m), (REST[0]-8, -m), (REST[0]-14, -m+6), (12, -m+6), (2, -m+16)]), 0, RT)
    ring = [(PEG*cos(radians(q)), PEGC+PEG*sin(radians(q))) for q in range(-45, 226, 5)]+[(-2.05, 0), (2.05, 0)]
    peg = solid([[(HOLE+k*x, y, PEGC+k*(z-PEGC) if z > .01 else 0) for x, z in ring] for y, k in ((-1.5, 1), (6.3, 1), (7.3, .86))])
    boolean(peg, prism(box(HOLE-9, 2.3, HOLE+9, 5.7), PEGC-1.9, PEGC+1.9)); return boolean(o, peg, 'UNION')

def foot(deg):
    """TPU shoe for the brace. Its sole is cut to the tilt, so one brace serves both angles."""
    w0, w1 = -1.8, RT+1.8; g = lambda w: -ground(deg, MID-PEGC+w)
    p = Polygon([(w0, g(w0)), (w1, g(w1)), (w1, -CUT+8), (RT-.05, -CUT+8), (RT-.05, -CUT), (.05, -CUT), (.05, -CUT+8), (w0, -CUT+8)])
    return move(prism(p, REST[1]-28, REST[1]-2), Matrix(((0, 0, 1, 0), (0, 1, 0, 0), (1, 0, 0, 0), (0, 0, 0, 1))))

def arm(right=False):
    d0 = (3-qx)/c; dk = (22-qx-17*s)/c
    o = prism(Polygon([(3, 0), (22, 0), line(dk, -17), line(TOPD, -17), line(TOPD), line(d0)]), 0, T)
    for z0, k in ((0, 1), (T, -1)):
        tri = [(1.8, z0-k*.2), (8.2, z0-k*.2), (5, z0+k*3)]
        boolean(o, solid([[(*line(r, -d), z) for d, z in (tri if k > 0 else tri[::-1])] for r in (-40, 140)]))
    for i in range(STOPS): boolean(o, prism(disc(*line(PINAT+12*i, -PIN[1]), PIN[2]), -1, T+1))
    ring = [(PEG*cos(radians(q)), PEGC+PEG*sin(radians(q))) for q in range(-45, 226, 5)]+[(-2.05, 0), (2.05, 0)]
    peg = solid([[(HOLE+k*x, y, PEGC+k*(z-PEGC) if z > .01 else 0) for x, z in ring] for y, k in ((-7.5, .86), (-6.5, 1), (1.5, 1))])
    boolean(peg, prism(box(HOLE-9, -5.7, HOLE+9, -2.3), PEGC-1.9, PEGC+1.9)); boolean(o, peg, 'UNION')
    return move(o, Matrix.Diagonal((1, 1, -1, 1))@Matrix.Translation((0, 0, -T))) if right else o

def cradle():
    """x across, y up the slope, z=0 is the trackpad side. Slides on the arms like the keyboard plate on its frames."""
    w = T/2+PLAY+WALL; top = 104.
    o = prism(Polygon([(-80, 0), (80, 0), (80, 16), (63.1, 16), (63.1, 78), (80, 78), (80, top), (-80, top), (-80, 78), (-63.1, 78), (-63.1, 16), (-80, 16)]), 0, GRIP)
    boolean(o, prism(soft(box(-36, 16, 36, 88), 6), -1, GRIP+1))
    h = T/2+PLAY; sec = [(-h, GRIP), (h, GRIP), (h, GRIP+2), (h-3, GRIP+5), (h, GRIP+8), (h+.2, GRIP+8.2), (-h-.2, GRIP+8.2), (-h, GRIP+8), (-h+3, GRIP+5), (-h, GRIP+2)]
    for k in (-1, 1):
        boolean(o, prism(soft(box(k*CX-w, 0, k*CX+w, TOPD+6), 2), 0, GRIP+CH), 'UNION')
        boolean(o, solid([[(k*CX+a, y, z) for a, z in sec] for y in (-5, TOPD+.3)]))
        boolean(o, move(prism(disc(0, 0, PIN[2]), -w-1, w+1), Matrix.Translation((k*CX, PINAT, GRIP+PIN[1])) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))))
    return o

def clip():
    """TPU edge clip: rubber under the trackpad and a stop lower than its glass."""
    return prism(Polygon([(-2, -GRIP-1.8), (10, -GRIP-1.8), (10, -GRIP+.1), (0, -GRIP+.1), (0, 0), (12, 0), (12, RUB), (0, RUB), (0, RUB+3.5), (-2, RUB+3.5)]), 0, 22)

CUT = min(ground(t, MID-PEGC-1.8) for t in (20, 25))-1.6
dk_, al, ar, cr, cl, br = dock(), arm(), arm(True), cradle(), clip(), brace()
o = ar.copy(); o.data = ar.data.copy(); bpy.context.collection.objects.link(o)     # peg side down
export(move(o, Matrix.Diagonal((-1, 1, -1, 1)) @ Matrix.Translation((0, 0, -T))), H/'out'/'track-arm-right.stl')
shoe = {t: foot(t) for t in (20, 25)}
for t in shoe:                                            # print standing on end
    o = shoe[t].copy(); o.data = o.data.copy(); bpy.context.collection.objects.link(o)
    export(move(o, Matrix(((0, 0, 1, 0), (0, 1, 0, CUT), (-1, 0, 0, REST[1]-2), (0, 0, 0, 1)))), H/'out'/f'track-shoe-{t}-tpu.stl')
for n, o in (('track-dock', dk_), ('track-arm-left', al), ('track-cradle', cr), ('track-clip-tpu', cl), ('track-brace', br)): export(o, H/'out'/f'{n}.stl')
r = [(x, y) for x, y in list(box(-TW/2, 0, TW/2, TD).buffer(-6).buffer(6, quad_segs=6).exterior.coords)[:-1]]
pad_ = solid([[(x, y, -RUB) for x, y in r], [(x, y, -RUB-T0_-(T1_-T0_)*y/TD) for x, y in r]])
# From drawings to the plate's space (u, y toward the palm, z away from the keyboard).
A_ = lambda k: Matrix(((0, 0, 1, MID+k*CX-T/2), (-1, 0, 0, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
C_ = lambda i: Matrix(((1, 0, 0, MID), (0, -c, -s, -(qx-GRIP*s)-12*i*c), (0, -s, c, -(qy+GRIP*c)-12*i*s), (0, 0, 0, 1)))
W_ = flip @ place @ over @ Matrix.Translation((0, 0, .15)); copy(dk_, W_, 'track-dock')
# Peg axes sit at PEGC from each arm's outer... inner face, so both arms print flat on that side.
copy(al, W_ @ A_(1), 'track-arm-a'); copy(ar, W_ @ A_(-1), 'track-arm-b')
CW = W_ @ C_(STOP); copy(cr, CW, 'track-cradle'); copy(pad_, CW, 'trackpad')
for k in (-1, 1):
    copy(cl, CW @ Matrix(((0, 0, 1, k*20-11), (1, 0, 0, 0), (0, -1, 0, 0), (0, 0, 0, 1))), f'grip-track-{k}')
    copy(cl, CW @ Matrix(((-k, 0, 0, k*80), (0, 0, 1, 80), (0, -1, 0, 0), (0, 0, 0, 1))), f'grip-side-{k}')
    copy(pn, CW @ Matrix(((-k, 0, 0, k*(CX+T/2+PLAY+WALL+.1)), (0, 1, 0, PINAT), (0, 0, 1, GRIP+PIN[1]-1.4), (0, 0, 0, 1))), f'pin-cradle-{k}')
for k in (-1, 0, 1): copy(pn, W_ @ Matrix(((0, 1, 0, MID+k*SPAN2), (1, 0, 0, FRONT-.2-DEEP-.1), (0, 0, 1, BAR[2]/2-1.4), (0, 0, 0, 1))), f'pin-track-{k}')
# Brace: drawing x away from the hands, y up to the dock's underside.
B_ = Matrix(((0, 0, 1, MID-PEGC), (-1, 0, 0, 0), (0, -1, 0, BAR[2]), (0, 0, 0, 1)))
copy(br, W_ @ B_, 'track-brace'); copy(shoe[A.show], W_ @ B_, 'grip-shoe')
json.dump({'pad': [list(v) for v in (W_ @ C_(STOP))], 'BASE': BASE}, open(OUT/'track.json', 'w'))
print('track ok', 'brace', round(CUT, 1), 'arm top', [round(v) for v in line(TOPD)])
