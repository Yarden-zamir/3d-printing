"""Clip of the trackpad module. python trackclip.py <frame folder> <first> <last> [step]"""
from pathlib import Path
H0 = Path(__file__).resolve().parent; src = (H0/'animate.py').read_text(encoding='utf8'); cut = src.index('OUT.mkdir(parents')
exec(compile(src[:cut], str(H0/'animate.py'), 'exec'))
import reach
A = H/'out'/'track'/'assembly'; PX = 276; peg = -json.load(open(H/'out'/'track'/'facts.json'))['shown']['peg']; dx = PX-peg
WHITE = mat((.85, .85, .87), .25); LIME = mat((.25, .6, .12))
def got(names, m): return join([stl(A/f'{n}.stl', RED if n[:3] == 'pin' else RUBBER if n[:4] == 'grip' else m, dx) for n in names])
mod = {'dock': got(['track-dock'], LIME), 'arms': got(['track-arm-a', 'track-arm-b'], LIME), 'brace': got(['track-brace', 'grip-shoe'], LIME), 'pins': got([f'pin-track-{k}' for k in (-1, 0, 1)], RED),
       'cradle': got(['track-cradle', 'grip-track--1', 'grip-track-1', 'grip-side--1', 'grip-side-1', 'pin-cradle--1', 'pin-cradle-1'], LIME), 'pad': got(['trackpad'], WHITE)}
phi = asin(12/138); HALF = T((PX, 0, 0)) @ R(phi, 4, 'Z')
def world(m): return HALF @ (FLIP @ m @ FLIP)
B25 = world(tilt(25)); NORMAL = (B25.to_3x3() @ V((0, 0, 1))).normalized()
b = radians(reach.FACE-3); UPS = (B25.to_3x3() @ V((0, cos(b), sin(b)))).normalized()      # up the slope of the cradle
body = sk.Body(H/'out'/'anim'/'bones.npz', back=-370); trunk = body.trunk(pitch=-7); KB = sk.half(-PX, 1, 25)
_, back, up, pitch, info = reach.solve(body, trunk, KB); print('touch', back, up, pitch)
def pose_of(m, t=0, dd=0., side=0., scroll=False):
    """m: 0 typing, 1 on the glass, passing through a small lift."""
    h, g = sk.HOME, reach.touch(28+dd, 0, back, up, pitch, side, (0, 0, 9, 14)); arc = 9*sin(pi*m)
    mix = lambda p, q: tuple(np.array(p, float)*(1-m)+np.array(q, float)*m+np.array([0, 0, arc]))
    return {k: ([mix(p, q) for p, q in zip(h[k], g[k])] if k == 'tips' else mix(h[k], g[k])) for k in h}
