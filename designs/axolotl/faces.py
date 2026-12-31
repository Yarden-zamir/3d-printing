"""Face options side by side. uv run --no-project --python 3.13 --with bpy --with numpy faces.py <out folder>"""
import bpy, sys
from pathlib import Path
from studio import *
OUT = Path(sys.argv[1]).resolve(); OUT.mkdir(parents=True, exist_ok=True); setup(960, 640, 64)
rest = [load(n, 'black') for n in NAMES[1:]]; gills = load('gills-red', 'red'); gills.matrix_world = gill_matrix()
for f in ('v1', 'wide', 'baby', 'doll'):
    if f == 'v1':
        r = H / 'v1' / 'out' / 'parts'; p = [load('head', 'black', r), load('face-red', 'red', r)]
    else: p = [load(f'head@{f}', 'black'), load(f'face-red@{f}', 'red'), load(f'pupils-black@{f}', 'black')]
    camera((-150, 0, 48), (14, 0, 11), 78); still(OUT / f'{f}-front.png'); camera((-112, -82, 68), (13, 0, 11), 82); still(OUT / f'{f}-three.png')
    for o in p: bpy.data.objects.remove(o)
