"""Seated typing posture for the BodyParts3D skeleton. Pure numpy; run it to print the joint angles.
Subject faces +y, subject's left is -x. World z=0 is the desk top.
Pelvis and lumbar change from standing to sitting: pooled radiographic means, PMC10999916. Sizes: ANSUR II male medians."""
import numpy as np
from math import radians, degrees, sin, cos, asin, acos, pi
SHOE, POPLITEAL, SOFT = 25., 430., 20.     # soft: tissue under the sitting bones when loaded
SEAT = POPLITEAL + SHOE                    # seat above floor, feet flat
DESK = 690.                                # puts the home keys at elbow height; clears the 180 mm thigh
unit = lambda v: v/np.linalg.norm(v)
def tr(v): m = np.eye(4); m[:3, 3] = v; return m
def rot(axis, deg, at=(0, 0, 0)):
    a = unit(np.asarray(axis, float)); t = radians(deg); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    m = np.eye(4); m[:3, :3] = np.eye(3)+sin(t)*K+(1-cos(t))*K@K; at = np.asarray(at, float); m[:3, 3] = at-m[:3, :3]@at; return m
def ap(m, p): return m[:3, :3]@p+m[:3, 3]
def frame(a, b): a = unit(a); b = unit(b-a*(a@b)); return np.c_[a, b, np.cross(a, b)]
def place(r0, r1, p0, p1):                 # rotation taking frame r0 to r1, with point p0 landing on p1
    m = np.eye(4); m[:3, :3] = r1@r0.T; m[:3, 3] = p1-m[:3, :3]@p0; return m
FLIP = np.diag([-1., 1, 1, 1])

