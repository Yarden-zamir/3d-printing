"""Draw the saddle on a desk with one cable: uv run --project lab/model --locked designs/edge-cable-saddle/picture.py OUT.png"""

import sys
from pathlib import Path

here = Path(__file__).resolve().parent
sys.path[:0] = [str(here), str(here.parents[1] / "lab" / "model")]

import numpy as np
import trimesh
from PIL import Image, ImageDraw
from saddle import build
from views import VIEWS, picture

model = build(scene=True)
items = []
for solid, part in model.parts.values():
    raw = solid.to_mesh()
    items.append((trimesh.Trimesh(raw.vert_properties[:, :3], raw.tri_verts, process=False), part["color"]))
VIEWS["user"] = (-0.55, -1, 0.75)
VIEWS["behind"] = (0.75, 1, 0.45)
sheet = Image.new("RGB", (2400, 800), "white")
for i, (view, label) in enumerate((("user", "From the chair"), ("behind", "From behind the desk"), ("side", "Side"))):
    sheet.paste(picture(items, view, 800), (800 * i, 0))
    ImageDraw.Draw(sheet).text((800 * i + 20, 20), label, fill="black", font_size=32)
sheet.save(sys.argv[1])
