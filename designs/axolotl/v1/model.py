"""Articulated axolotl, original geometry. Units mm, belly on z=0, head at x=0, tail towards +x.
uv run --no-project --python 3.13 --with numpy --with scikit-image --with manifold3d --with trimesh --with scipy model.py [grid]
Every shape is a signed distance field, so the joint gap is an exact offset instead of a scaled copy."""
import sys, json
from dataclasses import dataclass, replace
from math import radians, sin, cos, tan, pi
from pathlib import Path
import numpy as np
O = Path(__file__).resolve().parent / 'out'

# ---------- parameters ----------
@dataclass(frozen=True)
class Joint:
    rm: float      # knuckle radius at its widest
    b: float       # how far the socket lip reaches under the knuckle
    z1: float      # where the 45 degree flare starts
    z3: float      # where the 45 degree cap starts
    w: float       # neck width
    hn: float      # neck height
    wall: float    # socket wall
    h: float       # hood height
    gap: float = .40   # clearance, measured square to the surface
    turn: float = 22.  # stop angle each way; the segment faces meet here
    play: float = 4.   # extra turn cut for the neck, so the faces stop the joint and not the neck
    face: float = .50  # gap between the hood and the next segment
    @property
    def rs(s): return s.rm + s.gap + s.wall
BODY = Joint(rm=5.8, b=1.9, z1=.8, z3=7.6, w=5.8, hn=7.6, wall=3.0, h=15.6)
TAIL = Joint(rm=4.9, b=1.8, z1=.8, z3=6.2, w=5.4, hn=6.5, wall=2.8, h=12.8, play=6.)
HEAD_J = 35.5
PITCH = [19.4, 19.0, 19.4, 16.8, 16.4, 16.2]
JOINTS = [BODY, BODY, BODY, TAIL, TAIL, TAIL, TAIL]
JX = list(np.cumsum([HEAD_J] + PITCH))
NAMES = ['head', 'body-1', 'body-2', 'body-3', 'tail-1', 'tail-2', 'tail-3', 'paddle']
HALFW = [None, 12.6, 13.2, 12.4, 11.6, 11.0, 10.6, None]
HIGH = [None, 17.4, 17.6, 16.8, 14.8, 13.8, 13.2, None]
# red parts
LEAN, CREST_X, CREST_T, SLOT_H, FIT = 30., 18.2, 3.2, 9.0, .12
SNAP = .40     # bump on the gill part that has to squeeze past the slot
EYE = (12.0, 10.2, 4.3)   # x, y, dome radius

# ---------- distance helpers ----------
def smin(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k / 4
def smax(a, b, k): return -smin(-a, -b, k)
def poly(px, py, pts):
    """Exact signed distance to a closed polygon."""
    pts = np.asarray(pts, float); d = np.full(np.broadcast(px, py).shape, 1e9); s = np.ones_like(d)
    for (x0, y0), (x1, y1) in zip(pts, np.roll(pts, 1, 0)):
        ex, ey = x1 - x0, y1 - y0; wx, wy = px - x0, py - y0
        t = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1)
        d = np.minimum(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2)
        a, b, c = py >= y0, py < y1, ex * wy > ey * wx
        s = np.where((a & b & c) | (~a & ~b & ~c), -s, s)
    return s * np.sqrt(d)
def seg(px, py, a, b, r0, r1=None):
    r1 = r0 if r1 is None else r1; ex, ey = b[0] - a[0], b[1] - a[1]
    t = np.clip(((px - a[0]) * ex + (py - a[1]) * ey) / (ex * ex + ey * ey + 1e-9), 0, 1)
    return np.hypot(px - a[0] - ex * t, py - a[1] - ey * t) - (r0 + (r1 - r0) * t)
def ell(X, Y, Z, c, s): 
    k0 = np.sqrt(((X - c[0]) / s[0]) ** 2 + ((Y - c[1]) / s[1]) ** 2 + ((Z - c[2]) / s[2]) ** 2) + 1e-6
    k1 = np.sqrt(((X - c[0]) / s[0] ** 2) ** 2 + ((Y - c[1]) / s[1] ** 2) ** 2 + ((Z - c[2]) / s[2] ** 2) ** 2) + 1e-6
    return k0 * (k0 - 1) / k1

