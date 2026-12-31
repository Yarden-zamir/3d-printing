"""Test the actual F or G assembly, all its moving links, and print orientations.
sh run.sh petal_check.py [F|G]. Writes out/petal/check-<letter>.json and fails on a limit."""

import json
import sys
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from itertools import combinations

import manifold3d as md
import numpy as np
import trimesh

import check
import model as m
import petal as p
import petal_plates as pp
from check import hit, turn


def manifold(t):
    M = md.Manifold(md.Mesh(t.vertices.astype("f"), t.faces.astype("uint32")))
    assert M.status() == md.Error.NoError
    return M


@lru_cache(None)
def load(n):
    t = pp.load(n)
    return manifold(t), t


@lru_cache(None)
def part(n):
    return load(n)[0]


def mesh(t):
    ms = manifold(t)
    return {
        "closed": bool(t.is_volume and t.is_winding_consistent and t.is_watertight),
        "solids": len(ms.decompose()),
        "min_z": round(float(t.bounds[0, 2]), 4),
        "size": t.extents.round(2).tolist(),
    }


def mesh_check():
    assembly = {n: mesh(load(n)[1]) for n in p.names(pp.DESIGN)}
    plan = json.loads((pp.D / "plates.json").read_text())
    print_parts = {
        stem: mesh(trimesh.load(pp.D / color / (stem + ".stl")))
        for color in ("black", "red")
        for stem, _ in plan[color]["parts"]
    }
    if pp.DESIGN == "G":
        print_parts["black-set"] = mesh(trimesh.load(pp.D / "black-set.stl"))
    print_parts["red-set"] = mesh(trimesh.load(pp.D / "red-set.stl"))
    return {"assembly": assembly, "plates": print_parts}


def fit():
    p.use(pp.DESIGN)

    def gap(a, b):
        return round(part(a).min_gap(part(b), 8), 3)

    pairs = list(combinations(("head", "face", "gills"), 2)) + [(f"body-{i}", f"hands-{i}") for i in (1, 3)]
    if pp.DESIGN == "G":
        pairs.extend((n, "veins") for n in ("head", "face", "gills"))
    R = {
        "seat_overlap_mm3": {a + "/" + b: round(hit(part(a), part(b)), 5) for a, b in pairs},
        "seat_gap_mm": {a + "/" + b: gap(a, b) for a, b in pairs},
    }
    h, f, g = map(part, ("head", "face", "gills"))
    move = lambda s: f.translate((p.TRAVEL, 0, -s))
    R["face_up_mm3"] = round(max(hit(h, move(s)) for s in np.arange(0, 16, 0.2)), 4)
    R["face_forward_mm3"] = round(
        max(hit(h, f.translate((s, 0, 0))) for s in np.linspace(p.TRAVEL, 0, 48)), 4
    )
    R["plate_past_face_mm3"] = round(max(hit(f, g.translate(-p.UP * s)) for s in np.arange(0, 34, 0.2)), 4)
    # Positive volume for the negative controls: solid interference if the
    # face is dropped vertically, pushed back or the plate pulled sideways.
    R["blocked_1mm_mm3"] = {
        "drop": round(hit(h, f.translate((0, 0, -1))), 2),
        "push": round(hit(g, f.translate((1, 0, 0))), 2),
        "slide": round(hit(h, g.translate((0, 1, 0))), 2),
    }
    # Press = maximum penetration (mm) at the actual peg/ridge surface into
    # its nominal socket during insertion; not a deflection or force model.
    V = load("gills")[1].vertices
    a, b, t = p.coords(*V.T)
    snap = (p.snap(a, b, t) < 0.06) & (t < 0.0)
    depths = []
    for s in np.arange(0, 34, 0.2):
        q = V - s * p.UP
        d = np.minimum(-p.head(*q.T), q[:, 2])
        depths.append([max(0, d[snap].max()), max(0, d[~snap].max())])
    R["gill_press_mm"], R["off_snap_press_mm"] = np.max(depths, axis=0).round(3).tolist()
    R["wrist_press_mm"] = {}
    for i in (1, 3):
        x, y, z = load(f"hands-{i}")[1].vertices.T
        W, D = p.wrist(p.v.limb_spec(i)[0])
        R["wrist_press_mm"][i] = round(
            float(max(-p.key(x, np.abs(y), z + s, W, D).min() for s in np.arange(0, 5, 0.05))),
            3,
        )
        R["blocked_1mm_mm3"][f"paw-{i}"] = round(
            hit(part(f"body-{i}"), part(f"hands-{i}").translate((0, 0, 1))), 2
        )
    # Retained cross-section through carrier mid-plane.
    b, y = np.mgrid[0:30:0.1, -22:22:0.1]
    t = p.BACK / 2
    x, z = p.X0 + p.S * b + p.C * t, p.C * b - p.S * t
    R["head_over_slot_mm2"] = round(float(((p.head(x, y, z) < 0) & (z > 0)).sum() * 0.01), 1)
    if pp.DESIGN == "G":
        R["veins"] = vein_fit(h, f, g)
    return R


