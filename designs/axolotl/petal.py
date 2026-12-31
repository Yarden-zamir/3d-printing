"""Two siblings for E. Parametric SDF in mm. Build the assembly and print layouts.
sh run.sh petal.py FG 0.16     # assemble in out/petal/{F,G}
sh run.sh petal_plates.py       # F print poses in out/plates
"""

import sys
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from math import cos, pi, radians, sin

import numpy as np

import model as m
import variants as v
from model import seg, smax, smin

OUT = m.O / "petal"


@dataclass(frozen=True)
class Look:
    width: float
    high: float
    squish: float
    eye_y: float
    eye_z: float
    half: float
    rise: float
    stroke: float
    ribs: bool
    # (root Y, root height, angle, length, half width, bend)
    leaves: tuple


LOOK = {
    "F": Look(
        20.8,
        24.6,
        2.34,
        10.15,
        11.45,
        2.85,
        1.95,
        0.99,
        False,
        (
            (17.0, 6.5, 2, 12.8, 3.63, 1.6),
            (17.0, 10.0, 33, 17.5, 4.12, 0.88),
            (15.3, 13.35, 60, 17.65, 4.5, -0.7),
        ),
    ),
    "G": Look(
        20.0,
        26.0,
        2.3,
        9.3,
        11.4,
        2.58,
        2.42,
        1.0,
        True,
        ((16.0, 5.8, 4, 14.0, 3.4, 1.8), (16.0, 10.0, 36, 17.0, 3.8, 1.4), (14.8, 13.2, 63, 19.0, 4.0, -0.7)),
    ),
}
# Plate coordinate frame. The back is flat; print front up. No stretching or
# bending from print pose to installed pose. Origin is front of the slot at z=0.
T = radians(26)
C, S = cos(T), sin(T)
X0, BACK, RIB = 11.1, 3.4, 1.8
VEIN_FIT = 0.14
FLARE = 0.35
UP = np.array((S, 0, C))
FLAT_GILL = np.array([[S, 0, -C, X0 + BACK * C], [0, 1, 0, 0], [C, 0, S, -BACK * S], [0, 0, 0, 1]])
FLAT_VEIN = FLAT_GILL.copy()
FLAT_VEIN[:3, 3] += np.array([C, 0, -S]) * (RIB - BACK)
STAMP, TRAVEL, SIDE = 10.7, 4.65, 14.6
FLAT_FACE = np.array([[0, 0, -1, STAMP], [0, 1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 1.0]])
PLANE = np.eye(4)
PLANE[2, 3] = 0.2


def use(k):
    global P
    P = LOOK[k]


def volume(X, Y, Z):
    # Big forehead, low rounded cheeks. Keep the first layers steep.
    x = np.abs((X - 20.0) / 20.0)
    z = np.abs((Z - 7.0) / np.where(Z > 7.0, P.high - 7.0, 15.0))
    return (x**P.squish + np.abs(Y / P.width) ** P.squish + z**2.25) ** (1 / P.squish)


def snout(Y, Z):
    z = np.abs((Z - 7.0) / np.where(Z > 7.0, P.high - 7.0, 15.0))
    return 20.0 * (1.0 - np.maximum(1.0 - np.abs(Y / P.width) ** P.squish - z**2.25, 0.01) ** (1 / P.squish))


def arc(y, z, half, rise, stroke):
    # Circular arc with round end caps; sign of z determines the expression.
    r = (half**2 + rise**2) / (2 * rise)
    y, b = np.abs(y), z + (r - rise)
    return np.where(b * half > y * (r - rise), np.abs(np.hypot(y, b) - r), np.hypot(y - half, z)) - stroke


def face(Y, Z):
    y = np.abs(Y)
    eye = arc(y - P.eye_y, Z - P.eye_z - 0.08 * (y - P.eye_y), P.half, P.rise, P.stroke)
    if P.ribs:  # little open "laugh", curved at the top too
        mouth = smax((np.hypot(Y / 4.2, (Z - 9.1) / 3.9) - 1) * 3.9, Z - 9.08 + 0.031 * Y**2, 1.25)
    else:
        mouth = smax((np.hypot(Y / 4.04, (Z - 9.7) / 2.92) - 1) * 2.92, Z - 9.16, 0.92)
    return np.minimum(eye, mouth)


def insert(X, Y, Z):
    # One face stamp. XY relief prints upwards, not as cantilevers on a fork.
    # Push up behind the front wall, slide forward, then lock with the plate.
    x = snout(Y, Z)
    block = m.box3(X, Y, Z, (-1, -SIDE, 0.2), (STAMP, SIDE, 15.35))
    body = smax(block, x + 2.03 - X, 0.5)
    marks = smax(face(Y, Z), x - 0.52 - X, 0.74)
    return np.minimum(body, np.maximum(marks, X - STAMP + 1))


