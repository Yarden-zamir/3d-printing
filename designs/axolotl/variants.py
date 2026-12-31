"""Five simpler faces (A to E) on the unchanged joints. sh run.sh variants.py [grid] [letters]
Egg head, dot eyes on one springy red fork that snaps outward from inside the head, leaf gills on a plate that folds into a swept-back V.
model.py still builds the previous face."""
import sys, json, numpy as np, model as m
from math import radians, sin, cos, pi
from model import smin, smax, seg
OUT = m.O / 'faces-v3'
# head: snout length, half width, crown height, taper; eye: x, z, radius; gills: (angle, root, length), core/frill half widths
LEAF = ((5, (18.0, 4.6), 17.), (34, (17.4, 9.0), 20.), (61, (16.6, 13.0), 20.))
BASE = dict(xc=22., af=23.5, hw=18.4, up=15.0, taper=.42, drop=.30, eye=(7.0, 11.6, 2.2), happy=False, smile=False, leaf=LEAF, core=1.45, frill=4.0, fluffy=False, x0=15.0)
V = dict(A=BASE,
         B={**BASE, 'smile': True},
         C={**BASE, 'xc': 20., 'af': 19.0, 'hw': 19.0, 'up': 17.5, 'taper': .10, 'drop': .05, 'eye': (6.4, 11.0, 3.1), 'core': 1.7, 'frill': 4.6,
            'leaf': ((8, (19., 5.2), 14.), (36, (18.6, 10.), 17.), (62, (18.0, 14.8), 17.))},
         D={**BASE, 'fluffy': True, 'core': 2.6, 'frill': 4.9, 'leaf': ((10, (19.0, 6.0), 16.), (42, (18.4, 11.0), 19.), (68, (18.0, 14.2), 19.))},
         E={**BASE, 'happy': True, 'smile': True, 'up': 16.0, 'taper': .30, 'drop': .15, 'eye': (6.0, 12.0, 3.3)})
P = BASE; Z0 = 7.; DOWN = 14.; LEAN, SWEEP = radians(30), radians(25)
WALL, ARM, TRAVEL, FIT = 2.5, 2.4, 3.6, .15
BACK, FRONT = 2.4, 1.7      # red plate and black comb thickness in the slot
s_ = np.array((sin(LEAN), 0, cos(LEAN))); w_ = np.array((sin(SWEEP), cos(SWEEP), 0)); e_ = s_ - (s_ @ w_) * w_; e_ /= np.linalg.norm(e_); n_ = np.cross(w_, e_); n_ *= np.sign(n_[0])
def use(k):
    global P, EYE; P = V[k]; EYE = eye_frame()

# ---------- head ----------
def egg(X, Y, Z):
    a = np.where(X < P['xc'], P['af'], 19.); t = np.clip((P['xc'] - X) / P['af'], 0, 1.3)
    y = Y * (1 + P['taper'] * t ** 1.5); c = np.where(Z > Z0, P['up'] * (1 - P['drop'] * np.clip(t, 0, 1) ** 1.6), DOWN)
    return (np.abs((X - P['xc']) / a) ** 2.15 + np.abs(y / P['hw']) ** 2.15 + np.abs((Z - Z0) / c) ** 2.15 + 1e-9) ** (1 / 2.15)
def skin(X, Y, Z):   # signed distance to first order
    h = .05; f = egg(X, Y, Z); g = np.sqrt(((egg(X + h, Y, Z) - f) / h) ** 2 + ((egg(X, Y + h, Z) - f) / h) ** 2 + ((egg(X, Y, Z + h) - f) / h) ** 2)
    return (f - 1) / np.maximum(g, .025)
