"""Each check must catch the fault that we made and stay quiet on the good part."""

import numpy as np
import pytest
import trimesh
from parts import box, hinge, mesh, plate_with_hole, rod, run, status, version


def test_good_part_passes_the_mesh_checks(tmp_path):
    rep = run("mesh", version(tmp_path, {"plate": plate_with_hole()}))
    assert {c["status"] for c in rep.checks} == {"pass"} and not rep.problems


def missing_wall():
    m = mesh(plate_with_hole())
    m.update_faces(m.triangles_center[:, 0] < 14.9)
    return m


def inverted_face():
    m = mesh(plate_with_hole())
    k = np.flatnonzero(m.face_normals[:, 0] > 0.99)
    m.faces[k] = m.faces[k][:, ::-1]
    return m


def crossing():
    return trimesh.util.concatenate([mesh(box(10, 10, 10)), mesh(box(10, 10, 10, (5, 5, 5)))])


@pytest.mark.parametrize("broken, word", [(missing_wall, "open edges"), (inverted_face, "point inward"), (crossing, "crosses itself")])
def test_broken_mesh_fails_and_names_the_fault(tmp_path, broken, word):
    rep = run("mesh", version(tmp_path, {"plate": broken()}))
    assert status(rep, "mesh.closed")["status"] == "fail"
    assert any(word in p["what"] for p in rep.problems)


def test_missing_wall_is_found_at_its_place(tmp_path):
    rep = run("mesh", version(tmp_path, {"plate": missing_wall()}))
    assert rep.problems[0]["at"][0] == pytest.approx(15, abs=0.1)


@pytest.mark.parametrize("wall, want", [(0.3, "warn"), (0.9, "pass")])
def test_thin_wall(tmp_path, wall, want):
    cup = box(20, 20, 10) - box(20 - 2 * wall, 20 - 2 * wall, 10, (0, 0, 2))
    rep = run("mesh", version(tmp_path, {"cup": cup}))
    c = status(rep, "mesh.wall")
    assert c["status"] == want and c["value"] == pytest.approx(wall, abs=0.02)


def test_thin_wall_message_agrees_with_its_limit(tmp_path):
    """A wall was once called thinner than 0.42 mm with a least value of 1.04 mm."""
    small = box(60, 60, 10) - box(6, 6, 9, (0, 0, 2)) + box(0.3, 6, 8, (0, 0, 2))
    rep = run("mesh", version(tmp_path, {"p": small}))
    p = next(p for p in rep.problems if p["check"] == "mesh.wall")
    assert float(p["what"].split("least ")[1].split(" ")[0]) < 0.42


def test_metres_instead_of_millimetres(tmp_path):
    assert status(run("mesh", version(tmp_path, {"p": box(0.03, 0.03, 0.01)})), "mesh.size")["status"] == "fail"


def test_loose_peg_passes(tmp_path):
    rep = run("fit", version(tmp_path, {"plate": plate_with_hole(4.3), "peg": rod(4, 14, (0, 0, -2))}))
    assert status(rep, "fit.overlap")["status"] == "pass"
    assert status(rep, "fit.assembly")["status"] == "pass"
    assert status(rep, "fit.variation")["value"] < 5


@pytest.mark.parametrize("shift, want_status", [(0.6, "warn"), (1.0, "fail")])
def test_overlap_is_measured(tmp_path, shift, want_status):
    peg = rod(4, 14, (shift, 0, -2))
    want = (peg ^ plate_with_hole(4.3)).volume()
    c = status(run("fit", version(tmp_path, {"plate": plate_with_hole(4.3), "peg": peg})), "fit.overlap")
    assert c["status"] == want_status  # an undeclared overlap up to 0.35 mm may be a press fit: confirm it
    assert c["value"] == pytest.approx(shift - 0.3, abs=0.02)
    assert c["detail"]["pairs"][0]["overlap_mm3"] == pytest.approx(want, rel=0.02)


def test_tight_peg_has_a_high_chance_to_jam(tmp_path):
    chance = [status(run("fit", version(tmp_path, {"plate": plate_with_hole(r), "peg": rod(4, 14, (0, 0, -2))})), "fit.variation")["value"] for r in (4.02, 4.12, 4.3)]
    assert chance[0] > 50 and chance[0] > chance[1] > chance[2]


