"""Does any line of a sliced file start and end in the air?  Reads the real toolpaths, in the order they are printed.
uv run --no-project --python 3.13 --with numpy --with opencv-python-headless designs/poppy/paths.py <file.gcode.3mf> [more files]"""
import sys, re, math, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np, cv2
PX = .08; N = int(256 / PX); NUM = re.compile(r'([XYZEIJ])(-?\d*\.?\d+)')
def runs(text):                                # layer, width, points of each unbroken bead
    x = y = 0.; z = 0; width = .45; cur = []; layer = 0; kind = ''
    for l in text.splitlines():
        if l.startswith('; LINE_WIDTH:'): width = float(l[13:])
        elif l.startswith('; FEATURE:'):
            kind = l[11:]                        # the bead goes on: an overhang is often the middle of a wall that stands
        elif l.startswith('; CHANGE_LAYER'):
            if len(cur) > 1: yield layer, width, kind, cur
            cur = []; layer += 1
        elif l[:3] in ('G0 ', 'G1 ', 'G2 ', 'G3 '):
            v = {k: float(a) for k, a in NUM.findall(l.split(';')[0])}; a, b = v.get('X', x), v.get('Y', y)
            if v.get('E', 0) > 0 and ('X' in v or 'Y' in v):
                if not cur: cur = [(x, y)]
                if l[1] in '23':
                    cx, cy = x + v.get('I', 0), y + v.get('J', 0); r = math.hypot(x - cx, y - cy); s, e = math.atan2(y - cy, x - cx), math.atan2(b - cy, b and a - cx); d = e - s
                    if l[1] == '2' and d >= 0: d -= 2 * math.pi
                    if l[1] == '3' and d <= 0: d += 2 * math.pi
                    n = max(2, int(abs(d) * r / .2)); cur += [(cx + r * math.cos(s + d * k / n), cy + r * math.sin(s + d * k / n)) for k in range(1, n + 1)]
                else: cur.append((a, b))
            elif 'X' in v or 'Y' in v:
                if len(cur) > 1: yield layer, width, kind, cur
                cur = []
            x, y = a, b
def look(path):
    text = zipfile.ZipFile(path).read('Metadata/plate_1.gcode').decode('latin1'); last = np.zeros((N, N), np.uint8); now = last.copy(); at = 1; bad = []; longest = (0, '')
    for layer, w, kind, pts in runs(text):
        if layer != at: last, now = cv2.dilate(now, np.ones((5, 5), np.uint8)), last; now[:] = 0; at = layer      # a bead that still rests on 0.06 mm of the layer below counts as held
        p = np.array(pts); q = np.round(p / PX).astype(np.int32)
        if layer > 1 and kind not in ('Prime tower', 'Custom', 'Floating vertical shell'):
            s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; t = np.linspace(0, s[-1], max(3, int(s[-1] / .12))); g = np.round(np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])] / PX).astype(int).clip(3, N - 4)
            held = (last[g[:, 1], g[:, 0]] | now[g[:, 1], g[:, 0]]) > 0
            if s[-1] > 1.1:
                gaps = np.diff(np.flatnonzero(np.r_[True, held, True])) * .12; free = gaps.max() - .12
                if held.mean() < .15 and not (held[0] and held[-1]): bad.append(f'layer {layer} z{layer * .2:.1f} x{p[:, 0].mean():.1f} y{p[:, 1].mean():.1f} {kind}: {s[-1]:.1f} mm in the air')
                elif free > longest[0]: longest = (free, f'layer {layer} x{p[:, 0].mean():.1f} y{p[:, 1].mean():.1f} {kind}')
        cv2.polylines(now, [q.reshape(-1, 1, 2)], False, 1, max(1, round((w + .06) / PX)))
    return path, bad, longest
if __name__ == '__main__':
    with ProcessPoolExecutor(4) as ex:
        for p, bad, longest in ex.map(look, sys.argv[1:]): print(('BAD ' if bad else 'ok   ') + p, *bad[:40], f'longest free stretch {longest[0]:.1f} mm, {longest[1]}', sep='\n     ')
