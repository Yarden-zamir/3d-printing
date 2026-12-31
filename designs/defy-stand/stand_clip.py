"""Video of the few-part stand at 25 degrees, from the exported print files.
  python stand_clip.py <frame folder> <first> <last> [step]     (run `simple.py 25` first)"""
from pathlib import Path
H0 = Path(__file__).resolve().parent; src = (H0/'animate.py').read_text(encoding='utf8')
def part(a, b=None): i = src.index(a); return src[i:src.index(b, i) if b else None]
exec(compile(src[:src.index('# --- the stand:')], 'a1', 'exec'))
RUBBER = mat((.015, .015, .015), .9)
exec(compile(part('def slab(', 'studs = {s:'), 'a2', 'exec'))
parts = {}; moving = {'shell': join(shell), 'caps': join(fixed), **{('key', i): join([o]) for i, o in live.items()}}
for n, o in moving.items(): parts[n, 'L'] = o; parts[n, 'R'] = mirror(o)
exec(compile(part('# --- laptop: 355.7', '# Beside the pack'), 'a3', 'exec'))
exec(compile(part('# Keystrokes', 'BUILD = 15.5'), 'a4', 'exec'))
strokes = {s: [(at+12*i, f) for i in range(2) for at, f in strokes[s]] for s in 'LR'}

# --- placement, as in simple.py
P25 = H/'out'/'simple25'; TILT, D0, U0, PX, PY0, BUMP = radians(25), 13., 5., 121/cos(radians(25)), 188., 2.
SOLE = R(-TILT, 4, 'Y') @ Matrix.Diagonal((1, -1, -1, 1)) @ T((-U0, 0, -D0)); TURNZ = Matrix.Diagonal((1, -1, -1, 1))
def board_at(D, yo=38): return T((-D/2, yo-PY0, BUMP))
def half_at(D, turn, yo=38, lift=0): return T((-D/2, yo-PY0, BUMP+lift)) @ R(-radians(turn), 4, 'Z') @ T((-PX, PY0, 0)) @ SOLE
A0 = half_at(330, 10); want = Matrix(json.load(open(P25/'desk'/'facts.json'))['A']); assert max(abs((FLIP @ A0)[i][j]-want[i][j]) for i in range(4) for j in range(4)) < .01
def got(names, m, frame, folder='desk'):
    """Assembly pieces as one object in the space of `frame`."""
    o = join([stl(P25/folder/'assembly'/f'{n}.stl', RUBBER if n[:4] == 'foot' else m) for n in names]); inv = frame.inverted(); o.data.transform(inv)
    if inv.determinant() < 0: o.data.flip_normals()
    return o
LIME, WHITE, STEEL, SAND = mat((.25, .6, .12)), mat((.85, .85, .87), .25), mat((.75, .76, .8), .3, .9), mat((.98, .5, .12))
OB = {'standL': got(['stand-L', 'foot-0-L', 'foot-1-L'], TEAL, A0), 'standR': got(['stand-R', 'foot-0-R', 'foot-1-R'], TEAL, FLIP @ A0),
      'boardL': got(['board-L']+[f'foot-b{i}-L' for i in range(4)], ORANGE, board_at(330)), 'boardR': got(['board-R', 'foot-b0-R', 'foot-b1-R'], SAND, FLIP @ board_at(330)),
      'studL': got([f'stud-{i}-L' for i in range(4)], ALU, A0), 'studR': got([f'stud-{i}-R' for i in range(4)], ALU, FLIP @ A0),
      'shelf': got(['shelf', 'foot-s0-R', 'foot-s1-R'], LIME, FLIP @ A0), 'bolts': got(['bolt-0', 'bolt-1'], STEEL, FLIP @ A0), 'pad': got(['trackpad'], WHITE, FLIP @ A0),
      'screws': got([f'screw-{i}-{s}' for i in (0, 1) for s in 'LR']+['screw-b0', 'screw-b1'], STEEL, Matrix.Identity(4)),
      'panelL': got(['riser-panel--1'], AMBER, Matrix.Identity(4), 'up'), 'panelR': got(['riser-panel-1'], AMBER, Matrix.Identity(4), 'up'), 'cross': got(['riser-cross'], AMBER, Matrix.Identity(4), 'up')}
