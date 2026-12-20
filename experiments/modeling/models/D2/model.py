"""A 2:1 flywheel label. Run with Blender's bpy module. All lengths are mm.

The only output is model.stl beside this file. All solids are made directly at
unit scale. The two gears are separate bosses on one uninterrupted load path.
"""
from math import acos, asin, atan2, cos, hypot, pi, radians, sin, sqrt, tau
from pathlib import Path

import bpy
import bmesh  # Provided by the bpy runtime after its initialization.

# Nominal dimensions. The lower left of the bounding box is (0, 0, 0).
LENGTH, HEIGHT, BASE = 64.0, 36.0, 3.20
SLOT_W, SLOT_H = 3.20, 14.0
SLOTS = ((6.0, 18.0), (58.0, 18.0))
MODULE, RAISE = 1.0, 0.64
DRIVER, PINION = 24, 12
DRIVER_XY, PINION_XY = (26.0, 18.0), (44.0, 18.0)

# Edge treatments. The full-width slot throat is straight between the lead-ins.
CORNER = 6.40
FOOT_BREAK = 0.20
FACE_ROUND, SLOT_ROUND = 0.64, 0.38
OVERRUN = 0.20
TOP = BASE + RAISE
TOOTH_BREAK, WINDOW_BREAK, BREAK_Z = 0.08, 0.15, 0.16

# The pitch and addendum are module based. These decorative teeth have
# generous backlash, round fillets and a short tapered nose for the nozzle.
DEDENDUM = 1.53
SHANK = 0.98
ROOT_FILLET = 0.56
NOSE_RADIUS, NOSE_OFFSET = 0.26, 0.06
SHOULDER = -0.09  # where the taper begins, measured from the pitch circle

SPOKES, SWEEP = 6, radians(23)
HUB_R, RIM_R = 3.90, 8.80
SPOKE_IN, SPOKE_OUT = 1.98, 2.16
WINDOW_ROUND = 0.67
SOCKET_AF, SOCKET_ROUND = 4.0, 0.36


def samples(start, end, steps):
    return [start + (end - start) * i / steps for i in range(steps + 1)]


def polar(radius, angle):
    return radius * cos(angle), radius * sin(angle)


def arc(cx, cy, radius, a, b, steps):
    return [(cx + radius * cos(t), cy + radius * sin(t)) for t in samples(a, b, steps)]


def place(loop, center, angle=0.0):
    x, y = center
    c, s = cos(angle), sin(angle)
    return [(x + c*u - s*v, y + s*u + c*v) for u, v in loop]


def offset(loop, distance):
    """Parallel polygon of a CCW boundary. Positive expands the contour."""
    def normal(a, b):
        x, y = b[0] - a[0], b[1] - a[1]
        length = hypot(x, y)
        return y / length, -x / length

    result = []
    for a, b, c in zip(loop[-1:] + loop[:-1], loop, loop[1:] + loop[:1]):
        ux, uy = normal(a, b)
        vx, vy = normal(b, c)
        factor = distance / (1 + ux*vx + uy*vy)
        result.append((b[0] + (ux + vx)*factor, b[1] + (uy + vy)*factor))
    return result


