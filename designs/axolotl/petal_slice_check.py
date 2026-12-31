"""Read only. Verify delivered 3MFs, plate placement and selected toolpaths."""

import json
import math
import re
import sys
import zipfile
from pathlib import Path

import numpy as np
import trimesh

import petal as p
import petal_plates as pp
from model import O


def settings(g, color, layer_count):
    # Read the active commands, never a match in the commented start template.
    bed = (75 if pp.DESIGN == "G" else 70) if color == "black" else 35
    nozzle = 255 if color == "black" else 230
    setup = {
        "curr_bed_type": "Textured PEI Plate",
        "printer_model": "Bambu Lab P2S",
        "textured_plate_temp": bed,
        "textured_plate_temp_initial_layer": bed,
        "nozzle_temperature": nozzle,
        "nozzle_temperature_initial_layer": nozzle,
        "timelapse_type": 0,
    }
    for key, value in setup.items():
        assert f"; {key} = {value}\n" in g, (key, value)

    def temps(cmd):
        return [int(t) for t in re.findall(rf"^[ ]*{cmd} S(\d+)", g, re.MULTILINE) if int(t)]

    assert set(temps("M140")) == set(temps("M190")) == {bed}
    for cmd in ("M104", "M109"):
        assert temps(cmd)[-1] == max(temps(cmd)) == nozzle
    flush = {int(t) for t in re.findall(r"^[ ]*M620\.10 .*? T(\d+) ", g, re.MULTILINE)}
    assert flush == ({255} if color == "black" else {240})
    frames = g.split("; CHANGE_LAYER\n")[1:]
    assert len(frames) == layer_count
    assert all(
        re.search(
            r"^M1002 judge_flag timelapse_record_flag\nM622 J1\n(?:[^\n]*\n){0,6}?[ ]*M971 S11 C10 O0 T0$",
            s,
            re.MULTILINE,
        )
        for s in frames
    )
    return {
        "bed_C": bed,
        "nozzle_C": nozzle,
        "flush_command_T": flush.pop(),
        "conditional_timelapse_frames": len(frames),
    }


def vein_centres():
    pair = sorted(pp.flat("veins").split(), key=lambda s: s.bounds[0, 1])
    from_bed = []
    for j, mesh in enumerate(pair):
        placed = trimesh.load(pp.D / "black" / f"vein-{j}.stl")
        shift = (placed.bounds - mesh.bounds).mean(axis=0)[:2]
        for b, y, _ in p.vein_tips():
            from_bed.append(np.array([b, (2 * j - 1) * y]) + shift)
    return np.array(from_bed)


def lock_widths(color, paths):
    """Check that slicing preserved the six flares and their receiving lips.

    At the centre of each lock, cross the perimeter paths normal to the
    branch. Include the nominal bead width; this is not a flow model.
    """
    matrices = json.loads((pp.D / "assembly.json").read_text())
    black = color == "black"
    flat = np.linalg.inv(p.FLAT_VEIN if black else p.FLAT_GILL)
    lines = np.asarray(paths)
    widths = []
    for j, sign in enumerate((-1, 1)):
        offset = (flat @ matrices[f"vein-{j}" if black else "gills"])[:2, 3]
        for x, y, a in p.vein_tips():
            axis = np.array([math.sin(a), sign * math.cos(a)])
            normal = np.array([axis[1], -axis[0]])
            centre = np.array([x, sign * y]) - 2.3 * axis - offset
            u, v = lines[:, :2] - centre, lines[:, 2:4] - centre
            cross = ((u @ axis) * (v @ axis) < 0) & (np.linalg.norm(u, axis=1) < 5)
            assert np.all(lines[cross, 6] == 1), "recheck lock width if slicer fits arcs here"
            start, delta = u[cross], v[cross] - u[cross]
            t = -(start @ axis) / (delta @ axis)
            dist = (start + t[:, None] * delta) @ normal
            scale = np.linalg.norm(delta, axis=1) / np.abs(delta @ axis)
            edge = dist + np.sign(dist) * lines[cross, 4] * scale * (0.5 if black else -0.5)
            by_layer = []
            shift = 0 if black else round((p.BACK - p.RIB) / 0.2)
            for layer in range(2, 10):
                values = edge[lines[cross, 5] == layer + shift]
                by_layer.append(min(values[values > 0]) - max(values[values < 0]))
            widths.append(by_layer)
    return np.array(widths)


