"""Poppy's shape studies. Skin only: no joints, gaps or locks yet.  mm, nose at x=0, tail +x, Z up, belly on z=0.
uv run --no-project --python 3.13 --with numpy --with scipy --with scikit-image --with trimesh designs/poppy/shape.py [a,veil,fern,...] [step]"""
import sys, json
from types import SimpleNamespace
from pathlib import Path
import numpy as np, trimesh
from scipy.interpolate import RegularGridInterpolator
from scipy.ndimage import distance_transform_edt as edt
from skimage.draw import polygon2mask
from scipy.interpolate import PchipInterpolator as P
from skimage.measure import marching_cubes
OUT = Path(__file__).resolve().parent / 'out' / 'looks'
STEP = float(sys.argv[2]) if len(sys.argv) > 2 and Path(sys.argv[0]).name == 'shape.py' else .4

def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def step(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)
def norm(v): v = np.asarray(v, float); return v / np.linalg.norm(v)
def grid(lo, hi):
    ax = [np.arange(l, h + STEP, STEP, dtype=np.float32) for l, h in zip(lo, hi)]
    return ax, np.meshgrid(*ax, indexing='ij', sparse=True)
def ellipsoid(X, c, r):
    d = [(x - a) for x, a in zip(X, c)]; k0 = np.sqrt(sum((q / s) ** 2 for q, s in zip(d, r))); k1 = np.sqrt(sum((q / s ** 2) ** 2 for q, s in zip(d, r)))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
def capsule(X, a, b, ra, rb):
    a, b = np.asarray(a, float), np.asarray(b, float); v = b - a; L = max(v @ v, 1e-9)
    t = np.clip(sum((x - p) * q for x, p, q in zip(X, a, v)) / L, 0, 1)
    return np.sqrt(sum((x - p - t * q) ** 2 for x, p, q in zip(X, a, v))) - (ra + (rb - ra) * t)
class Field:                                   # many small shapes on one grid, each only where it matters
    def __init__(s, lo, hi): s.ax, s.X = grid(lo, hi); s.f = np.full([len(a) for a in s.ax], 9., np.float32)
    def add(s, a, b, ra, rb, k=.6):
        m = max(ra, rb) + k + 1.5; lo, hi = np.minimum(a, b) - m, np.maximum(a, b) + m
        w = tuple(slice(*np.searchsorted(x, (l, h))) for x, l, h in zip(s.ax, lo, hi))
        if any(q.start >= q.stop for q in w): return
        X = np.meshgrid(*[x[q] for x, q in zip(s.ax, w)], indexing='ij', sparse=True); s.f[w] = smin(s.f[w], capsule(X, a, b, ra, rb), k)
    def path(s, pts, r, k=.6):
        r = np.broadcast_to(r, len(pts))
        for i in range(len(pts) - 1): s.add(pts[i], pts[i + 1], r[i], r[i + 1], k)
def mesh(ax, f):
    f = np.pad(f, 1, constant_values=9.); v, t, *_ = marching_cubes(f, 0, spacing=(STEP,) * 3)
    m = trimesh.Trimesh(v - STEP + [a[0] for a in ax], t[:, ::-1]); m.merge_vertices(); m.update_faces(m.nondegenerate_faces()); m.remove_unreferenced_vertices()
    if m.volume < 0: m.invert()
    return m
