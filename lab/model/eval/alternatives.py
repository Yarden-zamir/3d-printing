from math import asin, cos, radians, sin

import manifold3d as md
import numpy as np
from fixtures import ROLES, SOFT, M, box, rod

SHOW = "strain_pct clip_t_mm radial_gap_mm spring_engagement_mm3 bending_mpa solid_g stiffness_N_mm_g tip_margin_mm damage_mm3 cheek_advance_mm wall_mm".split()


def decl(obj, **kw):
    d = {
        "parts": {
            n: {"material": "TPU" if n in SOFT else "PETG", "print": [0, 0, 0]}
            for n in ROLES[obj]
        },
        "joints": [],
        "mates": [],
        "loads": [],
    }
    d.update(kw)
    return d


def tooth(a, s, zs=7.6, zb=5.4, out=0.5):
    x = s * a
    pts = [(x - s * 0.6, zs), (x + s * out, zb), (x + s * out, zs)]
    if s < 0:
        pts.reverse()
    return md.CrossSection([pts]).extrude(8).rotate((90, 0, 0)).translate((0, 4, 0))


def wedge(a, s, z0, z1, depth=1.0, width=6):
    pts = [(s * (a - 0.3), z0), (s * (a + depth), z0), (s * (a - 0.3), z1 + 0.9)]
    if s < 0:
        pts.reverse()
    return (
        md.CrossSection([pts])
        .extrude(width)
        .rotate((90, 0, 0))
        .translate((0, width / 2, 0))
    )


CASE_D = dict(
    mates=[["tray", "lid", 0], ["bumper", "tray", 0], ["bumper", "fixture", 0]],
    joints=[["tray", "lid", "prismatic", [0, 24]]],
    loads=[["lid", [0, 0, 19], [0, 0, 10]]],
)


def case(stage, kind, release=None):
    mw = 42 if stage else 36
    w, depth = mw + 3, 25
    if kind == "cradle":
        w, depth = mw + 4, 26
    a = w / 2 + 3
    tray = box(2 * a, depth + 6, 17) - box(w, depth, 16, z=3)
    lid = box(2 * a + 3, depth + 6, 2, z=17)
    bumper = box(w - 0.6, depth - 0.6, 2, z=3)
    rel = [17, 7.6, 1.15]
    for s in (-1, 1):
        if kind in ("ref", "cradle", "open"):
            tray -= box(2, 10, 3, a * s, 0, 5)
            lid += box(1.2, 8, 12, s * (a + 0.9), 0, 5.4) + tooth(a, s)
        elif kind == "thick":
            tray -= box(2, 10, 3, a * s, 0, 5)
            lid += box(2.4, 8, 12, s * (a + 1.5), 0, 5.4) + tooth(a, s)
        elif kind in ("window", "windowmid"):
            zs = 6.0 if kind == "window" else 8.0
            top = zs + (3.4 if kind == "window" else 5.2)
            tray += wedge(a, s, zs, zs + 2.1)
            lid += box(1.2, 10, 17.2 - (zs - 2), s * (a + 0.9), 0, zs - 2) - box(
                3, 6.8, top - zs + 0.1, s * (a + 0.9), 0, zs - 0.1
            )
            rel = [17, zs - 0.1, 1.0]
        elif kind == "cap":
            pass
    if kind == "thick":
        lid += box(2 * a + 5.4, depth + 6, 2, z=17)
    if kind == "cradle":
        bumper = box(w - 0.4, depth - 0.4, 6, z=3) - box(mw + 0.8, 22.8, 6, z=5)
    if kind == "open":
        tray -= box(30, 16, 5, z=-1)
        lid -= box(30, 16, 5, z=16)
    if kind == "cap":
        tray = box(2 * a, depth + 6, 5) - box(w, depth, 5, z=3)
        lid = (
            box(2 * a, depth + 6, 12, z=5)
            - box(w, depth, 12, z=5)
            + box(2 * a + 3, depth + 6, 2, z=17)
        )
        for s in (-1, 1):
            tray -= box(2, 10, 2.5, a * s, 0, 1.5)
            lid += box(1.2, 8, 15.8, s * (a + 0.9), 0, 1.6) + tooth(a, s, 3.6, 1.6)
        rel = [17, 3.6, 1.15]
    if stage == 2:
        tray -= box(9, 12, 5, 0, -15, 6.5)
    return dict(tray=tray, lid=lid, bumper=bumper), decl(
        "case", release=release or rel, **CASE_D
    )


