# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["trimesh==5.2.6", "numpy==2.6.0", "scipy==1.18.1", "networkx==3.7", "shapely==2.2.0"]
# ///
"""Screen candidate poses and pack them. All geometry stays in a private staging directory."""

import json
import sys
from itertools import permutations, product
from pathlib import Path

import numpy as np
import shapely as sh
import trimesh as tm
from shapely.affinity import rotate, translate

MARGIN, GAP, WIDTH = 3, 3.2, 250
DOWN = np.array([0, 0, -1.0])
angles = [0, 90, 180, 270]
Z = tm.transformations.rotation_matrix


def load(p):
    with open(p["path"], "rb") as f:
        m = tm.load_mesh(f, file_type=p["ext"], allow_remote=False, skip_materials=True)
    # GLB uses metres by convention, but not every exporter obeys it. Never guess fit.
    if p["ext"] == "glb":
        if p.get("mesh_units") not in ["m", "mm"]:
            raise ValueError("GLB needs explicit part.mesh_units (m or mm)")
        if p["mesh_units"] == "m":
            m.apply_scale(1000)
    if not m.is_volume or not np.isfinite(m.vertices).all():
        raise ValueError(
            f"{p['id']}: supply a closed, consistently wound positive-volume solid"
        )
    t = np.reshape(p.get("transform", np.eye(4)), (4, 4), order="F")
    if not (
        np.allclose(t[-1], [0, 0, 0, 1])
        and np.allclose(t[:3, :3].T @ t[:3, :3], np.eye(3), atol=1e-5)
    ):
        raise ValueError(f"{p['id']}: rigid assembly transform required")
    return m.apply_transform(t)


def direction(v):
    a = np.asarray(v, float)
    if a.shape != (3,) or not np.isfinite(a).all() or np.linalg.norm(a) < 1e-8:
        raise ValueError("Invalid load or visible face vector")
    return a / np.linalg.norm(a)


def poses(mesh, parts, loads, combined):
    # Axes plus the normals of large triangular and coplanar faces. A snapped major
    # edge undoes arbitrary assembly yaw; no bounding-box scaling to make a part fit.
    faces = mesh.face_normals
    normals = [DOWN, *np.eye(3), *-np.eye(3)]
    normals.extend(faces[mesh.area_faces.argsort()[-10:]])
    normals.extend(mesh.facets_normal[mesh.facets_area.argsort()[-16:]])
    if any(p.get("keep_pose") for p in parts):
        normals = [DOWN]
    visible = [direction(n) for p in parts for n in p.get("visible_normals", [])]
    forces = [
        np.asarray(q["force_n"], float)
        for q in loads
        if any(q["part"] == p["id"] for p in parts)
    ]
    seen, options = [], []
    floating = False
    v, areas, faces_idx = mesh.vertices.view(np.ndarray), mesh.area_faces, mesh.faces
    # Each linked shell needs an anchored first layer in a print-in-place group.
    roots = [
        np.unique(faces_idx[c])
        for c in tm.graph.connected_components(
            mesh.face_adjacency, nodes=np.arange(len(faces_idx))
        )
    ]
    for n in normals:
        if any(n @ other > 0.999995 for other in seen):
            continue
        seen.append(n)
        dots = faces @ n
        z = -v @ n
        z -= z.min()
        if z.max() > 256:
            continue
        if not combined and any(z[g].min() > 0.04 for g in roots):
            floating = True
            continue
        bed = z[faces_idx].max(axis=1) < 0.025
        contact = areas[bed & (dots > 0.995)].sum()
        if contact < 0.02:
            continue
        over = (dots > 0.706) & ~bed
        projected = areas[over] @ dots[over]
        shadow = projected / (contact + projected)
        # Penalize tensile/shear across layer planes, not the magnitude of a safety factor.
        cross = sum(abs(direction(f) @ n) * np.linalg.norm(f) for f in forces) / (
            sum(map(np.linalg.norm, forces)) or 1
        )
        scar = max([max(0, x @ n) for x in visible] or [0])
        r = tm.geometry.align_vectors(n, DOWN)
        xy = v @ r[:2, :3].T
        rect = sh.minimum_rotated_rectangle(sh.multipoints(xy))
        edge = np.diff(np.array(rect.exterior.coords), axis=0)
        major = edge[np.linalg.norm(edge, axis=1).argmax()]
        yaw = (-np.degrees(np.arctan2(*major[::-1])) + 90) % 180 - 90
        if abs(yaw) < 0.001:
            yaw = 0
        for twist in (0, 15, 30, 45, 60, 75):
            mat = Z(np.radians(yaw + twist), [0, 0, 1]) @ r
            xyz = v @ mat[:3, :3].T
            size = np.ptp(xyz, axis=0)
            if max(size[:2]) <= WIDTH + 1e-5:
                break
        else:
            continue
        mat[:3, 3] = -xyz.min(axis=0)
        score = (
            3 * shadow
            + size[2] / 200
            + 1.3 * cross
            + 1.5 * scar
            - 0.11 * np.log1p(contact)
        )
        options.append(
            {
                "score": float(score),
                "size": size.round(4).tolist(),
                "normal": n.round(6).tolist(),
                "contact_mm2": round(float(contact), 2),
                "overhang_mm2": round(float(projected), 2),
                "across_layers": round(float(cross), 4) if forces else None,
                "visible_down": round(float(scar), 4) if visible else None,
                "mat": mat,
                "needs_support": bool(shadow > 0.23 and projected > 4),
            }
        )
    if not options:
        why = (
            "An unsupported start on a separate shell"
            if floating
            else "Too big for 250 mm usable XY / 256 mm Z or no flat contact"
        )
        raise ValueError(
            why
            + ": "
            + ", ".join(p["id"] for p in parts)
            + ". Split at a non-load face or add a flat."
        )
    return sorted(options, key=lambda r: r["score"]), len(seen)


