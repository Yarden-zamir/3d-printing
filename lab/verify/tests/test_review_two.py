"""Faults that the second independent review got past the bench, each with the nearest good case."""

import json

import bench
import common
import mesh as mesh_check
import numpy as np
import pytest
import strength
from parts import box, rod, run, status, version

BEAM = (box(40, 12, 5, (20, 0, 6)), {"infill": 1, "print_up": [0, 0, 1]})
ROOT = {"part": "r", "at": [0, 0, 8.5], "radius": 3}


def push(id, n, why="hand", **extra):
    return {"id": id, "part": "r", "at": [40, 0, 8.5], "radius": 2, "force_n": [0, 0, -n], "why": why, **extra}


def loads_of(folder, loads, supports=(ROOT,), parts=None, **extra):
    v = version(folder, parts or {"r": BEAM}, loads=list(loads), supports=list(supports), **extra)
    rep = common.Report(v, "quick")
    strength.run(v, rep)
    c = status(rep, "strength.load")
    return c, {r["id"]: r for r in c["detail"]["loads"]}, rep


# ---------------------------------------------------------------------------------------------------------------------
# One name, one thing


def test_support_for_a_load_goes_by_its_id_and_never_by_its_place(tmp_path):
    """Load "1" is the first in the list, so its place is 0 and the place of "other" is 1. The extra support belongs to "1" alone."""
    extra = {"part": "r", "at": [36, 0, 11], "radius": 3, "load": "1"}
    c, rows, _ = loads_of(tmp_path, [push("1", 1), push("other", 20, "knock")], [ROOT, extra])
    assert c["status"] == "fail" and rows["other"]["status"] == "fail" and rows["other"]["factor_low_mid_high"][0] < 1
    plain, alone, _ = loads_of(tmp_path, [push("other", 20, "knock")])
    assert rows["other"]["factor_low_mid_high"] == pytest.approx(alone["other"]["factor_low_mid_high"], rel=1e-3)


def test_support_that_names_a_place_in_the_list_is_refused(tmp_path):
    v = version(tmp_path, {"r": BEAM}, loads=[push("a", 1), push("b", 1)], supports=[ROOT | {"load": "1"}])
    assert [f[1] for f in v.faults] == ["load '1' does not exist"]
    assert not version(tmp_path, {"r": BEAM}, loads=[push("a", 1), push("b", 1)], supports=[ROOT | {"load": "b"}]).faults


JOINT = {"type": "prismatic", "parent": "a", "child": "b", "axis": [1, 0, 0], "limits": [0, 5], "print_in_place": False}
MATE = {"a": "a", "b": "b", "gap_mm": 0.2}


@pytest.mark.parametrize("kind, twice", [
    ("joint", {"joints": [JOINT | {"id": "j"}, JOINT | {"id": "j", "child": "c"}]}),
    ("joint", {"joints": [JOINT | {"id": "joint 2"}, JOINT | {"child": "c"}]}),  # the second gets this name from its place
    ("load", {"loads": [{"id": 1, "part": "a", "at": [0, 0, 5], "force_n": [0, 0, -1]}, {"id": "1", "part": "a", "at": [0, 0, 5], "force_n": [0, 0, -50]}]}),
    ("support", {"supports": [{"id": "s", "part": "a", "at": [0, 0, 0]}, {"id": "s", "part": "b", "at": [20, 0, 0]}]}),
    ("mate", {"mates": [MATE, {"a": "b", "b": "a", "gap_mm": 0.6}]}),
])
def test_repeated_names_stop_the_run(tmp_path, kind, twice):
    s = {"a": box(5, 5, 5), "b": box(5, 5, 5, (20, 0, 0)), "c": box(5, 5, 5, (40, 0, 0))}
    v = version(tmp_path, s, **twice)
    assert len(v.stop) == 1 and kind in v.stop[0][1] and "more than once" in v.stop[0][1]
    one = {k: [x[0], x[1] | ({"id": "other"} if k != "mates" else {"a": "c"})] for k, x in twice.items()}
    assert not version(tmp_path, s, **one).stop


