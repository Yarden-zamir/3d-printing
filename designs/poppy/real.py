"""Flame as parts that can be printed: the skin of shape.py with ball joints, arm hinges, flame pins and filament locks. mm, assembled pose = print pose of the black chain.
uv run --no-project --python 3.13 --with numpy --with scipy --with scikit-image --with trimesh designs/poppy/real.py [step] [part,part]   -> out/real/*.stl"""
import sys, json
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import shape as K
from shape import smin, smax, step, norm, spline, outline, call, capsule, ellipsoid, P
STEP = K.STEP = float(sys.argv[1]) if len(sys.argv) > 1 and Path(sys.argv[0]).name == 'real.py' else .3
BASIC = STEP
OUT = Path(__file__).resolve().parent / 'out' / 'real'
v = K.V['flame']; S = v['seams']
GAP = .46            # moving faces, per side; wider at the bed against the spread first layer
SEAT = .12           # red parts in their seats, per side
WIRE = 1.80          # the three flats of a lock hole in black touch this circle; printed holes come out smaller. Settle it with coupon.py
FREE = 2.0           # round hole in the red part: it only has to let the filament through
BACK, DOWN = 6, 41   # spine hinges, degrees
# ball radius and wall of the cup per seam; the pivot lies before the seam, so that the seam rises without a ceiling over the cup
R = [6.2, 6.2, 5.7, 5.6, 5.0, 4.5, 4.2]; WALL = [3.5, 3.5, 3.4, 3.4, 3.3, 3.1, 2.7]; AHEAD = [2.4, 2.4, 2.2, 2.2, 1.9, 1.7, 1.5]
PX = [s - a for s, a in zip(S, AHEAD)]; PZ = [.928 * r for r in R]; RO = [r + GAP + w for r, w in zip(R, WALL)]
# a flat belly to the tip, and a little more width where the last cups and the tail slot sit
v['knots'] = [(20, 15.5, 20, -1), (38, 14.8, 19, -1), (58, 17.4, 22, -1), (82, 18, 22.5, -1), (104, 15.5, 21, -1), (124, 11.4, 18, -1), (146, 9.1, 14.9, -1), (168, 5.5, 12, -1), (178, 3.9, 9.6, -1), (185, 2.6, 7, -1)]     # drawn 1 mm into the plate and cut there: a true flat to print on
ARMS = [dict(link=1, x=50.8, hand=(50.6, 0)), dict(link=3, x=92.6, hand=(92.2, 0))]; AY, AZ, AR, EYE, HALF = 14.2, 5.6, 2.3, 6., 4.1      # hinge of the arms: place, axle, outer radius and half width of the eye
k_ = K.build('flame', fields=True); body, head, u, W, H, at, surf = k_.body, k_.head, k_.u, k_.W, k_.H, k_.at, k_.surf
bed = lambda z: .55 * np.clip(.7 - z, 0, .7)

def sph(X, c, r): return np.sqrt(sum((x - a) ** 2 for x, a in zip(X, c))) - r
def rbox(X, c, h, r=.4, M=None):               # rounded box; rows of M are its own axes
    d = [x - a for x, a in zip(X, c)]; d = d if M is None else [sum(q * e for q, e in zip(d, m)) for m in M]; q = [np.abs(a) - (b - r) for a, b in zip(d, h)]
    return np.sqrt(sum(np.maximum(a, 0) ** 2 for a in q)) + np.minimum(np.maximum.reduce(np.broadcast_arrays(*q)), 0) - r
def wire(X, c, d, l0, l1, red=False):          # three flats round a circle, so the filament is squeezed a little
    d = norm(d); a = norm(np.cross(d, [0, 0, 1] if abs(d[2]) < .9 else [1, 0, 0])); b = np.cross(d, a); q = [x - e for x, e in zip(X, c)]; s, t, n = (sum(i * j for i, j in zip(q, e)) for e in (a, b, d)); r = WIRE / 2
    f = np.hypot(s, t) - FREE / 2 if red else smax(np.maximum.reduce(np.broadcast_arrays(t - r, *(-.5 * t + m * .8660254 * s - r for m in (1, -1)))), np.hypot(s, t) - r * 1.38, .1)
    return np.maximum(f, np.maximum(l0 - n, n - l1))