def mirrored(m): n = m.copy(); n.vertices[:, 1] *= -1; n.invert(); return trimesh.util.concatenate([m, n])
def bez(pts, n):
    t = np.linspace(0, 1, n)[:, None]; a, b, c = map(np.asarray, pts); return (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c

V = {}; PIVOT = 6.                             # height of the spine hinges, as in the version before
# knots: x, half width, top, underside.  seams: joints along the back.
V['a'] = dict(name='A', knots=[(20, 15.5, 20, 0), (38, 14.6, 19, 0), (58, 17.4, 22, 0), (82, 18, 22.5, 0), (104, 15.5, 21, 0), (124, 11, 18, 0), (146, 7.6, 14.5, 0), (168, 4.4, 11.5, 1.5), (184, 1.6, 8.5, 5)],
  seams=[40, 62, 82, 104, 121, 137, 152], skull=((25, 0, 11.5), (17, 19, 12.6)), snout=((15, 0, 9.2), (15, 14.5, 9.4)), cheek=((26, 11, 8.5), (10, 8.5, 8)), blend=9,
  eye=(11.5, 10.5, 15, 3.5, 1.15), mouth='open', crest=[(66, -5), (82, -1.2), (100, 3.2), (124, 6.2), (154, 9)], fin=(152, 200, 30), legs=[(53, -3), (94, -2)], reach=18, arm=5., toe=(2.5, 4.6), palm=5.4, toes=(4, 4), mark='oval', gill=1.)
V['a'].update(eye=(10.5, 9.8, 15, 3.6, 1.15))
for k, n, more in (('veil', 'Veil', dict(mark='drop', fin=(152, 214, 33))), ('fern', 'Fern', dict(mark='curl', fin=(152, 206, 31))), ('coral', 'Coral', dict(mark='ring', fin=(152, 206, 33))),
                   ('flame', 'Flame', dict(mark='flame', fin=(152, 208, 34))), ('night', 'Night', dict(mark='star', fin=(152, 200, 35), sleepy=True, knots=[*V['a']['knots'][:6], (146, 7.6, 14.5, 0), (162, 4.6, 12, 1.2), (174, 1.8, 9.4, 5)])), ('bloom', 'Bloom', dict(mark='bloom', fin=(152, 204, 32.7)))):
    V[k] = dict(V['a'], name=n, style=k, **more)

# flat shapes: closed smooth outlines and small drawings
def spline(pts, n=14, closed=True):
    q = np.array(pts, float); N = len(q); out = []
    for i in range(N if closed else N - 1):
        g = (lambda j: q[j % N]) if closed else (lambda j: q[min(max(j, 0), N - 1)]); a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
        for t in np.linspace(0, 1, n, endpoint=False): out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out if closed else out + [q[-1]])
def outline(poly, r=0, h=.15):                 # distance to a closed outline as a function of two coordinates; tips get radius r
    lo, hi = poly.min(0) - 6, poly.max(0) + 6; n = np.ceil((hi - lo) / h).astype(int) + 1; m = polygon2mask(n, (poly - lo) / h)
    d = (edt(~m) - edt(m)) * h
    if r: m = d < -r; d = (edt(~m) - edt(m)) * h - r
    return RegularGridInterpolator([lo[i] + h * np.arange(n[i]) for i in (0, 1)], d, bounds_error=False, fill_value=6.)
def call(g, *q): q = np.broadcast_arrays(*q); return g(np.stack(q, -1)).astype(np.float32)
def branch(rng, p, a, ln, r, depth, spread, out, taper=.78):      # coral: every twig splits in two or three
    e = p + ln * np.array([np.cos(a), np.sin(a)]); out.append((p, e, r, r * .88, depth == 0))
    if depth:
        for k in ((-1, 1) if depth % 2 else (-1, 0, 1)): branch(rng, e, a + k * spread * rng.uniform(.8, 1.15), ln * taper * rng.uniform(.88, 1.1), r * .88, depth - 1, spread * .86, out, taper)
    return out
MARK = {  # strokes on the back of the hand: points across and along, radius
    'drop': [([(0, 2.6), (0, .2)], (.5, 1.7))], 'ring': [([(1.9 * np.cos(a), .6 + 1.9 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 17)], (.65, .65))],
    'curl': [([((.35 + .36 * a) * np.cos(a), .6 + (.35 + .36 * a) * np.sin(a)) for a in np.linspace(0, 7.6, 30)], (.6, .6))],
    'flame': [([(.1, -1.1), (-.35, .6), (.35, 2.1), (0, 3.7)], (1.35, .45)), ([(-1.1, -.9), (-2.1, .5), (-1.9, 2.)], (.85, .45)), ([(1.2, -.9), (2.1, .3), (2.2, 1.5)], (.85, .45))],
    'star': [([(0, .6), (3 * np.sin(a), .6 + 3 * np.cos(a))], (1.25, .45)) for a in np.arange(5) * 2 * np.pi / 5],
    'bloom': [([(k * np.cos(a), .7 + k * np.sin(a)) for k in (1.5, 2.9)], (.75, 1.45)) for a in np.arange(5) * 2 * np.pi / 5 + .3]}

def plate(F, p0, e1, e2, n, g, th, bend, relief=None, k=.8):      # a flat shape on a leaning, softly bent sheet
    d = [x - a for x, a in zip(F.X, p0)]; s_, t_, n_ = (sum(q * c for q, c in zip(d, e)) for e in (e1, e2, n)); n_ = n_ + bend * np.clip(s_, 0, None) ** 2
    f = smax(call(g, s_, t_), np.abs(n_) - th - (relief(s_, t_) if relief else 0), 1.); F.f = smin(F.f, f, k)
