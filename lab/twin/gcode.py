"""Read a Bambu .gcode.3mf or .gcode into arrays: what was laid down, where, in what order, and every travel between."""
from __future__ import annotations
import hashlib, json, math, re, zipfile
from dataclasses import dataclass, field
from pathlib import Path
import numpy as np

FEATURES = ['Unknown', 'Inner wall', 'Outer wall', 'Overhang wall', 'Sparse infill', 'Internal solid infill', 'Top surface',
            'Bottom surface', 'Bridge', 'Internal Bridge', 'Gap infill', 'Skirt', 'Brim', 'Support', 'Support interface',
            'Support transition', 'Prime tower', 'Ironing', 'Floating vertical shell', 'Custom']
FID = {n: i for i, n in enumerate(FEATURES)}
PART, SUPPORT, TOWER, BRIM = 0, 1, 2, 3
CLASS = np.zeros(64, np.int64)
for n in ('Support', 'Support interface', 'Support transition'): CLASS[FID[n]] = SUPPORT
CLASS[FID['Prime tower']] = TOWER
for n in ('Brim', 'Skirt'): CLASS[FID[n]] = BRIM
# Columns of a move.
X0, Y0, Z0, X1, Y1, Z1, W, H, DT, V = range(10)


@dataclass
class Print:
    name: str
    sha: str
    ext: np.ndarray            # extrusions, columns above
    ext_i: np.ndarray          # block, feature, tool, object, path, order
    trav: np.ndarray           # travels: x0 y0 z0 x1 y1 z1
    trav_i: np.ndarray         # block, order
    block_z: np.ndarray
    block_h: np.ndarray
    settings: dict
    objects: dict
    header: dict
    events: list
    notes: list = field(default_factory=list)


def _source(path, plate):
    path = Path(path); raw = path.read_bytes(); sha = hashlib.sha256(raw).hexdigest()
    if not zipfile.is_zipfile(path): return raw.decode('utf8', 'replace'), {}, {}, sha
    with zipfile.ZipFile(path) as z:
        names = [n for n in z.namelist() if re.fullmatch(r'Metadata/plate_\d+\.gcode', n)]
        if not names: raise SystemExit(f'{path.name}: not sliced')
        if plate is None and len(names) > 1: raise SystemExit(f'{path.name}: choose a plate from {names}')
        name = f'Metadata/plate_{plate}.gcode' if plate else names[0]
        text = z.read(name).decode('utf8', 'replace')
        have = set(z.namelist())
        settings = json.loads(z.read('Metadata/project_settings.config')) if 'Metadata/project_settings.config' in have else {}
        info = z.read('Metadata/slice_info.config').decode('utf8', 'replace') if 'Metadata/slice_info.config' in have else ''
        model = z.read('Metadata/model_settings.config').decode('utf8', 'replace') if 'Metadata/model_settings.config' in have else ''
    objects = {int(i): n for i, n in re.findall(r'<object identify_id="(\d+)" name="([^"]*)"', info)}
    names = {i: (re.search(r'key="name" value="([^"]*)"', body) or [0, None])[1] for i, body in re.findall(r'<object id="(\d+)">(.*?)</object>', model, re.S)}
    for body in re.findall(r'<model_instance>(.*?)</model_instance>', model, re.S):
        o, i = re.search(r'key="object_id" value="(\d+)"', body), re.search(r'key="identify_id" value="(\d+)"', body)
        if o and i and names.get(o[1]): objects.setdefault(int(i[1]), names[o[1]])
    return text, settings, objects, sha


def _footer(text):
    """The settings block of a bare .gcode, as lists where Bambu uses a list."""
    out = {}
    for block in re.findall(r'; CONFIG_BLOCK_START(.*?); CONFIG_BLOCK_END', text, re.S):
        for k, v in re.findall(r'^; (\w+) = (.*)$', block, re.M): out[k] = v
    return out


