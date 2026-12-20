"""Two to one | flat 12 x 2 strap label. Run with Blender's bpy module.
All lengths are millimetres. The generated object stays at the drawing origin.
"""
from cmath import phase, rect
from math import acos, asin, atan2, ceil, cos, pi, radians, sin, sqrt, tau
from pathlib import Path

import bpy
import bmesh


# Edit here. The strap and two fixed slots come from the dimensioned brief.
params = {
    "color": "red",
    "material": "Bambu TPU for AMS",
    "fit": {"slide": 0.20},   # reference radial clearance for the fit check
    "dims": {
        "width": 64.0, "height": 36.0, "body": 3.20, "rise": 0.64,
        "corner": 6.5, "top_roll": 0.64,
        "slot_x": (6.0, 58.0), "slot_width": 3.2, "slot_length": 14.0,
        "strap_width": 12.0, "strap_thickness": 2.0,
        "module": 1.0, "driver_x": 26.0, "pinion_x": 44.0,
    }
}
d = params["dims"]
DRIVER, PINION = 24, 12
# Cycloidal teeth. Each wheel generates its mate's dedendum with the same
# rolling circle that forms its own addendum. Units here are multiples of m.
ADDENDUM, DEDENDUM = 0.88, 1.45
ROLL_LARGE, ROLL_SMALL = 2.40, 4.50
FLANK_GAP = 0.53     # circular gap on either side in the centred relief
ROOT_BLEND, TIP_BLEND = 0.32, 0.25
OVERLAP = 0.2        # boolean tools break through by this amount


# Planar points are complex numbers. Multiplication by a unit vector turns
# a profile without introducing a second origin or changing its handedness.
def unit(p):
    return p / abs(p)


def arc(c, p, q, step=4.0):
    """Short circular arc including both exact endpoints."""
    a = phase((q-c)/(p-c))
    n = max(1, ceil(abs(a)/radians(step)))
    return [p] + [c + (p-c)*rect(1, a*i/n) for i in range(1, n)] + [q]


def copies(points, count, angle=0.0):
    return [rect(1, angle + i*tau/count)*p for i in range(count) for p in points]


def tangent(edge, radius, blend, side, direction):
    """Solve for a fillet tangent to edge(r) and a concentric circular rim.

    side selects the side of the edge's normal. direction selects the
    inside (+1 for the inner rim) or outside (-1 for the outer rim) end.
    """
    lo, hi = sorted((radius, radius + direction*blend*2.01))
    target = radius + direction*blend
    for _ in range(42):
        r = (lo+hi)/2
        p = edge(r)
        normal = 1j*unit(edge(r+0.00001)-edge(r-0.00001))
        center = p + side*blend*normal
        if abs(center) < target:
            lo = r
        else:
            hi = r
    assert abs(abs(center)-target) < 1e-7, "Fillet would not fit"
    return r, center, p, radius*unit(center)


def flank(edge, inner, outer, root, tip, sign_a, sign_b, pitch=None):
    """Trace one side from the inner rim to the outer rim, with tangent rounds."""
    a, ca, pa, qa = tangent(edge, inner, root, sign_a, 1)
    b, cb, pb, qb = tangent(edge, outer, tip, sign_b, -1)
    assert a < b, "Reduce the fillet radii"
    points = arc(ca, qa, pa, 12)
    if pitch is None:
        points.extend(edge(a+(b-a)*i/24) for i in range(1, 24))
    else:
        # Sample more densely near the change of generating circle.
        assert a < pitch < b
        points.extend(edge(pitch + (a-pitch)*(i/10)**2) for i in range(9, 0, -1))
        points.append(edge(pitch))
        points.extend(edge(pitch + (b-pitch)*(i/10)**2) for i in range(1, 10))
    return points + arc(cb, pb, qb, 12)


def gear_outline(count, g_tip, g_root, clock):
    """Clock-style epicycloidal faces and hypocycloidal flanks."""
    r = count/2
    half_angle = (pi/2-FLANK_GAP)/(2*r)

    def edge(rho):
        # The law of cosines gives the rolling-circle angle at radius rho.
        g = g_tip if rho >= r else -g_root
        u = acos(1 - (rho*rho-r*r)/(2*g*(r+g)))
        drift = g*u/r - atan2(g*sin(u), r+g-g*cos(u))
        return rect(rho, half_angle-drift)

    upper = flank(edge, r-DEDENDUM, r+ADDENDUM, ROOT_BLEND, TIP_BLEND, 1, -1, r)
    lower = [p.conjugate() for p in upper]
    assert 0 < phase(upper[-1]) < phase(upper[0]) < pi/count
    tooth = (lower + arc(0, lower[-1], upper[-1], 1.8)[1:-1] + upper[::-1]
             + arc(0, upper[0], rect(1, tau/count)*lower[0], 1.8)[1:-1])
    return [d["module"]*p for p in copies(tooth, count, radians(clock))]


def turbine(count, inner, outer, sweep, w_inner, w_outer, rounding, clock):
    """Rounded openings between curved spokes. Opposed sweeps imply motion."""
    def boundary(sign):
        def edge(r):
            t = (r-inner)/(outer-inner)
            width = w_inner + t*(w_outer-w_inner)
            angle = radians(sweep)*t + sign*(pi/count-asin(width/(2*r)))
            return rect(r, angle)
        return flank(edge, inner, outer, rounding, rounding, -sign, -sign)

    a, b = boundary(-1), boundary(1)
    assert phase(b[0]/a[0]) > 0 and phase(b[-1]/a[-1]) > 0
    window = a + arc(0, a[-1], b[-1], 2)[1:-1] + b[::-1] + arc(0, b[0], a[0], 2)[1:-1]
    return [[rect(1, radians(clock)+i*tau/count)*p for p in window] for i in range(count)]


