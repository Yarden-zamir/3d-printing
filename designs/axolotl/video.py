"""Short film of the printable parts in the colours they print in.
uv run --no-project --python 3.13 --with bpy --with numpy video.py <out folder> <shot,shot> [scale %] [samples] [every nth frame]
Joint angles stay within 20 degrees, inside the checked 22 degree stops."""
import sys, numpy as np
from studio import *
FPS = 30; LEN = dict(face=4.4, turn=6.0, walk=6.0, curl=4.4, press=6.4, end=4.0); MAXA = 20.
def ease(t, a=0., b=1.): t = np.clip((t - a) / (b - a), 0, 1); return float(t * t * t * (t * (6 * t - 15) + 10))
def mix(a, b, k): return [p + (q - p) * k for p, q in zip(a, b)]
def wave(t, amp, speed=.75, lag=.82): return [MAXA * amp * (.35 + .65 * i / 6) * sin(2 * pi * speed * t - i * lag) for i in range(7)]
pi = np.pi
def chain(a):
    T = [Matrix.Identity(4)]
    for i, d in enumerate(a):
        assert abs(d) <= MAXA + 1e-6; c = Matrix.Translation((JX[i], 0, 0)); T.append(T[-1] @ c @ Matrix.Rotation(radians(d), 4, 'Z') @ c.inverted())
    return T
def pose(a, root=Matrix.Identity(4), up=(0, 0, 0)):   # up: how far pupils, face and gills still hang below their seat
    for o, m in zip(body, chain(a)): o.matrix_world = root @ m
    face.matrix_world = root @ Matrix.Translation((0, 0, -up[1])); pup.matrix_world = root @ Matrix.Translation((0, 0, -up[0])); g = Vector((sin(radians(30)), 0, cos(radians(30))))
    gills.matrix_world = root @ Matrix.Translation(-g * up[2]) @ gill_matrix()
def centred(a, x=0., k=1.):   # turn and shift the whole toy so the body stays on its line while the wave runs through it
    T = chain(a); m = np.array([list(t @ Vector((c, 0, 0))) for t, c in zip(T, [18] + [v + 9 for v in JX])]); u, _, v = np.linalg.svd(m[:, :2] - m[:, :2].mean(0)); yaw = np.arctan2(v[0][1], v[0][0]); yaw = (yaw + pi / 2) % pi - pi / 2
    R = Matrix.Rotation(-yaw * k, 4, 'Z'); c = R @ Vector((*m[:, :2].mean(0), 0)); return Matrix.Translation((x + 82 - c.x, -c.y * k, 0)) @ R
def cam(loc, at, lens, roll=0.):
    camera(loc, at, lens); S.camera.rotation_euler = (S.camera.rotation_euler.to_matrix().to_4x4() @ Matrix.Rotation(radians(roll), 4, 'Z')).to_euler(); d = (Vector(loc) - Vector(at)).normalized()
    key.location = Vector(at) + d * 190 + Vector((0, -50, 120)); key.rotation_euler = (Vector(at) - key.location).to_track_quat('-Z', 'Y').to_euler()
def orbit(at, r, deg, h): return (at[0] - r * cos(radians(deg)), at[1] - r * sin(radians(deg)), h)
def face_shot(t, n):
    k = ease(t / n); a = wave(t, .45, .5); a[0] = 4 * sin(2 * pi * .22 * t); pose(a); at = (13, 0, 12.5)
    cam(orbit(at, 178 - 26 * k, 38 - 26 * k, 66 - 10 * k), at, 84, 9 * ease(t / n, .35, .9))
def turn(t, n):
    k = ease(t / n, -.12, 1.12); k = (k - ease(0, -.12, 1.12)) / (ease(1, -.12, 1.12) - ease(0, -.12, 1.12)); a = wave(t, .75, .42, .75); pose(a, centred(a)); at = (74, 0, 7)
    cam(orbit(at, 272, 28 + 360 * k, 150), at, 47)
def walk(t, n):
    a = wave(t, .95, .95, .85); x = 95 - 27 * t; pose(a, centred(a, x)); at = (x + 50, 0, 7); cam((x - 160, -60 + 36 * ease(t / n), 104), at, 54)
def curl(t, n):
    k = ease(t / n, .06, .62); wag = 1 - .10 * (1 - np.cos(2 * pi * 1.5 * max(t - .66 * n, 0))) * ease(t / n, .66, .75); a = [-MAXA * k * wag for i in range(7)]
    R = Matrix.Rotation(radians(12 + 20 * k), 4, 'Z'); pose(a, Matrix.Translation((14, 0, 0)) @ R @ Matrix.Translation((-14, 0, 0))); at = mix((58, 10, 8), (50, -4, 8), k)
    cam(mix((-150, -92, 130), (-128, -98, 132), k), at, 50, 5 * k)
def press(t, n):
    p = t / n; q = ease(p, .06, .27); w = ease(p, .28, .50); g = ease(p, .50, .72); down = ease(p, .78, .97); lift = 100 * (1 - down)
    f = 27 * (1 - w); a = [3 * sin(2 * pi * .3 * t + i * .5) * (i > 0) for i in range(7)]
    pose(a, Matrix.Translation((0, 0, lift)), (f + 29 * (1 - q), f, 30 * (1 - g) + 76 * (1 - ease(p, .30, .54)))); z = 12 + lift - 4 * (1 - down) - 22 * (1 - w); at = (24, 0, z)
    cam(orbit(at, 235 - 45 * down, 33 - 8 * p, z + 16 + 40 * down), at, 54 + 6 * down)
def end(t, n):
    k = ease(t / n); a = [-8, -14, -15, -17, -15, -12, -10]; s = [0, .1, .2, .5, .8, 1, 1]; a = [v + 3.0 * q * sin(2 * pi * .8 * t - i * .6) for i, (v, q) in enumerate(zip(a, s))]; a = [max(-MAXA, min(MAXA, v)) for v in a]; a[0] += 2 * sin(2 * pi * .3 * t)
    pose(a, Matrix.Rotation(radians(28), 4, 'Z')); at = (50, 4, 8); cam(orbit(at, 235 - 16 * k, 34 - 7 * k, 112), at, 53, 4)
SHOT = dict(face=face_shot, turn=turn, walk=walk, curl=curl, press=press, end=end)
if __name__ == '__main__':
    out = Path(sys.argv[1]).resolve(); scale = int(sys.argv[3]) if len(sys.argv) > 3 else 100; sam = int(sys.argv[4]) if len(sys.argv) > 4 else 96; step = int(sys.argv[5]) if len(sys.argv) > 5 else 1
    import studio; setup(1920, 1080, sam); S = studio.S; S.render.resolution_percentage = scale
    l = bpy.data.lights.new('key', 'AREA'); l.energy = 1.1e5; l.size = 34; l.color = (1, .97, .93); key = bpy.data.objects.new('key', l); S.collection.objects.link(key)
    body = [load(q, 'black') for q in NAMES]; face, gills, pup = load('face-red', 'red'), load('gills-red', 'red'), load('pupils-black', 'black')
    for s in sys.argv[2].split(','):
        (out / s).mkdir(parents=True, exist_ok=True); N = round(LEN[s] * FPS)
        for f in range(0, N, step):
            p = out / s / f'{f:04d}.jpg'
            if p.exists(): continue
            SHOT[s](f / FPS, LEN[s]); S.render.image_settings.file_format = 'JPEG'; S.render.image_settings.quality = 96; still(p)