# ---------- the joint ----------
def polar(X, Y, jx): dx = X - jx; return np.hypot(dx, Y), np.arctan2(np.abs(Y), dx)
def knuckle(r, Z, j, foot=0.):
    """Knuckle turned about z. foot trims the first layers against first-layer squeeze."""
    lo = j.rm - j.b
    return poly(r, Z, [(-9, -9), (lo - .3 + foot, -9), (lo - .3 + foot, .25), (lo, .55), (lo, j.z1), (j.rm, j.z1 + j.b), (j.rm, j.z3), (1.5, j.z3 + j.rm - 1.5), (-9, j.z3 + j.rm - 1.5)])
def neck_section(Y, Z, j, foot=0.):
    w, c = j.w / 2, 1.5
    return poly(np.abs(Y), Z, [(-9, -9), (w - .3 + foot, -9), (w - .3 + foot, .25), (w, .55), (w, j.hn - c), (w - c, j.hn), (-9, j.hn)])
def male(X, Y, Z, jx, j, reach):
    r, _ = polar(X, Y, jx)
    return np.minimum(knuckle(r, Z, j), np.maximum(neck_section(Y, Z, j), np.maximum(jx - X, X - jx - reach)))
def joinup(d, X, Y, Z, x, j, more): return np.minimum(smin(d, np.maximum(neck_section(Y, Z, j), np.maximum(x + 4 - X, X - x - j.rs - more)), .9), male(X, Y, Z, x, j, j.rs + more))   # rounded root
def cavity(X, Y, Z, jx, j):
    r, p = polar(X, Y, jx); q = np.maximum(p - radians(j.turn + j.play), 0)   # neck swept through its full turn
    n = np.maximum(neck_section(r * np.sin(np.minimum(q, pi / 2)), Z, j, .6), -r * np.cos(q))
    # A flat roof sags a little, so the neck gets more room above it than beside it.
    n2 = np.maximum(neck_section(r * np.sin(np.minimum(q, pi / 2)), Z - .25, j, .6), -r * np.cos(q))
    return np.minimum(knuckle(r, Z, j, .6), np.minimum(n, n2)) - j.gap
def hood(r, Z, j):
    R, h, k = j.rs, j.h, 1.6
    return poly(r, Z, [(-9, -9), (R - .5 - k, -9), (R - .5 - k, 0), (R - k, .7), (R - k, j.z3 + 1.4), (R - k - 3.4, h - k - .6), (R - k - 5.4, h - k), (-9, h - k)]) - k
def rear_limit(X, Y, jx, j):   # what a segment may fill behind its own socket: outside the turning wedge
    r, p = polar(X, Y, jx); return r * np.sin(np.clip(pi / 2 + radians(j.turn / 2) - p, -pi / 2, pi / 2))
def front_limit(X, Y, Z, jx, j):  # what the next segment may fill in front: it follows the hood at a steep, printable slope
    r, p = polar(X, Y, jx); near = np.maximum(j.face - hood(r, np.maximum(Z, 3.), j), j.rs - 4.4 + j.face - r)
    return np.maximum(near, r * np.sin(np.clip(p - pi / 2 + radians(j.turn / 2), -pi / 2, pi / 2)))

# ---------- body ----------
def bead(X, Y, Z, x0, x1, w, h, n=2.5):
    """Rounded barrel. Below z=4.5 the sides stay steep, so nothing starts in the air."""
    c, a = (x0 + x1) / 2, (x1 - x0) / 2; z0 = 4.5; zz = np.where(Z > z0, (Z - z0) / (h - z0), (Z - z0) / 14)
    m = lambda s: ((np.abs((X - c) / (a * s)) ** 3 + np.abs(Y / (w * s)) ** n + np.abs(zz / s) ** 2.2)) ** (1 / 2.4) 
    f = m(1.); return (f - 1) * min(a, w, h - z0) * np.clip(1 / np.maximum(f, .3), .5, 1.5)