def test_two_sliders_with_their_own_names_are_both_tested(tmp_path):
    """The first must slide 25 mm and meets a wall after 13.5 mm. Under one shared name only the second one counted."""
    s = {"a": box(3, 10, 5, (18, 0, 0)), "b": box(6, 4, 5), "c": box(6, 4, 5, (0, 12, 0))}
    J = [JOINT | {"id": "j", "limits": [0, 25]}, JOINT | {"id": "j2", "child": "c", "limits": [0, 10]}]
    c = status(run("motion", version(tmp_path, s, joints=J)), "motion.range")
    rows = {r["joint"]: r for r in c["detail"]["joints"]}
    assert c["status"] == "fail" and rows["j"]["real"][1] == pytest.approx(13.5, abs=0.1) and not rows["j2"]["blocked"]


def test_assume_file_changes_a_joint_once(tmp_path):
    a = {"parts": [], "joints": [{"id": "j", "limits": [0, 1]}]}
    assert common.merge(a, {"joints": [{"id": "j", "limits": [0, 2]}]})["joints"] == [{"id": "j", "limits": [0, 2]}]
    assert len(common.merge(a, {"joints": [{"id": "j", "limits": [0, 2]}, {"id": "j", "limits": [0, 3]}]})["joints"]) == 2


# ---------------------------------------------------------------------------------------------------------------------
# Every load keeps its row


def test_loads_with_the_same_words_keep_their_own_rows(tmp_path):
    c, rows, rep = loads_of(tmp_path, [push("one", 1), push("two", 180)])
    assert set(rows) == {"one", "two"} and rows["one"]["status"] == "pass"
    assert rows["two"]["status"] != "pass" and c["status"] != "pass"
    assert c["detail"]["loads"][0]["id"] == "two"  # the worst comes first
    c, rows, _ = loads_of(tmp_path, [push("one", 1), push("two", 1.5)])
    assert c["status"] == "pass" and [r["id"] for r in c["detail"]["loads"]] == ["two", "one"]


def test_load_fields_of_the_bench_itself_cannot_be_declared(tmp_path):
    """`group` marks the default pulls of one joint. In a declared load it would hide the load again."""
    _, rows, _ = loads_of(tmp_path, [push("one", 1, group="g"), push("two", 20, group="g")])
    assert set(rows) == {"one", "two"}


def test_summary_tells_where_the_load_acts_and_what_is_missing(tmp_path):
    _, _, rep = loads_of(tmp_path, [push("one", 1), push("off", 1) | {"at": [90, 0, 0]}])
    out = bench.brief(rep.result(), ["one", "off", "ghost"])
    rows = {r["id"]: r for r in out["loads"]}
    assert out["loads_without_a_result"] == ["ghost"]
    assert np.linalg.norm(np.subtract(rows["one"]["acts_on"]["middle"], [40, 0, 8.5])) < 2 and rows["one"]["acts_on"]["area_mm2"] > 0
    assert rows["one"]["print_up"] == {"r": [0, 0, 1]} and rows["one"]["contact_settled"] is True and "sharp_corner" in rows["one"]
    assert rows["off"]["status"] == "unknown" and "mm away" in rows["off"]["why"]
    json.dumps(out)


# ---------------------------------------------------------------------------------------------------------------------
# Direction of the layers


def test_strength_needs_the_print_direction(tmp_path):
    bare = (BEAM[0], {"infill": 1})
    c, rows, _ = loads_of(tmp_path, [push("one", 1)], parts={"r": bare})
    assert c["status"] == "unknown" and c["detail"]["reason"] == "missing" and "print_up" in rows["one"]["why"]
    assert loads_of(tmp_path, [push("one", 1)])[0]["status"] == "pass"
    assert loads_of(tmp_path, [push("one", 20)], parts={"r": bare})[0]["status"] == "fail"  # a fail stays a fail


def test_print_up_is_a_direction_of_the_assembly(tmp_path):
    turn = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]  # by columns: X of the file goes to -Z, Z goes to X
    v = version(tmp_path, {"a": (box(5, 5, 5), {"transform": turn, "print_up": [0, 0, 1]}), "b": (box(5, 5, 5), {"transform": turn})})
    assert np.allclose(v.parts["a"].up, [0, 0, 1]) and np.allclose(v.parts["b"].up, [1, 0, 0])


# ---------------------------------------------------------------------------------------------------------------------
# Resting