def setting(s, key, index=0, default=None):
    v = s.get(key, default)
    if isinstance(v, str) and key not in ('filament_settings_id',):
        parts = re.split(r'[;,]', v) if re.search(r'[;,]', v) else [v]
        v = parts
    if isinstance(v, list): v = v[min(index, len(v) - 1)] if v else default
    try: return float(str(v).rstrip('%'))
    except (TypeError, ValueError): return v


def read(path, plate=None) -> Print:
    text, settings, objects, sha = _source(path, plate)
    if not settings: settings = _footer(text)
    header = {'estimate_s': None, 'layers': None}
    m = re.search(r'model printing time: ([^;\n]*)', text)
    if m: header['estimate_s'] = sum(int(n) * {'d': 86400, 'h': 3600, 'm': 60, 's': 1}[u] for n, u in re.findall(r'(\d+)([dhms])', m[1]))
    m = re.search(r'total layer number: (\d+)', text)
    if m: header['layers'] = int(m[1])
    m = re.search(r'(?:BambuStudio|OrcaSlicer) [\d.]+', text[:2000]); header['slicer'] = m[0] if m else None

    dia = float(setting(settings, 'filament_diameter', 0, 1.75) or 1.75); area = math.pi * dia * dia / 4
    ext, exti, trav, travi, events, bz, bh = [], [], [], [], [], [], []
    x = y = z = 0.0; known = False; f = 3000.0; acc = 5000.0; rel_e = True; rel = False; e_abs = 0.0
    block = -1; feat = 0; tool = 0; obj = -1; h = 0.2; path_id = 0; order = 0; skip = False; drawing = False
    has_blocks = '; CHANGE_LAYER' in text
    temp = [None, None]; pend_z = None
    for line in text.split('\n'):
        s = line.strip()
        if not s: continue
        c = s[0]
        if c == ';':
            if s.startswith('; FEATURE: '):
                n = s[11:]; feat = FID.get(n, 0)
                if n == 'Support transition': feat = FID['Support']
            elif s.startswith('; CHANGE_LAYER'): block += 1; bz.append(0.0); bh.append(h); path_id += 1
            elif s.startswith('; Z_HEIGHT: ') and block >= 0: bz[-1] = float(s[12:])
            elif s.startswith('; LAYER_HEIGHT: '):
                h = float(s[16:])
                if block >= 0 and bh and drawing is False: bh[-1] = h
            elif s.startswith('; OBJECT_ID: '): obj = int(s[13:])
            elif s.startswith('; SKIPPABLE_START'): skip = True
            elif s.startswith('; SKIPPABLE_END'): skip = False; known = False
            elif s.startswith('; EXECUTABLE_BLOCK_END'): break
            continue
        code = s.split(';', 1)[0].split()
        if not code: continue
        g = code[0]
        if g in ('G1', 'G0', 'G2', 'G3'):
            nx, ny, nz, e, i, j = x, y, z, 0.0, 0.0, 0.0; full = False
            for p in code[1:]:
                a = p[0]
                try: v = float(p[1:])
                except ValueError: continue
                if a == 'X': nx = x + v if rel else v; full = True
                elif a == 'Y': ny = y + v if rel else v
                elif a == 'Z': nz = z + v if rel else v
                elif a == 'E':
                    if rel_e: e = v
                    else: e = v - e_abs; e_abs = v
                elif a == 'F': f = max(v, 1.0)
                elif a == 'I': i = v
                elif a == 'J': j = v
            if block < 0 and has_blocks: x, y, z = nx, ny, nz; continue
            order += 1
            arc = g in ('G2', 'G3') and (i or j)
            if arc:
                cx, cy = x + i, y + j; r = math.hypot(i, j); a0 = math.atan2(y - cy, x - cx); a1 = math.atan2(ny - cy, nx - cx)
                d = a1 - a0
                if g == 'G2' and d >= -1e-9: d -= 2 * math.pi
                if g == 'G3' and d <= 1e-9: d += 2 * math.pi
                n = max(2, int(abs(d) * r / 0.5) + 1); pts = [(cx + r * math.cos(a0 + d * k / n), cy + r * math.sin(a0 + d * k / n), z + (nz - z) * k / n) for k in range(1, n)] + [(nx, ny, nz)]
            else: pts = ((nx, ny, nz),)
            length = 0.0; px, py = x, y
            for q in pts: length += math.hypot(q[0] - px, q[1] - py); px, py = q[0], q[1]
            v = f / 60
            inside = -1 < x < 257 and -1 < y < 261 and -1 < nx < 257 and -1 < ny < 261
            if e > 1e-6 and length > 1e-4 and not skip and known and inside and feat != FID['Custom']:
                if not has_blocks and (block < 0 or abs(nz - bz[-1]) > 1e-4): h = nz - (bz[-1] if bz else 0) if nz > (bz[-1] if bz else 0) else h; block += 1; bz.append(nz); bh.append(h)
                dt = length / v + v / acc if length > v * v / acc else 2 * math.sqrt(length / acc)
                w = e * area / (length * h) + h * (1 - math.pi / 4)
                px, py, pz = x, y, z
                for q in pts:
                    ext.append((px, py, pz, q[0], q[1], q[2], min(max(w, 0.1), 2.0), h, dt / len(pts), v)); exti.append((block, feat, tool, obj, path_id, order)); px, py, pz = q
                drawing = True
            else:
                if length > 1e-4 or nz != z:
                    if known and inside and not skip and block >= 0:
                        px, py, pz = x, y, z
                        for q in pts: trav.append((px, py, pz, *q)); travi.append((block, order)); px, py, pz = q
                    if length > 0.3: path_id += 1
                if full and not skip: known = True
            x, y, z = nx, ny, nz
        elif g == 'M204':
            for p in code[1:]:
                if p[0] in 'SP':
                    try: acc = max(float(p[1:]), 50.0)
                    except ValueError: pass
        elif g == 'G90': rel = False
        elif g == 'G91': rel = True
        elif g == 'M83': rel_e = True
        elif g == 'M82': rel_e = False
        elif g == 'G92':
            for p in code[1:]:
                if p[0] == 'E': e_abs = float(p[1:])
        elif g[0] == 'T' and g[1:].isdigit():
            t = int(g[1:])
            if t < 255:
                if t != tool and block >= 0: events.append({'block': max(block, 0), 'kind': 'change', 'from': tool, 'to': t})
                tool = t; known = False; path_id += 1
        elif g in ('M600', 'M601', 'PAUSE') or (g == 'M400' and 'U1' in code):
            if block >= 0: events.append({'block': block, 'kind': 'pause'})
        elif g in ('M104', 'M109', 'M140', 'M190') and block >= 0 and not skip:
            for p in code[1:]:
                if p[0] == 'S':
                    k = 0 if g in ('M104', 'M109') else 1; v = float(p[1:])
                    if v > 0 and v != temp[k]:
                        if temp[k] is not None: events.append({'block': block, 'kind': 'nozzle' if k == 0 else 'bed', 'from': temp[k], 'to': v})
                        temp[k] = v
    if not ext: raise SystemExit(f'{path}: no extrusion found')
    E = np.array(ext, np.float64); I = np.array(exti, np.int64)
    P = Print(Path(path).name, sha, E, I, np.array(trav, np.float64).reshape(-1, 6), np.array(travi, np.int64).reshape(-1, 2),
              np.array(bz), np.array(bh), settings, objects, header, events)
    total = E[:, DT].sum() + len(trav) * 0.02
    if header['estimate_s']: E[:, DT] *= min(max(header['estimate_s'] / total, 0.3), 4.0)
    if not has_blocks: P.notes.append('No layer marks from Bambu Studio: layers come from height changes.')
    return P
