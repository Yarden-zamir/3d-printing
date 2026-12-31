"""What the model assumes about materials and forces. Each value has a source and a spread.

`s` is the spread as a log-normal sigma: 0.7 means that the true value lies within half to double about two times out of three.
These numbers are frozen with the predictor. A finished print may correct them only through learn.py."""
import math

# E: stiffness in Z as printed, MPa. y: strength between layers, MPa. bed: adhesion to hot textured PEI, MPa.
# iface: hold of a part on a support with an air gap, MPa. bridge: mm that a line spans before it sags badly.
# curl: share of a layer height that an overhang line rises. soft: temperature where a small top layer stays soft, C.
MATERIALS = {
    'PLA':  dict(E=2100, y=20, bed=0.25, iface=0.12, bridge=50, curl=0.30, soft=57, rho=1.25),
    'PETG': dict(E=1540, y=15, bed=0.35, iface=0.18, bridge=40, curl=0.30, soft=72, rho=1.27),
    'TPU':  dict(E=90,   y=7,  bed=0.30, iface=0.12, bridge=20, curl=0.15, soft=95, rho=1.24),
    'ABS':  dict(E=1700, y=14, bed=0.15, iface=0.10, bridge=40, curl=0.45, soft=98, rho=1.05),
    'PA':   dict(E=1500, y=15, bed=0.10, iface=0.10, bridge=20, curl=0.45, soft=90, rho=1.12),
    'PC':   dict(E=2000, y=18, bed=0.12, iface=0.10, bridge=20, curl=0.45, soft=112, rho=1.20),
    'PVA':  dict(E=1500, y=10, bed=0.15, iface=0.10, bridge=20, curl=0.30, soft=55, rho=1.23),
}
SOURCES = {
    'E': 'Bambu PETG HF data sheet, Z: 1540 MPa. TPU: the data sheet of TPU for AMS prints "1190 ± 0.4 MPa", which does not fit its 22 MPa strength and 650 % stretch. 90 MPa follows from "about 20 times softer than PETG". PLA: usual data sheet values.',
    'y': 'Bambu data sheets, Z: PETG HF 23 MPa, TPU for AMS 11 MPa, reduced by a third for short hot layers.',
    'bed': 'PrusaSlicer 2.9 uses 0.30 MPa for PETG and a deliberately low 0.02 MPa for PLA. Snapp 2021 measured lateral removal of 90 cylinders: force rises with area and falls with height, with a large spread. No published value for textured PEI of this printer was found.',
    'iface': 'An estimate: removing a 20 x 20 mm support by hand takes some tens of newtons in peel, so about 0.1 MPa. PrusaSlicer 2.9 assumes 0.016 MPa for its small support points.',
    'force': 'PrusaSlicer 2.9: 10 gram-force for routine contact and 65 gram-force for each mm of curl. The plate of a P2S moves only in Z, so the acceleration of the head does not load the part.',
    'bridge': 'Bambu data sheet of TPU for AMS: 20 mm at most. PLA and PETG: common bridge tests with full cooling.',
}
FORCE = 0.15          # N, routine sideways push of the nozzle on a line
FORCE_CURL = 0.64     # N for each mm of curl that the nozzle meets
SWAY = 0.30           # mm of give at which a new line no longer lands on the last one
SPREAD = dict(bed=0.75, force=0.55, E=0.35, y=0.4, iface=0.9, sway=0.6)
# How well two materials bond to each other, as a share of the weaker one.
PAIR = {frozenset(('PLA', 'PETG')): 0.08, frozenset(('TPU', 'PETG')): 0.45, frozenset(('TPU', 'PLA')): 0.35}


def family(name):
    n = (name or 'PLA').upper()
    for k, v in (('TPU', 'TPU'), ('PETG', 'PETG'), ('PET', 'PETG'), ('PCTG', 'PETG'), ('PLA', 'PLA'), ('ASA', 'ABS'), ('ABS', 'ABS'), ('PVA', 'PVA'), ('PA', 'PA'), ('PPA', 'PA'), ('PC', 'PC')):
        if n.startswith(k): return v
    return 'PLA'


def pair(a, b): return 1.0 if a == b else PAIR.get(frozenset((a, b)), 0.3)


def phi(x): return 0.5 * math.erfc(-x / math.sqrt(2))


def chance(demand, capacity, *spreads):
    """P(demand > capacity) when both are uncertain by the given log-normal spreads."""
    if demand <= 0: return 0.0
    if capacity <= 0: return 1.0
    return phi(math.log(demand / capacity) / math.sqrt(sum(s * s for s in spreads)))