def eye_frame():
    x, z, r = P['eye']; ys = np.linspace(0, 25, 5001); y = ys[np.argmax(egg(x, ys, z) > 1)]
    g = np.array([egg(x + .01, y, z) - egg(x - .01, y, z), egg(x, y + .01, z) - egg(x, y - .01, z), egg(x, y, z + .01) - egg(x, y, z - .01)]); g /= np.linalg.norm(g); h = np.hypot(g[0], g[1])
    return dict(p=(x, y), n=g[:2] / h, tilt=h, z=z, r=r)
def eye_uv(X, Y): (px, py), (nx, ny) = EYE['p'], EYE['n']; dx, dy = X - px, np.abs(Y) - py; return dx * nx + dy * ny, -dx * ny + dy * nx
def eye2d(v, z):
    if not P['happy']: return np.hypot(v, z) - EYE['r']
    R = EYE['r']; ang = np.arctan2(z + 1.2, np.abs(v)); a0 = radians(8)   # an arch: a happy, closed eye
    end = np.hypot(np.abs(v) - R * cos(a0), z + 1.2 - R * sin(a0)); return np.where(ang > a0, np.abs(np.hypot(v, z + 1.2) - R), end) - .95
def nub(X, Y, Z, grow=0.):   # widens inward, so it prints without supports and centres itself
    u, v = eye_uv(X, Y); d = eye2d(v, (Z - EYE['z']) / EYE['tilt']) - .75 * np.clip(-skin(X, Y, Z) - 1.0, 0, 2.2); return np.maximum(d * .8, -WALL - .8 - u) - grow
def fork(X, Y, Z):
    """One red part: a low bar with two springy arms. The eyes snap out through the head from inside."""
    u, v = eye_uv(X, Y); top = EYE['z'] + EYE['r'] + 1.2; hw = max(3.9, EYE['r'] + 1.4)
    inside = skin(X, Y, Z) + 1.75
    arm = np.maximum(np.maximum(np.abs(u + WALL + ARM / 2) - ARM / 2, np.abs(v) - hw), Z - top)
    eye = smax(np.maximum(nub(X, Y, Z), -WALL - ARM / 2 - u), skin(X, Y, Z) - .5, .7)
    d = np.minimum(np.maximum(smin(arm, bar(X, Y, Z), 1.), inside), eye)
    return np.maximum(d, .15 - Z)
def arm_root(): return np.array(EYE['p']) - EYE['n'] * (WALL + ARM / 2)
def bar(X, Y, Z, grow=0.):
    q = arm_root(); y = np.abs(Y); t = plane(X, Y, Z)[2]
    d = np.minimum(seg(X, y, q, (P['x0'] - 3.5, 0.), 3.2), np.maximum(np.maximum(y - 4., X - 22), P['x0'] - 4 - X)) 
    return np.maximum(np.maximum(d - grow, Z - 2.8 - grow), t + .1 - 2 * grow)
def fork_room(X, Y, Z):   # what the head gives up: the arms, their travel, the bar and the eye openings
    u, v = eye_uv(X, Y); top = EYE['z'] + EYE['r'] + 1.45; hw = max(3.9, EYE['r'] + 1.4) + .25
    arm = np.maximum(np.maximum(np.maximum(u + WALL - .1, -u - WALL - ARM - TRAVEL), np.abs(v) - hw), Z - top)
    return np.minimum(np.maximum(np.minimum(arm, bar(X, Y, Z, .15)), skin(X, Y, Z) + 1.6), np.maximum(nub(X, Y, Z, FIT), -4 - u))

# ---------- gills: a runs outward along the plate, b up, t through it towards the tail ----------
def plane(X, Y, Z):
    d = (X - P['x0'], np.abs(Y), Z); return tuple(sum(q * c for q, c in zip(d, ax)) for ax in (w_, e_, n_))
