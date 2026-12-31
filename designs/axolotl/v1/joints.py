"""Compare joint ideas in one tail-sized envelope with a small linear-elastic voxel model and real contact.
sh run.sh joints.py [voxel mm]. The partner is rigid and pushes only where the gap closes. No friction. Results in out/joints.json."""
import sys, json, os
from math import radians, pi
import numpy as np, scipy.sparse as sp
from concurrent.futures import ProcessPoolExecutor
from model import *
E, NU = 1700., .38   # printed PETG, assumed
T = TAIL
def cyl(X, Y, cx, r): return np.hypot(X - cx, Y) - r
def box(X, Y, Z, a, b):
    return np.maximum.reduce(np.broadcast_arrays(a[0] - X, X - b[0], a[1] - Y, Y - b[1], a[2] - Z, Z - b[2]))
def shell(X, Y, Z, j):   # shared outer envelope of a socket: hood plus a block to hold it by
    return np.maximum(np.minimum(hood(polar(X, Y, 0)[0], Z, j), box(X, Y, Z, (-j.rs - 2, -j.rs, 0), (-3, j.rs, j.h - 1))), -Z)
def stub(X, Y, Z, j): return np.maximum(np.minimum(box(X, Y, Z, (j.rs + .5, -j.rs, 0), (j.rs + 6, j.rs, j.h - 1)), box(X, Y, Z, (3, -j.w / 2, 0), (j.rs + 1, j.w / 2, j.hn))), -Z)
def hooded(j):
    return dict(f=lambda X, Y, Z: np.maximum(shell(X, Y, Z, j), -cavity(X, Y, Z, 0, j)),
                m=lambda X, Y, Z: np.maximum(np.minimum(male(X, Y, Z, 0, j, j.rs + 1), box(X, Y, Z, (j.rs + .5, -j.rs, 0), (j.rs + 6, j.rs, j.h - 1))), -Z), j=j)
def opened(j):           # same knuckle, full height, nothing over it
    k = replace(j, z3=30., hn=30.)
    return dict(f=lambda X, Y, Z: np.maximum(shell(X, Y, Z, j), -cavity(X, Y, Z, 0, k)),
                m=lambda X, Y, Z: np.maximum(np.maximum(np.minimum(male(X, Y, Z, 0, k, j.rs + 1), box(X, Y, Z, (j.rs + .5, -j.rs, 0), (j.rs + 6, j.rs, j.h - 1))), Z - 10.4), -Z), j=j)
def ball(j):
    R, c, n = 4.9, 5.6, 2.5
    def b(X, Y, Z): return np.sqrt(X ** 2 + Y ** 2 + (Z - c) ** 2) - R
    def m(X, Y, Z): return np.maximum(np.minimum(np.minimum(b(X, Y, Z), np.maximum(np.hypot(Y, Z - c) - n, np.maximum(-X, X - j.rs - 1))), box(X, Y, Z, (j.rs + .5, -j.rs, 0), (j.rs + 6, j.rs, j.h - 1))), -Z)
    def f(X, Y, Z):
        q = np.arctan2(np.hypot(Y, Z - c), X); cone = np.hypot(X, np.hypot(Y, Z - c)) * np.sin(np.clip(q - radians(26), -pi / 2, pi / 2)) - n
        return np.maximum(shell(X, Y, Z, j), -np.minimum(b(X, Y, Z) - j.gap, cone - j.gap))
    return dict(f=f, m=m, j=j)
def ring(j, t, h):       # link through a loop: the loop is closed by one bar of t by h
    def f(X, Y, Z):
        loop = np.maximum(np.maximum(np.abs(Y) - 4 - max(t, 2.4), np.maximum(X - 4.0 - t, -9 - X)), Z - h); hole = np.maximum(np.abs(Y) - 4., np.maximum(X - 4., -4. - X))
        return np.maximum(np.minimum(np.maximum(loop, -hole), box(X, Y, Z, (-j.rs - 2, -j.rs, 0), (-6, j.rs, j.h - 1))), -Z)
    def m(X, Y, Z): return np.maximum(np.minimum(cyl(X, Y, 1.0, 2.6), box(X, Y, Z, (1, -2.6, h + .5), (j.rs + 6, 2.6, h + 4))), -Z)
    return dict(f=f, m=m, j=j)
def real(i, a=0.):          # the finished segments, so face contact counts too; a turns the partner first
    j, x = JOINTS[i], JX[i]; F = lambda X, Y, Z: np.maximum(head(X + x, Y, Z) if i == 0 else segment(X + x, Y, Z, i), -Z); G = lambda X, Y, Z: np.maximum(paddle(X + x, Y, Z) if i == 6 else segment(X + x, Y, Z, i + 1), -Z)
    c, s = cos(radians(a)), sin(radians(a)); rot = lambda f, s: lambda X, Y, Z: f(c * X + s * Y, c * Y - s * X, Z)
    return dict(f=F, m=G, fo=rot(F, -s), mo=rot(G, s), j=j, y=JOINTS[i].rs + 5)
