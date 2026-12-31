"""What the model assumes about materials and forces. Each value has a source and a spread.

`s` is the spread as a log-normal sigma: 0.7 means that the true value lies within half to double about two times out of three.
These numbers are frozen with the predictor. A finished print may correct them only through learn.py."""
import json, math
from pathlib import Path

# Sheet values of each filament, shared with lab/verify. Only stiffness and strength between the layers are read here.
BOOK = json.loads((Path(__file__).resolve().parents[1] / "verify/materials.json").read_text(encoding="utf8"))["materials"]

# E: stiffness in Z as printed, MPa. y: strength between layers, MPa. bed: adhesion to hot textured PEI, MPa.
# iface: hold of a part on a support with an air gap, MPa. bridge: mm that a line spans before it sags badly.
# curl: share of a layer height that an overhang line rises. soft: temperature where a small top layer stays soft, C.
MATERIALS = {
    'PLA':  dict(E=2100, y=20, bed=0.25, iface=0.12, bridge=50, curl=0.30, soft=57, rho=1.25),
    'PETG': dict(E=1540, y=15, bed=0.35, iface=0.18, bridge=40, curl=0.30, soft=72, rho=1.27),
    'TPU':  dict(E=80,   y=7,  bed=0.30, iface=0.12, bridge=20, curl=0.15, soft=95, rho=1.24),
    'ABS':  dict(E=1700, y=14, bed=0.15, iface=0.10, bridge=40, curl=0.45, soft=98, rho=1.05),
    'PA':   dict(E=1500, y=15, bed=0.10, iface=0.10, bridge=20, curl=0.45, soft=90, rho=1.12),
    'PC':   dict(E=2000, y=18, bed=0.12, iface=0.10, bridge=20, curl=0.45, soft=112, rho=1.20),
    'PVA':  dict(E=1500, y=10, bed=0.15, iface=0.10, bridge=20, curl=0.30, soft=55, rho=1.23),
}
# E and y of this table count only for a family that the shared file does not hold.
FAMILY = {'PLA': 'pla', 'PETG': 'petg', 'TPU': 'tpu'}       # the entries of the shared file for "make not named"
WARM = 2 / 3                                               # share of the sheet strength that a short, hot layer reaches. An estimate.
SOURCES = {
    'E, y': 'lab/verify/materials.json, across the layers. Stiffness is the geometric middle of its low and high value, and the spread covers that range. For TPU for AMS this is 131 to 600 MPa: the sheet of dried, annealed bars at the top, a moulded grade of close hardness at the bottom.',
    'bed': 'PrusaSlicer 2.9 uses 0.30 MPa for PETG and a deliberately low 0.02 MPa for PLA. Snapp 2021 measured lateral removal of 90 cylinders: force rises with area and falls with height, with a large spread. No published value for textured PEI of this printer was found.',
    'iface': 'An estimate: removing a 20 x 20 mm support by hand takes some tens of newtons in peel, so about 0.1 MPa. PrusaSlicer 2.9 assumes 0.016 MPa for its small support points.',
    'force': 'PrusaSlicer 2.9: 10 gram-force for routine contact and 65 gram-force for each mm of curl. The plate of a P2S moves only in Z, so the acceleration of the head does not load the part.',
    'melt': 'twin-2. Order of magnitude for PLA, PETG and TPU melts, not measured on our filament; good to about a factor of three. The first blind test supports it: a 4.6 mm PETG post, free for 93 mm, printed clean, which a steady 0.15 N cannot explain.',
    'bridge': 'Bambu data sheet of TPU for AMS: 20 mm at most. PLA and PETG: common bridge tests with full cooling.',
}
FORCE = 0.15          # N, an occasional snag: ooze, a blob, a rough line. Not a steady push.
NOZZLE = 0.6e-3       # m, length of soft plastic that the flat tip shears
MELT = (4000.0, 0.55) # Pa·s^n and n: shear thinning of a filament melt at printing heat. About 500 Pa·s at 100/s, 180 at 1000/s.
SNAG_REACH = 1.0      # mm that a body must give before the tip has slid past a snag
FORCE_CURL = 0.64     # N for each mm of curl that the nozzle meets
SWAY = 0.30           # mm of give at which a new line no longer lands on the last one
SPREAD = dict(bed=0.75, force=0.55, drag=0.9, E=0.35, y=0.4, iface=0.9, sway=0.6)
# How well two materials bond to each other, as a share of the weaker one.
PAIR = {frozenset(('PLA', 'PETG')): 0.08, frozenset(('TPU', 'PETG')): 0.45, frozenset(('TPU', 'PLA')): 0.35}


def family(name):
    n = (name or 'PLA').upper()
    for k, v in (('TPU', 'TPU'), ('PETG', 'PETG'), ('PET', 'PETG'), ('PCTG', 'PETG'), ('PLA', 'PLA'), ('ASA', 'ABS'), ('ABS', 'ABS'), ('PVA', 'PVA'), ('PA', 'PA'), ('PPA', 'PA'), ('PC', 'PC')):
        if n.startswith(k): return v
    return 'PLA'


def filament(profile, kind, code=''):
    """Values for the exact filament when the shared file holds it, else for its family. `known` says which."""
    f = family(kind); name = (profile or '').split('@')[0].strip(); low = name.lower(); low = [low, low.removeprefix('bambu ')]
    key = next((k for k, m in BOOK.items() if code and code in m.get('filament_ids', [])), None) or next((k for k, m in BOOK.items() if any(n in m['names'] for n in low)), None)
    if key is None or 'modulus_z_mpa' not in BOOK[key].get('use', {}): key = FAMILY.get(f)
    out = {**MATERIALS[f], 'sE': SPREAD['E'], 'known': key is not None and key not in FAMILY.values(), 'profile': name or kind, 'E_range': None}
    if key:
        u = BOOK[key]['use']; lo, _, hi = u['modulus_z_mpa']; out.update(E=round(math.sqrt(lo * hi)), sE=max(SPREAD['E'], math.log(hi / lo) / 3.29), y=round(u['strength_z_mpa'][1] * WARM, 1), E_range=[round(lo), round(hi)])
    return out


def drag(speed, height, width):
    """Steady push in N of the nozzle on a line: shear stress of the melt times the area under the tip. Speed in mm/s, sizes in mm."""
    k, n = MELT; return k * max(speed / height, 1.0) ** n * width * 1e-3 * NOZZLE


def pair(a, b): return 1.0 if a == b else PAIR.get(frozenset((a, b)), 0.3)


def phi(x): return 0.5 * math.erfc(-x / math.sqrt(2))


def chance(demand, capacity, *spreads):
    """P(demand > capacity) when both are uncertain by the given log-normal spreads."""
    if demand <= 0: return 0.0
    if capacity <= 0: return 1.0
    return phi(math.log(demand / capacity) / math.sqrt(sum(s * s for s in spreads)))
