"""Render assembled STLs with Blender/Cycles, OPTIX. [output] [letters] [width] [samples] [views]"""

import sys
from pathlib import Path

import bpy

import studio as st
from studio import JX, NAMES, H, M, Matrix, Vector, camera, radians, still

out = Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True, parents=True)
letters = sys.argv[2]
w, n = int(sys.argv[3]), int(sys.argv[4])
shots = sys.argv[5:]
st.setup(w, int(w * 0.75), n, "EDE5DA")
sc = st.S
sc.render.threads_mode = "FIXED"
sc.render.threads = 4
sc.view_settings.exposure = -0.82
b = M["black"].node_tree.nodes["Principled BSDF"]
b.inputs["Base Color"].default_value = (0.018, 0.018, 0.021, 1)
b.inputs["Roughness"].default_value = 0.4
b = M["red"].node_tree.nodes["Principled BSDF"]
b.inputs["Base Color"].default_value = (0.68, 0.021, 0.026, 1)
b.inputs["Roughness"].default_value = 0.405
M["floor"].node_tree.nodes["Emission"].inputs[1].default_value = 1.66
sc.world.node_tree.nodes["Background"].inputs[1].default_value = 1.66
for loc, e, size in (((-125, -255, 90), 1.05e5, 98), ((180, -40, 160), 2.28e5, 82)):
    l = bpy.data.lights.new("r", "AREA")
    l.energy = e
    l.size = size
    q = bpy.data.objects.new("r", l)
    sc.collection.objects.link(q)
    q.location = loc
    q.rotation_euler = (Vector((20, 0, 10)) - q.location).to_track_quat("-Z", "Y").to_euler()
lights = [(l, l.energy) for l in bpy.data.lights]
# Actual printed layer directions of the red stamp and the flat gill carrier
for name, axis in [("stamp", (-1, 0, 0)), ("petal", (-0.898794, 0, 0.438371))]:
    x = M["red"].copy()
    M[name] = x
    t = x.node_tree
    v = t.nodes.new("ShaderNodeVectorMath")
    v.operation = "DOT_PRODUCT"
    v.inputs[1].default_value = axis
    t.links.new(t.nodes["Texture Coordinate"].outputs["Object"], v.inputs[0])
    t.links.new(v.outputs["Value"], t.nodes["Wave Texture"].inputs["Vector"])


def pose(angles):
    transform = [Matrix.Identity(4)]
    for i, d in enumerate(angles):
        c = Matrix.Translation((JX[i], 0, 0))
        transform.append(transform[-1] @ c @ Matrix.Rotation(radians(d), 4, "Z") @ c.inverted())
    for ob, idx in parts:
        ob.matrix_world = transform[idx]


def one(name, loc, at, lens, height, angles=(0,) * 7, dim=False):
    if shots and name not in shots:
        return
    pose(angles)
    sc.render.resolution_y = round(w * height)
    for l, e in lights:
        l.energy = e if not dim else e * 0.018
    sc.view_settings.exposure = -1.26 if dim else -0.82
    camera(loc, at, lens)
    still(out / f"{k}-{name}.png")


for k in letters:
    parts = []

    def add(x, c="black", idx=0, root=None, *, group=parts):
        group.append((st.load(x, c, root), idx))

    if k == "E":
        q = H / "out" / "faces-v3" / "parts"
        for x, c in [("head", "black"), ("eyes", "red"), ("gills", "red"), ("cores", "black")]:
            add(k + "-" + x, c, 0, q)
        for i, x in enumerate(NAMES[1:], 1):
            if i in (1, 3):
                add("arms-" + str(i), "black", i, q)
                add("hands-" + str(i), "red", i, q)
            else:
                add(x, "black", i)
    else:
        q = H / "out" / "petal" / k
        for i, x in enumerate(NAMES):
            add(x, "black", i, q)
        for x, c in [("face", "stamp"), ("gills", "petal")]:
            add(x, c, 0, q)
        if k == "G":
            add("veins", "black", 0, q)
        for i in (1, 3):
            add("hands-" + str(i), "red", i, q)
    one("front", (-180, 0, 28), (13, 0, 14.45), 91, 0.51, (0,) * 7)
    one("three", (-134, -100, 90), (26, -3.5, 10.6), 86, 0.725)
    one("dim", (-180, 0, 28), (13, 0, 14.45), 91, 0.51, (0,) * 7, dim=True)
    one("portrait", (-112, -54, 74), (26, -3, 14), 67, 0.816, [18, 11, 4, -19, -20, -20, -20])
    one("whole", (-102, 1, 336), (77, 0, 6), 76, 1.78, [-8, -14, 12, 18, 16, 0, -13])
    for ob, _ in parts:
        bpy.data.objects.remove(ob, do_unlink=True)