sw = []
for m in (0, 1): body.arm(dict(trunk), KB, **pose_of(m), search=True); sw.append(body.swivel)
body.arm(dict(trunk), KB, **sk.HOME, search=True); swL = body.swivel
arrow = bpy.data.meshes.new('a'); arrow.from_pydata([(x*1.5, -y*1.5, 0) for x, y in ((0, 0), (0, 17), (4, 13.4), (7, 19.5), (9.8, 18.2), (7, 12.4), (12, 12))], [], [(0, 1, 2, 3, 4, 5, 6)]); cur = bpy.data.objects.new('cur', arrow); S.collection.objects.link(cur); add(cur, mat((1, 1, 1), .5, 0, 6))
USE = 7.; END2 = 17.
def pose2(t):
    use = t >= USE
    for o in (*riser.values(), *extras): o.hide_render = True
    for q in (0, 1):
        for i in range(3): bars[q][i].matrix_world = rubber[q][i].matrix_world = T((-342+228*i, -138*cos(phi)*q, 0))
    e = lambda a, b: ease(t, a, b)
    hov = V((0, 0, 0)) if use else NORMAL*170*(1-e(1.5, 2.4)); slide = 0 if use else 12*(1-e(2.5, 3))
    for s, k in (('L', 1), ('R', -1)):
        half = T((-k*PX, 0, 0)) @ R(-k*phi, 4, 'Z'); board = tilt(25); ch = board @ tilt(20).inverted(); u = rise(1)
        held = board @ T((slide, 0, 0)) if k < 0 else board; st = held @ tilt(20).inverted()
        if k < 0: board, ch, u, held, st = (FLIP @ m @ FLIP for m in (board, ch, u, held, st))
        lift = T(hov) if k < 0 else T((0, 0, 0))
        parts['saddle', s].matrix_world = half @ ch; parts['frame', 20, s].matrix_world = half @ u; parts['wedge', 25, s].matrix_world = half
        studs[s].matrix_world = lift @ half @ st
        for p in moving: parts[p, s].matrix_world = lift @ half @ held
    for n, a, way in (('dock', .2, NORMAL*110), ('brace', 3.1, V((0, 190, 0))), ('arms', 3.6, NORMAL*170), ('pins', 4.4, V((0, 60, 0))), ('cradle', 4.7, UPS*150), ('pad', 5.5, UPS*60+NORMAL*110)):
        f = 1 if use else e(a, a+.8); mod[n].matrix_world = T(way*(1-f)); mod[n].hide_render = not use and t < a
    base.matrix_world = T((0, -90, 11)); lid.matrix_world = T((0, 34, 23)) @ R(-radians(112), 4, 'X')
    for o in people: o.hide_render = not use
    # On the glass between 2.2 and 7.4 s of use: a pointer move, then a two finger scroll.
    q = t-USE; m = ease(q, 1.7, 2.3)*(1-ease(q, 7.4, 8)); p = max(0, min(1, (q-2.5)/2.3)); r = max(0, min(1, (q-5.1)/2.1))
    side = 22*sin(tau*p); dd = 10*sin(tau*p*1.0+0)*sin(pi*p)+9*sin(2*tau*r)
    cx, cy = -35+3.2*side, -110+3.2*10*sin(tau*p)*sin(pi*p); cur.matrix_world = lid.matrix_world @ T((cx, cy, -1.2)) @ Matrix.Diagonal((1, -1, 1, 1)) @ R(0, 4, 'X')
    cur.hide_render = not use
    if use:
        base_pose = body.trunk(pitch=-7, yaw=3*sin(q*.5), breathe=.5*sin(q*1.5)); body.leg(base_pose); tr4 = lambda x: Matrix(x.tolist())
        for s in 'LR':
            typing = 1-m if s == 'R' else 1; typing = typing if typing > .98 else 0
            lift = {f: finger(s, f, q+.4)*typing for f in range(5)}
            if s == 'R' and m > 0: P_ = pose_of(m, q, dd*ease(q, 2.3, 2.5), side); body.swivel = sw[0]*(1-m)+sw[1]*m
            else: P_ = sk.HOME; body.swivel = sw[0] if s == 'R' else swL
            z = dict(base_pose); body.arm(z, KB, P_['wrist'], P_['knuckle'], [(u, y, h+lift[i+1]) for i, (u, y, h) in enumerate(P_['tips'])], (*P_['thumb'][:2], P_['thumb'][2]+lift[0]*.7))
            for n, M_ in z.items():
                if n in base_pose and n[-1] != 'L': bones[n].matrix_world = tr4(M_)
                elif n[-1] == 'L': bones[n[:-1]+s].matrix_world = tr4(M_) if s == 'L' else FLIP @ tr4(M_) @ FLIP
            for f in range(5):
                K_ = tr4(KB) @ T((0, 0, min(0, lift[f]*(.7 if f == 0 else 1)))); parts[('key', f), s].matrix_world = K_ if s == 'L' else FLIP @ K_ @ FLIP
        g = ease(q, 0, 10); ang = radians(-38+22*g); at = V((235, -25, 105)); co.location = at+V((640*cos(ang), 640*sin(ang), 330)); cam.lens = 36
    else:
        g = ease(t, 0, USE); ang = radians(38-62*g); at = V((275, -20, 90)); co.location = at+V((620*cos(ang), 620*sin(ang), 330)); cam.lens = 36
    co.rotation_euler = (at-co.location).to_track_quat('-Z', 'Y').to_euler()
OUT.mkdir(parents=True, exist_ok=True)
for f in range(FIRST, min(LAST, int(END2*FPS)), STEP):
    pose2(f/FPS); S.render.filepath = str(OUT/f'{f:04d}.png'); bpy.ops.render.render(write_still=True)
