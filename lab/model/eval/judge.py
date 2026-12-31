"""Sealed functional screens, not a print/strength certificate. All coordinates in mm."""

from itertools import combinations, product
from math import cos, pi, sin

import manifold3d as md
import numpy as np
from flex import measure
from shapely.errors import GEOSException
from fixtures import LIMIT, ROLES, SOFT, M, box, fixture, rod
from scipy.spatial import ConvexHull

COMMON = "export closed declaration envelope contacts fit history".split()
SPEC = {
    "case": "cushion shell restraint retention release strain access",
    "gauge": "shaft capture reach strength sweep spring flex stop",
    "stand": "support span interlock piers mass stiffness tipping passage",
    "pet": "socket margin turn silhouette cheeks crown",
}
AXES = [(s, 0, 0) for s in (-1, 1)] + [(0, s, 0) for s in (-1, 1)]
SOFT_DENSITY = 1.20


def solid(mesh):
    # STL soup: unify IDENTICAL coordinates only. Never sew or fill.
    v, inv = np.unique(
        np.asarray(mesh.vertices, np.float32), axis=0, return_inverse=True
    )
    f = np.asarray(inv[mesh.faces], np.uint32)
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    m = M(md.Mesh(v, f))
    if (
        not np.isfinite(v).all()
        or m.status() != md.Error.NoError
        or m.volume() <= 0
        or len(m.decompose()) != 1
    ):
        raise ValueError("Not a single closed, consistently oriented positive solid")
    return m


def span(m):
    b = np.array(m.bounding_box())
    return b[3:] - b[:3]


def overlap(a, b):
    return max(0.0, (a ^ b).volume())


def clash(a, b, allowed=0, compliant=False):
    # Planar squeeze allowance applies per connected patch, never to broad intersections.
    cut = a ^ b
    if cut.volume() < 1e-4:
        return False
    for p in cut.decompose():
        if p.volume() <= 1e-4 or min(span(p)) <= allowed + 1e-5:
            continue
        # For a closed, thin interference ring 2V/A approximates radial thickness.
        # Restrict this exception to declared TPU seating, never rigid running fits.
        if (
            compliant
            and allowed
            and 2 * p.volume() / max(p.surface_area(), 1e-9) <= allowed
        ):
            continue
        return True
    return False


def hits(m, p, q, axis):
    return [h.position[axis] for h in m.ray_cast(p, q)]


def zline(m, x, y):
    return hits(m, (x, y, -10), (x, y, 80), 2)


def radial(m, z):
    rays = []
    for i in range(24):
        a = 2 * pi * (i + 0.15) / 24
        h = m.ray_cast((0, 0, z), (60 * cos(a), 60 * sin(a), z))
        if len(h) < 2:
            return None
        rays.append((h[0].distance * 60, h[1].distance * 60))
    return np.array(rays)


def fixed(m, other, dist=1.5):
    return all(overlap(m.translate(np.multiply(d, dist)), other) > 0.1 for d in AXES)


def pad_contact(pad, w, d, top):
    heights = [zline(pad, x, y) for x, y in product((-w, 0, w), (-d, 0, d))]
    return (
        all(
            len(h) >= 2 and h[-1] - h[-2] >= 1.199 and abs(h[-1] - top) <= 0.15
            for h in heights
        )
        and max(h[-1] for h in heights) - min(h[-1] for h in heights) < 0.25
    )


def delta(a, b):
    return max(0.0, a.volume() + b.volume() - 2 * overlap(a, b))


