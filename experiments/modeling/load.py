# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["trimesh","numpy","pillow","scipy","shapely>=2.1","numba","networkx"]
# ///
"""Comparative plane-stress check of the solid strap-label web. No physical load rating."""

import json
import sys
from pathlib import Path

import numpy as np
import scipy.sparse as sp
import shapely as sh
import trimesh
from measure import section
from scipy.sparse.linalg import spsolve
from scipy.spatial import Delaunay


def elements(boundary, step):
    # Interior lattice, with the actual slot perimeters and outline resampled at the mesh step.
    border = []
    for ring in [boundary.exterior, *boundary.interiors]:
        n = int(np.ceil(ring.length / step))
        border.extend(
            sh.get_coordinates(
                sh.line_interpolate_point(ring, np.arange(n) / n, normalized=True)
            )
        )
    y, x = np.mgrid[0:36:step, 0:64:step]
    valid = sh.contains_xy(boundary.buffer(-step * 0.55), x, y)
    xy = np.vstack((np.c_[x[valid], y[valid]], np.array(border)))
    tri = Delaunay(xy).simplices
    mid = xy[tri].mean(axis=1)
    tri = tri[sh.contains_xy(boundary, mid[:, 0], mid[:, 1])]
    keep, inverse = np.unique(tri, return_inverse=True)
    return xy[keep], inverse.reshape(-1, 3)


def solve(geometry, step):
    xy, tri = elements(geometry, step)
    coords = xy[tri]
    gradient = np.linalg.inv(
        np.concatenate((np.ones((len(tri), 3, 1)), coords), axis=2)
    )
    areas = (
        np.linalg.det(np.concatenate((np.ones((len(tri), 3, 1)), coords), axis=2)) * 0.5
    )
    if np.any(areas <= 0) or abs(areas.sum() / geometry.area - 1) > 0.003:
        raise ValueError("Mesh area mismatch")
    b = np.zeros((len(tri), 3, 6))
    b[:, 0, 0::2] = gradient[:, 1, :]
    b[:, 1, 1::2] = gradient[:, 2, :]
    b[:, 2, 0::2] = gradient[:, 2, :]
    b[:, 2, 1::2] = gradient[:, 1, :]
    nu = 0.42
    D = 100 / (1 - nu * nu) * np.array([[1, nu, 0], [nu, 1, 0], [0, 0, (1 - nu) / 2]])
    stiffness = (areas * 3.2)[:, None, None] * (b.transpose(0, 2, 1) @ D @ b)
    ids = (2 * tri[:, :, None] + np.arange(2)).reshape(-1, 6)
    rows, columns = np.broadcast_arrays(ids[:, :, None], ids[:, None, :])
    matrix = sp.coo_matrix(
        (stiffness.ravel(), (rows.ravel(), columns.ravel())), shape=(xy.size, xy.size)
    ).tocsr()

    def edge(x):
        return np.flatnonzero((abs(xy[:, 0] - x) < 0.005) & (abs(xy[:, 1] - 18) <= 4.5))

    left, right = edge(4.4), edge(59.6)
    if min(len(left), len(right)) < 8:
        raise ValueError("Bearing edge missing")
    restrained = np.r_[left * 2, 2 * left[np.argmin(abs(xy[left, 1] - 18))] + 1]
    free = np.setdiff1d(np.arange(xy.size), restrained)
    f = np.zeros(xy.size)
    f[2 * right] = 10 / len(right)
    u = np.zeros(xy.size)
    u[free] = spsolve(matrix[free, :][:, free], f[free])
    reactions = matrix @ u - f
    if abs(np.sum(reactions[2 * left]) + 10) > 0.0001 or not np.isfinite(u).all():
        raise ValueError("Equilibrium")
    a, bnormal, shear = (D @ b @ u[ids][..., None])[:, :, 0].T
    vm = np.sqrt(a * a - a * bnormal + bnormal * bnormal + 3 * shear**2)
    order = np.argsort(vm)
    fraction = np.cumsum(areas[order]) / areas.sum()
    p99 = float(np.interp(0.99, fraction, vm[order]))
    return {
        "spacing": step,
        "elements": len(tri),
        "area": round(areas.sum(), 3),
        "p99MPa": round(p99, 4),
        "extensionMM": round(float(np.mean(u[right * 2])), 4),
        "reactionN": round(-np.sum(reactions[2 * left]), 4),
    }


if __name__ == "__main__":
    root = Path(sys.argv[1])
    out = {}
    for job in sorted(root.glob("[ABCD][123]")):
        shape = section(trimesh.load_mesh(job / "model.stl"), 1.60)
        out[job.name] = [solve(shape, step) for step in (0.65, 0.38)]
        print(job.name, out[job.name], flush=True)
    Path(__file__).with_name("load-results.json").write_text(
        json.dumps(out, indent=2) + "\n"
    )
