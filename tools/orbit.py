# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["numpy","trimesh","pillow","scipy","numba"]
# ///
"""Render photographic turntables. The output contains color, illumination and alpha, never depth."""
import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path
from time import monotonic
import numpy as np
from numba import njit
from PIL import Image
from render import mesh, raster

root = Path(__file__).resolve().parents[1]
read = lambda key: json.loads((root / f"data/{key}.json").read_text())
files = read("private-files")
models = {m["id"]: m for m in [*read("cases"), *read("studies")]}


def original(key):
    if key in files:
        spec = files[key]
        rel = spec["geometry"]
        path = root / "private/archive" / rel
        if hashlib.sha256(path.read_bytes()).hexdigest() != spec["sha256"][rel]:
            raise ValueError("Unexpected private geometry for " + key)
        model = mesh(path, spec["objectId"])
    else:
        sample = key.split("-")[-1].upper()
        rel = "runs/" + sample if key.startswith("two-to-one-") else "guard-" + sample
        model = mesh(root / "private/bench" / rel / "model.stl")
    if not np.allclose(model.extents, models[key]["mm"], atol=0.011):
        raise ValueError((key, model.extents, models[key]["mm"]))
    v = np.array(model.vertices, dtype=np.float32)
    v -= 0.5 * (v.min(0) + v.max(0))
    if key in files:
        v *= [-1, 1, -1]
    return v, np.asarray(model.faces, dtype=np.uint32)


@njit(cache=True, fastmath=True)
def shade(z, scale):
    """Studio light from two directions, fill and rim on a transparent ground."""
    h, w = z.shape
    rgba = np.zeros((h, w, 4), np.uint8)
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            p = z[y, x]
            if p < -1e4:
                continue
            dx = (min(2., max(-2., z[y, x + 1] - p)) - min(2., max(-2., z[y, x - 1] - p))) * .5
            dy = (min(2., max(-2., z[y + 1, x] - p)) - min(2., max(-2., z[y - 1, x] - p))) * .5
            inv = 1. / np.sqrt(1 + dx * dx + dy * dy)
            left = max(0., (.66 * dx + .58 * dy + .49) * inv)
            right = max(0., (-.76 * dx + .45 * dy + .43) * inv)
            edge = max(0., (-dy + .2) * inv)
            occlusion = 0.
            for k in (1, 3, 7, 14):
                r = int(k * scale + 1)
                if r <= x < w - r and r <= y < h - r:
                    for v in (z[y, x - r], z[y - r, x], z[y, x + r], z[y + r, x]):
                        occlusion += max(0., min(1., (v - p) * 2. / r))
            ambient = (.96 - .11 * y / h - .04 * x / w) * max(.44, 1. - occlusion * .047)
            base = .51 + .21 * edge + .17 * inv
            a = (base + 1.19 * left + .18 * right) * ambient
            b = (base + 1.16 * right + .18 * left) * ambient
            rgba[y, x, 0] = min(255, int(143 * a))
            rgba[y, x, 1] = min(255, int(143 * (.6 * a + .4 * b)))
            rgba[y, x, 2] = min(255, int(143 * b))
            rgba[y, x, 3] = 255
    return rgba


def image(v, faces, width, height, yaw, pitch, aa):
    a, b = np.deg2rad([yaw, pitch])
    c, s, t, u = np.cos(a), np.sin(a), np.cos(b), np.sin(b)
    rot = np.array([[c, 0, s], [-u * s, -t, u * c], [-t * s, u, t * c]], dtype=np.float32)
    pix = (v @ rot.T) * (aa * height * .965)
    pix[:, 0] += width * aa / 2
    pix[:, 1] += height * aa / 2
    z = raster(pix[faces], width * aa, height * aa)
    out = Image.fromarray(shade(z, height * aa / 630.))
    return out.resize((width, height), Image.Resampling.LANCZOS) if aa != 1 else out


def pack(key, v, faces):
    # Separate local companion. No path in the static build points here.
    dest = root / ".local/Studio/models"
    dest.mkdir(parents=True, exist_ok=True)
    data = np.array([len(v), len(faces)], dtype="<u4").tobytes()
    data += v.astype("<f4").tobytes() + faces.astype("<u4").tobytes()
    b64 = base64.b64encode(gzip.compress(data, compresslevel=4, mtime=0)).decode()
    (dest / f"{key}.js").write_text(f'window.workshopMesh("{key}","{b64}");\n')


def bake(key, dest, local, overwrite):
    then = monotonic()
    v, faces = original(key)
    if local:
        pack(key, v, faces)
    v /= np.linalg.norm(np.ptp(v, axis=0))
    thin = models[key]["mm"][0] < models[key]["mm"][1] * .6
    for part, height, columns, views in [
        ("spin", 480, 8, [(k * 7.5, 0) for k in range(48)]),
        ("orbit", 320, 12, [(k * 15, pitch) for pitch in [-75, -50, -25, 25, 50, 75] for k in range(24)]),
        ("inspect", 1152, 3, [(0, 0), (180, 0), (90, 0), (270, 0), (0, 90), (0, -90)]),
    ]:
        path = dest / f"{key}-{part}.webp"
        if not overwrite and path.exists():
            continue
        width = height * 3 // 5 if thin else height
        sheet = Image.new("RGBA", (width * columns, height * (len(views) // columns)))
        for i, (yaw, pitch) in enumerate(views):
            frame = image(v, faces, width, height, yaw, pitch, 2)
            sheet.paste(frame, (i % columns * width, i // columns * height))
        sheet.save(path, format="WEBP", method=4, quality=90 if part == "inspect" else 79)
    print(key, "done", round(monotonic() - then, 1), "s", flush=True)


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("ids", nargs="*")
    args.add_argument("--private-viewer", action="store_true")
    args.add_argument("--dest", type=Path, default=root / ".local/proofs")
    args.add_argument("--replace", action="store_true")
    args.add_argument("--shard", type=int, default=0)
    args.add_argument("--workers", type=int, default=1)
    cfg = args.parse_args()
    cfg.dest.mkdir(parents=True, exist_ok=True)
    for name in (cfg.ids or list(models))[cfg.shard::cfg.workers]:
        bake(name, cfg.dest, cfg.private_viewer, cfg.replace)