def solid(name, rings):
    """Loft ordered, matching CCW rings and cap the bottom and top."""
    count = len(rings[0][1])
    assert all(len(path) == count for z, path in rings)
    verts = [(x, y, z) for z, path in rings for x, y in path]
    faces = [tuple(reversed(range(count)))]
    for level in range(len(rings) - 1):
        for i in range(count):
            a, b = level*count + i, level*count + (i+1) % count
            faces.append((a, b, b+count, a+count))
    faces.append(tuple(range(len(verts)-count, len(verts))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    if mesh.validate():
        raise ValueError(f"Invalid input geometry in {name}")
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def combine(target, tool, operation):
    """Apply each exact CSG step before using its result in the next one."""
    bpy.context.view_layer.objects.active = target
    mod = target.modifiers.new(operation + ' ' + tool.name, 'BOOLEAN')
    mod.operation, mod.solver, mod.object = operation, 'EXACT', tool
    if bpy.ops.object.modifier_apply(modifier=mod.name) != {'FINISHED'}:
        raise RuntimeError(mod.name)
    mesh = tool.data
    bpy.data.objects.remove(tool, do_unlink=True)
    bpy.data.meshes.remove(mesh)


def outline(inset):
    path = []
    r = CORNER
    corners = [(LENGTH-r, HEIGHT-r), (r, HEIGHT-r), (r, r), (LENGTH-r, r)]
    for i, (x, y) in enumerate(corners):
        path += arc(x, y, r-inset, i*pi/2, (i+1)*pi/2, 24)
    return path


def capsule(center, extra):
    x, y = center
    half_run = (SLOT_H - SLOT_W) / 2
    r = SLOT_W/2 + extra
    return (arc(x, y + half_run, r, 0, pi, 48) +
            arc(x, y - half_run, r, pi, tau, 48))


def roll(r):
    """Rounded top edge as (height, horizontal setback)."""
    return [(BASE-r + r*sin(a), r*(1-cos(a))) for a in samples(0, pi/2, 8)]


def plate():
    body = solid("Flywheel label", [(0, outline(FOOT_BREAK)), (FOOT_BREAK, outline(0))] +
                 [(z, outline(d)) for z, d in roll(FACE_ROUND)])
    for center in SLOTS:
        levels = [(-OVERRUN, FOOT_BREAK + OVERRUN), (FOOT_BREAK, 0)]
        levels += roll(SLOT_ROUND) + [(BASE + OVERRUN, SLOT_ROUND)]
        slot = solid("Strap guide", [(z, capsule(center, d)) for z, d in levels])
        combine(body, slot, 'DIFFERENCE')
    return body


def gear_outline(teeth):
    """One flank in radial/tangential coordinates, mirrored and repeated."""
    pitch = teeth * MODULE / 2
    root, tip = pitch - MODULE*DEDENDUM, pitch + MODULE
    half, fillet = SHANK/2, ROOT_FILLET
    # Root fillet is tangent to the valley circle and straight shank.
    start = asin((half + fillet) / (root + fillet))
    assert start < pi / teeth
    fx, fy = polar(root + fillet, start)
    # The rounded nose is tangent to the outer circle and sloping flank.
    a = asin(NOSE_OFFSET / (tip - NOSE_RADIUS))
    u, v = polar(tip - NOSE_RADIUS, a)
    x = pitch + SHOULDER
    tangent = atan2(half-v, x-u) - acos(NOSE_RADIUS/hypot(x-u, half-v))
    side = [(tip, 0)] + arc(u, v, NOSE_RADIUS, a, tangent, 8)
    side += [(x, half)] + arc(fx, fy, fillet, -pi/2, start-pi, 10)
    tooth = [(x, -y) for x, y in reversed(side[1:])] + side
    tooth += arc(0, 0, root, start, tau/teeth - start, 6)[1:-1]
    return [p for i in range(teeth) for p in place(tooth, (0, 0), i*tau/teeth)]


def spoke_window():
    """A swept sector with four rounded corners in radius and arc length."""
    f = WINDOW_ROUND
    t = tau / SPOKES

    def edge(r, trim, right):
        mix = (r-HUB_R) / (RIM_R-HUB_R)
        width = SPOKE_IN + mix*(SPOKE_OUT-SPOKE_IN)
        angle = asin(width/(2*r)) + trim/r
        return SWEEP*mix + (t-angle if right else angle)

    # Both sides use the same radius and distance samples, from hub to rim.
    track = [(HUB_R + f*(1-cos(a)), f*(1-sin(a))) for a in samples(0, pi/2, 10)]
    track += [(r, 0) for r in samples(HUB_R+f, RIM_R-f, 20)[1:-1]]
    track += [(RIM_R - f*(1-sin(a)), f*(1-cos(a))) for a in samples(0, pi/2, 10)]
    side = [polar(r, edge(r, trim, False)) for r, trim in track]
    back = [polar(r, edge(r, trim, True)) for r, trim in reversed(track)]
    outside = arc(0, 0, RIM_R, edge(RIM_R, f, False), edge(RIM_R, f, True), 30)
    inside = arc(0, 0, HUB_R, edge(HUB_R, f, True), edge(HUB_R, f, False), 10)
    return side + outside[1:-1] + back + inside[1:-1]


def socket(angle):
    """Rounded hexagon, specified across flats. Exposes the intact base."""
    path = []
    for i in range(6):
        a = angle + i*pi/3
        x, y = polar((SOCKET_AF/2 - SOCKET_ROUND) / cos(pi/6), a)
        path += arc(x, y, SOCKET_ROUND, a-pi/6, a+pi/6, 8)
    return path


def wheel(center, teeth, phase, windows):
    perimeter = place(gear_outline(teeth), center, phase)
    low, shoulder = BASE - OVERRUN, TOP - BREAK_Z
    wheel_obj = solid(f"{teeth} teeth", [(low, perimeter), (shoulder, perimeter),
                                        (TOP, offset(perimeter, -TOOTH_BREAK))])
    # Cut the wheel first so that its recessed areas never pierce the plate.
    for loop in windows:
        path = place(loop, center)
        lip = offset(path, WINDOW_BREAK)
        cutter = solid("Window", [(low-OVERRUN, path), (shoulder, path),
                                  (TOP, lip), (TOP+OVERRUN, lip)])
        combine(wheel_obj, cutter, 'DIFFERENCE')
    return wheel_obj


def triangulate_and_check(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    # Triangulate after CSG so STL export uses a checked tessellation.
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY',
                          ngon_method='BEAUTY')
    bm.normal_update()
    assert min(f.calc_area() for f in bm.faces) > 1e-6, "Sliver triangle"
    assert not any(f.normal.z < -0.001 and f.calc_center_median().z > FOOT_BREAK + .001
                   for f in bm.faces), "Down-facing surface above the foot"
    assert all(edge.is_contiguous for edge in bm.edges), "Open or inconsistent edge"
    assert all(vert.is_manifold for vert in bm.verts), "Non-manifold vertex"
    assert bm.calc_volume(signed=True) > 0, "Inward normals"
    assert len(bm.verts)-len(bm.edges)+len(bm.faces) == -2, "Expected two through slots"
    print(f"{len(bm.verts)} vertices, {bm.calc_volume():.3f} mm^3, outward normals")
    bm.to_mesh(obj.data)
    bm.free()


def build():
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 0.001
    scene.unit_settings.length_unit = 'MILLIMETERS'
    scene.render.threads_mode, scene.render.threads = 'FIXED', 2
    assert abs(hypot(PINION_XY[0]-DRIVER_XY[0], PINION_XY[1]-DRIVER_XY[1]) -
               MODULE*(DRIVER+PINION)/2) < 1e-9

    body = plate()
    window = spoke_window()
    windows = [place(window, (0, 0), i*tau/SPOKES) for i in range(SPOKES)]
    driver = wheel(DRIVER_XY, DRIVER, 0, windows + [socket(0)])
    combine(body, driver, 'UNION')
    # A driver tooth points right and a pinion valley points back along -X.
    pinion = wheel(PINION_XY, PINION, pi - pi/PINION, [socket(pi/6)])
    combine(body, pinion, 'UNION')

    red = bpy.data.materials.new("Red TPU for AMS")
    red.diffuse_color = (0.68, 0.017, 0.021, 1)
    body.data.materials.append(red)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    triangulate_and_check(body)
    result = bpy.ops.wm.stl_export(filepath=str(Path(__file__).with_name("model.stl").resolve()),
                                  export_selected_objects=True, use_scene_unit=False,
                                  ascii_format=False, global_scale=1.0, apply_modifiers=True,
                                  forward_axis='Y', up_axis='Z', check_existing=False)
    if result != {'FINISHED'}:
        raise RuntimeError("STL export failed")


if __name__ == "__main__":
    build()