def gill(style, R, Q, p, n, s, zb):
    """One of three gills. p: middle line from the cheek out. n: towards the front."""
    p0, L = p[0], np.linalg.norm(p[-1] - p[0]); e1 = norm(p[-1] - p[0]); e2 = norm(np.cross(n, e1)); e2 = e2 if e2[2] > 0 else -e2; low = e1[2] < .15; at = lambda a, b, c=0.: p0 + e1 * a + e2 * b + n * c
    fix = lambda q: [q[0], q[1], max(q[2], 1.3)]
    if style == 'veil':                        # three long ribbons that ripple and fork at the end
        M = L * (1.22 if not low else 1.05); w = np.array([2.4, 2.9, 3.6, 3.9, 3.4]); x = np.array([-1, .22, .5, .74, .9]) * M; x[0] = -1.5; c = np.array([0, .9, -.6, .7, 1.4]) * (1 if not low else .5)
        g = outline(spline(list(zip(x, c + w)) + [(M * 1.13, 5.4), (M * .99, 1.4), (M * 1.06, -2.6)] + list(zip(x, c - w))[::-1]), .75)
        plate(R, p0, e1, e2, n, g, 1.05, .010, lambda a, b: .24 * np.cos(2 * np.pi * (b - .9 * np.sin(a * 6.2 / M)) / 2.3)); mid = spline([(a, b) for a, b in zip(x[:-1], c)], 8, False); Q.path([fix(at(a, b, 1.1 - .010 * max(a, 0) ** 2)) for a, b in mid], np.linspace(1.5, .7, len(mid)), .4)
    elif style == 'fern':                      # fiddleheads: a curled tip, small leaves up to the curl
        M = L * .98; rc = 4.3 if not low else 3.4; sg = 1 if not low else -1; stalk = [(a, .05 * a * (M - a) / 4 * -sg) for a in np.linspace(-1, M - 1.5, 12)]; x, y = stalk[-1]
        cur = [(x + rc * (1 - a / 11.5) * np.sin(a), y + sg * (rc - rc * (1 - a / 11.5) * np.cos(a))) for a in np.linspace(.1, 8.6, 44)]; q = [fix(at(a, b)) for a, b in stalk + cur]; R.path(q, np.r_[np.linspace(2.1, 1.5, 12), np.linspace(1.5, 1.0, 44)], .25); R.add(q[-1], q[-1], 1.5, 1.5)
        Q.path([fix(at(a, b, 1.25)) for a, b in stalk + cur[:30]], np.linspace(1.2, .7, 42), .3)
        for a, b in stalk[2::2]:
            for u in (1, -1):
                if u == sg and a > M - 5: continue
                ln = 2.2 + 2.5 * np.sin(np.pi * min(1, (a + 5) / (M + 7))); R.path([fix(at(a, b)), fix(at(a + ln * .45, b + u * ln * .7)), fix(at(a + ln * .62, b + u * ln * 1.15))], [.9, 1.25, .85], .25)
    elif style == 'coral':                     # branches with a round bead on every tip
        rng = np.random.default_rng(int(abs(p[-1][2] * 10)) + 3); T = branch(rng, np.array([-1., 0]), 0, L * (.48 if not low else .5), 1.9, 2 if not low else 1, .62, [], .80)
        for a, b, r0, r1, end in T:
            A, B = fix(at(*a)), fix(at(*b)); R.add(A, B, r0, r1, .8)
            if end: R.add(B, B, 2.05, 2.05, .3)
            elif r0 > 1.75: Q.add(fix(at(*a, 1.1)), fix(at(*b, 1.1)), r0 * .72, r1 * .68, .4)
    elif style == 'flame':                     # a tongue of fire with two small ones at its foot
        M = L * (1.18 if not low else 1.02)
        g = outline(spline([(-2, 2.6), (M * .2, 4.9), (M * .44, 6.6), (M * .38, 3.9), (M * .62, 3.5), (M * .86, 4.4), (M * 1.08, 7.2), (M * 1.0, 2.6), (M * .76, -1.6), (M * .6, -3.2), (M * .66, -6.0), (M * .4, -4.9), (M * .18, -3.9), (-2, -2.6)]), 1.15)
        plate(R, p0, e1, e2, n, g, 1.35, .006, lambda a, b: .0 * a); mid = spline([(-1, 0), (M * .3, .6), (M * .55, .1), (M * .8, 2.2)], 8, False); Q.path([fix(at(a, b, 1.3 - .006 * max(a, 0) ** 2)) for a, b in mid], np.linspace(1.9, .6, len(mid)), .4)
    elif style == 'night':                     # slim rays, each with a star at the end
        M = L * 1.02; R.path([fix(at(a, 0)) for a in np.linspace(-1, M - 2, 8)], np.linspace(2.1, 1.35, 8)); Q.path([fix(at(a, 0, 1.2)) for a in np.linspace(-1, M - 7, 8)], np.linspace(1.4, .8, 8), .3); rs = 5.6 if not low else 4.6
        for k in range(5): a = k * 2 * np.pi / 5; R.add(fix(at(M, 0)), fix(at(M + rs * np.cos(a), rs * np.sin(a))), 2.5, .95, .9)
    elif style == 'bloom':                     # poppy petals: wide, soft, dark at the foot
        M = L * (1.12 if not low else .98); w = 7.2 if not low else 5.6
        g = outline(spline([(-2, 2.2), (M * .28, 3.4), (M * .6, w * .93), (M * .86, w), (M * 1.03, w * .55), (M * .985, 0), (M * 1.03, -w * .55), (M * .86, -w), (M * .6, -w * .93), (M * .28, -3.4), (-2, -2.2)]))
        plate(R, p0, e1, e2, n, g, 1.15, .012, lambda a, b: .26 * np.cos(13 * np.arctan2(b, a + 5)) * step((a - M * .3) / 5)); g2 = outline(spline([(-2, 1.7), (M * .25, 2.5), (M * .46, 2.9), (M * .58, 0), (M * .46, -2.9), (M * .25, -2.5), (-2, -1.7)]))
        plate(Q, p0 + n * .9, e1, e2, n, g2, .95, .012)