def test_peg_with_two_heads_cannot_be_put_in(tmp_path):
    peg = rod(4, 14, (0, 0, -2)) + rod(7, 2, (0, 0, -3)) + rod(7, 2, (0, 0, 11))
    rep = run("fit", version(tmp_path, {"plate": plate_with_hole(4.3), "peg": peg}))
    assert status(rep, "fit.assembly")["status"] == "fail"


JOINT = [{"id": "hinge", "parent": "cheek", "child": "arm", "type": "revolute", "origin": [0, 0, 0], "axis": [0, 1, 0], "limits": [-40, 40]}]


def test_free_hinge_passes(tmp_path):
    rep = run("motion", version(tmp_path, hinge(), joints=JOINT))
    assert status(rep, "motion.range")["status"] == "pass"
    assert status(rep, "motion.release")["status"] == "pass"


def test_blocked_hinge_stops_where_geometry_says(tmp_path):
    rep = run("motion", version(tmp_path, hinge(stop=True), joints=JOINT))
    c = status(rep, "motion.range")
    assert c["status"] == "fail"
    real = c["detail"]["joints"][0]["real"]
    # The arm's upper face lies 3 mm above the axis. It meets the block's far lower corner first, at x 22, z 6.
    r, a = np.hypot(22, 6), np.degrees(np.arctan2(6, 22))
    want = a - np.degrees(np.arcsin(3 / r))
    assert min(abs(real[0]), abs(real[1])) == pytest.approx(want, abs=0.5)
    assert max(abs(real[0]), abs(real[1])) >= 40


def test_open_eye_lets_the_arm_come_off(tmp_path):
    rep = run("motion", version(tmp_path, hinge(open_=True), joints=JOINT))
    assert status(rep, "motion.release")["status"] == "warn"


@pytest.mark.parametrize("force, want", [(0.1, "pass"), (0.3, "fail")])
def test_tipping_agrees_with_the_balance(tmp_path, force, want):
    v = version(tmp_path, {"post": (box(30, 30, 60), {"infill": 1.0})}, loads=[{"part": "post", "at": [0, 0, 60], "force_n": [force, 0, 0]}])
    c = status(run("motion", v), "motion.tip")
    assert c["status"] == want
    weight = 30 * 30 * 60 * 1.27 / 1e6 * 9.81
    assert c["value"] == pytest.approx(weight * 15 / 60 / force, rel=0.02)


def test_leaning_post_falls(tmp_path):
    v = version(tmp_path, {"post": box(10, 30, 5) + box(60, 30, 5, (25, 0, 5))})
    assert status(run("motion", v), "motion.tip")["status"] == "fail"


@pytest.mark.parametrize("growth", [-0.1, 0.1])
def test_variation_agrees_with_parts_that_are_really_bigger(tmp_path, growth):
    """The check moves faces in its equations. Here the same change is built as a real mesh."""
    import fit

    (tmp_path / "a").mkdir(), (tmp_path / "b").mkdir()
    v = version(tmp_path / "a", {"plate": plate_with_hole(4.3), "peg": rod(4, 14, (0, 0, -2))})
    said = next(r for r in status(run("fit", v), "fit.overlap")["detail"]["pairs"])["cases_mm"][f"{growth:+.1f}"]
    w = version(tmp_path / "b", {"plate": plate_with_hole(4.3 - growth), "peg": rod(4 + growth, 14, (0, 0, -2))})
    z = fit.Zone(w.parts["plate"], w.parts["peg"], n=8000)
    assert said == pytest.approx(min(fit.centred(z, z.thin()), 0.5), abs=0.03)


def test_flat_faces_that_only_touch_are_not_tight(tmp_path):
    """Two boards that lie on each other with loose pegs were once called 77% too tight."""
    low = box(40, 40, 4) + rod(4, 7, (10, 0, 0)) + rod(4, 7, (-10, 0, 0))
    high = box(40, 40, 5, (0, 0, 4)) - rod(4.3, 9, (10, 0, 2)) - rod(4.3, 9, (-10, 0, 2))
    c = status(run("fit", version(tmp_path, {"low": low, "high": high})), "fit.variation")
    assert c["status"] == "pass"
