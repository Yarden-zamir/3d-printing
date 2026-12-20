"""Import the December case studies. Never copy private CAD or slicer files to the site."""

import argparse
import ast
import hashlib
import json
import re
from pathlib import Path

import numpy as np
from render import mesh, render

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument(
    "--render", action="store_true", help="Regenerate all public fixed views"
)
args = parser.parse_args()
src = args.source
cases = []
index = {}
palette = [
    "d85435",
    "397d71",
    "516da0",
    "d89629",
    "925b83",
    "575852",
    "bd4337",
    "649069",
]


def read(file):
    return json.loads((src / file).read_text())


def checksum(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def add(
    key, name, group, source, rev, note, geometry, project, color, estimate=None, obj=1
):
    phone = "OnePlus 12" if source == "oneplus" else "Pixel 9a"
    item = {
        "id": key,
        "name": name,
        "series": group,
        "source": source,
        "device": phone,
        "variant": rev,
        "description": note,
        "image": f"models/{key}.webp",
    }
    if estimate:
        item["estimate"] = estimate
    model = mesh(src / geometry, obj)
    item["mm"] = np.round(model.extents, 2).tolist()
    files = {p: checksum(src / p) for p in [geometry, project]}
    index[key] = {
        "geometry": geometry,
        "objectId": obj,
        "project": project,
        "sha256": files,
        "triangles": len(model.faces),
    }
    cases.append(item)
    out = root / "media" / item["image"]
    if args.render or not out.exists():
        render(
            model,
            out,
            color,
            980 if key in ["daybreak", "superbloom", "assembly-line"] else 700,
        )
        print(key, flush=True)


for group, title in [
    ("gallery", "Relief"),
    ("fire", "Flames"),
    ("kindling", "Kindling"),
    ("foundry", "Foundry"),
    ("works", "Line Works"),
]:
    source = "wave" if group == "gallery" else "oneplus"
    settings = read(f"{group}/art/stats.json")
    js = (src / group / "viewer.js").read_text()
    notes = ast.literal_eval(re.search(r"const notes=(\[.*?\]);", js, re.DOTALL)[1])
    entries = read(f"{group}/art/list.json")
    for i, ((key, name), note) in enumerate(zip(entries, notes, strict=True)):
        slug = key[3:]
        if slug in ["daybreak", "superbloom"]:
            slug += "-wave"
        stat = settings[key]
        est = {k: stat[k] for k in ("minutes", "grams")}
        if stat.get("warning"):
            est["warning"] = True
        color = palette[(i + len(title)) % len(palette)]
        if slug in ["hot-rod", "torch", "candlelight", "fire-whirl"]:
            color = "ed6624"
        if slug == "assembly-line":
            color = "227e77"
        add(
            slug,
            name,
            title,
            source,
            "Wave shell" if source == "wave" else "Raised · V2",
            note[1],
            f"{group}/models/{key}.stl",
            f"{group}/projects/{key}.3mf",
            color,
            est,
        )


def single(p):
    plate = read(p + ".json")["sliced_plates"][0]
    return {
        "minutes": round(plate["total_predication"] / 60),
        "grams": round(plate["filaments"][0]["total_used_g"], 2),
    }


for name, num, obj, col, description in [
    (
        "Daybreak",
        "02",
        1,
        "ef4930",
        "Wavy rays fan out from a low sun and wrap around the camera and flash.",
    ),
    (
        "Superbloom",
        "03",
        3,
        "e33b30",
        "Oversized petals curve around the camera and continue over the edge of the case.",
    ),
]:
    slug = name.lower()
    part = f"raised/jobs/{num}-{name}"
    add(
        slug,
        name,
        "Raised",
        "pixel",
        "Revised buttons",
        description + " Three separate button pads sit on a thinner membrane.",
        part + ".3mf",
        part + ".3mf",
        col,
        single(part),
        obj,
    )
    add(
        slug + "-v1",
        name,
        "Raised",
        "pixel",
        "Original buttons",
        description + " The first TPU study kept the original button profile.",
        "tpu/TPU-Tree.3mf",
        "tpu/TPU-Tree.3mf",
        "bd6343" if obj == 1 else "bd6672",
        None,
        obj,
    )
    add(
        slug + "-inset",
        name,
        "Inset",
        "pixel",
        "Recessed · 0.20 mm",
        "We cut the pattern into the shell so the back can sit flat on the print bed without supports.",
        f"flat/{name}.stl",
        f"flat/{name}.3mf",
        "47887e" if obj == 1 else "717bb4",
        single("flat/" + name),
    )
add(
    "fit-shell",
    "Fit shell",
    "Fit tests",
    "pixel",
    "Plain shell",
    "An undecorated case for checking button travel, port clearance and the retaining lip.",
    "flat/Fit.stl",
    "flat/Fit.3mf",
    "538295",
    single("flat/Fit"),
)
sample = "raised/jobs/01-Daybreak-Test"
add(
    "button-section",
    "Button section",
    "Fit tests",
    "pixel",
    "19.5 mm strip",
    "A short cross section for testing support removal near the power button before making a full case.",
    sample + ".3mf",
    sample + ".3mf",
    "dc643e",
    single(sample),
)

if len(index) != 72 or len({x["triangles"] for x in index.values()}) != 72:
    raise ValueError(
        "Unexpected case inventory. Review geometry identities before replacing the index."
    )
for name, data in [("cases", cases), ("private-files", index)]:
    (root / "data" / (name + ".json")).write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    )