def funnel(X, c): return np.hypot(np.hypot(X[0] - c[0], X[1] - c[1]), 0) + np.clip(X[2], 0, None) - 1.5      # a wider mouth where the filament goes in at the belly
def tilt(X, i, deg):                           # a point of the room, seen from the rear link of joint i bent by deg
    c, s = np.cos(np.radians(deg)), np.sin(np.radians(deg)); x, z = X[0] - PX[i], X[2] - PZ[i]; return [x * c - z * s + PX[i], X[1], x * s + z * c + PZ[i]]
def neck(X, i, g=0.):
    r = R[i]; x, y, z = X[0] - PX[i], X[1], X[2] - PZ[i]; w = np.clip(x - r * .9, 0, None)
    f = smax(np.abs(y) - .53 * r, np.maximum(z - .58 * r, -z - .46 * r), .42 * r); return np.maximum(f - g - (.07 * np.clip(x, 0, None) if g else 0), -x)
def ball(X, i): return sph(X, (PX[i], 0, PZ[i]), R[i])
def cavity(X, i):
    c = (PX[i], 0, PZ[i]); r = R[i] + GAP; z = X[2] - PZ[i]; rho = np.sqrt((X[0] - c[0]) ** 2 + X[1] ** 2); f = sph(X, c, r)
    roof = smax(.7071 * (rho + z) - r, np.maximum(z - 1.17 * r, r * .5 - z), .3); f = smin(f, roof, .4) - bed(X[2])
    for a in range(-BACK, DOWN + 5, 4): f = np.minimum(f, neck(tilt(X, i, min(a, DOWN)), i, GAP + .05))
    return f
def rotate_field(ax, f, i, deg):               # the same link, bent: read its field at the turned place
    from scipy.ndimage import map_coordinates
    X = np.meshgrid(*ax, indexing='ij'); q = tilt(X, i, deg); return map_coordinates(f, [(a - b[0]) / STEP for a, b in zip(q, ax)], order=1, mode='constant', cval=9.)
def flame_poly(c, w, z, h): return spline([(c - w * .34, z), (c - w * .30, z + h * .6), (c - w * .06, z + h * 1.02), (c + w * .22, z + h * 1.45), (c + w * .40, z + h * 1.75), (c + w * .36, z + h * 1.1), (c + w * .26, z + h * .7), (c + w * .34, z)])
MIDS = [((a + b) / 2 + 4.1, b - a) for a, b in zip(S[1:-1], S[2:])]
def crest(X, k, g=0.):                         # a red flame on a foot with a groove in both flanks; it slides in from the seam behind, when the next link hangs down
    c, w = MIDS[k]; t = float(H(c)); h = 4.2 + .8 * k; x, y, z = X; front = c - w * .34; f = smax(call(outline(flame_poly(c, w, t - 1.6, h), 1.15), x, z), np.abs(y) - 1.5, .5)
    groove = np.clip(.95 - g - np.abs(z - t + 2.4), 0, .7); jam = .17 * np.clip((front + 3 - x) / 3, 0, 1) if g else 0.            # the rail gets narrower in its last 3 mm, so the flame stays when she hangs
    foot = np.maximum(np.maximum(np.abs(y) - 1.5 + groove + jam, t - 4.1 - z), np.maximum(front - x, z - t - (9 if g else .2)))
    click = .38 - np.abs(x - c - .2 * w) * .7; click = np.clip(click, 0, .38) if g else np.clip(click + .12, 0, None) * (click > -.12)
    foot = np.maximum(foot, t - 4.1 + click - z)
    if not g: return np.minimum(np.maximum(f, t - 1.2 - z), np.maximum(foot, shell(X, k + 2) + .3))
    return np.minimum(foot, np.maximum(f, t - 1.2 - z)) - g
