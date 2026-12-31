"""Orthographic Z-buffer views in design coordinates, using the workshop rasterizer."""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor
from scipy.ndimage import gaussian_filter

if not Path(__file__).with_name("render.py").exists():
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools"))
from render import raster

VIEWS = {
    "front": (0, -1, 0),
    "angle": (0.6, -1, 0.55),
    "top": (0, 0, 1),
    "side": (1, 0, 0),
}


def picture(items, view="angle", size=384):
    """items: list of (mesh in mm, #rrggbb). Camera faces origin. No repairs or hidden seams."""
    eye = np.array(VIEWS[view], float)
    eye /= np.linalg.norm(eye)
    right = np.cross([0, 0, 1], eye) if view != "top" else np.array([1.0, 0, 0])
    right /= np.linalg.norm(right)
    axes = np.array([right, np.cross(right, eye), eye]).T
    projected = [np.asarray(m.vertices) @ axes for m, _ in items]
    lo = np.min([p.min(0) for p in projected], 0)
    hi = np.max([p.max(0) for p in projected], 0)
    n = 2 * size
    factor = 0.88 * n / max(1e-9, (hi - lo)[:2].max())
    d = np.full((n, n), -1e5, np.float32)
    rgb = np.zeros((n, n, 3), np.uint8)
    for (mesh, color), points in zip(items, projected):
        pix = (points - (hi + lo) / 2) * factor + [n / 2, n / 2, 0]
        depth = raster(pix[mesh.faces], n, n)
        rgb[depth > d] = ImageColor.getrgb(color)
        np.maximum(depth, d, out=d)
    mask = d > -1e4
    smooth = gaussian_filter(np.where(mask, d, 0), 1) / np.maximum(
        0.01, gaussian_filter(mask.astype("f"), 1)
    )
    dy, dx = np.gradient(smooth)
    light = np.clip(
        (0.58 * dx + 0.63 * dy + 0.56) / np.sqrt(1 + dx * dx + dy * dy), -0.5, 1
    )
    shade = 0.68 + 0.55 * light
    for shift in (2, 6, 13):
        shade -= 0.10 * np.clip(
            (np.roll(d, (shift, shift), axis=(0, 1)) - d) / shift - 0.55, 0, 1
        )
    pixels = np.clip(rgb * shade[:, :, None], 0, 255).astype(np.uint8)
    pixels[~mask] = [246, 247, 249]
    return Image.fromarray(pixels).resize((size, size), Image.Resampling.LANCZOS)