def profile(M, z):
    import shapely as sh

    section = M.slice(float(z))
    paths = [np.vstack([q, q[0]]) for q in section.to_polygons()]
    shape = sh.build_area(sh.MultiLineString(paths))
    assert abs(shape.area - section.area()) < 0.01
    return shape


def vein_fit(head, face, carrier):
    # The TPU carrier is separate while the veins are installed. Pull the
    # two combs normal to the carrier, recording interference by tip.
    import shapely as sh

    v = part("veins")
    n = np.array((-p.C, 0, p.S))
    pts = load("veins")[1].vertices
    y, b, t = p.coords(*pts.T)
    z = pts[:, 2]
    depths = []
    for s in np.arange(0, 2.81, 0.05):
        depths.append(-p.crest(y, b, t - s, z + s * p.S))
    depths = np.max(depths, axis=0)
    # All six branch ends must have their own positive retention.
    snaps = []
    lock = np.zeros(len(y), dtype=bool)
    for sign in (-1, 1):
        for bx, by, angle in p.vein_tips():
            active = (np.hypot(b - bx + 2.3 * np.sin(angle), y - by + 2.3 * np.cos(angle)) < 3.5) & (
                sign * pts[:, 1] > 0
            )
            snaps.append(round(float(depths[active].max()), 3))
            lock |= active

    # Confirm the plate with both inserts already pressed in clears head
    # and stamp throughout the tilted slide.
    jaw = head + face
    slide = max(hit(jaw, v.translate(-s * p.UP)) for s in np.arange(0, 34, 0.2))
    # Confirm both roots are trapped by the cheek, not just by friction.
    blocked = [round(hit(head, q.translate(n)), 2) for q in v.decompose()]
    # A 1.7 mm wide path must still connect all three end centres on
    # each side in every one of the nine basal PETG layers.
    V = manifold(pp.flat("veins"))
    G = manifold(pp.flat("gills"))
    tip_radii = []
    for zmid in np.arange(0.1, 1.8, 0.2):
        layer = profile(V, zmid)
        for sign in (-1, 1):
            tips = [sh.Point(bx, sign * by) for bx, by, _ in p.vein_tips()]
            tip_radii.extend(pt.distance(layer.boundary) for pt in tips)
            assert any(all(q.contains(pt) for pt in tips) for q in sh.get_parts(layer.buffer(-0.85))), zmid
    webs = []
    for zmid in np.arange(1.5, 3.2, 0.2):
        layer = profile(G, zmid)
        assert len(layer.interiors) == 2
        webs.extend(layer.exterior.distance(r) for r in layer.interiors)
    return {
        "tip_press_mm": snaps,
        "off_lock_press_mm": round(float(max(0, depths[~lock].max())), 3),
        "insertion_through_cheeks_mm3": round(slide, 4),
        "pull_1mm_tpu_mm3": round(hit(carrier, v.translate(n)), 2),
        "pull_1mm_head_per_root_mm3": blocked,
        "min_tip_diameter_mm": round(float(min(tip_radii) * 2), 3),
        "connected_after_0.85mm_inset_layers": 9,
        "min_tpu_web_mm_at_lock": round(float(min(webs)), 3),
    }


def poses():
    groups = [part(n) for n in pp.BLACK]
    groups[0] = groups[0] + part("face") + part("gills")
    if pp.DESIGN == "G":
        groups[0] = groups[0] + part("veins")
    for i in (1, 3):
        groups[i] = groups[i] + part(f"hands-{i}")
    rng = np.random.default_rng(4)
    angles = [[d] * 7 for d in range(-20, 21, 2)]
    angles += [[s * 20 * (-1) ** i for i in range(7)] for s in (-1, 1)]
    angles += [
        [-8, -14, 12, 18, 16, 0, -13],
        [-1, -12, -17, -19, -20, -20, -20],
        [6, 12, 7, -13, -20, -20, -20],
    ]
    angles += [
        [16, 6, -8, -20, -20, -20, -20],
        [18, 11, 4, -19, -20, -20, -20],
        [8, -7, -18, -20, -20, -20, -12],
        [-16, 0, 18, 20, 9, -16, -19],
    ]
    angles += list(rng.uniform(-20, 20, (70, 7)))
    # Compare in each proximal group's local frame.
    worst = ("none", 0.0)
    for a in angles:
        for j in range(1, 8):
            B = groups[j]
            for i in range(j - 1, -1, -1):
                B = turn(B, m.JX[i], a[i])
                q = hit(groups[i], B)
                if q > worst[1]:
                    worst = (f"{i}/{j} at {np.round(a, 1).tolist()}", q)
    return {"count": len(angles), "worst": worst[0], "mm3": round(worst[1], 5)}


