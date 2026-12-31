# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["numpy","trimesh","pillow","scipy","numba"]
# ///
"""Make public, fixed-view illustrations from private STL or 3MF geometry."""

import argparse
import re
import zipfile
from pathlib import Path

import numpy as np
import trimesh
from numba import njit
from PIL import Image
from scipy.ndimage import gaussian_filter


def mesh(path, obj=1):
    if path.suffix.lower() == ".stl":
        return trimesh.load_mesh(path, process=False)
    with zipfile.ZipFile(path) as z:
        source = z.read(f"3D/Objects/object_{obj}.model").decode()
    vertices = re.findall(r'<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"', source)
    faces = re.findall(r'<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"', source)
    if not vertices or not faces:
        raise ValueError(f"No triangle data for {path} object {obj}")
    return trimesh.Trimesh(
        np.asarray(vertices, float), np.asarray(faces, int), process=False
    )


@njit(cache=True)
def raster(tri, width, height):
    depth = np.full((height, width), -1e5, dtype=np.float32)
    for p in tri:
        ax, ay, az = p[0]
        bx, by, bz = p[1]
        cx, cy, cz = p[2]
        dx, dy = bx - ax, by - ay
        ex, ey = cx - ax, cy - ay
        det = dx * ey - dy * ex
        if det >= -1.0e-10:
            continue
        for y in range(
            max(0, int(np.ceil(min(ay, by, cy)))), min(height, int(max(ay, by, cy)) + 1)
        ):
            for x in range(
                max(0, int(np.ceil(min(ax, bx, cx)))),
                min(width, int(max(ax, bx, cx)) + 1),
            ):
                u = ((x - ax) * ey - (y - ay) * ex) / det
                v = (dx * (y - ay) - dy * (x - ax)) / det
                if u >= -1.0e-7 and v >= -1.0e-7 and u + v <= 1.0000001:
                    z = az + (bz - az) * u + (cz - az) * v
                    depth[y, x] = max(depth[y, x], z)
    return depth


def surfaces(tri, width, height, counts):
    """Keep the winning area at each pixel but light the whole model together."""
    if not counts:
        return raster(tri, width, height), None
    area = np.zeros((height, width), dtype=np.uint8)
    depth = raster(tri[:counts[0]], width, height)
    start = counts[0]
    for i, count in enumerate(counts[1:], 1):
        level = raster(tri[start:start + count], width, height)
        area[level > depth] = i
        np.maximum(depth, level, out=depth)
        start += count
    return depth, area


def render(model, path, color, size=800, tilt=(0.20, -0.09), case=True, areas=()):
    # Camera looks at the back. Reorient rather than mirror the design.
    counts = []
    if areas:
        parts = [model, *(mesh(Path(file)) for file, _ in areas)]
        counts = [len(part.faces) for part in parts]
        model = trimesh.util.concatenate(parts)
    v = np.array(model.vertices)
    if case:
        v *= [-1, 1, -1]
    v -= (v.max(0) + v.min(0)) / 2
    rx, ry = tilt
    rot = trimesh.transformations.euler_matrix(ry, rx, 0)[:3, :3]
    view = v @ rot.T
    scale = (size * 2 - 10) / np.ptp(view[:, :2], axis=0).max()
    pix = view * np.array([scale, -scale, scale])
    pix[:, :2] += 5 - pix[:, :2].min(0)
    w, h = np.ceil(pix[:, :2].max(0) + 6).astype(int)
    d, area = surfaces(pix[model.faces], w, h, counts)
    ok = d > -1e4
    # Screen-space shading from actual depth, with a small bevel at etched edges.
    surface = gaussian_filter(np.where(ok, d, 0), 0.85) / np.maximum(
        gaussian_filter(ok.astype("f"), 0.85), 0.01
    )
    gy, gx = np.gradient(surface)
    nz = 1 / np.sqrt(1 + gx * gx + gy * gy)
    key = np.clip((0.69 * gx + 0.62 * gy + 0.37) * nz, 0, 1)
    edge = np.clip((-0.77 * gx - 0.14 * gy + 0.27) * nz, 0, 1)
    shadow = np.zeros_like(d)
    occlusion = np.zeros_like(d)
    for dist in [1, 2, 3, 5, 8, 12, 18, 25, 36]:
        sample = np.roll(d, (dist, int(dist * 1.16)), axis=(0, 1))
        sample[:dist, :] = -1e5
        sample[:, : int(dist * 1.16)] = -1e5
        shadow = np.maximum(
            shadow, np.clip((sample - d - dist * 0.54) / (1 + 0.23 * dist), 0, 1)
        )
        if dist in [2, 5, 12]:
            for direction in [(dist, 0), (-dist, 0), (0, dist), (0, -dist)]:
                occlusion += (
                    np.clip(
                        (np.roll(d, direction, axis=(0, 1)) - d) / dist - 0.26, 0, 1
                    )
                    / 12.0
                )
    yd, xd = np.ogrid[:h, :w]
    light = 0.58 + 1.05 * key + 0.34 * edge - 0.11 * (yd / h) - 0.045 * (xd / w)
    light *= 1 - 0.46 * gaussian_filter(shadow, 1.2) - 0.58 * occlusion
    height = (
        (d / scale) * rot[2, 2]
        + (xd - w / 2) / scale * rot[0, 2]
        - (yd - h / 2) / scale * rot[1, 2]
    )
    high = np.percentile(height[ok], 99)
    if case and high > 4:
        light *= 1 - 0.105 * np.minimum(1, np.maximum(0, (high - height) / 0.55))
    colors = [color, *(paint for _, paint in areas)]
    palette = np.array([list(bytes.fromhex(c)) for c in colors], dtype=float)
    rgb = palette[area] if areas else palette[0]
    pixels = light[:, :, None] * rgb + np.maximum(0, light - 1.04)[:, :, None] * 135
    pixels += np.random.default_rng(801).normal(0, 2.8, (h, w, 1))
    img = Image.fromarray(
        np.dstack([np.clip(pixels, 0, 255), ok * 255]).astype("uint8")
    )
    img = img.resize((w // 2, h // 2), Image.Resampling.LANCZOS)
    path.parent.mkdir(exist_ok=True, parents=True)
    img.save(path, quality=92, method=5)


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("model", type=Path)
    a.add_argument("image", type=Path)
    a.add_argument("--object", type=int, default=1)
    a.add_argument("--size", type=int, default=800)
    a.add_argument("--color", default="ed4b31")
    a.add_argument("--area", action="append", nargs=2, metavar=("STL", "HEX"), default=[])
    a.add_argument("--flat", action="store_true")
    a.add_argument("--part", action="store_true")
    args = a.parse_args()
    render(
        mesh(args.model, args.object),
        args.image,
        args.color,
        args.size,
        (0, 0) if args.flat else (0.23, -0.11),
        not args.part,
        args.area,
    )