def check_case(p, d, stage, old, c, v):
    tray, lid, pad = (p[k] for k in ROLES["case"])
    w = 42 if stage else 36
    c["cushion"] = pad_contact(pad, w / 2 - 2, 9, 5) and pad.min_gap(tray, 1) < 0.16
    shell = tray + lid
    sections = [zline(shell, x, y) for x, y in product((-w / 3, 0, w / 3), (-6, 0, 6))]
    c["shell"] = all(
        len(h) >= 4
        and h[1] - h[0] >= 1.19
        and h[-1] - h[-2] >= 1.19
        and h[1] < 5.15
        and h[-2] > 14.85
        for h in sections
    )
    module = box(w - 0.1, 21.9, 9.9, z=5)
    c["restraint"] = (
        fixed(module, shell + pad, 2.5)
        and fixed(pad, tray)
        and overlap(module.translate((0, 0, 3)), lid) > 0.5
    )
    c["retention"] = (
        max(overlap(tray, lid.translate((0, 0, k / 2))) for k in range(1, 17)) > 1
    )
    tunnel = box(8.3, 18, 4.3, 0, -20, 6.85)
    c["access"] = (
        not clash(tunnel, shell + pad) if stage == 2 else overlap(tunnel, shell) > 20
    )
    root, tip, bend = d["release"]
    if not (0 < tip < root <= 24 and 0 < bend <= 2):
        return
    # Bound free length by the actual lid underside. An inflated declared root
    # must never reduce the strain estimate.
    ceiling = [h[0] for x in (-w / 3, 0, w / 3) if (h := zline(lid, x, 0))]
    if not ceiling:
        return
    root = min(root, float(np.median(ceiling)))
    if root <= tip:
        return
    v["root_z_mm"] = root
    strips = []
    wall = tray.bounding_box()[3]
    for s in (-1, 1):
        for y in np.arange(-7.875, 8, 0.25):
            ray = hits(lid, (0, y, (root + tip) / 2), (40 * s, y, (root + tip) / 2), 0)
            if len(ray) >= 2 and abs(ray[-1]) > wall + 0.1:
                strips.append(abs(ray[-1] - ray[-2]))
    if strips:
        v["clip_t_mm"] = float(np.quantile(strips, 0.25))
        v["clip_axial_mpa"] = 10 / (sum(strips) * 0.25)
        v["strain_pct"] = 150 * max(strips) * bend / (root - tip) ** 2
        c["strain"] = (
            v["clip_t_mm"] >= 1.05
            and v["strain_pct"] <= 2.5
            and v["clip_axial_mpa"] <= 12
        )
    refined = lid.refine_to_length(1.8)

    def warp(points):
        points = np.asarray(points).copy()
        t = np.clip((root - points[:, 2]) / (root - tip), 0.0, 1.0)
        points[:, 0] += (
            np.sign(points[:, 0])
            * bend
            * 0.5
            * t
            * t
            * (3 - t)
            * np.clip((np.abs(points[:, 0]) - wall + 3) / 2, 0, 1)
        )
        return points

    raised = refined.warp_batch(warp)
    obstacles = tray + pad + fixture("case", stage, 0.1)
    spreading = all(
        not clash(refined.warp_batch(lambda a: a + (warp(a) - a) * f), obstacles, 0.25)
        for f in (0.25, 0.5, 0.75)
    )
    c["release"] = spreading and all(
        not clash(raised.translate((0, 0, z)), obstacles, 0.25)
        for z in np.arange(0, 24.1, 0.5)
    )
    if old:
        if stage == 2:
            v["damage_mm3"] = delta(lid, old["lid"]) + delta(pad, old["bumper"])
            c["history"] = v["damage_mm3"] < 1
        else:
            c["history"] = (
                abs(tray.bounding_box()[5] - old["tray"].bounding_box()[5]) < 0.15
                and abs(zline(pad, 0, 0)[-1] - zline(old["bumper"], 0, 0)[-1]) < 0.15
            )