X0, X1, TOP = S[-1], v['fin'][1], v['fin'][2]
def fan(X, g=0.):
    x, y, z = X; L = X1 - X0; o = lambda a, b: (X0 + a * L, b); front = X0 + 4.4 - .16 * (11 - z) - x
    pts = [o(-.04, 7), o(-.04, TOP - 12), o(.08, TOP - 8), o(.22, TOP - 3), o(.40, TOP + 1), o(.36, TOP - 5), o(.38, TOP - 10), o(.50, TOP - 9), o(.66, TOP - 4), o(.84, TOP - 2), o(.74, TOP - 8), o(.72, TOP - 14), o(.86, TOP - 14), o(1.02, TOP - 11), o(.94, 14), o(.84, 9.5), o(.93, 6), o(.84, 2.4), o(.62, 1.2), o(.4, 3), o(.2, 5)]
    groove = .4 * step((np.cos(26 * np.arctan2(z - 8 - 1.6 * np.sin((x - X0) / 7), x - X0 + 9)) - .25) / .6); f = smax(call(outline(spline(pts), 1.5), x, z), front, 1.2); side = np.abs(y) - FOOT + groove
    inside = body(X) + .5; f = np.maximum(f, np.minimum(-inside, FX - x))                          # in the tail only behind FX
    return smax(f, np.where(inside < (.6 if g else 0), np.abs(y) - FOOT, side), .4) - g
FX = 161.4; FAN_PINS = [164.6]; FOOT = 1.5            # flat on both faces with grooves, so that it prints lying down
def fan_pin(X, red=False): return wire(X, (FAN_PINS[0], 0, 0), (0, 0, 1), -2, 10.6, red)
# gills: one flat red piece a side
GC, GR = v['cheek']; GB = np.array([GC[0] + 4, GC[1] + GR[1] * .45, GC[2] + 1.5]); GN = norm([-.877, .449, .171]); GM = norm(np.array([10.8, 18, 8]) - GN * (np.array([10.8, 18, 8]) @ GN)); GE = np.cross(GN, GM); GE = GE if GE[2] > 0 else -GE
GP = [((-4, 7), (11.7, 11, 13)), ((-1, 2), (10.8, 18, 8)), ((0, -3.5), (6.3, 12.5, -.5))]
def gill_frame(X): d = [x - a for x, a in zip(X, GB)]; return [sum(q * e for q, e in zip(d, m)) for m in (GM, GE, GN)]
def gill2d():
    fl, veins = [], []
    for j, ((ay, az), d) in enumerate(GP):
        p0 = np.array([0, ay, az], float); d = np.array(d, float); a = np.array([p0 @ GM, p0 @ GE]); e = np.array([d @ GM, d @ GE]); L = np.linalg.norm(e); e /= L; n = np.array([-e[1], e[0]]); M = L * (1.18 if j < 2 else 1.02); o = lambda s, t: a + e * s + n * t
        fl.append(np.array([o(*q) for q in spline([(-3, 2.9), (M * .2, 4.2), (M * .44, 5.7), (M * .39, 3.3), (M * .62, 3.0), (M * .86, 4.1), (M * 1.08, 7.), (M * 1.0, 2.6), (M * .76, -1.4), (M * .6, -2.5), (M * .66, -5.0), (M * .4, -3.7), (M * .18, -3.1), (-3, -2.9)])]))
        veins.append(np.array([o(*q) for q in spline([(-1.5, 0), (M * .3, .6), (M * .55, .1), (M * .8, 2.2)], 8, False)]))
    return [outline(p, 1.15) for p in fl], veins
GO, GV = gill2d()
GTAB = (-3.4, 1.6, 5.2, 6.4)                   # middle and half size of the root in the cheek
THICK = 1.3                                    # half; whole layers of 0.2 mm when it lies on the plate
def gill(X, g=0., tab=True, flat=False):
    s, t, n = X if flat else gill_frame(X); R3 = [GB[i] + s * GM[i] + t * GE[i] + n * GN[i] for i in range(3)] if flat else X; inside = smin(head(R3), body(R3), 7)
    f = np.minimum.reduce([call(o, s, t) for o in GO]); f = np.maximum(smax(f, np.abs(n) - THICK, .3), -inside - .6)
    root = rbox((s, t, n), (GTAB[0] - GTAB[2] + 12, GTAB[1], 0), (12, GTAB[3], THICK), .2)      # straight all the way out, or it could not go in
    f = np.minimum(f, root if g else np.maximum(root, inside + .1))
    return f - g
