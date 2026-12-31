# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "trimesh==4.9.0", "manifold3d==3.3.2"]
# ///
"""Make synthetic parts in pairs: one that should print and the same part with a planted weakness. Slice them without a window.

  uv run lab/twin/synthetic.py <folder>      Every file here is synthetic. None comes from a real print."""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np, trimesh
from trimesh.creation import box, cylinder

STUDIO = Path(os.environ.get('BAMBU_STUDIO', 'C:/Program Files/Bambu Studio')); ROOT = Path(__file__).resolve().parents[2]


def B(x, y, z, at=(0, 0, 0)): m = box([x, y, z]); m.apply_translation([at[0], at[1], at[2] + z / 2]); return m
def C(r, h, at=(0, 0, 0)): m = cylinder(r, h, sections=48); m.apply_translation([at[0], at[1], at[2] + h / 2]); return m
def U(*m): return trimesh.boolean.union(list(m), engine='manifold')
def cone(r0, r1, h, at=(0, 0, 0)):
    m = cylinder(1, h, sections=48); v = m.vertices.copy(); t = v[:, 2] / h + .5; r = r0 + (r1 - r0) * t; v[:, 0] *= r; v[:, 1] *= r; m.vertices = v; m.apply_translation([at[0], at[1], at[2] + h / 2]); return m


# name: (mesh, filament, process changes, expected: True = should print, what is planted)
def cases():
    tree = {'enable_support': '1', 'support_type': 'tree(auto)'}
    c = {}
    c['pillar-ok'] = (C(10, 80), 'pla', {}, True, '')
    c['pillar-thin'] = (C(2, 100), 'pla', {'brim_type': 'no_brim'}, False, 'sways/plate')
    c['wall-ok'] = (B(50, 4, 40), 'petg', {}, True, '')
    c['wall-thin'] = (B(30, 0.9, 110), 'petg', {'brim_type': 'no_brim'}, False, 'sways/plate')
    c['tpu-ok'] = (B(20, 20, 40), 'tpu', {}, True, '')
    c['tpu-column'] = (C(3, 60), 'tpu', {}, None, 'slender; no label, it once assumed a soft TPU')
    c['tpu-rim'] = (trimesh.boolean.difference([B(80, 40, 12), B(77, 37, 12, (0, 0, 1.5))], engine='manifold'), 'tpu', {}, True, '')
    arm = U(B(14, 14, 40), B(40, 14, 5, (20, 0, 35)))
    drop = U(B(14, 14, 40), B(40, 14, 5, (20, 0, 35)), B(5, 5, 20, (36, 0, 15)))
    c['arm-supported'] = (arm, 'pla', tree, True, '')
    c['arm-hanging'] = (drop, 'pla', {}, False, 'air')
    c['drop-supported'] = (drop, 'petg', tree, True, '')
    tall = U(B(30, 30, 170), B(24, 6, 4, (26, 0, 166)))
    c['tall-tree-petg'] = (tall, 'petg', tree, None, 'support trunk 160 mm')
    c['tall-tree-tpu'] = (tall, 'tpu', tree, None, 'trunk 160 mm; no label, it once assumed a soft TPU')
    c['bridge-ok'] = (U(B(6, 12, 15, (-9, 0, 0)), B(6, 12, 15, (9, 0, 0)), B(24, 12, 3, (0, 0, 15))), 'petg', {}, True, '')
    c['bridge-long'] = (U(B(6, 12, 15, (-43, 0, 0)), B(6, 12, 15, (43, 0, 0)), B(92, 12, 3, (0, 0, 15))), 'petg', {}, False, 'bridge')
    c['neck-ok'] = (U(cone(10, 5, 20), cone(5, 10, 20, (0, 0, 20))), 'pla', {}, True, '')
    c['neck-thin'] = (U(cone(10, .7, 30), cone(.7, 12, 30, (0, 0, 29.8)), C(12, 20, (0, 0, 59.7))), 'pla', {}, False, 'neck')
    c['cone45-ok'] = (U(C(8, 4), cone(8, 28, 22, (0, 0, 3.9))), 'pla', {}, True, '')
    c['cone68'] = (U(C(8, 4), cone(8, 40, 13, (0, 0, 3.9))), 'petg', {}, False, 'curl')
    c['pins-ok'] = (trimesh.util.concatenate([C(3, 10, (x * 12, y * 12, 0)) for x in range(4) for y in range(3)]), 'pla', {}, True, '')
    c['pins-tall'] = (trimesh.util.concatenate([C(1.5, 60, (x * 12, y * 12, 0)) for x in range(4) for y in range(3)]), 'petg', {'brim_type': 'no_brim'}, False, 'sways/plate')
    c['flat-ok'] = (B(150, 60, 3), 'pla', {}, True, '')
    c['ball-tree'] = (trimesh.creation.icosphere(4, 20).apply_translation([0, 0, 20]), 'pla', tree, True, '')
    ex = os.environ.get('TWIN_EXAMPLES')
    if ex:
        for n in ('phone_stand', 'shelf_bracket', 'wall_hook'):
            m = trimesh.load(Path(ex) / f'{n}.stl'); m.apply_translation([0, 0, -m.bounds[0][2]]); c['ex-' + n] = (m, 'petg', {}, True, '')
    return c


