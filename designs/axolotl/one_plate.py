"""Poppy on one plate: red set in front (printed first), black set at the back. uv run --with trimesh --with numpy one_plate.py"""
import json, pathlib, trimesh
P = pathlib.Path(__file__).parent / "out/poppy"
D = P / "one-plate/plates"
for c, dy in (("red", -80), ("black", 95)):
    t = trimesh.load(P / f"plates/{c}-set.stl"); t.apply_translation([0, dy, 0]); t.export(D / f"poppy-one-plate/{c}.stl")
    print(c, t.bounds.round(1).tolist(), t.is_watertight)
json.dump({"poppy-one-plate": {"parts": [["red", 1], ["black", 2]], "filaments": ["tpu", "petg"], "petgBed": 75, "sequential": True,
    "process": {"wall_loops": "3", "sparse_infill_density": "10%"}}}, open(D / "plates.json", "w"), indent=1)
