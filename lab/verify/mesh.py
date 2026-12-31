"""Mesh checks: can a slicer trust this file, and can a 0.4 mm nozzle make its details?"""

import numpy as np
import shapely
import trimesh
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

from common import BED, LINE, Field

THIN_AREA = 1.0  # mm2 of wall under one line before it counts
SHEET = 0.12  # mm. A wall that lies flat on the plate is limited by the layer, not by the nozzle
TINY = 1.0  # mm. A 0.2 m part that was exported in metres is smaller than this


def edges(m):
    e = m.faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    face = np.repeat(np.arange(len(m.faces)), 3)
    u, inv = np.unique(np.sort(e, 1), axis=0, return_inverse=True)
    inv = inv.ravel()
    count = np.bincount(inv)
    turn = np.bincount(inv, np.where(e[:, 0] < e[:, 1], 1, -1))
    return u, inv, face, count, turn


def orientation(m):
    """Returns the open edges, the edges with too many faces, and the faces that point the wrong way."""
    u, inv, face, count, turn = edges(m)
    open_, extra = u[count == 1], u[(count > 2) & ((turn != 0) | (count % 2 == 1))]
    touch = u[(count > 2) & (turn == 0) & (count % 2 == 0)]  # closed solids that meet in a line only
    # Colour the faces across each shared edge: same turn means that one of the two is inverted.
    order = np.argsort(inv, kind="stable")
    two = np.flatnonzero(count == 2)
    start = np.concatenate([[0], np.cumsum(count)])[two]
    a, b = face[order[start]], face[order[start + 1]]
    clash = turn[two] != 0
    n = len(m.faces)
    if not clash.any():
        return open_, extra, np.zeros(0, int), touch
    # Double cover: node f = kept, f + n = flipped.
    i = np.concatenate([a, a + n])
    j = np.concatenate([np.where(clash, b + n, b), np.where(clash, b, b + n)])
    lab = connected_components(coo_matrix((np.ones(len(i)), (i, j)), (2 * n, 2 * n)), directed=False)[1]
    shell = connected_components(coo_matrix((np.ones(len(a)), (a, b)), (n, n)), directed=False)[1]
    bad = []
    for s in np.unique(shell[np.concatenate([a[clash], b[clash]])]):
        f = np.flatnonzero(shell == s)
        side = lab[f] == lab[f[0]]
        bad.append(f[side] if m.area_faces[f[side]].sum() < m.area_faces[f[~side]].sum() else f[~side])
    return open_, extra, np.concatenate(bad), touch


def crossings(m, field=None):
    """Points where an edge of the mesh goes through a face of the same mesh."""
    e = m.edges_unique
    a, b = m.vertices[e[:, 0]], m.vertices[e[:, 1]]
    d = b - a
    L = np.linalg.norm(d, axis=1)
    ok = L > 1e-3
    e, a, d, L = e[ok], a[ok], d[ok], L[ok]
    d = d / L[:, None]
    field = field or Field(m)
    hits = []
    for s in (0.0, 0.5):  # from the start and from the middle, because a ray stops at its first face
        t, f, _ = field.rays(a + d * (L * s + 1e-3 * np.minimum(L, 1))[:, None], d)
        k = np.flatnonzero(np.isfinite(t) & (f < len(m.faces)))
        t = t[k] + L[k] * s + 1e-3 * np.minimum(L[k], 1)
        k2 = (t < L[k] - 1e-3) & ~(m.faces[f[k]][:, :, None] == e[k][:, None, :]).any((1, 2))
        k, t = k[k2], t[k2]
        # Repeat in double precision and demand a clear crossing, not a touch.
        tri = m.triangles[f[k]] if len(k) else np.zeros((0, 3, 3))
        n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        n /= np.linalg.norm(n, axis=1)[:, None] + 1e-30
        h0 = ((a[k] - tri[:, 0]) * n).sum(1) if len(k) else np.zeros(0)
        h1 = ((a[k] + d[k] * L[k][:, None] - tri[:, 0]) * n).sum(1) if len(k) else np.zeros(0)
        good = (h0 * h1 < 0) & (np.minimum(abs(h0), abs(h1)) > 5e-3)
        hits.append((a[k] + d[k] * t[:, None])[good])
    return np.vstack(hits)


