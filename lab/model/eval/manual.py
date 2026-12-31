"""Score only offered 3D Builds exports, without execution, repair or guessed labels."""

import hashlib
import json
import sys
from pathlib import Path

import trimesh
from collect import read
from fixtures import ROLES
from judge import score


def extract(folder, output, names):
    source = read(folder, names)
    if not source:
        files = [
            p for p in folder.iterdir() if p.suffix.lower() in (".step", ".stp", ".3mf")
        ]
        if len(files) != 1:
            return {}
        file = files[0]
        if file.suffix.lower() == ".3mf":
            scene = trimesh.load_scene(file, process=False)
            if not scene.units:
                raise ValueError("Missing 3MF units")
            scene = scene.convert_units("mm")
            for key in scene.graph.nodes_geometry:
                transform, geom = scene.graph[key]
                if key in names:
                    source[key] = scene.geometry[geom].copy().apply_transform(transform)
        else:
            from build123d import export_stl, import_step

            root = import_step(file)
            for item in root.children or [root]:
                if item.label in names:
                    path = output / (item.label + ".stl")
                    if path.exists():
                        raise ValueError("Duplicate label")
                    export_stl(item, str(path), tolerance=0.02, angular_tolerance=0.12)
            source = read(output, names)
    for key, m in source.items():
        m.export(output / (key + ".stl"))
    return source


def rows(root, obj, output):
    old = None
    for stage in range(3):
        folder = root / obj / str(stage)
        out = output / obj / str(stage)
        out.mkdir(parents=True)
        notes = json.loads((folder / "record.json").read_text(encoding="utf-8-sig"))
        assert (
            hashlib.sha256((folder / "prompt.md").read_bytes()).hexdigest()
            == notes["prompt_sha256"]
        )
        declaration = folder / "manifest.json"
        manifest = (
            json.loads(declaration.read_text(encoding="utf-8-sig"))
            if declaration.exists()
            else {}
        )
        if manifest:
            (out / "manifest.json").write_text(json.dumps(manifest))
        hashes = {
            p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in folder.iterdir()
            if p.suffix.lower() in (".step", ".stp", ".3mf", ".stl")
            and not p.name.startswith("fixture-")
        }
        if notes.get("hashes") and notes["hashes"] != hashes:
            raise ValueError("Verify export hashes")
        meshes = extract(folder, out, ROLES[obj]) if hashes else {}
        result = score(obj, stage, meshes, manifest, old)
        old = meshes
        yield dict(
            stage=stage,
            folder=str(out),
            hashes=hashes,
            frozen=bool(hashes),
            wall_s=notes.get("elapsed_s"),
            builds=notes.get("iterations"),
            repeat=None,
            **result,
        )


if __name__ == "__main__":
    print(json.dumps(list(rows(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])))))