def room(X, Y, Z):
    # The unbroken front lip is at least 1.8 mm along X. Arched roof above
    # the face stamps leaves only a short bridge between sloping sides.
    over = np.maximum(Z - 15.6, 0.0)
    front = snout(Y, Z) + 1.8 + 0.8 * over
    back = STAMP + TRAVEL + 0.23 - over
    pocket = np.maximum.reduce(np.broadcast_arrays(front - X, X - back, np.abs(Y) - SIDE - 0.22 + over))
    window = np.maximum(face(Y, Z) - 0.17, X - STAMP)
    return np.minimum(pocket, window)


def coords(X, Y, Z):
    return np.abs(Y), S * (X - X0) + C * Z, C * (X - X0) - S * Z


def roof(y):
    return 7.15 + np.maximum(y - 11.7, 0.0) * 3.55 + np.maximum(y - 15.0, 0.0) * 4.0


def snap(y, b, t):
    return np.hypot(np.hypot(np.maximum(np.abs(y - 16.1) - 0.72, 0), b - 6.25), t - 0.65) - 1.06


def slot(X, Y, Z):
    y, b, t = coords(X, Y, Z)
    # Pitch the central ceiling across the slot too: 0.14 mm advance
    # per 0.2 mm layer instead of 0.41 over a 23 mm wide wall.
    rect = np.maximum((b - np.maximum(roof(y), 7.15 + 0.56 * (BACK - t))) * 0.27, np.maximum(-t, t - BACK))
    return np.minimum(rect - 0.14, snap(y, b, t) - 0.08)


def head(X, Y, Z):
    j, x = m.JOINTS[0], m.JX[0]
    d = smax((volume(X, Y, Z) - 1) * 18.0, m.rear_limit(X, Y, x, j), 1.2)
    # Match the body link's 0.8 mm outer blend at the front-leg sweep.
    d = smin(d, m.hood(m.polar(X, Y, x)[0], Z, j), 0.8)
    if P.ribs:
        # A small continuous radius on the outer window rim replaces a
        # sharp edge triangulated across sub-layer steps. Do not fillet
        # the stamp seat or touch the opening through the rest of the wall.
        rim = np.maximum(face(Y, Z) - 0.17, X - STAMP)
        d = smax(d, -rim, 0.39)
    else:
        # Recesses at the corners turn the smile up while the window keeps
        # its flat, bridgeable top edge. No isolated first layer of a lip.
        corners = seg(np.abs(Y), Z, (3.18, 8.51), (4.81, 9.95), 0.54, 0.36)
        d = smax(d, -np.maximum(corners, X - snout(Y, Z) - 0.77), 0.27)
    return np.maximum(np.maximum(d, -m.cavity(X, Y, Z, x, j)), np.maximum(-room(X, Y, Z), -slot(X, Y, Z)))


def fronds(y, b):
    shape, rib = 99.0, 99.0
    for a, h, angle, L, r, bend in P.leaves:
        l = (y - a) * cos(radians(angle)) + (b - h) * sin(radians(angle))
        q = (b - h) * cos(radians(angle)) - (y - a) * sin(radians(angle))
        k = np.clip(l / L, 0, 1)
        q = q - bend * k * k
        stem = np.hypot(l - np.clip(l, 0, L), q)
        ridge = np.hypot(l - np.clip(l, -1, L - 1.1), q) - (1.48 - (0.48 if P.ribs else 0.62) * k)
        rib = smin(rib, ridge, 0.8)
        # Paired lobes taper towards a plump bud. The ribs end inside the tip.
        if P.ribs:
            petal = (
                stem
                - r * (0.95 - 0.23 * k)
                - (0.46 * np.cos((l - 0.6) * pi / 1.72) + max(0.0, 3.8 - r) * 0.52) * np.sin(pi * k) ** 0.6
            )
        else:
            petal = stem - r * (0.63 + 0.22 * k)
            for pos, spread, w in ((0.42, 0.46, 0.56), (0.71, 0.53, 0.57), (1.0, 0, 0.88)):
                petal = smin(petal, np.hypot(l - pos * L, np.abs(q) - r * spread) - r * w, 1.18)
        shape = smin(shape, petal, 1.2)
    return shape, rib


def vein_outline(y, b, rib):
    # A continuous, rounded spine joins all three branches. Keep clear of
    # the red cheek detent at b=6.25 and run under the head wall above it.
    spine = seg(y, b, (19.42, 5.95), (18.50, 17.1), 1.31, 1.44)
    rail = smin(rib, spine, 1.15)
    return np.maximum(rail, 18.20 - 0.96 * np.clip((b - 7.4) / 2.6, 0, 1) - y)


