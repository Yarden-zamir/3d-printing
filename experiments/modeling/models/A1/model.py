"""Two to one — flat cable label. All dimensions in millimetres, +Z up.

Run with build123d 0.15 to write model.stl beside this file.
P2S, 0.4 mm nozzle, red Bambu TPU for AMS on textured PEI. Print face up.
"""

from cmath import rect
from math import acos, asin, cos, degrees, pi, radians, sqrt
from pathlib import Path

import build123d as bd


LENGTH, WIDTH, GAUGE = 64.0, 36.0, 3.20
PLAN_RADIUS, LIP_RADIUS = 6.25, 0.96
SLOT_CENTRES = (6.0, 58.0)
SLOT_LEN, SLOT_WIDTH = 14.0, 3.2
Y = WIDTH / 2

RISE = 0.64
MODULE = 1.0
DRIVER, PINION = 24, 12
DRIVE_X, PINION_X = 26.0, 44.0
# A stub cycloidal pair. A short addendum keeps both tip chords over 0.8.
ADDENDUM, DEDENDUM = 0.52 * MODULE, 1.28 * MODULE
ROOT_ROUND = 0.46 * MODULE
TOOTH_ARC = (pi / 2 - 0.50) * MODULE  # thickness at the pitch circle


def xy(z):
    """A point in the complex plane as build123d coordinates."""
    return z.real, z.imag


def arc(a, mid, b):
    return bd.Edge.make_three_point_arc(xy(a), xy(mid), xy(b))


def gear_outline(count, mate):
    """Roll the epicycloid on the pitch circle. The mate's dedendum is radial.

    The generating circle has half the mate's pitch radius, so the paired
    hypocycloid is a straight line. Each flank runs from a tangent root
    fillet to that line, then follows the cycloid up to a circular crest.
    """
    pitch = MODULE * count / 2
    roller = MODULE * mate / 4
    root, tip = pitch - DEDENDUM, pitch + ADDENDUM
    step, half = 2 * pi / count, TOOTH_ARC / (2 * pitch)
    # Radius of the rolling point reaches 'tip' at this roll angle.
    roll = acos(1 - (tip**2 - pitch**2) / (2 * roller * (pitch + roller)))
    turn = asin(ROOT_ROUND / (root + ROOT_ROUND))
    tangent = (root + ROOT_ROUND) * cos(turn)
    assert half + turn < step / 2 and tangent < pitch

    def flank(sign):
        radial = rect(1, -sign * half)
        foot = rect(root, -sign * (half + turn))
        line_start = tangent * radial
        points = []
        for i in range(17):
            u = sign * roll * i / 16
            z = rect(1, u * roller / pitch) * (pitch + roller - rect(roller, u))
            points.append(z * radial)
        edges = [
            bd.Edge.make_tangent_arc(xy(foot), xy(sign * 1j * foot), xy(line_start)),
            bd.Edge.make_line(xy(line_start), xy(points[0])),
            bd.Edge.make_spline([xy(p) for p in points], tangents=[
                xy(radial), xy(radial * rect(1, sign * roll * (roller / pitch + .5)))
            ]),
        ]
        return edges, points[-1]

    lower, a = flank(1)
    upper, b = flank(-1)
    assert abs(b - a) > 0.8, "tip too narrow for two nozzle widths"
    valley = arc(rect(root, half + turn), rect(root, step / 2),
                 rect(root, step - half - turn))
    tooth = lower + [arc(a, tip, b)] + [e.reversed() for e in upper[::-1]] + [valley]
    return bd.Wire([edge.rotate(bd.Axis.Z, i * degrees(step))
                    for i in range(count) for edge in tooth])


def window(inner, outer, inner_span, outer_span, sweep, rounding):
    """One swept opening bounded by four arcs and four tangent corners."""
    a, b, s = radians(inner_span / 2), radians(outer_span / 2), radians(sweep)
    lo, hi = rect(inner, -a), rect(inner, a)
    start, end = rect(outer, s - b), rect(outer, s + b)
    mid = (inner + outer) / 2
    bow = (a + b) / 2
    contour = bd.Wire([
        arc(lo, rect(mid, s * .42 - bow), start),
        arc(start, rect(outer, s), end),
        arc(end, rect(mid, s * .42 + bow), hi),
        arc(hi, inner, lo),
    ])
    return contour.fillet_2d(rounding, contour.vertices())


def wheel(count, mate, phase, spokes, blade, clocking, across_flats):
    rim = gear_outline(count, mate).rotate(bd.Axis.Z, phase)
    holes = [blade.rotate(bd.Axis.Z, clocking + i * 360 / spokes) for i in range(spokes)]
    socket = bd.RegularPolygon(across_flats / sqrt(3), 6, rotation=clocking).face()
    holes.append(socket.fillet_2d(.18, socket.vertices()).outer_wire())
    profile = bd.Face(rim, holes)
    assert profile.is_valid and len(profile.inner_wires()) == spokes + 1
    return bd.extrude(profile, RISE, dir=(0, 0, 1))


def label():
    """Construct one solid in bed coordinates, keeping the slot walls vertical."""
    assert abs(PINION_X - DRIVE_X - MODULE * (DRIVER + PINION) / 2) < 1e-8
    outline = bd.Pos(LENGTH / 2, Y) * bd.RectangleRounded(LENGTH, WIDTH, PLAN_RADIUS)
    base = bd.extrude(outline, GAUGE)
    base = bd.fillet(base.faces().sort_by(bd.Axis.Z)[-1].edges(), LIP_RADIUS)
    hole = bd.extrude(bd.SlotOverall(SLOT_LEN, SLOT_WIDTH, rotation=90), GAUGE + 2)
    base = base - [bd.Pos(x, Y, -1) * hole for x in SLOT_CENTRES]

    # The driver points along +X. A half-pitch rotation puts a valley opposite.
    big = wheel(DRIVER, PINION, 0, 6, window(3.75, 9.1, 30, 45, 24, .74), 10, 3.60)
    small = wheel(PINION, DRIVER, 180 - 180 / PINION, 3,
                  window(2.12, 3.61, 75, 90, -17, .52), 20, 1.86)
    part = base.fuse(bd.Pos(DRIVE_X, Y, GAUGE) * big, bd.Pos(PINION_X, Y, GAUGE) * small)
    assert part.is_valid and len(part.solids()) == 1
    box = part.bounding_box()
    assert box.min.length < 1e-5
    assert (box.size - bd.Vector(LENGTH, WIDTH, GAUGE + RISE)).length < 1e-5
    part.label = "Two to one"
    part.color = "#C92125"
    return part


if __name__ == "__main__":
    body = label()
    output = Path(__file__).with_suffix(".stl")
    if not bd.export_stl(body, output, tolerance=.006, angular_tolerance=radians(4)):
        raise RuntimeError("STL export failed")
    print(f"{len(body.solids())} solid | {body.bounding_box().size} mm | "
          f"{body.volume:.3f} mm³ | {output.name} ({output.stat().st_size:,} bytes)")