IDEAS = {**{f'finished {n}{t}, {w}': (real(i, a), k) for n, i in (('tail joint', 5), ('body joint', 1)) for t, a in (('', 0.), (' at its side stop', 21.)) for w, k in (('socket', 'f'), ('neck', 'm'))},'thin loop, like the failed kind (1.6 x 3.0 bar, assumed)': (ring(T, 1.6, 3.), 'f'), 'thick loop (3.4 x 5.0 bar)': (ring(T, 3.4, 5.), 'f'),
         'ball socket, socket': (ball(T), 'f'), 'ball socket, neck': (ball(T), 'm'), 'open knuckle, socket': (opened(T), 'f'), 'open knuckle, neck': (opened(T), 'm'),
         'hooded knuckle (tail), socket': (hooded(T), 'f'), 'hooded knuckle (tail), neck': (hooded(T), 'm'), 'hooded knuckle (body), socket': (hooded(BODY), 'f'), 'hooded knuckle (body), neck': (hooded(BODY), 'm')}
# force N and moment N mm on the partner, about the joint centre at z=5
LOADS = {'pull 100 N': (100, 0, 0, 0, 0, 0), 'bend up 0.8 N m': (0, 0, 0, 0, -800, 0), 'bend down 0.8 N m': (0, 0, 0, 0, 800, 0), 'twist 0.5 N m': (0, 0, 0, 500, 0, 0), 'pull 100 N at the side stop': (92.7, 37.5, 0, 0, 0, 0), 'pull 100 N back and down': (70.7, 0, -70.7, 0, 0, 0), 'side bend 0.8 N m': (0, 0, 0, 0, 0, 800)}
def hexK(h):
    g = np.array([-1, 1]) / 3 ** .5; C = np.zeros((6, 6)); l = E * NU / (1 + NU) / (1 - 2 * NU); m = E / 2 / (1 + NU); C[:3, :3] = l; C[range(3), range(3)] += 2 * m; C[range(3, 6), range(3, 6)] = m
    N = np.array([[(i >> 0) & 1, (i >> 1) & 1, (i >> 2) & 1] for i in range(8)]) * 2 - 1
    def B(p):
        d = np.stack([N[:, a] * np.prod([(1 + N[:, b] * p[b]) for b in range(3) if b != a], 0) for a in range(3)], 1) / 8 * 2 / h; b = np.zeros((6, 24))
        for i in range(8): x, y, z = d[i]; b[:, 3 * i:3 * i + 3] = [[x, 0, 0], [0, y, 0], [0, 0, z], [y, x, 0], [0, z, y], [z, 0, x]]
        return b
    return sum(B((a, b, c)).T @ C @ B((a, b, c)) for a in g for b in g for c in g) * (h / 2) ** 3, C @ B((0, 0, 0)), N
