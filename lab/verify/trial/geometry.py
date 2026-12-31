"""Trial: which library measures gaps, overlaps and self-intersections best. Peg and hole have a known answer. Head and body-1 are ours.
uv run --group trial python trial/geometry.py <folder with head.stl and body-1.stl>"""
import sys
import time

import fcl
import igl
import manifold3d as md
import numpy as np
import open3d as o3d
import trimesh

D = sys.argv[1]


def clock(name, f):
    t = time.perf_counter()
    try:
        r = f()
    except Exception as e:
        r = f"{type(e).__name__}: {str(e)[:90]}"
    print(f"  {name:34} {(time.perf_counter() - t) * 1000:9.1f} ms  {r}", flush=True)


def man(m):
    return md.Manifold(md.Mesh(m.vertices.astype("f"), m.faces.astype("uint32")))


def bvh(m):
    b = fcl.BVHModel()
    b.beginModel(len(m.vertices), len(m.faces))
    b.addSubModel(m.vertices, m.faces)
    b.endModel()
    return fcl.CollisionObject(b)


def pair(a, b):
    ma, mb = man(a), man(b)
    clock("manifold3d overlap mm3", lambda: round((ma ^ mb).volume(), 4))
    clock("manifold3d min gap", lambda: round(ma.min_gap(mb, 5), 4))
    fa, fb = bvh(a), bvh(b)
    clock("python-fcl distance", lambda: round(fcl.distance(fa, fb, fcl.DistanceRequest(), fcl.DistanceResult()), 4))

    def depth():
        r = fcl.CollisionResult()
        n = fcl.collide(fa, fb, fcl.CollisionRequest(num_max_contacts=100000, enable_contact=True), r)
        return n, round(max((c.penetration_depth for c in r.contacts), default=0), 4)

    clock("python-fcl contacts, depth", depth)
    pts = np.vstack([a.vertices, trimesh.sample.sample_surface(a, 20000, seed=1)[0]])
    clock(
        "libigl signed distance, least",
        lambda: round(float(igl.signed_distance(pts, b.vertices, b.faces.astype("int64"), igl.SIGNED_DISTANCE_TYPE_FAST_WINDING_NUMBER)[0].min()), 4),
    )

    def o3():
        s = o3d.t.geometry.RaycastingScene()
        s.add_triangles(o3d.core.Tensor(b.vertices.astype("f")), o3d.core.Tensor(b.faces.astype("uint32")))
        return round(float(s.compute_signed_distance(o3d.core.Tensor(pts.astype("f"))).numpy().min()), 4)

    clock("Open3D signed distance, least", o3)
    q = trimesh.proximity.ProximityQuery(b)
    clock("trimesh signed distance, 2000 only", lambda: round(-float(q.signed_distance(pts[-2000:]).max()), 4))


def peg(r, x=0.0):
    m = trimesh.creation.cylinder(r, 10, sections=256)
    m.apply_translation([x, 0, 0])
    return m


plate = trimesh.boolean.difference([trimesh.creation.box([20, 20, 5]), peg(4.15)], engine="manifold")
print("peg 4.00 in hole 4.15: gap is 0.150")
pair(peg(4.0), plate)
print("peg 4.25 in hole 4.15: press is 0.100, overlap is", round(np.pi * (4.25**2 - 4.15**2) * 5, 2))
pair(peg(4.25), plate)
a, b = trimesh.load_mesh(D + "/head.stl"), trimesh.load_mesh(D + "/body-1.stl")
print("poppy head and body-1:", len(a.faces), len(b.faces), "faces. The design script measured 0.390")
pair(a, b)
print("self-intersection: two boxes in one mesh that cross, then the good head")
x = trimesh.util.concatenate([trimesh.creation.box([10, 10, 10]), trimesh.creation.box([4, 4, 14], transform=trimesh.transformations.translation_matrix([1, 2, 3]))])
for m in (x, a):
    o = m.as_open3d if hasattr(m, "as_open3d") else None
    if o is not None:
        clock("Open3D is_self_intersecting", o.is_self_intersecting)