# --- office monitor and a small cafe table
SCREEN = mat((.03, .05, .09), .4, 0, 1); mon = [cube((815, 22, 365), (0, 380, 345), BLACK, 6), cube((795, 1, 345), (0, 368, 345), SCREEN), cube((60, 40, 200), (0, 405, 120), BLACK, 5), cube((280, 200, 10), (0, 395, 5), BLACK, 4)]
mon += [cube((90+(i*67) % 210, .6, 9), (-330+(90+(i*67) % 210)/2, 367, 480-22*i), glow[i % 4]) for i in range(13)]; mon = join(mon)
cafe = join([cube((800, 600, 22), (0, -40, -11), mat((.75, .68, .58), .5), 10), cube((60, 60, 640), (0, -40, -342), METAL, 5), cube((420, 420, 22), (0, -40, -670), METAL, 8)]); desk = join(desk)
arrow = bpy.data.meshes.new('a'); arrow.from_pydata([(x*2.6, 0, -y*2.6) for x, y in ((0, 0), (0, 17), (4, 13.4), (7, 19.5), (9.8, 18.2), (7, 12.4), (12, 12))], [], [(0, 1, 2, 3, 4, 5, 6)]); cur = bpy.data.objects.new('cur', arrow); S.collection.objects.link(cur); add(cur, mat((1, 1, 1), .5, 0, 6))
low = bpy.data.lights.new('low', 'AREA'); low.energy = 1.1e7; low.size = 700; lowo = bpy.data.objects.new('low', low); S.collection.objects.link(lowo); lowo.location = (-300, -500, -600); lowo.rotation_euler = (V((0, -70, 0))-lowo.location).to_track_quat('-Z', 'Y').to_euler()
ALL = [*OB.values(), *parts.values(), base, lid, mon, cafe, desk, floor, cur, lowo, *people]

# --- the right hand on the glass; same numbers as lean_shelf.py
FACE, EDGE, RISE = 25., 2., 34.; along = np.array([cos(radians(FACE)), sin(radians(FACE))]); off = np.array([-along[1], along[0]]); BEST = json.load(open(P25/'touch.json'))
def touch(dd=0., side=0., up=0.):
    b_, u_, pitch, d = BEST; b_ += .85*dd*along[0]; u_ += .85*dd*along[1]+up; d += dd; hw, hk = np.array(sk.HOME['wrist'], float), np.array(sk.HOME['knuckle'], float); v = hk-hw; t = radians(pitch)
    v = np.array([v[0], v[1]*cos(t)+v[2]*sin(t), v[2]*cos(t)-v[1]*sin(t)]); w = hw+[side*.8, -b_, u_]; tips = []
    for i, u in enumerate((101, 82, 63, 45)):
        p = np.array([EDGE, RISE])+along*(d+(0, 6, 3, -8)[i])+off*(9+(0, 0, 6, 9)[i]+up); tips.append((u+side, -p[0], p[1]))
    return dict(wrist=tuple(w), knuckle=tuple(w+v), tips=tips, thumb=(107+side*.8, 98-b_*.8, 27+u_+12))
def pose_of(m, dd, side):
    h, g = sk.HOME, touch(dd, side); arc = 10*sin(pi*m); mix = lambda p, q: tuple(np.array(p, float)*(1-m)+np.array(q, float)*m+np.array([0, 0, arc]))
    return {k: ([mix(p, q) for p, q in zip(h[k], g[k])] if k == 'tips' else mix(h[k], g[k])) for k in h}
KB = np.array(A0 @ TURNZ); trunk0 = body.trunk(pitch=-7); sw = []
for m in (0, 1):
    i_ = body.arm(dict(trunk0), KB, **pose_of(m, 0, 0), search=True); sw.append(body.swivel); print('hand', m, {k: round(v) for k, v in i_.items() if not isinstance(v, str)})

# --- scenes
CUTS = dict(build=0, under=6, click=9.5, shelf=14, dist=19.5, turn=25.5, office=31, hand=37.5, cafe=50, riser=57, apart=63.5, end=69)
CAPS = [('build', 'Two boards join the halves. The holes set the distance and the angle'), ('under', 'Six small screws from below lock it'), ('click', 'The keyboard clicks on and off'), ('shelf', 'Trackpad shelf: one piece, two screws. The trackpad just rests in it'),
        ('dist', 'Distance: move the board in 12 mm steps, then screw it down'), ('turn', 'Angle: turn each half inward by 0, 5, 10 or 15 degrees'), ('office', 'At the office'), ('hand', 'Slide your hand forward about 4 cm to point, swipe and scroll'),
        ('cafe', 'Coffee shop: the 16-inch MacBook sits between the halves'), ('riser', 'Optional: raise the MacBook (without the trackpad shelf)'), ('apart', 'Comes apart for the backpack')]
def show(*names):
    for n in names:
        if n == 'keys':
            for o in parts.values(): o.hide_render = False
        elif n == 'people':
            for o in people: o.hide_render = False
        elif isinstance(n, str): OB[n].hide_render = False
        else: n.hide_render = False
