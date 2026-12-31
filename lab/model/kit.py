"""One small model API. STL geometry is already in assembly coordinates, mm / Z up."""

import json
import math
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

import manifold3d as md
import numpy as np
import trimesh
from PIL import ImageColor

IDENTITY = np.eye(4).flatten().tolist()
COLORS = {"PETG": "#161616", "TPU": "#C12E1F", "PLA": "#7096B5"}


@dataclass(frozen=True)
class Partdown:
    source: str


@dataclass(frozen=True)
class OpenSCAD:
    source: str


def vector(v):
    if len(v) != 3 or not np.isfinite(v).all():
        raise ValueError("Expected three finite coordinates")
    return [float(x) for x in v]


@dataclass
class Assembly:
    engine: str = "manifold3d"
    parts: dict = field(default_factory=dict)
    joints: list = field(default_factory=list)
    mates: list = field(default_factory=list)
    loads: list = field(default_factory=list)
    plan: dict = field(default_factory=dict)

    def add(
        self,
        key,
        solid,
        material="PETG",
        *,
        color=None,
        name=None,
        explode=(0, 0, 0),
        context=False,
    ):
        if (
            key in self.parts
            or not re.fullmatch("[a-z][a-z0-9_-]{0,50}", key)
            or re.fullmatch("(con|prn|aux|nul|com[0-9]|lpt[0-9])", key)
        ):
            raise ValueError(f"Invalid or repeated part id: {key}")
        color = color or COLORS.get(material, "#8D9AAA")
        if not re.fullmatch("#[0-9a-fA-F]{6}", color):
            raise ValueError("Use an sRGB #rrggbb colour")
        self.parts[key] = (
            solid,
            dict(
                id=key,
                name=name or key,
                file=key + ".stl",
                material=material,
                color=color,
                transform=IDENTITY,
                explode=vector(explode),
                context=context,
            ),
        )
        return key

    def _pair(self, a, b):
        if a == b or a not in self.parts or b not in self.parts:
            raise ValueError(f"Unknown or self-paired parts: {a}, {b}")

    def joint(
        self,
        parent,
        child,
        limits,
        *,
        kind="revolute",
        origin=(0, 0, 0),
        axis=(0, 0, 1),
        print_in_place=False,
    ):
        self._pair(parent, child)
        length = math.hypot(*vector(axis))
        if (
            not length
            or kind not in {"revolute", "ball", "prismatic", "fixed"}
            or len(limits) != 2
            or limits[1] < limits[0]
            or not np.isfinite(limits).all()
        ):
            raise ValueError("Invalid joint")
        self.joints.append(
            dict(
                id=f"joint-{len(self.joints) + 1}",
                parent=parent,
                child=child,
                type=kind,
                limits=list(limits),
                axis=[x / length for x in axis],
                origin=vector(origin),
                print_in_place=print_in_place,
                status="designed",
            )
        )

    def mate(self, a, b, gap=0):
        self._pair(a, b)
        if not math.isfinite(gap):
            raise ValueError("Non-finite intended gap")
        self.mates.append(dict(a=a, b=b, gap_mm=gap, allowed_overlap_mm=max(0, -gap)))

    def load(self, part, at, force, why):
        if part not in self.parts or not why:
            raise ValueError("Load requires a known part and its purpose")
        self.loads.append(
            dict(part=part, at=vector(at), force_n=vector(force), why=why)
        )

    def description(self):
        return dict(
            units="mm",
            parts=[p for _, p in self.parts.values()],
            joints=self.joints,
            mates=self.mates,
            loads=self.loads,
            plan=self.plan,
        )


