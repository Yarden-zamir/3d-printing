# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "opencv-python-headless==5.1.0.95"]
# ///
"""Compare camera frames with what the G-code says should stand there by now. It warns and can do nothing else.

Three signs, each against its own recent past, because light and glow change slowly and a failure does not:
  stray    filament colour where nothing should be
  missing  no filament colour where the print should be
  moved    the outline sits elsewhere than the pose predicts
A sign counts when it stays for two frames in a row. Colour is the only cue, so filament that looks like the plate gives "cannot tell"."""
import argparse, json, sys
from pathlib import Path
import cv2, numpy as np
import camera as C

HERE = Path(__file__).parent

MARGIN = 9            # pixels at 960 x 540: error of the pose
STRAY, MISSING, MOVED = 60, 0.10, 7.0     # pixels, share of the outline, pixels


def colour(frame, rgb):
    """Pixels of the filament colour, by hue and brightness. The dim glow on the plate stays out."""
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV).astype(int); h = int(cv2.cvtColor(np.uint8([[rgb]]), cv2.COLOR_RGB2HSV)[0, 0, 0])
    d = np.abs(hsv[:, :, 0] - h); d = np.minimum(d, 180 - d); near = (d < 9) & (hsv[:, :, 1] > 95); v = hsv[:, :, 2].astype(np.uint8); lit = (d < 9) & (hsv[:, :, 1] > 55) & (v > 165)      # a lit top looks washed out
    # A strand is thin and stands out from what is beside it. The glow is wide.
    thin = cv2.morphologyEx(v, cv2.MORPH_TOPHAT, np.ones((9, 9), np.uint8)); return lit.astype(np.uint8), (near & (v > 80) & (thin > 22)).astype(np.uint8)


def expected(pose, pts, top):
    """Picture area of everything laid so far. pts: x, y, z, layer."""
    uv, depth = C.project(pose, np.column_stack([pts[:, :2], pts[:, 2] - top])); m = np.zeros(C.SIZE[::-1], np.uint8); u = np.round(uv[depth > 5]).astype(int)
    ok = (u[:, 0] >= 0) & (u[:, 0] < C.SIZE[0]) & (u[:, 1] >= 0) & (u[:, 1] < C.SIZE[1]); m[u[ok, 1], u[ok, 0]] = 1; return cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))


def region(pose, pts, plate=None, bed=256, room=25):
    """Picture area where filament can lie: the plate, and a box around the print. The rods and the head reflect its colour, so they stay out."""
    m = np.zeros(C.SIZE[::-1], np.uint8); g = np.linspace(2, bed - 2, 90); X, Y = np.meshgrid(g, g); lo, hi = pts[:, :2].min(0) - room, pts[:, :2].max(0) + room
    X2, Y2, Z2 = np.meshgrid(np.linspace(lo[0], hi[0], 40), np.linspace(lo[1], hi[1], 40), np.linspace(-pts[:, 2].max(), 3, 6))
    p = np.vstack([np.column_stack([X.ravel(), Y.ravel(), np.zeros(X.size)]), np.column_stack([X2.ravel(), Y2.ravel(), Z2.ravel()])]); uv, depth = C.project(pose, p); u = np.round(uv[depth > 5]).astype(int)
    ok = (u[:, 0] >= 0) & (u[:, 0] < C.SIZE[0]) & (u[:, 1] >= 0) & (u[:, 1] < C.SIZE[1]); m[u[ok, 1], u[ok, 0]] = 1; m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
    return m if plate is None else cv2.fillPoly(m, [np.int32(plate)], 1)