def vein_tips():
    # Centres of the three rounded ends in flat plate coordinates.
    for y, b, angle, L, _, bend in P.leaves:
        a = radians(angle)
        l = L - 1.1
        q = bend * (l / L) ** 2
        yield b + l * sin(a) + q * cos(a), y + l * cos(a) - q * sin(a), a


def foot_flare(y, b, t):
    # Only lock short lengths near the tips, one press per finger. The
    # head itself traps the wider common root after plate insertion.
    # A continuous dovetail made the whole comb fight insertion at once.
    lock = 0.0
    for bx, by, a in vein_tips():
        d = np.hypot(b - bx + 2.3 * sin(a), y - by + 2.3 * cos(a))
        lock = np.maximum(lock, np.clip((3.3 - d) / 1.1, 0, 1))
    return FLARE * lock * np.clip(np.minimum((t - 0.34) / 0.74, (RIB - t) / 0.50), 0, 1)


def crest(y, b, t, z, black=False):
    # Flat carrier and two wide roots. Front snap ridge and soft vein relief
    # printed upwards. The outside petals meet the same slot as the carrier.
    edge, rib = fronds(y, b)
    root = smax((b - roof(y)) * 0.27 + 0.23, np.maximum(y - 18.15, b - 14.4), 1.1)
    root = smax(root, (y - 16.9 - 0.36 * b) * 0.85, 1.1)
    plate = np.maximum(root, np.maximum(-t, t - BACK))

    # Relief may start only beyond the walls of the head.
    outer = np.clip((y - P.width + 0.12) / 3.8, 0, 1)
    outer = outer * outer * (3 - 2 * outer)
    if P.ribs:
        channel = vein_outline(y, b, rib)
        # Preserve a full web around the buried shoe even in scallop valleys.
        edge = smin(edge, channel - 1.48, 0.14)
    # Leave two lines of TPU around the buried flange at the roots.
    roundover = 1.15 + 1.27 * outer if P.ribs else 2.42
    lip = smax(smax(edge, -t - outer * 0.85, roundover), t - BACK, 0.72)
    lip = np.maximum(lip, (b - roof(y)) * 0.27 + 0.17)
    if P.ribs:
        if black:
            # Flat back, chamfered entry, dressed face follows the red frill.
            return np.maximum(smax(channel - foot_flare(y, b, t), -t - outer * 0.72, 0.42), t - RIB)
        # Wider land than the buried foot, with no inner ledge to bottom on.
        undercut = FLARE * np.clip((t - 0.30) / 0.74, 0, 1)
        socket = np.maximum(channel - VEIN_FIT - undercut, t - RIB - VEIN_FIT)
        return np.maximum(np.maximum(np.minimum(np.minimum(lip, plate), snap(y, b, t)), -socket), 0.2 - z)
    else:
        bead = smax(rib, np.maximum(-t - 1.94 * outer, t - BACK + 0.55), 1.24)
        lip = np.minimum(lip, np.maximum(bead, (b - roof(y)) * 0.27 + 0.17))
    return np.maximum(np.minimum(np.minimum(lip, plate), snap(y, b, t)), 0.2 - z)


def gills(X, Y, Z):
    return crest(*coords(X, Y, Z), Z)


def veins(X, Y, Z):
    return crest(*coords(X, Y, Z), Z, True)


def wrist(A):
    i = 1 if A[0] < 60 else 3
    a = radians(109 if i == 1 else 67)
    direction = np.array((cos(a), sin(a)))
    W = np.array((A[0] + (-0.1 if i == 1 else 0.8), A[1] + 2.55))
    return W, direction


def key(X, Y, Z, W, D, g=0):
    r = np.hypot(X - W[0], Y - W[1])
    bulb = r - 2.58 - 0.38 * np.clip(1 - np.abs(Z - 1.95) / 1.28, 0, 1)
    stem = seg(X, Y, W, W - D * 6.8, 1.58)
    profile = np.minimum(bulb, stem) - g
    if g:  # TPU palm: close the socket with a sloping roof, not a long bridge
        roof = np.maximum(Z - 3.72, 0.0)
        return np.maximum(profile + roof, Z - 5.36 + np.maximum(r - 1.15, 0) * 0.50)
    return np.maximum(profile, Z - 3.65)


def arm(X, Y, Z, hip, ankle, toes):
    W, D = wrist(ankle)
    end = W - D * 3.9
    along = (X - W[0]) * D[0] + (Y - W[1]) * D[1]
    elbow = np.hypot(seg(X, Y, hip, end, 0), np.maximum(Z - 2.7, 0)) - 3.52
    elbow = smax(elbow, along + 3.83, 1.75)
    return np.minimum(elbow, key(X, Y, Z, W, D))


