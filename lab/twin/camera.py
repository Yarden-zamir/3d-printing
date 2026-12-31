# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "opencv-python-headless==5.1.0.95"]
# ///
"""One pose for the chamber camera of a P2S.

The head moves in X and Y and the plate sinks, so the layer being printed always lies in the same plane of the picture.
World: X and Y of the plate in mm, Z measured from the nozzle plane, so a point at height z sits at z - top."""
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial import cKDTree

SIZE = (960, 540)


def rotation(v):
    a = np.linalg.norm(v)
    if a < 1e-12: return np.eye(3)
    k = v / a; K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]); return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K


def look(eye, at, roll=0.0):
    z = np.subtract(at, eye, dtype=float); z /= np.linalg.norm(z); x = np.cross(z, [0, 0, 1.0]); x /= np.linalg.norm(x); y = np.cross(z, x); R = np.array([x, y, z])
    a = np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1)); w = np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]]); return w * (a / (2 * np.sin(a) + 1e-12))


def project(p, pts):
    """p: eye x y z, rotation vector, focal length, two lens terms, picture centre. The lens is wide: angle maps to radius."""
    q = (pts - p[:3]) @ rotation(p[3:6]).T; r = np.hypot(q[:, 0], q[:, 1]) + 1e-9; t = np.arctan2(r, q[:, 2]); d = p[6] * t * (1 + p[7] * t ** 2 + p[8] * t ** 4)
    return np.column_stack([p[9] + d * q[:, 0] / r, p[10] + d * q[:, 1] / r]), q[:, 2]


def edges(uv, bins):
    """Highest and lowest picture row of a shape in each 8-pixel column, and its left and right end."""
    b = np.floor(uv[:, 0] / 8).astype(int); ok = (b >= 0) & (b < bins) & np.isfinite(uv[:, 1]); hi = np.full(bins, np.inf); lo = np.full(bins, -np.inf)
    np.minimum.at(hi, b[ok], uv[ok, 1]); np.maximum.at(lo, b[ok], uv[ok, 1]); return hi, lo


def fit(shapes, masks, start):
    """shapes: 3D points of what should be there for some frames. masks: the pixels where that colour is seen.
    start: from `landmarks`. Compares outlines column by column, so it is fast and does not depend on how dense the points are."""
    bins = SIZE[0] // 8; seen = []
    for m in masks: y, x = np.nonzero(m); seen.append((*edges(np.column_stack([x, y]).astype(float), bins), x.min(), x.max()))
    def cost(p):
        out = []
        for s, (hi, lo, a, b) in zip(shapes, seen):
            uv, depth = project(p, s); h, l = edges(uv, bins); both = np.isfinite(h) & np.isfinite(hi); h, l = np.where(both, h, 0), np.where(both, l, 0)
            out += [np.where(both, h - np.where(both, hi, 0), 0), np.where(both, l - np.where(both, lo, 0), 0), 3 * np.array([np.nanmin(uv[:, 0]) - a, np.nanmax(uv[:, 0]) - b])]
        return np.concatenate([np.clip(np.nan_to_num(np.concatenate(out), nan=50), -50, 50), (p[7:9]) * 5, (p[9:11] - np.divide(SIZE, 2)) / 10])
    # Every parameter moves in its own unit, and starts at 1 so that the step of the derivative is never zero.
    unit = np.array([20, 20, 20, .1, .1, .1, 50, .1, .1, 20, 20]); at = lambda q: start + (q - 1) * unit
    r = least_squares(lambda q: cost(at(q)), np.ones(11), loss='soft_l1', f_scale=3.0, diff_step=2e-3, max_nfev=300); r.x = at(r.x); return r


def landmarks(X, U, weight):
    """First pose from a few points that a person can name: plate corners and first-layer corners. The camera looks along +X from the front left."""
    best = None
    for e in [(x, y, q) for x in (-60, -20) for y in (-20, 40, 110) for q in (20, 50, 90)]:
        s = np.r_[e, look(e, (128, 128, -10)), 550, 0, 0, SIZE[0] / 2, SIZE[1] / 2]
        r = least_squares(lambda p: np.r_[((project(p, X)[0] - U) * weight[:, None]).ravel(), p[7:9] * 5, (p[9:11] - np.divide(SIZE, 2)) / 10], s, x_scale=np.r_[20, 20, 20, .1, .1, .1, 50, .1, .1, 20, 20], max_nfev=200)
        if best is None or r.cost < best.cost: best = r
    return best
