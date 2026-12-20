"""Two to one | CadQuery 2.8 | all dimensions in mm.

Run with Python to write model.stl alongside this file.
The gear outlines are for a fixed, single-height relief.
"""

from math import acos, asin, atan2, cos, pi, radians, sin, sqrt, tan
from pathlib import Path

import cadquery as cq

LENGTH, WIDTH, THICKNESS = 64.0, 36.0, 3.20
CORNER, TOP_ROUND, BED_BEVEL = 6.4, 0.64, 0.24
SLOTS = [(6.0, 18.0), (58.0, 18.0)]
SLOT_WIDTH, SLOT_LENGTH, LIP = 3.2, 14.0, 0.40
MODULE, RISE = 1.0, 0.64
DRIVER, PINION = (26.0, 18.0), (44.0, 18.0)
Z_AXIS = (0, 0, 1)
ORIGIN = (0, 0, 0)


def plate():
    """Full-size straight throats with eased entrances on both faces."""
    blank = (cq.Workplane("XY").box(LENGTH, WIDTH, THICKNESS, centered=False)
             .edges("|Z").fillet(CORNER).faces(">Z").edges().fillet(TOP_ROUND))
    punches = (cq.Workplane("XY", origin=(0, 0, -1)).pushPoints(SLOTS)
               .slot2D(SLOT_LENGTH, SLOT_WIDTH, angle=90).extrude(THICKNESS + 2))
    blank = blank.cut(punches).faces("<Z").edges().chamfer(BED_BEVEL)
    for x, y in SLOTS:
        lip = cq.selectors.BoxSelector(
            (x - SLOT_WIDTH, y - SLOT_LENGTH / 2 - 1, THICKNESS - 0.01),
            (x + SLOT_WIDTH, y + SLOT_LENGTH / 2 + 1, THICKNESS + 0.01))
        blank = blank.edges(lip).fillet(LIP)
    return blank.val()


def polar(radius, angle, center=(0.0, 0.0)):
    return center[0] + radius * cos(angle), center[1] + radius * sin(angle)


def tooth_flank(pitch, shoulder_width, taper_deg, root_blend):
    """One flank, from root to crest. The pitch circle sets the tooth spacing.

    Two straight segments meet at a rounded shoulder. A broad root blend and
    a blunt nose leave room for a 0.4 mm bead. These are stylized teeth.
    """
    root, tip = pitch - 1.54 * MODULE, pitch + MODULE
    nose, shoulder_round = 0.23, 0.8
    joint = (pitch - 0.10, shoulder_width / 2)
    a = radians(taper_deg)
    b = atan2(joint[1] - 0.25, tip - joint[0])

    # Centers of the tangent arcs lie on circles offset from root and tip.
    def tangent_center(slope, radius, offset):
        intercept = joint[0] * sin(slope) + joint[1] * cos(slope)
        return asin((intercept + offset) / radius) - slope

    lo = tangent_center(a, root + root_blend, root_blend)
    hi = tangent_center(b, tip - nose, -nose)
    bottom = polar(root + root_blend, lo)
    top = polar(tip - nose, hi)
    distance = shoulder_round * tan((b - a) / 2)
    entry = polar(-distance, -a, joint)
    bend = polar(-shoulder_round, pi / 2 - a, entry)
    leave = polar(distance, -b, joint)
    # Each tuple is a line (two points) or a circular arc (three).
    start = polar(root, lo)
    foot = polar(root_blend, 1.5 * pi - a, bottom)
    crown = polar(nose, pi / 2 - b, top)
    end = polar(tip, hi)
    return root, tip, lo, hi, [
        (start, polar(root_blend, (pi + lo + 1.5 * pi - a) / 2, bottom), foot),
        (foot, entry),
        (entry, polar(shoulder_round, pi / 2 - (a + b) / 2, bend), leave),
        (leave, crown),
        (crown, polar(nose, (pi / 2 - b + hi) / 2, top), end)]


