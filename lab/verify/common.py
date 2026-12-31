"""Shared parts of the test bench: read a version, its parts and materials, distances, and the result format."""

import json
import os
import random
import re
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field, replace
from functools import cached_property
from pathlib import Path

THREADS = 4


def share_machine():
    """Other agents work here too: four processors and a low priority. Must run before numpy, Open3D and the solver start."""
    for k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMBA_NUM_THREADS"):
        # The solver uses MKL. numpy only sees small matrices here, and more threads make it up to 20 times slower.
        os.environ.setdefault(k, "1" if k == "OPENBLAS_NUM_THREADS" else str(THREADS))
    if os.name == "nt" and (os.cpu_count() or 1) > THREADS:
        import ctypes

        k32 = ctypes.windll.kernel32
        k32.GetCurrentProcess.restype = ctypes.c_void_p
        k32.SetProcessAffinityMask.argtypes = [ctypes.c_void_p, ctypes.c_size_t]
        k32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        me, block = k32.GetCurrentProcess(), random.randrange((os.cpu_count() or THREADS) // THREADS)
        k32.SetProcessAffinityMask(me, ((1 << THREADS) - 1) << (block * THREADS))
        k32.SetPriorityClass(me, 0x4000)  # below normal
        end_together(k32, me)


def end_together(k32, me):
    """Child processes end with this one, and this one ends with the command that started it. So no work goes on without its slot."""
    import ctypes
    import threading

    P, D = ctypes.c_void_p, ctypes.c_uint32
    k32.CreateJobObjectW.restype, k32.OpenProcess.restype = P, P
    k32.SetInformationJobObject.argtypes, k32.AssignProcessToJobObject.argtypes = [P, ctypes.c_int, P, D], [P, P]
    k32.WaitForSingleObject.argtypes, k32.OpenProcess.argtypes = [P, D], [D, ctypes.c_int, D]
    job = k32.CreateJobObjectW(None, None)
    limits = (ctypes.c_uint64 * 18)()  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION, 144 bytes
    ctypes.cast(ctypes.addressof(limits) + 16, ctypes.POINTER(D))[0] = 0x2000  # kill on close
    k32.SetInformationJobObject(job, 9, limits, 144)
    k32.AssignProcessToJobObject(job, me)
    owner = k32.OpenProcess(0x100000, 0, int(os.environ.get("LAB_OWNER", 0))) if os.environ.get("LAB_OWNER") else None
    if owner:
        threading.Thread(target=lambda: (k32.WaitForSingleObject(owner, 0xFFFFFFFF), os._exit(3)), daemon=True).start()


share_machine()

import manifold3d as md  # noqa: E402
import numpy as np  # noqa: E402
import open3d as o3d  # noqa: E402
import trimesh  # noqa: E402

o3d.utility.set_verbosity_level(o3d.utility.VerbosityLevel.Error)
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
    secant: tuple | None = None

    def stretched(self):
        """The same material for strains far over 5%: softer, from the stress at 20% stretch."""
        if not self.secant:
            return self
        xy = self.secant
        z = (self.e_z or self.e_xy)[1] / self.e_xy[1]
        return replace(self, e_xy=xy, e_z=tuple(z * e for e in xy))
    sources: tuple = ()


USE = {"e_xy": "modulus_xy_mpa", "e_z": "modulus_z_mpa", "s_xy": "strength_xy_mpa", "s_z": "strength_z_mpa", "strain_xy": "elongation_xy_pct", "strain_z": "elongation_z_pct", "bend_z": "flexural_strength_z_mpa", "secant": "secant_20pct_mpa"}


def material(name):
    n = re.sub(r"\s+", " ", (name or "").strip().lower())
    for key, m in BOOK["materials"].items():
        if n == key or n in m["names"] or n in (i.lower() for i in m["filament_ids"]):
            use = m.get("use", {})
            return Material(key, m["poisson"], m["density_g_cm3"], m["soft"], m.get("rigid", False), m.get("warning"), **{k: tuple(use[v]) if v in use else None for k, v in USE.items()}, sources=tuple(s["url"] for s in m["sources"]))
    return None


class Field:
    """Signed distance to a closed mesh: negative inside."""

    def __init__(self, mesh):
        self.scene = o3d.t.geometry.RaycastingScene()
        self.scene.add_triangles(o3d.core.Tensor(mesh.vertices.astype("f")), o3d.core.Tensor(mesh.faces.astype("uint32")))
        self.box = np.array(mesh.bounds, float)

    @cached_property
    def rough(self):
        """Distance at the middle of each cell of a box grid. No point of a cell differs from it by more than half its diagonal."""
        size = self.box[1] - self.box[0]
        h = max(float((size.prod() / 400000) ** (1 / 3)), float(size.max()) / 300, 1e-3)
        n = np.maximum(np.ceil(size / h).astype(int), 1)
        x = np.stack(np.meshgrid(*(self.box[0][i] + (np.arange(n[i]) + 0.5) * h for i in range(3)), indexing="ij"), -1)
        return self(x), n, h, h * 3**0.5 / 2 + 0.001

    def deepest(self, p, row, rows):
        """Greatest depth of the points of each row. The rough grid leaves only points that can be the deepest of their row."""
        d, n, h, off = self.rough
        i = np.clip(((p - self.box[0]) / h).astype(int), 0, n - 1)
        rough = -d[i[:, 0], i[:, 1], i[:, 2]]
        out = np.zeros(rows)
        least = np.zeros(rows)
        np.maximum.at(least, row, rough - off)
        k = np.flatnonzero((rough + off > 0) & (rough + off >= least[row]))
        near = rough[k] <= off  # only close to the skin the grid cannot tell inside from outside
        if near.any():
            near[near] = self.scene.compute_occupancy(o3d.core.Tensor(np.asarray(p[k[near]], "f")), nsamples=3).numpy() == 0
            k = k[~near]
        k = k[np.argsort(-rough[k])]
        _, first = np.unique(row[k], return_index=True)  # the likely deepest point of each row
        far = lambda i: self.scene.compute_distance(o3d.core.Tensor(np.asarray(p[i], "f"))).numpy()
        if len(k):
            out[row[k[first]]] = far(k[first])
            k = np.delete(k, first)
            k = k[rough[k] + off > out[row[k]]]
        if len(k):
            np.maximum.at(out, row[k], far(k))
        return out

    def __call__(self, p):
        p = np.asarray(p, "f")
        return self.scene.compute_signed_distance(o3d.core.Tensor(p.reshape(-1, 3)), nsamples=3).numpy().reshape(p.shape[:-1]).astype(float)

    def depth(self, p):
        """Distance to the surface for points inside, 0 outside. Fast: only the points inside need a distance."""
        p = np.asarray(p, "f").reshape(-1, 3)
        out = np.zeros(len(p))
        k = np.flatnonzero(self.scene.compute_occupancy(o3d.core.Tensor(p), nsamples=3).numpy() > 0)
        if len(k):
            out[k] = self.scene.compute_distance(o3d.core.Tensor(p[k])).numpy()
        return out

    def closest(self, p):
        r = self.scene.compute_closest_points(o3d.core.Tensor(np.asarray(p, "f")))
        return r["points"].numpy().astype(float), r["primitive_ids"].numpy().astype(int)

    def normal(self, p):
        r = self.scene.compute_closest_points(o3d.core.Tensor(np.asarray(p, "f")))
        return r["primitive_normals"].numpy().astype(float)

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
        try:
            m = md.Manifold(md.Mesh(self.mesh.vertices.astype("f"), self.mesh.faces.astype("uint32")))
        except Exception:  # manifold3d refuses an open or badly joined mesh
            return None
        return m if m.status() == md.Error.NoError and m.volume() > 0 else None

    @cached_property
    def field(self):
        return Field(self.mesh)

    @cached_property
    def wall(self):
        """Typical thin wall: a tenth of the surface has less behind it."""
        p, n, _ = self.samples(3000)
        t, _, m = self.field.rays(p - n * 1e-3, -n)
        t = t[np.isfinite(t) & ((m * n).sum(1) < -0.8)]
        return float(np.percentile(t, 10)) if len(t) else float(self.mesh.extents.min())

    def lattice(self, h):
        import fe

        got = self.__dict__.setdefault("_lattice", {})
        if h not in got:
            got[h] = fe.stuff(self.field, self.mesh.bounds, h)
        return got[h]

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
    stop: list = field(default_factory=list)
    faults: list = field(default_factory=list)

    @property
    def printed(self):
        return {k: p for k, p in self.parts.items() if not p.context and not (p.material and p.material.rigid)}


def merge(assembly, extra):
    """Adds mates, loads and more from a file. A part or joint with a known id gets only the given fields."""
    a = json.loads(json.dumps(assembly))
    for k, v in extra.items():
        if k in ("parts", "joints"):
            have = {x.get("id"): x for x in a.setdefault(k, [])}
            for x in v:  # each known one is changed once: a second entry with its id is added, and then `inspect` refuses it
                known = have.pop(x.get("id"), None)
                if known is None:
                    a[k].append(x)
                else:
                    known.update(x)
        elif isinstance(v, list):
            a.setdefault(k, []).extend(v)
        elif not k.startswith("_"):
            a[k] = v
    return a


def numbers(x, n):
    try:
        x = np.asarray(x, float)
    except (TypeError, ValueError):
        return False
    return x.shape == (n,) and bool(np.isfinite(x).all())


def twice(names):
    return sorted({n for n in names if names.count(n) > 1})


def label(a):
    """Every joint, load and support gets a name. One without an id is named by its place in the list."""
    for kind in ("joint", "load", "support"):
        for i, x in enumerate(a.get(kind + "s", [])):
            x["id"] = f"{kind} {i + 1}" if x.get("id") in (None, "") else str(x["id"])


def inspect(a):
    """What is wrong with the declarations. Returns faults that stop the run, and faults that only spoil one joint, load, support or mate."""
    stop, faults = [], []
    if a.get("units", "mm") != "mm":
        stop.append(("assembly", f"units are '{a['units']}'", "Export in millimetres and declare `units: \"mm\"`."))
    label(a)
    ids = [p.get("id") for p in a.get("parts", [])]
    if not ids:
        stop.append(("assembly", "there are no parts", "Declare at least one part with its mesh file."))
    if not all(ids):
        stop.append(("assembly", "a part has no id", "Give each part its own id."))
    # Results are kept under these names, so a name that is used twice would hide one of the two. This is the only place that asks.
    for kind in ("part", "joint", "load", "support"):
        for k in twice([str(x.get("id")) for x in a.get(kind + "s", [])]):
            stop.append((k, f"{kind} id '{k}' is used more than once", f"Give each {kind} its own id."))
    for k in twice([" / ".join(sorted((str(x.get("a")), str(x.get("b"))))) for x in a.get("mates", [])]):
        stop.append((k, f"the mate {k} is declared more than once", "Declare one mate for each pair of parts. With --assume, leave out the one that the version already has."))
    for p in a.get("parts", []):
        T = p.get("transform")
        if T is not None and (not numbers(T, 16) or abs(np.linalg.det(np.reshape(T, (4, 4), order="F")[:3, :3])) < 1e-9):
            stop.append((p.get("id"), "the transform is not 16 finite numbers that can be undone", "Write a 4 x 4 matrix, column by column."))
        if "print_up" in p and not (numbers(p["print_up"], 3) and np.linalg.norm(p["print_up"]) > 1e-9):
            stop.append((p.get("id"), "print_up has no direction", "Give a direction such as [0, 0, 1]."))
        if "infill" in p and not (isinstance(p["infill"], (int, float)) and 0 <= p["infill"] <= 1):
            stop.append((p.get("id"), f"infill is {p['infill']}", "Give a share between 0 and 1."))
    known = set(ids)
    for j in a.get("joints", []):
        name = j["id"]
        for side in ("parent", "child"):
            if j.get(side) not in known:
                faults.append((name, f"{side} '{j.get(side)}' is not a part", "Name an existing part."))
        if j.get("type") not in ("revolute", "prismatic", "ball", "fixed"):
            faults.append((name, f"type '{j.get('type')}' is not known", "Use revolute, prismatic, ball or fixed."))
        if j.get("axis") is not None and not (numbers(j["axis"], 3) and np.linalg.norm(j["axis"]) > 1e-9):
            faults.append((name, "the axis has no direction", "Give a direction such as [0, 0, 1]."))
        if j.get("origin") is not None and not numbers(j["origin"], 3):
            faults.append((name, "the origin is not a point", "Give three coordinates."))
        if j.get("limits") is not None and not (numbers(j["limits"], 2) and j["limits"][0] <= 0 <= j["limits"][1]):
            faults.append((name, f"limits {j['limits']} do not go from a low to a high value around 0", "Limits count from the stored position, so 0 lies between them."))
    loads = a.get("loads", [])
    for x in loads:
        name = f"load '{x['id']}'"
        if x.get("part") not in known:
            faults.append((name, f"part '{x.get('part')}' is not in the assembly", "Name an existing part."))
        if not numbers(x.get("at"), 3) or not numbers(x.get("force_n"), 3) or not np.linalg.norm(x["force_n"]) > 0:
            faults.append((name, "it needs a point `at` and a force `force_n` that is not zero", "Give three finite numbers for each."))
    names = {x["id"] for x in loads}
    for x in a.get("supports", []):
        name = f"support '{x['id']}'"
        if x.get("part") not in known:
            faults.append((name, f"part '{x.get('part')}' is not in the assembly", "Name an existing part."))
        if not numbers(x.get("at"), 3):
            faults.append((name, "it needs a point `at`", "Give three coordinates."))
        if x.get("load") is not None and str(x["load"]) not in names:
            faults.append((name, f"load '{x['load']}' does not exist", "Use the `id` of a load. Its place in the list is not a name."))
    for x in a.get("mates", []):
        name = f"mate {x.get('a')} / {x.get('b')}"
        if x.get("a") not in known or x.get("b") not in known or x.get("a") == x.get("b"):
            faults.append((name, "it does not name two different parts", "Name two existing parts."))
        c = x.get("clearance_mm")
        if c is not None and not (isinstance(c, list) and len(c) == 2 and all(y is None or numbers([y], 1) for y in c) and (None in c or c[0] <= c[1])):
            faults.append((name, f"clearance_mm {c} is not [least, most]", "Give the least and the most gap in mm."))
    return stop, faults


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
    scenery = [x.get("id") for x in a.get("parts", []) if x.get("scenery")]  # a desk or a cable for the picture only
    a["parts"] = [x for x in a.get("parts", []) if not x.get("scenery")]
    a["mates"] = [x for x in a.get("mates", []) if x.get("a") not in scenery and x.get("b") not in scenery]
    stop, faults = inspect(a)
    if stop:
        return Version(vid, a, {}, stored, stop, faults)
    if any("infill" not in x for x in a["parts"]) and isinstance((a.get("plan") or {}).get("infill"), (int, float)):
        share = a["plan"]["infill"] / 100 if a["plan"]["infill"] > 1 else a["plan"]["infill"]  # the plan counts in percent
        a["parts"] = [{"infill": share, **x} for x in a["parts"]]
    parts = {}
    for x in a["parts"]:
        m = trimesh.load(str(path(x["file"])), file_type=x["file"].rsplit(".", 1)[-1].lower(), force="mesh")
        m.merge_vertices(merge_tex=True, merge_norm=True)
        m.update_faces(m.nondegenerate_faces(height=1e-9))
        T = np.array(x.get("transform") or np.eye(4).ravel(), float).reshape(4, 4, order="F")
        m.apply_transform(T)
        up = np.array(x["print_up"], float) if "print_up" in x else T[:3, :3] @ [0, 0, 1.0]  # given in assembly coordinates, like every other place
        parts[x["id"]] = Part(x["id"], m, material(x.get("material")), x.get("material"), bool(x.get("context")), up / np.linalg.norm(up), "print_up" in x, float(x.get("infill", 0.15)))
    return Version(vid, a, parts, stored, stop, faults)


def misses(v, item, what="load"):
    """Why a declared load or support cannot act: a point must lie within its radius of the skin of its part."""
    if item.get("part") not in v.parts:
        return f"part '{item.get('part')}' is not in the assembly"
    if not numbers(item.get("at"), 3) or what == "load" and not (numbers(item.get("force_n"), 3) and np.linalg.norm(item["force_n"]) > 0):
        return f"the {what} has no usable point or force"
    at, r = np.asarray(item["at"], float), float(item.get("radius", 5))
    q = v.parts[item["part"]].field.closest(at[None])[0][0]
    d = float(np.linalg.norm(q - at))
    return None if d <= r else f"the {what} at {r3(at)} is {d:.1f} mm away from the surface of {item['part']}, more than its radius of {r:g} mm. The nearest place is {r3(q)}"


def supports(v, load):
    """The declared supports that count for a load: those without `load`, and those that name its id."""
    return [s for s in v.assembly.get("supports", []) if s.get("load") is None or str(s["load"]) == str(load.get("id"))]


def called(load):
    """The words for a load in a report. The id is there whenever the words alone could mean two loads."""
    return load["id"] if load.get("why") in (None, "", load["id"]) else f"{load['why']} [{load['id']}]"


def r3(p):
    return [round(float(v), 2) for v in p]


class Report:
    """The result: check rows for the store, problems with a change to make, and layers to draw in 3D."""

    def __init__(self, version, kind):
        self.version, self.kind = version, kind
        self.checks, self.problems, self.assumptions, self.layers, self.motions, self.timing = [], [], [], [], [], {}
        self.print_only = []
        self.talk, self.began = False, time.perf_counter()

    def say(self, text):
        """Progress for the person who waits. The result itself goes to stdout."""
        if self.talk:
            print(f"[{time.perf_counter() - self.began:5.0f} s] {text}", file=sys.stderr, flush=True)

    def check(self, name, status, value=None, limit=None, unit=None, method="", limits=None, reason=None, **detail):
        """`reason` belongs to `unknown`: missing = declare something, does_not_apply = nothing to test here, stopped = the check broke,
        unsure = it ran and gave no clear answer."""
        assert (status == "unknown") == (reason in ("missing", "does_not_apply", "stopped", "unsure")), (name, status, reason)
        value = None if value is None or not np.isfinite(value) else round(float(value), 4)
        self.checks.append({"name": name, "status": status, "value": value, "limit_value": limit, "unit": unit, "method": method, "limitations": limits, "detail": clean({"reason": reason, **detail})})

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
        counts = [c["status"] for c in self.checks if c["detail"].get("reason") != "does_not_apply"]
        worst = max(counts, key=RANK.get, default="unknown")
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