def leaf(a, b, half, wavy):
    d = 99.
    for ang, base, L in P['leaf']:
        L = L if wavy else L - 1.8   # red runs round the black tip
        c, s = cos(radians(ang)), sin(radians(ang)); l = (a - base[0]) * c + (b - base[1]) * s; q = -(a - base[0]) * s + (b - base[1]) * c
        k = np.clip(l / L, 0, 1); wid = half * (.62 + .38 * np.sin(np.clip(k * 1.15 + .12, 0, 1) * pi) ** .8)
        if wavy: wid = wid + (.8 if P['fluffy'] else .38) * np.cos(l * 2 * pi / (4.6 if P['fluffy'] else 2.5)) * np.clip(l / 4, 0, 1) * np.clip((L - 3.5 - l) / 4, 0, 1)
        d = np.minimum(d, (np.hypot(l - np.clip(l, -2., L - half * .75), q) - wid) * .85)
    return d
def rootline(a): return 4.2 + np.maximum(a - 10.4, 0) * 3.4   # top edge of the plate inside the head: low in the middle, then steeply up through the cheek
def root(a, b, lim): return np.maximum(np.maximum((b - rootline(a)) * .28, a - lim), .35 - b)
def ridge(a, b, t): return np.hypot(np.hypot(np.maximum(np.abs(a - 13.) - 1.6, 0), b - 5.2), t + FRONT - .55) - .95   # snap on the front face, so the backs stay flat for printing
def along(a, b): return a - b * (s_ @ w_) / (s_ @ e_)   # constant while the plate slides in
def quilt(a, b):   # soft creases between the scallops and down the middle, so each leaf looks puffy
    d, best = 0., 99.
    for ang, base, L in P['leaf']:
        c, s = cos(radians(ang)), sin(radians(ang)); l = (a - base[0]) * c + (b - base[1]) * s; q = -(a - base[0]) * s + (b - base[1]) * c
        near = np.hypot(l - np.clip(l, 0, L - 4), q); g = np.maximum(.55 * np.clip(-np.cos(l * 2 * pi / 4.6 - np.abs(q) * .5), 0, 1) ** 2 * np.clip(np.abs(q) / 1.5, 0, 1), .6 * np.exp(-(q / .6) ** 2)) * np.clip(l / 3, 0, 1) * np.clip((L - 2 - l) / 2, 0, 1)
        d = np.where(near < best, g, d); best = np.minimum(best, near)
    return d
def front_of(a, b): return np.where(along(a, b) < 9.0, 0., FRONT)   # the middle stays thin, so the eye fork can reach over it
def seat(a, b, t, front): return np.maximum((b - rootline(a)) * .28 + .05, np.maximum(-front - t, t - BACK))   # what the slot can hold
def gill_red(a, b, t, clear, free):
    """Red plate with six leaves. It prints flat on its back. free: distance to the head over the whole way in."""
    front = front_of(a, b) if P['fluffy'] else 0.; r = np.maximum(np.maximum(root(a, b, 21.), clear + .15), seat(a, b, t, front)); f = np.where(a < 9, 9., leaf(a, b, P['frill'], True))
    half = 2.05 if P['fluffy'] else 1.8; g = smax(f, np.abs(t - BACK + half) - half + (quilt(a, b) if P['fluffy'] else 0), 2.6 if P['fluffy'] else 1.3)
    d = np.minimum(r, np.maximum(g, np.minimum(.25 - free, seat(a, b, t, front))))
    if not P['fluffy']: d = np.maximum(d, -(np.maximum(leaf(a, b, P['core'], False), t - .02) - .08))   # bed for the black core
    return np.minimum(d, ridge(a, b, t)) if P['fluffy'] else d
def comb(a, b, t, clear, free):
    """Black core: one flat, three-fingered piece each side, held between the red plate and the slot wall."""
    r = np.maximum(np.maximum(root(a, b, 21.), 9.3 - along(a, b)), np.maximum(clear + .15, seat(a, b, t, FRONT))); g = np.maximum(leaf(a, b, P['core'], False), 9.3 - along(a, b))
    g = np.maximum(g, np.minimum(.25 - free, seat(a, b, t, FRONT)))
    return np.minimum(smax(np.minimum(r, g), np.maximum(-np.where(clear > .1, FRONT - .3, FRONT) - t, t), .5), np.maximum(ridge(a, b, t), t + .4))