def profile(kind, name):
    root = STUDIO / 'resources/profiles/BBL' / kind; d = json.loads(next(root.rglob(name + '.json')).read_text(encoding='utf8')); out = {}
    if d.get('inherits'): out.update(profile(kind, d['inherits']))
    for i in d.get('include', []): out.update({k: v for k, v in profile(kind, i).items() if k not in ('name', 'type', 'from', 'instantiation')})
    return out | {k: v for k, v in d.items() if k not in ('inherits', 'include')} | {'from': 'system'}


def main(folder):
    out = Path(folder).resolve(); (out / 'p').mkdir(parents=True, exist_ok=True); (out / 'data').mkdir(exist_ok=True)
    save = lambda n, d: (out / 'p' / f'{n}.json').write_text(json.dumps(d))
    save('machine', profile('machine', 'Bambu Lab P2S 0.4 nozzle')); base = profile('process', '0.20mm Standard @BBL P2S')
    for k, n in (('pla', 'Bambu PLA Basic @BBL P2S'), ('petg', 'Bambu PETG HF @BBL P2S 0.4 nozzle'), ('tpu', 'Bambu TPU for AMS @BBL P2S')): save(k, profile('filament', n))
    todo = cases(); (out / 'expected.json').write_text(json.dumps({k: {'prints': v[3], 'planted': v[4]} for k, v in todo.items()}, indent=1))

    def one(item):
        name, (mesh, fil, change, _, _) = item; target = out / f'{name}.gcode.3mf'
        if target.exists(): return name, 'kept'
        m = mesh.copy(); lo, hi = m.bounds; m.apply_translation([128 - (lo[0] + hi[0]) / 2, 128 - (lo[1] + hi[1]) / 2, -lo[2]]); m.export(out / f'{name}.stl'); save(name, base | change)
        for d in ('data', 'run'): (out / d / name).mkdir(parents=True, exist_ok=True)
        r = subprocess.run(['node', str(ROOT / 'lab/slots.mjs'), str(STUDIO / 'bambu-studio.exe'), '--datadir', str(out / 'data' / name), '--orient', '0', '--arrange', '0', '--ensure-on-bed', '--load-settings', f"{out / 'p/machine.json'};{out / 'p' / (name + '.json')}",
                            '--load-filaments', str(out / 'p' / f'{fil}.json'), '--curr-bed-type', 'Textured PEI Plate', '--slice', '0', '--export-3mf', target.name, '--outputdir', str(out / 'run' / name), str(out / f'{name}.stl')], capture_output=True, text=True, timeout=300)
        made = out / 'run' / name / target.name
        if made.exists(): made.replace(target); return name, 'ok'
        return name, f'failed {r.returncode}: {(r.stdout + r.stderr)[-300:]}'
    with ThreadPoolExecutor(2) as ex:
        for r in ex.map(one, todo.items()): print(*r)


if __name__ == '__main__': main(sys.argv[1])