RIG = ('standL', 'standR', 'boardL', 'boardR', 'studL', 'studR', 'keys'); TOP = ('shelf', 'bolts', 'pad')
def rig(D, turn, yo=38, right=0., stands=0., kb=None):
    """right: lift of everything on the right board; stands: extra lift of both stands off their boards; kb: extra move of the keyboard in plate space."""
    L, Rr = half_at(D, turn, yo, stands), FLIP @ half_at(D, turn, yo, stands+right); k_ = kb or Matrix.Identity(4)
    OB['boardL'].matrix_world = board_at(D, yo); OB['boardR'].matrix_world = FLIP @ T((0, 0, right)) @ board_at(D, yo)
    OB['standL'].matrix_world = L; OB['standR'].matrix_world = Rr; OB['studL'].matrix_world = L @ k_; OB['studR'].matrix_world = Rr @ k_
    for p in moving: parts[p, 'L'].matrix_world = L @ k_ @ TURNZ; parts[p, 'R'].matrix_world = Rr @ k_ @ TURNZ @ FLIP
    for n in TOP: OB[n].matrix_world = Rr
def look(at, ang, rad, z, lens=40):
    a = radians(ang); at = V(at); co.location = at+V((rad*cos(a), rad*sin(a), z)); cam.lens = lens; co.rotation_euler = (at-co.location).to_track_quat('-Z', 'Y').to_euler()
def laptop(m, opened): base.matrix_world = m; lid.matrix_world = m @ T((0, 124, 12)) @ R(-radians(opened), 4, 'X')
def hands(q, m, dd, side):
    pose = body.trunk(pitch=-7+2*sin(q*.8), yaw=4*sin(q*.5), breathe=.5*sin(q*1.5)); body.leg(pose); tr4 = lambda x: Matrix(x.tolist())
    for s in 'LR':
        typing = 1 if s == 'L' or m < .02 else 0; lift = {f: finger(s, f, q+.4)*typing for f in range(5)}
        P_ = pose_of(m, dd, side) if s == 'R' and m > 0 else sk.HOME; body.swivel = sw[0]*(1-m)+sw[1]*m if s == 'R' else sw[0]
        z = dict(pose); body.arm(z, KB, P_['wrist'], P_['knuckle'], [(u, y, h+lift[i+1]) for i, (u, y, h) in enumerate(P_['tips'])], (*P_['thumb'][:2], P_['thumb'][2]+lift[0]*.7))
        for n, M_ in z.items():
            if n in pose and n[-1] != 'L': bones[n].matrix_world = tr4(M_)
            elif n[-1] == 'L': bones[n[:-1]+s].matrix_world = tr4(M_) if s == 'L' else FLIP @ tr4(M_) @ FLIP
        for f in range(5):
            K_ = tr4(KB) @ T((0, 0, min(0, lift[f]*(.7 if f == 0 else 1)))); parts[('key', f), s].matrix_world = K_ if s == 'L' else FLIP @ K_ @ FLIP

