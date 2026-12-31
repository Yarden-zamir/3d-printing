"""Laptop riser on the same bars. Run by model.py's helpers:
  uv run --no-project --python 3.13 --with bpy --with shapely python extras.py [--boost 200] [--turn 3] [--show 25] [--top -204]
The riser is flat parts: two side panels that peg into the far bar, a spare bar as rear foot, a tie, and a front shelf. The laptop leans forward on it."""
import sys, json, re
from pathlib import Path
from math import radians, sin, cos, asin, degrees
H = Path(__file__).resolve().parent
args = sys.argv[1:]
def opt(n, d): return type(d)(args[args.index(n)+1]) if n in args else d
BOOST, TURN, SHOW, TOP = opt('--boost', 210.), opt('--turn', 1), opt('--show', 25), opt('--top', -168.)
BARS, NAME = opt('--bars', 2), opt('--out', 'raised')          # two bars per rail: the small-table setup
sys.argv = ['model.py', '--show', str(SHOW), '--turn', str(TURN), '--bars', str(BARS), '--out', 'out/'+NAME]
exec(compile((H/'model.py').read_text(encoding='utf8').replace('top, gap = min(', 'top, gap = next(q for q in places(a, n) if q[0] == TOP) if TOP else min('), str(H/'model.py'), 'exec'))
EX = H/'out'
opt0 = lambda n, d: float(args[args.index(n)+1]) if n in args else d
RT, FIT2 = 12., .15                    # panel thickness, joint play per side
NEAR, FAR = -6., 238.                  # panel ends, y from the far bar's middle: feet reach well behind the screen
LEAN = opt0('--lean', 8.)              # the laptop slopes down to the front: nobody types on it, and it saves plastic
CL, SL = cos(radians(LEAN)), sin(radians(LEAN))
MACY, MACZ = -20., BOOST-248.1*SL      # laptop's front edge; BOOST is the height at the hinge
TIEY, TIEH, TIET, TIEX = 212., 90., 8., 72.   # tie: place, height, thickness, panel position (a peg hole)
TABS, SHELF, SD0, SD1 = (17., 33.), 8., -7.5, 37.   # front shelf, measured along the slope: tabs, thickness, front, back
LIP = 8.                               # front lip, below the top of the laptop's base
REAR = 224.                            # the two spare bars are the rear foot, joined like the other rails
GY = 216.4                             # rear rubber, just behind the tie: as near the hinge as it goes
on = lambda s, n=0.: (MACY+s*CL-n*SL, MACZ+s*SL+n*CL)      # along the slope, square to it
top_at = lambda y, n=0.: MACZ+(y-MACY+n*SL)*SL/CL+n*CL     # height of a line at depth n
z1 = top_at(TIEY-TIET/2)-1             # top of the tie, just under the laptop
SLOPE = Matrix(((1, 0, 0, 0), (0, CL, -SL, MACY), (0, SL, CL, MACZ), (0, 0, 0, 1)))

def panel(right=False):
    """Side panel, drawn as (y, z) with z=0 on the desk; prints flat. Its front stands on the bar, its rear on the desk."""
    s = Polygon([(NEAR, 0), (FAR, 0), (FAR, 110), (229, 160), (229, top_at(229)), on(SD1+.5), on(SD1+.5, -SHELF), on(TABS[1], -SHELF),
                 on(TABS[1], -1), on(TABS[0], -1), on(TABS[0], -SHELF), (NEAR, top_at(NEAR, -SHELF))])
    s = s.difference(box(NEAR-1, -1, BAR[1]/2+.6, BAR[2]))                  # sits on the bar, so the laptop's weight holds the bar down
    s = s.difference(box(BAR[1]/2, -1, FAR+1, BAR[2]))                       # the rear end stands on the spare bar
    s = s.difference(box(TIEY-TIET/2-FIT2, z1-TIEH/2-.3, TIEY+TIET/2+FIT2, z1+9))
    front = soft(Polygon([(NEAR+16, 16), (185.8, 16), (185.8, top_at(185.8, -14)), (NEAR+16, top_at(NEAR+16, -17))]), 3)   # both keyboard plates travel in here
    back = soft(box(196.2, 24, FAR-13, z1-TIEH/2-14), 6)
    o = prism(Polygon(s.exterior), 0, RT)
    for w in (front, back): boolean(o, prism(w, -1, RT+1))
    e = PEG*sin(radians(45)); low = PEGC-e
    ring = [(PEG*cos(radians(q)), PEGC+PEG*sin(radians(q))) for q in range(-45, 226, 5)]+[(-2.05, 0), (2.05, 0)]
    peg = solid([[(k*x, y, PEGC+k*(z-PEGC) if z > .01 else 0) for x, z in ring] for y, k in ((.5, .86), (1.5, 1), (BAR[2]+1.5, 1))])
    boolean(peg, prism(box(-9, BAR[2]/2-1.7, 9, BAR[2]/2+1.7), PEGC-1.9, PEGC+1.9))      # a pin through bar and peg
    peg2 = peg.copy(); peg2.data = peg.data.copy(); bpy.context.collection.objects.link(peg2); move(peg2, Matrix.Translation((REAR, 0, 0)))
    boolean(o, peg, 'UNION'); boolean(o, peg2, 'UNION')
    return move(o, Matrix.Diagonal((-1, 1, 1, 1))) if right else o

def shelf():
    """Front cross piece: drops over both panels, carries the front edge and the lip the laptop leans against."""
    c = TIEX+RT/2-PEGC; L = c+RT/2+10
    o = prism(soft(box(-L, SD0, L, SD1), 4), 0, SHELF)
    boolean(o, prism(soft(box(-L, SD0, L, -2), 2), SHELF-1, SHELF+LIP), 'UNION')
    for k in (-1, 1):
        boolean(o, prism(box(k*c-RT/2-FIT2, TABS[0]-FIT2, k*c+RT/2+FIT2, TABS[1]+FIT2), -1, SHELF+1))
        boolean(o, prism(disc(k*82, 8, 2.5), -1, SHELF+1))                 # rubber feet, the same ones as in the bars
    return o

