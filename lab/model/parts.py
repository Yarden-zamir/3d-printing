"""Design geometry, not printer calibration. Dimensions in mm; gaps are per side."""

import math

import manifold3d as m

M = m.Manifold
N = 96


def _positive(**dims):
    if not all(math.isfinite(v) and v > 0 for v in dims.values()):
        raise ValueError(f"Expected positive finite dimensions: {dims}")


def pin(d, height, z=0):
    _positive(d=d, height=height)
    return M.cylinder(height, d / 2, d / 2, N).translate((0, 0, z))


def screw_hole(thickness, screw_d=3, gap=0.2, seat_d=6.5, seat_depth=2):
    """Subtract from z=0..thickness. Flat-bottom head recess on +Z; zero depth for plain bore."""
    _positive(thickness=thickness, screw_d=screw_d, gap=gap)
    d = screw_d + 2 * gap
    through = pin(d, thickness + 2, -1)
    if seat_depth == 0:
        return through
    if not 0 < seat_depth < thickness or not seat_d > d:
        raise ValueError("Counterbore must be wider than the bore and leave a floor")
    return through + pin(seat_d, seat_depth + 1, thickness - seat_depth)


def insert_pocket(top, pilot_d, insert_length, bottom_gap=0.5, lead=0.4):
    """Blind heat-set insert cutter. Use the actual insert supplier's pilot, not its thread."""
    _positive(pilot=pilot_d, length=insert_length, bottom_gap=bottom_gap, lead=lead)
    if lead >= insert_length:
        raise ValueError("Lead-in would consume the pilot")
    depth = insert_length + bottom_gap
    pilot = pin(pilot_d, depth + 0.1, top - depth)
    return pilot + M.cylinder(
        lead + 0.1, pilot_d / 2, pilot_d / 2 + lead + 0.1, N
    ).translate((0, 0, top - lead))


def snap_clip(length=10.4, t=1.2, width=8, gap=0.3, engagement=0.6, ramp=2.2):
    """Outside +X face at x=0. Shoulder z=0; join top to lid at z=length."""
    _positive(
        length=length, t=t, width=width, gap=gap, engagement=engagement, ramp=ramp
    )
    path = [
        (-engagement, 0),
        (gap, -ramp),
        (gap + t, -ramp),
        (gap + t, length + 0.1),
        (gap, length + 0.1),
        (gap, 0),
    ]
    return (
        m.CrossSection([path])
        .extrude(width)
        .rotate((90, 0, 0))
        .translate((0, width / 2, 0))
    )


def journal(d=6, thickness=4, gap=0.3, axial=0.3):
    """Positive pivot and matching through-cutter. Bearing z=0..thickness."""
    _positive(gap=gap, axial=axial, thickness=thickness)
    return pin(d, thickness + 2 * axial, -axial), pin(d + 2 * gap, thickness + 2, -1)


def ball_joint(radius=5, gap=0.3, wall=2, neck_r=1.5, swing=20):
    """Split socket halves around a ball. Axis +Z. Nominal swing cone in degrees.

    The mouth clears the neck over the requested cone. Join the split halves mechanically
    in the surrounding design; a solid retaining cup cannot simply slide onto the ball.
    """
    _positive(radius=radius, gap=gap, wall=wall, neck=neck_r, swing=swing)
    outer = radius + gap + wall
    if neck_r >= radius:
        raise ValueError("No shoulder")
    angle = math.radians(swing) + math.asin((neck_r + gap) / (radius + gap))
    if angle >= math.radians(80):
        raise ValueError("Mouth would lose retention")
    ball = M.sphere(radius, N) + pin(2 * neck_r, outer + 4)
    mouth = M.cylinder(outer + 1, 0, math.tan(angle) * (outer + 1), N)
    shell = M.sphere(outer, N) - M.sphere(radius + gap, N) - mouth
    return ball, *shell.split_by_plane((1, 0, 0), 0)


def field(fn, lo, hi, pitch=0.45):
    """Vectorized negative-inside field. Keep precision interfaces out of the sampling grid."""
    import numpy as np
    from skimage.measure import marching_cubes

    _positive(pitch=pitch)
    shape = [math.ceil((b - a) / pitch) + 1 for a, b in zip(lo, hi, strict=True)]
    if len(shape) != 3 or min(shape) < 2 or math.prod(shape) > 16_000_000:
        raise ValueError("Invalid field bounds or over 16M samples")
    axes = [a + pitch * np.arange(n, dtype=np.float32) for a, n in zip(lo, shape)]
    values = fn(*np.meshgrid(*axes, indexing="ij", sparse=True))
    if not np.isfinite(values).all() or any(
        np.min(np.take(values, [0, -1], axis=i)) <= 0 for i in range(3)
    ):
        raise ValueError("Nonfinite field or clipping at grid boundary")
    v, f, _, _ = marching_cubes(values, 0, spacing=(pitch,) * 3, allow_degenerate=False)
    solid = M(
        m.Mesh(
            np.ascontiguousarray(v + lo, np.float32), np.ascontiguousarray(f, np.uint32)
        )
    )
    if solid.status() != m.Error.NoError or solid.volume() <= 0:
        raise ValueError(f"Invalid field mesh: {solid.status()}")
    return solid


def snap_pocket(width=8, gap=0.3, engagement=0.6, ramp=2.2):
    """Subtract on matching X=0 wall extending into -X. Latch shoulder seats at z=0."""
    _positive(width=width, gap=gap, engagement=engagement, ramp=ramp)
    depth = engagement + gap
    return M.cube((depth + 1, width + 2 * gap, ramp + 2 * gap)).translate(
        (-depth, -width / 2 - gap, -ramp - gap)
    )


def soft_rivet(panel=3, stem=5, gap=0.2, lip=0.7, axial=0.25):
    """A TPU mushroom and a PETG panel cutter. Union the stem into a pad above z=panel.

    The conical end starts below the panel. The lip must flex to enter: geometry alone
    demonstrates retention in the rigid limit, not that TPU for AMS can be inserted.
    """
    _positive(panel=panel, stem=stem, gap=gap, lip=lip, axial=axial)
    hole = stem + 2 * gap
    neck = pin(stem, panel + axial + 0.5, -axial - 0.1)
    barb = M.cylinder(2, stem * 0.36, hole / 2 + lip, N).translate((0, 0, -axial - 2))
    return neck + barb, pin(hole, panel + 2, -1)