def vein(X):                                   # black, printed into the red in the same layers; 0.4 mm wider below, so it cannot lift out
    s, t, n = X; d = np.full(np.broadcast_shapes(np.shape(s), np.shape(t)), 9., np.float32)
    for p in GV:
        q = np.linspace(1.5, .8, len(p))
        for a, b, ra, rb in zip(p[:-1], p[1:], q[:-1], q[1:]): d = np.minimum(d, capsule((s, t), a, b, ra, rb))
    edge = np.minimum.reduce([call(o, s, t) for o in GO]) + 1.; R3 = [GB[i] + s * GM[i] + t * GE[i] + n * GN[i] for i in range(3)]; d = np.maximum(d, .2 - smin(head(R3), body(R3), 7))      # stays outside the cheek
    return np.maximum(np.maximum(np.maximum(d, edge + .4) - np.where(n < THICK - .61, .4 + .3 * (np.cos(2 * np.pi * s / 3.2) > .3), 0), n - THICK - .2), THICK - 1.2 - n)
GPIN = GB + GM * -4.6 + GN * (THICK + .4)       # M3 x 8 from the belly, beside the root, two fifths of it in a groove of the root
GS = norm(np.array([0, 0, 1.]) - GN * GN[2])   # as upright as the plane of the root allows: 10 degrees
SCREW = (1.34, 3.3, 2.2)                       # radius of the hole it cuts its thread in; radius of the seat; height of the top of a countersunk head above the desk. A flat head up to 2 mm also stays inside
def gill_pin(X, flat=False):
    if flat: d = np.array([GS @ GM, GS @ GE]); n = (X[0] + 4.6) * d[0] + X[1] * d[1]; q = np.hypot((X[0] + 4.6) * d[1] - X[1] * d[0], X[2] - THICK - .4); return np.maximum(q - 1.5, n - 6.)
    d = [x - e for x, e in zip(X, GPIN)]; n = sum(a * b for a, b in zip(d, GS)); q = np.sqrt(np.maximum(sum(a * a for a in d) - n * n, 0)); top = (SCREW[2] - GPIN[2]) / GS[2]
    return np.minimum(np.maximum(q - SCREW[0], n - 4.), np.maximum(q - SCREW[1] + np.clip(n - top, 0, None), n - top - 3))      # the cone runs along the screw, not along z
# face
def eye_pts():
    ex, ey, ez, er, et = v['eye']; o = np.array([ex + 7, 0, ez - 5.5]); c = surf(head, o, (ex - o[0], ey, ez - o[2])); n = norm(c - o); n = norm([n[0], n[1], n[2] * .6]); side = norm(np.cross([0, 0, 1], n)); up = np.cross(n, side)
    return [surf(head, c + side * er * np.cos(a) + up * er * .95 * (np.sin(a) - .45) - n * 7, n) for a in np.linspace(-.12, np.pi + .12, 15)], n, et, side, up
EP, EN, ET, ES, EU = eye_pts(); DEEP = 4.8
def eye(X, g=0.):                              # the arc, drawn straight into the head
    f = np.full(np.broadcast_shapes(*(x.shape for x in X)), 9., np.float32); q = [sum(x * e for x, e in zip(X, m)) for m in (ES, EU, EN)]; P2 = np.array([[p @ ES, p @ EU, p @ EN] for p in EP])
    for a, b in zip(P2[:-1], P2[1:]):          # one flat back for the whole arc: it prints standing on it
        flat = capsule(q[:2], a[:2], b[:2], ET, ET); m = (a[2] + b[2]) / 2; deep = np.maximum(flat, q[2] - m); f = np.minimum(f, np.minimum(np.maximum(deep, P2[:, 2].min() - DEEP + .3 - q[2]), capsule(q, a, b, ET, ET)))
    if g: f = np.maximum(np.minimum.reduce([capsule(q[:2], a[:2], b[:2], ET, ET) for a, b in zip(P2[:-1], P2[1:])]), P2[:, 2].min() - DEEP + .3 - q[2])
    return f - g
EPIN = EP[7] - EN * 3.2
def eye_pin(X, red=False): return wire(X, EPIN, EU, -40, 3. if red else 1.5, red)
def mouth(X, g=0.):
    x, y, z = X; top = 8.4 + .03 * y * y; slope = (z - 8.9 + .8 * (x - MX)) * .78; d = (np.sqrt((y / 4.9) ** 2 + ((z - 8.4) / 4.3) ** 2) - 1) * 4.4; return np.maximum(smax(smax(smax(d, z - top, .9), head(X) - .55, .6), x - MX - 4.6, .3), slope) - g
