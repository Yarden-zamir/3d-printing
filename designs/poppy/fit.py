"""Can every piece be put in by hand, and does any layer start in the air?  Same environment as gaps.py, plus shapely."""
import json, sys
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor
import numpy as np, trimesh, manifold3d as mf, shapely as sh
import real as r
from gaps import solid, turn
def rod(a, b, rad=.875): a, b = np.array(a, float), np.array(b, float); m = trimesh.creation.cylinder(rad, segment=[a, b], sections=24); return mf.Manifold(mf.Mesh(m.vertices.astype(np.float32), m.faces.astype(np.uint32)))
def slide(name, still, moving, d, far, start=.3):
    def over(a, b):                            # simplified meshes sometimes give nonsense for one place: then ask again a hair beside it
        return min((a.translate((0, e, e / 2)) ^ b).volume() for e in (0, .004, -.007))
    d = r.norm(d); worst = max((over(m.m.translate(tuple(d * t)), s.m), t) for t in np.linspace(start, far, 24) for m in moving for s in still); return worst[0] < (1.2 if 'flame' in name else .1), f'{name:34} most overlap on the way {worst[0]:.3f} mm3 at {worst[1]:.1f} mm'
def ways():
    for j in (0, 1): yield lambda j=j: slide(f'hand {j} from above', [solid(f'arm-{j}-L')], [solid(f'hand-{j}-L')], (0, 0, 1), 9)
    yield lambda: slide('fan from behind', [solid('link-7')], [solid('fan')], (1, 0, 0), 32)
    yield lambda: slide('gill into the cheek', [solid('head')], [solid('gill-L'), solid('vein-L')], r.GM, 12)
    yield lambda: slide('eye from outside', [solid('head')], [solid('eye-L')], r.EN, 6)
    yield lambda: slide('mouth from the front', [solid('head')], [solid('mouth')], (-1, 0, 0), 7)
    for k in range(5):                         # from the seam, past the next link that hangs down; the fan goes in later
        yield lambda k=k: slide(f'back flame {k} from the seam', [solid(f'link-{k + 2}'), *[turn(solid(n), (r.PX[k + 2], 0, r.PZ[k + 2]), (0, 1, 0), r.DOWN) for n in [f'link-{k + 3}'] + ([f'crest-{k + 1}'] if k < 4 else [])]], [solid(f'crest-{k}')], (1, 0, 0), 22, 3.4)      # the first 3 mm jam on purpose; the ridge may touch
def screw():                                   # the head of an M3 x 8 below the belly, and its point inside the head
    import trimesh.geometry as tg
    T = trimesh.transformations.translation_matrix(r.GPIN + r.GS * ((r.SCREW[2] - r.GPIN[2]) / r.GS[2])) @ tg.align_vectors([0, 0, 1], r.GS); out = []
    for n, rad, h in (('countersunk head 6 mm', 3., 0.), ('flat head 5.5 x 2 mm', 2.75, 2.)):
        a = np.linspace(0, 2 * np.pi, 60); top = (.55 if h else 0) - h; p = np.c_[rad * np.cos(a), rad * np.sin(a), 0 * a + top, 1 + 0 * a] @ T.T; tip = np.array([0, 0, top + h + 8, 1]) @ T.T if h else np.array([0, 0, 8, 1]) @ T.T; out.append((p[:, 2].min() > .05, f'{n}: lowest point {p[:, 2].min():.2f} mm above the desk, point of the screw at z {tip[2]:.1f}'))
    return min(o for o, _ in out), ' | '.join(t for _, t in out)
def pull():                                    # hanging fully bent, a flame must meet the ridge when it backs out
    out = [(k, max((solid(f'crest-{k}').full.translate((d, 0, 0)) ^ solid(f'link-{k + 2}').full).volume() for d in (.6, .9, 1.2))) for k in range(5)]; return min(v for _, v in out) > .05, 'flames against the ridge, mm3: ' + ', '.join(f'{v:.2f}' for _, v in out)
def layers(a):
    n, path, tol = a; m = trimesh.load(path); z = np.arange(.1, m.bounds[1][2], .2); secs = m.section_multiplane((0, 0, 0), (0, 0, 1), z); out = []; last = None
    for h, s in zip(z, secs):
        if s is None: continue
        T = s.metadata['to_3D']; p = sh.affinity.affine_transform(sh.union_all(s.polygons_full), [T[0, 0], T[0, 1], T[1, 0], T[1, 1], T[0, 3], T[1, 3]])
        if last is not None:
            for q in sh.get_parts(p):
                if q.area > .05 and q.intersection(last).area < .02: out.append(f'{h:.1f}: island of {q.area:.2f} mm2 at {np.round(q.centroid.coords[0], 1).tolist()}')
            hang = p.difference(last.buffer(.45)); big = [q for q in sh.get_parts(hang) if q.area > 3]
            for q in big: out.append(f'{h:.1f}: ceiling of {q.area:.1f} mm2, {2 * sh.maximum_inscribed_circle(q).length:.1f} mm wide, at {np.round(q.centroid.coords[0], 1).tolist()}')
        last = p
    return n, out
if __name__ == '__main__':
    import shapely.affinity
    P = json.loads((r.OUT.parent / 'plates/plates.json').read_text()); names = [(o['ids'][0], str(r.OUT.parent / 'plates' / o['file']), 0) for p in P.values() for o in p if not o['ids'][0].endswith('-R') and 'vein' not in o['ids'][0]]
    with ThreadPoolExecutor(6) as ex: [print('ok  ' if ok else 'BAD ', t) for ok, t in ex.map(lambda f: f(), [*ways(), screw, pull])]
    with ProcessPoolExecutor(6) as ex:
        for n, o in ex.map(layers, names): print(('ok   ' if not o else 'LOOK ') + n, *o, sep='\n       ' if o else '')
