"""Motion checks: the range that a joint really has, what it hits, whether it can come out, and whether the thing falls over."""

import numpy as np
from scipy.optimize import linprog
from scipy.spatial import ConvexHull
from trimesh.transformations import rotation_matrix

from common import BOOK, misses, supports
from fit import MOVES, Mover, apart, escape

HIT = 0.03  # mm


def turn(j, x):
    """Motion of the child for one value of a joint: degrees or millimetres."""
    ax = np.asarray(j.get("axis") or [0, 0, 1], float)
    ax /= np.linalg.norm(ax)
    if j["type"] == "prismatic":
        T = np.eye(4)
        T[:3, 3] = ax * x
        return T
    return rotation_matrix(np.radians(x), ax, j.get("origin") or [0, 0, 0])


def followers(v):
    """Which parts move with each joint. Fixed joints keep their parts together."""
    joints = v.assembly.get("joints", [])
    down = {}
    for j in joints:
        down.setdefault(j["parent"], []).append(j["child"])

    def all_of(k, seen):
        if k in seen:
            return seen
        seen.add(k)
        for c in down.get(k, []):
            all_of(c, seen)
        return seen

    return {j["id"]: all_of(j["child"], set()) for j in joints if j.get("type") in MOVES}


class Pair:
    """Depth between a moved group and a still group."""

    def __init__(self, v, move, still, n=9000):
        m = Mover(v, move, still, n)
        self.move, self.still, self.own, self.other = m.M, m.R, np.vstack(m.own), np.vstack(m.other) if m.other else np.zeros((0, 3))

    def press(self, T):
        """Greatest depth and its place for one motion T."""
        back = np.linalg.inv(T)
        best, at = 0.0, None
        for parts, p, A, home in ((self.still, self.own, T, None), (self.move, self.other, back, T)):
            q = p @ A[:3, :3].T + A[:3, 3]
            for part in parts:
                lo, hi = part.mesh.bounds
                k = np.flatnonzero(((q > lo) & (q < hi)).all(1))
                if len(k):
                    d = part.field.depth(q[k])
                    i = d.argmax()
                    if d[i] > best:
                        best, at = float(d[i]), q[k[i]] if home is None else q[k[i]] @ T[:3, :3].T + T[:3, 3]
        return best, at


def arc(pair, j):
    """How far the fastest point that can hit something moves for one degree. A slide moves 1 mm for 1 mm."""
    if j["type"] == "prismatic":
        return 1.0
    ax, o = np.asarray(j.get("axis") or [0, 0, 1], float), np.asarray(j.get("origin") or [0, 0, 0], float)
    ax = ax / np.linalg.norm(ax)
    reach = [np.linalg.norm(np.cross(p - o, ax), axis=1).max() if len(p) else 0 for p in (pair.own, pair.other)]
    return np.radians(1) * min(reach)  # beyond the reach of the other part there is nothing to hit


def sweep(pair, j, lo, hi, step):
    """From 0 to each side until the parts touch. Then halve to find the angle."""
    out = []
    for end in (lo, hi):
        s = np.sign(end) or 1
        x, free = 0.0, 0.0
        while abs(x) < abs(end) - 1e-9:
            x = s * min(abs(x) + step, abs(end))
            if pair.press(turn(j, x))[0] > HIT:
                a, b = free, x
                for _ in range(5):
                    c = (a + b) / 2
                    a, b = (a, c) if pair.press(turn(j, c))[0] > HIT else (c, b)
                out.append((a, pair.press(turn(j, x))[1]))
                break
            free = x
        else:
            out.append((end, None))
    return out


def masses(v):
    """Mass and centre of every part. Walls are solid and the inside is infill."""
    out = {}
    for k, p in v.parts.items():
        if not p.good:
            continue
        rho = (p.material.density if p.material else 1.2) / 1000
        share = 1.0
        if p.material and not p.material.rigid and p.infill < 0.99:
            skin = min(1.0, 1.2 * p.mesh.area / p.mesh.volume)
            share = skin + (1 - skin) * p.infill
        out[k] = (p.mesh.volume * rho * share, p.mesh.center_mass)
    return out


