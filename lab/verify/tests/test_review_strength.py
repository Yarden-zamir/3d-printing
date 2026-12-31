"""Faults in strength and snap that an independent review and a first real design got past the bench, with the nearest good case."""

import sys
from pathlib import Path

import common
import numpy as np
import pytest
import strength
from parts import box, rod, run, status, version

DOWN = {"id": "tip", "part": "bar", "at": [30, 0, 2], "radius": 2, "force_n": [0, 0, -27]}
ROOT = {"part": "bar", "at": [0, 0, 2], "radius": 2}


def beam(folder, load=None, support=None, **extra):
    """A solid 30 x 8 x 4 mm bar held at x = 0, with 27 N at its end."""
    bar = (box(30, 8, 4, (15, 0, 0)), {"infill": 1.0, "print_up": [0, 0, 1]})
    v = version(folder, {"bar": bar}, loads=[DOWN | (load or {})], supports=[ROOT | (support or {})], **extra)
    rep = common.Report(v, "quick")
    strength.run(v, rep)
    return status(rep, "strength.load")


def test_beam_that_breaks_and_beam_that_holds(tmp_path):
    c = beam(tmp_path)
    assert c["status"] == "fail" and 0.1 < c["value"] < 0.6
    patch = c["detail"]["loads"][0]["acts_on"]
    assert np.linalg.norm(np.subtract(patch["middle"], [30, 0, 2])) < 2 and patch["share_into_support"] == 0
    assert beam(tmp_path, {"force_n": [0, 0, -1]})["status"] == "pass"


@pytest.mark.parametrize("load, support, word", [
    ({}, {"at": [300, 0, 2]}, "support at [300.0, 0.0, 2.0] is 270.0 mm away"),
    ({}, {"part": "baz"}, "'baz' is not in the assembly"),
    ({"at": [-300, 0, 2]}, {}, "load at [-300.0, 0.0, 2.0] is 300.0 mm away"),
    ({"at": [0, 0, 2], "force_n": [0, 0, -500]}, {}, "straight into the support"),
])
def test_load_or_support_in_the_wrong_place_is_unknown(tmp_path, load, support, word):
    c = beam(tmp_path, load, support)
    assert c["status"] == "unknown" and c["value"] is None and c["detail"]["reason"] == "missing"
    assert word in c["detail"]["loads"][0]["why"]


def test_support_on_a_part_that_the_load_never_reaches(tmp_path):
    s = {"bar": box(30, 8, 4, (15, 0, 0)), "far": box(10, 10, 10, (100, 0, 0))}
    v = version(tmp_path, s, loads=[DOWN], supports=[{"part": "far", "at": [100, 0, 0]}])
    c = status(run("strength", v), "strength.load")
    assert c["status"] == "unknown" and "nothing joins" in c["detail"]["loads"][0]["why"]


def test_undeclared_loads_never_pass(tmp_path):
    c = status(run("strength", version(tmp_path, {"block": box(30, 30, 20)})), "strength.load")
    assert c["status"] == "unknown" and c["detail"]["reason"] == "missing" and c["detail"]["assumed_loads"]
    assert all(r["factor_low_mid_high"][0] > 2 for r in c["detail"]["loads"] if r["status"] == "pass")


def test_default_pull_ignores_the_height_of_the_origin(tmp_path):
    """The same chain with its joint origin on the plate and in the middle. The pull must stay the same, and must try both slants."""
    s = {"a": box(20, 10, 10), "b": box(20, 10, 10, (20.5, 0, 0))}
    way = {}
    for z in (0, 5):
        v = version(tmp_path, s, joints=[{"id": "j", "parent": "a", "child": "b", "type": "revolute", "origin": [10.2, 0, z], "axis": [0, 0, 1], "limits": [-5, 5]}])
        way[z] = np.array([x["force_n"] for x in strength.default_loads(v, common.Report(v, "quick"))])
    assert np.allclose(way[0], way[5])
    assert np.allclose(way[0], 30 * np.array([[1, 0, 0], [0.7071, 0, 0.7071], [0.7071, 0, -0.7071]]), atol=1e-3)


def test_quick_set_names_the_joints_it_leaves_out(tmp_path):
    s = {f"p{i}": box(10, 10, 10, (10.5 * i, 0, 0)) for i in range(6)}
    J = [{"id": f"j{i}", "parent": f"p{i}", "child": f"p{i + 1}", "type": "revolute", "origin": [10.5 * i + 5.2, 0, 0], "axis": [0, 0, 1], "limits": [-5, 5]} for i in range(5)]
    v, left = version(tmp_path, s, joints=J), []
    loads = strength.default_loads(v, common.Report(v, "quick"), False, left)
    assert {x["group"] for x in loads} | {t.split()[3] for t in left} == {f"j{i}" for i in range(5)} and left
    assert len(strength.default_loads(v, common.Report(v, "full"), True)) == 15


def snap(folder, parts, **mate):
    v = version(folder, parts, mates=[{"a": "cup", "b": "plug", "allowed_overlap_mm": 0.1} | mate])
    rep = common.Report(v, "quick")
    __import__("fit").run(v, rep)
    strength.snaps(v, rep, False)
    return rep, status(rep, "strength.snap")


CUP = box(16, 16, 6) - rod(4, 5, (0, 0, 2))