def flat(group, angle):
    if angle not in group["shapes"]:
        if 0 not in group["shapes"]:
            m = group["mesh"]
            if max(m.extents[:2]) < 105:
                shape = sh.box(0, 0, *m.extents[:2])
            else:
                triangles = m.triangles[m.face_normals[:, 2] > 1e-6, :, :2]
                shape = sh.union_all(sh.polygons(triangles), grid_size=0.002).buffer(
                    0.005
                )
            group["shapes"][0] = shape
        poly = rotate(group["shapes"][0], angle, origin=(0, 0))
        group["shapes"][angle] = translate(poly, -poly.bounds[0], -poly.bounds[1])
    return group["shapes"][angle]


def pose(g, a=0, x=0, y=0):
    return g, a, translate(flat(g, a), x, y)


def pair(g, h):
    # For concave parts, search opposite corners, not rectangles. Keep both large
    # projections conservative and accept only a measured gap (no raster rounding).
    if flat(g, 0).area + flat(h, 0).area > WIDTH**2:
        return None
    for twist in [0, 10, -10, 20, -20, 30, 45]:
        for a, b in product(angles, angles):
            q = flat(g, a)
            w, d = flat(h, b + twist).bounds[2:]
            if max(w, d) > WIDTH:
                continue
            for x, y in [(WIDTH - w, WIDTH - d), (0, WIDTH - d), (WIDTH - w, 0)]:
                placed = pose(h, b + twist, x, y)
                if q.distance(placed[2]) >= GAP:
                    return [pose(g, a), placed]
    return None


def fit(plate, g):
    xs, ys = {0}, {0}
    for _, _, q in plate:
        xs.add(q.bounds[2] + GAP + 0.01)
        ys.add(q.bounds[3] + GAP + 0.01)
    choices = []
    for y, x, a in product(sorted(ys), sorted(xs), [0, 90]):
        p = pose(g, a, x, y)
        if max(p[2].bounds[2:]) <= WIDTH and all(
            p[2].distance(q) >= GAP for _, _, q in plate
        ):
            choices.append(p)
    if choices:
        return min(choices, key=lambda p: sum(dimensions([*plate, p])))