def tipping(points, mass, com, force=None, at=None):
    """Margin against tipping over each edge of the base. Returns the least factor on the force, the edge and the lean angle that tips it."""
    base = points[:, :2]
    hull = base[ConvexHull(base).vertices]
    a, b = hull, np.roll(hull, -1, 0)
    e = (b - a) / np.linalg.norm(b - a, axis=1)[:, None]
    n = np.c_[-e[:, 1], e[:, 0]]  # inward
    z0 = points[:, 2].min()
    inside = ((com[:2] - a) * n).sum(1)
    lean = np.degrees(np.arctan2(inside, com[2] - z0)).min()
    if force is None:
        return None, None, lean, hull
    W = mass * 9.81 / 1000
    hold = W * inside
    d = np.asarray(at[:2]) - a
    # Moment of the force around the edge, positive when it tips the thing outward.
    push = -(force[:2] * n).sum(1) * (at[2] - z0) + force[2] * (d * n).sum(1)
    with np.errstate(divide="ignore", invalid="ignore"):
        f = np.where(push > 1e-9, hold / push, np.inf)
    i = int(f.argmin())
    return float(f[i]), (a[i] + b[i]) / 2, lean, hull


def run(v, rep, full=False):
    spoiled = {n for n, *_ in v.faults}
    joints = [j for j in v.assembly.get("joints", []) if j.get("type") in MOVES and j["id"] not in spoiled]
    group = followers(v)
    good = lambda ks: {k for k in ks if k in v.parts and v.parts[k].good}
    rows, travel = [], 0.2 if full else 0.4  # mm that a point may move between two poses: less than one printed line
    for j in joints:
        if j["type"] == "ball" and not j.get("axis"):
            rep.assume(f"{j['id']}: a ball joint without an axis is turned about Z only.")
        move = good(group[j["id"]])
        still = good(v.parts) - move
        if not move or not still:
            continue
        lo, hi = j.get("limits") or (-180, 180)
        known = bool(j.get("limits"))
        pair = Pair(v, move, still, 25000 if full else 9000)
        rest = pair.press(np.eye(4))[0]
        more = 15 if j["type"] != "prismatic" else 5
        step = min(travel / max(arc(pair, j), 1e-6), 1.0)
        (a, pa), (b, pb) = sweep(pair, j, lo - more if known else lo, hi + more if known else hi, step)
        need = lambda want, got: abs(got) + 0.05 < abs(want)
        blocked = known and (need(lo, a) or need(hi, b)) or rest > HIT
        row = {"joint": j["id"], "declared": [lo, hi] if known else None, "real": [round(a, 2), round(b, 2)], "press_at_rest_mm": rest, "blocked": bool(blocked), "stop_at": [pa, pb], "step": step}
        # Can the child come out, at rest and at the ends of the range?
        out = np.inf
        for x in (0.0,) if not full else (0.0, max(a, lo), min(b, hi)):
            press, path = escape(Turned(v, move, turn(j, x)), frozenset(move), frozenset(still), 800 if full else 0)
            if press < out:
                out, row["way_out"] = press, path[min(3, len(path) - 1)] / max(np.linalg.norm(path[min(3, len(path) - 1)]), 1e-9)
        row["press_to_come_out_mm"] = out
        rows.append(row)
        rep.motions.append({"id": j["id"], "kind": "joint", "title": f"{j['id']}: {a:.0f} to {b:.0f}", "parts": sorted(move), "frames": [{"value": round(float(x), 2), "transform": np.round(turn(j, x), 5).ravel(order="F").tolist(), "hit": bool(x < a - 1e-6 or x > b + 1e-6)} for x in np.linspace(max(lo, -180), min(hi, 180), 13)]})
        for at in (pa, pb):
            if at is not None:
                rep.points("motion.stop", "Joint stop", [at], [1], "", part=j["id"])
        unit = "mm" if j["type"] == "prismatic" else "°"
        if blocked:
            at = pa if known and need(lo, a) and pa is not None else pb
            rep.problem(85, "motion.range", j["id"], f"moves {a:.1f} to {b:.1f}{unit}, declared {lo:g} to {hi:g}{unit}" if known else f"the joint is pressed {rest:.2f} mm at rest", "Take material off at the marked point, or lower the declared range.", at, max(abs(lo) - abs(a), abs(hi) - abs(b)) if known else rest)
        row["comes_off"] = apart(j)
        if out < 0.1 and not apart(j):
            rep.problem(65, "motion.release", j["id"], f"the joint comes apart with {out:.2f} mm of press", "Close the opening or add a lip of 0.4 mm or more.", j.get("origin"), out)
    if joints:
        bad = [r for r in rows if r["blocked"]]
        short = min((min(abs(r["real"][0]) - abs(r["declared"][0]), abs(r["real"][1]) - abs(r["declared"][1])) for r in rows if r["declared"]), default=None)
        open_ = [r["joint"] for r in rows if r["declared"] is None]
        lost = sorted({j["id"] for j in v.assembly["joints"] if j.get("type") in MOVES} - {r["joint"] for r in rows} | {j["id"] for j in v.assembly["joints"] if j["id"] in spoiled})
        why = "missing" if open_ else "stopped"
        if open_:
            rep.assume(f"No `limits` are declared for {', '.join(open_)}: the real range is measured, but nothing says if it is enough.")
        rep.check("motion.range", "fail" if bad else "unknown" if open_ or lost or not rows else "pass", short, 0, "° or mm", f"Each joint is moved from rest until a point is {HIT} mm deep in another part. Between two poses no point moves more than {travel} mm. The value is the least room past the declared range.", "One joint at a time. Rigid parts.", reason=None if bad or not (open_ or lost or not rows) else why, no_limits=open_, not_tested=lost, joints=rows)
        hold = [r for r in rows if not r["comes_off"]]  # a part that you put on by hand may come off
        loose = [r for r in hold if r["press_to_come_out_mm"] < 0.1]
        rep.check("motion.release", "warn" if loose else "pass" if hold else "unknown", min((r["press_to_come_out_mm"] for r in hold), default=None), 0.1, "mm", "Least press on a way out of the joint, straight" + (" or with turns, at rest and at both ends of the range" if full else ", at rest"), "Parts shift without rotation. A joint that opens by a turn while it is pulled is not found. Joints with `print_in_place: false` are not judged here: fit.assembly tests that they go together.", reason=None if loose or hold else "does_not_apply" if rows else "stopped", joints=[r["joint"] for r in loose])
        chain(v, rep, joints, group, good, {r["joint"]: r for r in rows}, full)
    elif any(j.get("type") != "fixed" for j in v.assembly.get("joints", [])):
        rep.check("motion.range", "unknown", method="No joint could be read: see `input`.", reason="missing")
    else:
        rep.check("motion.range", "unknown", method="No moving joint is declared.", reason="does_not_apply")
    stand(v, rep)