@pytest.mark.parametrize("load", [None, [0, 0, -0.001], [0, 0, -5]])
@pytest.mark.parametrize("x, want", [(8, "fail"), (0, "pass")])
def test_block_that_only_a_load_keeps_up(tmp_path, load, x, want):
    """The support lies beside the centre of mass. A push right above it steadies the block, and without it the block falls."""
    loads = [{"id": "p", "at": [x, 0, 6], "part": "a", "force_n": load}] if load else []
    v = version(tmp_path, {"a": box(24, 16, 6)}, loads=loads, supports=[{"part": "a", "at": [x, 0, 0], "radius": 2, "rest": True}])
    c = status(run("motion", v), "motion.tip")
    assert c["status"] == want and c["detail"]["stays_without_load"] == (want == "pass"), c


def test_resting_block_that_a_push_moves(tmp_path):
    v = version(tmp_path, {"a": box(24, 16, 6)}, loads=[{"id": "p", "at": [0, 0, 6], "part": "a", "force_n": [2, 0, -2]}], supports=[{"part": "a", "at": [0, 0, 0], "radius": 2, "rest": True}])
    c = status(run("motion", v), "motion.tip")
    assert c["status"] == "fail" and c["detail"]["stays_without_load"] and c["detail"]["loads"][0]["stays_with_the_load"] is False


def test_support_that_misses_gives_no_resting_pass(tmp_path):
    v = version(tmp_path, {"a": box(24, 16, 6)}, supports=[{"part": "a", "at": [90, 0, 0], "radius": 2, "rest": True}])
    assert status(run("motion", v), "motion.tip")["status"] == "unknown"


# ---------------------------------------------------------------------------------------------------------------------
# Overlap, play, end of a range, roofs, devices


@pytest.mark.parametrize("shift", [0, 0.01])
def test_two_parts_at_the_same_place_clash(tmp_path, shift):
    block = box(12, 10, 8)
    c = status(run("fit", version(tmp_path, {"a": block, "b": block.translate([shift, 0, 0])})), "fit.overlap")
    assert c["status"] == "fail" and c["value"] > 7.5
    allowed = version(tmp_path, {"a": block, "b": block.translate([shift, 0, 0])}, mates=[{"a": "a", "b": "b", "allowed_overlap_mm": 0.3}])
    assert status(run("fit", allowed), "fit.overlap")["status"] == "fail"


def test_faces_that_touch_or_press_a_little_keep_their_depth(tmp_path):
    block = box(12, 10, 8)
    assert status(run("fit", version(tmp_path, {"a": block, "b": block.translate([12, 0, 0])})), "fit.overlap")["status"] == "pass"
    ring = version(tmp_path, {"a": rod(5.1, 10), "b": box(20, 20, 10) - rod(5, 12, (0, 0, -1))}, mates=[{"a": "a", "b": "b", "allowed_overlap_mm": 0.1}])
    row = status(run("fit", ring), "fit.overlap")
    assert row["status"] == "pass" and row["detail"]["pairs"][0]["overlap_depth_mm"] == pytest.approx(0.1, abs=0.015)


@pytest.mark.parametrize("y, loose", [(14, True), (30, True), (9, False)])
def test_play_counts_in_every_direction(tmp_path, y, loose):
    """An 8 mm square pin in a 9 mm wide slot. Across the slot it has 0.5 mm, along it 3 mm, 11 mm or 0.5 mm."""
    socket = box(max(22, y + 8), max(22, y + 8), 10) - box(9, y, 12, (0, 0, -1))
    v = version(tmp_path, {"pin": box(8, 8, 7, (0, 0, 1)), "socket": socket}, mates=[{"a": "pin", "b": "socket", "clearance_mm": [0.1, 0.75]}])
    c = status(run("fit", v), "fit.variation")
    row = c["detail"]["worst"] and next(r for r in status(run("fit", v), "fit.overlap")["detail"]["pairs"])
    assert (row["chance_too_loose"] > 0.5) == loose and (c["status"] == "fail") == loose
    if loose:
        assert row["play_mm"] == pytest.approx((y - 8) / 2, abs=0.15) and abs(row["play_along"][1]) > 0.9