def foot(X, Y, Z, hip, ankle, toes, r=3.6):
    """Leg and foot lie on the plate and have a round back. Toe tips are balls, never points."""
    s = np.hypot(seg(X, Y, hip, ankle, 0), np.maximum(Z - 2.6, 0)) - r
    s = smin(s, np.hypot(seg(X, Y, ankle, ankle, 0), np.maximum(Z - 1.4, 0)) - 4.2, 1.5)
    for t in toes:
        toe = np.hypot(seg(X, Y, ankle, t, 0), np.maximum(Z - 1.6, 0)) - 1.7
        s = smin(s, smin(toe, np.hypot(np.hypot(X - t[0], Y - t[1]), np.maximum(Z - 1.8, 0)) - 2.1, .8), .7)
    return s
def ridge(X, Y, Z, x0, x1, h, wave=.8, half=2.0, up=2.2):
    """Low wavy fin along the tail, tapered at both ends."""
    y = Y - wave * np.sin((X - x0) / (x1 - x0) * 2 * pi)
    return ell(X, y, Z, ((x0 + x1) / 2, 0, h - .6), ((x1 - x0) / 2, half, up))
def segment(X, Y, Z, i, legs=True):
    jf, jr, xf, xr = JOINTS[i - 1], JOINTS[i], JX[i - 1], JX[i]
    d = bead(X, Y, Z, xf - 1.5, xr + 3.2, HALFW[i], HIGH[i])
    if i >= 4: d = smin(d, ridge(X, Y, Z, xf + jf.rs - 3.2, xr + 3.4, HIGH[i], .9), 1.6)
    if legs and i in (1, 3):
        s = -1 if i == 1 else 1; cx = (xf + xr) / 2; h = HALFW[i]
        A = (cx + s * .4, h + 4.6); T = [(A[0] + 6.2 * cos(radians(a)), A[1] + 6.2 * sin(radians(a))) for a in (90 - s * 6 - 38, 90 - s * 6, 90 - s * 6 + 38)]
        d = smin(d, foot(X, np.abs(Y), Z, (cx, h - 5), A, T), 2.0)
    d = smax(d, rear_limit(X, Y, xr, jr), .9)
    d = smin(d, hood(polar(X, Y, xr)[0], Z, jr), .8)
    d = smax(d, front_limit(X, Y, Z, xf, jf), 1.0)
    d = joinup(d, X, Y, Z, xf, jf, 1.6)
    return np.maximum(d, -cavity(X, Y, Z, xr, jr))
def paddle(X, Y, Z):
    j, x = JOINTS[-1], JX[-1]; L = 33.; u = np.clip((X - x) / L, 0, 1)
    w = 10.2 + 2.8 * np.sin(np.clip(u * 1.25, 0, 1) * pi) ** 1.0 + 1.0 * np.sin(u * 2 * pi * 3.2); w = w * np.sqrt(np.clip(1 - np.clip((u - .55) / .45, 0, 1) ** 2.6, 0, 1))
    y = np.abs(Y); plan = np.maximum((y - w) * .8, X - x - L); top = 12.4 - 6.0 * u ** 1.1 - .055 * y ** 2
    crest = np.clip(np.sin(np.clip((u - .13) / .83, 0, 1) * pi), 0, 1); top = top + 2.6 * crest * np.exp(-((Y - 1.3 * np.sin(u * 2 * pi)) / 2.1) ** 2)
    # shallow fan of grooves, so the leaf reads as a fin
    g = .45 * np.clip(np.cos(np.arctan2(Y, X - x + 4) * 15), 0, 1) ** 2 * np.clip((u - .42) * 5, 0, 1)
    d = smax(plan, (Z - top + g) * .85, 3.4)
    d = smax(d, front_limit(X, Y, Z, x, j), 1.0)
    return joinup(d, X, Y, Z, x, j, 2.)

