"""Two to one. Run with build123d 0.15 and SciPy to write the adjacent models."""

from cmath import phase, rect
from dataclasses import dataclass
from math import pi, sqrt
from pathlib import Path

import build123d as bd
from scipy.optimize import brentq


# Millimetres. Origin at the lower left of the rectangular envelope, bed at Z=0.
WIDTH, HEIGHT, BODY, RAISE = 64.0, 36.0, 3.20, 0.64
CORNER, SHOULDER = 6.0, 0.80
STRAP_WIDTH, STRAP_THICKNESS = 12.0, 2.0
END_ALLOWANCE, SIDE_ALLOWANCE = 1.0, 0.60  # per side, before rounding
SLOT_LENGTH = STRAP_WIDTH + 2 * END_ALLOWANCE
SLOT_WIDTH = STRAP_THICKNESS + 2 * SIDE_ALLOWANCE
SLOT_INSET, MIDLINE = 6.0, HEIGHT / 2

MODULE, DRIVER_X = 1.0, 26.0
ADDENDUM = MODULE
PITCH_TRIM = 0.58  # removed from each tooth's total circular thickness
ROOT_SPACE = 0.60  # radial space below an opposing tip
ROOT_FILLET = 0.45
ROLL_FRACTION = 0.45  # rolling circle radius / receiving pitch radius
SOCKET_FILLET = 0.16


@dataclass(frozen=True)
class Wheel:
    teeth: int
    spokes: int
    socket: float  # circumradius of the hexagonal imprint
    hub: float     # outer radius of the hub
    rim: float     # radial thickness under the tooth roots
    spoke: float   # width normal to the curved centreline
    bend: float    # signed radius of the centreline
    blend: float   # radius at window corners
    clock: float   # spoke orientation, degrees

    @property
    def pitch(self):
        return self.teeth * MODULE / 2

    @property
    def root(self):
        return self.pitch - ADDENDUM - ROOT_SPACE


DRIVER = Wheel(24, 6, 2.38, 3.90, 1.78, 2.06, 6.50, 0.83, 7)
PINION = Wheel(12, 3, 1.04, 1.96, 1.12, 1.20, -2.55, 0.53, 20)
PINION_X = DRIVER_X + DRIVER.pitch + PINION.pitch


def xy(p):
    """Use complex numbers for rotations in the sketch plane."""
    return p.real, p.imag


def arc(start, end, centre=0j):
    """Short circular arc, through the bisector of its two radii."""
    mid = centre + rect(abs(start - centre), phase(start + end - 2 * centre))
    return bd.Edge.make_three_point_arc(xy(start), xy(mid), xy(end))


def teeth(wheel, mate):
    """Cycloidal wheel with tangent round caps and rounded root transitions.

    The circle drawing an addendum rolls inside the other gear to draw the
    mating dedendum. Trimming both pitch thicknesses opens the display gap.
    """
    r = wheel.pitch
    half = (pi * MODULE / 2 - PITCH_TRIM) / (2 * r)
    outside = mate.pitch * ROLL_FRACTION
    inside = -r * ROLL_FRACTION

    def flank(roll, t):
        # Position and outward unit tangent. Negative roll is a hypocycloid.
        a = half - t * roll / r
        p = rect(1, a) * (r + roll - rect(roll, -t))
        return p, rect(1, a - t / 2)

    def cap(t):
        p, u = flank(outside, t)
        radius = p.imag / u.real
        centre = (p - 1j * radius * u).real
        return centre, radius

    def foot(t):
        p, u = flank(inside, t)
        return p + 1j * ROOT_FILLET * u

    t_tip = brentq(lambda t: sum(cap(t)) - r - ADDENDUM, 0, 0.95)
    t_base = brentq(lambda t: abs(foot(t)) - wheel.root - ROOT_FILLET, 0, 1.8)
    tip_centre, _ = cap(t_tip)
    foot_centre = foot(t_base)
    base = rect(wheel.root, phase(foot_centre))
    tip = flank(outside, t_tip)[0]
    join = flank(inside, t_base)[0]
    step = 2 * pi / wheel.teeth
    assert 0 < phase(base) < step / 2

    def arcs(roll, start, stop, count):
        # Approximate each roll by short circular arcs. Extrusion then gives
        # simple cylindrical faces, with no spline meshing artefacts.
        points = [xy(flank(roll, start + (stop - start) * k / (2 * count))[0])
                  for k in range(2 * count + 1)]
        return [bd.Edge.make_three_point_arc(*points[i:i + 3])
                for i in range(0, 2 * count, 2)]

    side = [*arcs(outside, t_tip, 0, 5), *arcs(inside, 0, t_base, 3),
            arc(join, base, foot_centre)]
    tooth = [
        *(e.mirror(bd.Plane.XZ) for e in reversed(side)),
        arc(tip.conjugate(), tip, tip_centre),
        *side,
        arc(base, base.conjugate() * rect(1, step)),
    ]
    return bd.Wire([edge.rotate(bd.Axis.Z, k * 360 / wheel.teeth)
                    for k in range(wheel.teeth) for edge in tooth])


