"""Pocket guard. Run as a Python script with Blender's bpy, in background mode.

The origin is the sensor's XY center on the bed. All coordinates are millimeters.
"""
from math import cos, hypot, pi, sin
from pathlib import Path

import bpy
import bmesh

SENSOR_X, SENSOR_Y, SENSOR_R = 34.0, 22.0, 3.0
GAP = 0.40
FLOOR, WALL, HEIGHT = 1.60, 1.60, 8.00
LEAD = 0.40                        # 45 degree inner entry
WINDOW_X, WINDOW_Y, WINDOW_D = -7.0, 2.0, 10.0
EXIT_WIDTH = 10.0

# Two rows of soft chevrons point along +X toward the cable.
RIB_COUNT, PITCH = 8, 3.20
HALF_WIDTH, RELIEF = 1.25, 0.64
MARGIN, FADE = 0.80, 1.35          # smooth runout above the bed and below the rim
SWEEP, BEND_RADIUS = 0.68, 0.70
ARC_STEPS, RIB_STEPS, HEIGHT_STEPS = 64, 20, 48
OVERLAP = 0.50

CX, CY = SENSOR_X / 2 - SENSOR_R, SENSOR_Y / 2 - SENSOR_R
INNER_R = SENSOR_R + GAP
OUTER_R = INNER_R + WALL
OUTER_X, OUTER_Y = CX + OUTER_R, CY + OUTER_R


def rounded(radius):
    """Offset the four arcs about fixed centers to preserve radial clearance."""
    ring = []
    for k, (x, y) in enumerate(((CX, CY), (-CX, CY), (-CX, -CY), (CX, -CY))):
        for i in range(ARC_STEPS + 1):
            a = (k + i / ARC_STEPS) * pi / 2
            ring.append((x + radius * cos(a), y + radius * sin(a)))
    return ring


def loft(name, solids):
    """Close one or more solids from equal-length CCW sections, low to high."""
    vertices, faces = [], []
    for levels in solids:
        previous = None
        for z, ring in levels:
            start = len(vertices)
            vertices.extend((x, y, z) for x, y in ring)
            row = list(range(start, len(vertices)))
            if previous is None:
                faces.append(row[::-1])
            else:
                assert len(previous) == len(row)
                for j in range(len(row)):
                    faces.append((previous[j - 1], previous[j], row[j], row[j - 1]))
            previous = row
        faces.append(previous)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def prism(name, ring, low, high):
    return loft(name, [[(low, ring), (high, ring)]])


def boolean(body, tool, operation='DIFFERENCE'):
    mod = body.modifiers.new(tool.name, 'BOOLEAN')
    mod.operation = operation
    mod.solver = 'EXACT'
    mod.object = tool
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(tool, do_unlink=True)


def ribs():
    span = HEIGHT / 2 - MARGIN
    travel = SWEEP * (hypot(span, BEND_RADIUS) - BEND_RADIUS)
    assert (RIB_COUNT - 1) * PITCH / 2 + travel / 2 + HALF_WIDTH < CX
    assert PITCH > 2 * HALF_WIDTH and OVERLAP < WALL
    for side in (-1, 1):
        for i in range(RIB_COUNT):
            center = (i - (RIB_COUNT - 1) / 2) * PITCH
            levels = []
            for j in range(HEIGHT_STEPS + 1):
                dz = span * (2 * j / HEIGHT_STEPS - 1)
                x = center + travel / 2 - SWEEP * (hypot(dz, BEND_RADIUS) - BEND_RADIUS)
                t = min(1.0, (span - abs(dz)) / FADE)
                h = RELIEF * t * t * (3 - 2 * t)
                # A cosine crown meets the outside wall tangentially at both edges.
                ring = []
                for k in range(RIB_STEPS + 1):
                    u = 1 - 2 * k / RIB_STEPS
                    y = OUTER_Y + h * (1 + cos(pi * u)) / 2
                    ring.append((x + HALF_WIDTH * u, side * y))
                root = side * (OUTER_Y - OVERLAP)
                ring.extend([(x - HALF_WIDTH, root), (x + HALF_WIDTH, root)])
                levels.append((HEIGHT / 2 + dz, ring if side == 1 else ring[::-1]))
            yield levels


def build():
    body = prism('Guard', rounded(OUTER_R), 0, HEIGHT)
    # Extend the sloping tool through the rim, and the window through both faces.
    pocket = loft('Pocket and lead-in', [[
        (FLOOR, rounded(INNER_R)),
        (HEIGHT - LEAD, rounded(INNER_R)),
        (HEIGHT + OVERLAP, rounded(INNER_R + LEAD + OVERLAP)),
    ]])
    boolean(body, pocket)
    left, right = CX, OUTER_X + OVERLAP
    y = EXIT_WIDTH / 2
    boolean(body, prism('Cable exit', [(left, -y), (right, -y), (right, y), (left, y)],
                        FLOOR, HEIGHT + OVERLAP))
    angles = (2 * pi * k / (4 * ARC_STEPS) for k in range(4 * ARC_STEPS))
    circle = [(WINDOW_X + WINDOW_D / 2 * cos(a), WINDOW_Y + WINDOW_D / 2 * sin(a))
              for a in angles]
    boolean(body, prism('Window', circle, -OVERLAP, FLOOR + OVERLAP))
    boolean(body, loft('Side grips', ribs()), 'UNION')
    # Triangulate the long planar faces around the grips before STL export.
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY', ngon_method='BEAUTY')
    assert all(e.is_contiguous for e in bm.edges)
    bm.to_mesh(body.data)
    bm.free()
    return body


if __name__ == '__main__':
    if not bpy.app.background:
        raise RuntimeError('Run in a fresh background process with bpy.')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    units = bpy.context.scene.unit_settings
    units.system, units.scale_length, units.length_unit = 'METRIC', 0.001, 'MILLIMETERS'
    part = build()
    part.select_set(True)
    bpy.context.view_layer.objects.active = part
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.ops.wm.stl_export(filepath=str(Path(__file__).with_suffix('.stl')),
                          export_selected_objects=True, ascii_format=False,
                          use_scene_unit=False, global_scale=1.0, check_existing=False)