# ---------- head and the two red parts ----------
def head_skin(X, Y, Z):
    z0 = 6.; zz = np.where(Z > z0, (Z - z0) / 15.2, (Z - z0) / 19.)
    f = (np.abs((X - 17.2) / 17.2) ** 2.5 + np.abs(Y / 20.4) ** 2.5) ** (2.3 / 2.5) + np.abs(zz) ** 2.3
    f = f ** (1 / 2.3); d = (f - 1) * 16 * np.clip(1 / np.maximum(f, .4), .6, 1.4)
    y = np.abs(Y)
    return smin(d, ell(X, y, Z, (EYE[0] + .3, EYE[1], 15.0), (6.6, 6.6, 6.4)), 3.)
def smile_curve(Y): return 5.0 + .052 * Y ** 2
def smile_cut(X, Y, Z, r, deep):
    c = np.clip(np.abs(Y), 0, 8.0); dz = Z - smile_curve(c); slope = np.sqrt(1 + (.104 * c) ** 2)
    return np.maximum(np.hypot(np.maximum(np.abs(Y) - 8.0, 0), dz / slope) - r, X - deep)
def grin(Y, Z):   # open smile; the straight top edge prints as a short bridge from corner to corner
    y = np.abs(Y); low = 3.7 + .085 * y ** 2
    return smax(smax((low - Z) / np.sqrt(1 + (.17 * np.minimum(y, 8)) ** 2), Z - 8.2, .7), y - 7.4, 1.2)
def crest_axes(X, Z):   # s runs up along the leaning plate, t runs through its thickness
    a = radians(LEAN); dx = X - CREST_X; return Z * cos(a) + dx * sin(a), dx * cos(a) - Z * sin(a)
def insert(X, Y, Z, grow=0.):
    """Red face block: fills the jaw from below, shows as the smile, and carries both eyes on posts."""
    y = np.abs(Y); s, t = crest_axes(X, Z); r2 = 2 ** .5
    # front face follows the snout, 1.7 mm behind it
    front = ((np.abs((X - 17.2) / 15.7) ** 2.5 + (y / 18.7) ** 2.5) ** .4 - 1) * 15.7 * .95
    d = np.maximum(front, y - 14.6)
    d = np.maximum(d, np.maximum(X - 17., (X - 17. + Z - 2.4) / r2))
    tongue = np.maximum(np.maximum((y + np.maximum(Z, 0) - 9.5) / r2, t + .05), np.maximum((X - 22 + np.maximum(Z - 4.5, 0)) / r2, 8 - X))
    tongue = np.maximum(tongue, (X - 21.2 + Z - 4.2) / r2)
    d = np.minimum(d, tongue)
    d = np.maximum(d, np.maximum((y - 14.6 + Z - 9.5) / r2, Z - 12.))
    q = np.hypot(X - EYE[0], y - EYE[1]); R = EYE[2]; rp = R + .9
    post = poly(q, Z, [(-9, -9), (rp, -9), (rp, 13.0), (R, 13.9), (R, 30), (-9, 30)])
    return np.minimum(d, post) - grow
def eye_top(X, Y, Z): return ell(X, np.abs(Y), Z, (EYE[0], EYE[1], 19.2), (EYE[2], EYE[2], 4.3))
def pupil(X, Y, Z):   # flat-bottomed round recess, turned forward and slightly out
    n = np.array((-.66, .16, .73)); n /= np.linalg.norm(n); p = [X - EYE[0], np.abs(Y) - EYE[1], Z - 19.2]
    a = sum(q * k for q, k in zip(p, n)); r = np.sqrt(np.maximum(sum((q - a * k) ** 2 for q, k in zip(p, n)), 0)); return np.maximum(r - 1.9, EYE[2] - 1.15 - a)
def insert_part(X, Y, Z):
    y = np.abs(Y); R = EYE[2]; q = np.hypot(X - EYE[0], y - EYE[1])
    d = insert(X, Y, Z); d = np.maximum(d, np.where(Z > 19.2, eye_top(X, Y, Z), -9))
    glint = pupil(X, Y, Z)
    return np.maximum(np.maximum(d, -glint), .15 - Z)