def palm(X, Y, Z, i):
    A, _ = v.limb_spec(i)
    W, D = wrist(A)
    Y = np.abs(Y)
    u = (X - W[0]) * D[0] + (Y - W[1]) * D[1]
    w = (Y - W[1]) * D[0] - (X - W[0]) * D[1]
    d = np.hypot(np.hypot(u, w * 0.94), np.maximum(Z - 2.4, 0) * 1.22) - 4.8
    for a in (-51, 0, 51):
        L = 6.84 if a == 0 else 6.24
        toe = (L * cos(radians(a)), L * sin(radians(a)))
        f = np.hypot(seg(u, w, (0, 0), toe, 0), np.maximum(Z - 1.9, 0)) - 1.77
        ball = np.hypot(np.hypot(u - toe[0], w - toe[1]), np.maximum(Z - 2.1, 0)) - 2.12
        d = smin(d, smin(f, ball, 0.9), 0.96)
    return np.maximum(smax(d, -u - 3.58, 0.65), -key(X, Y, Z, W, D, 0.14))


def paddle(X, Y, Z):
    # A fan with three broad lobes like the gill tips, rather than a pointed leaf.
    j, x = m.JOINTS[-1], m.JX[-1]
    u, y = X - x, np.abs(Y)
    plan = seg(u, y, (1.0, 0), (17.0, 0), 10.0, 11.6)
    plan = smin(plan, seg(u, y, (13.0, 4.4), (22.6, 7.2), 7.0, 5.75), 3.2)
    plan = smin(plan, seg(u, y, (15.0, 0), (27.0, 0), 7.8, 5.9), 2.7)
    h = 12.75 - 0.25 * u - 0.022 * y * y
    crest = np.clip(np.sin(np.clip((u - 3) / 26, 0, 1) * pi), 0, 1)
    h = h + 4.8 * crest * np.exp(-(((Y - m.ripple(X)) / 2.2) ** 2))
    h = h + 0.76 * np.exp(-(((y - 0.36 * u) / 1.9) ** 2)) * crest
    d = smax(plan, (Z - h) * 0.85, 3.8)
    return m.joinup(smax(d, m.front_limit(X, Y, Z, x, j), 1.0), X, Y, Z, x, j, 2.0)


def model(n, h):
    if n == "head":
        return m.mesh(head, (-2, -23, 0), (46, 23, 28), h)
    if n == "face":
        flat = m.mesh(lambda X, Y, Z: insert(STAMP - Z, Y, X), (-1, -16, 0), (17, 16, 13), h * 0.76)
        return flat.transform(FLAT_FACE[:3])
    if n in ("gills", "veins"):
        offset = RIB if n == "veins" else BACK
        flat = m.mesh(
            lambda X, Y, Z: crest(np.abs(Y), X, offset - Z, C * X - S * (offset - Z), n == "veins"),
            (-1, -37, 0),
            (36, 37, 7),
            h * 0.83,
        )
        t = FLAT_VEIN if n == "veins" else FLAT_GILL
        return flat.transform(t[:3])
    if n.startswith("hands"):
        i = int(n[-1])
        a = v.limb_spec(i)[0][0]
        return m.mesh(lambda X, Y, Z: palm(X, Y, Z, i), (a - 12, -33, 0), (a + 12, 33, 8), h * 0.78, 0.2)
    if n == "paddle":
        return m.mesh(paddle, *m.bounds(7), h)
    i = m.NAMES.index(n)
    m.foot = arm
    return m.mesh(lambda X, Y, Z: m.segment(X, Y, Z, i), *m.bounds(i), h)


def names(k):
    return m.NAMES + ["face", "gills", "hands-1", "hands-3"] + (["veins"] if LOOK[k].ribs else [])


def build(job):
    k, n, h = job
    use(k)
    import manifold3d as md

    M = model(n, h)
    want = 2 if n.startswith("hands") or n == "veins" else 1
    parts = sorted(M.decompose(), key=lambda p: -p.volume())
    if len(parts) < want or sum(abs(p.volume()) for p in parts[want:]) > 0.05:
        raise RuntimeError((n, [p.volume() for p in parts]))
    M = md.Manifold.batch_boolean(parts[:want], md.OpType.Add)
    m.save(M, OUT / k / (n + ".stl"))
    return k, n, round(M.volume() / 1000, 2), len(parts), M.genus()


if __name__ == "__main__":
    import shutil

    ks, h = sys.argv[1], float(sys.argv[2])
    subset = sys.argv[3:]
    todo = []
    for k in ks:
        for n in names(k):
            if subset and n not in subset:
                continue
            if k != ks[0] and n not in ("head", "gills", "face", "veins"):
                continue
            todo.append((k, n, h))
    with ProcessPoolExecutor(3) as pool:
        for r in pool.map(build, todo):
            print(*r)
    for k in ks[1:]:
        for n in names(k):
            if n not in ("head", "gills", "face", "veins") and (not subset or n in subset):
                shutil.copyfile(OUT / ks[0] / (n + ".stl"), OUT / k / (n + ".stl"))