class Body:
    def __init__(s, npz, back=-430.):
        d = np.load(npz); s.J = {k[2:]: d[k].astype(float) for k in d.files if k[:2] == 'j_'}; s.d = d; J = s.J
        s.X = np.array([1., 0, 0]); s.back = back; s.swivel = None
        h = J['k2L']-J['wristL']; s.palm0 = np.cross(J['k4L']-J['k1L'], h); s.palm0 *= np.sign(s.palm0[1]); s.palm0 = unit(s.palm0)
        s.hand0 = frame(h, s.palm0)
    def trunk(s, pitch=-12., yaw=0., breathe=0.):
        J = s.J; T = {}; hip = (J['hipL']+J['hipR'])/2
        pel = rot(s.X, 20+3, hip)                                    # pelvis tips back 20 deg, trunk reclines 3
        T['pelvis'] = pel; up = pel
        for k in (5, 4, 3, 2, 1):                                    # lordosis 43 to 21 deg, shared by five discs
            T[f'dL{k}'] = up@rot(s.X, -2.2, J[f'dL{k}']); up = up@rot(s.X, -4.4, J[f'dL{k}']); T[f'L{k}'] = up
        up = up@rot(s.X, breathe, J['dL1']); T['chest'] = T['cart'] = up
        for k in (7, 6, 5, 4, 3, 2):
            q = pitch*.6/6; T[f'dC{k}'] = up@rot(s.X, q/2, J[f'dC{k}']); up = up@rot(s.X, q, J[f'dC{k}'])@rot((0, 0, 1), yaw*.4/6, J[f'dC{k}']); T[f'C{k}'] = up
        up = up@rot((0, 0, 1), yaw*.6, J['dC2']); T['C1'] = up
        T['skull'] = T['teeth'] = up@rot(s.X, pitch*.4, J['dC2']+np.array([0, 2, 30]))
        v = s.d['v_pelvis']; low = (v@pel[:3, :3].T+pel[:3, 3])[:, 2].min()
        root = tr([0, s.back-ap(pel, hip)[1], -DESK+SEAT+SOFT-low])
        return {k: root@m for k, m in T.items()}
    def leg(s, T):
        J = s.J; hip = ap(T['pelvis'], J['hipL']); floor = -DESK+SHOE+8
        ankle = np.array([hip[0]-35, hip[1]+440, floor+(J['ankleL'][2]-s.d['v_footL'][:, 2].min())])
        a, b = np.linalg.norm(J['kneeL']-J['hipL']), np.linalg.norm(J['ankleL']-J['kneeL'])
        d = ankle-hip; D = min(np.linalg.norm(d), a+b-1); n = unit(d); x = (a*a-b*b+D*D)/(2*D); up = np.array([0, .3, 1.]); up = unit(up-n*(up@n))
        knee = hip+n*x+up*max(0, a*a-x*x)**.5; f, t = unit(knee-hip), unit(ankle-knee)
        T['femurL'] = place(frame(J['kneeL']-J['hipL'], s.X), frame(f, s.X), J['hipL'], hip)
        T['shankL'] = place(frame(J['ankleL']-J['kneeL'], s.X), frame(t, s.X), J['kneeL'], knee)
        flex = degrees(acos(np.clip(f@t, -1, 1))); T['patellaL'] = T['femurL']@rot(s.X, -flex*.72, J['kneeL'])
        T['footL'] = place(np.eye(3), rot((0, 0, 1), 6)[:3, :3], J['ankleL'], ankle)
        return {'knee flexion': flex, 'thigh slope': degrees(asin(f[2]))}
    def arm(s, T, kb, wrist, knuckle, tips, thumb, search=False):
        """kb: 4x4 of the left keyboard half in model axes (u, -y, z). Points are given as (u, y, z) with y toward the palm."""
        J = s.J; P = lambda q: ap(kb, np.array([q[0], -q[1], q[2]], float)); N = -kb[:3, 2]
        W, K = P(wrist), P(knuckle); sh = ap(T['chest'], J['shoulderL'])
        hand = place(s.hand0, frame(unit(K-W), N), J['wristL'], W); F = hand[:3, :3]@unit(J['k2L']-J['wristL']); N = hand[:3, :3]@s.palm0
        a, b = np.linalg.norm(J['elbowL']-J['shoulderL']), np.linalg.norm(J['wristL']-J['elbowL'])
        d = W-sh; D = np.linalg.norm(d); assert D < a+b-3, f'out of reach {D:.0f}'
        n = d/D; x = (a*a-b*b+D*D)/(2*D); r = (a*a-x*x)**.5; e1 = unit(np.array([0, 0, -1.])+n*n[2]); e2 = np.cross(n, e1)
        def solve(sw):
            el = sh+n*x+(e1*cos(sw)+e2*sin(sw))*r; u, f = unit(el-sh), unit(W-el); h = unit(np.cross(u, f))
            ext = degrees(asin(np.clip(f@N, -1, 1))); inpl = unit(f-N*(f@N)); side = np.cross(N, F)
            ulnar_side = hand[:3, :3]@(J['k4L']-J['k1L']); ulnar_side = unit(ulnar_side-F*(ulnar_side@F)-N*(ulnar_side@N));   # square to the hand's long axis
            dev = degrees(asin(np.clip(inpl@ulnar_side, -1, 1)))   # + radial, toward the thumb
            hum = place(frame(J['elbowL']-J['shoulderL'], s.X), frame(u, h), J['shoulderL'], sh)
            uln = place(frame(J['wristL']-J['elbowL'], s.X), frame(f, h), J['elbowL'], el)
            ax = J['ulnheadL']-J['radheadL']; best = max(range(60, 186), key=lambda q: (uln[:3, :3]@rot(ax, q)[:3, :3]@s.palm0)@N)
            rad = uln@rot(ax, best, J['radheadL'])
            info = {'elbow angle': 180-degrees(acos(np.clip(u@f, -1, 1))), 'forearm slope': degrees(asin(f[2])), 'wrist extension': ext, 'wrist radial(+)/ulnar(-)': dev,
                    'pronation from handshake': best-90, 'upper arm out': degrees(asin(np.clip(-u[0], -1, 1))), 'upper arm forward': degrees(np.arctan2(u[1], -u[2]))}
            cost = dev**2+ext**2+.5*max(0, info['upper arm out']-20)**2*4+3*max(0, 6-info['upper arm out'])**2
            return cost, info, hum, uln, rad
        if search or s.swivel is None: s.swivel = min(np.radians(np.arange(-80, 81, 2.)), key=lambda q: solve(q)[0])
        cost, info, T['humerusL'], T['ulnaL'], T['radiusL'] = solve(s.swivel); T['handL'] = hand
        # Fingers: PIP flexes, DIP follows at two thirds of it, then the finger is aimed from its knuckle.
        for i in range(5):
            g = [J['mc1L'], J['k0L'], J['p0L'], J['t0L']] if i == 0 else [J[f'k{i}L'], J[f'p{i}L'], J[f'd{i}L'], J[f't{i}L']]
            goal = ap(np.linalg.inv(hand), P(thumb if i == 0 else tips[i-1])); toward = np.array([.8, .6, 0]) if i == 0 else s.palm0
            axis = np.cross(unit(g[3]-g[0]), toward); want = np.linalg.norm(goal-g[0])
            def bend(q):
                A = rot(axis, q, g[1]); return A, A@rot(axis, q*.67, g[2])
            dist = lambda q: np.linalg.norm(ap(bend(q)[1], g[3])-g[0]); lo, hi = -12., 105.
            for _ in range(26):
                m = (lo+hi)/2
                if dist(m) > want: lo = m
                else: hi = m
            A, B = bend(lo); v, w = unit(ap(B, g[3])-g[0]), unit(goal-g[0])
            c = np.cross(v, w); aim = rot(c, degrees(asin(min(1, np.linalg.norm(c)))) if v@w > 0 else 180-degrees(asin(np.linalg.norm(c))), g[0])
            H = hand@aim
            if i == 0: T['M0L'], T['P0L'], T['D0L'] = H, H@A, H@B
            else: T[f'P{i}L'], T[f'M{i}L'], T[f'D{i}L'] = H, H@A, H@B
            miss = np.linalg.norm(ap(H@B, g[3])-P(thumb if i == 0 else tips[i-1]))
            info[f'finger {i}'] = f'{lo:.0f} deg, miss {miss:.1f}'
        return info
