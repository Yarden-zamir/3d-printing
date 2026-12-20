"""Pocket guard. Run with Blender's bpy (5.3) to write a 1 unit/mm binary STL."""
from math import cos, pi, sin
from pathlib import Path

import bpy
import bmesh

# All dimensions are in mm. The sensor is centered on XY, with its long axis on X.
SENSOR_X, SENSOR_Y, SENSOR_R = 34.0, 22.0, 3.0
CLEARANCE, WALL, FLOOR, HEIGHT = 0.40, 1.60, 1.60, 8.00
LEAD = 0.40                     # 45 degrees on the inside of the rim
WINDOW_X, WINDOW_Y, WINDOW_D = -7.0, 2.0, 10.0
CABLE_WIDTH = 10.0
FOOT_BREAK, FOOT_RISE, RIM_ROUND = 0.25, 0.32, 0.28
EXIT_ROUND = 0.48               # soften the two exposed outside corners only
CORNER_STEPS = 64
WINDOW_STEPS = 256

# Both outside grips are fans of low, rounded ribs with ramped lower ends.
RIBS_PER_SIDE = 9
GRIP_SPAN, GRIP_Z = 24.0, 4.15
RIB_HEIGHT, END_SHORTENING = 5.8, 1.50
RIB_LEAN, END_STRETCH = 0.29, 1.80
# (projection, half-width) from root to crown. Embed the root in the wall.
RIB_PROFILE = [(-0.12, 1.090), (0.40, 0.700), (0.49, 0.62),
               (0.56, 0.530), (0.595, 0.450), (0.60, 0.400)]

# Offsetting a rounded rectangle keeps the four arc centers fixed.
CX, CY = SENSOR_X / 2 - SENSOR_R, SENSOR_Y / 2 - SENSOR_R
INNER_R = SENSOR_R + CLEARANCE
OUTER_R = INNER_R + WALL
OUT_X, OUT_Y = CX + OUTER_R, CY + OUTER_R


def active(obj):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)


def loft(name, rings):
    """Cap and connect matching planar sections, ordered around the perimeter."""
    n = len(rings[0])
    assert all(len(ring) == n for ring in rings)
    vertices = [p for ring in rings for p in ring]
    faces = [tuple(reversed(range(n)))]
    for start in range(0, len(vertices) - n, n):
        for i in range(n):
            a, b = start + i, start + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    faces.append(tuple(range(len(vertices) - n, len(vertices))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    # Vertices are authored at final size. Every operand has identity scale.
    assert tuple(obj.scale) == (1, 1, 1)
    return obj


def boolean(body, tool, operation):
    active(body)
    mod = body.modifiers.new(tool.name, 'BOOLEAN')
    mod.solver, mod.operation, mod.object = 'EXACT', operation, tool
    bpy.ops.object.modifier_apply(modifier=mod.name)
    data = tool.data
    bpy.data.objects.remove(tool, do_unlink=True)
    bpy.data.meshes.remove(data)


def rounded_rect(r, z):
    # Start just above the cable exit, traveling counterclockwise.
    # Intersect successive tangent lines so no chord intrudes into the fit.
    step = pi / (2 * CORNER_STEPS)
    vertex_r = r / cos(step / 2)
    points = []
    for q, (x, y) in enumerate(((CX, CY), (-CX, CY), (-CX, -CY), (CX, -CY))):
        for i in range(CORNER_STEPS):
            a = q * pi / 2 + (i + 0.5) * step
            points.append((x + vertex_r * cos(a), y + vertex_r * sin(a), z))
    return points


def cavity(r, z):
    """Extend the cut to +X so the floor and cable sill are one plane."""
    h = CABLE_WIDTH / 2
    fillet = EXIT_ROUND
    lower = [(CX + r, -h, z)]
    for i in range(13):
        a = i * pi / 24
        lower.append((OUT_X - fillet + fillet * sin(a), -h - fillet * (1 - cos(a)), z))
    lower.append((OUT_X + 1, -h - fillet, z))
    return rounded_rect(r, z) + lower + [(x, -y, z) for x, y, z in reversed(lower)]


def rib(side, t):
    """A sheared capsule in XZ. Stretch both ends to limit the underside slope."""
    half_run = (RIB_HEIGHT - END_SHORTENING * t*t) / 2 - END_STRETCH
    rings = []
    for depth, radius in RIB_PROFILE:
        ring = []
        y = side * (OUT_Y + depth)
        for half in (0, 1):
            for i in range(17):
                a = (half + i / 16) * pi
                dz = (1 - 2*half) * half_run + END_STRETCH * radius * sin(a)
                x = t * (GRIP_SPAN / 2 + RIB_LEAN * dz) + radius * cos(a)
                ring.append((x, y, GRIP_Z + dz))
        rings.append(ring if side < 0 else ring[::-1])
    return loft('Grip rib', rings)


def build():
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 0.001
    scene.unit_settings.length_unit = 'MILLIMETERS'
    assert CABLE_WIDTH / 2 + EXIT_ROUND < CY
    assert RIM_ROUND + EXIT_ROUND + LEAD < WALL
    assert RIB_HEIGHT - END_SHORTENING > 2 * END_STRETCH

    # A shallow relief at the bed, then straight sides and a rolled outside rim.
    shell = [rounded_rect(OUTER_R - FOOT_BREAK, 0), rounded_rect(OUTER_R, FOOT_RISE)]
    for i in range(9):
        a = i * pi / 16
        shell.append(rounded_rect(OUTER_R - RIM_ROUND * (1 - cos(a)),
                                  HEIGHT - RIM_ROUND * (1 - sin(a))))
    body = loft('Pocket guard', shell)
    seat = [cavity(INNER_R, FLOOR), cavity(INNER_R, HEIGHT - LEAD),
            cavity(INNER_R + LEAD, HEIGHT), cavity(INNER_R + LEAD, HEIGHT + 1)]
    boolean(body, loft('Seat and cable opening', seat), 'DIFFERENCE')

    # Specify the diameter across the flats of the regular polygon.
    step = 2 * pi / WINDOW_STEPS
    vertex_r = WINDOW_D / (2 * cos(step / 2))
    circle = [(WINDOW_X + vertex_r * cos((i + 0.5) * step),
               WINDOW_Y + vertex_r * sin((i + 0.5) * step)) for i in range(WINDOW_STEPS)]
    bore = loft('Sensor window', [[(x, y, z) for x, y in circle] for z in (-1, FLOOR + 1)])
    boolean(body, bore, 'DIFFERENCE')

    for side in (-1, 1):
        for i in range(RIBS_PER_SIDE):
            t = 2 * i / (RIBS_PER_SIDE - 1) - 1
            boolean(body, rib(side, t), 'UNION')

    active(body)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mesh = bmesh.new()
    mesh.from_mesh(body.data)
    bmesh.ops.triangulate(mesh, faces=list(mesh.faces), quad_method='BEAUTY', ngon_method='BEAUTY')
    bmesh.ops.recalc_face_normals(mesh, faces=list(mesh.faces))
    assert all(e.is_manifold and e.is_contiguous for e in mesh.edges)
    assert mesh.calc_volume(signed=True) > 0
    mesh.to_mesh(body.data)
    mesh.free()
    body.data.update()
    return body


if __name__ == '__main__':
    guard = build()
    out = Path(__file__).resolve().with_name('model.stl')
    bpy.ops.wm.stl_export(filepath=str(out), export_selected_objects=True, ascii_format=False,
                          use_scene_unit=False, global_scale=1.0, forward_axis='Y', up_axis='Z')
    print(f'Wrote {out} ({len(guard.data.polygons)} faces)')
