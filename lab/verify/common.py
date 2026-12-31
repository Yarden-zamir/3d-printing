"""Shared parts of the test bench: read a version, its parts and materials, distances, and the result format."""

import json
import os
import re
import subprocess
import tempfile
from dataclasses import dataclass, field
from functools import cached_property
from pathlib import Path

import manifold3d as md
import numpy as np
import open3d as o3d
import trimesh

HERE = Path(__file__).resolve().parent
LAB = Path(os.environ.get("LAB_HOME") or Path.home() / ".print-lab")
LINE = 0.42  # line width, mm
LAYER = 0.2
WALLS = 3
BED = 256.0
BOOK = json.loads((HERE / "materials.json").read_text(encoding="utf8"))
RANK = {"pass": 0, "unknown": 1, "warn": 2, "fail": 3}


def cli(*args, data=None):
    r = subprocess.run(["node", str(HERE.parent / "cli.mjs"), *args], input=data and json.dumps(data), capture_output=True, text=True, encoding="utf8")
    out = json.loads(r.stdout or '{"error":"no answer from lab/cli.mjs"}')
    if isinstance(out, dict) and "error" in out:
        raise SystemExit(json.dumps(out))
    return out


@dataclass(frozen=True)
class Material:
    """Values with their spread. Each is (low, nominal, high)."""

    key: str
    nu: float
    density: float
    soft: bool = False
    rigid: bool = False
    warning: str | None = None
    e_xy: tuple | None = None
    e_z: tuple | None = None
    s_xy: tuple | None = None
    s_z: tuple | None = None
    strain_xy: tuple | None = None
    strain_z: tuple | None = None
    bend_z: tuple | None = None
    sources: tuple = ()


def spread(rows, k):
    v = [r[k] for r in rows if r.get(k)]
    if not v:
        return None
    return (min(a - b for a, b in v), float(np.median([a for a, _ in v])), max(a + b for a, b in v))


def material(name):
    n = re.sub(r"\s+", " ", (name or "").strip().lower())
    for key, m in BOOK.items():
        if isinstance(m, dict) and n in m.get("names", ()):
            rows = [r for k in m.get("like", [key]) for r in BOOK[k]["sources"]]
            keys = ("e_xy", "e_z", "s_xy", "s_z", "strain_xy", "strain_z", "bend_z")
            return Material(key, m["nu"], m["density"], m.get("soft", False), m.get("rigid", False), m.get("warning"), **{k: spread(rows, k) for k in keys}, sources=tuple(r["url"] for r in rows))
    return None


class Field:
    """Signed distance to a closed mesh: negative inside."""

    def __init__(self, mesh):
        self.scene = o3d.t.geometry.RaycastingScene()
        self.scene.add_triangles(o3d.core.Tensor(mesh.vertices.astype("f")), o3d.core.Tensor(mesh.faces.astype("uint32")))

    def __call__(self, p):
        p = np.asarray(p, "f")
        return self.scene.compute_signed_distance(o3d.core.Tensor(p.reshape(-1, 3)), nsamples=3).numpy().reshape(p.shape[:-1]).astype(float)

    def closest(self, p):
        r = self.scene.compute_closest_points(o3d.core.Tensor(np.asarray(p, "f")))
        return r["points"].numpy().astype(float), r["primitive_ids"].numpy().astype(int)

    def rays(self, o, d):
        r = self.scene.cast_rays(o3d.core.Tensor(np.hstack([o, d]).astype("f")))
        return r["t_hit"].numpy().astype(float), r["primitive_ids"].numpy().astype(np.int64), r["primitive_normals"].numpy().astype(float)


@dataclass
class Part:
    id: str
    mesh: trimesh.Trimesh  # in the assembled position
    material: Material | None
    material_name: str | None
    context: bool = False
    up: np.ndarray = field(default_factory=lambda: np.array([0.0, 0, 1]))
    up_known: bool = False
    infill: float = 0.15

    @cached_property
    def solid(self):
        m = md.Manifold(md.Mesh(self.mesh.vertices.astype("f"), self.mesh.faces.astype("uint32")))
        return m if m.status() == md.Error.NoError and m.volume() > 0 else None

    @cached_property
    def field(self):
        return Field(self.mesh)

    @property
    def good(self):
        return self.solid is not None

    def samples(self, n, seed=1):
        """Points and outward normals, spread evenly over the surface."""
        p, f = trimesh.sample.sample_surface(self.mesh, n, seed=seed)
        return np.asarray(p), self.mesh.face_normals[f], f


@dataclass
class Version:
    id: str
    assembly: dict
    parts: dict
    stored: bool

    @property
    def printed(self):
        return {k: p for k, p in self.parts.items() if not p.context and not (p.material and p.material.rigid)}


def merge(assembly, extra):
    """Adds mates, loads and more from a file. A part or joint with a known id gets only the given fields."""
    a = json.loads(json.dumps(assembly))
    for k, v in extra.items():
        if k in ("parts", "joints"):
            have = {x["id"]: x for x in a.setdefault(k, [])}
            for x in v:
                if x["id"] in have:
                    have[x["id"]].update(x)
                else:
                    a[k].append(x)
        elif isinstance(v, list):
            a.setdefault(k, []).extend(v)
        elif not k.startswith("_"):
            a[k] = v
    return a