def window(wheel):
    """The space between two constant-width, circularly swept spokes."""
    bend = abs(wheel.bend)
    turn = rect(1, 2 * pi / wheel.spokes)

    def corner(r, offset):
        # Intersect a spoke edge about (0, bend) with a concentric hub/rim.
        y = (bend**2 + r**2 - (bend + offset)**2) / (2 * bend)
        return complex(sqrt(r**2 - y**2), y)

    radii = wheel.hub, wheel.root - wheel.rim
    a, b = [corner(r, -wheel.spoke / 2) for r in radii]
    d, c = [corner(r, wheel.spoke / 2) * turn for r in radii]
    cut = bd.Face(bd.Wire([
        arc(a, b, 1j * bend), arc(b, c),
        arc(c, d, 1j * bend * turn), arc(d, a),
    ]))
    cut = cut.fillet_2d(wheel.blend, cut.vertices())
    return cut.outer_wire() if wheel.bend > 0 else cut.outer_wire().mirror(bd.Plane.XZ)


def relief(wheel, mate, x, angle):
    outline = teeth(wheel, mate).rotate(bd.Axis.Z, angle)
    socket = bd.RegularPolygon(wheel.socket, 6, rotation=30).face()
    bore = socket.fillet_2d(SOCKET_FILLET, socket.vertices()).outer_wire()
    cut = window(wheel)
    holes = [cut.rotate(bd.Axis.Z, wheel.clock + i * 360 / wheel.spokes)
             for i in range(wheel.spokes)]
    face = bd.Face(outline, [bore, *holes])
    return bd.Pos(x, MIDLINE, BODY) * bd.Solid.extrude(face, (0, 0, RAISE))


def model() -> bd.Solid:
    """A flat-backed label. The two real slots keep their section at every Z."""
    blank = bd.RectangleRounded(WIDTH, HEIGHT, CORNER, align=(bd.Align.MIN, bd.Align.MIN))
    plate = bd.Solid.extrude(blank.face(), (0, 0, BODY))
    plate = plate.fillet(SHOULDER, plate.faces().sort_by(bd.Axis.Z)[-1].edges())
    slot = bd.SlotOverall(SLOT_LENGTH, SLOT_WIDTH, rotation=90)
    punch = bd.Solid.extrude(slot.face(), (0, 0, BODY))
    plate = plate.cut(*(bd.Pos(x, MIDLINE) * punch
                        for x in (SLOT_INSET, WIDTH - SLOT_INSET)))
    # Centre a driver tooth in a pinion space on their common pitch tangent.
    large = relief(DRIVER, PINION, DRIVER_X, 0)
    small = relief(PINION, DRIVER, PINION_X, 180 - 180 / PINION.teeth)
    part = plate.fuse(large, small)
    assert part.is_valid and len(part.solids()) == 1
    return part.solid()


if __name__ == "__main__":
    part = model()
    folder = Path(__file__).resolve().parent
    print(part.bounding_box(), f"Volume {part.volume:.3f} mm^3")
    if not bd.export_stl(part, folder / "model.stl", tolerance=0.006, angular_tolerance=0.11):
        raise RuntimeError("STL export failed")
    if not bd.export_step(part, folder / "model.step", unit=bd.Unit.MM):
        raise RuntimeError("STEP export failed")
