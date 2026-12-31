"""Textbook and closed-form cases with the error that we accept, and strength faults made on purpose."""

import numpy as np
import pytest
from parts import box, common, mesh, rod, run, status, version

import fe
import snap
import solid
import strength

E, NU = 2000.0, 0.35
PLAIN = common.Material("plain", NU, 1.0, e_xy=(E,) * 3, e_z=(E,) * 3, s_xy=(40.0,) * 3, s_z=(40.0,) * 3)


def part(shape, material=PLAIN):
    return common.Part("x", mesh(shape), material, "")


def patch(b, on):
    """Load shares of the skin triangles that `on` picks by their middle."""
    M = b.mesh
    k = on(M.P[M.tri[:, :3]].mean(1))
    a = np.zeros(M.nodes)
    np.add.at(a, M.tri[k][:, 3:], M.tri_area[k][:, None] / 3)
    return np.flatnonzero(a), a[a > 0]


@pytest.mark.parametrize("h, lattice, most", [(2.5, True, 0.02), (1.8, True, 0.02), (8.0, False, 0.04)])
def test_cantilever(h, lattice, most):
    """80 x 10 x 4 mm, 10 N at the end, against Timoshenko."""
    b = solid.Body(part(box(80, 10, 4)), h, lattice, solid=True)
    S = solid.Scene([b])
    S.hold(b, np.flatnonzero(b.mesh.P[:, 0] < -39.98))
    q, w = patch(b, lambda c: c[:, 0] > 39.99)
    u, _ = S.solve(S.load(b, q, w, [0, 0, -10.0]))
    got = -(u.reshape(-1, 3)[q, 2] * w).sum() / w.sum()
    I, G = 10 * 4**3 / 12, E / 2 / (1 + NU)
    assert got == pytest.approx(10 * 80**3 / 3 / E / I + 10 * 80 / (5 / 6 * G * 40), rel=most)


def test_too_coarse_a_mesh_shows_in_its_volume():
    assert solid.Body(part(box(80, 10, 4)), 4.0, True, solid=True).volume_error < -0.05


def test_plate_with_a_hole():
    """Peterson: hole 10 in a 40 mm wide plate, stress at the hole 2.42 times the mean stress in the net section."""
    b = solid.Body(part(box(100, 40, 4) - rod(5, 6, (0, 0, -1), 160)), 1.35, True, solid=True)
    S = solid.Scene([b])
    P = b.mesh.P
    S.fixed[3 * np.flatnonzero(P[:, 0] < -49.98)] = True
    c = np.argmin(np.linalg.norm(P - [-50, 0, 2], axis=1))
    S.fixed[[3 * c + 1, 3 * c + 2]] = True
    S.fixed[3 * np.argmin(np.linalg.norm(P - [-50, 18, 2], axis=1)) + 2] = True
    q, w = patch(b, lambda c: c[:, 0] > 49.99)
    u, _ = S.solve(S.load(b, q, w, [1200.0, 0, 0]))
    s = b.nodal(fe.stress(b.mesh, b.C, u))[:, 0]
    N = b.mesh.P[: b.mesh.corners]
    edge = (abs(N[:, 0]) < 1.0) & (abs(np.hypot(N[:, 0], N[:, 1]) - 5) < 0.05)
    d = 10 / 40
    k = 2 + 0.284 * (1 - d) - 0.6 * (1 - d) ** 2 + 1.32 * (1 - d) ** 3  # Pilkey, net section
    assert np.percentile(s[edge], 95) == pytest.approx(k * 1200 / (30 * 4), rel=0.08)


@pytest.mark.parametrize("stretch", [0.7, 1.5, 2.0])
def test_rubber_law(stretch):
    """A block in tension and compression against the closed form of the neo-Hookean law."""
    from scipy.optimize import brentq

    soft = common.material("TPU 95A")
    b = solid.Body(part(box(20, 5, 5), soft), 1.7, True, solid=True)
    x, n = b.mesh.P, 3 * b.mesh.nodes
    fix = np.zeros(n, bool)
    left, right = np.flatnonzero(x[:, 0] < -9.98), np.flatnonzero(x[:, 0] > 9.98)
    fix[3 * left] = True
    c, e = (np.argmin(np.linalg.norm(x - q, axis=1)) for q in ([-10, 0, 0], [-10, 2.5, 0]))
    fix[[3 * c + 1, 3 * c + 2, 3 * e + 2]] = True
    u, R = solid.large(b, fix, np.zeros(n), given=(3 * right, np.full(len(right), (stretch - 1) * 20.0)))
    mu, la = b.E / 2 / (1 + b.nu), b.E * b.nu / (1 + b.nu) / (1 - 2 * b.nu)
    t = brentq(lambda a: mu * (a * a - 1) + la * np.log(stretch * a * a), 0.3, 2)
    assert R[3 * right].sum() == pytest.approx((mu * (stretch**2 - 1) + la * np.log(stretch * t * t)) / stretch * 25, rel=0.01)