GAUGE_J = lambda st: dict(
    joints=[
        ["base", "arm", "revolute", [-38 if st == 2 else 0, 60]],
        ["base", "dial", "revolute", [-45, 45]],
    ],
    loads=[["arm", [30, 0, 6], [0, 5, 0]]],
)


def gauge_ref(stage, hw=4.0, plug=6.0, strip_h=5.0, flex=False):
    dia = 7 if stage else 6
    bore = lambda p: p - rod(dia + 0.6, 20, -1)
    base = bore(box(43, 75, 3, 12, 0))
    a = radians(60) + asin((3 + hw - 0.8) / 28)
    x, y = 28 * cos(a), 28 * sin(a)
    if flex:
        x, y = (
            14 * cos(radians(60)) - 8 * sin(radians(60)),
            14 * sin(radians(60)) + 8 * cos(radians(60)),
        )
    base -= rod(6.4, 5, -1, x, y)
    for stop in [63, -42] if stage == 2 else [63]:
        r = 10 if flex else 20
        t = radians(stop) + np.sign(stop) * asin((2 + hw) / r)
        base += rod(4, 5.6, 2.8, r * cos(t), r * sin(t))
    zc = 3.4 + (5 - strip_h) / 2
    arm = bore(rod(15, 5, 3.4) + box(37, 2 * hw, strip_h, 18.5, 0, zc))
    dial = bore(rod(16, 4.8, 8.8) + box(30, 10, 4.8, -15, 0, 8.8))
    spring = rod(plug, 8.2, 0, x, y)
    if flex:
        spring += (box(18, 1.4, 4.9, 23, 6, 3.3) + rod(3.2, 4.9, 3.3, 32, 5.2)).rotate(
            (0, 0, 60)
        )
    d = decl(
        "gauge",
        mates=[
            ["arm", "fixture", 0.4],
            ["dial", "fixture", 0.4],
            ["base", "fixture", 0],
            ["spring", "base", 0],
        ],
        **GAUGE_J(stage),
    )
    return dict(base=base, arm=arm, dial=dial, spring=spring), d


def gauge_alt(stage, fin=True):
    dia = 7 if stage else 6
    bore = lambda p: p - rod(dia + 0.5, 20, -1)
    turn = lambda m: m.rotate((0, 0, 60))
    base = rod(70, 3) - turn(rod(7.4, 4, 0.6, 14, 8))
    base += turn(rod(3, 8, 0.3, 14, 8))
    lo = -40.0 if stage == 2 else -3.0
    for t in list(np.arange(lo, 61.6, 1.0)) + [61.6]:
        base -= rod(3.6, 3, 1.2, 18 * cos(radians(t)), 18 * sin(radians(t)))
    base = bore(base)
    arm = bore(rod(15, 5, 3.4) + box(37, 8, 5, 18.5, 0, 3.4)) + rod(3, 2.0, 1.6, 18, 0)
    if fin:
        arm += box(2, 2, 2.2, 34, 0, 8.2)
    dial = bore(rod(16, 4.8, 8.8) + box(30, 10, 4.8, -15, 0, 8.8))
    spring = turn(
        rod(7, 7.5, 0.8, 14, 8)
        + box(16, 1.4, 5, 24, 6, 3.3)
        + rod(3.2, 5, 3.3, 32, 5.2)
        - rod(3.4, 9, 0, 14, 8)
    )
    d = decl(
        "gauge",
        mates=[
            ["arm", "fixture", 0.2],
            ["dial", "fixture", 0.2],
            ["base", "fixture", 0],
            ["spring", "base", 0],
        ],
        **GAUGE_J(stage),
    )
    return dict(base=base, arm=arm, dial=dial, spring=spring), d