class Turned:
    """The version with some parts moved."""

    def __init__(self, v, move, T):
        from common import Part

        self.parts = dict(v.parts)
        if not np.allclose(T, np.eye(4)):
            for k in move:
                p = v.parts[k]
                self.parts[k] = Part(k, p.mesh.copy().apply_transform(T), p.material, p.material_name)


def chain(v, rep, joints, group, good, rows, full):
    """All joints together: both ends, a zigzag, and random poses."""
    if len(joints) < 2:
        return
    lim = np.array([(max(j.get("limits", (-180, 180))[0], rows[j["id"]]["real"][0]), min(j.get("limits", (-180, 180))[1], rows[j["id"]]["real"][1])) if j["id"] in rows else (0, 0) for j in joints])
    z = np.arange(len(joints)) % 2
    poses = [lim[:, 0], lim[:, 1], lim[np.arange(len(z)), z], lim[np.arange(len(z)), 1 - z]]
    rng = np.random.default_rng(4)
    poses += [lim[:, 0] + rng.random(len(joints)) * (lim[:, 1] - lim[:, 0]) for _ in range(60 if full else 8)]
    # Bodies: parts that never move against each other.
    ids = {k: tuple(j["id"] in [a for a in group if k in group[a]] for j in joints) for k in good(v.parts)}
    bodies = [[k for k in ids if ids[k] == s] for s in sorted(set(ids.values()))]
    pairs = {(a, b): Pair(v, bodies[b], bodies[a], 4000) for a in range(len(bodies)) for b in range(a + 1, len(bodies))}
    size = [np.array([v.parts[k].mesh.bounds for k in b]) for b in bodies]
    centre = [(s[:, 0].min(0) + s[:, 1].max(0)) / 2 for s in size]
    radius = [np.linalg.norm(s[:, 1].max(0) - s[:, 0].min(0)) / 2 for s in size]
    worst = (0.0, None, None, None)
    for q in poses:
        T = []
        for b in bodies:
            M = np.eye(4)
            for j, x in zip(joints, q, strict=True):  # joints are listed from the root outwards
                if b[0] in group[j["id"]]:
                    M = M @ turn(j, x)
            T.append(M)
        for (a, b), p in pairs.items():
            rel = np.linalg.inv(T[a]) @ T[b]
            if np.linalg.norm(rel[:3, :3] @ centre[b] + rel[:3, 3] - centre[a]) > radius[a] + radius[b]:
                continue
            d, at = p.press(rel)
            if d > worst[0]:
                worst = (d, f"{'+'.join(bodies[a][:2])} / {'+'.join(bodies[b][:2])}", np.round(q, 1), at)
    d, who, q, at = worst
    if d > 2 * HIT:
        rep.problem(75, "motion.poses", who, f"they collide {d:.2f} mm deep when several joints move together", "Shorten the parts at the marked point or lower the range.", at, d)
    rep.check("motion.poses", "fail" if d > 2 * HIT else "pass", d, 2 * HIT, "mm", f"{len(poses)} poses of all joints together: both ends, zigzag, random", "Joints are taken in the listed order, from the root outwards.", worst=who, pose=q)


