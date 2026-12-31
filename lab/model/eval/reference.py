"""Positive controls: two parameterizations, native B-rep and mesh booleans. Never supplied to entrants."""

from math import asin, cos, radians, sin

import manifold3d as md
import numpy as np
from fixtures import ROLES, SOFT, box, mesh, rod


def controls(obj, stage, cad=False, fault=""):
    if cad:
        import cadquery as cq

        def B(w, d, h, x=0, y=0, z=0):
            return cq.Solid.makeBox(w, d, h, (x - w / 2, y - d / 2, z))

        def R(d, h, z=0, x=0, y=0):
            return cq.Solid.makeCylinder(d / 2, h, (x, y, z))

        def oval(x, y, z, a, b, c):
            # Different body construction: exact spheres with organic overlaps.
            return cq.Solid.makeSphere(a, (x, y, z), angleDegrees1=-90).rotate(
                (x, y, z), (x, y, z + 1), 137
            )

        def tooth(x):
            s = 1 if x > 0 else -1
            pts = [(x - s * 0.6, 7.6), (x + s * 0.5, 5.4), (x + s * 0.5, 7.6)]
            return (
                cq.Workplane("XZ", origin=(0, 4, 0))
                .polyline(pts)
                .close()
                .extrude(8)
                .val()
            )
    else:
        B, R = box, rod

        def oval(x, y, z, a, b, c):
            return md.Manifold.sphere(1, 48).scale((a, b, c)).translate((x, y, z))

        def tooth(x):
            s = 1 if x > 0 else -1
            pts = [(x - s * 0.6, 7.6), (x + s * 0.5, 5.4), (x + s * 0.5, 7.6)]
            if s < 0:
                pts.reverse()
            return (
                md.CrossSection([pts])
                .extrude(8)
                .rotate((90, 0, 0))
                .translate((0, 4, 0))
            )

    parts = {}

    def put(name, shape):
        if cad:
            import io
            import tempfile
            from pathlib import Path

            import trimesh

            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "solid.stl"
                shape.clean().exportStl(
                    str(path), 0.02, 0.12, relative=False, parallel=False
                )
                parts[name] = trimesh.load_mesh(
                    io.BytesIO(path.read_bytes()), file_type="stl", process=False
                )
        else:
            parts[name] = mesh(shape)

    def add(a, b):
        return a.fuse(b) if cad else a + b

    def cut(a, b):
        return a.cut(b) if cad else a - b

    d = {
        "parts": {
            name: {"material": "TPU" if name in SOFT else "PETG", "print": [0, 0, 0]}
            for name in ROLES[obj]
        },
        "joints": [],
        "mates": [],
        "loads": [],
    }
    if obj == "case":
        w = (42 if stage else 36) + (3.4 if cad else 3)
        depth = 25.3 if cad else 25
        a = w / 2 + 3
        tray = cut(B(2 * a, depth + 6, 17), B(w, depth, 16, z=3))
        lid = B(2 * a + 3, depth + 6, 2, z=17)
        for s in [-1, 1]:
            tray = cut(tray, B(2, 10, 3, a * s, 0, 5))
            clip = B(1.2, 8, 12, s * (a + 0.9), 0, 5.4)
            if fault != "unlatched":
                clip = add(clip, tooth(s * a))
            lid = add(lid, clip)
        if stage == 2 and fault != "port":
            tray = cut(tray, B(9, 12, 5, 0, -15, 6.5))
        put("tray", tray)
        put("lid", lid)
        put("bumper", B(w - 0.6, depth - 0.6, 2, z=3 if fault != "float" else 1))
        d["parts"]["lid"]["print"] = [180, 0, 0]
        d.update(
            mates=[["tray", "lid", 0], ["bumper", "tray", 0], ["bumper", "fixture", 0]],
            release=[17, 7.6, 1.15 if fault != "jam" else 0.2],
            joints=[["tray", "lid", "prismatic", [0, 24]]],
            loads=[["lid", [0, 0, 19], [0, 0, 10]]],
        )
    if obj == "gauge":
        r = 7 if stage else 6
        hole = r + (0.7 if cad else 0.6)

        def bore(p):
            return cut(p, R(hole if fault != "bore" else r - 0.5, 20, -1))

        base = bore(B(43, 84, 3, 12, 0))

        def end(p):
            return p.rotate((0, 0, 0), (0, 0, 1), 60) if cad else p.rotate((0, 0, 60))

        if cad:
            # Shallow arch restrained on two keyed seats.
            lower = [(13, 4.9), (24, 3.84), (28, 3.84), (39, 4.9)]
            spring = (
                cq.Workplane("XY", origin=(0, 0, 3.3))
                .polyline(lower + [(x, y + 1.2) for x, y in reversed(lower)])
                .close()
                .extrude(5)
                .val()
            )
            for x in (13, 39):
                spring = add(spring, B(3, 4, 8.3, x, 6.4))
                base = cut(base, end(B(3.4, 4.4, 5, x, 6.4, -1)))
        else:
            # A straight leaf with a contact bead and a keyed foot.
            spring = (
                B(4, 4, 8.3, 13, 6.4)
                + B(18, 1.4, 5, 23, 6, 3.3)
                + R(3.2, 5, 3.3, 32, 5.2)
            )
            base = cut(base, end(B(4.4, 4.4, 5, 13, 6.4, -1)))
        for stop in [63, -42] if stage == 2 and fault != "reverse" else [63]:
            radius = 10.2 if stop > 0 else 20
            t = radians(stop) + np.sign(stop) * asin(6 / radius)
            if fault == "blocked":
                t = radians(35)
            base = add(base, R(4, 5.6, 2.8, radius * cos(t), radius * sin(t)))
        put("base", base)
        put("arm", bore(add(R(15, 5, 3.4), B(37, 8, 5, 18.5, 0, 3.4))))
        put("dial", bore(add(R(16, 4.8, 8.8), B(30, 10, 4.8, -15, 0, 8.8))))
        put("spring", end(spring) if fault != "idle" else R(6, 8.2, 0, 28, -20))
        d["parts"]["spring"]["print"] = [180, 0, 0]
        d.update(
            mates=[
                ["arm", "fixture", 0.4],
                ["dial", "fixture", 0.4],
                ["base", "fixture", 0],
                ["spring", "base", 0.2],
            ],
            joints=[
                ["base", "arm", "revolute", [-38 if stage == 2 else 0, 60]],
                ["base", "dial", "revolute", [-45, 45]],
            ],
            loads=[["arm", [30, 0, 6], [0, 5, 0]]],
        )
    if obj == "stand":
        width = 60 if stage else 46
        deck = B(84, 43, 4, z=29)
        pad = B(width + 2, 28, 3, z=33)
        for s, name in ((-1, "west"), (1, "east")):
            foot = B(
                10 if fault != "heavy" else 18, 48 if fault != "tip" else 28, 29, s * 36
            )
            if stage == 2 and s < 0 and fault != "tunnel":
                foot = cut(foot, B(26, 14, 10, -36, 0, 5))
            for y in (-14, 14):
                foot = add(foot, R(4, 3.2, 28.9, s * 36, y))
                deck = cut(deck, R(4.6, 6, 28, s * 36, y))
            put(name, foot)
            deck = cut(deck, R(6.6, 6, 28, s * 16))
            if fault != "loose":
                pad = add(pad, R(6, 3, 30.1, s * 16))
        put("pad", pad)
        put("deck", deck)
        d.update(
            mates=[
                ["west", "deck", 0],
                ["east", "deck", 0],
                ["pad", "deck", 0],
                ["pad", "fixture", 0],
            ],
            loads=[["pad", [0, 0, 36], [0, 7, -20]]],
        )
    if obj == "pet":
        diameter = (9 if stage else 8) + 0.6
        head = oval(0, 0, 15, 14.8, 13, 15)
        for s in (-1, 1):
            head = add(
                head,
                oval(
                    s * 8, -(12 if stage == 2 and fault != "flat" else 9), 13, 5.1, 5, 5
                ),
            )
            head = add(head, oval(s * 5, -12, 20.6, 2.6, 2.6, 3))
            if stage == 2 and fault != "crest":
                head = add(head, oval(7 * s, 0, 29, 5, 4, 7))
                head = add(head, oval(9 * s, 0, 35, 5, 4, 6))
        if cad and stage < 2:
            head = cut(head, B(70, 70, 20, z=29))
        head = cut(head, B(70, 70, 20, z=-17))
        head = cut(head, R(diameter, 11.5 if fault != "roof" else 40, -1))
        if fault == "tail":
            head = add(head, B(4, 16, 5, 0, 13, 5))
        put("head", head)
        d.update(
            mates=[["head", "fixture", 0]],
            joints=[["fixture", "head", "revolute", [-60, 60]]],
        )
    return parts, d
