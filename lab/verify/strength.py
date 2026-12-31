"""Strength checks: stress, bend and safety factor for the declared loads, the best and worst print direction, snaps, soft parts, drops."""

from dataclasses import replace
from itertools import combinations

import numpy as np

import fe
import snap as sn
from common import BOOK, LAYER, LINE, RANK, called, misses, supports
from fit import MOVES, Mover, Two, apart, closed, escape, near_pairs
from solid import Body, Scene, Table, index, large, tensor

ENOUGH = 2.0  # safety factor
THUMB = 60  # N. A usual limit for one thumb, assumed
NODES = {False: 26000, True: 45000}  # corner and middle nodes for one scene


def cell(parts, nodes):
    """Element size for a number of nodes. A lattice cell of h^3 holds 12 tetrahedra and about 17 nodes."""
    volume = sum(p.mesh.volume for p in parts)
    area = sum(p.mesh.area for p in parts)
    h = (17 * volume / nodes) ** (1 / 3)
    for _ in range(20):
        h = ((17 * volume + 12 * area * h * 0.5) / nodes) ** (1 / 3)
    return h


def sizes(parts, nodes, scale=1.0):
    """Mesh per part: (element size, lattice or not). The lattice shrinks until it holds 97% of the volume. Where that takes
    too many nodes, as in big thin plates, fTetWild meshes the part. A coarse run has `scale` 1.45."""
    base, out = cell(parts, nodes) * scale, {}
    for p in parts:
        h = min(base, float(p.mesh.extents.min()) / 1.6)
        while True:
            P, T = p.lattice(h)
            if abs(np.linalg.det(P[T][:, 1:] - P[T][:, :1]).sum() / 6 / p.mesh.volume - 1) < 0.03 * scale:
                out[p.id] = (h, True)
                break
            if 8 * len(P) > max(1.6 * nodes, 56000):
                out[p.id] = (float(2.07 * p.wall * scale), False)  # fixed, so that the stored mesh serves again
                break
            h /= 1.25
    fe.wild_ahead([fe.wild_plan(p, out[p.id][0], p.wall) for p in parts if not out[p.id][1]])
    return out


def gap(A, B):
    """Least distance between two parts, from evenly spread points of both."""
    return min(B.field(A.samples(4000)[0]).min(), A.field(B.samples(4000)[0]).min())


TOUCH = 0.6  # mm. Parts that are closer pass a force on: a drawn gap closes under a load


def carriers(v, start):
    """Printed parts that carry a device: they touch it, or touch a pad, a screw or another device that touches it.
    Also the nearest printed part that does not, with its distance."""
    todo, seen, out, clear = [start], {start}, [], []
    pairs = list(near_pairs(v, 6))
    while todo:
        k = todo.pop()
        for p in pairs:
            o = p[1] if p[0] == k else p[0] if p[1] == k else None
            if o is None or o in seen:
                continue
            d = gap(v.parts[k], v.parts[o])
            if d < TOUCH:
                seen.add(o)
                (out if o in v.printed else todo).append(o)
            elif o in v.printed:
                clear.append((float(d), o))
    return out, min(clear, default=None)


def linked(v, start):
    """Printed parts that can pass a load on: they touch, or a moving joint joins them."""
    pairs = [(a, b) for a, b in near_pairs(v, 0.6) if a in v.printed and b in v.printed and gap(v.parts[a], v.parts[b]) < 0.6]
    pairs += [(j["parent"], j["child"]) for j in v.assembly.get("joints", [])]
    pairs += [tuple(p) for p in screwed(v, v.printed)]
    ok = {k for k, p in v.printed.items() if p.good and p.material and p.material.e_xy}
    seen, todo = [], [start]
    while todo:
        k = todo.pop(0)
        if k in seen or k not in ok:
            continue
        seen.append(k)
        for a, b in pairs:
            if k in (a, b):
                todo.append(b if k == a else a)
    return seen


def carrying(v, ids, load, held):
    """Leaves out parts that hang on one other part, are not loaded and not held: no force goes through them."""
    ids = list(ids)
    rest = {h[1] for h in held if h[0] != "pad" or v.parts[h[2]].field(v.parts[h[1]].samples(4000)[0]).min() < 0.3} | {load["part"]}
    ties = {frozenset(p) for p in screwed(v, ids)}
    links = {frozenset((a, b)) for a, b in combinations(ids, 2) if frozenset((a, b)) in ties or boxes(v.parts[a], v.parts[b]) and gap(v.parts[a], v.parts[b]) < 0.6}
    while True:
        out = [k for k in ids if k not in rest and sum(k in p and p <= set(ids) for p in links) < 2]
        if not out:
            return ids
        ids = [k for k in ids if k not in out]


def boxes(A, B, reach=0.6):
    return (A.mesh.bounds[0] - reach < B.mesh.bounds[1]).all() and (B.mesh.bounds[0] - reach < A.mesh.bounds[1]).all()


def screwed(v, ids):
    """Pairs of printed parts that share a steel part, with these steel parts: the screw holds them together near it."""
    touch = {}
    for a, b in near_pairs(v, 0.3):
        for x, y in ((a, b), (b, a)):
            m = v.parts[x].material
            if m and m.key == "steel" and y in ids and v.parts[y].field(v.parts[x].samples(1500)[0]).min() < 0.3:
                touch.setdefault(x, set()).add(y)
    out = {}
    for x, ks in touch.items():
        for a, b in combinations(sorted(ks), 2):
            out.setdefault(frozenset((a, b)), []).append(v.parts[x].field)
    return out