MX = surf(head, (12, 0, 6.5), (-1, 0, 0))[0]
def mouth_pin(X, red=False): return wire(X, (MX + 2.1, 0, 0), (0, 0, 1), -2, 7.6, red)
# arms and hands. A is the shoulder, in the room: +y side only
def arm_points(j):
    a = ARMS[j]; w = float(W(a['x'])); hx = a['hand'][0]; return np.array([a['x'], AY, AZ]), np.array([a['x'] + .6, w + 8.6, 8.6]), np.array([hx - 1.2, w + 15.4, 5.4]), np.array([hx - 2.4, w + 20, 3.1])
def hand(X, j):
    sh, el, wr, h = arm_points(j); d = norm((h - wr) * [1, 1, 0]); sd = np.array([-d[1], d[0], 0]); pl, (tr, tl) = v['palm'] + .4, v['toe']; g = ellipsoid(X, h + d * .6, (pl, pl, 5.6)); g = smin(g, capsule(X, wr, h, 4.3, 4.3), 3)
    for q in np.linspace(-1, 1, 4): a = q * 1.02; dr = d * np.cos(a) + sd * np.sin(a); ln = tl * (1 - .12 * q * q); b0, b1 = h + dr * pl * .55, h + dr * (pl * .7 + ln); b0[2] = tr + .3; b1[2] = tr - .4; g = smin(g, capsule(X, b0, b1, tr * .82, tr), 1.1)
    return smax(g, .0 - X[2], .5)
def hframe(j): sh, el, wr, h = arm_points(j); d = norm((h - wr) * [1, 1, 0]); return h + d * .4, d, np.array([-d[1], d[0], 0]), wr
def cut(X, j): h, d, sd, wr = hframe(j); return (X[0] - wr[0]) * d[0] + (X[1] - wr[1]) * d[1]          # upright, so the hand can come down on it
BASE = -1.9; SHAFT = (1.8, 1.5); HEADZ = 7.3                # half width and half depth of the pin; underside of its flame
def core(X, j, g=0.):                          # black middle of the hand, flat on the bed
    h, d, sd, wr = hframe(j); q = [X[0] - h[0], X[1] - h[1]]; a, b = q[0] * d[0] + q[1] * d[1], q[0] * sd[0] + q[1] * sd[1]
    side = smin(np.sqrt((a / 4.2) ** 2 + (b / 4.3) ** 2) * 4.2 - 4.2, smax(np.abs(b) - 3.3, np.maximum(a, -a - 7), .8), 1.); f = np.maximum(side, np.maximum(.7071 * (X[2] - 3.7 + side), X[2] - 5.9));      # sloping shoulders: the red roof over it needs no bridge
    return np.maximum(f - g, -X[2] - g)
def flame2(b, a):                              # the strokes of the mark, a little larger
    f = 9.
    for pts, (r0, r1) in K.MARK['flame']:
        q = spline(pts, 5, False) * 1.15; w = np.linspace(r0, r1, len(q)) * 1.15
        for m, n, ra, rb in zip(q[:-1], q[1:], w[:-1], w[1:]): f = np.minimum(f, capsule((b, a + .1), m, n, ra, rb))
    return f
def pin(X, j, g=0., hooks=True):               # black: flame on top, two legs that hook under the black middle
    h, d, sd, wr = hframe(j); q = [X[0] - h[0], X[1] - h[1]]; a, b, z = q[0] * d[0] + q[1] * d[1], q[0] * sd[0] + q[1] * sd[1], X[2]; base = BASE
    skin = hand(X, j); top = np.maximum(flame2(b, a), np.maximum(np.minimum(HEADZ - z, -.8 - skin), 4.5 - z)); top = smax(top, skin - 1., .5) if hooks else top
    top = np.maximum(top, base - a) if hooks else np.maximum(top, base - .1 - a); s = np.maximum(np.maximum(np.abs(b) - SHAFT[0], np.maximum(base - a, a - base - 2 * SHAFT[1])), np.maximum(z - HEADZ - .5, (.35 if hooks else -1) - z))
    if hooks:
        low = np.maximum(np.abs(b) - SHAFT[0] - np.clip(np.minimum(.46, (z - .35) * .5), 0, .46), np.maximum(z - 1.75, np.maximum(.35 - z, np.maximum(base - a, a - base - 2 * SHAFT[1])))); s = np.minimum(s, low); s = np.maximum(s, -smax(np.abs(b) - .6, z - 7.0, .8))
    return np.minimum(top, s) - g
