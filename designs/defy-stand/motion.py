"""Motions the static check cannot see: clicking on, pins, wedge on frame, taking a half off beside the riser, hands under the laptop."""
import trimesh, numpy as np, skeleton as sk
from pathlib import Path
from math import radians, cos, sin
O = Path('out'); L = lambda f: trimesh.load_mesh(O/f'{f}.stl')
def hit(a, b, d=(0, 0, 0)):
    b = b.copy(); b.apply_translation(d); return trimesh.boolean.intersection([a, b], engine='manifold').volume
A = 'desk25/assembly/'; R = 'raised/assembly/'
def axes(t, turn=1):                                   # uphill, square to the plate, for the left half
    p = np.arcsin(turn*12/138); r = np.array([[cos(p), sin(p), 0], [-sin(p), cos(p), 0], [0, 0, 1]])
    return r@[cos(radians(t)), 0, sin(radians(t))], r@[-sin(radians(t)), 0, cos(radians(t))]
up, out = axes(25); sad = L(A+'saddle-L'); st = [L(A+f'stud-{i}-L') for i in range(4)]
print('studs slide 0..12 mm', [round(sum(hit(sad, s, up*d) for s in st), 2) for d in range(0, 13, 3)], 'lift out at 12 mm', [round(sum(hit(sad, s, up*12+out*h) for s in st), 2) for h in (1, 3, 5)], 'locked, lift 1 mm (must hit)', round(sum(hit(sad, s, out) for s in st)))
p = L(A+'plug-L'); print('plug against studs', [round(hit(s, p), 2) for s in st])
f, w = L(A+'frame-38-L'), L(A+'wedge-38-L'); u5, o5 = axes(5); print('frame off wedge along its slope, ribs only', [round(hit(w, f, o5*h), 2) for h in (0, 2, 4, 6)])
n = L(R+'pin-riser-front-1'); b = trimesh.util.concatenate([L(R+'riser-panel-R')]); print('riser lifts 1 mm onto its pin (must hit)', round(hit(n, b, (0, 0, 1)), 1), 'pin seated', round(hit(n, b), 2))
q = L(R+'riser-panel-L'); half = [L(R+f'{x}-L') for x in ('defy', 'keys')]
print('25 deg half slides 12 mm beside the riser', round(sum(hit(q, h, up*12) for h in half), 1))
B = sk.Body('out/anim/bones.npz', back=-370); T0 = B.trunk(pitch=-7); lean = radians(8); z0 = 210-248.1*sin(lean)
for row in (0, 1, 2):
    T = dict(T0); H = {k: ([(a, b-19*row, c) for a, b, c in v] if k == 'tips' else (v[0], v[1]-19*row, v[2])) for k, v in sk.HOME.items()}
    B.arm(T, sk.half(-168, 1, 25), **H, search=True); m = 1e9
    for k in B.d.files:
        if k[:2] != 'v_' or k[-1] != 'L' or k[2:] not in T or not (k[2] in 'PMD' or 'hand' in k): continue
        v = B.d[k]@T[k[2:]][:3, :3].T+T[k[2:]][:3, 3]; y, z = v[:, 1]+20, v[:, 2]-z0; s, nn = y*cos(lean)+z*sin(lean), -y*sin(lean)+z*cos(lean)
        g = (s > -9) & (abs(v[:, 0]) < 178)
        if g.any(): m = min(m, (-nn[g]).min())
    print(f'whole hand {row} rows up: bone to laptop {m:.0f} mm' if m < 1e8 else f'whole hand {row} rows up: not under the laptop')