def outline(teeth, phase_deg, shoulder_width, taper_deg, root_blend):
    pitch = MODULE * teeth / 2
    root, tip, lo, hi, flank = tooth_flank(pitch, shoulder_width, taper_deg, root_blend)
    pitch_angle = 2 * pi / teeth
    edges = []
    for index in range(teeth):
        t = radians(phase_deg) + index * pitch_angle

        def side(point, sign):
            x, y = point
            return x * cos(t) - sign * y * sin(t), x * sin(t) + sign * y * cos(t)

        for sign in (-1, 1):
            for segment in flank:
                points = [side(p, sign) for p in segment]
                make = cq.Edge.makeLine if len(points) == 2 else cq.Edge.makeThreePointArc
                edges.append(make(*points))
        for r, start, middle, end in (
                (tip, t - hi, t, t + hi),
                (root, t + lo, t + pitch_angle / 2, t + pitch_angle - lo)):
            edges.append(cq.Edge.makeThreePointArc(*(polar(r, u) for u in (start, middle, end))))
    return cq.Wire.assembleEdges(edges)


def window(count, inner, outer, spoke, offset, blend):
    """Boundary of one swept opening between two constant-width circular spokes."""
    step = 2 * pi / count

    def angle(r, side):
        curve = offset + side * spoke / 2
        return acos((r * r + offset**2 - curve**2) / (2 * r * offset))

    def arc(r):
        return angle(r, 1), step + angle(r, -1)

    ai, bi = arc(inner)
    ao, bo = arc(outer)
    middle = (inner + outer) / 2
    am, bm = arc(middle)
    wire = (cq.Workplane("XY").moveTo(*polar(inner, ai))
            .threePointArc(polar(inner, (ai + bi) / 2), polar(inner, bi))
            .threePointArc(polar(middle, bm), polar(outer, bo))
            .threePointArc(polar(outer, (ao + bo) / 2), polar(outer, ao))
            .threePointArc(polar(middle, am), polar(inner, ai)).close().val())
    return wire.fillet2D(blend, wire.Vertices())


def wheel(rim, center, cutout, count, angle, across_flats, hex_angle):
    socket = cq.Wire.makePolygon([
        polar(across_flats / sqrt(3), radians(hex_angle + i * 60)) for i in range(6)
    ], close=True)
    windows = [cutout.rotate(ORIGIN, Z_AXIS, angle + i * 360 / count) for i in range(count)]
    relief = cq.Solid.extrudeLinear(rim, [socket, *windows], (0, 0, RISE))
    return relief.translate((*center, THICKNESS))


def build():
    base = plate()
    # A tooth on the line of centers faces the pinion's half-pitch valley.
    driver = wheel(outline(24, 0, 0.95, 2, 0.68), DRIVER,
                   window(6, 4.0, 8.85, 1.80, 7.0, 0.83), 6, 0, 3.85, 0)
    pinion = wheel(outline(12, 15, 0.89, 0, 0.58), PINION,
                   window(3, 2.12, 3.42, 1.28, 3.4, 0.52).mirror("XZ"),
                   3, -20, 1.96, 30)
    part = base.fuse(driver, pinion)
    assert part.isValid() and len(part.Solids()) == 1
    return part


if __name__ == "__main__":
    model = build()
    for x, y in SLOTS:
        gauge = cq.Solid.makeBox(2, 12, 8, (x - 1, y - 6, -1))
        gap = model.distance(gauge)
        print(f"Strap at x={x:g} mm has {gap:.4f} mm minimum clearance")
        assert gap > 0.43
    print(f"Solid volume {model.Volume():.3f} mm³")
    path = Path(__file__).with_name("model.stl")
    if not model.exportStl(str(path), tolerance=0.006, angularTolerance=0.15, relative=False):
        raise OSError(f"STL export failed for {path}")
    print(path, path.stat().st_size, "bytes")