def solve(arg):
    os.environ['MKL_NUM_THREADS'] = '2'; from importlib.metadata import files; os.environ['PYPARDISO_MKL_RT'] = str(next(f for f in files('mkl') if 'mkl_rt' in f.name).locate().resolve()); import pypardiso
    name, h = arg; I, side = IDEAS[name]; j = I['j']; sys.stdout.reconfigure(line_buffering=True); own, other = (I['f'], I.get('mo', I['m'])) if side == 'f' else (I['m'], I.get('fo', I['f']))
    ax = [np.arange(-j.rs - 2, j.rs + 6.01, h), np.arange(-I.get('y', j.rs), I.get('y', j.rs) + .01, h), np.arange(0, j.h + (3 if 'y' in I else 0) + .01, h)]
    c = np.meshgrid(*[a[:-1] + h / 2 for a in ax], indexing='ij'); solid = own(*c) < 0
    from scipy.ndimage import label; lb, n = label(solid); solid = lb == np.argmax(np.bincount(lb.ravel())[1:]) + 1
    el = np.argwhere(solid); shp = [len(a) for a in ax]; Ke, S, N = hexK(h)
    corner = (el[:, None, :] + (N[None] + 1) // 2); gid = np.ravel_multi_index(corner.reshape(-1, 3).T, shp); un, inv = np.unique(gid, return_inverse=True); conn = inv.reshape(-1, 8); nn = len(un)
    P = np.stack([ax[a][k] for a, k in enumerate(np.unravel_index(un, shp))], 1)
    dof = (conn[:, :, None] * 3 + np.arange(3)).reshape(-1, 24); K = sp.coo_matrix((np.tile(Ke.ravel(), len(el)), (np.repeat(dof, 24, 1).ravel(), np.tile(dof, (1, 24)).ravel())), (3 * nn + 6,) * 2).tocsr()
    fix = P[:, 0] < -j.rs - 1 if side == 'f' else P[:, 0] > j.rs + 3; big = np.zeros(3 * nn + 6); big[:3 * nn][np.repeat(fix, 3)] = 1e8; big[3 * nn:3 * nn + 3] = .02; big[3 * nn + 3:] = 2.
    K = K + sp.diags(big); loop = 'loop' in name; Kr = sp.diags(np.r_[np.zeros(3 * nn + 3), np.full(3, 1e6)])
    cnt = np.bincount(conn.ravel(), minlength=nn); p = P[(cnt < 8) & ~fix]; ids = np.flatnonzero((cnt < 8) & ~fix); D = lambda q, F: F(q[:, 0], q[:, 1], q[:, 2])
    ok = (p[:, 2] > .3); p, ids = p[ok], ids[ok]
    e = .05; g = D(p, other); nrm = np.stack([(D(p + e * np.eye(3)[a], other) - D(p - e * np.eye(3)[a], other)) / 2 / e for a in range(3)], 1); nrm /= np.linalg.norm(nrm, axis=1)[:, None] + 1e-9
    gap = np.maximum(g + np.clip(D(p, own), -h, h), .02); near = gap < 1.6; p, ids, nrm, gap = p[near], ids[near], nrm[near], gap[near]
    arm = p - [0, 0, 5.]; rot = np.cross(arm, nrm); kp = 3000. * h * h
    m = len(p); r = np.repeat(np.arange(m), 9); cols = np.concatenate([ids[:, None] * 3 + np.arange(3), np.tile(3 * nn + np.arange(6), (m, 1))], 1).ravel(); val = np.concatenate([nrm, -nrm, -rot], 1).ravel()
    G = sp.csr_matrix((val, (r, cols)), (m, 3 * nn + 6)); out = {}
    for ln, F in LOADS.items():
        if ('side' in ln) != ('at its side stop' in name) and not ('at the side' in ln and 'finished' not in name): continue
        F = list(F)
        if side == 'm': F = [-v for v in F]
        if (loop and ln != 'pull 100 N') or ('ball' in name and 'pull' not in ln and side == 'f'): continue   # these swivel freely, so a small-motion model says nothing
        f = np.zeros(3 * nn + 6); f[-6:] = F; on = gap < np.percentile(gap, 30); x = None
        q = np.array(F, float); q = q / np.linalg.norm(q); est = np.where(-(nrm @ q[:3] + rot @ q[3:]) < -.3, gap, 9); on = est < est.min() + .12
        for it in range(40):
            Ga = G[on]; x = pypardiso.spsolve(sp.csr_matrix((K + Kr if loop else K) + kp * Ga.T @ Ga), f - kp * Ga.T @ gap[on]); new = (gap + G @ x) < 0
            ch = (new != on).sum(); on = new if it < 25 else np.where(np.random.rand(m) < .5, new, on)
            if ch <= max(1, .004 * on.sum()): break
        s = np.einsum('ij,ej->ei', S, x[dof]); w = np.zeros((len(s), 3, 3)); w[:, 0, 0], w[:, 1, 1], w[:, 2, 2] = s[:, 0], s[:, 1], s[:, 2]; w[:, 0, 1] = w[:, 1, 0] = s[:, 3]; w[:, 1, 2] = w[:, 2, 1] = s[:, 4]; w[:, 0, 2] = w[:, 2, 0] = s[:, 5]
        away = np.abs(P[conn].mean(1)[:, 0] - (-j.rs - 1 if side == 'f' else j.rs + 3)) > 1.; k = max(int(round(1. / h ** 3)), 1)
        top = lambda v: float(np.sort(v[away])[-k]); pr = np.linalg.eigvalsh(w)[:, -1]; con = kp * np.maximum(-(gap + G @ x), 0); carried = -(nrm * con[:, None]).sum(0)
        i = np.argsort(np.where(away, pr, -1))[-k:]
        out[ln] = dict(tension=round(top(pr), 1), across_layers=round(top(s[:, 2]), 1), move_mm=round(float(np.linalg.norm(x[-6:-3])), 2), turn_deg=round(float(np.degrees(np.linalg.norm(x[-3:]))), 1), at=[round(float(v), 1) for v in P[conn[i]].mean((0, 1))], carried=[round(float(-v), 1) for v in carried], iterations=it + 1)
    return name, dict(nodes=nn, loads=out)
if __name__ == '__main__':
    h = float(sys.argv[1]) if len(sys.argv) > 1 else .5; R = {}
    with ProcessPoolExecutor(5) as ex:
        for n, r in ex.map(solve, [(n, h) for n in IDEAS if not sys.argv[2:] or any(a in n for a in sys.argv[2:])]):
            R[n] = r; print(n, r['nodes']); [print('   ', k, v) for k, v in r['loads'].items()]
    f = O / 'joints.json'; f.write_text(json.dumps({**(json.loads(f.read_text()) if f.exists() else {}), **R}, indent=1))
