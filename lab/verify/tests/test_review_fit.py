"""Faults that an independent review and a first real design got past the bench. Each has its nearest good case."""

import json
import subprocess
import sys
from pathlib import Path

import common  # noqa: F401  first: it limits the threads
import manifold3d as md
import numpy as np
import pytest
import trimesh
from parts import box, rod, run, status, version

HERE = Path(__file__).resolve().parents[1]


def slide(**extra):
    return [{"id": "slide", "parent": "stop", "child": "rail", "type": "prismatic", "axis": [1, 0, 0], "origin": [0, 0, 0], "limits": [0, 100], "print_in_place": False} | extra]


# 1. Overlap


def test_crossing_bars_overlap(tmp_path):
    """No face of one bar looks at a face of the other, so a choice of contact faces sees nothing."""
    bars = {"h": box(24, 4, 4), "v": box(4, 24, 4), "near": box(4, 4, 4, (14.3, 0, 0))}
    c = status(run("fit", version(tmp_path, bars)), "fit.overlap")
    assert c["status"] == "fail" and abs(c["value"] - 2) < 0.05
    pair = next(p for p in c["detail"]["pairs"] if {p["a"], p["b"]} == {"h", "v"})
    assert abs(pair["overlap_mm3"] - 64) < 0.1


def test_part_inside_another_overlaps_even_in_a_joint(tmp_path):
    joint = slide(parent="outer", child="inner", print_in_place=True)
    v = version(tmp_path, {"outer": box(8, 8, 6), "inner": box(4, 4, 4, (0, 0, 1)), "beside": box(4, 4, 4, (6.3, 0, 1))}, joints=joint)
    assert status(run("fit", v), "fit.overlap")["status"] == "fail"


def test_bars_that_pass_each_other_do_not_overlap(tmp_path):
    v = version(tmp_path, {"h": box(24, 4, 4), "v": box(4, 24, 4, (0, 0, 4))})
    assert status(run("fit", v), "fit.overlap")["status"] == "pass"


# 4. Declared gaps


@pytest.mark.parametrize("most, want", [(0.2, "fail"), (0.8, "pass")])
@pytest.mark.parametrize("bore", [7.2, 9.0])
def test_declared_widest_gap_is_always_judged(tmp_path, bore, most, want):
    """A 6 mm square pin with 0.6 or 1.5 mm per side, next to a sound pair that used to supply the pass."""
    most, gap = (most, 0.6) if bore == 7.2 else (most * 2.4, 1.5)
    s = {"bore": box(14, 14, 8) - box(bore, bore, 8), "pin": box(6, 6, 8), "bore2": box(14, 14, 8, (30, 0, 0)) - box(7.2, 7.2, 8, (30, 0, 0)), "pin2": box(6.36, 6.36, 8, (30, 0, 0))}
    v = version(tmp_path, s, mates=[{"a": "bore", "b": "pin", "clearance_mm": [0.08, most]}])
    rep = run("fit", v)
    assert status(rep, "fit.variation")["status"] == want
    pair = next(p for p in status(rep, "fit.overlap")["detail"]["pairs"] if {p["a"], p["b"]} == {"bore", "pin"})
    assert abs(pair["centred_gap_mm"] - gap) < 0.03


def test_mate_of_parts_that_do_not_meet(tmp_path):
    v = version(tmp_path, {"a": box(10, 10, 10), "b": box(10, 10, 10, (40, 0, 0))}, mates=[{"a": "a", "b": "b", "clearance_mm": [0, 0.3]}])
    assert status(run("fit", v), "fit.variation")["status"] == "fail"


@pytest.mark.parametrize("said, want", [(0.6, "pass"), (0.2, "warn")])
def test_gap_that_the_kit_writes_is_compared(tmp_path, said, want):
    s = {"bore": box(14, 14, 8) - box(7.2, 7.2, 8), "pin": box(6, 6, 8), "bore2": box(14, 14, 8, (30, 0, 0)) - box(7.2, 7.2, 8, (30, 0, 0)), "pin2": box(6.36, 6.36, 8, (30, 0, 0))}
    v = version(tmp_path, s, mates=[{"a": "bore", "b": "pin", "gap_mm": said, "allowed_overlap_mm": 0}])
    assert status(run("fit", v), "fit.variation")["status"] == want


