# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["trimesh","numpy","shapely>=2.1","pillow","scipy","numba","networkx"]
# ///
"""Validate an independent fit task at the layer heights of each actual profile slice."""

import json
import re
import sys
import zipfile
from pathlib import Path

import numpy as np
import shapely as sh
import trimesh
from measure import section, sha

base = Path(sys.argv[1])
gauge = sh.box(-14, -8, 14, 8).buffer(3, quad_segs=128)
records = []
for key in ("K", "R", "V"):
    job = base / ("guard-" + key)
    model = job / "model.stl"
    obj = trimesh.load_mesh(model)
    plate = job / "official/simulation.gcode.3mf"
    info = json.loads((job / "official/summary.json").read_text())
    assert info["stlSha256"] == sha(model) and info["outputSha256"] == sha(plate)
    with zipfile.ZipFile(plate) as z:
        g = z.read("Metadata/plate_1.gcode").decode()
    levels = [float(v) for v in re.findall(r"^; Z_HEIGHT: ([0-9.]+)", g, re.MULTILINE)]
    assert "enable_support = 0" in g and "; FEATURE: Support" not in g
    assert obj.is_volume and len(obj.split(only_watertight=False)) == 1
    clearance = []
    w = []
    for h in np.r_[
        0.03, 1.595, 1.605, 7.599, 7.995, (np.array([0] + levels[:-1]) + levels) / 2
    ]:
        xy = section(obj, h)
        if h < 1.6:
            window = sh.Point(-7, 2)
            assert abs(window.distance(xy) - 5) < 0.005
            assert xy.contains(sh.Point(0, 0))
        else:
            expect = 0.4 + max(h - 7.6, 0)
            gap = gauge.distance(xy)
            assert abs(gap - expect) < 0.005, (key, h, gap)
            clearance.append(gap)
            center = sh.LineString([(18, -8), (18, 8)])
            opening = sh.difference(center, xy).length
            assert abs(opening - 10) < 0.01, (key, h, opening)
            w.append(opening)
    records.append(
        {
            "model": key,
            "sha256": sha(model),
            "size": np.round(obj.extents, 3).tolist(),
            "layers": len(levels),
            "fit": round(min(clearance), 4),
            "exit": round(min(w), 4),
            "grams": round(info["grams"], 2),
            "seconds": round(info["seconds"]),
            "support": False,
            "bridges": g.count("; FEATURE: Bridge"),
            "sampled": len(levels) + 5,
        }
    )
print(records)
Path(__file__).with_name("guard-results.json").write_text(
    json.dumps(records, indent=2) + "\n"
)
