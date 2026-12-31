"""Stiffness of the few-part version against the rail version, as voxels of solid PETG with every joint glued (which flatters the version with joints).
  python stiff.py half|riser|easel"""
import sys, numpy as np, trimesh, scipy.sparse as sp
from pathlib import Path
from scipy.sparse.linalg import cg
O = Path('out'); E, NU = 2000., .38
def hexk(h):
    C = E/((1+NU)*(1-2*NU))*np.array([[1-NU, NU, NU, 0, 0, 0], [NU, 1-NU, NU, 0, 0, 0], [NU, NU, 1-NU, 0, 0, 0], *[[0]*(3+i)+[(1-2*NU)/2]+[0]*(2-i) for i in range(3)]])
    c = np.array([(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)])*2-1; K = np.zeros((24, 24)); q = 3**-.5
    for p in c*q:
        d = np.array([[c[n, a]*np.prod([1+c[n, b]*p[b] for b in range(3) if b != a])/8 for a in range(3)] for n in range(8)])*2/h; B = np.zeros((6, 24))
        for n in range(8): x, y, z = d[n]; B[:, 3*n:3*n+3] = [[x, 0, 0], [0, y, 0], [0, 0, z], [y, x, 0], [0, z, y], [z, 0, x]]
        K += B.T@C@B*(h/2)**3
    return K, c
