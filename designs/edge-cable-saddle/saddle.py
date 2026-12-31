"""Edge cable saddle: rests on the back edge of a desk of any thickness.

Assembly frame, mm: desk top at z=0, desk back edge at y=0, desk towards -y, width along x.
The body is PETG. Eight identical red TPU for AMS buttons press into round holes: four under the deck
and two inside the lip are the only things that touch the desk, two on top are the red accent.
Versions a to d used long dovetail strips. Their grooves had near-flat roofs 78 mm long in the pose
that the slicer picked, so they are gone.
"""

import numpy as np
from kit import Assembly
from parts import N, M, m, pin

PARAMETERS = [
    dict(name="slot_a", label="Left channel width", value=4.2, min=3.4, max=6.0, step=0.2, unit="mm",
         why="Thin charging cable. Must stay narrower than the plug is thick"),
    dict(name="slot_b", label="Middle channel width", value=5.0, min=3.4, max=6.0, step=0.2, unit="mm",
         why="Usual USB-C cable"),
    dict(name="slot_c", label="Right channel width", value=5.6, min=3.4, max=6.0, step=0.2, unit="mm",
         why="Thick braided USB-C cable"),
    dict(name="drop", label="Lip depth below the desk top", value=14, min=14, max=25, step=1, unit="mm",
         why="Must reach the flat of the back face below a rounded edge. Under 14 the button recess cuts the bottom edge"),
]

WIDTH, INBOARD, PROUD, LIP = 80.0, 50.0, 0.8, 5.0
FLOOR, TOP, BEND = 10.0, 17.8, 8.0  # channel floor, top face, radius that the cable turns over
HEAD, THICK = 10.0, 1.2  # button head; it sits 0.4 deep and stands 0.8 proud
STEM, LENGTH, HOLE, RIB = 4.8, 3.0, 5.1, 5.25  # three crush ribs reach RIB across: 0.07 radial interference
REAR = PROUD + LIP

def section(points):
    """A cross-section from one outline in either winding."""
    p = np.array(points, float)
    area = np.sum(p[:, 0] * np.roll(p[:, 1], -1) - p[:, 1] * np.roll(p[:, 0], -1))
    return m.CrossSection([p if area > 0 else p[::-1]])


def along_x(points, x0, x1):
    """Extrude a (y, z) outline from x0 to x1."""
    return (section(points).extrude(x1 - x0)
            .rotate((90, 0, 90)).translate((x0, 0, 0)))


def button():
    """Outer face at z=0, stem towards +z. This is also how it prints: no overhang."""
    r = HEAD / 2
    head = (M.cylinder(0.5, r - 0.5, r, N)
            + M.cylinder(THICK - 0.5, r, r, N).translate((0, 0, 0.5)))
    stem = (pin(STEM, LENGTH - 0.5, THICK)
            + M.cylinder(0.5, STEM / 2, STEM / 2 - 0.4, N).translate((0, 0, THICK + LENGTH - 0.5)))
    part = head + stem
    for k in range(3):
        rib = m.CrossSection.circle(0.6, 32).translate((RIB / 2 - 0.6, 0)).rotate(120 * k + 90)
        part += rib.extrude(1.6).translate((0, 0, THICK + 0.4))
    return part


def place(solid, face, out):
    """Turn +z of a button or cutter into the face, with its z=0 at PROUD outside the point `face`."""
    out = np.array(out, float)
    z = -out
    x = np.array([1.0, 0, 0])
    y = np.cross(z, x)
    origin = np.array(face, float) + out * PROUD
    return solid.transform(np.column_stack([x, y, z, origin]))


def pocket():
    """Cutter in button coordinates: the recess for the head and the blind hole for the stem."""
    face = PROUD  # the surface of the body in button coordinates
    return (pin(HEAD + 0.4, THICK - face + 1, face - 1)
            + pin(HOLE, LENGTH + 0.3, THICK)
            + M.cylinder(0.4, HOLE / 2 + 0.4, HOLE / 2, N).translate((0, 0, THICK - 0.01)))


def channel(x, width, drop):
    """Open-top cable channel: flat floor, quarter round down the back, soft front edge and mouth."""
    cy, cz = REAR - BEND, FLOOR - BEND
    arc = [(cy + BEND * np.sin(a), cz + BEND * np.cos(a)) for a in np.linspace(0, np.pi / 2, 24)]
    front = -INBOARD
    soft = [(front + 2 - 2 * np.sin(a), FLOOR - 2 + 2 * np.cos(a)) for a in np.linspace(np.pi / 2, 0, 10)]
    outline = [(front - 1, FLOOR - 2), *soft, *arc, (REAR, cz), (REAR + 1, cz), (REAR + 1, TOP + 1), (front - 1, TOP + 1)]
    cut = along_x(outline, x - width / 2, x + width / 2)
    # 1 mm lead-in chamfer at the mouth, so a cable finds the channel
    mouth = [(x - width / 2 - 1.2, TOP + 0.2), (x - width / 2, TOP - 1.0), (x + width / 2, TOP - 1.0), (x + width / 2 + 1.2, TOP + 0.2)]
    cut += (section(mouth).extrude(INBOARD + REAR + 2)
            .rotate((90, 0, 0)).translate((0, REAR + 1, 0)))
    return cut