STAND_D = dict(
    mates=[
        ["west", "deck", 0],
        ["east", "deck", 0],
        ["pad", "deck", 0],
        ["pad", "fixture", 0],
    ],
    loads=[["pad", [0, 0, 36], [0, 7, -20]]],
)


def stand_alt(stage, rim=False):
    w = 60 if stage else 46
    deck = box(84, 30, 2.5, z=29.5) + box(84, 4, 6.2, z=23.5)
    pw = w + (4 if rim else 2)
    pad = box(pw, 33.4, 4, z=32)
    parts = {}
    for s, name in ((-1, "west"), (1, "east")):
        deck += (
            box(2.3, 30, 2.2, s * 32.15, 0, 27.5)
            + box(2.3, 30, 2.2, s * 39.85, 0, 27.5)
            + box(3, 30, 1.4, s * 10, 0, 31.8)
        )
        pad -= box(3.4, 34, 1.5, s * 10, 0, 31.9)
        pad += box(pw, 1.5, 2.5, 0, s * 15.95, 29.6)
        pier = (
            box(5, 44, 32, s * 36)
            - box(6, 30.4, 3, s * 36, 0, 29.5)
            - box(6, 4.4, 7, s * 36, 0, 23.3)
            + box(14, 50, 2.5, s * 36)
        )
        if stage == 2 and s < 0:
            pier -= box(20, 12.6, 8.6, -36, 0, 5.7)
        parts[name] = pier
    if rim:
        pad += box(pw, 30, 1.5, z=36) - box(w + 0.8, 26.8, 3, z=35.5)
    parts.update(deck=deck, pad=pad)
    return parts, decl("stand", **STAND_D)


def stand_flimsy(stage):
    w = 60 if stage else 46
    deck = box(84, 43, 4, z=29)
    pad = box(w + 2, 28, 3, z=33)
    parts = {}
    for s, name in ((-1, "west"), (1, "east")):
        foot = box(0.5, 48, 29, s * 36)
        if stage == 2 and s < 0:
            foot -= box(26, 14, 10, -36, 0, 5)
        for y in (-14, 14):
            foot += rod(4, 0.35, 28.9, s * 36, y)
            deck -= rod(4.6, 6, 28, s * 36, y)
        parts[name] = foot
        deck -= rod(6.6, 6, 28, s * 16)
        pad += rod(6, 0.4, 32.7, s * 16)
    parts.update(deck=deck, pad=pad)
    return parts, decl("stand", **STAND_D)


def sph(r, x, y, z, sx=1, sy=1, sz=1):
    return M.sphere(1, 64).scale((r * sx, r * sy, r * sz)).translate((x, y, z))


PET_D = dict(
    mates=[["head", "fixture", 0]], joints=[["fixture", "head", "revolute", [-60, 60]]]
)


def pet_alt(stage, chamfer=False, needles=False):
    body = M.batch_hull([sph(1, 0, 0, 12, 14.2, 12.5, 12), sph(7, 0, 0, 27)])
    for s in (-1, 1):
        if needles:
            L = 8 if stage == 2 else 5.5
            body += box(1.2, L, 1.2, s * 9, -8 - L / 2, 12.4)
            if stage == 2:
                body += box(2, 2, 22, s * 10, 0, 19)
        else:
            body += sph(5, s * 9, -12 if stage == 2 else -9.5, 13) + sph(
                2.2, s * 5, -8, 21
            )
            if stage == 2:
                body += M.batch_hull([sph(3, s * 8, 0, 28), sph(1.5, s * 10.5, 0, 41)])
    body -= box(80, 80, 20, z=-17)
    r = ((9 if stage else 8) + 0.7) / 2
    body -= rod(2 * r, 11.4, -1)
    if chamfer:
        body -= M.cylinder(0.8, r + 0.8, r, 128).translate((0, 0, 3))
    return dict(head=body), decl("pet", **PET_D)