def pack(groups):
    plates = []
    todo = sorted(groups, key=lambda g: -np.prod(g["mesh"].extents[:2]))
    while todo:
        g = todo.pop(0)
        if max(g["mesh"].extents[:2]) > 105:
            for i, other in enumerate(todo):
                if max(other["mesh"].extents[:2]) <= 105:
                    break
                p = pair(g, other)
                if p:
                    plates.append(p)
                    todo.pop(i)
                    break
            if plates and plates[-1][0][0] is g:
                continue
        for plate in plates:
            p = fit(plate, g)
            if p:
                plate.append(p)
                break
        else:
            plates.append([pose(g)])
    return plates


def dimensions(plate):
    return np.array([max(p[2].bounds[axis] for p in plate) for axis in (2, 3)])


def place(plate, xy):
    placed = []
    for g, a, q in plate:
        turn = Z(np.radians(a), [0, 0, 1])
        turn[:2, 3] = (
            xy
            + np.array(q.bounds[:2])
            - (g["mesh"].vertices @ turn[:2, :3].T).min(axis=0)
        )
        placed.append((g, turn @ g["best"]["mat"]))
    return placed


def probes(m):
    # Exterior landmarks near slender details. Tests use deposition, not preview pixels.
    pts = m.vertices.view(np.ndarray)
    out = []
    for n in np.vstack([np.eye(3), -np.eye(3)]):
        d = pts @ n
        out.append(pts[d >= d.max() - 0.01][0])
    return np.unique(out, axis=0).round(3).tolist()


