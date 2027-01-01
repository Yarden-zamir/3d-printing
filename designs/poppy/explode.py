"""Parts pulled apart along the way they go in, with the pieces of filament. Writes out/explode; then look.py <that folder> steps,stepsback
Same environment as real.py."""
import json
import numpy as np, trimesh
import real as r
D = r.OUT.parent / 'explode'; D.mkdir(exist_ok=True); spec = json.loads((r.OUT / 'model.json').read_text()); made = {}
def put(n, m, d, red): m.apply_translation(d); m.export(D / f'{n}.stl'); made[n] = dict(red=red)
for n, q in spec.items():
    k, s = n.split('-')[0], np.array([1, -1 if n.endswith('-R') else 1, 1])
    d = {'gill': r.GM * 15, 'vein': r.GM * 15, 'eye': r.EN * 11, 'mouth': np.array([-11, 0, 0]), 'crest': np.array([0, 0, 13]), 'fan': np.array([27, 0, 0]), 'hand': np.array([0, 0, 13]), 'pin': np.array([0, 0, 25])}.get(k, np.zeros(3))
    put(n, trimesh.load(r.OUT / f'{n}.stl'), d * s, q['red'])
def rod(n, a, b, d): put(n, trimesh.creation.cylinder(.875, segment=[np.array(a, float), np.array(b, float)], sections=24), d, False)
down = np.array([0, 0, -12.])
for s in (1, -1):
    m = np.array([1, s, 1]); e = r.EU; a = r.EPIN; rod(f'w-eye-{s}', (a + e * 1.3) * m, (a - e * (a[2] / e[2])) * m, down)
    a = r.GPIN; b = a + r.GS * ((r.SCREW[2] - a[2]) / r.GS[2]); put(f'w-gill-{s}', trimesh.util.concatenate([trimesh.creation.cylinder(1.5, segment=[b * m, (b + r.GS * 8) * m], sections=24), trimesh.creation.cone(3., 3., sections=32, transform=trimesh.geometry.align_vectors([0, 0, 1], r.GS * m) if 0 else trimesh.transformations.translation_matrix(b * m) @ trimesh.geometry.align_vectors([0, 0, 1], r.GS * m))]), down, False)
rod('w-mouth', (r.MX + 2.1, 0, 0), (r.MX + 2.1, 0, 7.4), down)
for k, x in enumerate(r.FAN_PINS): rod(f'w-fan-{k}', (x, 0, 0), (x, 0, 10.8 - .4 * (x - 163)), down)
(D / 'model.json').write_text(json.dumps(made))
if __name__ == '__main__':                     # lengths to cut
    e = r.EPIN; print('mm of filament: eyes 2 x', round(e[2] / r.EU[2] + 1.3, 1), '| mouth 7.4 | fan', *[round(10.8 - .4 * (x - 163), 1) for x in r.FAN_PINS], '| gills: 2 screws M3 x 8')