def verify(color, root, locks=None):
    d = root / color
    stats = json.loads((d / "result.json").read_text())
    assert stats["return_code"] == 0
    r = stats["sliced_plates"][0]
    assert len(r["filaments"]) == 1 and not r["filament_change_times"] and not r.get("warning_message")
    for path in (pp.D / color).glob("*.stl"):
        assert (d / path.name).read_bytes() == path.read_bytes()
    with zipfile.ZipFile(d / (color + ".gcode.3mf")) as z:
        assert z.testzip() is None
        data = z.read("Metadata/plate_1.gcode")
    assert data == (d / "plate_1.gcode").read_bytes()
    g = data.decode("utf-8")
    for setting in (
        "enable_support = 0",
        "nozzle_diameter = 0.4",
        "layer_height = 0.2",
        "wall_loops = 3",
        "sparse_infill_density = 10%",
        "sparse_infill_pattern = gyroid",
        "filament_type = " + ("PETG" if color == "black" else "TPU-AMS"),
    ):
        assert "; " + setting + "\n" in g, setting
    grams = r["filaments"][0]["total_used_g"]
    if color == "black":
        assert grams <= 45
    x = y = z = 0.0
    feature = ""
    over = 0.0
    layers = set()
    groups = set()
    relief = [0, 0, 0]
    mouth = {}
    poppy = pp.DESIGN == "G"
    paths = []
    width = 0
    if color == "black" and poppy:
        tips = vein_centres()
        tip_moves = np.zeros((9, 6), int)
    for line in g.splitlines():
        if line.startswith("; Z_HEIGHT: "):
            z = float(line.split()[-1])
            layers.add(z)
        elif line.startswith("; FEATURE: "):
            feature = line[11:]
        elif line.startswith("; LINE_WIDTH: "):
            width = float(line.split()[-1])
        elif z and line.startswith(("G1 ", "G2 ", "G3 ")):
            v = {k: float(n) for k, n in re.findall(r"([XYE])(-?[.\d]+)", line.split(";")[0])}
            prev = (x, y)
            x, y = v.get("X", x), v.get("Y", y)
            if not v.get("E", 0) > 0 or (x, y) == prev:
                continue
            if (
                locks is not None
                and z <= 3.4
                and feature in ("Outer wall", "Overhang wall")
                and (75 < y < 96 if color == "black" else 84 < x < 125)
            ):
                assert width > 0
                paths.append((*prev, x, y, width, round(z * 5), int(line[1])))
            if feature == "Overhang wall":
                over = max(over, math.dist(prev, (x, y)))
                if color == "black" and 8.9 <= z <= 9.65 and 40 < x < 42.5 and 124 < y < 132:
                    mouth.setdefault(z, []).append(y)
            if color == "black" and poppy and z <= 1.8 and 79 < y < 95:
                tip_moves[round(z * 5) - 1] += np.linalg.norm(tips - (x, y), axis=1) < 1.65
            if color == "red":
                if z == 0.2:
                    groups.add("gills" if x < 125 else "face" if 113 < y < 143 else (x < 150, y < 128))
                # Above the stamp base: both eyes and the small mouth must
                # still be distinct. In this orientation X is height on face.
                if z == 8.8:
                    if 138 < x < 142.5 and abs(y - 128) < 4.15:
                        relief[1] += 1
                    if 142.5 < x < 147.5 and 5 < abs(y - 128) < 15:
                        relief[0 if y < 128 else 2] += 1
    result = {
        "grams": round(grams, 2),
        "time": g.split("total estimated time: ")[1].splitlines()[0],
        "changes": r["filament_change_times"],
        "layers": len(layers),
        "max_overhang_wall_move": round(over, 2),
    }
    result.update(settings(g, color, len(layers)))
    if locks is not None:
        locks[color] = lock_widths(color, paths)
    if color == "black":
        assert over < 5  # old 23 mm wall advancing 0.41 mm per layer should be gone
        spans = {str(z): round(max(a) - min(a), 2) for z, a in mouth.items()}
        assert 5 < max(spans.values()) < 8
        if poppy:
            assert min(tip_moves.flatten()) >= 2, tip_moves
            result["vein_tips_present_all_nine_base_layers"] = 6
            assert 3 < spans["9.4"] < 5
        result["mouth_overhang_y_envelope_mm"] = spans
    else:
        assert len(groups) == 6 and min(relief) > 4
        result.update(bed_groups=len(groups), relief_moves_z8_8=relief)
    return result


if __name__ == "__main__":
    args = sys.argv[1:]
    if args and args[0] in p.LOOK:
        pp.select(args.pop(0))
    root = Path(args[0]) if args else (O / "poppy" / "slices" if pp.DESIGN == "G" else O / "mochi")
    locks = {} if pp.DESIGN == "G" else None
    report = {c: verify(c, root, locks) for c in ("black", "red")}
    if locks:
        foot, groove = locks["black"], locks["red"]
        snap = foot.max(axis=1) - groove.min(axis=1)
        seat = (groove - foot).min(axis=1)
        assert np.all((snap > 0.25) & (snap < 0.55)) and np.all(seat > 0.15), (
            snap,
            seat,
        )
        report["locks"] = {
            "flare_minus_entry_width_mm": snap.round(3).tolist(),
            "min_seated_width_clearance_mm": seat.round(3).tolist(),
        }
    print(report)
    (root / "verified.json").write_text(json.dumps(report, indent=2))
