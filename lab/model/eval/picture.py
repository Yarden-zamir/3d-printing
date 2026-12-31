"""Public, common feedback. No target comparisons."""

import json
import sys
from pathlib import Path

import trimesh
from PIL import Image
from views import picture

dst = Path(sys.argv[1])
items = []
try:
    d = json.loads((dst / "manifest.json").read_text(encoding="utf-8-sig"))
except ValueError as e:
    print("manifest:", e)
    d = {}
for index, name in enumerate(sys.argv[2:]):
    path = dst / (name + ".stl")
    if not path.exists():
        continue
    try:
        mesh = trimesh.load_mesh(path)
        print(
            name,
            "bounds",
            mesh.bounds.round(3).tolist(),
            "mm3",
            round(mesh.volume, 2),
            "closed (merged)",
            mesh.is_volume,
            "triangles",
            len(mesh.faces),
        )
        items.append(
            (mesh, ["#5985a7", "#e59c43", "#75aa94", "#a8a0cf", "#febb7a"][index])
        )
    except Exception as e:
        print("Cannot display", name, e)
sheet = Image.new("RGB", (1024, 1024), "white")
if items:
    for i, view in enumerate(["front", "angle", "top", "side"]):
        sheet.paste(picture(items, view, 512), ((i % 2) * 512, (i // 2) * 512))
sheet.save(dst / "picture.png")