def spots(part, n):
    """Points on every triangle, more on the large ones, with the area that each stands for. Random points miss a small fin on a big plate."""
    m = part.mesh
    count = np.maximum(1, np.ceil(m.area_faces / (m.area / n))).astype(int)
    f = np.repeat(np.arange(len(m.faces)), count)
    r = np.random.default_rng(1).random((len(f), 2))
    r[count[f] == 1] = [4 / 9, 0.5]  # the middle
    s = np.sqrt(r[:, :1])
    t = m.triangles[f]
    return (1 - s) * t[:, 0] + s * (1 - r[:, 1:]) * t[:, 1] + s * r[:, 1:] * t[:, 2], m.face_normals[f], (m.area_faces / count)[f]


def walls(part, n):
    """Wall thickness and slot width: a ray straight in and one straight out. Returns the points, their area, and the limit for each."""
    p, nrm, area = spots(part, n)
    f = part.field
    out = {}
    for name, s in (("wall", -1), ("gap", 1)):
        t, _, m = f.rays(p + s * nrm * 1e-3, s * nrm)
        facing = (m * nrm).sum(1) < -0.8  # only a face that looks back is an opposite wall
        out[name] = np.where(facing, t + 1e-3, np.inf)
    flat = abs(nrm @ part.up) > 0.7
    return p, area, out["wall"], out["gap"], np.where(flat, SHEET, LINE)


def cluster(p, area, r=2.0):
    """The biggest group of points by area, and its middle."""
    if not len(p):
        return 0.0, None
    from scipy.spatial import cKDTree

    _, cell = np.unique(np.floor(p / (r / 4)).astype(int), axis=0, return_inverse=True)  # fine meshes have far more points than needed
    cell = cell.ravel()
    w = np.bincount(cell, area)
    q = np.stack([np.bincount(cell, area * p[:, i]) for i in range(3)], 1) / w[:, None]
    pairs = cKDTree(q).query_pairs(r, output_type="ndarray")
    lab = connected_components(coo_matrix((np.ones(len(pairs)), pairs.T), (len(q),) * 2), directed=False)[1]
    size = np.bincount(lab, w)
    k = lab == size.argmax()
    return float(size.max()), (q[k] * w[k, None]).sum(0) / w[k].sum()


def quantile(t, area, share):
    """The value that `share` of the area stays under."""
    k = np.argsort(t)
    k = k[np.isfinite(t[k])]
    return float(t[k][np.searchsorted(np.cumsum(area[k]), share * area[k].sum())]) if len(k) else np.inf


def details(part, step):
    """Area of each layer that is narrower than one line, so the slicer drops or fattens it."""
    T = trimesh.geometry.align_vectors(part.up, [0, 0, 1])
    M = part.solid.transform(np.asarray(T)[:3])
    z0, z1 = M.bounding_box()[2], M.bounding_box()[5]
    lost, total, where = 0.0, 0.0, []
    for z in np.arange(z0 + step / 2, z1, step):
        polys = [np.vstack([q, q[:1]]) for q in M.slice(float(z)).to_polygons() if len(q) > 2]
        if not polys:
            continue
        s = shapely.build_area(shapely.MultiLineString(polys))
        thin = s.difference(s.buffer(-LINE / 2 + 0.01).buffer(LINE / 2 + 0.02))
        thin = [g for g in shapely.get_parts(thin) if g.area > 0.02 and shapely.oriented_envelope(g).length > 2 * LINE]
        total += s.area
        for g in thin:
            # A corner that a round nozzle cannot fill is normal. A strip or an island is a detail.
            if g.area > 0.15:
                lost += g.area
                c = g.representative_point()
                where.append((*(np.asarray(T)[:3, :3].T @ [c.x, c.y, z]), g.area))
    return lost, total, np.array(where).reshape(-1, 4)


