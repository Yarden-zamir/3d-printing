"""XY plane-stress screen of extruded springs. Prescribed unilateral approach, measured on mesh."""

import numpy as np
import shapely as sh
from scipy.spatial import Delaunay
from scipy import sparse
from scipy.sparse.linalg import splu
from scipy.optimize import nnls

E = 1190.0
NU = 0.45


def section(solid, z):
    geom = sh.Polygon()
    for contour in solid.slice(z).to_polygons():
        geom = geom.symmetric_difference(sh.Polygon(contour))
    return geom


def discretize(shape, h):
    if not isinstance(shape, sh.Polygon) or not shape.is_valid or shape.is_empty:
        raise ValueError("Need a connected planar spring section")
    x0, y0, x1, y1 = shape.bounds
    if (x1 - x0) * (y1 - y0) > 1500:
        raise ValueError("Section too large")
    shape = shape.simplify(0.004)
    boundary = sh.get_coordinates(sh.segmentize(shape.boundary, h))
    inner = sh.buffer(shape, -h * 0.4)
    grid = np.mgrid[x0 + h / 2 : x1 : h, y0 + h / 2 : y1 : h].reshape(2, -1).T
    nodes = np.unique(
        np.round(np.vstack((boundary, grid[sh.contains_xy(inner, *grid.T)])), 7), axis=0
    )
    if len(nodes) > 16000:
        raise ValueError("Section too complex")
    faces = Delaunay(nodes).simplices
    keep = sh.covers(shape.buffer(1e-6), sh.polygons(nodes[faces]))
    keep &= np.linalg.det(nodes[faces[:, 1:]] - nodes[faces[:, :1]]) > h * h * 0.002
    indices, rev = np.unique(faces[keep], return_inverse=True)
    return nodes[indices], rev.reshape(-1, 3)


def response(shape, anchor, tool, depth, h=0.24):
    # Constant-strain triangles: integrate BᵀDB; use a Schur complement for Y contact.
    P, T = discretize(shape, h)
    X = P[T]
    coeff = np.linalg.inv(np.concatenate([np.ones((*T.shape, 1)), X], axis=2))
    area = 0.5 * np.abs(np.linalg.det(X[:, 1:] - X[:, :1]))
    if abs(area.sum() / shape.area - 1) > 0.025:
        raise ValueError("Unresolved spring wall")
    B = np.zeros((len(T), 3, 6))
    B[:, 0, ::2] = B[:, 2, 1::2] = coeff[:, 1]
    B[:, 1, 1::2] = B[:, 2, ::2] = coeff[:, 2]
    D = E / (1 - NU**2) * np.array([[1, NU, 0], [NU, 1, 0], [0, 0, (1 - NU) / 2]])
    K = (B.transpose(0, 2, 1) @ D @ B) * (area * depth)[:, None, None]
    dof = (T[:, :, None] * 2 + [0, 1]).reshape(-1, 6)
    rows, cols = np.broadcast_arrays(dof[:, :, None], dof[:, None, :])
    A = sparse.coo_matrix(
        (K.ravel(), (rows.ravel(), cols.ravel())), shape=(2 * len(P),) * 2
    ).tocsc()
    fixed = sh.intersects_xy(anchor.buffer(1e-5), *P.T)
    # Nodes inside the rotated arm must leave it along the positive local tangent.
    inside = np.flatnonzero(sh.contains_xy(tool, *P.T))
    if np.any(fixed[inside]):
        raise ValueError("Clamped material in moving contact")
    if np.sum(fixed) < 3 or not len(inside) or len(inside) > 500:
        raise ValueError("No free stroke or no measured clamp/contact")
    lines = sh.linestrings(np.stack((P[inside], P[inside] + [0, 100]), axis=1))
    need = sh.bounds(sh.intersection(lines, tool))[:, 3] - P[inside, 1]
    free = np.repeat(~fixed, 2)
    index = np.cumsum(free)[inside * 2 + 1] - 1
    S = splu(A[free][:, free])
    G = np.zeros((free.sum(), len(index)))
    G[index, np.arange(len(index))] = 1
    compliance = S.solve(G)
    L = np.linalg.cholesky(compliance[index])
    forces = nnls(L.T, np.linalg.solve(L, need))[0]
    u = np.zeros(len(A.indptr) - 1)
    u[free] = compliance @ forces
    strain = (B @ u[dof][:, :, None])[:, :, 0]
    center = (strain[:, 0] + strain[:, 1]) / 2
    radius = np.hypot(strain[:, 0] - strain[:, 1], strain[:, 2]) / 2
    peak = max(abs(center) + radius)
    if not np.isfinite(peak) or min(u[inside * 2 + 1] - need) < -1e-5:
        raise ValueError("Unresolved contact")
    return dict(
        contact_travel_mm=max(need),
        contact_force_n=sum(forces),
        closing_force_n=forces @ P[inside, 0] / 30,
        peak_strain_pct=100 * peak,
    )


def measure(arm, base, spring, h=0.24):
    # At +60° rotate the scene back into the arm's coordinates, motion is +Y.
    fixed_base = base.rotate((0, 0, -60))
    upright = spring.rotate((0, 0, -60))
    zone = arm ^ upright
    low, high = zone.bounding_box()[2::3]
    if high - low < 1:
        raise ValueError("Insufficient contact depth")
    mid = (low + high) / 2
    profile = section(upright, mid)
    for z in (low + 0.15, high - 0.15):
        if section(upright, z).symmetric_difference(profile).area > 0.05 * profile.area:
            raise ValueError("Spring is not prismatic over contact height")
    stem = section(upright, 1.1)
    seat = section(fixed_base, 1.1)
    if stem.is_empty or not seat.buffer(0.65).covers(stem.boundary):
        raise ValueError("No retained anchor in base")
    return response(profile, stem, section(arm, mid), high - low, h)