def hole(X, j):                                # in the black middle: shaft above, room for the hooks below
    h, d, sd, wr = hframe(j); q = [X[0] - h[0], X[1] - h[1]]; a, b, z = q[0] * d[0] + q[1] * d[1], q[0] * sd[0] + q[1] * sd[1], X[2]; m = a - BASE - SHAFT[1]
    return np.minimum(np.maximum(np.abs(b) - SHAFT[0] - .14, np.abs(m) - SHAFT[1] - .14), np.maximum(np.maximum(np.abs(b) - SHAFT[0] - .7, np.abs(m) - SHAFT[1] - .14), z - 1.9))
def arm(X, j):
    sh, el, wr, h = arm_points(j); x, y, z = X; r = v['arm']; eye_ = smax(np.hypot(y - AY, z - AZ) - EYE, np.abs(x - sh[0]) - HALF, 1.)
    f = smin(capsule(X, sh + [0, 3.5, .8], el, r * .98, r * .92), capsule(X, el, wr, r * .92, 3.75), 5); f = np.maximum(f, AY - y)
    under = np.minimum(y - AY - 4.6, h[1] - 4.3 - y) * 1.0; f = np.maximum(smin(f, smax(np.maximum(np.abs(x - sh[0] + (y - AY) * .03) - 3.3, z - 7), np.maximum(AY + 2 - y, y - wr[1] - 1), .8), 1.5), np.minimum(np.clip(under, 0, 3.4) - z, .71 * (under - z)) if 0 else np.clip(under, 0, 3.4) - z)
    f = smin(f, eye_, 1.2); f = np.maximum(f, cut(X, j)); f = np.minimum(f, core(X, j)); f = np.maximum(f, -hole(X, j))
    g = AR + GAP; bore = np.maximum(np.hypot(y - AY, z - AZ) - g, -9); roof = np.maximum(.7071 * (np.abs(y - AY) + z - AZ) - g, AZ - z); roof = np.maximum(roof, z - AZ - 1.22 * g)
    return np.maximum(np.maximum(f, -np.minimum(bore, roof)), -z)
def axle(X, j): return np.maximum(np.maximum(np.hypot(X[1] - AY, X[2] - AZ) - AR, AZ - 1.7 - X[2]), np.abs(X[0] - ARMS[j]['x']) - HALF - 2)
def pocket(ax, X, j):                          # everything the arm passes from flat to hanging down
    from scipy.ndimage import map_coordinates
    lo = [X[0].min(), -30, -32]; hi = [X[0].max(), 46, 26]; h = .5; g = [np.arange(a, b, h, dtype=np.float32) for a, b in zip([ARMS[j]['x'] - 9, 4, -1], [ARMS[j]['x'] + 9, 46, 20])]; f = arm(np.meshgrid(*g, indexing='ij', sparse=True), j); f = np.minimum(f, np.hypot(g[1][None, :, None] - AY, g[2][None, None, :] - AZ) - EYE + 99 * (np.abs(g[0][:, None, None] - ARMS[j]['x']) > HALF))
    out = np.full([len(a) for a in ax], 9., np.float32); Y, Z = np.meshgrid(np.abs(ax[1]), ax[2], indexing='ij'); xi = (ax[0] - g[0][0]) / h
    for a in np.arange(-5, 106, 5):
        c, s = np.cos(np.radians(a)), np.sin(np.radians(a)); y, z = Y - AY, Z - AZ; q = y * c - z * s + AY, y * s + z * c + AZ
        I = [np.broadcast_to(xi[:, None, None], out.shape)] + [np.broadcast_to((e - b[0]) / h, out.shape) for e, b in zip(q, g[1:])]; out = np.minimum(out, map_coordinates(f, I, order=1, mode='constant', cval=9.))
    top = AZ + EYE + GAP; arch = np.maximum((np.sqrt(((X[0] - ARMS[j]['x']) / (HALF + GAP)) ** 2 + (np.clip(X[2] - top, 0, None) / 1.5) ** 2) - 1) * 1.5, np.maximum(top - 1.5 - X[2], AY - 4.5 - np.abs(X[1])))
    return np.minimum(out - GAP - .07 - bed(X[2]), arch)