def holds(v, load, ids, rep):
    """Where the scene is held: declared supports, or the table and the pads on it. A text says why the supports cannot be used."""
    asked = supports(v, load)
    if asked:
        wrong = next(filter(None, (misses(v, s, "support") for s in asked)), None)
        if wrong:
            return wrong
        given = [s for s in asked if s["part"] in ids]
        if not given:
            return f"the declared supports hold {', '.join(sorted({s['part'] for s in asked}))}, and the load goes through {', '.join(ids)}, which nothing joins to them"
        return [("point", s["part"], np.asarray(s["at"], float), float(s.get("radius", 5))) for s in given]
    z0 = min(p.mesh.bounds[0, 2] for p in v.parts.values())
    out = []
    pads = [k for k, p in v.parts.items() if (p.context or p.material and p.material.rigid) and p.good and p.mesh.bounds[0, 2] < z0 + 0.5]
    for k in ids:
        if v.parts[k].mesh.bounds[0, 2] < z0 + 0.5:
            out.append(("floor", k, z0, 0))
        out += [("pad", k, q, 0) for q in pads]
    rep.assume("No supports are declared: the table" + (" and the pads on it" if pads else "") + " hold the parts, without slip.")
    return out


def grip(b, origin, d):
    """The outer half of a part, seen from its joint: surface nodes with their area."""
    a, x = b.mesh.node_area(), (b.mesh.P - origin) @ d
    k = np.flatnonzero((a > 0) & (x > 0.5 * x.max()))
    return k, a[k]


def scene(v, ids, h, load, held, e="nominal", up=None, infill=None, bond=False):
    """Solves one load. Loads on the same parts with the same hold share one scene, so only the first pays for the factors."""
    key = repr([(k, h[k]) for k in ids]) + repr([[np.round(x, 6).tolist() if isinstance(x, np.ndarray) else x for x in q] for q in held]) + repr((e, up and {k: np.asarray(x).tolist() for k, x in up.items()}, infill, bond))
    kept = v.__dict__.setdefault("_scene", {})
    if key not in kept:
        for old in kept.values():
            old and old[0].free()
        kept.clear()
        kept[key] = held_scene(v, ids, h, held, e, up, infill, bond)
    if not kept[key]:
        return None
    S, by = kept[key]
    S.guides, S.hands = [], []
    b = by[load["part"]]
    q, w = grip(b, *load["grip"][1:]) if "grip" in load else b.near(np.asarray(load["at"], float), float(load.get("radius", 5)))
    f = S.load(b, q, w, np.asarray(load["force_n"], float))
    into = float(w[S.fixed[S.start[b] + 3 * q]].sum() / w.sum())
    if "grip" in load:
        S.guide(b, q, load["force_n"])
    u, info = S.solve(f)
    mid = (w @ b.mesh.P[q]) / w.sum()
    info["patch"] = {"middle": mid, "radius_mm": float(np.linalg.norm(b.mesh.P[q] - mid, axis=1).max()), "area_mm2": float(w.sum()), "share_into_support": into}
    return S, by, u, info, (b, q)


def held_scene(v, ids, h, held, e, up, infill, bond):
    ties = screwed(v, ids)
    if bond:
        ties |= {frozenset((a, b)): True for a, b in combinations(ids, 2) if v.parts[a].material_name != v.parts[b].material_name}
    bodies = [Body(v.parts[k], *h[k], e, None if up is None else up.get(k), infill) for k in ids]
    by = {b.part.id: b for b in bodies}
    S = Scene(bodies, ties=ties)
    n, stands = 0, []
    for kind, k, a, r in held:
        b = by[k]
        if kind == "table":
            S.pairs.append(Table(b, a))
            continue
        area = b.mesh.node_area()
        P = b.mesh.P
        if kind == "floor":
            q = np.flatnonzero((area > 0) & (P[:, 2] < a + 0.1 + 0.05 * b.h))
        elif kind == "pad":
            s = np.flatnonzero(area > 0)
            q = s[v.parts[a].field(P[s]) < 0.15]
        elif kind == "grip":
            q, _ = grip(b, a, -r)
        else:
            q, _ = b.near(a, r)
        if len(q):
            S.hold(b, q)
            n += len(q)
            if kind in ("floor", "pad"):
                stands.append(P[q, :2])
    if stands:
        p = np.vstack(stands)
        if np.ptp((p - p.mean(0)) @ np.linalg.svd(p - p.mean(0), full_matrices=False)[2][-1]) < 1:  # on one edge or one point it falls over
            return None
    return (S, by) if n else None


def own_bend(P, U):
    """Movement of the nodes without the part's own shift and small turn."""
    c = P - P.mean(0)
    R = np.zeros((len(P), 3, 6))
    R[:, :, :3] = np.eye(3)
    R[:, 0, 4], R[:, 0, 5], R[:, 1, 3], R[:, 1, 5], R[:, 2, 3], R[:, 2, 4] = c[:, 2], -c[:, 1], -c[:, 2], c[:, 0], c[:, 1], -c[:, 0]
    R = R.reshape(-1, 6)
    return U - (R @ np.linalg.lstsq(R, U.ravel(), rcond=None)[0]).reshape(-1, 3)


