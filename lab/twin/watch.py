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
import cv2, numpy as np
import camera as C

MARGIN = 9            # pixels at 960 x 540: error of the pose
STRAY, MISSING, MOVED = 60, 0.10, 7.0     # pixels, share of the outline, pixels


def colour(frame, rgb):
    """Pixels of the filament colour, by hue and brightness. The dim glow on the plate stays out."""
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV).astype(int); h = int(cv2.cvtColor(np.uint8([[rgb]]), cv2.COLOR_RGB2HSV)[0, 0, 0])
    d = np.abs(hsv[:, :, 0] - h); d = np.minimum(d, 180 - d); near = (d < 9) & (hsv[:, :, 1] > 95); v = hsv[:, :, 2].astype(np.uint8)
    # A strand is thin and stands out from what is beside it. The glow is wide.
    thin = cv2.morphologyEx(v, cv2.MORPH_TOPHAT, np.ones((9, 9), np.uint8)); return (near & (v > 165)).astype(np.uint8), (near & (v > 80) & (thin > 22)).astype(np.uint8)


def expected(pose, pts, top):
    """Picture area of everything laid so far. pts: x, y, z, layer."""
    uv, depth = C.project(pose, np.column_stack([pts[:, :2], pts[:, 2] - top])); m = np.zeros(C.SIZE[::-1], np.uint8); u = np.round(uv[depth > 5]).astype(int)
    ok = (u[:, 0] >= 0) & (u[:, 0] < C.SIZE[0]) & (u[:, 1] >= 0) & (u[:, 1] < C.SIZE[1]); m[u[ok, 1], u[ok, 0]] = 1; return cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))


def region(pose, pts, bed=256, room=25):
    """Picture area where filament can lie: the plate, and a box around the print. The rods and the head reflect its colour, so they stay out."""
    m = np.zeros(C.SIZE[::-1], np.uint8); g = np.linspace(2, bed - 2, 90); X, Y = np.meshgrid(g, g); lo, hi = pts[:, :2].min(0) - room, pts[:, :2].max(0) + room
    X2, Y2, Z2 = np.meshgrid(np.linspace(lo[0], hi[0], 40), np.linspace(lo[1], hi[1], 40), np.linspace(-pts[:, 2].max(), 3, 6))
    p = np.vstack([np.column_stack([X.ravel(), Y.ravel(), np.zeros(X.size)]), np.column_stack([X2.ravel(), Y2.ravel(), Z2.ravel()])]); uv, depth = C.project(pose, p); u = np.round(uv[depth > 5]).astype(int)
    ok = (u[:, 0] >= 0) & (u[:, 0] < C.SIZE[0]) & (u[:, 1] >= 0) & (u[:, 1] < C.SIZE[1]); m[u[ok, 1], u[ok, 0]] = 1; return cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))


class Watch:
    def __init__(self, pose, pts, tops, rgb, head=None):
        self.pose, self.pts, self.tops, self.rgb = pose, pts, tops, rgb; self.old, self.past, self.hold = None, [], {}; self.k = np.ones((2 * MARGIN + 1,) * 2, np.uint8); self.where = region(pose, pts)

    def see(self, frame, layer):
        """layer counts from 0. Returns measurements and the warnings that became certain with this frame."""
        frame = cv2.resize(frame, C.SIZE) if frame.shape[1] != C.SIZE[0] else frame
        real, thin = colour(frame, self.rgb); should = expected(self.pose, self.pts[self.pts[:, 3] <= layer], self.tops[layer]); wide = cv2.dilate(should, self.k); core = cv2.erode(should, np.ones((7, 7), np.uint8))
        out = (real | thin) & (1 - wide) & self.where
        if self.old is None: self.old = out      # what lies there at the first frame is known, a prime line for example
        fresh = out & (1 - cv2.dilate(self.old, np.ones((13, 13), np.uint8)))      # the prime line and other old marks are known; the plate sinks slowly
        n, l, s, _ = cv2.connectedComponentsWithStats(fresh, connectivity=8); keep = np.isin(l, 1 + np.flatnonzero(s[1:, 4] >= 5)); stray = int((keep & (fresh > 0)).sum())
        gone = 1 - real[core > 0].mean() if core.any() else 0.0
        hi, lo = C.edges(np.argwhere(should)[:, ::-1].astype(float), 120); a, b = C.edges(np.argwhere(real & wide)[:, ::-1].astype(float), 120); g = np.isfinite(hi) & np.isfinite(a)
        ends = [float(np.flatnonzero((real & wide).any(0))[[0, -1]][i] - np.flatnonzero(should.any(0))[[0, -1]][i]) for i in (0, 1)] if (real & wide).any() else [0, 0]
        now = dict(gone=gone, top=float(np.median((a - hi)[g])) if g.any() else 0.0, left=ends[0], right=ends[1])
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
