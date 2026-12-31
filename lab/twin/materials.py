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
    'TPU':  dict(E=80,   y=7,  bed=0.30, iface=0.12, bridge=20, curl=0.15, soft=95, rho=1.24),
    'ABS':  dict(E=1700, y=14, bed=0.15, iface=0.10, bridge=40, curl=0.45, soft=98, rho=1.05),
    'PA':   dict(E=1500, y=15, bed=0.10, iface=0.10, bridge=20, curl=0.45, soft=90, rho=1.12),
    'PC':   dict(E=2000, y=18, bed=0.12, iface=0.10, bridge=20, curl=0.45, soft=112, rho=1.20),
    'PVA':  dict(E=1500, y=10, bed=0.15, iface=0.10, bridge=20, curl=0.30, soft=55, rho=1.23),
}
# The family row above is only the fallback. TPU runs from 10 to 1200 MPa, so one number for "TPU" means little: see sE.
# Keyed by the name of the filament profile, without the part after "@". The sheet samples are printed solid, and for TPU for AMS dried and annealed.
FILAMENTS = {
    'Bambu TPU for AMS': dict(E=600, y=7.5, bridge=20, sE=0.5),   # sheet V1.0, ISO 527: 1190 MPa in X-Y, 600 MPa in Z, 11.2 MPa in Z
    'Bambu PETG HF': dict(E=1540, y=15, sE=0.3),
}
FAMILY_SE = {'TPU': 1.2}      # spread of E when only the family is known. Others: SPREAD['E'].
SOURCES = {
    'E': 'Bambu PETG HF data sheet, Z: 1540 MPa. Bambu TPU for AMS sheet V1.0 (ISO 527, dried and annealed at 70 C for 12 h, test temperature and humidity not stated): 1190 MPa in X-Y, 600 MPa in Z. BASF lists about 260 to 560 MPa for moulded ester TPU of 64D to 74D and up to about 730 MPa for another 74D line, so a fresh, warm print may be softer than the sheet. twin-1 used 90 MPa for it, which was wrong. Other TPU: 80 MPa with a very wide spread. PLA: usual data sheet values.',
    'y': 'Bambu data sheets, Z: PETG HF 23 MPa, TPU for AMS 11 MPa, reduced by a third for short hot layers.',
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


def filament(profile, kind):
    """Values for the exact profile when we have them, else for its family. `known` says which."""
    name = (profile or '').split('@')[0].strip(); f = family(kind); exact = FILAMENTS.get(name)
    return {**MATERIALS[f], 'sE': FAMILY_SE.get(f, SPREAD['E']), **(exact or {}), 'known': exact is not None, 'profile': name or kind}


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