def gill2d(Y, S, pattern=True):
    """One plate with three feathery gills each side, drawn flat."""
    y = np.abs(Y); d = np.maximum(np.maximum(y - 19.6, S - (SLOT_H / cos(radians(LEAN)) - .3)), .4 - S)
    d = smin(d, seg(y, S, (20.3, 4.0), (20.8, 11.5), 3.0, 2.6), 1.)
    for ang, base, L in ((9, (21., 4.6), 14.), (37, (21., 8.2), 16.), (66, (20.9, 11.4), 14.)):
        c, s = cos(radians(ang)), sin(radians(ang)); a = np.array(base); e = a + L * np.array((c, s))
        g = seg(y, S, a, e, 2.3, 1.7)
        for k in np.arange(5.4, L + .1, 3.0):
            for side in (-1, 1):
                p = a + k * np.array((c, s)); f = 3.4 - 1.0 * k / L; v = np.array((c * .55 - side * s * .84, s * .55 + side * c * .84))
                g = np.minimum(g, seg(y, S, p, p + f * v, 1.05, 1.2))
        d = smin(d, g, .8)
    return np.maximum(d, .4 - S)
def belly(S, T): return (.4 + T * tan(radians(LEAN)) - S) * cos(radians(LEAN))   # bevel that keeps the plate off the table
def tab2d(Y, S): return np.maximum(np.maximum(np.abs(Y) - 5., S - (SLOT_H / cos(radians(LEAN)) + 2.6)), .4 - S)
def bumps(Y, S, T):   # ridges on both faces, gentle going in and steep coming out
    y = np.abs(Y); b = np.maximum(np.abs(y - 12.2) - 2.6, 0); prof = np.hypot(np.hypot(b, S - 6.2), np.minimum(0, np.abs(T - CREST_T / 2) - (CREST_T / 2 + SNAP - 1.1)) * 0 + (np.abs(T - CREST_T / 2) - (CREST_T / 2 + SNAP - 1.1)))
    return prof - 1.1
def crest_solid(Y, S, T, grow=0.):
    d2 = np.minimum(gill2d(Y, S), tab2d(Y, S)); th = np.abs(T - CREST_T / 2) - CREST_T / 2
    plate = smax(d2, th, .9) if grow == 0 else np.maximum(d2, th)
    return np.maximum(np.minimum(plate, bumps(Y, S, T)), belly(S, T)) - grow
def crest_flat(X, Y, Z):   # print pose: the plate lies on its front face, so only the back carries bumps
    d = np.maximum(np.minimum(gill2d(Y, X), tab2d(Y, X)), -9); th = np.abs(Z - CREST_T / 2) - CREST_T / 2
    b = np.where(Z > CREST_T / 2, bumps(Y, X, Z), 9)
    a = radians(LEAN); skin = head_skin(CREST_X + X * sin(a) + Z * cos(a), Y, X * cos(a) - Z * sin(a))   # stay clear of the cheeks above the slot
    d = np.maximum(d, np.where((X > SLOT_H / cos(a) - .5) & (np.abs(Y) > 8), .35 - skin, -9))
    return np.maximum(np.minimum(smax(d, th, .9), b), belly(X, Z))
def slot(X, Y, Z):
    s, t = crest_axes(X, Z); y = np.abs(Y); th = np.abs(t - CREST_T / 2) - CREST_T / 2
    top = SLOT_H / cos(radians(LEAN)) - .3
    d = np.maximum(np.maximum(s - top, th), y - 40); d = np.minimum(d, np.maximum(np.maximum(tab2d(np.minimum(y, 99), np.maximum(s, 1)), th), y - 5))
    lead = np.maximum(s - 2.0, th - np.clip(.55 * (2.0 - s), 0, 1))   # funnel at the entrance
    b = np.where(t > CREST_T / 2, bumps(Y, s, t), 9)
    return np.minimum(np.minimum(d, lead) - FIT, b - .05)