def load(source, assume=None):
    """`source` is a version id in the store, or an assembly.json with its mesh files next to it."""
    p = Path(source)
    if p.suffix == ".json":
        a, stored, vid = json.loads(p.read_text(encoding="utf8")), False, p.stem
        path = lambda n: p.parent / n
    else:
        v = cli("version", "show", source)
        a, stored, vid = v["assembly"], True, source
        sha = {f["name"]: f["sha"] for f in v["files"] if f["role"] in ("mesh", "glb")}
        path = lambda n: LAB / "files" / sha[n][:2] / sha[n]
    if assume:
        a = merge(a, json.loads(Path(assume).read_text(encoding="utf8")))
    parts = {}
    for x in a["parts"]:
        m = trimesh.load(str(path(x["file"])), file_type=x["file"].rsplit(".", 1)[-1].lower(), force="mesh")
        m.merge_vertices(merge_tex=True, merge_norm=True)
        m.update_faces(m.nondegenerate_faces(height=1e-9))
        T = np.array(x.get("transform") or np.eye(4).ravel(), float).reshape(4, 4, order="F")
        m.apply_transform(T)
        up = T[:3, :3] @ np.array(x.get("print_up") or [0, 0, 1.0])
        parts[x["id"]] = Part(x["id"], m, material(x.get("material")), x.get("material"), bool(x.get("context")), up / np.linalg.norm(up), "print_up" in x, float(x.get("infill", 0.15)))
    return Version(vid, a, parts, stored)


def r3(p):
    return [round(float(v), 2) for v in p]


class Report:
    """The result: check rows for the store, problems with a change to make, and layers to draw in 3D."""

    def __init__(self, version, kind):
        self.version, self.kind = version, kind
        self.checks, self.problems, self.assumptions, self.layers, self.motions, self.timing = [], [], [], [], [], {}
        self.print_only = []

    def check(self, name, status, value=None, limit=None, unit=None, method="", limits=None, **detail):
        value = None if value is None or not np.isfinite(value) else round(float(value), 4)
        self.checks.append({"name": name, "status": status, "value": value, "limit_value": limit, "unit": unit, "method": method, "limitations": limits, "detail": clean(detail)})

    def problem(self, weight, check, part, what, change, at=None, by=None):
        """`weight` orders the list: 100 cannot be made or assembled, 70 breaks, 50 bad fit, 20 cosmetic."""
        self.problems.append(clean({"weight": weight, "check": check, "part": part, "what": what, "at": None if at is None else r3(at), "by": by, "change": change}))

    def assume(self, text):
        if text not in self.assumptions:
            self.assumptions.append(text)

    def points(self, id, title, p, values, unit, low=None, high=None, part=None, most=3000):
        p, values = np.asarray(p, float).reshape(-1, 3), np.asarray(values, float).ravel()
        if not len(p):
            return
        if len(p) > most:
            k = np.random.default_rng(0).choice(len(p), most, replace=False)
            p, values = p[k], values[k]
        self.layers.append({"id": id, "kind": "points", "title": title, "part": part, "unit": unit, "range": [round(float(values.min() if low is None else low), 3), round(float(values.max() if high is None else high), 3)], "points": np.round(p, 2).ravel().tolist(), "values": np.round(values, 3).tolist()})

    def result(self):
        top = sorted(self.problems, key=lambda p: -p["weight"])
        worst = max((c["status"] for c in self.checks), key=RANK.get, default="unknown")
        return {
            "format": "print-verify/1", "version": self.version.id, "set": self.kind, "status": worst, "seconds": round(sum(self.timing.values()), 1), "timing": self.timing,
            "problems": top[:3], "more_problems": top[3:], "checks": self.checks, "assumptions": self.assumptions, "only_a_print_can_tell": self.print_only,
        }

    def overlay(self):
        return {"format": "print-overlay/1", "units": "mm", "space": "assembly", "version": self.version.id, "layers": self.layers, "motions": self.motions}


def clean(x):
    if isinstance(x, dict):
        return {str(k): clean(v) for k, v in x.items() if v is not None}
    if isinstance(x, (list, tuple, np.ndarray)):
        return [clean(v) for v in x]
    if isinstance(x, (np.bool_, bool)):
        return bool(x)
    if isinstance(x, (np.floating, float)):
        return round(float(x), 4) if np.isfinite(x) else None
    if isinstance(x, np.integer):
        return int(x)
    return x


def save(report, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "verify.json").write_text(json.dumps(report.result(), indent=1), encoding="utf8")
    (out / "verify-overlay.json").write_text(json.dumps(report.overlay(), separators=(",", ":")), encoding="utf8")
    if report.version.stored:
        with tempfile.TemporaryDirectory() as t:
            f = Path(t) / "checks.json"
            f.write_text(json.dumps(report.checks), encoding="utf8")
            cli("check", "add", report.version.id, str(f))
        for n in ("verify.json", "verify-overlay.json"):
            cli("file", "add", report.version.id, "report", str(out / n))
    return out
