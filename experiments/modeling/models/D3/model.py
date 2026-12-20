"""Two to one • one-piece strap label.  Run with Python + bpy 5.3 and Shapely 2.
All geometry is in millimeters, including the raw coordinates in the binary STL.
The two gears are fixed reliefs. Their rounded stub teeth are drawing profiles.
"""
from dataclasses import dataclass
from math import asin, cos, hypot, pi, radians, sin, tau
from pathlib import Path

import bpy
from shapely import Polygon
from shapely.affinity import rotate, translate

OUT = Path(__file__).resolve().with_name("model.stl")
WIDTH, HEIGHT, BODY, RAISE = 64., 36., 3.20, .64
CORNER, SHOULDER = 6., .64
SLOT_WIDTH, SLOT_LENGTH = 3.2, 14.
SLOTS = ((6., 18.), (58., 18.))
MODULE = 1.
ADDENDUM, DEDENDUM = .80 * MODULE, 1.36 * MODULE
TIP_WIDTH, FOOT_WIDTH, FILLET = .90 * MODULE, 1.02 * MODULE, .35 * MODULE
LAP = .32  # inserts descend into the plate before the exact solid union


@dataclass(frozen=True)
class Wheel:
    center: tuple[float, float]
    teeth: int
    phase: float             # tooth clocking, degrees
    spokes: int
    clock: float             # rotation of spoke pattern, degrees
    sweep: float             # signed turn from hub to rim, degrees
    inner: float             # radius of hub
    outer: float             # inner radius of rim
    web: tuple[float, float] # spoke widths at hub and rim
    blend: float             # corner radius of the lightening windows
    socket: float            # circumradius of hexagonal recess

    @property
    def pitch(self):
        return MODULE * self.teeth / 2


DRIVER = Wheel((26., 18.), 24, 7.5, 6, -9., 26., 3.85, 8.92, (1.68, 2.08), .73, 2.15)
PINION = Wheel((44., 18.), 12, 0., 3, 92., -16., 2.16, 3.52, (1.04, 1.24), .46, 1.11)


def polar(r, t):
    return (r * cos(t), r * sin(t))


def arc(x, y, r, start, end, steps):
    for j in range(steps + 1):
        a = start + (end - start) * j / steps
        yield x + r * cos(a), y + r * sin(a)


def outline(inset):
    # Parallel perimeters keep the shoulder's curvature constant around corners.
    result = []
    for k, (x, y) in enumerate(((WIDTH-CORNER, CORNER), (WIDTH-CORNER, HEIGHT-CORNER),
                                 (CORNER, HEIGHT-CORNER), (CORNER, CORNER))):
        result.extend(arc(x, y, CORNER-inset, (k-1)*pi/2, k*pi/2, 32))
    return result


def slot(x, y):
    r = SLOT_WIDTH / 2
    offset = SLOT_LENGTH / 2 - r
    return [*arc(x, y+offset, r, 0, pi, 64), *arc(x, y-offset, r, pi, tau, 64)]


def rounded(sketch, radius, both=False):
    """Round an XY sketch before extrusion. 'both' also blends concave roots."""
    if both:
        sketch = sketch.buffer(radius, quad_segs=9)
    return (sketch.buffer(-radius * (2 if both else 1), quad_segs=9)
            .buffer(radius, quad_segs=9).simplify(.0013))


def teeth(wheel):
    # Nominal pitch circles touch. The 12T tip points into the 24T valley.
    root = wheel.pitch - DEDENDUM
    tip = wheel.pitch + ADDENDUM
    a, b = asin(FOOT_WIDTH/(2*root)), asin(TIP_WIDTH/(2*tip))
    points = []
    for i in range(wheel.teeth):
        phase = radians(wheel.phase) + tau * i / wheel.teeth
        points.extend(arc(0, 0, tip, phase-b, phase+b, 4))
        points.extend(arc(0, 0, root, phase+a, phase+tau/wheel.teeth-a, 8))
    return rounded(Polygon(points), FILLET, both=True)