def frame(t):
    for o in ALL: o.hide_render = True
    name = [k for k, v in CUTS.items() if v <= t][-1]; q = t-CUTS[name]; e = lambda a, b: ease(q, a, b); show(floor)
    if name == 'build':
        show(desk, 'boardL', 'boardR'); rig(330, 10); r = 1-e(.9, 2.2); OB['boardR'].matrix_world = FLIP @ T((-170*r, 0, 130*r)) @ board_at(330)
        for s, a in (('L', 2.6), ('R', 3.6)):
            if q >= a: f = 1-e(a, a+1.2); show('stand'+s); OB['stand'+s].matrix_world = T((0, 0, 190*f)) @ OB['stand'+s].matrix_world
        look((0, -70, 25), -112+20*e(0, 6), 700, 560)
    elif name == 'under':
        show(lowo, 'boardL', 'boardR', 'standL', 'standR', 'screws'); rig(330, 10); OB['screws'].matrix_world = T((0, 0, -75*(1-e(.7, 2.1)))); look((0, -75, 5), -78-14*e(0, 3.5), 420, -420)
    elif name == 'click':
        show(desk, *RIG); rig(330, 10, kb=T((12*(1-e(2.1, 2.8)), 0, -150*(1-e(.5, 1.9))))); look((150, -70, 60), -62+22*e(0, 4.5), 660, 380)
    elif name == 'shelf':
        show(desk, *RIG, 'shelf'); rig(330, 10); up_ = 1-e(.3, 1.5); OB['shelf'].matrix_world = FLIP @ A0 @ T((0, -200*up_, 0))
        if q > 1.6: show('bolts'); OB['bolts'].matrix_world = FLIP @ A0 @ T((0, -110*(1-e(1.7, 2.7)), 0))
        if q > 2.9: show('pad'); f = 1-e(2.9, 4.1); OB['pad'].matrix_world = FLIP @ A0 @ T((0, -45*f, -130*f))
        look((205, 10, 65), 112-62*e(1.8, 5.5), 600, 330)
    elif name == 'dist':
        show(desk, *RIG, *TOP); D, l = hop(q, .5, 5.4, [330, 282, 246, 294, 342, 390, 438, 390, 342, 330], 22); rig(D, 10, right=l); look((0, -60, 30), -102+14*e(0, 6), 1040, 700)
    elif name == 'turn':
        show(desk, *RIG, *TOP); a, l = hop(q, .5, 4.7, [10, 5, 0, 5, 10, 15, 10], 14); rig(330, a, stands=l); look((0, -50, 30), -88+3*e(0, 5), 900, 820)
    elif name in ('office', 'hand'):
        q2 = t-CUTS['office']; show(desk, *RIG, *TOP, 'people', mon, cur); rig(330, 10); show(base, lid); laptop(T((-545, 60, 1)), 0)
        g = q-1.6 if name == 'hand' else -1; m = ease(g, 0, .7)*(1-ease(g, 9.3, 10)); p = max(0, min(1, (g-.9)/2.8)); w_ = max(0, min(1, (g-4)/2.2)); r = max(0, min(1, (g-6.5)/2.5))
        side = 24*sin(tau*p)-30*sin(pi*w_)*sin(tau*w_); dd = 16*sin(pi*p)**2+13*(1-cos(tau*2*r))/2; hands(q2, m, dd, side)
        cur.matrix_world = T((60+9*24*sin(tau*p), 366, 330+9*16*sin(pi*p)**2))
        if name == 'office': look((0, -130, 150), 218+34*ease(q, 0, 6.5), 2050, 620, 36)
        else: k = ease(q, 0, 12.5); look((195, 10, 105), -28-14*k, 620, 330, 36)
    elif name == 'cafe':
        show(cafe, *RIG, *TOP, base, lid); D = 330+108*e(.3, 1.5); D, l = (438, 0) if q > 1.5 else (D, 20*sin(pi*e(.3, 1.5))); rig(D, 10, right=l); f = 1-e(1.6, 2.9); laptop(T((0, -85, 13+230*f)), 110*e(3.1, 4.5))
        if q < 1.5: base.hide_render = lid.hide_render = True
        look((0, -40, 70), -118+48*e(1, 7), 1250, 600)
    elif name == 'riser':
        show(desk, *RIG, 'panelL', 'panelR'); rig(258, 10, yo=14)
        for n, s in (('panelL', -1), ('panelR', 1)): OB[n].matrix_world = T((s*160*(1-e(.2, 1.2)), 0, 0))
        if q > 1.3: show('cross'); OB['cross'].matrix_world = T((0, 0, 190*(1-e(1.3, 2.3))))
        if q > 2.5: show(base, lid); lz = 210-248.1*sin(radians(8))+2; laptop(T((0, 0, 200*(1-e(2.5, 3.7)))) @ T((0, -16.4, lz)) @ R(radians(8), 4, 'X') @ T((0, 124.05, 0)), 113*e(3.9, 5.2))
        look((0, 30, 130), -128+46*e(0, 6.5), 1150, 420, 36)
    else:
        show(desk, 'standL', 'standR', 'boardL', 'boardR', 'shelf', 'pad', 'keys', 'studL', 'studR'); rig(330, 10); h = e(.4, 2.6)
        def fly(o, to, up=0): a_, b_ = o.matrix_world.copy(), to; m_ = a_.lerp(b_, h); m_.translation.z += up*sin(pi*h); o.matrix_world = m_
        for s, k in (('L', -1), ('R', 1)):
            F_ = Matrix.Identity(4) if k < 0 else FLIP; fly(OB['stand'+s], F_ @ T((-190 if k < 0 else -120, 260, .5)) @ Matrix.Diagonal((1, -1, 1, 1)), 120)
            K_ = F_ @ T((-560, 100, 1)); st = F_ @ T((-560, 100, 1)) @ TURNZ; fly(OB['stud'+s], st, 200)
            for p in moving: fly(parts[p, s], K_ if k < 0 else K_ @ FLIP, 200)
        for n in ('shelf', 'pad'): fly(OB[n], T((90, 60, 0)) @ OB[n].matrix_world, 20)
        fly(OB['boardL'], T((-90, -190, 1)), 40); fly(OB['boardR'], FLIP @ T((-90, -190, 6)) @ T((0, 0, 0)), 60)
        look((0, -10, 0), -98+14*e(0, 5.5), 1250, 980)

if __name__ == '__main__':
    exec(compile(part('S.render.engine', 'OUT.mkdir(parents'), 'a5', 'exec')); OUT.mkdir(parents=True, exist_ok=True)
    for f in range(FIRST, min(LAST, int(CUTS['end']*FPS)), STEP): frame(f/FPS); S.render.filepath = str(OUT/f'{f:04d}.png'); bpy.ops.render.render(write_still=True)