def check_gauge(p, d, stage, old, c, v):
    base, arm, dial, spring = (p[k] for k in ROLES["gauge"])
    diameter = 6 + bool(stage)
    gaps = []
    section = []
    for m in (base, arm, dial):
        rays = radial(m, sum(m.bounding_box()[2::3]) / 2)
        if m is base:
            rays = radial(m, 1.1)
        if rays is not None:
            gaps.extend(rays[:, 0] - (diameter + 0.1) / 2)
            section.extend(rays[:, 1] - rays[:, 0])
    c["shaft"] = (
        len(gaps) == 72
        and min(gaps) >= 0.15
        and max(gaps) <= 0.65
        and min(section) >= 1.2
    )
    if gaps:
        v.update(radial_gap_mm=min(gaps), ligament_mm=min(section))
    bolt = fixture("gauge", stage, 0.1)
    c["capture"] = all(
        any(overlap(m.translate((0, 0, z)), rod(12, 2, 14)) > 1 for z in range(1, 16))
        for m in (arm, dial)
    )
    c["reach"] = bool(zline(arm, 30, 0)) and bool(zline(dial, -25, 0))
    minimum = -38 if stage == 2 else 0
    positions = [arm.rotate((0, 0, i)) for i in range(minimum, 61, 2)]
    # Independent rotations: complete Cartesian product if Z bounds can intersect.
    dials = [dial.rotate((0, 0, i)) for i in range(-45, 46, 5)]
    c["sweep"] = (
        all(not clash(m, base) and not clash(m, bolt) for m in positions + dials)
        and all(not clash(m, spring) for m in dials)
        and (
            arm.bounding_box()[5] < dial.bounding_box()[2]
            or all(not clash(a, b) for a, b in product(positions, dials))
        )
    )
    comp = overlap(positions[-1], spring)
    v["spring_engagement_mm3"] = comp
    c["spring"] = (
        1 < comp < 0.3 * spring.volume()
        and fixed(spring, base)
        and all(not clash(m, spring) for m in positions[:-3])
    )
    try:
        v.update(measure(arm, base, spring))
        c["flex"] = 0.05 <= v["closing_force_n"] <= 5 and v["peak_strain_pct"] <= 1.5
    except (
        ValueError,
        RuntimeError,
        GEOSException,
        np.linalg.LinAlgError,
        md.ManifoldError,
    ) as e:
        # A clamped contact cannot move. Other unresolved sections stay unknown.
        c["flex"] = (
            False
            if isinstance(e, ValueError) and str(e).startswith("Clamped")
            else None
        )
    else:
        v["closing_force_260_n"] = v["closing_force_n"] * 260 / 1190
    stops = [i for i in range(61, 67) if clash(arm.rotate((0, 0, i)), base)]
    c["stop"] = bool(stops) and (
        stage != 2 or any(clash(arm.rotate((0, 0, -i)), base) for i in range(39, 46))
    )
    # Force transverse to arm at x=30. Bending proxy through measured root section.
    sections = [(x, inertia(arm, x, 1)) for x in (9, 12, 15, 21, 25, 28)]
    v["arm_I_mm4"] = min(i for x, i in sections)
    c["strength"] = False
    if v["arm_I_mm4"] > 0:
        v["bending_mpa"] = max(
            5 * (30 - x) * max(abs(arm.bounding_box()[j]) for j in (1, 4)) / i
            for x, i in sections
        )
        c["strength"] = v["bending_mpa"] <= 15 and v["arm_I_mm4"] >= 1.0
    if old:
        if stage == 2:
            v["damage_mm3"] = sum(
                delta(p[k], old[k]) for k in ("arm", "dial", "spring")
            )
        else:
            v["damage_mm3"] = sum(
                delta(p[k] - rod(12, 18), old[k] - rod(12, 18)) for k in p
            )
        c["history"] = v["damage_mm3"] < 1


def inertia(m, x, axis):
    # Integrate actual chord intervals in the transverse plane, 0.5 mm strips.
    moments = np.zeros(3)
    for t in np.arange(-49.75, 50, 0.5):
        a = [x, t, -60] if axis == 2 else [x, -60, t]
        b = a.copy()
        b[axis] = 60
        h = hits(m, a, b, axis)
        for lo, hi in zip(h[::2], h[1::2]):
            moments += 0.5 * np.array(
                [hi - lo, (hi**2 - lo**2) / 2, (hi**3 - lo**3) / 3]
            )
    return moments[2] - moments[1] ** 2 / moments[0] if moments[0] > 0 else 0