ROOF = 10.0  # mm between two anchors. A usual limit for a clean bridge, assumed, not measured on Carl
LEDGE = 1.5  # mm that a near-flat layer may stick out with nothing at its end, assumed
STEP = 0.2


def beyond(g, foot, home, span):
    """Places of an unsupported region where no strand reaches an anchor on both sides, or only a much longer one than in its middle.
    A tab at the side of a bridge hangs on the bridge, so it sticks out from there."""
    step = max(0.5, (g.area / 250) ** 0.5)
    x0, y0, x1, y1 = g.bounds
    q = np.stack(np.meshgrid(np.arange(x0 + step / 4, x1, step), np.arange(y0 + step / 4, y1, step)), -1).reshape(-1, 2)
    q = np.vstack([q, shapely.get_coordinates(g.buffer(-0.05).segmentize(step))])
    p = shapely.points(q)
    ok = shapely.contains(g, p)
    q, p = q[ok], p[ok]
    if not len(q):
        return []
    a = np.arange(32) * np.pi / 16
    ends = q[:, None] + 400 * np.stack([np.cos(a), np.sin(a)], -1)
    rays = shapely.linestrings(np.stack([np.broadcast_to(q[:, None], ends.shape), ends], 2))
    shapely.prepare(foot)
    hit = shapely.distance(p[:, None], shapely.intersection(rays, foot))
    edge = shapely.distance(p[:, None], shapely.intersection(rays, home.boundary))
    reach = np.where(np.isnan(hit) | (hit > np.nan_to_num(edge, nan=np.inf) + 0.01), np.inf, hit)
    best = (reach[:, :16] + reach[:, 16:]).min(1)
    held, out = np.isfinite(best), []
    size = lambda k: float(np.linalg.norm(np.ptp(q[k], axis=0)))
    if (held & (best > max(ROOF, span) + step)).any():
        i = int(np.where(held, best, 0).argmax())
        out.append(("bridge", float(best[i]), size(held & (best > ROOF)), q[i]))
    if (~held).any():
        away = shapely.distance(p[~held], foot)
        if held.any():
            away = np.minimum(away, np.linalg.norm(q[~held][:, None] - q[held][None], axis=2).min(1))
        i = int(away.argmax())
        out.append(("ledge", float(away[i]), size(~held), q[~held][i]))
    return out


