"""Make monochrome paired profiles. Share only the numbered images, not the key."""

import json
import random
import sys
from pathlib import Path

import trimesh
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from views import picture


def blind(files, root, *, seed=5317, prefix="P"):
    rng = random.Random(seed)
    keys = sorted(files)
    rng.shuffle(keys)
    folder = root / "cards"
    folder.mkdir(parents=True)
    mapping = {}
    for i, key in enumerate(keys):
        m = trimesh.load_mesh(files[key], process=False)
        code = f"{prefix}{i + 1:02}"
        sheet = Image.new("RGB", (720, 392), "white")
        for j, view in enumerate(["front", "angle"]):
            sheet.paste(picture([(m, "#9DAAC2")], view, 360), (j * 360, 32))
        ImageDraw.Draw(sheet).text((9, 4), code, fill="black", font_size=18)
        sheet.save(folder / (code + ".png"))
        mapping[code] = key
    (root / "key.json").write_text(json.dumps(mapping))


if __name__ == "__main__":
    blind(json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2]))