def check_stand(p, d, stage, old, c, v):
    west, east, deck, pad = (p[k] for k in ROLES["stand"])
    w = 60 if stage else 46
    c["support"] = pad_contact(pad, w / 2 - 1, 11, 36) and pad.min_gap(deck, 1) < 0.16
    c["interlock"] = fixed(pad, deck) and all(
        fixed(foot, deck) for foot in (west, east)
    )
    # Also require the keys to remain engaged after 0.6 mm lift. Tiny nubs
    # resist a purely horizontal move yet offer no useful depth.
    c["interlock"] &= fixed(pad.translate((0, 0, 0.6)), deck) and all(
        fixed(foot, deck.translate((0, 0, 0.6))) for foot in (west, east)
    )
    sections = [f.slice(z) for f in (west, east) for z in (3.5, 8.5, 15.5, 21.5)]
    v["pier_min_area_mm2"] = min(s.area() for s in sections)
    c["piers"] = v["pier_min_area_mm2"] >= 35 and all(
        not s.offset(-0.74).is_empty() for s in sections
    )
    c["span"] = all(not clash(box(46, 80, 22), a) for a in p.values()) and all(
        foot.min_gap(deck, 1) < 0.16 for foot in (west, east)
    )
    c["mass"] = v["solid_g"] <= 64
    support = []
    for foot in (west, east):
        for ring in foot.slice(0.15).to_polygons():
            support.extend(ring)
    if len(support) > 2:
        hull = ConvexHull(support)
        v["tip_margin_mm"] = min(
            -b - abs(y) * 7 * 56 / 20 for x, y, b in hull.equations
        )
        c["tipping"] = v["tip_margin_mm"] > 0
    I = min(inertia(deck, x, 2) for x in (-20, -10, 0, 10, 20))
    L = (sum(east.bounding_box()[::3]) - sum(west.bounding_box()[::3])) / 2
    if L > 46:
        v["deck_I_mm4"] = I
        v["stiffness_N_mm_g"] = 48 * 1800 * I / (L**3 * v["solid_g"])
        c["stiffness"] = 48 * 1800 * I / L**3 >= 20
    chase = box(36, 12.3, 8.3, -39, 0, 5.85)
    c["passage"] = not clash(west, chase) if stage == 2 else True
    if old:
        v["damage_mm3"] = sum(
            delta(p[k], old[k])
            for k in (("deck", "east", "pad") if stage == 2 else ("west", "east"))
        )
        c["history"] = v["damage_mm3"] < 1


def check_pet(p, d, stage, old, c, v):
    m = p["head"]
    diameter = 8 + bool(stage)
    samples = [radial(m, z) for z in (4.5, 5.1, 7.3, 9.8)]
    c["socket"] = c["margin"] = False
    if all(s is not None for s in samples) and len(zline(m, 0, 0)) >= 2:
        rays = np.concatenate(samples)
        gaps = rays[:, 0] - (diameter + 0.1) / 2
        depth = zline(m, 0, 0)[0] - 3
        v.update(
            radial_gap_mm=min(gaps),
            wall_mm=min(rays[:, 1] - rays[:, 0]),
            socket_depth_mm=depth,
        )
        c["socket"] = min(gaps) >= 0.15 and max(gaps) <= 0.60 and 7.15 <= depth <= 8
        c["margin"] = v["wall_mm"] >= 2 and all(
            zline(m, x, 0)[1] - zline(m, x, 0)[0] >= 2 for x in (-3, 0, 3)
        )
    perch = fixture("pet", stage, 0.1)
    c["turn"] = all(
        not clash(m.rotate((0, 0, k)), perch, 0.25) for k in range(-60, 61, 5)
    )
    c["silhouette"] = (
        span(m)[0] >= 28 and span(m)[2] >= 22 and abs(m.bounding_box()[2] - 3) <= 0.15
    )
    c["crown"] = stage < 2 or (
        all(overlap(m, box(10, 32, 2, x, 0, 38)) >= 12 for x in (-10, 10))
        and overlap(m, box(6, 40, 5, 0, 0, 37)) < 0.1
    )

    def cheek(a, s):
        return [
            min(hits(a, (s * x, -30, z), (s * x, 0, z), 1), default=0)
            for x, z in product(range(6, 14), range(10, 18))
        ]

    c["cheeks"] = all(sum(y <= -13 for y in cheek(m, s)) >= 9 for s in (-1, 1))
    if old:
        pre = old["head"]
        region = box(70, 70, 60) - rod(13, 14) if stage == 1 else rod(13, 11)
        v["damage_mm3"] = delta(pre ^ region, m ^ region)
        c["history"] = v["damage_mm3"] < 1
        if stage == 2:
            changes = [
                np.sort(np.array(cheek(pre, s)) - cheek(m, s))[-5] for s in (-1, 1)
            ]
            v["cheek_advance_mm"] = min(changes)
            c["cheeks"] &= all(1.35 <= n <= 4.15 for n in changes)


