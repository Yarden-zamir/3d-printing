"""Calculated evidence only. Run with node lab/slots.mjs uv run --project lab/model --locked lab/model/tests/geometry.py."""

import json
import sys
from pathlib import Path

import manifold3d as md

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from examples import ball, bearing, clip, holes
from parts import (
    ball_joint,
    field,
    journal,
    pin,
    screw_hole,
    soft_rivet,
)

M = md.Manifold


def volume(m):
    assert m.status() == md.Error.NoError
    return m.volume()


def diameter(m, z):
    h = m.ray_cast((0, 0, z), (20, 0, z))
    return round(h[0].position[0] * 2, 4)


def block(z, h):
    return M.cube((18, 18, h)).translate((-9, -9, z))


def evidence():
    data = {}
    cards = (holes, clip, bearing, ball)

    def parts(module):
        params = {i["name"]: i["value"] for i in module.PARAMETERS}
        return {k: solid for k, (solid, _) in module.build(**params).parts.items()}

    fasteners, snap, swivel, socket = map(parts, cards)
    plate = fasteners["plate"].translate((11, 0, 0))
    assert diameter(plate, 2) == 3.4 and diameter(plate, 4) == 6.5
    assert volume(plate ^ pin(3, 5)) < 1e-6 < volume(plate ^ pin(3.6, 5))
    data["screw"] = {"bore_mm": diameter(plate, 2), "seat_mm": diameter(plate, 4)}
    seat = fasteners["boss"].translate((-11, 0, 0))
    depth = 9 - seat.ray_cast((0, 0, 10), (0, 0, -1))[0].position[2]
    assert diameter(seat, 5) == 4.2 and depth == 5.5
    assert volume(seat ^ pin(4, 5, 4)) < 1e-6 < volume(seat ^ pin(4, 6, 3))
    data["insert"] = {"pilot_mm": diameter(seat, 5), "depth_mm": depth}
    wall, latch = snap["wall"], snap["latch"]
    assert volume(wall ^ latch) < 1e-6 < volume(wall ^ latch.translate((0, 0, 1)))
    assert all(volume(wall ^ latch.translate((0.8, 0, z))) < 1e-6 for z in range(16))
    data["snap"] = {
        "rest_gap_mm": round(wall.min_gap(latch, 2), 4),
        "release_translation_mm": 0.8,
    }
    axle, ring = swivel["axle"], swivel["bearing"]
    gaps = [axle.min_gap(ring.rotate((0, 0, a)), 1) for a in range(0, 361, 5)]
    assert min(gaps) > 0.29 and volume(axle.translate((0.5, 0, 0)) ^ ring) > 0.1
    data["journal"] = {"min_gap_mm": round(min(gaps), 4), "samples": len(gaps)}
    sphere = socket["ball"]
    cup = socket["east"] + socket["west"]
    poses = [
        sphere.rotate((0, tilt, az))
        for tilt in range(-20, 21, 5)
        for az in range(0, 180, 30)
    ]
    gaps = [cup.min_gap(m, 1) for m in poses]
    assert min(gaps) > 0.28 and volume(sphere.rotate((0, 40, 0)) ^ cup) > 0.1
    assert volume(sphere.translate((0, 0, 2)) ^ cup) > 1
    data["ball"] = {"min_gap_mm": round(min(gaps), 4), "samples": len(gaps)}
    stud, hole = soft_rivet()
    pad = block(3, 2) + stud
    panel = block(0, 3) - hole
    assert volume(pad ^ panel) < 1e-6 < volume(pad.translate((0, 0, 1)) ^ panel)
    assert volume(pad.translate((0, 0, 1)) ^ (block(0, 3) - pin(7, 5, -1))) < 1e-6
    data["rivet"] = {
        "pull_1mm_intersection_mm3": round(volume(pad.translate((0, 0, 1)) ^ panel), 3)
    }
    assert (
        109
        < volume(field(lambda x, y, z: x * x + y * y + z * z - 9, [-4] * 3, [4] * 3))
        < 114
    )
    for call in [
        lambda: field(lambda x, y, z: x * x + y * y + z * z - 9, [-2] * 3, [2] * 3),
        lambda: screw_hole(2),
        lambda: journal(gap=0),
        lambda: ball_joint(swing=90),
    ]:
        try:
            call()
        except ValueError:
            continue
        raise AssertionError("bad parameter accepted")
    return {
        "provenance": "calculated",
        "printed": None,
        "fit_measured": None,
        "data": data,
    }


if __name__ == "__main__":
    print(json.dumps(evidence(), indent=2))