def tail(style, x0, x1, top):
    F = Field((x0 - 2, -5, -.5), (x1 + 4, 5, top + 4)); x, y, z = F.X; tip = .9; L = x1 - x0; front = x0 + 3.6 - .16 * (11 - z) - x; u = lambda a, b: (x0 + a * L, b); rib = 0.
    if style == 'coral':                       # a sea fan that grows from the tail
        rng = np.random.default_rng(8)
        for a in (.17, .42, .68):
            for p, q, r0, r1, end in branch(rng, np.array([x0 + a * L, 11 - 4 * a]), 1.32 - 1.25 * a, 9.6 - 3.8 * a, 1.75, 2, .50, [], .86):
                A, B = ([c[0], 0, np.clip(c[1], 2.2, top)] for c in (p, q)); F.add(A, B, r0, r1, .8)
                if end: F.add(B, B, 2.15, 2.15, .3)
        F.path([(x0 + .05 * L, 0, 10), (x0 + .5 * L, 0, 8.5), (x1 - 6, 0, 8)], [3, 2.6, 1.8]); F.add((x1 - 6, 0, 8), (x1 - 1, 0, 9), 1.8, 1.5); F.add((x1 - 1, 0, 9), (x1 - 1, 0, 9), 2.1, 2.1); F.f = smax(F.f, np.maximum(front, np.abs(y) - 1.9), .6); return mesh(F.ax, F.f)
    if style == 'veil': pts = [u(-.04, 7), u(-.04, top - 11), u(.14, top - 4.5), u(.36, top), u(.62, top - .5), u(.86, top - 4.5), u(1, top - 11), u(.84, top - 11.5), u(.70, 15.5), u(.84, 11), u(.97, 4.5), u(.84, 1.2), u(.62, 1.4), u(.42, 2.6), u(.2, 5)]; cx, cz = x0 - 12, 9; rib = .30 * np.cos(42 * np.arctan2(z - cz - 2.2 * np.sin((x - x0) / 8.5), x - cx))
    if style == 'fern':
        e = [(-.04, 10), (.1, 15), (.3, 20), (.5, 20.5), (.7, 16.5), (.87, 9.5), (1, .6)]; pts = [u(a, 8.5 + h) for a, h in e] + [u(a, max(8.5 - h * .42, .6)) for a, h in e[:-1]][::-1]; m = np.abs(z - 8.5); rib = .34 * np.cos(2 * np.pi * (x - .8 * m) / 5.2) - .9 * np.exp(-(m / .9) ** 2) * 0
    if style == 'flame': tip = 1.5; pts = [u(-.04, 7), u(-.04, top - 12), u(.08, top - 8), u(.22, top - 3), u(.40, top + 1), u(.36, top - 5), u(.38, top - 10), u(.50, top - 9), u(.66, top - 4), u(.84, top - 2), u(.74, top - 8), u(.72, top - 14), u(.86, top - 14), u(1.02, top - 11), u(.94, 14), u(.84, 9.5), u(.93, 6), u(.84, 2.4), u(.62, 1.2), u(.4, 3), u(.2, 5)]; rib = .26 * np.cos(26 * np.arctan2(z - 8 - 1.6 * np.sin((x - x0) / 7), x - x0 + 9))
    if style == 'night':                       # a crescent moon
        c, c2 = np.array([x0 + .46 * L, 17.4]), np.array([x0 + .46 * L + 7.2, 21.6]); a = np.linspace(0, 2 * np.pi, 240); o = c + 16.8 * np.c_[np.cos(a), np.sin(a)]; pts = None; lo = outline(o); hole = lambda X, Z: np.hypot(X - c2[0], Z - c2[1]) - 12.4; g = smax(call(lo, x, z), -hole(x, z), 2.6)
    if style == 'bloom': pts = [u(-.04, 7), u(0, 14), u(.16, 22), u(.36, top - 1), u(.58, top), u(.70, top - 4), u(.86, top - 4.5), u(1, 20), u(.97, 14), u(1, 8.5), u(.9, 2.6), u(.68, .9), u(.46, 2.4), u(.2, 5)]; rib = .30 * np.cos(30 * np.arctan2(z - 9, x - x0 + 6))
    f = call(outline(spline(pts), tip), x, z) if pts else np.broadcast_to(g, F.f.shape); f = smax(f, front, 1.2); th = 1.5 - .45 * step((x - x0) / L) + rib
    return mesh(F.ax, smax(f, np.abs(y) - th, 1.1))