def test_play_along_a_slide_is_wanted(tmp_path):
    """The same slot as the way of a slider is no loose fit. Neither is a square pin that stands turned by 45 degrees."""
    s = {"pin": box(8, 8, 7, (0, 0, 1)), "socket": box(22, 22, 10) - box(9, 14, 12, (0, 0, -1))}
    m = [{"a": "pin", "b": "socket", "clearance_mm": [0.1, 0.75]}]
    slide = version(tmp_path, s, mates=m, joints=[{"id": "j", "type": "prismatic", "parent": "socket", "child": "pin", "axis": [0, 1, 0], "limits": [-2, 2], "print_in_place": False}])
    assert status(run("fit", slide), "fit.variation")["status"] == "pass"
    s = {"pin": box(8, 8, 7, (0, 0, 1)).rotate([0, 0, 45]), "socket": box(24, 24, 10) - box(9, 9, 12, (0, 0, -1)).rotate([0, 0, 45])}
    assert status(run("fit", version(tmp_path, s, mates=m)), "fit.variation")["status"] == "pass"


@pytest.mark.parametrize("early, want", [(0.14, "fail"), (0.0, "pass"), (-0.4, "pass")])
def test_range_that_ends_early_far_from_the_axis(tmp_path, early, want):
    """At 205 mm a stop that is 0.14 mm early costs only 0.04 degrees, and the part still hits it."""
    s = {"stop": box(12, 4, 5, (205, 4 - early, 0)).rotate([0, 0, 10]), "arm": box(6, 4, 5, (205, 0, 0))}
    J = {"id": "j", "type": "revolute", "parent": "stop", "child": "arm", "axis": [0, 0, 1], "origin": [0, 0, 0], "limits": [0, 10], "print_in_place": False}
    c = status(run("motion", version(tmp_path, s, joints=[J])), "motion.range")
    assert c["status"] == want, c["detail"]["joints"]


@pytest.mark.parametrize("tab, want", [(10, "warn"), (1, "pass"), (0, "pass")])
def test_tab_at_the_side_of_a_bridge(tmp_path, tab, want):
    """An 8 mm bridge is fine. A tab that goes on from its side for 10 mm has nothing under it."""
    top = box(16, 24, 2, (0, 0, 8)) + (box(4, tab + 1, 2, (0, 12 + (tab - 1) / 2, 8)) if tab else box(1, 1, 1, (0, 0, 8.5)))
    s = box(4, 24, 9, (-6, 0, 0)) + box(4, 24, 9, (6, 0, 0)) + top
    rep = run("mesh", version(tmp_path, {"a": (s, {"print_up": [0, 0, 1]})}))
    c = status(rep, "mesh.roof")
    assert c["status"] == want, c["detail"]
    if want == "warn":
        r = c["detail"]["roofs"][0]
        assert r["kind"] == "ledge" and r["span_mm"] == pytest.approx(tab, abs=1.0) and r["at"][1] > 18


def test_long_part_of_a_roof_beside_a_short_bridge(tmp_path):
    """The wide middle spans 8 mm. A narrow arm of the same roof must span 24 mm between its ends."""
    low = box(4, 24, 8, (-6, 0, 0)) + box(4, 24, 8, (6, 0, 0)) + box(6, 4, 8, (0, 38, 0))
    s = low + box(16, 24, 2, (0, 0, 7.9)) + box(3, 30, 2, (0, 25, 7.9))
    kinds = {r[0]: r[1] for r in mesh_check.roofs(version(tmp_path, {"a": (s, {"print_up": [0, 0, 1]})}).parts["a"], 120)}
    assert max(kinds.values()) > 10


@pytest.mark.parametrize("gap, pad, want", [(2.9, False, "unknown"), (0, False, "pass"), (0.3, False, "pass"), (2.9, True, "pass")])
def test_device_must_touch_what_carries_it(tmp_path, gap, pad, want):
    s = {"r": BEAM, "dev": (box(8, 8, 5, (36, 0, 11 + gap)), {"material": "existing device", "context": True})}
    if pad:
        s["pad"] = (box(6, 6, gap, (36, 0, 11)), {"material": "rubber"})
    c, rows, _ = loads_of(tmp_path, [{"id": "one", "part": "dev", "at": [36, 0, 16 + gap], "radius": 2, "force_n": [0, 0, -1], "why": "hand"}], parts=s)
    assert c["status"] == want, rows
    if want == "unknown":
        assert "2.9 mm away" in rows["one"]["why"]


