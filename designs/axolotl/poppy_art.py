"""Render only the actual G slice inputs. uv run --no-project --python 3.13 --with numpy --with bpy poppy_art.py [width] [samples]"""

import json
import sys
from math import radians
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

import petal as p
import studio as st

D = Path(__file__).parent.resolve() / "out" / "poppy"
P = D / "pictures" / "frames"
P.mkdir(exist_ok=True, parents=True)
plan = json.loads((D / "plates" / "plates.json").read_text())
assembly = {n: Matrix(m) for n, m in json.loads((D / "plates" / "assembly.json").read_text()).items()}
w = int(sys.argv[1]) if len(sys.argv) > 1 else 1640
samples = int(sys.argv[2]) if len(sys.argv) > 2 else 48
st.setup(w, w, samples, "EDE5DA")
scene = st.S
scene.render.threads_mode = "FIXED"
scene.render.threads = 4
scene.view_settings.exposure = -0.82
for m, color, rough in [("black", (0.018, 0.018, 0.021, 1), 0.4), ("red", (0.68, 0.021, 0.026, 1), 0.405)]:
    b = st.M[m].node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = color
    b.inputs["Roughness"].default_value = rough
st.M["floor"].node_tree.nodes["Emission"].inputs[1].default_value = 1.66
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 1.66
for loc, e, size in (((-125, -255, 90), 1.05e5, 98), ((180, -40, 160), 2.28e5, 82)):
    l = bpy.data.lights.new("r", "AREA")
    l.energy = e
    l.size = size
    q = bpy.data.objects.new("r", l)
    scene.collection.objects.link(q)
    q.location = loc
    q.rotation_euler = (Vector((20, 0, 10)) - q.location).to_track_quat("-Z", "Y").to_euler()

pieces = {n: st.load(n, k, D / "slices" / k) for k in ("black", "red") for n, _ in plan[k]["parts"]}
identity = Matrix.Identity(4)
T = Matrix.Translation
upside = T((0, 0, 26)) @ Matrix.Rotation(radians(180), 4, "X")
flat = Matrix(p.FLAT_GILL).inverted()
paw = [n for n in pieces if n.startswith("paw-")]
crown = ["gills", "vein-0", "vein-1"]
annotations = {}


def still(name, transforms, camera, target, framing, ratio, plate=False, perspective=False, arrows=()):
    for n, o in pieces.items():
        o.hide_render = n not in transforms
        if not o.hide_render:
            o.matrix_world = transforms[n] if plate else transforms[n] @ assembly[n]
    scene.render.resolution_y = round(w * ratio)
    st.camera(camera, target, framing)
    c = scene.camera
    c.data.type = "PERSP" if perspective else "ORTHO"
    c.data.ortho_scale = framing
    bpy.context.view_layer.update()

    def xy(pt):
        r = world_to_camera_view(scene, c, Vector(pt))
        return (round(r.x * w), round((1 - r.y) * scene.render.resolution_y))

    annotations[name] = [(xy(start), xy(end)) for start, end in arrows]
    st.still(P / f"{name}.png")


all_parts = {n: identity for n in pieces}
still("front", all_parts, (-180, 0, 28), (13, 0, 14.45), 91, 0.51, perspective=True)
still("three", all_parts, (-134, -100, 90), (26, -3.5, 10.6), 86, 0.725, perspective=True)
for k in ("black", "red"):
    # A direct overhead view: the whole square is 256 x 256 mm, no auto-arrange.
    still(
        k,
        {n: T((-128, -128, 0)) for n, _ in plan[k]["parts"]},
        (0, -0.001, 400),
        (0, 0, 0),
        256,
        1,
        plate=True,
    )
flip = lambda point: upside @ Vector(point)
still(
    "1",
    {"linked": upside, "face": upside @ T((p.TRAVEL, 0, -36))},
    (-88, -167, 154),
    (21, 0, 34),
    94,
    0.77,
    arrows=[(flip((11, 0, -19)), flip((11, 0, -2)))],
)
still(
    "2",
    {"gills": flat, "vein-0": T((0, 0, 32)) @ flat, "vein-1": T((0, 0, 32)) @ flat},
    (-186, 0, 151),
    (16, 0, 17),
    86,
    0.77,
    arrows=[((16, y, 24), (16, y, 12)) for y in (-23, 23)],
)
slide = -46 * p.UP
still(
    "3",
    {"linked": upside, "face": upside, **{n: upside @ T(slide) for n in crown}},
    (-98, -207, 92),
    (15, 0, 37),
    104,
    0.77,
    arrows=[(flip((p.X0 - 11, 0, -22)), flip((p.X0 - 1.5, 0, -3)))],
)
still(
    "4",
    {**all_parts, **{n: T((0, 0, 33)) for n in paw}},
    (78, -202, 280),
    (61, 0, 14),
    127,
    0.77,
    arrows=[((x, y, 32), (x, y, 5.5)) for x in (44.7, 84.8) for y in (-19.75, 19.75)],
)
(P / "arrows.json").write_text(json.dumps(annotations))