def extras(style, put, surf, body, H, W, S, crest):
    """Small red pieces on the back."""
    F = Field((60, -24, 0), (156, 24, 36)); top = lambda x: float(H(x)); mids = [((a + b) / 2, b - a) for a, b in zip(S[1:-1], S[2:])]
    if style == 'flame':                       # one small flame on every link
        for k, (c, w) in enumerate(mids):
            h = 4.2 + .8 * k; z = top(c) - 1.6; g = outline(spline([(c - w * .34, z), (c - w * .30, z + h * .6), (c - w * .06, z + h * 1.02), (c + w * .22, z + h * 1.45), (c + w * .40, z + h * 1.75), (c + w * .36, z + h * 1.1), (c + w * .26, z + h * .7), (c + w * .34, z)]), 1.15); x, y, zz = F.X; F.f = smin(F.f, smax(call(g, x, zz), np.abs(y) - 1.5, 1.1), .5)
    elif style == 'coral':                     # beads that grow towards the tail
        for k, (c, w) in enumerate(mids):
            for u, q in ((-.25, .8), (.02, 1.), (.28, .85)): r = (1.7 + .14 * k) * q; h = (1.0 + .55 * k) * q; F.add((c + u * w, 0, top(c + u * w) - 1), (c + u * w + .8, 0, top(c + u * w) + h), r * .9, r * .75, .5); F.add((c + u * w + .8, 0, top(c + u * w) + h), (c + u * w + .8, 0, top(c + u * w) + h), r, r, .4)
    elif style == 'night':                     # stars and far dots let into the back
        o = lambda x: np.array([x, 0, top(x) * .42]); ray = lambda x, a: surf(body, o(x), (0, np.sin(a), np.cos(a)))
        for x, a, r in ((72, .28, 3.1), (93, -.42, 3.4), (113, .36, 2.7), (129, -.3, 2.2), (144, .3, 1.8)):
            for k in range(5): t = k * 2 * np.pi / 5 + x; q = [ray(x + r * m * np.cos(t), a + r * m * np.sin(t) / (top(x) * .6)) for m in (0, .5, 1)]; F.path(q, [.95, .8, .5], .4)
        for x, a, r in ((67, -.5, .8), (78, -.12, .95), (76, .85, .7), (87, .5, .8), (91, .05, .6), (98, .75, .7), (100, .12, .95), (109, -.25, .7), (118, -.5, .8), (117, .05, .6), (126, .55, .7), (135, .12, .7), (134, -.75, .6), (147, -.3, .6)): q = ray(x, a); F.add(q, q, r, r)
    else: return
    f = F.f
    if style != 'night': put('crest', mesh(F.ax, f), True)
    else: put('stars', mesh(F.ax, f), True)