def head(X, Y, Z, kind='pressed'):
    j = JOINTS[0]; x = JX[0]; d = head_skin(X, Y, Z)
    d = smax(d, rear_limit(X, Y, x, j), 1.2); d = smin(d, hood(polar(X, Y, x)[0], Z, j), 2.)
    y = np.abs(Y)
    if kind == 'pressed':
        d = np.maximum(d, -(insert(X, Y, Z) - .15)); d = np.maximum(d, -slot(X, Y, Z)); d = np.maximum(d, -np.maximum(grin(Y, Z), X - 6.))
    else:
        eye = eye_top(X, Y, Z); ring = np.maximum(np.abs(np.hypot(X - EYE[0], y - EYE[1]) - EYE[2] - .3) - .3, 16.5 - Z)
        d = np.maximum(d, -ring) if kind == 'mono' else d
        d = np.minimum(d, np.maximum(insert_post(X, Y, Z), np.where(Z > 19.2, eye, -9)))
        glint = pupil(X, Y, Z); d = np.maximum(d, -glint)
        skin = head_skin(X, Y, Z); d = np.maximum(d, -np.maximum(smile_cut(X, Y, Z, .8, 12.), -skin - 1.1))
        d = np.minimum(d, gill_fused(X, Y, Z))
    return np.maximum(d, -cavity(X, Y, Z, x, j))
def insert_post(X, Y, Z): return np.maximum(np.hypot(X - EYE[0], np.abs(Y) - EYE[1]) - EYE[2], 12 - Z)
def gill_fused(X, Y, Z):   # same gills laid on the plate and joined to the head
    a = X - 4.5; d = np.maximum(gill2d(Y, a), 13 - np.abs(Y)); return smax(d, np.abs(Z - 1.4) - 2.6, .9)

# ---------- test pieces ----------
GAPS = (.30, .40, .50)
def test_link(X, Y, Z, i):
    """Four plain tail links. One, two or three dots mark the 0.30, 0.40 and 0.50 mm joints."""
    p = 15.6; j = lambda k: replace(TAIL, gap=GAPS[k]); w = np.where
    d = bead(X, Y, Z, -10. if i == 0 else p * (i - 1) - 1.5, p * i + 3, 9.0, 13.2)
    if i < 3: d = smin(smax(d, rear_limit(X, Y, p * i, j(i)), 1.2), hood(polar(X, Y, p * i)[0], Z, j(i)), .8)
    if i > 0: d = joinup(smax(d, front_limit(X, Y, Z, p * (i - 1), j(i - 1)), 1.), X, Y, Z, p * (i - 1), j(i - 1), 1.6)
    if i < 3:
        d = np.maximum(d, -cavity(X, Y, Z, p * i, j(i)))
        for k in range(i + 1): d = np.maximum(d, -(np.hypot(np.hypot(X - p * i, Y - (k - i / 2) * 2.6), Z - j(i).h - .3) - 1.))
    return d
def test_slot(X, Y, Z): return np.maximum(smax(box3(X, Y, Z, (14.5, 5.5, -5), (31, 18.6, 12.5)), -99 + 0 * X, 1.), -np.maximum(slot(X, Y, Z), -9))
def test_tab(X, Y, Z):
    d = np.maximum(np.maximum(np.maximum(9.2 - Y, Y - 30), X - (SLOT_H / cos(radians(LEAN)) - .3)), .4 - X); th = np.abs(Z - CREST_T / 2) - CREST_T / 2
    return np.maximum(np.minimum(smax(d, th, .9), np.where(Z > CREST_T / 2, bumps(Y, X, Z), 9)), belly(X, Z))
def box3(X, Y, Z, a, b): return np.maximum(np.maximum(np.maximum(a[0] - X, X - b[0]), np.maximum(a[1] - Y, Y - b[1])), np.maximum(a[2] - Z, Z - b[2]))

# ---------- meshing ----------
def grid(lo, hi, h):
    ax = [np.arange(np.floor(a / h) - 2, np.ceil(b / h) + 3) * h for a, b in zip(lo, hi)]
    return ax, np.meshgrid(*ax, indexing='ij', sparse=True)