def judge(S, by, u, loaded):
    """Per part: the most used place, away from holds, from the point of the push and from the spots where parts press on each other."""
    out = {}
    for k, b in by.items():
        U = S.of(b, u)
        s = fe.stress(b.mesh, b.C, U)
        s = b.nodal(s * np.maximum(b.weak, 1e-6)[..., None])
        m, near = b.part.material, min(b.h, b.part.wall)
        P = b.mesh.P[: b.mesh.corners]
        fixed = S.fixed[S.start[b] : S.start[b] + 3 * b.mesh.corners : 3]
        skip = fixed.copy()
        if fixed.any():
            from scipy.spatial import cKDTree

            skip |= cKDTree(P[fixed]).query(P)[0] < 1.2 * near
        if loaded[0] is b:
            q = b.mesh.P[loaded[1]]
            from scipy.spatial import cKDTree

            skip |= cKDTree(q).query(P)[0] < 0.6 * near
        if len(S.pressed):
            from scipy.spatial import cKDTree

            skip |= cKDTree(S.pressed).query(P)[0] < 0.8 * near
        if skip.all():
            skip[:] = False
        along, across, mises, pull = index(s, b.up, m.s_xy[1], (m.s_z or m.s_xy)[1])
        share = np.where(skip, 0, np.maximum(along, across))
        i = int(share.argmax())
        lo = max(index(s[i], b.up, m.s_xy[0], (m.s_z or m.s_xy)[0])[:2])
        hi = max(index(s[i], b.up, m.s_xy[2], (m.s_z or m.s_xy)[2])[:2])
        move = np.linalg.norm(U.reshape(-1, 3), axis=1)
        own = np.linalg.norm(own_bend(b.mesh.P, U.reshape(-1, 3)), axis=1)
        out[k] = {
            "share": float(share[i]), "slides": bool(across[i] > along[i] and pull[i] < 0.5 * across[i] * (m.s_z or m.s_xy)[1]), "factor": [1 / max(x, 1e-9) for x in (lo, share[i], hi)], "at": P[i], "kind": "along layers" if across[i] <= along[i] else "across layers",
            "stress_mpa": float(mises[i]), "pull_across_mpa": float(pull[i]), "strain_pct": float(100 * mises[i] / b.E), "move_mm": float(move.max()), "bend_mm": float(own.max()) if len(by) > 1 and not fixed.any() else float(move.max()),
            "nodes": P, "shares": share, "s": s, "skip": skip, "move": U.reshape(-1, 3)[: b.mesh.corners], "h": b.h, "volume_error": b.volume_error,
        }
    return out


def directions():
    k = np.arange(46) + 0.5
    phi, t = np.arccos(1 - k / 46), np.pi * (1 + 5**0.5) * k
    return np.vstack([np.eye(3), np.c_[np.cos(t) * np.sin(phi), np.sin(t) * np.sin(phi), np.cos(phi)]])


def turns(r, part):
    """Safety factor for other print directions, from the same stress field. The stiffness changes little with direction."""
    m, D = part.material, directions()
    k = np.flatnonzero(~r["skip"])
    k = k[np.argsort(-np.abs(tensor(r["s"][k])).max((1, 2)))[:4000]]
    f = np.array([1 / max(np.maximum(*index(r["s"][k], d, m.s_xy[1], (m.s_z or m.s_xy)[1])[:2]).max(), 1e-9) for d in D])
    now = 1 / max(np.maximum(*index(r["s"][k], part.up, m.s_xy[1], (m.s_z or m.s_xy)[1])[:2]).max(), 1e-9)
    return {"best_up": D[f.argmax()], "best": f.max(), "worst_up": D[f.argmin()], "worst": f.min(), "now": now}