def shell(X, i, trim=True):
    a = None if i == 0 else S[i - 1]; b = S[i] if i < len(S) else None; q = u(X); x = X[0]; x1 = v['knots'][-1][0]
    t = (q - (a if a is not None else b - 14)) / ((b or x1) - (a if a is not None else b - 14)); f = body(X, .955 + .075 * step(t) if b else .955 + .03 * t)
    if i == 0: f = smin(f, head(X), 7)
    if a is not None: f = smax(f, a + GAP / 2 - q, 1.4)
    if b is not None: f = smax(f, q - b + GAP / 2, 1.4)
    else: f = smax(f, x - x1 + .6, 5)
    return np.maximum(f, -X[2])
def link(i):                                   # 0 is the head
    n = len(S); a = None if i == 0 else S[i - 1]; b = S[i] if i < n else None
    ax, X = K.grid((-3 if i == 0 else a - R[i - 1] - AHEAD[i - 1] - 3, -24, -.6), (v['knots'][-1][0] + 2 if b is None else b + RO[i] + 5, 24, 30)); f = shell(X, i)
    if i: f = smax(f, RO[i - 1] + GAP + bed(X[2]) - sph(X, (PX[i - 1], 0, PZ[i - 1]), 0), 1.6)      # no feather edges beside the cup
    # bent to its stops, no link may touch the next one
    if b is not None:
        nx = shell(X, i + 1); nx = np.maximum(nx, RO[i] + GAP - sph(X, (PX[i], 0, PZ[i]), 0))
        for d in range(0, DOWN + 4, 4): f = np.maximum(f, GAP - rotate_field(ax, nx, i, min(d, DOWN + 1)))
        cup = np.maximum(np.maximum(sph(X, (PX[i], 0, PZ[i]), RO[i]), body(X) + .15), X[0] - PX[i] - .84 * RO[i]); f = np.minimum(f, smax(cup, -X[2], .3))
    if i:
        pv = shell(X, i - 1)
        for d in (0, 2, 4, BACK + 1): f = np.maximum(f, GAP - rotate_field(ax, pv, i - 1, 0) if 0 else GAP - rotate_back(ax, pv, i - 1, d))
        m = np.minimum(ball(X, i - 1), np.maximum(neck(X, i - 1), X[0] - PX[i - 1] - RO[i - 1] - GAP - 2.5)); f = np.minimum(f, np.maximum(m, -X[2]))
    if b is not None: f = np.maximum(f, -cavity(X, i))           # last: on a short link the neck of the front joint would reach into it
    for j, r in enumerate(ARMS):
        if r['link'] == i:
            Y = [X[0], np.abs(X[1]), X[2]]; p = pocket(ax, X, j); f = np.maximum(f, -p); f = np.minimum(f, axle(Y, j))
    Y = [X[0], np.abs(X[1]), X[2]]
    if i == 0:
        for q in (gill(Y, SEAT), gill_pin(Y), eye(Y, SEAT), eye_pin(Y), mouth(X, SEAT), mouth_pin(X)): f = smax(f, -q, .2)
    if 2 <= i <= 6: f = np.maximum(f, -crest(X, i - 2, SEAT))
    if i == n: f = np.maximum(f, -np.minimum(np.minimum(fan(X, SEAT), fan_pin(X)), funnel(X, (FAN_PINS[0], 0))))
    if i == 0: f = np.maximum(f, -np.minimum.reduce([funnel(Y, (c[0], c[1])) for c in (EPIN - EU * EPIN[2] / EU[2],)]))
    return ax, np.maximum(f, -X[2])
def rotate_back(ax, f, i, d): return rotate_field(ax, f, i, d)      # the front link, seen from the rear one bent up by d
def flatmesh(ax, f):
    v_, t, *_ = K.marching_cubes(np.pad(np.broadcast_to(f, [len(a) for a in ax]), 1, constant_values=9.), 0, spacing=(STEP, STEP, .1)); m = K.trimesh.Trimesh(v_ - [STEP, STEP, .1] + [a[0] for a in ax], t[:, ::-1]); m.merge_vertices(); m.update_faces(m.nondegenerate_faces()); m.remove_unreferenced_vertices()
    m.vertices = GB + m.vertices @ np.array([GM, GE, GN]); m.invert() if m.volume < 0 else None; return m