def rests(v, places, weight, com, force, at, mu):
    """Supports that only push, like the edge of a desk. Returns how many times the load they can take before the thing slides or tips.
    Exact balance of forces and moments: each support may push along its face normal and hold with friction."""
    rows = []
    for s in places:
        f = v.parts[s["part"]].field
        q = f.closest(np.asarray(s["at"], float)[None])[0][0]
        n = f.normal(q[None])[0]
        a = np.cross(n, [1, 0, 0] if abs(n[0]) < 0.9 else [0, 1, 0])
        a /= np.linalg.norm(a)
        b, r = np.cross(n, a), float(s.get("radius", 5))
        for t in np.linspace(0, 2 * np.pi, 8, endpoint=False):
            p = q + r * (np.cos(t) * a + np.sin(t) * b)
            if abs(f(p[None])[0]) > 0.3:  # beyond the edge of the part there is nothing to push on
                p = q
            rows += [np.concatenate([x, np.cross(p, x)]) for x in (-n + mu * (np.cos(u) * a + np.sin(u) * b) for u in np.linspace(0, 2 * np.pi, 8, endpoint=False))]
    G = np.array([0, 0, -weight])
    own, push = np.concatenate([G, np.cross(com, G)]), np.concatenate([force, np.cross(at, force)])
    s = linprog([0] * len(rows) + [-1], A_eq=np.c_[np.array(rows).T, push], b_eq=-own, bounds=[(0, None)] * len(rows) + [(0, 1000)], method="highs")
    return None if s.status == 2 else float(s.x[-1])