def roofs(part, most):
    """Places where a layer has nothing under it: how far it must span between two anchors, or stick out from one.
    The model stands in its print direction. Only layers with a downward face that is near to flat are cut."""
    T = np.asarray(trimesh.geometry.align_vectors(part.up, [0, 0, 1]))[:3]
    M = part.solid.transform(T)
    z0, z1 = M.bounding_box()[2], M.bounding_box()[5]
    m = part.mesh
    down = (m.face_normals @ part.up < -0.8) & (m.area_faces > 1e-6)
    z = (m.triangles[down] @ part.up).reshape(-1, 3)
    if not len(z):
        return []
    first, last = np.floor((z.min(1) - z0) / STEP - 0.5).astype(int), np.ceil((z.max(1) - z0) / STEP + 0.5).astype(int)
    weight = np.zeros(int((z1 - z0) / STEP) + 4)
    for a, b, w in zip(first, last, m.area_faces[down] / (last - first + 1), strict=True):
        weight[max(a, 0) : b + 1] += w
    layers = np.flatnonzero(weight > 0.05)
    layers = layers[(layers > 0) & (z0 + (layers + 0.5) * STEP < z1)]
    layers = np.sort(layers[np.argsort(-weight[layers])][:most])
    kept = {}

    def layer(i):
        if i not in kept:
            polys = [np.vstack([q, q[:1]]) for q in M.slice(float(z0 + (i + 0.5) * STEP)).to_polygons() if len(q) > 2]
            kept[i] = shapely.build_area(shapely.MultiLineString(polys)) if polys else shapely.Polygon()
        return kept[i]

    out = []
    for i in layers:
        now, under = layer(i), layer(i - 1)
        kept.pop(i - 2, None)
        free = shapely.get_parts(now.difference(under.buffer(0.45)))  # a wall that leans up to 66 degrees goes on
        for g in free:
            if g.area < 0.5:
                continue
            c = shapely.maximum_inscribed_circle(g, tolerance=0.1).coords[0]
            home = next((q for q in shapely.get_parts(now) if q.intersects(shapely.Point(c))), g)
            foot = under.intersection(home)
            spot = T[:, :3].T @ [c[0], c[1], z0 + (i + 0.5) * STEP]
            if foot.area < 0.1:
                out.append(("island", 0.0, g.area, spot))
                continue
            reach = []
            for a in np.linspace(0, 2 * np.pi, 32, endpoint=False):  # a strand runs in the direction with the shortest way between anchors
                ray = shapely.LineString([c, (c[0] + 400 * np.cos(a), c[1] + 400 * np.sin(a))])
                hit, edge = ray.intersection(foot), ray.intersection(home.boundary)
                far = shapely.distance(shapely.Point(c), hit) if not hit.is_empty else np.inf
                reach.append(far if edge.is_empty or far <= shapely.distance(shapely.Point(c), edge) + 0.01 else np.inf)
            reach = np.array(reach)
            span = (reach[:16] + reach[16:]).min()
            box = shapely.oriented_envelope(g)
            x, y = box.exterior.coords.xy if box.geom_type == "Polygon" else ([0, 0, 0], [0, 0, 0])
            long = max(np.hypot(x[1] - x[0], y[1] - y[0]), np.hypot(x[2] - x[1], y[2] - y[1]))
            if np.isfinite(span):
                out.append(("bridge", float(span), float(long), spot))
                # The middle has a strand. Does every other place of this layer have one?
                for kind, size, wide, (x, y) in beyond(g, foot, home, float(span)):
                    out.append((kind, size, wide, T[:, :3].T @ [x, y, z0 + (i + 0.5) * STEP]))
            else:
                b = shapely.boundary(g)
                p = shapely.points(shapely.get_coordinates(b.segmentize(0.5)))
                out.append(("ledge", float(shapely.distance(p, foot).max()), float(long), spot))
    return out