def test_contact_passes_the_whole_load_and_never_pulls():
    """A block on a block: pressed together it passes on 50 N. Pulled up, the contact is empty."""
    a, b = solid.Body(part(box(10, 10, 6)), 2.5, True, solid=True), solid.Body(part(box(20, 20, 6, (0, 0, -6))), 3.0, True, solid=True)
    for force, want in ((-50.0, 50.0), (0.001, 0.0)):
        S = solid.Scene([a, b])
        S.hold(b, np.flatnonzero(b.mesh.P[:, 2] < -5.98))
        q, w = patch(a, lambda c: c[:, 2] > 5.99)
        u, info = S.solve(S.load(a, q, w, [0, 0, force]))
        assert info["settled"] and info["contacts"][0]["push_n"] == pytest.approx(want, abs=0.5)


def bar(tmp_path, notch=0.0, up=(0, 0, 1), force=5.0, **extra):
    shape = box(60, 8, 6)
    if notch:
        shape = shape - rod(0.5, 10, (0, 0, 0)).rotate([90, 0, 0]).translate([-14, 5, 6 - notch + 0.5]) - box(1.0, 10, notch, (-14, 0, 6.5 - notch))
    return version(tmp_path, {"bar": (shape + box(8, 24, 24, (-34, 0, -9)), {"print_up": list(up), "infill": 1.0})},
                   loads=[{"part": "bar", "at": [30, 0, 3], "force_n": [0, 0, -force], "radius": 4, "why": "push on the end"}],
                   supports=[{"part": "bar", "at": [-38, 0, 3], "radius": 14}], **extra)


def factor(v):
    rep = common.Report(v, "quick")
    strength.statics(v, rep, [dict(x, id="0") for x in v.assembly["loads"]], False)
    return status(rep, "strength.load")["detail"]["loads"][0], rep


def test_notch_and_layer_direction(tmp_path):
    """Flat bar: strong. A notch or upright layers must lower the factor, and the advice must be to lie it down."""
    (tmp_path / "a").mkdir(), (tmp_path / "b").mkdir(), (tmp_path / "c").mkdir()
    good, rep = factor(bar(tmp_path / "a"))
    notched, _ = factor(bar(tmp_path / "b", notch=2.5))
    upright, rep_up = factor(bar(tmp_path / "c", up=(1, 0, 0)))
    # Hand value at the root: M = 5 N x 58 mm, W = 8 x 6^2 / 6, strength along the layers 46.2 MPa.
    by_hand = 46.2 / (5 * 58 / 48)
    assert good["factor_low_mid_high"][1] == pytest.approx(by_hand, rel=0.35)
    assert good["status"] == "pass" and not rep.problems
    assert notched["factor_low_mid_high"][1] < 0.75 * good["factor_low_mid_high"][1]
    assert -16 < notched["at"][0] < -12
    assert upright["factor_low_mid_high"][1] < 0.65 * good["factor_low_mid_high"][1]
    assert upright["status"] in ("warn", "fail") and "Print it with" in rep_up.problems[0]["change"]
    assert abs(upright["print_direction"]["best_up"][0]) < 0.4


def test_no_support_is_unknown_not_a_pass(tmp_path):
    v = version(tmp_path, {"a": box(20, 20, 5, (0, 0, 30)), "base": box(60, 60, 5)}, loads=[{"part": "a", "at": [0, 0, 35], "force_n": [5, 0, 0]}])
    row, _ = factor(v)
    assert row["status"] == "unknown"


def test_snap_agrees_with_the_beam_formula():
    """A long thin hook over a rigid edge, without friction. The formula leaves out the offset of the pull, so push in only."""
    from shapely.geometry import Polygon
    from trimesh.creation import extrude_polygon

    L, T, Y, a = 30.0, 3.0, 1.0, np.tan(np.radians(25))
    end = L + Y + 0.5
    hook = Polygon([(-6, -6), (0, -6), (0, 0), (end + Y / a, 0), (end + Y / a, T), (end, T + Y), (L + Y, T + Y), (L, T), (0, T), (0, T + 6), (-6, T + 6)])
    edge = Polygon([(L - 3, T + 0.01), (L - 0.02, T + 0.01), (L - 0.02, T + 6), (L - 3, T + 6)])
    m = common.Material("abs", 0.35, 1.05, e_xy=(2174.0,) * 3, e_z=(2174.0,) * 3, s_xy=(29.6,) * 3, s_z=(29.6,) * 3)
    A = common.Part("hook", extrude_polygon(hook, 7), m, "")
    B = common.Part("edge", extrude_polygon(edge, 11).apply_translation([0, 0, -2]), common.Material("rigid", 0.3, 1, rigid=True), "")
    out, _, _ = snap.snap(A, B, np.array([-1.0, 0, 0]), 3 + Y + 0.5 + Y / a + 0.3, 1.25, hold_a=lambda P: P[:, 0] < -5.95, steps=30)
    hand, _ = snap.beam_hook(2174, 7, T, end, Y, 25, out["friction"][1])  # the push acts on the ridge, not at the edge
    assert out["press_mm"] == pytest.approx(Y, abs=0.05)
    assert out["push_in"]["nominal"] == pytest.approx(hand, rel=0.3)


def test_materials_file_is_not_stale():
    import materials

    assert materials.text(materials.fill(materials.read())) == materials.FILE.read_text(encoding="utf8")