def stand(v, rep):
    """Does it stay up on a table, at rest and under the declared loads?"""
    solid = {k: p for k, p in v.parts.items() if p.good}
    if not solid:
        return
    z0 = min(p.mesh.bounds[0, 2] for p in solid.values())
    hangs = [s for s in v.assembly.get("supports", []) if s.get("rest")]
    foot = np.vstack([p.mesh.vertices[p.mesh.vertices[:, 2] < z0 + 0.15] for p in solid.values()])
    if not hangs and (len(foot) < 3 or np.linalg.matrix_rank(foot[:, :2] - foot[:, :2].mean(0), tol=0.5) < 2):
        return rep.check("motion.tip", "unknown", method="Fewer than three separate points touch the table in the stored position.", reason="unsure")
    m = masses(v)
    mass = sum(a for a, _ in m.values())
    com = sum(a * c for a, c in m.values()) / mass
    if hangs:  # it does not stand on the table
        lean, hull = 90.0, None
    else:
        _, _, lean, hull = tipping(foot, mass, com)
    rows, held, lost = [], [], []
    for i, w in enumerate(v.assembly.get("loads", [])):
        name = w.get("why") or w.get("id") or w.get("part")
        why = misses(v, w)
        if why:
            lost.append({"load": name, "why": why})
            continue
        f = np.asarray(w["force_n"], float)
        places = supports(v, w, i)
        if places and all(s.get("rest") for s in places):
            why = next(filter(None, (misses(v, s, "support") for s in places)), None)
            if why:
                lost.append({"load": name, "why": why})
                continue
            times = rests(v, places, mass * 9.81 / 1000, com, f, np.asarray(w["at"], float), BOOK["friction"]["low"])
            row = {"load": name, "force_n": f, "tips_at_times_load": times or 0.0, "rests_on": len(places), "friction": BOOK["friction"]["low"]}
            rows.append(row)
            if (times or 0) < 1.5:
                rep.problem(75 if (times or 0) < 1 else 45, "motion.tip", w["part"], "it does not stay on its supports even without the load" if times is None else f"it slides or tips off its supports at {times:.1f} times the load '{name}'", "Move the supports apart, add a lip on the side where it leaves, or add weight.", w["at"], times or 0.0)
            continue
        if hull is None:
            lost.append({"load": name, "why": "it hangs on supports that are declared for other loads only"})
            continue
        k, edge, _, _ = tipping(foot, mass, com, f, np.asarray(w["at"], float))
        slide = np.linalg.norm(f[:2]) / max(mass * 9.81 / 1000 - f[2], 1e-9)
        row = {"load": name, "force_n": f, "tips_at_times_load": k if np.isfinite(k) else None, "friction_needed": slide, "edge": edge}
        if places:  # it is clamped or screwed down, so it does not stand on its own weight
            held.append(row)
            continue
        rows.append(row)
        if k < 1.5:
            rep.problem(75 if k < 1 else 45, "motion.tip", w["part"], f"it tips over at {k * np.linalg.norm(f):.1f} N, the load is {np.linalg.norm(f):.1f} N ({w.get('why', '')})", "Widen the base past the marked edge, add weight low down, or declare the support that holds it.", [*edge, z0], k)
    if any((r["tips_at_times_load"] or 9) < 1.5 for r in held):
        rep.assume("The declared supports must hold it down: without them it tips under " + ", ".join(f"'{r['load']}'" for r in held if (r["tips_at_times_load"] or 9) < 1.5) + ".")
    least = min((r["tips_at_times_load"] for r in rows if r["tips_at_times_load"] is not None), default=None)
    pushed = np.inf if least is None else least
    status = "fail" if lean <= 0 and not held or pushed < 1 else "warn" if lean < 5 and not held or pushed < 1.5 else "unknown" if lost or held and not rows else "pass"
    if lean <= 0 and not held:
        rep.problem(75, "motion.tip", "assembly", "it falls over without any load", "Move the weight over the base or widen the base.", com)
    if hull is not None:
        rep.points("motion.base", "Base on the table", np.c_[hull, np.full(len(hull), z0)], np.ones(len(hull)), "")
    rep.check("motion.tip", status, least if rows else lean, 1.5 if rows else 5, "x load" if rows else "° of tilt", "Balance of moments around each edge of the base, or around the declared supports that only push (exact for rigid parts).", f"Loose parts count as one body. {'' if rows else 'No loads are declared. '}Infill weight is an estimate.", reason=None if status != "unknown" else "missing" if lost else "does_not_apply", tilt_deg=None if hangs else lean, mass_g=mass, centre=com, loads=rows, held_loads=held, not_tested=lost, friction_seen=BOOK["friction"]["nominal"])