def build(key, fields=False):
    v = V[key]; style = v.get('style'); out = OUT / key; out.mkdir(parents=True, exist_ok=True); parts = {}; fields or [f.unlink() for f in out.glob('*.stl')]
    def put(n, m, red): m.export(out / f'{n}.stl'); parts[n] = dict(red=red)
    K = np.array(v['knots'], float); W, H, B = (P(K[:, 0], K[:, i], extrapolate=False) for i in (1, 2, 3)); x0, x1 = K[0, 0], K[-1, 0]
    def at(f, x): return f(np.clip(x, x0, x1)).astype(np.float32)
    C = np.array(v['crest']); crest = lambda x: np.interp(x, C[:, 0], C[:, 1], left=-5)
    fx0, fx1, ftop = v['fin']
    def body(X, m=1.):
        x, y, z = X; w, h, b = (at(W, x) + sum(1.5 * np.exp(-((x - l[0]) / 7.5) ** 2) for l in v['legs'])) * m, at(H, x) * (.5 + .5 * m) + (m - 1) * 4, at(B, x); c = b + (h - b) * .42; dz = z - c
        hh = np.where(dz > 0, h - c, (c - b) * 1.22); q = (np.abs(y / w) ** 2.25 + np.abs(dz / hh) ** 2.25) ** (1 / 2.25)
        f = (q - 1) * np.minimum(w, h - c); f = smax(f, b - z, 2.2)
        f = smax(f, x0 + 2 - x, 12); return np.maximum(f, x - x1)
    def head(X):
        f = smin(ellipsoid(X, *v['skull']), ellipsoid(X, *v['snout']), v['blend'])
        c, r = v['cheek']; f = smin(f, ellipsoid(X, c, r), 5); f = smin(f, ellipsoid(X, (c[0], -c[1], c[2]), r), 5)
        return smax(f, -X[2], 2.5)
    def surf(f, o, d):                         # where a ray from inside leaves the skin
        o, d = np.asarray(o, float), norm(d); a, b = 0., 40.
        for _ in range(30):
            m = (a + b) / 2; q = [np.array([c], np.float32) for c in o + d * m]
            if f(q)[0] < 0: a = m
            else: b = m
        return o + d * a
    def u(X):                                  # seams run as soft arcs, leaning back at the top
        x, y, z = X; w = at(W, x); return x - 3 * (1 - np.clip(y / w, -1, 1) ** 2) + .16 * (11 - z)
    S = v['seams']; G = .38; rays = lambda x, z, n, ox, oz: np.cos(n * np.arctan2(z - oz, x - ox))
    if fields: return SimpleNamespace(**locals())      # the same skin as functions, for real.py
    # head and links
    ends = [(None, S[0])] + list(zip(S[:-1], S[1:])) + [(S[-1], None)]
    for i, (a, b) in enumerate(ends):
        lo = (-3 if a is None else a - 4, -24, -.8); hi = (x1 + 2 if b is None else b + 8, 24, 36); ax, X = grid(lo, hi); x, y, z = X; q = u(X)
        t = (q - (a if a is not None else b - 14)) / ((b or x1) - (a if a is not None else b - 14)); f = body(X, .955 + .075 * step(t) if b else .955 + .03 * t)
        if a is None: f = smin(f, head(X), 7)
        ctop = at(H, x) + crest(x)
        if i > 1 and b and style not in ('flame', 'coral', 'night'):                        # crest: one long line, cut by the seams
            r = rays(x, z, 1, 0, 0) * 0 + np.cos(2 * np.pi * (x - .45 * z) / 3.1)
            if style == 'veil': ctop = ctop + 1.6 * step((x - 90) / 20) + .55 * np.sin(2 * np.pi * (x - .3 * z) / 10.5) * step((x - 84) / 20)
            if style == 'bloom': ctop = ctop + 1.6 * np.sqrt(np.clip(1 - (2 * np.clip(t, 0, 1) - 1) ** 2, 0, 1)) - 1
            th = 1.75 - .05 * (z - at(H, x)) + .13 * r
            e = ctop - 1.6 * (1 - np.clip(t, 0, 1)) ** 2 - 1.2 * step((t - .72) / .28) ** 2
            fin = smax(np.abs(y) - th, smax((z - e) * .9, at(H, x) * .5 - z, 1), 1.5); f = smin(f, fin, 2.2)
        if a is not None: f = smax(f, a + G - q, 1.6)
        if b is not None: f = smax(f, q - b + G, 1.6)
        if a is not None: f = np.minimum(f, smax(body(X, .84) + .5, np.maximum(a - 2.2 - q, q - a - 4), 1))      # dark neck inside the seam
        put('head' if a is None else f'link-{i}', mesh(ax, f), False)
    for i, a in enumerate(S):                  # round filler at each pivot, only for the simulation
        ax, X = grid((a - 14, -20, -.5), (a + 14, 20, 24)); k = smax(body(X, .9), np.hypot(X[0] - a, X[2] - PIVOT) - (float(H(a)) * .9 - PIVOT - .3), .8); mesh(ax, k).export(out / f'pivot-{i}.stl')
    (out / 'sim.json').write_text(json.dumps(dict(seams=S, pivot=PIVOT, shoulders=[[l[0], float(W(l[0])) * .8, 9.5] for l in v['legs']], legs=[int(np.searchsorted(S, l[0])) for l in v['legs']])))
    # face
    ex, ey, ez, er, et = v['eye']; F = Field((-3, -24, -1), (34, 24, 28)); o = np.array([ex + 7, 0, ez - 5.5])
    for s in (1, -1):
        c = surf(head, o, (ex - o[0], s * ey, ez - o[2])); n = norm(c - o); n = norm([n[0], n[1], n[2] * .6]); side = norm(np.cross([0, 0, 1], n)); up = np.cross(n, side); pts = []
        for a in np.linspace(-.12, np.pi + .12, 15):
            p = c + side * er * np.cos(a) + up * er * .95 * (np.sin(a) - .45) * (-1 if v.get('sleepy') else 1); pts.append(surf(head, p - n * 7, n))
        F.path(pts, et, .3)
    sc, sr = v['snout']
    if 1:
        x, y, z = F.X; top = 8.4 + .03 * y * y; d = (np.sqrt((y / 4.9) ** 2 + ((z - 8.4) / 4.3) ** 2) - 1) * 4.4
        F.f = np.minimum(F.f, smax(smax(smax(head(F.X) - .55, -head(F.X) - 1.2, .2), smax(d, z - top, .9), .6), x - 12, .1))
    put('face', mesh(F.ax, F.f), True)
    # gills: three plumes a side, in one sheet that leans back
    s = v['gill']; c, r = v['cheek']; bx = c[0] + 4; by = c[1] + r[1] * .45
    R = Field((bx - 10, 0, -.5), (bx + 34, 52, 46)); Q = Field((bx - 10, 0, -.5), (bx + 34, 52, 46)); k = key == 'a'
    for (ay, az), (my, mz), (ty, tz), bk in [((-4, 7), (2, 15), (7, 20), 13), ((-1, 2), (9, 7), (17, 10), 12), ((0, -3.5), (7, -4.2), (12.5, -4), 7)]:
        zb = c[2] + 1.5; p = bez([(bx, by + ay, zb + az), (bx + bk * .25, by + my * s, zb + mz * s), (bx + bk * s * .9, by + ty * s, zb + tz * s)], 60); p[:, 2] = np.maximum(p[:, 2], 2.)
        L = np.linalg.norm(p[-1] - p[0]); n = norm(np.cross(p[-1] - p[0], p[30] - p[0]) if 0 else np.cross(norm(p[-1] - p[0]), norm(np.cross([-1, 0, 0], p[-1] - p[0])))); n = -n if n[0] > 0 else n
        if style: gill(style, R, Q, p, n, s, zb); continue
        R.path(p[::6], np.linspace(2.4, 1.3, 10)); R.add(p[54], p[-1], 1.3, 1.1); Q.path(p[2:54:3] + n * 1.15, np.linspace(1.55, .85, 18), .4)
        N = int(L / (2.5 if k else 2.15))
        for j in range(1, N + 1):
            t = j / N; a = p[min(int(t * 57) + 1, 58)]; tg = norm(p[min(int(t * 57) + 2, 59)] - p[int(t * 57)]); pr = norm(np.cross(n, tg)); ln = s * ((2.3 if k else 2.6) + (2.6 if k else 3.6) * np.sin(np.pi * min(t * .86 + .14, 1)) ** .8)
            for d in (1, -1):
                e = a + (pr * d * .84 + tg * .55) * ln - n * .25 * ln * .5; e[2] = max(e[2], .9); R.add(a, e, .95 if k else .8, .85 if k else .6, .35)
    put('gills', mirrored(mesh(R.ax, R.f)), True); put('stems', mirrored(mesh(Q.ax, Q.f)), False)
    extras(style, put, surf, body, H, W, S, crest)
    # arms and hands
    for j, (sx, dx) in enumerate(v['legs']):
        w = float(W(sx)); r = v['arm'] * (1 if j == 0 else 1.05); R_ = v['reach']; A = np.array
        sh, el, wr = A([sx, w * .80, 9.5]), A([sx + (2.5 if dx < 0 else -2.5) - dx * .0, w + R_ * .48, 10.2]), A([sx + dx * .75, w + R_ * .86, 5.6]); hand = A([sx + dx * 1.15, w + R_ * 1.12, 3.1]); d = norm((hand - wr) * [1, 1, 0]); sd = A([-d[1], d[0], 0])
        ax, X = grid((sx - 24, w - 7, -.5), (sx + 24, w + R_ + 22, 19)); f = smin(capsule(X, sh, el, r * 1.12, r * .92), capsule(X, el, wr, r * .92, r * .74), 5)
        pl, (tr, tl), nt = v['palm'], v['toe'], v['toes'][j]; g = ellipsoid(X, hand + d * .6, (pl, pl, 3.2)); g = smin(g, capsule(X, wr, hand, r * .74, r * .8), 3)
        for q in np.linspace(-1, 1, nt):
            a = q * (1.02 if nt == 4 else 1.18); dr = d * np.cos(a) + sd * np.sin(a); ln = tl * (1 - .12 * q * q); b0 = hand + dr * pl * .55; b1 = hand + dr * (pl * .7 + ln); b0[2] = tr + .5; b1[2] = tr
            g = smin(g, capsule(X, b0, b1, tr * .82, tr), 1.1)
        g = smax(g, -X[2], .8); cut = (X[0] - wr[0]) * d[0] + (X[1] - wr[1]) * d[1] - .35 * (X[2] - wr[2])
        black = smax(f, cut, .7); red = smax(smin(g, f - .45, 1.5), -cut + .1, 1.)
        put(f'arm-{j}', mirrored(mesh(ax, black)), False); put(f'hand-{j}', mirrored(mesh(ax, red)), True)
        if v['mark']:
            M = Field((sx - 24, w, -.5), (sx + 24, w + R_ + 14, 12)); ix = lambda p: [int(round((p[i] - ax[i][0]) / STEP)) for i in (0, 1)]
            def top(p): c = red[tuple(ix(p))]; k = np.flatnonzero(c < 0); return np.array([p[0], p[1], ax[2][k[-1]] + .15 if len(k) else 3.])
            if v['mark'] == 'oval': M.f = ellipsoid(M.X, top(hand + d * 1.8) + [0, 0, .1], (2.3, 2.3, 1.2))
            else:
                for pts, (r0, r1) in MARK[v['mark']]:
                    pts = spline(pts, 5, False) if 2 < len(pts) < 8 else pts; rr = np.linspace(r0, r1, len(pts)); M.path([top(hand + sd * a + d * (b + .9)) - [0, 0, .75 * max(q - .6, 0)] for (a, b), q in zip(pts, rr)], rr, .3)
            put(f'mark-{j}', mirrored(mesh(M.ax, M.f)), False)
    # tail fan, rays on both faces
    if style: put('fan', tail(style, fx0, fx1, ftop), True)
    else:
        ax, X = grid((fx0 - 2, -4, -.5), (fx1 + 2, 4, ftop + 3)); x, y, z = X; L = fx1 - fx0; cz = 8
        T = P([fx0 - 3, fx0 + .14 * L, fx0 + .4 * L, fx0 + .7 * L, fx0 + .92 * L, fx1], [ftop - 8, ftop - 3.4, ftop, ftop - 6.5, cz + 5.5, cz + .8]); Bo = P([fx0, fx0 + .35 * L, fx0 + .6 * L, fx0 + .85 * L, fx1], [6, 4.5, 1.2, 2.6, cz - .8])
        xc = np.clip(x, fx0, fx1); rr = np.cos(2 * np.pi * 15 * np.arctan2(z - cz, x - fx0 + 14) / 1.5); tt, bb = T(xc), Bo(xc)
        f = smax((z - tt - .22 * rr) * .8, (bb - z - .18 * rr) * .85, 1.5); f = smax(f, np.maximum(fx0 + 3.6 - .16 * (11 - z) - x, x - fx1), 1.5)
        f = smax(f, np.abs(y) - (1.45 - .55 * step((x - fx0) / L) + .27 * rr), 1.1); put('fan', mesh(ax, f), True)
    (out / 'model.json').write_text(json.dumps(parts)); B_ = np.array([trimesh.load(out / f'{n}.stl').bounds for n in parts]); print(key, 'length, span, height', (B_[:, 1].max(0) - B_[:, 0].min(0)).round(1), flush=True)
if __name__ == '__main__':
    for k in (sys.argv[1] if len(sys.argv) > 1 else ','.join(V)).split(','): build(k)