def mesh(fn, lo, hi, h, floor=0.):
    import manifold3d as m3; from skimage.measure import marching_cubes
    lo = (lo[0], lo[1], floor - 1.); ax, (X, Y, Z) = grid(lo, hi, h); d = np.broadcast_to(fn(X, Y, Z), [len(a) for a in ax]).astype(np.float32).copy()
    d[0] = np.maximum(d[0], .5); d[-1] = np.maximum(d[-1], .5); d[:, 0] = np.maximum(d[:, 0], .5); d[:, -1] = np.maximum(d[:, -1], .5); d[..., 0] = np.maximum(d[..., 0], .5); d[..., -1] = np.maximum(d[..., -1], .5)
    d[np.abs(d) < 1e-4] = 1e-4
    v, f, *_ = marching_cubes(d, 0., spacing=(h,) * 3); v = v + [a[0] for a in ax]
    M = m3.Manifold(m3.Mesh(vert_properties=v.astype(np.float32), tri_verts=f[:, ::-1].astype(np.uint32)))
    if M.status() != m3.Error.NoError: raise RuntimeError(M.status())
    if M.volume() < 0: M = m3.Manifold(m3.Mesh(vert_properties=v.astype(np.float32), tri_verts=f.astype(np.uint32)))
    return M.simplify(.01).trim_by_plane((0, 0, 1), floor)
def save(M, path):
    import trimesh; q = M.to_mesh(); t = trimesh.Trimesh(q.vert_properties[:, :3], q.tri_verts, process=False)
    path.parent.mkdir(parents=True, exist_ok=True); t.export(path); return t
def bounds(i):
    if i == 0: return (-3, -44, 0), (JX[0] + 14, 44, 26)
    if i == 7: return (JX[-1] - 9, -16, 0), (JX[-1] + 34, 16, 18)
    return (JX[i - 1] - 9, -31, 0), (JX[i] + 12, 31, 24)
def build(job):
    name, h = job
    if name in NAMES:
        i = NAMES.index(name); lo, hi = bounds(i); fn = head if i == 0 else paddle if i == 7 else lambda X, Y, Z: segment(X, Y, Z, i)
        M = mesh(fn, lo, hi, h)
    elif name == 'head-mono': M = mesh(lambda X, Y, Z: head(X, Y, Z, 'mono'), *bounds(0), h)
    elif name == 'face-red': M = mesh(insert_part, (-1, -20, 0), (26, 20, 25), h, .15)
    elif name.startswith('test-link'): i = int(name[-1]); M = mesh(lambda X, Y, Z: test_link(X, Y, Z, i), (-13, -11, 0), (60, 11, 16), h)
    elif name == 'test-slot': M = mesh(test_slot, (11, 4, 0), (35, 20, 15), h)
    elif name == 'test-tab': M = mesh(test_tab, (-2, 7, 0), (14, 32, 5), h)
    elif name == 'gills-red': M = mesh(crest_flat, (-6, -46, 0), (36, 46, 6), h)
    parts = sorted(M.decompose(), key=lambda q: -q.volume())
    save(parts[0], O / 'parts' / (name + '.stl'))
    return name, dict(volume_cm3=round(parts[0].volume() / 1000, 3), pieces=len(parts), stray_mm3=round(sum(p.volume() for p in parts[1:]), 3), triangles=parts[0].num_tri(), genus=parts[0].genus())
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    h = float(sys.argv[1]) if len(sys.argv) > 1 else .25
    with ProcessPoolExecutor(8) as ex:
        R = dict(ex.map(build, [(n, h) for n in NAMES + ['head-mono', 'face-red', 'gills-red', 'test-slot', 'test-tab'] + [f'test-link-{i}' for i in range(4)]]))
    for k, v in R.items(): print(k, v)
    (O / 'layout.json').write_text(json.dumps(dict(jx=[float(x) for x in JX], turn=[j.turn for j in JOINTS])))
    w = np.linspace(0, 1, 24, endpoint=False); lim = np.array([j.turn - 2 for j in JOINTS]); F = []   # frames: swim, then full curl each way
    for t in np.r_[w, w]: F.append((lim * .85 * np.sin(2 * pi * t - np.arange(7) * .9) * np.linspace(.45, 1, 7) * min(1, 6 * min(1, len(F) / 24))).tolist())
    for a in np.sin(np.linspace(0, 2 * pi, 40)): F.append((lim * a).tolist())
    (O / 'motion.json').write_text(json.dumps(dict(frames=F)))
    (O / 'parts.json').write_text(json.dumps(R, indent=1))