@pytest.mark.parametrize("material, want", [("TPU for AMS", "pass"), ("PETG", "fail")])
def test_soft_ribs_are_a_press_and_not_a_tight_peg(tmp_path, material, want):
    """Three ribs squeeze 0.075 mm. In rubber that is meant, and force and strain judge it."""
    s = {"cup": box(16, 16, 6) - rod(2.55, 5, (0, 0, 2)), "plug": (rod(2.625, 4, (0, 0, 2)), {"material": material})}
    rep = run("fit", version(tmp_path, s, mates=[{"a": "cup", "b": "plug", "gap_mm": 0, "allowed_overlap_mm": 0}]))
    assert status(rep, "fit.variation")["status"] == want
    assert status(rep, "fit.overlap")["status"] == "warn"  # it is still not declared


# 3. Motion


@pytest.mark.parametrize("full", [False, True])
@pytest.mark.parametrize("start, free", [(80, 72.0), (30, 22.0), (120, 105)])
def test_stop_at_the_end_of_a_long_slide(tmp_path, start, free, full):
    v = version(tmp_path, {"rail": box(8, 8, 6, (4, 0, 0)), "stop": box(8, 8, 6, (start + 4, 0, 0))}, joints=slide())
    c = status(run("motion", v, full), "motion.range")
    assert c["status"] == ("pass" if free > 100 else "fail")
    assert abs(c["detail"]["joints"][0]["real"][1] - free) < 0.1


@pytest.mark.parametrize("wide, want", [(0.85, "fail"), (None, "pass")])
def test_small_stop_at_a_large_radius(tmp_path, wide, want):
    s = {"rail": box(8, 0.85, 4, (160, 0, 0)), "stop": box(8, wide or 0.85, 4, (160, 1.39 if wide else 14, 0))}
    v = version(tmp_path, s, joints=slide(type="revolute", axis=[0, 0, 1], limits=[0, 2]))
    assert status(run("motion", v), "motion.range")["status"] == want


# 5. Input


def bench(folder, change, *more):
    a = json.loads((folder / "assembly.json").read_text())
    change(a)
    (folder / "assembly.json").write_text(json.dumps(a))
    r = subprocess.run([sys.executable, str(HERE / "bench.py"), str(folder / "assembly.json"), "--out", str(folder / "out"), "--only", "mesh", *more], capture_output=True, text=True)
    return r.returncode, json.loads(r.stdout)


def spoil(key, i=None, **new):
    return lambda a: a.update(new) if i is None else a[key][i].update(new)


@pytest.mark.parametrize("change, word", [
    (spoil(None, units="cm"), "units"),
    (spoil("parts", 1, id="rail"), "more than once"),
    (spoil("parts", 0, print_up=[0, 0, 0]), "print_up"),
    (spoil("parts", 0, infill=15), "infill"),
    (spoil("joints", 0, axis=[0, 0, 0]), "axis"),
    (spoil("joints", 0, child="ral"), "not a part"),
    (spoil("loads", 0, part="zzz"), "not in the assembly"),
    (spoil("supports", 0, part="zzz"), "not in the assembly"),
    (spoil("supports", 0, load="zzz"), "does not exist"),
    (spoil("mates", 0, b="zzz"), "two different parts"),
])
def test_unclear_input_fails_and_says_why(tmp_path, change, word):
    version(tmp_path, {"rail": box(8, 8, 6), "stop": box(8, 8, 6, (80, 0, 0))}, joints=slide(), mates=[{"a": "rail", "b": "stop"}],
            loads=[{"id": "x", "part": "rail", "at": [0, 0, 6], "force_n": [0, 0, -1]}], supports=[{"part": "rail", "at": [0, 0, 0], "load": "x"}])
    code, r = bench(tmp_path, change)
    assert code == 1 and r["status"] == "fail"
    assert any(p["check"] == "input" and word in p["what"] for p in r["problems"])


def test_clear_input_passes_and_the_exit_code_is_zero(tmp_path):
    version(tmp_path, {"rail": (box(8, 8, 6), {"print_up": [0, 0, 1]}), "stop": (box(8, 8, 6, (80, 0, 0)), {"print_up": [0, 0, 1]})}, joints=slide())
    code, r = bench(tmp_path, lambda a: None)
    assert code == 0 and r["status"] == "pass"