def run(v, rep, full=False):
    rows, closed, seams, worst_wall, worst_gap, det = {}, {}, {}, [], [], []
    for k, p in v.parts.items():
        m = p.mesh
        o, x, flip, touch = orientation(m)
        cross = crossings(m, p.field)
        shells = m.body_count
        vol = float(m.volume)
        size = m.extents
        rows[k] = {"faces": len(m.faces), "size": np.round(size, 2), "volume_cm3": vol / 1000, "shells": shells, "open_edges": len(o), "bad_edges": len(x), "inverted_faces": len(flip), "crossings": len(cross)}
        if p.good:
            rows[k]["solids"] = len(p.solid.decompose())
        faults = []
        if len(o):
            faults.append(("open", f"{len(o)} open edges", "Close the hole: a wall is missing.", m.vertices[o].mean((0, 1))))
        if len(x):
            faults.append(("bad edges", f"{len(x)} edges with more than two faces", "Join the touching solids with a real overlap, or part them.", m.vertices[x].mean((0, 1))))
        if len(flip):
            faults.append(("inverted", f"{len(flip)} faces point inward", "Turn these faces around.", m.triangles_center[flip].mean(0)))
        if not len(flip) and not len(o) and vol < 0:
            faults.append(("inside out", "the whole part is inside out", "Reverse all faces.", m.bounds.mean(0)))
        if len(cross):
            faults.append(("self-intersection", f"the surface crosses itself at {len(cross)} edges", "Unite the solids with a boolean before the export.", cross[0]))
        closed[k] = [f[0] for f in faults]
        ends = m.vertices[touch]
        seam = float(np.linalg.norm(ends[:, 0] - ends[:, 1], axis=1).sum()) if len(touch) else 0.0
        if seam > 1 and not p.context:
            seams[k] = seam
            rep.problem(55, "mesh.closed", k, f"solids touch only along {seam:.1f} mm of edge: the print has no strength there", "Join them with a real overlap, or part them.", ends.mean((0, 1)))
        for _, what, change, at in faults:
            rep.problem(2 if p.context else 95, "mesh.closed", k, what, "This is a device, not a printed part. Fix its model only if you need its fit tested." if p.context else change, at)
            rep.points("mesh.fault", "Mesh fault", [at], [1], "", part=k)
        if p.context or (p.material and p.material.rigid):
            continue
        if size.max() < TINY or size.max() > 1500:
            rep.problem(90, "mesh.size", k, f"the largest side is {size.max():.3g} mm", "Export in millimetres.", by=float(size.max()))
        elif (np.sort(size) > BED).any():
            rep.problem(80, "mesh.size", k, f"{size.max():.0f} mm does not fit the {BED:.0f} mm plate as it lies", "Turn it on the plate or split it.", by=float(size.max() - BED))
        if not p.good:
            continue
        q, spot, wall, gap, lim_wall = walls(p, 60000 if full else 12000)
        for name, t, lim, store in (("wall", wall, lim_wall, worst_wall), ("gap", gap, np.full(len(gap), 0.2), worst_gap)):
            thin = t < lim
            area, at = cluster(q[thin], spot[thin])
            low = float(np.percentile(t[thin], 10)) if area > THIN_AREA else quantile(t, spot, 0.005)
            rows[k][name] = {"least_mm": low, "area_mm2": area, "at": at}
            store.append((low, area, k, at))
            rep.points(f"mesh.{name}", "Thin wall" if name == "wall" else "Narrow slot", q[thin], t[thin], "mm", 0, LINE if name == "wall" else 0.2, k, 400)
        lost, total, where = details(p, 0.2 if full else max(0.4, size.max() / 60))
        share = lost / total if total else 0
        rows[k]["below_line_share"] = share
        det.append((share, k, where))
        if len(where):
            rep.points("mesh.detail", "Narrower than one line", where[:, :3], where[:, 3], "mm2", part=k, most=300)

    bad = {k: f for k, f in closed.items() if f}
    own = {k for k in bad if not v.parts[k].context}
    rep.check("mesh.closed", "fail" if own else "warn" if bad or seams else "pass", len(bad) + len(seams.keys() - bad.keys()), 0, "parts", "Each edge has two faces with opposite turn. An edge that goes through another face is a crossing (Open3D rays, then double precision).", "Two faces that lie exactly on each other are not found.", faults=bad, edge_only_mm=seams, parts=rows)
    big = [k for k in v.printed if v.parts[k].mesh.extents.max() > BED or v.parts[k].mesh.extents.max() < TINY]
    rep.check("mesh.size", "fail" if big else "pass", max((v.parts[k].mesh.extents.max() for k in v.printed), default=None), BED, "mm", "Largest side of the box around each printed part, as it lies", "A diagonal position on the plate is not tried.", parts=big)
    for name, rows_, lim, title in (("wall", worst_wall, LINE, "wall"), ("gap", worst_gap, 0.2, "slot")):
        if not rows_:
            rep.check(f"mesh.{name}", "unknown", method="Needs a closed mesh.", reason="stopped" if v.printed else "does_not_apply")
            continue
        hit = [r for r in rows_ if r[1] > THIN_AREA]
        w = min(rows_)
        for low, area, k, at in hit:
            rep.problem(60 if name == "wall" else 45, f"mesh.{name}", k, f"{area:.1f} mm2 of {title} is thinner than {lim} mm, least {low:.2f} mm", f"Make the wall at least {2 * LINE:.2f} mm, two lines." if name == "wall" else "Open the slot to 0.3 mm or close it: it will fuse.", at, lim - low)
        rep.check(f"mesh.{name}", "warn" if hit else "pass", w[0], lim, "mm", "Ray through the part to the opposite face from points on every triangle. A wall that lies flat on the plate may be one layer thin. The value is the low end of what is too thin, or the 0.5% lowest of all.", f"Areas under {THIN_AREA} mm2 are not counted. A slanted wall reads up to 1.2 times too thick.", part=w[2], at=w[3])
    if det:
        s, k, where = max(det, key=lambda r: r[0])
        for share, part, w in det:
            if share > 0.01:
                at = w[w[:, 3].argmax(), :3]
                rep.problem(35, "mesh.detail", part, f"{share:.1%} of the layers is narrower than one {LINE} mm line", "Thicken the detail to 0.45 mm or use Arachne walls and check the preview.", at)
        rep.check("mesh.detail", "warn" if s > 0.01 else "pass", 100 * s, 1.0, "%", "Each layer minus its opening with a 0.42 mm circle", "Uses the stored position as the print position when `print_up` is not given.", part=k)

    names = {"bridge": ("a roof spans {0:.1f} mm between its anchors", ROOF), "ledge": ("a near-flat roof sticks out {0:.1f} mm with nothing under its end, {1:.0f} mm long", LEDGE), "island": ("a layer starts in the air, {1:.1f} mm2", 0.0)}
    hung, tested = [], []
    for k, p in v.printed.items():
        if not p.good:
            continue
        tested.append(k)
        found = [r for r in roofs(p, 400 if full else 120) if r[0] == "island" or r[1] > names[r[0]][1]]
        rep.points("mesh.roof", "Nothing under this layer", [r[3] for r in found], [r[1] for r in found], "mm", part=k)
        for kind in names:
            rows_ = [r for r in found if r[0] == kind]
            if rows_:
                r = max(rows_, key=lambda r: (r[1], r[2]))
                hung.append({"part": k, "kind": kind, "span_mm": r[1], "long_mm" if kind != "island" else "area_mm2": r[2], "at": r[3], "places": len(rows_)})
    never = (v.assembly.get("plan") or {}).get("support") == "never"
    known = [r for r in hung if v.parts[r["part"]].up_known]  # in a guessed direction these places mean little
    unknown = [k for k in tested if not v.parts[k].up_known]
    for r in known:
        what = names[r["kind"]][0].format(r["span_mm"], r.get("long_mm", r.get("area_mm2")))
        rep.problem(58 if never else 42, "mesh.roof", r["part"], what + (", and the plan allows no supports" if never else ""), "Slope the roof at 45 degrees, shorten it, or turn the part with `print_up`. Otherwise it needs supports: look at this layer in the slicer.", r["at"], r["span_mm"])
    rep.check("mesh.roof", "warn" if known else "unknown" if unknown or not tested else "pass", max((r["span_mm"] for r in known), default=0), ROOF, "mm", f"Each layer of {STEP} mm minus the layer under it, in the declared print direction. A bridge may span {ROOF:g} mm, a ledge may stick out {LEDGE} mm.", "Both limits are assumed. The slicer may choose another direction for a strand." + (f" Declare `print_up` for {', '.join(unknown)}: the roofs listed for them only hold if they are printed as they are stored." if unknown else ""), reason=None if known or tested and not unknown else "missing" if tested else "stopped" if v.printed else "does_not_apply", roofs=hung)