HOME = dict(wrist=(76, 192, 39), knuckle=(82, 113, 54), tips=[(99, 58, 36), (80.6, 55, 36), (62, 58, 36), (43, 65, 36)], thumb=(107, 98, 27))
def half(px, n, tent):                     # same placement as model.py
    phi = degrees(asin(n*12/138)); return tr([px, 0, 0])@rot((0, 0, 1), -phi)@(tr([0, -3., 16.6])@rot((0, 1, 0), -5)@tr([0, 0, -8]) if tent == 25 else np.eye(4))@tr([-50, 35, 18])@rot((0, 1, 0), -20 if tent == 25 else -tent)@tr([-15, 0, 4])
if __name__ == '__main__':
    import sys
    b = Body(sys.argv[1])
    def cost(back, kb):
        b.back = back
        try: T = b.trunk(); i = b.arm(T, kb, **HOME, search=True)
        except AssertionError: return 1e9, None
        return i['wrist extension']**2+i['wrist radial(+)/ulnar(-)']**2+(max(0, abs(i['upper arm forward']-12)-10)*2)**2+(max(0, 92-i['elbow angle'])*2)**2, i
    for px, n, tent in ((-276, 0, 25), (-276, 1, 25), (-276, 3, 25), (-276, 3, 20), (-264, 3, 25), (-264, 5, 25), (-168, 0, 25), (-168, 1, 25), (-168, 2, 25), (-168, 3, 25), (-168, 4, 25), (-192, 1, 25)):
        kb = half(px, n, tent); back = min(range(-560, -365, 10), key=lambda q: cost(q, kb)[0]); i = cost(back, kb)[1]
        print(f'px {px} turn {degrees(asin(n*12/138)):.0f} tent {tent} hip y {back}:', {k: round(v) if not isinstance(v, str) else v for k, v in i.items() if 'finger' not in k or (px, n) == (-276, 3)})
        if (px, n, tent) == (-276, 3, 25): keep = back
    b.back = keep; T = b.trunk(); print('leg', {k: round(v) for k, v in b.leg(T).items()})
    top = lambda k: (b.d['v_'+k]@T[k][:3, :3].T+T[k][:3, 3]); seat = -DESK+SEAT
    print('sitting height %.0f (survey 918), eye %.0f (804), knee %.0f from floor (553), shoulder %.0f (~600)' % (top('skull')[:, 2].max()+6-seat, ap(T['skull'], b.J['orbit'])[2]-seat, top('femurL')[:, 2].max()+DESK, ap(T['chest'], b.J['shoulderL'])[2]+30-seat))
    print('home keys above desk %.0f, elbow above desk %.0f' % (ap(half(-276, 3, 25), np.array([80.6, -55, 30]))[2], ap(T['chest'], b.J['shoulderL'])[2]-286))