def main(data, folder):
    parts = {p["id"]: p for p in data["parts"]}
    source = {k: load(p) for k, p in parts.items()}
    out = {"layouts": [], "screened": 0, "rejected": [], "groups": []}
    count = 0

    def build(ids, together=False):
        group = [parts[i] for i in ids]
        merged = tm.util.concatenate([source[k] for k in ids])
        choices, n = poses(merged, group, data["loads"], together)
        out["screened"] += n
        return {
            "ids": ids,
            "spool": group[0]["spool"],
            "choices": choices,
            "original": merged,
        }

    def select(g, rank=0):
        choice = g["choices"][rank]
        return dict(
            g,
            best=choice,
            mesh=g["original"].copy().apply_transform(choice["mat"]),
            shapes={},
        )

    def profile(p):
        return {k: v for k, v in p.items() if k not in ("mat", "score")}

    def export(placed, merge=False):
        nonlocal count
        objs, points, meshes = [], {}, []
        for group, mat in placed:
            for key in group["ids"]:
                part = parts[key]
                m = source[key].copy().apply_transform(mat)
                points[key] = probes(m)
                meshes.append(m)
                if not merge:
                    objs.append(
                        dict(
                            ids=[key],
                            m=m,
                            spool=part["spool"],
                            **({"extra": True} if part.get("purge_sink") else {}),
                        )
                    )
        if merge:
            if len({g["spool"] for g, _ in placed}) != 1:
                raise ValueError("Cannot merge unlike spools into a single-tool object")
            objs = [
                {
                    "ids": [key for g, _ in placed for key in g["ids"]],
                    "m": tm.util.concatenate(meshes),
                    "spool": placed[0][0]["spool"],
                }
            ]
        for o in objs:
            m = o.pop("m")
            count += 1
            o["file"] = f"{count}.stl"
            m.export(folder / o["file"])
            o["bounds"] = m.bounds.round(4).tolist()
            o["probes"] = {k: points[k] for k in o["ids"]}
        return objs

    def plate(placed, seq=False, together=False):
        objects = []
        if seq:
            for row in placed:
                objects.extend(export(row, True))
            placed = [item for row in placed for item in row]
        elif together:
            objects = export(placed)
        else:
            for row in placed:
                objects.extend(
                    export([row], not parts[row[0]["ids"][0]].get("purge_sink"))
                )
        for obj in objects:
            lo, hi = np.array(obj["bounds"])
            if (
                min(lo[:2]) < 2.98
                or max(hi[:2]) > 253.02
                or lo[2] < -0.01
                or hi[2] > 256
            ):
                raise ValueError("Outside bed or build volume after placement")
        return {
            "objects": objects,
            "together": together,
            "poses": [
                dict(
                    parts=g["ids"],
                    transform=mat.T.ravel().tolist(),
                    **profile(g["best"]),
                )
                for g, mat in placed
            ],
        }

    groups = [select(build(ids)) for ids in data["groups"]]
    for g in groups:
        out["groups"].append(
            {"parts": g["ids"], "finalists": list(map(profile, g["choices"][:3]))}
        )

    def center(p):
        return place(p, 128 - dimensions(p) / 2)

    def layouts(gs, variant):
        sets = {
            s: pack([g for g in gs if g["spool"] == s])
            for s in dict.fromkeys(g["spool"] for g in gs)
        }
        single = [plate(center(p)) for plates in sets.values() for p in plates]
        out["layouts"].append(
            {"mode": "separate", "plates": single, "variant": variant}
        )
        if len(sets) == 1:
            return
        if len(single) == len(sets):
            gap = data["radius"] + 4
            for order in permutations(sets):
                rows = [sets[k][0] for k in order]
                sizes = [dimensions(r) for r in rows]
                left = WIDTH - sum(s[1] for s in sizes) - gap * (len(sizes) - 1)
                if left < 0:
                    out["rejected"].append(
                        {
                            "mode": "by object",
                            "reason": "Insufficient nozzle clearance between material groups",
                        }
                    )
                    break
                y, placed = MARGIN + left / 2, []
                for row, size in zip(rows, sizes):
                    placed.append(place(row, np.array([128 - size[0] / 2, y])))
                    y += size[1] + gap
                out["layouts"].append(
                    {
                        "mode": "by object",
                        "plates": [plate(placed, seq=True)],
                        "variant": variant,
                    }
                )
        else:
            out["rejected"].append(
                {
                    "mode": "by object",
                    "reason": "Parts exceed one plate before nozzle clearance",
                }
            )
        if data["same_grade"]:
            packed = pack(gs)
            if len(packed) == 1 and dimensions(packed[0])[1] < 155:
                out["layouts"].append(
                    {
                        "mode": "by layer",
                        "plates": [plate(center(packed[0]))],
                        "variant": variant,
                    }
                )
            else:
                out["rejected"].append(
                    {
                        "mode": "by layer",
                        "reason": "No safe space reserved for prime tower",
                    }
                )

    layouts(groups, "best pose")
    # Diversify by changing the one pose with the smallest opportunity cost.
    alt = [
        (g["choices"][1]["score"] - g["best"]["score"], i)
        for i, g in enumerate(groups)
        if len(g["choices"]) > 1
    ]
    if alt and min(alt)[0] < 1.8:
        _, ix = min(alt)
        changed = groups.copy()
        changed[ix] = select(groups[ix], 1)
        layouts(changed, "alternate pose")
    if data["combine"] and len(groups) > 1:
        try:
            g = select(build(list(parts), True))
            p = plate(center([pose(g)]), together=True)
            objects = sorted(p["objects"], key=lambda o: o["bounds"][0][2])
            bands = all(
                a["spool"] == b["spool"]
                or a["bounds"][1][2] <= b["bounds"][0][2] + 0.01
                for i, a in enumerate(objects)
                for b in objects[i + 1 :]
            )
            mode = (
                "height"
                if len({o["spool"] for o in objects}) > 1 and bands
                else "by layer"
            )
            out["layouts"].append({"mode": mode, "plates": [p], "variant": "assembled"})
        except ValueError as e:
            out["rejected"].append({"mode": "by layer", "reason": str(e)})
    return out


if __name__ == "__main__":
    try:
        path = Path(sys.argv[1])
        print(
            json.dumps(
                main(json.loads(path.read_text(encoding="utf-8")), path.parent),
                allow_nan=False,
            )
        )
    except (KeyError, TypeError, ValueError, OSError, sh.errors.GEOSException) as error:
        print(json.dumps({"error": str(error)}))