def socket(flats, fillet=0.21, turn=0):
    """Hex socket, defined across flats. The six corners are softly radiused."""
    center = (flats-2*fillet)/sqrt(3)
    corner = arc(center, center+rect(fillet, -pi/6), center+rect(fillet, pi/6), 10)
    return copies(corner, 6, radians(turn))


def artwork():
    big = gear_outline(DRIVER, ROLL_LARGE, ROLL_SMALL, 0)
    small = gear_outline(PINION, ROLL_SMALL, ROLL_LARGE, 180/PINION)
    left = turbine(6, 4.14, 8.91, 27, 1.83, 2.50, 0.74, 15)
    right = turbine(3, 2.10, 3.34, -22, 1.56, 1.78, 0.51, -20)
    yield d["driver_x"], big, left + [socket(4.10)]
    yield d["pinion_x"], small, right + [socket(1.55, 0.16, 30)]


def rounded_body(inset):
    """Parallel loops for the outside edge. The lower face stays flat."""
    r, w, h = d["corner"], d["width"], d["height"]
    centers = [complex(w-r, r), complex(w-r, h-r), complex(r, h-r), complex(r, r)]
    return [c+rect(r-inset, (k-1+j/28)*pi/2) for k,c in enumerate(centers)
            for j in range(29)]


def slot(x):
    r = d["slot_width"]/2
    half_run = d["slot_length"]/2-r
    dy = d["strap_width"]/2-half_run
    clearance = r - abs(complex(d["strap_thickness"]/2, max(0, dy)))
    assert clearance >= params["fit"]["slide"], "Check clearance at the strap corners"
    center = complex(x, d["height"]/2)
    return [center + sign*(half_run*1j + rect(r, j*pi/48))
            for sign in (1, -1) for j in range(49)]


def loft(name, levels):
    """Solid with equal-length CCW rings, outward walls and closed caps."""
    n = len(levels[0][1])
    assert all(len(loop)==n for z,loop in levels)
    verts = [(v.real, v.imag, z) for z, loop in levels for v in loop]
    top = len(verts)-n
    faces = [tuple(reversed(range(n))), tuple(range(top, top+n))]
    for offset in range(0, top, n):
        for i in range(n):
            a, b = offset+i, offset+(i+1)%n
            faces.append((a, b, b+n, a+n))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def prism(name, wire, low, high, center=0j):
    profile = [center+p for p in wire]
    return loft(name, [(low, profile), (high, profile)])


def combine(target, tool, operation="DIFFERENCE"):
    m = target.modifiers.new("Cut / join", "BOOLEAN")
    m.operation, m.object, m.solver = operation, tool, "EXACT"
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier=m.name)
    mesh = tool.data
    bpy.data.objects.remove(tool, do_unlink=True)
    if not mesh.users:
        bpy.data.meshes.remove(mesh)


def build():
    assert abs((DRIVER+PINION)*d["module"]/2 - (d["pinion_x"]-d["driver_x"])) < 1e-8
    scene = bpy.data.scenes.new("Two to one")
    bpy.context.window.scene = scene
    scene.render.threads_mode, scene.render.threads = "FIXED", 2
    units = scene.unit_settings
    units.system, units.scale_length, units.length_unit = "METRIC", 0.001, "MILLIMETERS"
    h, roll = d["body"], d["top_roll"]
    top = h+d["rise"]
    sections = [(0.0, rounded_body(0))]
    for i in range(9):
        t = i*pi/16
        sections.append((h-roll+roll*sin(t), rounded_body(roll*(1-cos(t)))))
    base = loft("Two to one • strap label", sections)
    for x in d["slot_x"]:
        combine(base, prism("Strap passage", slot(x), -OVERLAP, h+OVERLAP))

    for x, outline, windows in artwork():
        center = complex(x, d["height"]/2)
        wheel = prism("Wheel", outline, h-OVERLAP, top, center)
        for window in windows:
            combine(wheel, prism("Recess", window, h-2*OVERLAP, top+OVERLAP, center))
        combine(base, wheel, "UNION")

    bm = bmesh.new()
    bm.from_mesh(base.data)
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method="BEAUTY", ngon_method="BEAUTY")
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    assert all(e.is_manifold and e.is_contiguous for e in bm.edges)
    assert all(v.is_manifold for v in bm.verts)
    print(f"{len(bm.verts)} vertices, {len(bm.faces)} triangles, {bm.calc_volume():.3f} cubic mm")
    bm.to_mesh(base.data)
    bm.free()
    base.data.update()
    red = bpy.data.materials.new(params["color"] + " " + params["material"])
    red.diffuse_color = (0.66, 0.018, 0.012, 1.0)
    base.data.materials.append(red)
    return base


if __name__ == "__main__":
    obj = build()
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    output = Path(__file__).resolve().with_name("model.stl")
    bpy.ops.wm.stl_export(filepath=str(output), export_selected_objects=True,
                          ascii_format=False, global_scale=1.0, use_scene_unit=False,
                          forward_axis="Y", up_axis="Z", check_existing=False)
    print("Millimetre STL", output)