def add_scene(a):
    """An unmeasured desk (25 mm drawn), one 4 mm cable and a plug of the largest USB-C overmold."""
    desk = M.cube((130, 90, 25)).translate((-65, -90, -25))
    a.add("desk", desk, material="existing device", color="#C9B89A", name="Desk, size not measured", context=True)
    r = BEND + 2.0
    cy, cz = REAR - BEND, FLOOR - BEND
    path = [(-66.0, FLOOR + 2.05), (cy, FLOOR + 2.05)]
    path += [(cy + (r + 0.05) * np.sin(t), cz + (r + 0.05) * np.cos(t)) for t in np.linspace(0.1, np.pi / 2, 14)]
    path += [(cy + r + 0.05, -30.0)]
    ball = M.sphere(2.0, 20)
    cable = M()
    for p, q in zip(path, path[1:]):
        cable += m.Manifold.batch_hull([ball.translate((0, *p)), ball.translate((0, *q))])
    cable += M.cube((12.35, 16, 6.5)).translate((-6.175, -67, FLOOR + 2.05 - 3.25))
    a.add("cable", cable, material="existing device", color="#DDDDDD", name="Cable and plug", context=True)


def build(slot_a=4.2, slot_b=5.0, slot_c=5.6, drop=14, scene=False):
    """`scene` adds a desk and a cable for pictures. Stored versions leave them out: the test bench weighs them."""
    a = Assembly()
    side = [(-INBOARD, PROUD), (PROUD, PROUD), (PROUD, -drop + 1), (PROUD + 1, -drop),
            (REAR - 1.5, -drop), (REAR, -drop + 1.5), (REAR, TOP - 4), (REAR - 4, TOP),
            (-INBOARD + 1.5, TOP), (-INBOARD, TOP - 1.5)]
    body = along_x(side, -WIDTH / 2, WIDTH / 2)
    c = 1.5  # plan corners
    plan = [(-WIDTH / 2 + c, -INBOARD - 0.01), (WIDTH / 2 - c, -INBOARD - 0.01), (WIDTH / 2, -INBOARD + c),
            (WIDTH / 2, REAR - c), (WIDTH / 2 - c, REAR + 0.01), (-WIDTH / 2 + c, REAR + 0.01),
            (-WIDTH / 2, REAR - c), (-WIDTH / 2, -INBOARD + c)]
    body = body ^ M.extrude(section(plan), 60).translate((0, 0, -30))
    for x, w in ((-22, slot_a), (0, slot_b), (22, slot_c)):
        body -= channel(x, w, drop)
    under, inner, top = (0, 0, -1), (0, -1, 0), (0, 0, 1)
    places = {
        "foot-front-l": ((-30, -43, PROUD), under), "foot-front-r": ((30, -43, PROUD), under),
        "foot-back-l": ((-30, -5.2, PROUD), under), "foot-back-r": ((30, -5.2, PROUD), under),
        "lip-l": ((-30, PROUD, -7), inner), "lip-r": ((30, PROUD, -7), inner),
        "dot-l": ((-33, -42, TOP), top), "dot-r": ((33, -42, TOP), top),
    }
    cutter = pocket()
    for face, out in places.values():
        body -= place(cutter, face, out)
    a.add("body", body, material="PETG+HS", color="#222425", name="Saddle")
    for key, (face, out) in places.items():
        a.add(key, place(button(), face, out), material="TPU for AMS", color="#C12E1F",
              name="Red button " + key, explode=tuple(12 * v for v in out))
        a.mate("body", key)
        a.parts[key][1]["print_up"] = [-v for v in out]
    a.parts["body"][1]["infill"] = 0.4
    if scene:
        add_scene(a)

    a.load("body", [0, -INBOARD, TOP - 2], [0, -10, 0], "Hard tug on a caught plug towards the user")
    a.load("body", [0, 0, TOP], [0, 0, -10], "Hand or plug pressing down on the saddle")
    a.plan = dict(purpose="general", layer_height=0.2, walls=5, infill=40, pattern="gyroid", support="never")
    return a
