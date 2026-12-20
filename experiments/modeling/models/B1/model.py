"""Two to one — millimetres. Print with the plain back at z=0, artwork up."""
from dataclasses import dataclass
from math import acos, asin, cos, hypot, pi, sin, tau
from pathlib import Path

import cadquery as cq

# ============================================================
# PARAMETERS — lengths in mm, angles in degrees
# ============================================================
width, depth, height = 64.0, 36.0, 3.20
corner_r = 7.2
edge_r = 0.96
slot_width, slot_length = 3.2, 14.0
slot_inset = 6.0
strap_width, strap_thickness = 12.0, 2.0

relief = 0.64
module = 1.0
# Stub teeth leave room for the opposing wheel and a pair of 0.44 mm lines.
addendum = 0.80 * module
dedendum = 1.40 * module
tooth_tip, tooth_root = 0.90 * module, 0.98 * module
tip_blend, root_blend = 0.35 * module, 0.42 * module
socket_blend = 0.18
cut_margin = 0.02


@dataclass(frozen=True)
class Wheel:
    x: float
    teeth: int
    phase: float         # in tooth pitches
    spokes: int
    hand: int            # sweep sign
    clock: float         # start of spoke pattern, degrees
    sweep_radius: float  # radius of the arc along a spoke centreline
    spoke_width: float
    hub: float           # inner radius of the windows
    rim: float           # outer radius of the windows
    corner: float        # window corner radius
    socket: float        # hexagonal recess, across flats

    @property
    def pitch_radius(self):
        return self.teeth * module / 2


# A driver tooth on +X faces the half-pitch gap on the pinion.
driver = Wheel(26.0, 24, 0.0, 6,  1, -10, 6.10, 1.80, 4.05, 8.90, 0.65, 4.00)
pinion = Wheel(44.0, 12, 0.5, 3, -1,  13, 2.60, 1.30, 2.06, 3.28, 0.48, 1.50)

# ============================================================
# MODEL
# ============================================================
def polar(r, angle):
    return r * cos(angle), r * sin(angle)


def toothed_rim(w):
    """Round-ended, lightly tapered teeth for relief, with radial tip clearance."""
    step = tau / w.teeth
    outer, root = w.pitch_radius + addendum, w.pitch_radius - dedendum
    a = asin(tooth_tip / (2 * outer))
    b = asin(tooth_root / (2 * root))
    profile = cq.Workplane("XY").moveTo(*polar(root, step * w.phase - b))
    for index in range(w.teeth):
        t = step * (index + w.phase)
        profile = (profile.lineTo(*polar(outer, t - a))
                   .threePointArc(polar(outer, t), polar(outer, t + a))
                   .lineTo(*polar(root, t + b))
                   .threePointArc(polar(root, t + step / 2), polar(root, t + step - b)))
    face = cq.Face.makeFromWires(profile.close().val())
    tips = [v for v in face.Vertices() if v.Center().Length > w.pitch_radius]
    face = face.fillet2D(tip_blend, tips)
    roots = [v for v in face.Vertices() if v.Center().Length < w.pitch_radius]
    return face.fillet2D(root_blend, roots).outerWire()


def window(w):
    """One web opening bounded by the hub, rim and two constant-width curved spokes."""
    # Each spoke centreline is a circle through the origin. Intersect concentric
    # offsets either side of it with hub and rim circles to get the arc endpoints.
    step = tau / w.spokes
    curve = w.sweep_radius

    def side(r, offset):
        radius = curve + offset * w.spoke_width / 2
        return pi / 2 - acos((r*r + curve*curve - radius*radius) / (2 * r * curve))

    def vertex(r, fraction):
        a, b = side(r, -1), step + side(r, 1)
        return polar(r, w.hand * (a + fraction * (b - a)))

    inner, outer = w.hub, w.rim
    mid = (inner + outer) / 2
    wire = (cq.Workplane("XY").moveTo(*vertex(inner, 0))
            .threePointArc(vertex(mid, 0), vertex(outer, 0))
            .threePointArc(vertex(outer, 0.5), vertex(outer, 1))
            .threePointArc(vertex(mid, 1), vertex(inner, 1))
            .threePointArc(vertex(inner, 0.5), vertex(inner, 0))
            .close().val())
    face = cq.Face.makeFromWires(wire)
    return face.fillet2D(w.corner, face.Vertices()).outerWire()


def wheel(w):
    socket = cq.Workplane("XY").polygon(6, w.socket, circumscribed=True).val()
    face = cq.Face.makeFromWires(socket)
    socket = face.fillet2D(socket_blend, face.Vertices()).outerWire()
    opening = window(w)
    holes = [socket]
    for i in range(w.spokes):
        holes.append(opening.rotate((0, 0, 0), (0, 0, 1), w.clock + i * 360 / w.spokes))
    solid = cq.Solid.extrudeLinear(toothed_rim(w), holes, (0, 0, relief))
    return solid.translate((w.x, depth / 2, height))


assert abs(pinion.x - driver.x - (driver.pitch_radius + pinion.pitch_radius)) < 1e-8
# The limiting point of a rectangular strap is its corner in the circular end.
reach = max(0.0, (strap_width - slot_length + slot_width) / 2)
strap_clearance = slot_width / 2 - hypot(strap_thickness / 2, reach)
assert strap_clearance > 0

body = (cq.Workplane("XY").box(width, depth, height, centered=(False, False, False))
        .edges("|Z").fillet(corner_r)
        .faces(">Z").edges().fillet(edge_r))
slots = (cq.Workplane("XY", origin=(0, 0, -cut_margin))
         .pushPoints([(slot_inset, depth / 2), (width - slot_inset, depth / 2)])
         .slot2D(slot_length, slot_width, angle=90)
         .extrude(height + 2 * cut_margin))
result = body.cut(slots)
for part in (driver, pinion):
    result = result.union(wheel(part))

# ============================================================
# EXPORT
# ============================================================
if __name__ == "__main__":
    solid = result.val()
    assert solid.isValid() and len(solid.Solids()) == 1
    bounds = solid.BoundingBox()
    expected = (0, 0, 0, width, depth, height + relief)
    actual = (bounds.xmin, bounds.ymin, bounds.zmin, bounds.xmax, bounds.ymax, bounds.zmax)
    assert all(abs(x - y) < 1e-5 for x, y in zip(actual, expected))
    cq.exporters.export(result, str(Path(__file__).with_suffix(".stl")),
                        tolerance=0.01, angularTolerance=0.1)
    print(f"{bounds.xlen:.2f} x {bounds.ylen:.2f} x {bounds.zlen:.2f} mm, "
          f"{solid.Volume():.2f} mm³, strap corner clearance {strap_clearance:.3f} mm")