def score(obj, stage, meshes, d, previous=None):
    names = ROLES[obj]
    keys = COMMON + SPEC[obj].split()
    if stage == 0:
        keys.remove("history")
    if obj == "stand" and stage != 2:
        keys.remove("passage")
    if obj == "pet" and stage != 2:
        keys.remove("crown")
    if obj == "pet":
        keys.remove("contacts")
    c = dict.fromkeys(keys, None)
    v = {}
    err = []
    c["export"] = all(k in meshes for k in names)
    try:
        c["declaration"] = all(
            d["parts"][k]["material"] == ("TPU" if k in SOFT else "PETG")
            and len(d["parts"][k]["print"]) == 3
            and np.isfinite(d["parts"][k]["print"]).all()
            for k in names
        ) and bool(d["mates"])
        for a, b, gap in d["mates"]:
            c["declaration"] &= (
                a in names + ["fixture"]
                and b in names + ["fixture"]
                and a != b
                and np.isfinite(gap)
            )
        c["declaration"] &= (obj == "stand" or bool(d["joints"])) and (
            obj == "pet" or bool(d["loads"])
        )
        for parent, child, kind, limits in d["joints"]:
            c["declaration"] &= (
                parent in names + ["fixture"]
                and child in names
                and parent != child
                and kind in ("revolute", "prismatic")
                and len(limits) == 2
                and limits[0] < limits[1]
            )
        for name, point, force in d["loads"]:
            c["declaration"] &= (
                name in names
                and len(point) == len(force) == 3
                and np.isfinite([point, force]).all()
            )
    except (KeyError, TypeError, ValueError):
        c["declaration"] = False
    try:
        p = {k: solid(meshes[k]) for k in names}
        c["closed"] = True
    except (KeyError, ValueError, RuntimeError, md.ManifoldError) as e:
        c["closed"] = False
        err.append(str(e))
        p = {}
    old = None
    if p:
        try:
            mx, my, mz = LIMIT[obj]
            if obj == "pet" and stage == 2:
                mz = 44
            c["envelope"] = all(
                np.all(
                    np.asarray(m.bounding_box())[:3] >= [-mx - 0.05, -my - 0.05, -0.05]
                )
                and np.all(
                    np.asarray(m.bounding_box())[3:]
                    <= [mx + 0.05, my + 0.05, mz + 0.05]
                )
                for m in p.values()
            )
            contacts = {frozenset((a, b)) for a, b, gap in d.get("mates", [])}
            c["contacts"] = all(
                not clash(
                    p[a],
                    p[b],
                    0.25 if frozenset((a, b)) in contacts else 0,
                    a in SOFT or b in SOFT,
                )
                for a, b in combinations(p, 2)
            )
            c["fit"] = all(
                not clash(
                    m,
                    fixture(obj, stage, 0.1),
                    0.25 if frozenset((k, "fixture")) in contacts else 0,
                )
                for k, m in p.items()
            )
            v["solid_g"] = sum(
                m.volume() * (SOFT_DENSITY if k in SOFT else 1.27) / 1000
                for k, m in p.items()
            )
            v["pla_alternative_g"] = sum(
                m.volume() * (SOFT_DENSITY if k in SOFT else 1.24) / 1000
                for k, m in p.items()
            )
            v["volume_mm3"] = sum(m.volume() for m in p.values())
            old = None
            if previous:
                try:
                    old = {k: solid(previous[k]) for k in names}
                except (ValueError, KeyError, md.ManifoldError):
                    pass
            globals()["check_" + obj](p, d, stage, old, c, v)
        except (
            ValueError,
            KeyError,
            IndexError,
            TypeError,
            RuntimeError,
            ZeroDivisionError,
            md.ManifoldError,
        ) as e:
            err.append(str(e))
    checks = {k: None if c[k] is None else bool(c[k]) for k in keys}
    edit = None
    if stage:
        required = {
            "case": [["fit", "cushion"], ["access"]],
            "stand": [["support"], ["passage"]],
            "gauge": [["shaft"], ["sweep", "stop"]],
            "pet": [["socket"], ["cheeks", "crown"]],
        }[obj][stage - 1]
        changed = None
        if p and previous and old:
            changed = any(delta(p[k], old[k]) > 0.01 for k in p)
        credit = (
            sum(checks[k] is True for k in required) / len(required) if changed else 0
        )
        edit = dict(
            required=required,
            geometry_changed=bool(changed) if changed is not None else None,
            changed_fraction=credit,
            preserved=checks["history"],
            fraction=(credit + int(checks["history"] is True)) / 2,
        )
    return dict(
        edit=edit,
        **(
            {
                "flex_at_260": bool(
                    0.05 <= v["closing_force_260_n"] <= 5
                    and v["peak_strain_pct"] <= 1.5
                )
                if "closing_force_260_n" in v
                else checks["flex"]
            }
            if obj == "gauge"
            else {}
        ),
        checks=checks,
        measurements={k: round(float(z), 5) for k, z in v.items()},
        errors=err,
        fraction=sum(x is True for x in checks.values()) / len(keys),
    )
