"""Trackpad position against the hand model: clearance while typing, and how far the hand travels to touch it."""
import sys, numpy as np, skeleton as sk
from math import radians, sin, cos, atan, degrees
FACE, EDGE, RISE = 50., 1., 47.
def glass(d, stop=0, lift=0.):                     # (y toward the palm, z) on the glass, d up from its lower edge
    b = radians(FACE-degrees(atan(6/115))); a = radians(FACE)
    return -(EDGE+12*stop*cos(b)+d*cos(a)-lift*sin(a)), RISE+4*0+12*stop*sin(b)+d*sin(a)+lift*cos(a)
def keys(row):
    return {k: ([(a, b-19*row, c) for a, b, c in v] if k == 'tips' else (v[0], v[1]-19*row, v[2])) for k, v in sk.HOME.items()}
def touch(d=28., stop=0, back=0., up=0., pitch=0., side=0., lift=(0, 0, 9, 14)):
    """Hand pose with index and middle on the glass."""
    H = sk.HOME; w, k = np.array(H['wrist'], float), np.array(H['knuckle'], float); v = k-w; t = radians(pitch)
    v = np.array([v[0], v[1]*cos(t)-0, v[2]-v[1]*sin(t)]); v *= np.linalg.norm(k-w)/np.linalg.norm(v)
    w = w+[side, -back, up]; k = w+v; us = (101, 82, 63, 45)
    tips = [(u+side, *glass(d+(0, 6, 3, -8)[i], stop, 9+lift[i])) for i, u in enumerate(us)]   # 9 mm: fingertip flesh over the bone tip
    return dict(wrist=tuple(w), knuckle=tuple(k), tips=tips, thumb=(H['thumb'][0]+side, H['thumb'][1]-back*.8, H['thumb'][2]+up+12))
def solve(B, T, kb, stop=0, d=28.):
    best = (1e9,)
    for back in range(10, 90, 6):
        for up in range(-10, 60, 6):
            for pitch in range(-10, 40, 8):
                H = touch(d, stop, back, up, pitch); k = np.array(H['knuckle']); r = [np.linalg.norm(np.array(q)-k-[a, 0, 0]) for q, a in zip(H['tips'][:2], (19, 0))]
                over = sum(max(0, x-84)**2+max(0, 66-x)**2 for x in r)
                if over > 60 or k[2] < 47: continue
                q = dict(T)
                try: i = B.arm(q, kb, **H, search=True)
                except AssertionError: continue
                cost = back**2+up**2+over*20+4*max(0, abs(i['wrist extension'])-20)**2+2*i['wrist radial(+)/ulnar(-)']**2
                if cost < best[0]: best = (cost, back, up, pitch, i)
    return best
if __name__ == '__main__':
    B = sk.Body('out/anim/bones.npz', back=-370); T = B.trunk(pitch=-7); kb = sk.half(-276, 1, 25); K = np.linalg.inv(kb)
    b = radians(FACE-degrees(atan(6/115)))
    for row in (0, 1, 2):
        q = dict(T); B.arm(q, kb, **keys(row), search=True); near = 1e9
        for f in B.d.files:
            m = f[2:]
            if f[:2] != 'v_' or m not in q or m[-1] != 'L' or not (m[0] in 'PMD' or 'hand' in m): continue
            v = B.d[f]@q[m][:3, :3].T+q[m][:3, 3]; v = v@K[:3, :3].T+K[:3, 3]; a, n = v[:, 1], v[:, 2]    # a: away from the hand
            # Distance to the module's front outline: lower lip, then the glass.
            p0 = np.array([EDGE-1.5, RISE-14]); p1 = np.array([EDGE, RISE]); p2 = p1+115*np.array([cos(radians(FACE)), sin(radians(FACE))]); P = np.c_[a, n]
            for s, e in ((p0, p1), (p1, p2)):
                t = np.clip(((P-s)@(e-s))/((e-s)@(e-s)), 0, 1); near = min(near, np.linalg.norm(P-s-t[:, None]*(e-s), axis=1).min())
        print(f'typing {row} rows above home: bone to trackpad {near:.0f} mm')
    for stop in (0, 1, 2):
        c = solve(B, T, kb, stop); print('stop', stop, f'hand moves {np.hypot(c[1], c[2]):.0f} mm (forward {c[1]}, up {c[2]}), pitch {c[3]}', {k: round(v) for k, v in c[4].items() if 'finger' not in k and ('wrist' in k or 'elbow' in k)}, c[4]['finger 1'], c[4]['finger 2'])