def default_loads(v, rep, full=False, left=None):
    """Without declared loads: a firm hand. The size of each load is an assumption and is reported."""
    left = [] if left is None else left
    spoiled = {n for n, *_ in v.faults}
    joints = [j for j in v.assembly.get("joints", []) if j.get("type") in MOVES and not apart(j) and j["id"] not in spoiled and all(v.parts[j[k]].good and j[k] in v.printed for k in ("parent", "child"))]  # a part that comes off by hand carries no pull
    out = []
    if joints:
        some = joints if full else joints[:: max(1, len(joints) // 3)][:3]
        left[:] = [f"no pull on {j['id']} in the quick set, use --full" for j in joints if j not in some]
        for j in some:
            c, o = v.parts[j["child"]].mesh, np.asarray(j.get("origin") or [0, 0, 0], float)
            ax = np.asarray(j.get("axis") or [0, 0, 1], float)
            ax /= np.linalg.norm(ax)
            # The hand pulls along the chain, square to the axis, and also half up and half down along it. The height of the
            # origin or of the middle of the part must not choose the direction.
            d = c.center_mass - o
            flat = d - (d @ ax) * ax if j["type"] == "revolute" else d
            if np.linalg.norm(flat) < 0.05 * np.linalg.norm(c.extents):
                flat = np.cross(ax, [1, 0, 0] if abs(ax[0]) < 0.9 else [0, 1, 0])
            d = flat / np.linalg.norm(flat)
            far = c.triangles_center[(c.triangles_center @ d).argmax()]
            for way, e in (("straight", d), ("half along the axis", d + ax), ("half against the axis", d - ax)):
                e = e / np.linalg.norm(e)
                out.append({"id": f"{j['id']}, {way}", "group": j["id"], "part": j["child"], "at": far, "force_n": 30 * e, "why": f"30 N pull on {j['id']}, {way}", "only": [j["parent"], j["child"]], "grip": (j["parent"], o, d)})
        rep.assume(f"No loads are declared: {', '.join(j['id'] for j in some)} pulled apart with 30 N, straight and at 45 degrees to both sides along the axis. A hand holds the outer half of both parts.")
    else:
        parts = [p for p in v.printed.values() if p.good]
        if parts:
            p = max(parts, key=lambda p: p.mesh.bounds[1, 2])
            top = p.mesh.triangles_center[p.mesh.triangles_center[:, 2].argmax()]
            out += [{"id": "down", "part": p.id, "at": top, "force_n": [0, 0, -20.0], "why": "20 N down on the top"}, {"id": "side", "part": p.id, "at": top, "force_n": [10.0, 0, 0], "why": "10 N sideways at the top"}]
            rep.assume("No loads are declared: 20 N down and 10 N sideways act on the highest point.")
    return out


def run(v, rep, full=False):
    left = []
    loads = [{k: x[k] for k in ("id", "part", "at", "force_n", "radius", "why") if k in x} for x in v.assembly.get("loads", [])] or default_loads(v, rep, full, left)
    if all(p.infill == 0.15 for p in v.printed.values()):
        rep.assume("Infill is taken as 15% gyroid with 3 walls and 4 layers of roof and floor, unless a part gives `infill`.")
    statics(v, rep, loads, full, left)
    snaps(v, rep, full)
    if full:
        rep.say("strength: falls")
        drop(v, rep)
    rep.print_only += ["How well layers fuse on this printer with this filament (upright test bar).", "Friction and wear of the real surfaces, so the true snap force and the 50th snap.", "Creep: a part under a steady load for weeks bends more. These numbers are for a short load.", "The bond between PETG and TPU. It is taken as zero."]
    if any(p.material and p.material.soft for p in v.printed.values()):
        rep.print_only.append("The stiffness of this TPU: data sheets differ by more than 100 times between grades.")


def prepare(v, rep, load, full):
    """The parts that carry a load and what holds them. Or the reason why the load cannot be tested."""
    name = called(load)
    wrong = None if "grip" in load else misses(v, load)
    if wrong:
        return None, wrong
    part = v.parts[load["part"]]
    if part.context or not part.material or part.material.rigid:
        # A device passes its load on to the printed part that carries it.
        near, clear = carriers(v, load["part"])
        if not near:
            return None, f"no printed part touches {load['part']}" + (f". The nearest one is {clear[1]}, {clear[0]:.1f} mm away" if clear else "") + ". Put the load on the printed part that carries it, or model what lies between them"
        at = np.asarray(load["at"], float)
        k = min(near, key=lambda k: abs(v.parts[k].field(at[None])[0]))
        load = {**load, "part": k, "at": v.parts[k].field.closest(at[None])[0][0]}
        rep.assume(f"The load on {part.id} acts on the nearest place of {k}.")
    ids = load.get("only") or linked(v, load["part"])
    if not ids:
        return None, "no material values or no closed mesh"
    held = [("grip", *load["grip"])] if "grip" in load else holds(v, load, ids, rep)
    if isinstance(held, str):
        return None, held
    ids = carrying(v, ids, load, held)
    most = 8 if full else 3
    if len(ids) > most:
        rep.assume(f"{name}: only the {most} parts nearest to the load bend: {', '.join(ids[:most])}. The rest is left out.")
        lost = sorted({h[1] for h in held} - set(ids[:most]))
        ids = ids[:most]
        if not any(h[1] in ids for h in held):
            return None, f"the supports are on {', '.join(lost)}, too many parts away from the load: use --full or declare a nearer support"
    return (load, ids, [h for h in held if h[1] in ids]), None


def solved(v, ids, load, held, nodes, scale, fits=()):
    """`fits`: parts whose small notches the lattice filled in. They take the mesher that follows the surface."""
    h = sizes([v.parts[k] for k in ids], nodes, scale)
    for k in fits:
        h[k] = (float(1.3 * min(h[k][0], v.parts[k].wall)), False)
    got = scene(v, ids, h, load, held)
    z = table(v, load)
    if got and z is not None and sinks(got[0], got[2], z) > 0.1 and np.linalg.norm(got[2].reshape(-1, 3), axis=1).max() < away(v, ids):  # it comes down to the table, so the table must be there to carry it
        got = scene(v, ids, h, load, [*held, *(("table", k, z, 0) for k in ids)])
        got[3]["on_table"] = True
    return got and (got, judge(got[0], got[1], got[2], got[4]))


def smoothed(by, r):
    """Parts where the mesh filled a notch in a place that carries stress: up to 3 times that stress may stand there."""
    out, top = {}, max(x["share"] for x in r.values())
    for k, b in by.items():
        p, _, _ = b.part.samples(8000)
        p = p[b.filled(p)]
        if len(p) < 10:
            continue
        from scipy.spatial import cKDTree

        x = r[k]
        d, i = cKDTree(x["nodes"]).query(p)
        s = np.where(x["skip"][i], 0, x["shares"][i])
        if (3 * s > top).sum() >= 10:
            out[k] = {"at": p[s.argmax()], "points": int((3 * s > top).sum())}
    return out


def table(v, load):
    """Height of the table, when the load is carried by it."""
    return None if "grip" in load or supports(v, load) else min(p.mesh.bounds[0, 2] for p in v.parts.values())


def away(v, ids):
    """A part that moves this far is not held: it left its place."""
    return 0.3 * min(np.linalg.norm(v.parts[k].mesh.extents) for k in ids)


def sinks(S, u, z):
    """How far a scene bends below the table."""
    return z - min(float((b.mesh.P[:, 2] + S.of(b, u).reshape(-1, 3)[:, 2]).min()) for b in S.bodies)


def least(run):
    return min(x["factor"][1] for x in run[1].values())


def statics(v, rep, loads, full, left=()):
    rows, worst, shown, todo = [], None, {}, []
    fly = lambda run, ids: max(x["move_mm"] for x in run[1].values()) > away(v, ids)
    for i, load in enumerate(loads):
        rep.say(f"strength: load {i + 1} of {len(loads)}, {called(load)}")
        ready, why = prepare(v, rep, load, full)
        first = ready and solved(v, ready[1], ready[0], ready[2], NODES[full], 1.45)
        into = first[0][3]["patch"]["share_into_support"] if first else 0
        if into > 0.1:
            first, why = None, f"{into:.0%} of the force goes straight into the support, so it says nothing about the part. Move the load or the support"
        if first:
            todo.append((called(load), *ready, [first]))
        else:
            rows.append({"id": load["id"], "load": called(load), "status": "unknown", "reason": "missing", "why": why or "nothing holds these parts, or they stand on one edge: declare supports"})
    # The default pulls on one joint are one test in several directions: only the worst goes on, the others stay in its row.
    # A declared load has no `group`, so it always keeps its own row.
    ways = {}
    for n, job in enumerate(todo):
        ways.setdefault(job[1].get("group", n), []).append(job)
    todo, others = [], {}
    for jobs in ways.values():
        jobs.sort(key=lambda j: (fly(j[4][0], j[2]), least(j[4][0])))
        todo.append(jobs[0])
        others[jobs[0][1]["id"]] = [{"load": j[0], "force_n": j[1]["force_n"], "factor_low_mid_high": None if fly(j[4][0], j[2]) else min((x["factor"] for x in j[4][0][1].values()), key=lambda x: x[1])} for j in jobs] if len(jobs) > 1 else None
    # Two element sizes: the change between them belongs to the result. The quick set does it for the worst load only.
    # A part that slides away has no stress to refine.
    for job in [j for j in todo if max(x["share"] for x in j[4][0][1].values()) < 1e-6]:
        todo.remove(job)
        rows.append({"id": job[1]["id"], "load": job[0], "status": "unknown", "reason": "missing", "why": "no stress reaches the part between the load and the support: check both places"})
    fixed = [j for j in todo if not fly(j[4][0], j[2])]
    low = lambda j: min(x["factor"][0] for x in j[4][0][1].values())
    near = [j for j in fixed if ENOUGH <= low(j) < 2 * ENOUGH]  # a finer mesh has nearly halved a factor: a narrow pass must prove itself
    first = sorted(fixed, key=lambda j: least(j[4][0]))[:1]
    for job in fixed if full else first + [j for j in near if j not in first]:
        rep.say(f"strength: finer mesh for {job[0]}")
        (_, by, *_), r = job[4][0]
        lost = smoothed(by, r)
        job[4].append(solved(v, job[2], job[1], job[3], NODES[full], 1.0, lost))
    for name, load, ids, held, runs in todo:
        (S, by, u, info, loaded), r = runs[-1]
        k = min(r, key=lambda k: r[k]["factor"][1])
        w, coarse = r[k], runs[0][1][k]
        bend = max(x["bend_mm"] for x in r.values())
        bend0 = max(x["bend_mm"] for x in runs[0][1].values())
        two, loose = len(runs) > 1, fly(runs[-1], ids)
        lost = {} if loose else smoothed(by, r)
        change = w["share"] / max(coarse["share"], 1e-9) - 1 if two else None
        kind = w["kind"] + (", which slide over each other" if w["slides"] else ", which pull apart" if w["kind"] == "across layers" else "")
        row = {"id": load["id"], "load": name, "force_n": load["force_n"], "part": k, "factor_low_mid_high": w["factor"], "at": w["at"], "kind": kind, "stress_mpa": w["stress_mpa"], "strain_pct": w["strain_pct"], "bend_mm": bend, "acts_on": info["patch"], "directions": others.get(load["id"]),
               "mesh": {"sizes_mm": [coarse["h"], w["h"]] if two else [w["h"]], "stress_change": change, "bend_change": bend / max(bend0, 1e-9) - 1 if two else None, "volume_error": w["volume_error"], "sharp_corner": bool(change > 0.15) if two else None, "filled_notches": lost or None},
               "parts": {a: {"factor": x["factor"][1], "bend_mm": x["bend_mm"], "move_mm": x["move_mm"], "at": x["at"]} for a, x in r.items()}, "contact": info["contacts"], "contact_settled": info["settled"], "print_direction": turns(w, v.parts[k])}
        if loose:
            for x in ("factor_low_mid_high", "bend_mm", "stress_mpa", "strain_pct", "kind", "print_direction"):  # numbers of a part that flies away mean nothing
                row.pop(x)
            row["status"], row["reason"], row["why"] = "unknown", "missing", "a part is not held: it slides or swings free. Declare supports or a mate."
        else:
            row["status"] = "fail" if w["factor"][0] < 1 else "warn" if w["factor"][0] < ENOUGH or w["strain_pct"] > 10 else "pass"
        if not two and not loose:
            row["note"] = "Coarse mesh only. A finer one gave up to 1.8 times less on such joints: use --full for the number."
        if lost and w["factor"][0] >= 3 * ENOUGH:  # even three times the stress would leave enough
            row["note"] = "The elements fill a small notch in a loaded place. Up to 3 times the stress may stand there, and that still leaves enough."
            lost = {}
        if (not info["settled"] or lost) and row["status"] == "pass":
            row["status"] = "warn"
            row["why"] = "the elements fill a small notch in a loaded place, so the stress there may be up to 3 times higher" if lost else "the contact between the parts did not settle"
        guessed = [a for a in ids if not v.parts[a].up_known and v.parts[a].material.s_z]
        row["print_up"] = {a: {"up": v.parts[a].up, "declared": v.parts[a].up_known} for a in ids}
        if guessed and not loose:
            text = f"`print_up` is not declared for {', '.join(guessed)}: the direction of the layers is a guess, and it decides the strength"
            if row["status"] == "pass":
                row["status"], row["reason"], row["why"] = "unknown", "missing", text
            else:
                row["note"] = " ".join(filter(None, (row.get("note"), text + ".")))
        if info.get("on_table"):
            row["on_table_n"] = sum(c["push_n"] for c in info["contacts"] if c["b"] == "table")
            row["note"] = " ".join(filter(None, (row.get("note"), f"It bends down to the table, which then carries {row['on_table_n']:.0f} N of the load.")))
        row["_"] = None if loose else (ids, load, [*held, *(("table", a, table(v, load), 0) for a in ids if info.get("on_table"))], k, w)
        rows.append(row)
        if loose:
            continue
        for a, x in r.items():
            if a not in shown or shown[a][0] < x["share"]:
                shown[a] = (x["share"], x, name)
        if worst is None or w["factor"][0] < worst["factor_low_mid_high"][0]:
            worst = row
        if row["status"] in ("fail", "warn"):
            d = row["print_direction"]
            what, at = f"safety factor {w['factor'][0]:.1f} to {w['factor'][2]:.1f} under '{name}', {kind}", w["at"]
            if "why" in row:
                what, at = f"{row['why']} ({what})", next(iter(lost.values()))["at"] if lost else at
                tip = "Run --full, or round the notch at this place, and check it again."
            elif d["best"] > 1.25 * d["now"]:
                tip = f"Print it with {np.round(d['best_up'], 2).tolist()} up: factor {d['best']:.1f} in place of {d['now']:.1f}. See first if it can be printed that way."
            else:
                tip = f"Make the section {max(1.1, (ENOUGH / w['factor'][0]) ** 0.5):.1f} times thicker here" + (" and round the corner by 1 mm or more." if row["mesh"]["sharp_corner"] else ".")
            rep.problem(70 if row["status"] == "fail" else 45, "strength.load", k, what, tip, at, ENOUGH - w["factor"][0])
    more = {id(r): r.pop("_", None) for r in rows}
    given = {x["id"] for x in loads if "group" not in x}
    rows += [{"id": k, "load": k, "status": "unknown", "reason": "stopped", "why": "this load has no result"} for k in sorted(given - {r["id"] for r in rows})]
    rows.sort(key=lambda r: (-RANK[r["status"]], r.get("factor_low_mid_high", [np.inf])[0]))  # worst first
    if full and worst is not None:  # these answers cost many solutions, so only for the load that comes closest to the limit
        ids, load, held, k, w = more[id(worst)]
        rep.say(f"strength: other directions, infill and material for {worst['load']}")
        worst.update(extras(v, ids, sizes([v.parts[a] for a in ids], NODES[False], 1.45), load, held, k, w))
    for a, (_, x, name) in shown.items():
        q = np.flatnonzero(~x["skip"])
        rep.points("strength.use", "Share of the strength in use", x["nodes"][q], x["shares"][q], f"of 1, {name}", 0, max(0.2, float(x["shares"].max())), a, 2500)
        top = np.argsort(-np.linalg.norm(x["move"], axis=1))[:: max(1, len(x["move"]) // 500)]
        rep.layers.append({"id": "strength.bend", "kind": "vectors", "title": "Bend", "part": a, "unit": "mm", "points": np.round(x["nodes"][top], 2).ravel().tolist(), "vectors": np.round(x["move"][top], 4).ravel().tolist()})
    state = max((r["status"] for r in rows), key=["pass", "unknown", "warn", "fail"].index, default="unknown")
    assumed = not v.assembly.get("loads")
    if state == "pass" and assumed:
        state = "unknown"  # it holds a load that nobody asked for
    reason = None if state != "unknown" else next((r["reason"] for r in rows if r.get("reason")), "missing" if v.printed else "does_not_apply")
    rep.check("strength.load", state, worst and worst["factor_low_mid_high"][0], ENOUGH, "safety factor",
              "Finite elements (quadratic tetrahedra), one-sided contact between parts, walls solid and infill as a softer solid. Strength along and across the layers from printed test bars. The value uses the lowest source.",
              "Printed bars with 15% infill bent 1.6 to 2 times more than this model says. Short load, small bends, no friction between parts. Places under the push and at the holds are left out. A sharp inner corner has no final stress: see `sharp_corner`. No test of this filament for layers that slide over each other was found: their strength is taken as the pull strength across layers over the root of 3." + (" The loads are assumed, so a good factor is no pass." if assumed else ""), reason=reason, assumed_loads=assumed, not_tested=list(left), loads=rows)


def extras(v, ids, h, load, held, k, w):
    """Full set: solve again for the real best and worst direction, other infill, a perfect bond, soft and hard material, large bends."""
    out, part = {}, v.parts[k]
    factor = lambda g: judge(g[0], g[1], g[2], g[4])[k]["factor"][1]
    bend = lambda g: float(max(x["bend_mm"] for x in judge(g[0], g[1], g[2], g[4]).values()))
    t = turns(w, part)
    base = scene(v, ids, h, load, held)
    tried = [{"up": part.up, "factor": factor(base)}] + [{"up": t[n], "factor": factor(scene(v, ids, h, load, held, up={k: t[n]}))} for n in ("best_up", "worst_up")]
    tried.sort(key=lambda x: x["factor"])  # the guess that chose these directions can be wrong in its order
    out["solved_directions"] = {"now": factor(base), "best": tried[-1], "worst": tried[0]}
    out["infill"] = {f"{int(100 * x)}%": factor(scene(v, ids, h, load, held, infill=x)) for x in (0.1, 0.4, 1.0)}
    out["bend_low_high_mm"] = [bend(scene(v, ids, h, load, held, e=e)) for e in ("high", "low")]
    if len({v.parts[a].material_name for a in ids}) > 1:
        out["bond"] = {"none": factor(base), "perfect": factor(scene(v, ids, h, load, held, bond=True)), "note": "A bond between two materials is taken as none. `perfect` shows how much the answer depends on it."}
    if part.material.soft and w["strain_pct"] > 3 and len(ids) == 1:
        S, by, u, _, _ = base
        b = by[k]
        q, a = b.near(np.asarray(load["at"], float), float(load.get("radius", 5)))
        x, _ = large(b, S.fixed, S.load(b, q, a, np.asarray(load["force_n"], float)))
        if x is not None:
            out["large_bend_mm"] = {"linear": float(np.linalg.norm(u.reshape(-1, 3), axis=1).max()), "neo_hookean": float(np.linalg.norm(x.reshape(-1, 3), axis=1).max())}
    return out


def escape_gap(v, a, b):
    """The partner of a snap is the part that holds it: the one with the most press on its way out."""
    return -escape(v, frozenset([a]), frozenset([b]), 0)[0]


def snaps(v, rep, full):
    """Press fits and snaps: the declared mates, and the parts that only come off with some press."""
    todo = []
    mates = [m for m in v.assembly.get("mates", []) if m.get("a") in v.parts and m.get("b") in v.parts]
    for m in mates:
        if (m.get("allowed_overlap_mm") or 0) > 0:
            todo.append((m["a"], m["b"], m.get("insert"), m.get("travel_mm")))
    overlaps = {frozenset((r["a"], r["b"])): r for c in rep.checks if c["name"] == "fit.overlap" for r in c["detail"].get("pairs", [])}
    named = {frozenset(t[:2]) for t in todo}
    todo += [(r["a"], r["b"], None, None) for k, r in overlaps.items() if r.get("kind") == "press fit?" and k not in named]
    if not todo and not mates:
        order = next((c["detail"].get("take_apart", []) for c in rep.checks if c["name"] == "fit.assembly"), [])
        for o in order:
            if 0.05 < o["press_mm"] <= 0.35 and len(o["parts"]) == 1:
                a = o["parts"][0]
                near = o.get("from") or [x if y == a else y for x, y in near_pairs(v, 0.3) if a in (x, y)]
                near = [k for k in near if k in v.printed]
                if near:
                    todo.append((a, min(near, key=lambda k: escape_gap(v, a, k)), None, None))
        if todo:
            rep.assume("Snaps are not declared. Parts that need a press to come off are tested as snaps: " + ", ".join(f"{a} on {b}" for a, b, _, _ in todo) + ".")
    if not todo:
        return rep.check("strength.snap", "unknown", method="No press fit is declared and none was found.", reason="does_not_apply")
    todo, twins = alike(v, todo, overlaps)
    rows, few = [], None if full else 2
    left = [f"{a} / {b}: only {few} pairs are tested in the quick set, use --full" for a, b, *_ in todo[few:]] if few else []
    for a, b, d, travel in todo[:few]:
        A, B = v.parts[a], v.parts[b]
        if not (A.good and B.good and A.material and B.material):
            left.append(f"{a} / {b}: a mesh is open or a material is not known")
            continue
        if A.material.rigid and B.material.rigid:
            left.append(f"{a} / {b}: neither part bends, so a press needs a force that this check cannot give")
            continue
        pieces = [A.solid.decompose(), B.solid.decompose()]
        if len(pieces[0]) == 1 < len(pieces[1]):  # the part that comes in pieces is the one that you push in
            a, b, A, B, d, pieces = b, a, B, A, None if d is None else -np.asarray(d, float), pieces[::-1]
        A, B = (replace(p, material=p.material.stretched()) for p in (A, B))
        n = len(pieces[0])
        if not full and n > 4:
            left.append(f"{a} / {b}: {n - 4} of {n} pieces, use --full")
        for i, piece in enumerate(pieces[0][: None if full else 4]):
            rep.say(f"strength: press of {a} in {b}, piece {i + 1} of {n}")
            row = {"a": a, "b": b, "piece": f"{i + 1} of {n}"} if n > 1 else {"a": a, "b": b}
            real = overlaps.get(frozenset((a, b)), {}).get("press_low_high_mm")
            rows.append(row | press(replace(A, mesh=closed(piece)) if n > 1 else A, B, d, travel, full, real) | {"also": twins.get(frozenset((a, b)))})
    ok = [r for r in rows if "pull_out" in r]
    left += [f"{r['a']} / {r['b']}: the force still changes by {r['push_in']['still_changes']:.0%} between two rounds, so it is not reliable" for r in ok if max(r[w]["still_changes"] for w in ("push_in", "pull_out")) > 0.2]
    for r in ok:
        who, at = f"{r['a']} / {r['b']}" + (f", piece {r['piece']}" if "piece" in r else ""), r["at"]
        if r["strength_used_tightest"] > 1:
            rep.problem(65 if r["strength_used"] > 1 else 45, "strength.snap", who, f"the snap may use {r['strength_used']:.0%} of the strength" + (f", {r['strength_used_tightest']:.0%} in a tight print" if r["strength_used_tightest"] > 1.05 * r["strength_used"] else ""), "Make the springy arm longer or thinner, or lower the ridge.", at, r["strength_used_tightest"] - 1)
        p = r["push_in"]
        if p["high"] is None or p["high"] > THUMB:
            lock = "no steady force found, friction may lock it"
            low, mid, top = (lock if p[w] is None else f"{p[w]:.0f} N" for w in ("low", "nominal", "high"))
            rep.problem(50 if p["nominal"] is None or p["nominal"] > THUMB else 30, "strength.snap", who, f"risk of a hard push: {low} at low friction, {mid} at middle friction, {top} at high friction. A thumb gives about {THUMB} N", "Lower the ridge or give it a flatter ramp, or plan for a clamp. Only a printed sample gives the force.", at)
    top = max(ok, key=lambda r: r["strength_used"], default=None)
    risk = [r for r in ok if r["strength_used_tightest"] > 1 or r["push_in"]["high"] is None or r["push_in"]["high"] > THUMB]
    rep.check("strength.snap", "warn" if risk else "unknown" if not top or left else "pass", top and 100 * top["strength_used"], 100, "% of what it can bear",
              "Both parts bend. Contact with friction, step by step along the way out and in. Pieces of one part go in one at a time. low to high spans friction and stiffness.", "Linear material, held far from the snap. Against 16 printed hooks the push-in force was 0.5 to 1.1 times the measured one, the pull-out force 0.5 to 2.6 times. Those hooks were ABS, so for TPU the force is a risk, not a measurement. Use pull-out only to rank designs. The peak stress beside a contact grows with a finer mesh, so this check warns and never fails.", reason=None if risk or top and not left else "missing" if left else "unsure", not_tested=left, snaps=rows)


def alike(v, todo, overlaps):
    """Eight equal buttons need one test. Two pairs are equal when the smaller parts have the same size, material and press."""
    first, left, twins = {}, [], {}
    for t in todo:
        p = min((v.parts[k] for k in t[:2]), key=lambda p: p.mesh.volume)
        other = t[1] if p.id == t[0] else t[0]
        key = (other, p.material_name, round(p.mesh.volume, 2), round(p.mesh.area, 2), *np.round(np.sort(p.mesh.principal_inertia_components), 1), round(overlaps.get(frozenset(t[:2]), {}).get("overlap_depth_mm", 0), 2), t[3])
        if key in first:
            twins.setdefault(first[key], []).append(p.id)
        else:
            first[key] = frozenset(t[:2])
            left.append(t)
    return left, twins


def aims(A, B, d, angle=5):
    """Ways within some degrees of d with about the same press. A hand never pushes along one exact line."""
    m, s = Mover(Two(A, B), [A.id], [B.id], 30000), np.arange(0.2, 6, 0.4)[:, None]
    a = np.cross(d, [1, 0, 0] if abs(d[0]) < 0.9 else [0, 1, 0])
    a /= np.linalg.norm(a)
    ways = [d + np.tan(np.radians(angle)) * (x * a + y * np.cross(d, a)) for x, y in ((1, 0), (-1, 0), (0, 1), (0, -1))]
    ways = [w / np.linalg.norm(w) for w in ways]
    most = m.depth(s * d).max() + 0.03
    return [w for w in ways if m.depth(s * w, most).max() <= most]


def press(A, B, d, travel, full, real=None):
    """One piece on its way out and in. `real` is the press of real prints, from the fit check."""
    _, path = escape(Two(A, B), frozenset([A.id]), frozenset([B.id]), 0)
    if not np.linalg.norm(path[-1]) > 0:
        return {"press_mm": 0.0, "note": "the two parts do not meet"}
    given = d is not None
    d = np.asarray(d, float) if given else path[-1]
    d = d / np.linalg.norm(d)
    length = travel or min(12.0, float(np.linalg.norm(path[-1])))
    h = sizes([p for p in (A, B) if not p.material.rigid], 16000 if full else 8000)
    got, _, _ = sn.snap(A, B, d, length, h, steps=int(np.clip(length / 0.12, 20, 100 if full else 50)), ways=() if given else aims(A, B, d), most=900 if full else 400)
    if not got["pull_out"]:
        return {"press_mm": got["press_mm"], "note": "nothing holds this pair along the way out"}
    keep = {w: {k: got[w][k] for k in ("low", "nominal", "high", "curve", "stress", "still_changes") if k in got[w]} for w in ("push_in", "pull_out")}
    share = max((x["share_low_mid_high_strength"][1] for w in keep.values() for x in w.get("stress", {}).values()), default=0)
    more = max(1.0, real[1] / got["press_mm"]) if real else 1.0  # a tighter print: force and strain grow with the press
    for w in keep.values():
        w["high"] *= more
    locks = [w for w in keep if not np.isfinite(keep[w]["high"]) or keep[w]["high"] > 5 * more * keep[w]["nominal"]]
    for w in locks:  # friction holds more than the push brings: the force grows without end, so the number means nothing
        keep[w]["high"] = None
        keep[w]["nominal"] = keep[w]["nominal"] if np.isfinite(keep[w]["nominal"]) else None
        keep[w]["low"] = keep[w]["low"] if np.isfinite(keep[w]["low"]) else None
    note = "Soft part: stiffness at 20% stretch, from moulded rubber of close hardness." if any(p.material.secant for p in (A, B)) else None
    d, aim = got["way"], got["by_way"]
    return {"way_out": d, "push_by_aim_n": [float(aim[0]), float(aim[-1]) if np.isfinite(aim[-1]) else None] if aim else None, "note": note, "at": A.mesh.bounds.mean(0), "press_mm": got["press_mm"], "cell_mm": [x[0] for x in h.values()], "friction": got["friction"], "locks_with_high_friction": locks, "travel_mm": got["travel_mm"], **keep, "strength_used": share, "real_press_mm": real, "strength_used_tightest": share * more}


def drop(v, rep, height=1000.0):
    """A rough rank: which printed part breaks first in a 1 m fall. The part flies free: its own mass pushes against the floor's hit."""
    rows = []
    for k, p in v.printed.items():
        if not (p.good and p.material and p.material.e_xy):
            continue
        b = Body(p, *sizes([p], 14000)[k])
        M, q = b.mesh, b.mesh.P
        far = p.mesh.vertices[np.linalg.norm(p.mesh.vertices - p.mesh.center_mass, axis=1).argmax()]
        own = max(b.pieces(), key=lambda i: -np.linalg.norm(q[i] - far, axis=1).min())
        kg = np.zeros(M.nodes)  # exact for forces that change along a line
        np.add.at(kg, M.T[:, :4], -M.vol[:, None] / 20)
        np.add.at(kg, M.T[:, 4:], M.vol[:, None] / 5)
        kg = np.where(np.isin(np.arange(M.nodes), own), kg, 0) * p.material.density * 1e-6 * 0.5  # about half of a print is plastic
        mid = (kg @ q) / kg.sum()
        r = q - mid
        turn = np.stack([np.cross(np.eye(3)[i], r) for i in range(3)], 2)
        R = np.concatenate([np.broadcast_to(np.eye(3), (M.nodes, 3, 3)), turn], 2)  # moves of the whole part
        J = np.einsum("nai,n,naj->ij", R, kg, R)
        n, w = b.near(far, 2.0)
        flat = np.linalg.eigh(np.cov(r[own].T))[1][:, 0]
        worst = None
        for name, d in (("on the corner", mid - far), ("flat", flat * (np.sign((mid - far) @ flat) or 1))):
            d = d / np.linalg.norm(d)
            S = Scene([b])
            f = S.load(b, n, w, d)
            go = np.linalg.solve(J, np.einsum("nai,na->i", R, f.reshape(-1, 3)))
            f -= (kg[:, None] * (R @ go)).ravel()
            u, _ = S.solve(f)
            give = float(f @ u)  # mm for 1 N
            heavy = 1 / float((w @ (R[n] @ go) @ d) / w.sum())  # kg that the floor feels at this place
            force = np.sqrt(2 * heavy * 9.81 * height / max(give, 1e-9))
            got = judge(S, {k: b}, u, (b, n))[k]
            away = np.linalg.norm(got["nodes"] - far, axis=1) > 4  # the dent at the hit itself does not count
            i = np.where(away, got["shares"], 0).argmax()
            row = {"part": k, "mass_g": 1000 * kg.sum(), "fall": name, "peak_n": force, "strength_used": float(got["shares"][i] * force * away[i]), "corner": far, "at": got["nodes"][i]}
            worst = max(worst or row, row, key=lambda x: x["strength_used"])
        rows.append(worst)
    rows.sort(key=lambda r: -r["strength_used"])
    if rows:
        rep.check("strength.drop", "unknown", rows[0]["strength_used"], None, "x strength", "Fall of 1 m on the farthest corner, pointed and flat. The part flies free and all the energy goes into elastic bending.", "Only the order of the parts means something. Real parts dent and bounce. The dent at the hit is left out. Loose parts of an assembly are dropped one by one.", reason="unsure", rank=rows)


__all__ = ["run", "BOOK", "LAYER", "LINE"]