def solve(meshes, h, fixed, loads):
    lo = np.min([m.bounds[0] for m in meshes], 0); n = np.ceil((np.max([m.bounds[1] for m in meshes], 0)-lo)/h).astype(int); F = np.zeros(n, bool)
    for m in meshes:
        v = m.voxelized(h).fill() if False else None
        zs = np.arange(n[2])*h+lo[2]+h/2
        from shapely import contains_xy
        X, Y = np.meshgrid(np.arange(n[0])*h+lo[0]+h/2, np.arange(n[1])*h+lo[1]+h/2, indexing='ij')
        for k, z in enumerate(zs):
            if not m.bounds[0][2] < z < m.bounds[1][2]: continue
            s = m.section([0, 0, 1], [0, 0, z])
            if s is None: continue
            p2, T = s.to_2D(to_2D=np.array([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, -z], [0, 0, 0, 1.]]))
            for g in p2.polygons_full: F[:, :, k] |= contains_xy(g, X, Y)
    from scipy.ndimage import label
    L, c_ = label(F); F = L == 1+np.argmax(np.bincount(L.ravel())[1:]); el = np.argwhere(F); K, c = hexk(h); idx = lambda a: (a[..., 0]*(n[1]+1)+a[..., 1])*(n[2]+1)+a[..., 2]
    nod = idx(el[:, None, :]+(c[None]+1)//2); u, inv = np.unique(nod, return_inverse=True); inv = inv.reshape(-1, 8); P = np.c_[u//((n[1]+1)*(n[2]+1)), u//(n[2]+1) % (n[1]+1), u % (n[2]+1)]*h+lo
    dof = (inv[:, :, None]*3+np.arange(3)).reshape(-1, 24); A = sp.csr_matrix((np.tile(K.ravel(), len(el)), (np.repeat(dof, 24, 1).ravel(), np.tile(dof, (1, 24)).ravel())))
    fx = np.repeat(fixed(P), 3); free = np.where(~fx)[0]; A = A[free][:, free]; out = []; import pyamg; f3 = P[free[::3]//3]; f3 = f3-f3.mean(0); R6 = np.zeros((len(free), 6))
    for a in range(3): R6[a::3, a] = 1
    R6[0::3, 3], R6[1::3, 3], R6[1::3, 4], R6[2::3, 4], R6[0::3, 5], R6[2::3, 5] = -f3[:, 1], f3[:, 0], -f3[:, 2], f3[:, 1], f3[:, 2], -f3[:, 0]
    M = pyamg.smoothed_aggregation_solver(A.tobsr((3, 3)), B=R6).aspreconditioner()
    for name, where, f in loads:
        w = where(P); b = np.zeros(3*len(P)); f = np.array(f, float)
        for a in range(3): b[3*np.where(w)[0]+a] = f[a]/w.sum()
        x = np.zeros_like(b); x[free], info = cg(A, b[free], M=M, rtol=1e-5, maxiter=600); out.append((name, round(float(x.reshape(-1, 3)[w].mean(0)@f/np.linalg.norm(f)), 3), 'mm' if info == 0 else 'NOT CONVERGED'))
    print(f'  {len(el)} cells, {len(el)*h**3/1000:.0f} cm3, components {c_}, fixed nodes {int(fixed(P).sum())}', out)
def back(printed, placed):
    a, b = trimesh.load_mesh(printed, process=False).vertices, trimesh.load_mesh(placed, process=False).vertices; ca, cb = a.mean(0), b.mean(0); U, _, V = np.linalg.svd((b-cb).T@(a-ca)); D = np.diag([1, 1, np.linalg.det(V.T@U.T)]); R = V.T@D@U.T
    M = np.eye(4); M[:3, :3] = R; M[:3, 3] = ca-R@cb; assert np.abs(b@R.T+M[:3, 3]-a).max() < .1; return M
L = lambda p: trimesh.load_mesh(p)
what = sys.argv[1]
if what == 'half':                                            # plate space: z=0 is the keyboard side
    for lab, pr, d, names in (('rails', 'track20/saddle-left.stl', 'track20', ('saddle-L', 'frame-38-L', 'frame-176-L')), ('few parts', 'simple/stand-left.stl', 'simple/desk', ('stand-L',))):
        M = back(O/pr, O/d/'assembly'/f'{names[0]}.stl') if lab == 'rails' else np.linalg.inv(np.diag([-1., 1, 1, 1])@np.array(__import__('json').load(open(O/d/'facts.json'))['A'])); ms = [L(O/d/'assembly'/f'{n}.stl') for n in names]; bot = min(m.bounds[0][2] for m in ms); W = np.linalg.inv(M)
        for m in ms: m.apply_transform(M)
        dn = M[:3, :3]@[0, 0, -1.]; sd = M[:3, :3]@[1., 0, 0]; bk = M[:3, :3]@[0, 1., 0]
        wz = lambda P: P@W[2, :3]+W[2, 3]; top = lambda P: P[:, 2] < 2.1
        print(lab); solve(ms, 2., lambda P: (wz(P) < bot+2.2) if lab == 'rails' else ((P[:, 1] < 41) | (P[:, 1] > 181)) & ((P[:, 0] < 17) & (wz(P) < bot+2.2) | (P[:, 0] > 120) & (wz(P) < bot+9.2)), [('30 N down on the thumb edge', lambda P: top(P) & (P[:, 0] > 108), 30*dn), ('30 N down on the palm edge', lambda P: top(P) & (P[:, 1] > 172), 30*dn), ('20 N sideways', top, 20*sd), ('20 N front to back', top, 20*bk)])
elif what == 'shelf':                                         # print space: x away from the hands, y down, z along the keyboard + 4; screws and feet held
    m = L(O/'simple25/shelf.stl'); g = lambda z: 13+(z-9)*np.tan(np.radians(25)); th = np.radians(22); d = lambda P: (P[:, 0]-3.8)*np.cos(th)+(-P[:, 1]-29.5)*np.sin(th); n = lambda P: -(P[:, 0]-3.8)*np.sin(th)+(-P[:, 1]-29.5)*np.cos(th)
    fx = lambda P: (P[:, 0] < -20) & ((np.hypot(P[:, 1]-11, P[:, 2]-54) < 5) | (np.hypot(P[:, 1]-11, P[:, 2]-128) < 5)) | (P[:, 0] > 80) & (P[:, 1] > g(P[:, 2])-3)
    on = lambda P, a, b, z0, z1: (abs(n(P)) < 2.2) & (d(P) > a) & (d(P) < b) & (P[:, 2] > z0) & (P[:, 2] < z1); dn = np.array([10*np.sin(th), 10*np.cos(th), 0])
    solve([m], 2., fx, [('10 N click, far inner corner', lambda P: on(P, 95, 115, 126, 146), dn), ('10 N click, middle', lambda P: on(P, 50, 64, 60, 90), dn), ('10 N click, near inner corner', lambda P: on(P, 0, 15, 126, 146), dn), ('5 N swipe away', lambda P: on(P, 0, 115, 0, 146), (5*np.cos(th), -5*np.sin(th), 0))])
elif what == 'link':                                          # both boards at full reach, left stand's two feet held, right stand's two feet loaded
    ms = [L(O/'simple25/mac/assembly'/f'board-{q}.stl') for q in 'LR']; x = ms[1].bounds[1][0]-9; yr = ms[1].bounds[0][1]+17; yf = yr+153.6
    foot = lambda P, k: (abs(P[:, 0]-k*x) < 9) & ((abs(P[:, 1]-yr) < 9) | (abs(P[:, 1]-yf) < 9)); one = lambda P, y: (abs(P[:, 0]-x) < 9) & (abs(P[:, 1]-y) < 9)
    solve(ms, 2., lambda P: foot(P, -1), [('20 N pull apart', lambda P: foot(P, 1), (20, 0, 0)), ('20 N front to back', lambda P: foot(P, 1), (0, 20, 0)), ('20 N at the top foot only, turns the half', lambda P: one(P, yf), (20, 0, 0))])
elif what == 'riser':
    for lab, d, names, flo in (('rails', 'raised', ('riser-panel-L', 'riser-panel-R', 'riser-tie', 'riser-shelf'), 8.), ('few parts', 'simple/up', ('riser-panel--1', 'riser-panel-1', 'riser-cross'), 0.)):
        ms = [L(O/d/'assembly'/f'{n}.stl') for n in names]; top = lambda P: P[:, 2] > 170+(P[:, 1]+20)*.13
        print(lab); solve(ms, 3., lambda P: P[:, 2] < flo+3.1, [('20 N sideways', top, (20, 0, 0)), ('20 N backward', top, (0, 20, 0)), ('50 N down', top, (0, 0, -50))])
else:
    m = L(O/'simple/easel.stl')      # print space: z along the keyboard, y up
    print('easel', m.bounds.round(0).tolist()); X = m.bounds
    solve([m], 2., lambda P: (P[:, 1] > 1) & ((P[:, 0] > X[1][0]-10) | (P[:, 0] < X[0][0]+200) & (P[:, 1] < 9.5) & (P[:, 0] < -30)), [('5 N push near the top of the glass', lambda P: P[:, 1] < X[0][1]+40, (5*.82, -5*.57, 0))])