def layers(name):
    # Same thresholds as check.job('layers'). Use closed manifold slices:
    # intersecting the exact z=6.5 flat of the knuckle with a triangle soup
    # produces open contours and drops part of the previous layer.
    import shapely as sh

    M = manifold(pp.flat(name))
    starts = []
    bridges = []
    mouth = {}
    prev = None
    for z in np.arange(0.1, M.bounding_box()[-1], 0.2):
        now = profile(M, z)
        if pp.DESIGN == "G" and name == "head" and round(z, 1) in (9.1, 9.3):
            # Sample across the face wall below and at the layer that
            # closes the mouth. This is the air gap, not wall move length.
            spans = []
            for x in np.arange(0.4, 1.7, 0.1):
                cut = now.intersection(sh.LineString([(x, -10), (x, 10)]))
                assert not cut.is_empty
                spans.append(2 * sh.Point(x, 0).distance(cut))
            mouth[str(round(z, 1))] = [round(v, 3) for v in (min(spans), max(spans))]
        if prev is not None:
            for island in sh.get_parts(now):
                if island.area > 0.02 and island.intersection(prev).area < 0.01:
                    starts.append([round(float(z), 1), round(island.area, 3)])
            free = now.difference(prev.buffer(0.36))
            for piece in sh.get_parts(free):
                if piece.area < 0.3:
                    continue
                lo = sh.maximum_inscribed_circle(piece, tolerance=0.008).length
                if lo > 0.35:
                    x, y, u, v = piece.bounds
                    bridges.append(
                        [
                            round(2 * lo, 2),
                            round(float(z), 1),
                            [round((x + u) / 2, 1), round((y + v) / 2, 1)],
                        ]
                    )
        prev = now
    result = {
        "starts_in_air": starts,
        "widest_unsupported_mm": sorted(bridges, reverse=True)[:6],
    }
    if pp.DESIGN == "G" and name == "head":
        assert 0 < mouth["9.1"][0] <= mouth["9.1"][1] < 5 and mouth["9.3"][1] == 0, mouth
        result["mouth_opening_min_max_mm"] = mouth
    return result


def job(name):
    if name == "fits":
        return name, fit()
    if name == "meshes":
        return name, mesh_check()
    if name == "motion":
        return name, poses()
    if isinstance(name, int):
        check.load = load
        return "joint-" + str(name), check.job(("joint", name))[1]
    return "layers-" + name, layers(name)


if __name__ == "__main__":
    pp.select(sys.argv[1] if len(sys.argv) > 1 else "F")
    jobs = ["fits", "meshes"] + list(range(7)) + ["motion"] + p.names(pp.DESIGN)
    R = {}
    errors = []
    with ProcessPoolExecutor(2, initializer=pp.select, initargs=(pp.DESIGN,)) as pool:
        for k, r in pool.map(job, jobs):
            R[k] = r
            print(k, json.dumps(r))
            if k.startswith("layers-"):
                limit = 2 if k[7:] in pp.RED else 4.0
                if r["starts_in_air"] or any(row[0] > limit for row in r["widest_unsupported_mm"]):
                    errors.append(k)
            if k.startswith("joint-") and (
                r["gap_at_rest"] < 0.35
                or r["clash_mm3_inside_range"] > 0.01
                or min(r["blocking_mm3"].values()) < 3
            ):
                errors.append(k)
    for where, group in R["meshes"].items():
        for n, r in group.items():
            expected = {
                "linked": 8,
                "red-set": 6,
                "black-set": 10,
                "veins": 2,
                "hands-1": 2,
                "hands-3": 2,
            }.get(n, 1)
            if not r["closed"] or r["solids"] != expected:
                errors.append(n)
            if where == "plates" and abs(r["min_z"]) > 0.01:
                errors.append("bed " + n)
    if R["motion"]["mm3"] > 0.01:
        errors.append("motion")
    F = R["fits"]
    if max(F["seat_overlap_mm3"].values()) > 0.01 or min(F["seat_gap_mm"].values()) < 0.04:
        errors.append("seating")
    if max(F["face_up_mm3"], F["face_forward_mm3"], F["plate_past_face_mm3"]) > 0.01:
        errors.append("assembly")
    if min(F["blocked_1mm_mm3"].values()) < 0.2:
        errors.append("retention")
    if F["off_snap_press_mm"] > 0.03 or not all(
        0.15 < r < 0.33 for r in [F["gill_press_mm"], *F["wrist_press_mm"].values()]
    ):
        errors.append("press")
    if pp.DESIGN == "G":
        v = F["veins"]
        if not all(0.15 < d < 0.28 for d in v["tip_press_mm"]) or v["off_lock_press_mm"] > 0.03:
            errors.append("tippress")
        if v["insertion_through_cheeks_mm3"] > 0.01:
            errors.append("vein path")
        if min(v["pull_1mm_head_per_root_mm3"]) < 1 or v["pull_1mm_tpu_mm3"] < 1:
            errors.append("vein capture")
        if v["min_tpu_web_mm_at_lock"] < 0.8 or v["min_tip_diameter_mm"] < 1.7:
            errors.append("thin section")
    R["problems"] = errors
    (p.OUT / f"check-{pp.DESIGN}.json").write_text(json.dumps(R, indent=2))
    print("Problems", errors)
    sys.exit(bool(errors))