def slot(X, Y, Z):
    a, b, t = plane(X, Y, Z)
    front = np.where(along(a, b) < 8.8, 0., FRONT)
    d = np.maximum((b - rootline(a)) * .28, np.maximum(-front - t, t - BACK))
    return np.minimum(d - .12, ridge(a, b, t) - .05)
def smile(X, Y, Z): return np.maximum(np.maximum(np.hypot(np.minimum(0, 5.6 - np.abs(Y)), (Z - 6.2 - .085 * Y ** 2) / np.sqrt(1 + (.17 * Y) ** 2)) - .62, -skin(X, Y, Z) - 1.1), X - 12)
def head(X, Y, Z):
    j = m.JOINTS[0]; x = m.JX[0]; d = skin(X, Y, Z)
    d = smax(d, m.rear_limit(X, Y, x, j), 1.2); d = smin(d, m.hood(m.polar(X, Y, x)[0], Z, j), 2.4)
    if P['smile']: d = smax(d, -smile(X, Y, Z), .3)
    d = np.maximum(np.maximum(d, -fork_room(X, Y, Z)), -slot(X, Y, Z))
    return np.maximum(d, -m.cavity(X, Y, Z, x, j))
def shell(X, Y, Z): return smin(skin(X, Y, Z), m.hood(m.polar(X, Y, m.JX[0])[0], Z, m.JOINTS[0]), 2.4)
def way_in(X, Y, Z):   # distance to the head along the whole insertion path, sampled coarsely
    from scipy.ndimage import map_coordinates
    lo = np.array([X.min(), Y.min(), Z.min()]); n = [int((q.max() - a) / .8) + 3 for q, a in zip((X, Y, Z), lo)]
    G = np.meshgrid(*[a + .8 * np.arange(k) for a, k in zip(lo, n)], indexing='ij'); F = np.full(G[0].shape, 99.)
    for f in np.arange(0, 17, 1.): q = G[2] - s_[2] * f; F = np.minimum(F, np.where(q > 0, shell(G[0] - s_[0] * f, G[1], np.maximum(q, 0)), 99))
    return map_coordinates(F, np.stack(np.broadcast_arrays(*[(q - a) / .8 for q, a in zip((X, Y, Z), lo)])), order=1, mode='nearest')
def gills(X, Y, Z): return np.maximum(gill_red(*plane(X, Y, Z), shell(X, Y, Z), way_in(X, Y, Z)), .15 - Z)
def combs(X, Y, Z): return np.maximum(comb(*plane(X, Y, Z), shell(X, Y, Z), way_in(X, Y, Z)), .15 - Z)

# ---------- slim arms with red hands ----------
def wrist(ankle, toes): s = -1. if sum(t[0] for t in toes) < 3 * ankle[0] else 1.; return s, np.array((ankle[0] + (3.4 if s < 0 else 3.6), ankle[1] + (2.4 if s < 0 else 4.6)))
def key(X, Y, Z, W, D, g=0.):   # mushroom key: the hand cannot be pulled off sideways
    r = np.hypot(X - W[0], Y - W[1]); q = seg(X, Y, W, W - D * 6, 1.55)
    return np.maximum(np.minimum(r - 2.7 - .25 * np.clip(1 - np.abs(Z - 1.9) / 1.2, 0, 1), q) - g, Z - 3.6 - g)
def frame(ankle, toes): s, W = wrist(ankle, toes); E = np.array((ankle[0] - (2.6 if s < 0 else 1.6), ankle[1] - (1.6 if s < 0 else .2))); D = (W - E) / np.linalg.norm(W - E); return s, W, E, D
def arm(X, Y, Z, hip, ankle, toes):
    s, W, E, D = frame(ankle, toes); E2 = W - D * 5.0
    pl = smin(seg(X, Y, hip, E, 0, 0), seg(X, Y, E, E2, 0, 0), 1.); d = np.hypot(np.maximum(pl, 0), np.maximum(Z - 2.4, 0)) - 3.1
    return np.minimum(d, key(X, Y, Z, W, D))