def test_table_carries_a_part_that_bends_down_to_it(tmp_path):
    """A thin plate on two feet of 1 mm. A small push stays above the table. A large one is carried by it, so the middle comes
    down 1 mm and no further, and the feet and the table together push back the whole load."""
    plate = box(120, 20, 1.2, (0, 0, 1)) + box(4, 20, 1.1, (-58, 0, 0)) + box(4, 20, 1.1, (58, 0, 0))
    for n, down in ((0.05, False), (20, True)):
        v = version(tmp_path, {"r": (plate, {"infill": 1, "print_up": [0, 0, 1]})}, loads=[{"id": "p", "part": "r", "at": [0, 0, 2.2], "radius": 3, "force_n": [0, 0, -n]}])
        rep = common.Report(v, "quick")
        strength.run(v, rep)
        row = status(rep, "strength.load")["detail"]["loads"][0]
        assert ("on_table_n" in row) == down, row
        if down:
            assert 0.8 * n < row["on_table_n"] < n and 0.9 < row["bend_mm"] < 1.3 and row["contact_settled"]
        else:
            assert row["bend_mm"] < 0.5


# ---------------------------------------------------------------------------------------------------------------------
# A pressed part in its place. The paws of the printed axolotl went over a ridge, then sat free, turned and came off.


def snapped(folder, key, seat_gap, **mate):
    """A cap on a flared peg. The ridge presses 0.2 mm on the way. `key` is a flat on peg and hole, `seat_gap` the play in place."""
    peg = rod(3, 6, (0, 0, 2)) + rod(3, 1, (0, 0, 5), r2=3.4) + rod(3.4, 1, (0, 0, 6), r2=3)
    hole = rod(3 + seat_gap, 6.1, (0, 0, 1.9)) + rod(3 + seat_gap, 1, (0, 0, 5), r2=3.4 + seat_gap) + rod(3.4 + seat_gap, 1, (0, 0, 6), r2=3 + seat_gap)
    if key:
        peg, hole = peg - box(3, 12, 8, (3.5, 0, 2)), hole - box(3, 12, 8, (3.5 + seat_gap, 0, 1.8))
    s = {"base": box(14, 14, 2) + peg, "cap": box(12, 12, 8, (0, 0, 2 + seat_gap)) - hole}
    m = {"a": "cap", "b": "base", "allowed_overlap_mm": 0.45, "insert": [0, 0, 1], **mate}
    return status(run("fit", version(folder, s, mates=[m])), "fit.seat")


def test_cap_that_sits_free_after_its_ridge(tmp_path):
    c = snapped(tmp_path, key=False, seat_gap=0.14)
    row = c["detail"]["seats"][0]
    assert c["status"] == "unknown" and c["detail"]["reason"] == "unsure"
    assert row["press_in_place_mm"] < 0.02 and row["press_on_the_way_mm"] > 0.15 and "turn_by_hand_deg" not in row and "turning" in row["why"]


def test_cap_with_a_flat_stops_the_turn(tmp_path):
    row = snapped(tmp_path, key=True, seat_gap=0.05)["detail"]["seats"][0]
    assert "turn_by_hand_deg" in row and "turning" not in row.get("why", "")


def test_declared_play_and_turn_are_no_question(tmp_path):
    assert snapped(tmp_path, key=False, seat_gap=0.14, clearance_mm=[0.0, 0.5], may_turn=True)["status"] == "pass"


def test_part_that_stands_on_one_edge_is_not_held(tmp_path):
    """A wedge touches the table along a line and can turn around it. That is an open question, not a crash and no pass."""
    wedge = box(30, 10, 6).rotate([0, 12, 0])
    points = wedge.to_mesh().vert_properties[:, :3]
    top = points[points[:, 2].argmax()]
    c, rows, _ = loads_of(tmp_path, [{"id": "p", "part": "r", "at": top.tolist(), "radius": 4, "force_n": [0, 0, -5]}], [], {"r": (wedge, {"infill": 1, "print_up": [0, 0, 1]})})
    assert c["status"] == "unknown" and "one edge" in rows["p"]["why"]
