"""Stills of the five faces beside the current one. uv run --no-project --python 3.13 --with bpy --with numpy variants_render.py <out> [letters] [samples]"""
import bpy, sys, studio
from pathlib import Path
from studio import *
OUT = Path(sys.argv[1]).resolve(); OUT.mkdir(parents=True, exist_ok=True); ks = sys.argv[2] if len(sys.argv) > 2 else 'ABCDEn'; n = int(sys.argv[3]) if len(sys.argv) > 3 else 48
setup(1600, 1200, n, 'B9D3CB'); studio.S.view_settings.exposure = -.75; Q = H / 'out' / 'faces-v3' / 'parts'
M['black'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.024, .024, .028, 1); M['black'].node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .38
M['floor'].node_tree.nodes['Emission'].inputs[1].default_value = 1.55; studio.S.world.node_tree.nodes['Background'].inputs[1].default_value = 1.55
for loc, e, size in (((-60, -260, 90), 1.3e5, 90), ((190, -40, 160), 2.2e5, 70)):   # edge lights, so black on black keeps its shape
    l = bpy.data.lights.new('r', 'AREA'); l.energy = e; l.size = size; q = bpy.data.objects.new('r', l); studio.S.collection.objects.link(q); q.location = loc; q.rotation_euler = (Vector((20, 0, 10)) - q.location).to_track_quat('-Z', 'Y').to_euler()
for f in ks:
    if f == 'n':
        g = load('gills-red', 'red'); g.matrix_world = gill_matrix(); p = [g, load('head', 'black'), load('face-red', 'red'), load('pupils-black', 'black')] + [load(x, 'black') for x in NAMES[1:]]
    else:
        p = [load(f'{f}-{x}', c, Q) for x, c in (('head', 'black'), ('eyes', 'red'), ('gills', 'red'), ('cores', 'black')) if (Q / f'{f}-{x}.stl').exists()]
        p += [load(x, c, Q) for x, c in (('arms-1', 'black'), ('arms-3', 'black'), ('hands-1', 'red'), ('hands-3', 'red'))] + [load(x, 'black') for x in NAMES[1:] if x not in ('body-1', 'body-3')]
    camera((-118, -92, 92), (29, -3, 9), 80); still(OUT / f'{f}-three.png'); camera((-170, 0, 56), (14, 0, 13.5), 86); still(OUT / f'{f}-front.png')
    for o in p: bpy.data.objects.remove(o)