def tie():
    """Drawn as (x, height above its lower edge); slots open downward and meet the panels' slots."""
    # Panels sit with the peg axis on the hole, so their middle is off the hole by half a thickness less PEGC.
    c = TIEX+RT/2-PEGC; L = c+RT/2+10
    s = box(-L, 0, L, TIEH)
    for k in (-1, 1): s = s.difference(box(k*c-RT/2-FIT2, -1, k*c+RT/2+FIT2, TIEH/2+.3))
    o = prism(Polygon(s.exterior), 0, TIET)
    for k in (-1, 1): boolean(o, prism(soft(box(-c+RT/2+14 if k < 0 else 7, 14, -7 if k < 0 else c-RT/2-14, TIEH-14), 10), -1, TIET+1))
    return o

def grip(t=RT, long=24):
    """TPU clip for the panels' top edges and, thinner, for the front lip."""
    w = t/2+.05
    s = Polygon([(-w-1.8, 0), (w+1.8, 0), (w+1.8, 9), (w-.3, 9), (w, 7.5), (w, 1.5), (-w, 1.5), (-w, 7.5), (-w+.3, 9), (-w-1.8, 9)])
    return prism(s, 0, long)

pl, pr, ti, gr, sh = panel(), panel(True), tie(), grip(long=11), shelf()
lg = grip(-2-SD0)
for n, o in (('riser-left', pl), ('riser-right', pr), ('riser-tie', ti), ('riser-shelf', sh), ('riser-grip-tpu', gr), ('riser-lip-tpu', lg)): export(o, EX/f'{n}.stl')
# Assembly: panel drawing (y, z, thickness) to the world (x, y, z).
P = lambda k: Matrix(((0, 0, k, k*(TIEX-PEGC)), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
for k, o in ((-1, pl), (1, pl)):
    copy(o, P(k), f'riser-panel-{"L" if k < 0 else "R"}')
copy(ti, Matrix(((1, 0, 0, 0), (0, 0, -1, TIEY+TIET/2), (0, 1, 0, z1-TIEH), (0, 0, 0, 1))), 'riser-tie')
for i in range(2):                                                         # turned round, so its pins go in from behind
    rear = Matrix.Translation((0, REAR, 0)) @ Matrix.Rotation(radians(180), 4, 'Z') @ Matrix.Translation((X0+i*BAR[0], 0, 0)); copy(b, rear, f'bar-rear-{i}')
    for j, (fx, fy) in enumerate(FEET): copy(p, rear @ Matrix.Translation((fx, fy, -1.5)), f'foot-rear-{i}-{j}')
for k in (-1, 1):
    for y, d, n_ in ((-BAR[1]/2-.1, 1, 'front'), (REAR+BAR[1]/2+.1, -1, 'rear')):
        copy(pn, Matrix(((0, 1, 0, k*TIEX), (d, 0, 0, y), (0, 0, 1, BAR[2]/2-1.4), (0, 0, 0, 1))), f'pin-riser-{n_}-{k}')
copy(sh, SLOPE @ Matrix.Translation((0, 0, -SHELF)), 'riser-shelf')
(OUT/'assembly'/'mac.stl').unlink()
copy(mac, SLOPE @ Matrix.Translation((0, 248.1/2, 1.5)), 'mac')
SX = Matrix.Rotation(radians(90), 4, 'X')
for k in (-1, 1):
    copy(p, SLOPE @ Matrix.Translation((k*82, 8, 1.5)) @ Matrix.Diagonal((1, 1, -1, 1)), f'foot-shelf-{k}')
    copy(gr, SLOPE @ Matrix.Translation((k*(TIEX+RT/2-PEGC), (GY+11-MACY)/CL, 1.5)) @ SX @ Matrix.Diagonal((1, -1, 1, 1)), f'grip-top-{k}')
    # Clip over the lip: its length runs along x.
    copy(lg, SLOPE @ Matrix.Translation((k*50-12, (SD0-2)/2, LIP+1.5)) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, -1, 0, 0), (0, 0, 0, 1))), f'grip-lip-{k}')
# Tipping with a 0.6 kg lid leaning 15 degrees back and the push at the top of the screen (hand model, not a test).
def tip():
    R_ = radians(15); hy, hz = on(248.1, 13); by, bz = on(124, 7); com = (1.54*by+.6*(hy+124*sin(R_)))/2.14
    h = hz+245*cos(R_); st = .36; m = 2.14*9.81; r1 = lambda v: round(v, 1)
    foot = min(-X0-FEET[0][0], X0+BAR[0]+FEET[-1][0]); edge = REAR+12.5; top_c = top_at(com)
    return {'stand back N': r1((m*(edge-com)+9.81*st*(edge-120))/h), 'laptop off its supports back N': r1(m*(GY+11-com)/(h-top_at(GY+11))),
            'same laptop on the desk N': r1(9.81*(1.54*124-.6*124*sin(R_))/(13+245*cos(R_))),
            'stand sideways, pinned N': r1((m+9.81*st)*foot/h), 'stand sideways, no pins N': r1((m+9.81*st)*(TIEX+RT-PEGC)/h),
            'laptop off its supports sideways N': r1(m*80/(h-top_c)), 'screen top mm': round(h), 'hinge opening deg': 105+LEAN, 'front edge mm': round(MACZ)}
print('tipping', tip()); print('raised gap', round(gap, 1), 'hinge height', BOOST)