class Watch:
    def __init__(self, camera, pts, tops, rgb):
        pose = np.array(camera['pose']); self.limit = camera['proven_height_mm']
        self.pose, self.pts, self.tops, self.rgb = pose, pts, tops, rgb; self.old, self.past, self.hold = None, [], {}; self.k = np.ones((2 * MARGIN + 1,) * 2, np.uint8); self.where = region(pose, pts, camera.get('plate'))

    def see(self, frame, layer):
        """layer counts from 0. Returns measurements and the warnings that became certain with this frame."""
        if self.tops[layer] > self.limit + 0.3: return dict(layer=layer + 1, cannot_tell=f'the camera pose is proven only up to {self.limit} mm of height', said={}), []
        frame = cv2.resize(frame, C.SIZE) if frame.shape[1] != C.SIZE[0] else frame
        real, thin = colour(frame, self.rgb); should = expected(self.pose, self.pts[self.pts[:, 3] <= layer], self.tops[layer]); wide = cv2.dilate(should, self.k); core = cv2.erode(should, np.ones((7, 7), np.uint8))
        out = (real | thin) & (1 - wide) & self.where
        if self.old is None: self.old = out      # what lies there at the first frame is known, a prime line for example
        fresh = out & (1 - cv2.dilate(self.old, np.ones((13, 13), np.uint8)))      # the prime line and other old marks are known; the plate sinks slowly
        n, l, s, _ = cv2.connectedComponentsWithStats(fresh, connectivity=8); keep = np.isin(l, 1 + np.flatnonzero(s[1:, 4] >= 5)); stray = int((keep & (fresh > 0)).sum())
        gone = 1 - real[core > 0].mean() if core.any() else 0.0
        hi, lo = C.edges(np.argwhere(should)[:, ::-1].astype(float), 120); a, b = C.edges(np.argwhere(real & wide)[:, ::-1].astype(float), 120); g = np.isfinite(hi) & np.isfinite(a)
        ends = [float(np.flatnonzero((real & wide).any(0))[[0, -1]][i] - np.flatnonzero(should.any(0))[[0, -1]][i]) for i in (0, 1)] if (real & wide).any() else [0, 0]
        now = dict(gone=gone, top=float(np.median(a[g] - hi[g])) if g.any() else 0.0, left=ends[0], right=ends[1])
        base = {k: float(np.median([p[k] for p in self.past[-12:]])) if len(self.past) >= 4 else None for k in now}
        said = {}
        if stray >= STRAY: said['stray material'] = stray
        if base['gone'] is not None:
            if gone - base['gone'] > MISSING: said['missing material'] = round(gone - base['gone'], 3)
            shift = max(abs(now[k] - base[k]) for k in ('top', 'left', 'right'))
            if shift > MOVED: said['moved outline'] = round(shift, 1)
        certain = [k for k in said if self.hold.get(k, 0) == 1]
        self.hold = {k: self.hold.get(k, 0) + 1 for k in said}
        if not said: self.past.append(now); self.old = np.maximum(out, cv2.erode(self.old, np.ones((3, 3), np.uint8)))
        return dict(layer=layer + 1, stray=stray, gone=round(gone, 3), **{k: round(now[k], 1) for k in ('top', 'left', 'right')}, said=said), certain


def points(P, step=1.0):
    """Points on every line of a parsed file, thinned to one per square millimetre and layer: x, y, z, layer. And the height of each layer."""
    e, i = P.ext, P.ext_i; n = np.maximum(1, (np.hypot(e[:, 3] - e[:, 0], e[:, 4] - e[:, 1]) / step).astype(int)); k = np.repeat(np.arange(len(e)), n); t = (np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n) + .5) / n[k]
    p = np.column_stack([e[k, 0] + (e[k, 3] - e[k, 0]) * t, e[k, 1] + (e[k, 4] - e[k, 1]) * t, e[k, 5], i[k, 0]]); q = np.round(p[:, :2]).astype(np.int64)
    return p[np.unique((q[:, 0] * 1000 + q[:, 1]) * 100000 + i[k, 0], return_index=True)[1]], np.array(P.block_z)


def shots(source, layers):
    """Frames with their layer, from 0. A video must hold one frame per layer change. A list holds {"file", "layer"} with layers from 1, as lab/printer stores them."""
    source = Path(source)
    if source.suffix == '.json':
        for s in json.loads(source.read_text(encoding='utf8')):
            if s.get('layer'): yield cv2.imread(str(source.parent / s['file'])), int(s['layer']) - 1
        return
    v = cv2.VideoCapture(str(source)); k = 0
    while k <= layers and (got := v.read())[0]: yield got[1], min(k, layers - 1); k += 1


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8'); import gcode as G
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0]); ap.add_argument('slice'); ap.add_argument('frames', help='timelapse with one frame per layer, or a .json list'); ap.add_argument('--color', help='RRGGBB as the camera sees it; the default is the colour in the file'); ap.add_argument('--camera', default=HERE / 'carl-camera.json')
    a = ap.parse_args(); P = G.read(a.slice); pts, tops = points(P); c = a.color or str(np.ravel(P.settings.get('filament_colour', ['FFFFFF']))[0]).split(';')[0]
    w = Watch(json.loads(Path(a.camera).read_text(encoding='utf8')), pts, tops, [int(c.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)]); seen = []; blind = 0; n = 0
    for frame, layer in shots(a.frames, len(tops)):
        if frame is None: continue
        m, new = w.see(frame, layer); n += 1; blind += 'cannot_tell' in m
        if new: seen.append(dict(layer=m['layer'], signs=new, measured=m['said']))
    print(json.dumps(dict(schema='virtual-carl-watch/1', sha=P.sha, frames=n, cannot_tell=blind, warnings=seen, rule='It may only warn. A person looks before anything is stopped.'), indent=1, default=float))
