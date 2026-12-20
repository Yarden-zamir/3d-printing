# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["trimesh","numpy","pillow","scipy","shapely>=2.1","numba","networkx"]
# ///
"""Recheck the final STL and local Studio job for each workshop label."""

import hashlib
import json
import math
import re
import sys
import zipfile
from pathlib import Path

import numpy as np
import shapely as sh
import trimesh
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, label
from shapely import affinity

here = Path(__file__).resolve().parent
root = here.parents[1]
sys.path.insert(0, str(root / "tools"))
from render import render


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def section(mesh, z):
    cut = mesh.section([0, 0, 1], [0, 0, z])
    if cut is None:
        raise ValueError("No material at " + str(z))
    return sh.build_area(sh.MultiLineString([p[:, :2] for p in cut.discrete]))


def gear_profile(cut, x):
    center = sh.Point(x, 18)
    wheel = max(
        (g for g in sh.get_parts(cut) if sh.Polygon(g.exterior).contains(center)),
        key=lambda g: g.area,
    )
    return sh.Polygon(wheel.exterior)


def teeth(values):
    return int(np.sum(values & ~np.roll(values, 1)))


def points(x, r):
    t = np.arange(7200) * math.tau / 7200
    return x + r * np.cos(t), 18 + r * np.sin(t)


def radii(x):
    return points(x, 12 if x == 26 else 6)


def sample_motion(wheels):
    # A 15 degree pitch on the driver sweeps 30 degrees on the pinion.
    result = []
    for a in np.linspace(0, 15, 151):
        big = affinity.rotate(wheels[0], a, origin=(26, 18))
        small = affinity.rotate(wheels[1], -2 * a, origin=(44, 18))
        result.append((big.distance(small), big.intersection(small).area))
    return min(v[0] for v in result), max(v[1] for v in result)


def moves(code):
    x = y = 0.0
    width = 0.42
    feature = None
    n = 0
    for line in code.splitlines():
        if line.startswith("; FEATURE: "):
            feature = line[11:].strip()
        if line.startswith("; LINE_WIDTH: "):
            width = float(line.split()[-1])
        if line.startswith("M73 L"):
            n = int(line.split()[1][1:])
        if not line.startswith(("G1 ", "G2 ", "G3 ", "G0 ")):
            continue
        args = {
            k: float(t)
            for k, t in re.findall(r"([XYEIJ])(-?[\d.]+)", line.split(";")[0])
        }
        u, v = args.get("X", x), args.get("Y", y)
        if (
            n
            and feature not in (None, "Custom")
            and args.get("E", 0) > 0
            and ("X" in args or "Y" in args)
        ):
            pts = [(x, y)]
            if line[1] in "23" and ("I" in args or "J" in args):
                cx, cy = x + args.get("I", 0), y + args.get("J", 0)
                r = math.hypot(x - cx, y - cy)
                a = math.atan2(y - cy, x - cx)
                arc = math.atan2(v - cy, u - cx) - a
                if line[1] == "3" and arc <= 0:
                    arc += math.tau
                if line[1] == "2" and arc >= 0:
                    arc -= math.tau
                m = max(1, math.ceil(abs(arc) * math.sqrt(20 * r)))
                pts.extend(
                    (
                        cx + r * math.cos(a + i * arc / m),
                        cy + r * math.sin(a + i * arc / m),
                    )
                    for i in range(1, m)
                )
            pts.append((u, v))
            yield n, feature, pts, width
        x, y = u, v