def test_joint_without_limits_is_unknown(tmp_path):
    v = version(tmp_path, {"rail": box(8, 8, 6), "stop": box(8, 8, 6, (30, 0, 0))}, joints=[{k: x for k, x in slide()[0].items() if k != "limits"}])
    c = status(run("motion", v), "motion.range")
    assert c["status"] == "unknown" and c["detail"]["reason"] == "missing"


def test_joint_with_a_bad_axis_is_not_a_pass(tmp_path):
    v = version(tmp_path, {"rail": box(8, 8, 6), "stop": box(8, 8, 6, (30, 0, 0))}, joints=slide(axis=[0, 0, 0]))
    c = status(run("motion", v), "motion.range")
    assert c["status"] == "unknown" and c["detail"]["reason"] == "missing"


def test_scenery_has_no_mass_and_no_checks(tmp_path):
    desk = (box(100, 100, 20, (0, 0, -20)), {"scenery": True, "context": True, "material": "existing device"})
    v = version(tmp_path, {"block": box(20, 20, 8, (45, 0, 0)), "desk": desk}, mates=[{"a": "block", "b": "desk"}])
    assert list(v.parts) == ["block"] and not v.faults
    assert status(run("motion", v), "motion.tip")["detail"]["mass_g"] < 4


# 6. Mesh


@pytest.mark.parametrize("x", [15, 30, 45, 60])
def test_small_thin_fin_on_a_big_plate(tmp_path, x):
    plate = box(200, 200, 4)
    c = status(run("mesh", version(tmp_path, {"plate": plate + box(0.19, 2.1, 1.3, (x, 10, 3.7))})), "mesh.wall")
    assert c["status"] == "warn" and abs(c["value"] - 0.19) < 0.01
    assert np.linalg.norm(np.subtract(c["detail"]["at"][:2], [x, 10])) < 1


def test_thicker_fin_passes(tmp_path):
    assert status(run("mesh", version(tmp_path, {"plate": box(200, 200, 4) + box(0.9, 2.1, 1.3, (15, 10, 3.7))})), "mesh.wall")["status"] == "pass"


def test_cubes_that_touch_in_a_line(tmp_path):
    a, b = (trimesh.creation.box((10, 10, 10)).apply_translation(p) for p in ((0, 0, 5), (10, 10, 5)))
    c = status(run("mesh", version(tmp_path, {"two": trimesh.util.concatenate([a, b])})), "mesh.closed")
    assert c["status"] == "warn" and abs(c["detail"]["edge_only_mm"]["two"] - 10) < 0.01
    assert status(run("mesh", version(tmp_path, {"two": box(10, 10, 10) + box(10, 10, 10, (9, 9, 0))})), "mesh.closed")["status"] == "pass"


def test_tiny_part_and_one_layer_label_are_fine(tmp_path):
    rep = run("mesh", version(tmp_path, {"key": box(2.8, 2.8, 2.4), "label": box(20, 20, 0.2, (30, 0, 0))}))
    assert status(rep, "mesh.size")["status"] == status(rep, "mesh.wall")["status"] == "pass"


def test_the_same_label_on_edge_is_too_thin(tmp_path):
    label = (box(20, 20, 0.2), {"print_up": [1, 0, 0]})
    assert status(run("mesh", version(tmp_path, {"label": label})), "mesh.wall")["status"] == "warn"


UP = {"print_up": [0, 0, 1]}


@pytest.mark.parametrize("name, solid, want", [
    ("groove", lambda: box(78, 20, 20) - box(78, 3, 4, (0, 8.5, 8)), "warn"),
    ("groove with a sloped roof", lambda: box(78, 20, 20) - mesh_wedge(), "pass"),
    ("wide bridge", lambda: box(30, 10, 10) - box(24, 10, 6), "warn"),
    ("short bridge", lambda: box(30, 10, 10) - box(8, 10, 6), "pass"),
    ("island", lambda: box(10, 10, 10) + box(3, 3, 3, (20, 0, 5)) + box(30, 3, 2, (10, 0, 8)), "warn"),
])
def test_roofs_without_support(tmp_path, name, solid, want):
    c = status(run("mesh", version(tmp_path, {"part": (solid(), UP)})), "mesh.roof")
    assert c["status"] == want, c["detail"]


def mesh_wedge():
    """A cutter whose roof rises at 45 degrees to the open side."""
    import manifold3d as md

    return md.CrossSection([[(7.0, 8.0), (10.5, 8.0), (10.5, 15.5), (7.0, 12.0)]]).extrude(78).rotate([90, 0, 90]).translate([-39, 0, 0])


