"""Input for lab/verify: the joints that broke or worried us, each as a small pair. Writes out/real/fe/<pair>/assembly.json; then: node lab/verify/run.mjs out/real/fe/<pair>/assembly.json --only strength
Same environment as gaps.py."""
import json
import trimesh
import real as r
def pair(name, a, b, kind, at, axis, lim, loads, hold):
    d = r.OUT / 'fe' / name; d.mkdir(parents=True, exist_ok=True)
    for n in (a, b): m = trimesh.load(r.OUT / f'{n}.stl'); m.merge_vertices(); m.simplify_quadric_decimation(face_count=16000).export(d / f'{n}.stl')
    m = trimesh.load(d / f'{b}.stl'); loads = [(k, trimesh.proximity.closest_point(m, [p])[0][0].tolist(), f) for k, p, f in loads]
    json.dump(dict(units='mm', parts=[dict(id=n, file=f'{n}.stl', material='PETG', infill=.3, print_up=[0, 0, 1]) for n in (a, b)], joints=[dict(id=name, type=kind, parent=a, child=b, origin=at, axis=axis, limits=lim, print_in_place=True)],
        loads=[dict(id=k, part=b, at=p, force_n=f) for k, p, f in loads], supports=[dict(part=a, at=hold, radius=7)]), open(d / 'assembly.json', 'w'))
for j, sgn in ((0, 1), (1, -1)):
    a = r.ARMS[j]; sh, el, wr, h = r.arm_points(j); p = [float(h[0]), float(h[1]) + 4.3, r.AZ - .6]       # in line with the hinge, or the arm would swing first
    pair(f'shoulder-{j}', f"link-{a['link']}", f'arm-{j}-L', 'revolute', [a['x'], r.AY, r.AZ], [-1, 0, 0], [-4, 104], [('straight', p, [0, 20, 0]), ('aslant', p, [14.1 * sgn, 14.1, 0])], [a['x'], 0, 0])
for i in range(7):                             # the heaviest pull and the two thinnest cups
    a, b = 'head' if i == 0 else f'link-{i}', f'link-{i + 1}'
    q = [158.6, 5.6, 3.9] if i == 6 else [r.PX[i] + r.RO[i] + 2, float(r.W(r.PX[i] + r.RO[i] + 2)), r.PZ[i]]            # on the solid foot of the tail, where the fan is pinned, not on one cheek
    pair(f'spine-{i}', a, b, 'ball', [r.PX[i], 0, r.PZ[i]], [0, 1, 0], [-r.BACK, r.DOWN], [('straight', q, [30, 0, 0]), ('aslant', q, [21.2, 21.2, 0])], [r.PX[i] - 12, 0, 0])