def openings(wheel):
    # The hex and blade windows reveal the full-thickness backplate.
    hub = Polygon([polar(wheel.socket, pi/6 + i*tau/6) for i in range(6)])
    yield rounded(hub, .12 * wheel.socket)
    # Track each side of a constant-normal-width swept spoke, allowing a
    # slight flare into the rim. Opposite sweep signs imply counterrotation.
    inner, outer = wheel.inner, wheel.outer
    step = tau / wheel.spokes
    turn = radians(wheel.sweep)
    left, right = [], []
    for j in range(33):
        t = j / 32
        r = inner + t * (outer - inner)
        width = wheel.web[0] + t * (wheel.web[1] - wheel.web[0])
        half = asin(width * .5 * hypot(1., r*turn/(outer-inner)) / r)
        left.append((r, t*turn + half))
        right.append((r, t*turn + step - half))
    points = [polar(*p) for p in left[:-1]]
    points.extend(arc(0, 0, outer, left[-1][1], right[-1][1], 48))
    points.extend(polar(*p) for p in right[-2:0:-1])
    points.extend(arc(0, 0, inner, right[0][1], left[0][1], 32))
    window = rounded(Polygon(points), wheel.blend)
    for j in range(wheel.spokes):
        yield rotate(window, wheel.clock + j*360/wheel.spokes, origin=(0, 0))


def solid(name, rings):
    """Loft CCW rings at successive heights. All vertices are in bed space."""
    count = len(rings[0][1])
    verts, faces = [], [tuple(reversed(range(count)))]
    for i, (z, points) in enumerate(rings):
        assert len(points) == count
        verts.extend((x, y, z) for x, y in points)
        if i:
            for j in range(count):
                a = (i-1)*count + j
                b = (i-1)*count + (j+1) % count
                faces.append((a, b, b+count, a+count))
    faces.append(tuple(range(len(verts)-count, len(verts))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def prism(name, shape, low, high):
    assert shape.is_valid and shape.geom_type == 'Polygon' and not shape.interiors
    pts = list(shape.exterior.coords)[:-1]
    if not shape.exterior.is_ccw:
        pts.reverse()
    return solid(name, [(low, pts), (high, pts)])


def boolean(target, tool, operation):
    bpy.context.view_layer.objects.active = target
    mod = target.modifiers.new(name=operation, type='BOOLEAN')
    mod.operation, mod.solver, mod.object = operation, 'EXACT', tool
    result = bpy.ops.object.modifier_apply(modifier=mod.name)
    if 'FINISHED' not in result:
        raise RuntimeError(f"{operation} failed on {target.name}")
    bpy.data.objects.remove(tool, do_unlink=True)


def build():
    assert abs(hypot(*(a-b for a, b in zip(DRIVER.center, PINION.center))) -
               DRIVER.pitch - PINION.pitch) < .0001
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.scene.unit_settings.length_unit = 'MILLIMETERS'
    bpy.context.scene.unit_settings.scale_length = .001
    bpy.context.scene.render.threads_mode = 'FIXED'
    bpy.context.scene.render.threads = 2
    bpy.ops.object.select_all(action='DESELECT')

    rings = [(0., outline(0.))]
    for i in range(9):
        a = i * pi / 16
        rings.append((BODY - SHOULDER*(1-sin(a)), outline(SHOULDER*(1-cos(a)))))
    plate = solid("Two to one", rings)
    for x, y in SLOTS:
        tool = prism("Strap", Polygon(slot(x, y)), -LAP, BODY+LAP)
        boolean(plate, tool, 'DIFFERENCE')
    for wheel in (DRIVER, PINION):
        gear = prism(f"{wheel.teeth}T", translate(teeth(wheel), *wheel.center),
                     BODY-LAP, BODY+RAISE)
        for opening in openings(wheel):
            cutter = prism("Window", translate(opening, *wheel.center),
                           BODY-2*LAP, BODY+RAISE+LAP)
            boolean(gear, cutter, 'DIFFERENCE')
        boolean(plate, gear, 'UNION')

    plate.select_set(True)
    bpy.context.view_layer.objects.active = plate
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    result = bpy.ops.wm.stl_export(filepath=str(OUT), check_existing=False,
                                   export_selected_objects=True, ascii_format=False,
                                   use_scene_unit=False, global_scale=1.,
                                   forward_axis='Y', up_axis='Z')
    assert 'FINISHED' in result
    print(f"{OUT}   {OUT.stat().st_size:,} bytes   {tuple(plate.dimensions)} mm")


if __name__ == '__main__':
    build()