def hand(X, Y, Z, ankle, toes):
    s, W, E, D = frame(ankle, toes); a0 = np.arctan2(D[1], D[0]); d = np.hypot(np.hypot(X - W[0], Y - W[1]), np.maximum(Z - 2.2, 0) * 1.35) - 4.6
    for k in (-72, -24, 24, 72):
        q = a0 + radians(k); T = W + 7.6 * np.array((cos(q), sin(q)))
        f = np.hypot(seg(X, Y, W, T, 0), np.maximum(Z - 1.6, 0)) - 1.35; f = np.minimum(f, np.hypot(np.hypot(X - T[0], Y - T[1]), np.maximum(Z - 1.7, 0)) - 1.85); d = smin(d, f, .8)
    back = (X - W[0]) * D[0] + (Y - W[1]) * D[1] + 3.3
    return np.maximum(np.maximum(np.maximum(d, -back), .15 - Z), -key(X, Y, Z, W, D, .08))
def limb_spec(i):
    cx = (m.JX[i - 1] + m.JX[i]) / 2; s = -1 if i == 1 else 1; h = m.HALFW[i]; A = (cx + s * .4, h + 4.6)
    return A, [(A[0] + 6.3 * cos(radians(a)), A[1] + 6.3 * sin(radians(a))) for a in (90 - s * 5 - 35, 90 - s * 5, 90 - s * 5 + 35)]

def build(job):
    k, n, h = job
    if k: use(k)
    B = (-2, -24, 0), (m.JX[0] + 14, 24, 30)
    if n == 'head': M = m.mesh(head, *B, h)
    elif n == 'eyes': M = m.mesh(fork, (-2, -22, 0), (24, 22, 22), h * .8, .15)
    elif n == 'gills': M = m.mesh(gills, (8, -42, 0), (56, 42, 38), h, .15)
    elif n == 'cores':
        if P['fluffy']: return k + '-' + n, None
        M = m.mesh(combs, (8, -42, 0), (56, 42, 38), h, .15)
    elif n.startswith('arms'): i = int(n[-1]); m.foot = arm; lo, hi = m.bounds(i); M = m.mesh(lambda X, Y, Z: m.segment(X, Y, Z, i), (lo[0], -34, 0), (hi[0], 34, 24), h)
    else:
        i = int(n[-1]); A, T = limb_spec(i); M = m.mesh(lambda X, Y, Z: hand(X, np.abs(Y), Z, A, T), (A[0] - 18, -36, 0), (A[0] + 18, 36, 8), h * .8, .15)
    want = 2 if n.startswith(('cores', 'hands')) else 1; parts = sorted(M.decompose(), key=lambda q: -q.volume())
    import manifold3d as m3
    M = m3.Manifold.batch_boolean(parts[:want], m3.OpType.Add); m.save(M, OUT / 'parts' / ((k + '-' if k else '') + n + '.stl'))
    return (k + '-' if k else '') + n, dict(cm3=round(M.volume() / 1000, 2), pieces=len(parts), stray_mm3=round(sum(p.volume() for p in parts[want:]), 3))
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    h = float(sys.argv[1]) if len(sys.argv) > 1 else .2; ks = sys.argv[2] if len(sys.argv) > 2 else 'ABCDE'
    jobs = [(k, n, h) for k in ks for n in ('head', 'eyes', 'gills', 'cores')] + [('', n, h) for n in ('arms-1', 'arms-3', 'hands-1', 'hands-3')]
    with ProcessPoolExecutor(6) as ex:
        for r in ex.map(build, jobs): print(*r)
