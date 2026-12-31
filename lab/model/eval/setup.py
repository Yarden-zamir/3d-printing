"""Coordinator only: stage the public compiler, private single-object folders and manual intake."""

import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from engine import HERE, PINS
from fixtures import ROLES, supply

ARMS = {
    "blender": "bpy 5.3.1 only (Geometry Nodes allowed); return bpy objects.",
    "build": "build123d 0.15 only; return Shape objects.",
    "guided": "build123d 0.15 only; return Shape objects. Required structure: named parameters, sketches/feature functions, computed measurements and executable nonfatal assertions in a checks dict, and a joints dict declaring motions. Review results and iterate.",
    "cq": "CadQuery 2.8 only; return one Shape (or Workplane with one Shape).",
    "mf": "manifold3d 4.0 (+ NumPy); return Manifold objects. Native level_set optional.",
    "hybrid": "NumPy + scikit-image or sdfcad 0.5.2 (import sdf) field for the organic head; manifold3d 4.0 for other shapes, joints and socket. trimesh allowed for mesh conversion. Return Manifold objects.",
    "mcp": "build123d-mcp 0.3.96 batch stdio: your Python runs in execute; use build123d, no I/O. Return build123d shapes. Adapter calls each factory via show(), then measure and export.",
    "partup": "PartUp 0.2.31. Python only to generate Partdown source strings; return one complete .part string per solid. CLI builds with --audit and exports. API accepts CLI help e.g. 'docs cheatsheet'.",
    "js": "@jscad/modeling 2.13.0. Use model.cjs exporting module.exports = {name: () => geom3,...} with one function per part, no I/O.",
    "scad": "OpenSCAD WASM 1.2.0 Manifold. Use model.scad with a top-level string variable part overridden via -D per invocation, emitting only that named part. No api command.",
}


def prompt(obj, stage):
    def text(k):
        return (HERE / "prompts" / (k + ".md")).read_text(encoding="utf8").strip()

    return (
        text(obj + "-" + str(stage)) if stage else text("common") + "\n\n" + text(obj)
    )


def prepare(root):
    root.mkdir(parents=True, exist_ok=True)
    for name in (
        "trial.py",
        "work.mjs",
        "engine.py",
        "js.cjs",
        "scad.mjs",
        "package.json",
        "package-lock.json",
        "picture.py",
    ):
        shutil.copyfile(HERE / name, root / name)
    for name in ("pyproject.toml", "uv.lock", "views.py"):
        shutil.copyfile(HERE.parent / name, root / name)
    shutil.copyfile(HERE.parents[1] / "slots.mjs", root / "slots.mjs")
    shutil.copyfile(HERE.parents[2] / "tools/render.py", root / "render.py")
    subprocess.run(
        [
            "npm.cmd" if sys.platform == "win32" else "npm",
            "ci",
            "--no-audit",
            "--no-fund",
            "--ignore-scripts",
        ],
        cwd=root,
        check=True,
    )
    subprocess.run(["uv", "sync", "--locked"], cwd=root, check=True)


def new(root, arm, obj, previous=None):
    cold = previous is not None
    dest = Path(tempfile.mkdtemp(prefix="cad-" + obj + "-"))
    config = dict(
        first=2 if cold else 0,
        last=2 if cold else 1,
        object=obj,
        arm=arm,
        names=ROLES[obj],
        src="model." + {"js": "cjs", "scad": "scad"}.get(arm, "py"),
    )
    if cold:
        prev = Path(previous)
        events = [
            json.loads(s) for s in (prev / "events.jsonl").read_text().splitlines()
        ]
        if not any(r["action"] == "freeze" and r["stage"] == 1 for r in events):
            raise ValueError("Unfrozen predecessor")
        attempt = next(r for r in reversed(events) if r["action"] == "build")
        for path in (config["src"], "manifest.json"):
            shutil.copyfile(prev / attempt["folder"] / path, dest / path)
    else:
        later = Path(tempfile.mkdtemp(prefix="sealed-edit-"))
        supply(later, obj, 1)
        (later / "brief.md").write_text(prompt(obj, 1), encoding="utf8")
        (root / (dest.name + ".link")).write_text(str(later), encoding="utf8")
    (dest / "entry.json").write_text(json.dumps(config))
    (dest / "go.py").write_text(
        f"import runpy,sys\nsys.path.insert(0,{str(root)!r})\nrunpy.run_module('trial',run_name='__main__')\n"
    )
    card = ARMS[arm]
    if arm in PINS:
        card = (
            "Write model.py with parts = {'name':function,...} mapping actual part names to zero-argument functions. Build each solid INSIDE its function, no top-level geometry or I/O. "
            + card
        )
    (dest / "readme.md").write_text(
        (HERE / "author.md").read_text(encoding="utf8") + "\n" + card, encoding="utf8"
    )
    text = "\n\n".join(prompt(obj, i) for i in range(config["first"] + 1))
    (dest / "brief.md").write_text(text, encoding="utf8")
    supply(dest, obj, config["first"])
    print(dest)


def intake(root):
    for obj in ROLES:
        for stage in range(3):
            dst = root / obj / str(stage)
            dst.mkdir(parents=True, exist_ok=True)
            supply(dst, obj, stage)
            data = prompt(obj, stage).encode()
            (dst / "prompt.md").write_bytes(data)
            sheet = dict.fromkeys(
                "date app_version model plan settings attached_fixtures reply questions iterations elapsed_s formats hashes units clicks".split()
            )
            sheet["prompt_sha256"] = hashlib.sha256(data).hexdigest()
            with (dst / "record.json").open("x") as f:
                json.dump(sheet, f, indent=2)


if __name__ == "__main__":
    action, root, *args = sys.argv[1:]
    {"prepare": prepare, "new": new, "intake": intake}[action](
        Path(root).resolve(), *args
    )