FINE = {'hand': .2, 'pin': .15, 'eye': .15, 'mouth': .15, 'arm': .22, 'head': .22, 'crest': .2, 'fan': .2}
def one(name):
    global STEP; STEP = K.STEP = min(BASIC, FINE.get(name.split('-')[0], BASIC))
    g = lambda lo, hi: K.grid(lo, hi); n, *j = name.split('-'); j = int(j[0]) if j else 0
    if n == 'head': ax, f = link(0)
    elif n == 'link': ax, f = link(j)
    elif n in ('arm', 'hand', 'pin'):
        sh, el, wr, h = arm_points(j); ax, X = g((h[0] - 15, 6 if n == 'arm' else wr[1] - 4, -.6), (h[0] + 15, h[1] + 16, 16))
        if n == 'arm': f = arm(X, j)
        elif n == 'pin': f = pin(X, j)
        else: f = smax(np.maximum(smax(hand(X, j), -cut(X, j) + .15, .3), -core(X, j, .15)), -np.minimum(np.maximum(pin(X, j, .14, False), .6 - core(X, j)), np.maximum(capsule(X, wr - [0, 6, 0], wr, 3.9, 3.9), cut(X, j) - .2)), .3)
    elif n == 'crest': c, w = MIDS[j]; ax, X = g((c - 12, -3, 8), (c + 12, 3, 34)); f = crest(X, j)
    elif n == 'fan': ax, X = g((X0 - 2, -4, -.5), (X1 + 4, 4, TOP + 4)); f = np.maximum(fan(X), -fan_pin(X, True))
    elif n in ('gill', 'vein'):                # drawn lying flat, then put in its place
        ax, X = g((-9.5, -12, -2), (30, 32, 2)); ax[2] = np.arange(-20, 20, dtype=np.float32) * .1 + .05; X = np.meshgrid(*ax, indexing='ij', sparse=True); f = np.maximum(np.maximum(gill(X, flat=True), -gill_pin(X, True)), -vein(X)) if n == 'gill' else vein(X)
    elif n == 'eye': ax, X = g((2, 0, 4), (26, 18, 24)); f = np.maximum(eye(X), -eye_pin(X, True))
    elif n == 'mouth': ax, X = g((-3, -8, 0), (12, 8, 14)); f = np.maximum(mouth(X), -mouth_pin(X, True))
    m = flatmesh(ax, f) if n in ('gill', 'vein') else K.mesh(ax, np.broadcast_to(f, [len(a) for a in ax]).copy()); OUT.mkdir(parents=True, exist_ok=True); parts = m.split(only_watertight=False); big = [p for p in parts if abs(p.volume) > .3]; m = K.trimesh.util.concatenate(big)
    red = n in ('hand', 'crest', 'fan', 'gill', 'eye', 'mouth'); made = {}
    for s, q in ((1, 'L'), (-1, 'R')) if n in ('arm', 'hand', 'pin', 'gill', 'vein', 'eye') else ((1, ''),):
        p = m.copy()
        if s < 0: p.vertices[:, 1] *= -1; p.invert()
        k = name + (f'-{q}' if q else ''); p.export(OUT / f'{k}.stl'); made[k] = dict(red=red)
    print(f'{name:8} pieces {len(big)} dust {len(parts) - len(big)} closed {m.is_watertight} {m.volume / 1000:.2f} cm3 {m.bounds.round(1).tolist()}', flush=True); return made
NAMES = ['head', *[f'link-{i + 1}' for i in range(len(S))], 'arm-0', 'arm-1', 'hand-0', 'hand-1', 'pin-0', 'pin-1', *[f'crest-{k}' for k in range(5)], 'fan', 'gill', 'vein', 'eye', 'mouth']
if __name__ == '__main__':
    names = sys.argv[2].split(',') if len(sys.argv) > 2 else NAMES
    for k in names: [f.unlink() for f in OUT.glob(f'{k}*.stl') if f.stem in (k, k + '-L', k + '-R')]      # a part that fails must be missing, not old
    with ProcessPoolExecutor(6) as ex: made = {k: q for d in ex.map(one, names) for k, q in d.items()}
    f = OUT / 'model.json'; old = json.loads(f.read_text()) if f.exists() and len(sys.argv) > 2 else {}; f.write_text(json.dumps({**old, **made}))