def test_roof_needs_a_print_direction(tmp_path):
    c = status(run("mesh", version(tmp_path, {"part": box(30, 10, 10) - box(24, 10, 6)})), "mesh.roof")
    assert c["status"] == "unknown" and c["detail"]["reason"] == "missing"


def test_turned_part_needs_no_bridge(tmp_path):
    v = version(tmp_path, {"part": (box(30, 10, 10) - box(24, 10, 6), {"print_up": [0, 1, 0]})})
    assert status(run("mesh", v), "mesh.roof")["status"] == "pass"


# Tipping


FOOT = [{"part": "block", "at": [0, 0, 0], "radius": 6}]
PUSH = [{"id": "push", "part": "block", "at": [10, 0, 4], "force_n": [1, 0, 0], "radius": 1}]


def test_clamped_block_does_not_tip(tmp_path):
    held = status(run("motion", version(tmp_path, {"block": box(20, 20, 8)}, loads=PUSH, supports=FOOT)), "motion.tip")
    assert held["status"] == "unknown" and held["detail"]["reason"] == "does_not_apply"
    assert status(run("motion", version(tmp_path, {"block": box(20, 20, 8)}, loads=PUSH)), "motion.tip")["status"] == "fail"


@pytest.mark.parametrize("force, want", [(0.004, "pass"), (0.4, "fail")])
def test_part_that_hangs_on_an_edge(tmp_path, force, want):
    """An angle rests on two desk edges. By hand: a pull of 0.004 N is far below its weight times friction, 0.4 N is above."""
    hook = box(40, 40, 4) + box(40, 4, 20, (0, 18, -16))
    rest = [{"part": "hook", "at": [x, y, 0], "radius": 2, "rest": True} for x in (-15, 15) for y in (-15, 10)]
    v = version(tmp_path, {"hook": hook}, loads=[{"id": "p", "part": "hook", "at": [0, -20, 2], "force_n": [0, 0, -force * 20], "why": "press"}, {"id": "q", "part": "hook", "at": [0, -20, 2], "force_n": [0, -force, 0], "why": "pull"}], supports=rest)
    c = status(run("motion", v), "motion.tip")
    assert c["status"] == want, c["detail"]


def test_load_that_misses_the_part_gives_no_tipping_pass(tmp_path):
    c = status(run("motion", version(tmp_path, {"block": box(20, 20, 8)}, loads=[PUSH[0] | {"at": [300, 0, 4]}])), "motion.tip")
    assert c["status"] == "unknown" and c["detail"]["reason"] == "missing"


def test_fast_depth_is_the_exact_depth(tmp_path):
    """The rough grid only leaves out points that cannot be the deepest of their row."""
    v = version(tmp_path, {"a": box(30, 20, 8) - rod(4, 20) + rod(1.5, 12, (10, 0, 0))})
    f, rng = v.parts["a"].field, np.random.default_rng(4)
    p, row = rng.uniform(*f.box, (40000, 3)), rng.integers(0, 300, 40000)
    plain = np.zeros(300)
    np.maximum.at(plain, row, f.depth(p))
    assert np.allclose(f.deepest(p, row, 300), plain, atol=1e-6)


@pytest.mark.parametrize("grow, want", [(0.1, "pass"), (0.3, "fail")])
def test_press_in_a_dovetail_is_measured_on_its_faces(tmp_path, grow, want):
    """0.1 mm on both faces of a sharp corner is a press of 0.1 mm, although the corner itself lies deeper."""
    tail = lambda g: md.Manifold.extrude(md.CrossSection([np.array([[-4 - g * 2.414, -g], [4 + g * 2.414, -g], [1, 3 + g], [-1, 3 + g]], float)]), 20)
    block = box(20, 12, 20, (0, 2, 0)) - tail(0.0)
    v = version(tmp_path, {"block": block, "tail": tail(grow) ^ box(30, 6, 18, (0, 0, 1))}, mates=[{"a": "tail", "b": "block", "allowed_overlap_mm": 0.12}])
    c = status(run("fit", v), "fit.overlap")
    deep = c["detail"]["pairs"][0]["overlap_depth_mm"]
    assert c["status"] == want and abs(deep - grow) < 0.03, deep