def paths(code, art):
    resolution = 40
    mask = Image.new("L", (64 * resolution, 36 * resolution))
    pen = ImageDraw.Draw(mask)
    lines = list(moves(code))
    top = max(n for n, f, p, w in lines)
    bottom = np.asarray(
        [q for n, f, p, w in lines if n == 1 and f == "Outer wall" for q in p]
    )
    center = (bottom.min(0) + bottom.max(0)) / 2
    if np.max(np.abs(np.ptp(bottom, axis=0) - [64, 36])) > 1.3:
        raise ValueError("Unexpected placement")

    def to_px(x, y):
        return round((x + 32 - center[0]) * resolution), round(
            (18 - y + center[1]) * resolution
        )

    for n, f, p, w in lines:
        if n != top:
            continue
        pix = [to_px(*q) for q in p]
        thick = max(1, round(w * resolution))
        pen.line(pix, fill=255, width=thick)
        # Round the line ends at each extrusion boundary.
        for x, y in [pix[0], pix[-1]]:
            d = (thick - 1) / 2
            pen.ellipse((x - d, y - d, x + d, y + d), fill=255)
    area = np.asarray(mask) > 0
    # Uniformly spaced samples of the final top silhouette, aligned to the perimeter.
    arr = area[::4, ::4]
    yy, xx = np.mgrid[: arr.shape[0], : arr.shape[1]]
    truth = sh.contains_xy(art, xx / 10.0, 36 - yy / 10.0)
    score = np.sum(arr & truth) / np.sum(arr | truth)
    # Identify two large disconnected wheel footprints by their x-extents.
    groups, _k = label(area, np.ones((3, 3)))
    ids = np.argsort(np.bincount(groups.ravel())[1:])[::-1][:2] + 1
    big = groups == ids[0]
    small = groups == ids[1] if len(ids) > 1 else np.zeros_like(big)
    separate = small.sum() > 0.35 * resolution**2 and np.all(
        np.where(big)[1] < 40 * resolution
    )
    # Count each wheel alone. At the pitch point the opposite teeth cross the same circle.
    counts = []
    for x, wheel in zip((26, 44), (big, small)):
        painted = distance_transform_edt(~wheel) <= 0.06 * resolution
        xx, yy = radii(x)
        sampled = painted[
            np.rint((36 - yy) * resolution).astype(int),
            np.rint(xx * resolution).astype(int),
        ]
        # Suppress subpixel edge chatter along the ring, never bridge a visible tooth valley.
        from scipy.ndimage import median_filter

        counts.append(
            teeth(
                median_filter(sampled.astype("uint8"), size=11, mode="wrap").astype(
                    bool
                )
            )
        )
    gap = (
        float((distance_transform_edt(~big)[small].min() - 1) / resolution)
        if separate
        else 0.0
    )
    return mask, {
        "slicedTeeth": counts,
        "topOverlap": round(100 * score, 2),
        "depositedGap": round(gap, 3),
        "layers": top,
        "supports": any(f.startswith("Support") for n, f, p, w in lines),
        "bridges": any("Bridge" in f for n, f, p, w in lines),
    }


def run(job):
    src = job / "model.stl"
    summary = json.loads((job / "official/summary.json").read_text())
    plate = job / "official/simulation.gcode.3mf"
    if sha(src) != summary["stlSha256"] or sha(plate) != summary["outputSha256"]:
        raise ValueError("Stale simulation")
    with zipfile.ZipFile(plate) as z:
        code = z.read("Metadata/plate_1.gcode").decode()
    for txt in [
        "printer_model = Bambu Lab P2S",
        "curr_bed_type = Textured PEI Plate",
        "Bambu TPU for AMS @BBL P2S",
        "enable_support = 0",
        "M83",
        "0.16mm Standard @BBL P2S",
    ]:
        if txt not in code:
            raise ValueError("Settings mismatch " + txt)
    obj = trimesh.load_mesh(src, process=True)
    body = section(obj, 1.6)
    gaps = []
    slot_bounds = []
    for x in [6, 58]:
        gauge = sh.box(x - 1, 12, x + 1, 24)
        gaps.append(gauge.distance(body))
        hole = next(
            sh.Polygon(i)
            for i in body.interiors
            if sh.Polygon(i).contains(sh.Point(x, 18))
        )
        slot_bounds.append([round(v, 3) for v in hole.bounds])
    art = section(obj, 3.48)
    gears = [gear_profile(art, x) for x in (26, 44)]
    count = [teeth(sh.contains_xy(g, *radii(x))) for g, x in zip(gears, [26, 44])]
    motion, interference = sample_motion(gears)
    levels = [
        float(v) for v in re.findall(r"^; Z_HEIGHT: ([0-9.]+)", code, re.MULTILINE)
    ]
    img, measure = paths(code, section(obj, (levels[-1] + levels[-2]) / 2))
    img.resize((1024, 576), Image.Resampling.LANCZOS).save(job / "paths.png")
    render(obj, job / "render.webp", "e9472a", 880, (-0.12, -0.34), case=False)
    # A gross-section proxy, not an allowable load for printed TPU.
    widths = [
        section(obj, h).intersection(sh.LineString([(x, -1), (x, 37)])).length
        for x in [6, 58]
        for h in [0.05, 0.8, 1.6, 2.4, 3.15]
    ]
    area = min(widths) * 3.2
    return dict(
        trial=job.name,
        sha256=sha(src),
        volume=round(obj.volume, 2),
        watertight=bool(obj.is_volume and obj.is_watertight),
        shells=len(obj.split(only_watertight=False)),
        mm=np.round(obj.extents, 3).tolist(),
        slots=slot_bounds,
        strapGap=round(min(gaps), 3),
        minimumSampledWeb=round(min(widths), 3),
        nominalMPaAt10N=round(10 / area, 3),
        teeth=count,
        displayGap=round(gears[0].distance(gears[1]), 3),
        rollingGap=round(motion, 3),
        interference=round(interference, 5),
        seconds=round(summary["seconds"]),
        grams=round(summary["grams"], 2),
        **measure,
    )


if __name__ == "__main__":
    base = Path(sys.argv[1])
    records = []
    for f in sorted(base.glob("[ABCD][123]")):
        record = run(f)
        print(record, flush=True)
        records.append(record)
    if len(records) != 9:
        raise ValueError("Need eight trials and the shorter Blender check")
    (here / "results.json").write_text(json.dumps(records, indent=2) + "\n")