def test_two_steel_parts_do_not_stop_the_check(tmp_path):
    _, c = snap(tmp_path, {"cup": (CUP, {"material": "steel"}), "plug": (rod(4.1, 4, (0, 0, 2)), {"material": "steel"})})
    assert c["status"] == "unknown" and c["detail"]["reason"] == "missing" and "neither part bends" in c["detail"]["not_tested"][0]


def test_thin_soft_pad_with_a_negative_gap(tmp_path):
    """The first real design: a thin strip in a groove. An empty mesh stopped this check."""
    groove = box(40, 20, 8) - box(41, 5, 1.6, (0, 0, 6.4))
    strip = (box(40, 5.15, 1.6, (0, 0, 6.4)), {"material": "TPU for AMS"})
    _, c = snap(tmp_path, {"cup": groove, "plug": strip}, gap_mm=-0.1)
    row = c["detail"]["snaps"][0]
    assert c["status"] in ("pass", "warn") and row["push_in"]["nominal"] > 0 and row["real_press_mm"][1] > row["press_mm"]


def test_pieces_go_in_one_at_a_time(tmp_path):
    """Two equal plugs of one part need the force of one plug each, not of both."""
    two = CUP + box(16, 16, 6, (30, 0, 0)) + box(20, 4, 2, (15, 0, 0)) - rod(4, 5, (30, 0, 2))
    one_plug = rod(4.1, 2, (0, 0, 4))  # short, because friction locks a long soft plug
    both = one_plug + rod(4.1, 2, (30, 0, 4))
    soft = {"material": "TPU for AMS"}
    single = snap(tmp_path, {"cup": two, "plug": (one_plug, soft)})[1]["detail"]["snaps"]
    pair = snap(tmp_path, {"cup": two, "plug": (both, soft)})[1]["detail"]["snaps"]
    assert [r["piece"] for r in pair] == ["1 of 2", "2 of 2"]
    for r in pair:
        assert abs(r["push_in"]["low"] / single[0]["push_in"]["low"] - 1) < 0.2  # low friction, because more friction may lock this plug


def test_equal_buttons_are_tested_once(tmp_path):
    soft = {"material": "TPU for AMS"}
    cup = box(80, 16, 6)
    s = {}
    for i in range(4):
        cup -= rod(4, 5, (18 * i - 27, 0, 2))
        s[f"plug{i}"] = (rod(4.1, 4, (18 * i - 27, 0, 2)), soft)
    v = version(tmp_path, {"cup": cup, **s}, mates=[{"a": "cup", "b": k, "allowed_overlap_mm": 0.1} for k in s])
    todo, twins = strength.alike(v, [("cup", k, None, None) for k in s], {})
    assert len(todo) == 1 and list(twins.values()) == [["plug1", "plug2", "plug3"]]


def test_hard_push_is_a_range(tmp_path):
    """A deep press is a risk with its range. A plug that slides in stays quiet."""
    soft = {"material": "TPU for AMS"}
    push = lambda size, high: [p for p in snap(tmp_path, {"cup": CUP, "plug": (rod(size, high, (0, 0, 6 - high)), soft)})[0].problems if "hard push" in p["what"]]
    hard = push(4.1, 3)
    assert hard and all(x in hard[0]["what"] for x in ("risk", "at low friction", "at middle friction", "at high friction"))
    assert not push(3.98, 3)


def test_kit_passes_on_what_the_bench_needs(tmp_path):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "model"))
    pytest.importorskip("PIL")
    from kit import Assembly

    a = Assembly()
    a.add("base", None, print_up=(0, 0, 1), infill=0.4, keep_pose=True)
    a.add("pad", None, material="TPU for AMS")
    a.add("desk", None, scenery=True)
    a.mate("base", "pad", -0.1, clearance=(-0.2, 0), insert=(0, 0, 1), travel=4)
    a.load("base", (0, 0, 5), (0, 0, -10), "a hand", id="hand", radius=8)
    a.support("base", (0, 0, 0), load="hand", rest=True)
    d = a.description()
    stop, faults = common.inspect(d)
    assert not stop and not faults
    assert d["parts"][0]["print_up"] == [0, 0, 1] and d["parts"][0]["infill"] == 0.4 and d["parts"][0]["keep_pose"] and d["parts"][2]["scenery"]
    assert d["supports"] == [{"part": "base", "at": [0, 0, 0], "radius": 5, "load": "hand", "rest": True, "id": "support 1"}]
    assert d["mates"][0] == {"a": "base", "b": "pad", "gap_mm": -0.1, "allowed_overlap_mm": 0.1, "clearance_mm": [-0.2, 0], "insert": [0, 0, 1], "travel_mm": 4}
    with pytest.raises(ValueError):
        a.support("nothing", (0, 0, 0))


def test_push_does_not_depend_on_which_nodes_carry_it(tmp_path):
    """A long contact once took 260 random nodes of many: another choice changed the force by a factor of two."""
    plate = box(24, 9, 4) - box(18, 3, 6, (0, 0, 1.5))
    v = version(tmp_path, {"plate": plate, "bar": (box(17, 3.1, 3, (0, 0, 1.5)), {"material": "TPU for AMS"})})
    A, B = (v.parts[k] for k in ("bar", "plate"))
    A = strength.replace(A, material=A.material.stretched())
    got = [strength.sn.snap(A, B, np.array([0, 0, 1.0]), 3.0, strength.sizes([A, B], 4000), steps=10, most=n)[0]["push_in"]["low"] for n in (150, 400)]
    assert got[0] > 1 and abs(got[0] / got[1] - 1) < 0.3, got  # fewer nodes dent more, so some change stays