def convert(solid, dst, key):
    if isinstance(solid, trimesh.Trimesh):
        return solid
    if isinstance(solid, md.Manifold):
        if solid.status() != md.Error.NoError:
            raise ValueError(f"{key}: {solid.status()}")
        raw = solid.to_mesh()
        return trimesh.Trimesh(raw.vert_properties[:, :3], raw.tri_verts, process=False)
    path = dst / (key + ".stl")
    step = dst / (key + ".step")
    if isinstance(solid, Partdown):
        file = dst / (key + ".part")
        file.write_text(solid.source, encoding="utf8")
        program = Path(sys.executable).with_name(
            "partup.exe" if sys.platform == "win32" else "partup"
        )
        if not program.is_file():
            raise ValueError("PartUp requires --cad")
        subprocess.run(
            [
                program,
                "build",
                file,
                "-o",
                step,
                "--stl",
                path,
                "--mesh-tol",
                "0.02",
                "--verify",
                "--audit",
                "--max-solids",
                "1",
            ],
            check=True,
        )
    elif isinstance(solid, OpenSCAD):
        wrapper = Path(__file__).with_name("eval") / "scad.mjs"
        file = dst / (key + ".scad")
        file.write_text(solid.source, encoding="utf8")
        subprocess.run(["node", wrapper, file, key], cwd=dst, check=True)
        if not path.is_file():
            raise ValueError(f"{key}: OpenSCAD did not produce a mesh")
        return trimesh.load_mesh(path, process=False)
    elif type(solid).__module__.startswith("build123d"):
        from build123d import export_step, export_stl

        export_stl(solid, str(path), tolerance=0.02, angular_tolerance=0.12)
        export_step(solid, str(step))
    elif type(solid).__module__.startswith("cadquery"):
        from cadquery import Workplane

        if isinstance(solid, Workplane):
            if solid.size() != 1:
                raise ValueError("One connected shape per part")
            solid = solid.val()
        solid.exportStl(str(path), 0.02, 0.12, relative=False, parallel=False)
        solid.exportStep(str(step))
    else:
        raise TypeError(
            f"{key}: expected Manifold, Trimesh, Partdown, OpenSCAD, build123d or CadQuery shape"
        )
    if not step.stat().st_size:
        raise ValueError("Empty STEP")
    return trimesh.load_mesh(path, process=False)


def emit(model, dst, *, trial=False, size=384, preview=True):
    """Emit named STL, optional STEP, assembly JSON, metric Y-up GLB and fixed views."""
    if not model.parts and not trial:
        raise ValueError("Empty assembly")
    scene = trimesh.Scene(base_frame="world")
    items = []
    for key, (solid, p) in model.parts.items():
        mesh = convert(solid, dst, key)
        target = dst / p["file"]
        if not target.exists():
            mesh.export(target)
        # Validate the actual float32 triangle soup, not just the source solid.
        raw = trimesh.load_mesh(target, process=False)
        v, inv = np.unique(np.asarray(raw.vertices, "f4"), axis=0, return_inverse=True)
        f = inv[raw.faces]
        indexed = trimesh.Trimesh(v, f, process=False)
        if not trial and (not indexed.is_volume or indexed.body_count != 1):
            raise ValueError(f"{key}: exported STL is not one closed, outward solid")
        if indexed.is_empty or not np.isfinite(indexed.vertices).all():
            raise ValueError(f"{key}: empty or non-finite mesh")
        items.append((indexed, p["color"]))
        indexed.visual = trimesh.visual.TextureVisuals(
            material=trimesh.visual.material.PBRMaterial(
                baseColorFactor=[*ImageColor.getrgb(p["color"]), 255],
                metallicFactor=0,
                roughnessFactor=0.68,
            )
        )
        scene.add_geometry(
            indexed,
            node_name=key,
            geom_name=key,
            transform=np.array(
                [[0.001, 0, 0, 0], [0, 0, 0.001, 0], [0, -0.001, 0, 0], [0, 0, 0, 1]]
            ),
        )
    assembly = model.description()
    (dst / "assembly.json").write_text(
        json.dumps(assembly, indent=2, allow_nan=False), encoding="utf8"
    )
    if items and preview:
        from views import picture

        for view in ("angle", "front", "side", "top"):
            picture(items, view, size).save(dst / (view + ".png"), compress_level=2)
        scene.export(dst / "assembly.glb", include_normals=False)
    return assembly
