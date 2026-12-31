"""How far may the trackpad lean over the keys? python lean.py <angle> [edge] [rise]
Angle: glass against the keyboard, 90 is square to it, more leans over the keys toward the user."""
import sys, numpy as np, skeleton as sk, reach
from math import radians, sin, cos, degrees, acos
from scipy.optimize import minimize
FACE = float(sys.argv[1]); EDGE = float(sys.argv[2]) if len(sys.argv) > 2 else 1.; RISE = float(sys.argv[3]) if len(sys.argv) > 3 else 47.
a = radians(FACE); along = np.array([cos(a), sin(a)]); off = np.array([-sin(a), cos(a)])       # (away from the hand, up)
B = sk.Body('out/anim/bones.npz', back=-370); T = B.trunk(pitch=-7); kb = sk.half(-276, 1, 25)
if '--simple' in sys.argv:                          # the few-part stand, left copy of the right half
    import json; F_ = np.diag([-1., 1, 1, 1]); kb = F_@np.array(json.load(open('out/simple25/desk/facts.json'))['A'])@np.diag([1., -1, -1, 1])
K = np.linalg.inv(kb)
into = kb[:3, :3]@np.array([0, sin(a), -cos(a)])                                                # model axes (u, away, up)
def near(q):
    m_ = 1e9
    for f in B.d.files:
        m = f[2:]
        if f[:2] != 'v_' or m not in q or m[-1] != 'L' or not (m[0] in 'PMD' or 'hand' in m): continue
        v = B.d[f]@q[m][:3, :3].T+q[m][:3, 3]; v = v@K[:3, :3].T+K[:3, 3]; P = v[:, 1:]-np.array([EDGE, RISE]); t = np.clip(P@along, 0, 115)
        d = np.linalg.norm(P-t[:, None]*along, axis=1); d = np.where((P@off < 0) & (t > 0) & (t < 115), -d, d); m_ = min(m_, d.min())
    return m_
typing = []
for row in (0, 1, 2):
    q = dict(T); B.arm(q, kb, **reach.keys(row), search=True); typing.append(round(float(near(q))))
H = sk.HOME; w0, k0 = np.array(H['wrist'], float), np.array(H['knuckle'], float); v0 = k0-w0
def pose(x):
    back, up, pitch, d = x; t = radians(pitch); v = np.array([v0[0], v0[1]*cos(t)+v0[2]*sin(t), v0[2]*cos(t)-v0[1]*sin(t)]); w = w0+[0, -back, up]
    tips = []
    for i, u in enumerate((101, 82, 63, 45)):
        p = np.array([EDGE, RISE])+along*(d+(0, 6, 3, -8)[i])+off*(9+(0, 0, 6, 9)[i]); tips.append((u, -p[0], p[1]))
    return dict(wrist=tuple(w), knuckle=tuple(w+v), tips=tips, thumb=(107, 98-back*.8, 27+up+12))
def score(x, full=False):
    P = pose(x); q = dict(T)
    try: i = B.arm(q, kb, **P, search=False)
    except AssertionError: return 1e6
    pad = [degrees(acos(np.clip((q[f'D{n}L'][:3, :3]@B.palm0)@into, -1, 1))) for n in (1, 2)]
    miss = sum(float(i[f'finger {n}'].split()[-1]) for n in (1, 2)); wr = i['wrist extension']; k = P['knuckle']
    c = .15*(x[0]**2+x[1]**2)+200*miss**2+4*max(0, wr-25)**2+4*max(0, -wr-15)**2+1.5*max(0, max(pad)-35)**2+30*max(0, 47-k[2])**2+30*max(0, 22-P['wrist'][2])**2+50*max(0, 12-x[3])**2+50*max(0, x[3]-90)**2+i['wrist radial(+)/ulnar(-)']**2
    if full: return dict(move=round(float(np.hypot(x[0], x[1]))), forward=round(float(x[0])), up=round(float(x[1])), glass=round(float(x[3])), pad=round(max(pad)), wrist=round(wr), miss=round(miss, 1), bend=i['finger 1'].split()[0], hand_clear=round(float(near(q))))
    return c
q = dict(T); B.arm(q, kb, **sk.HOME, search=True)
best = min((minimize(score, s, method='Nelder-Mead', options=dict(maxiter=120, xatol=.5, fatol=2)) for s in ((45, 8, 0, 28), (10, 30, 20, 40), (0, 50, 40, 60))), key=lambda r: r.fun)
print(f'{FACE:.0f} deg edge {EDGE:.0f} rise {RISE:.0f}: bone to glass typing home/up1/up2 {typing}', score(best.x, True))
if '--simple' in sys.argv:
    import json; json.dump([float(v) for v in best.x], open('out/simple25/touch.json', 'w'))
    q1 = dict(T); score_ = pose(best.x); B.arm(q1, kb, **score_, search=False); q0 = dict(T); B.arm(q0, kb, **sk.HOME, search=True)
    np.savez(f'out/simple25/pose-{FACE:.0f}-{EDGE:.0f}-{RISE:.0f}.npz', **{'touch_'+k: v for k, v in q1.items()}, **{'type_'+k: v for k, v in q0.items()})
