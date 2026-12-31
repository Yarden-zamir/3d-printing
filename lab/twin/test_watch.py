# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "opencv-python-headless==5.1.0.95"]
# ///
"""SYNTHETIC frames only: a red box drawn where the pose of Carl's camera puts it, then broken on purpose. No real picture is in Git."""
import json, sys
from pathlib import Path
import cv2, numpy as np
sys.path.insert(0, str(Path(__file__).parent))
import watch as W

CAM = json.loads((W.HERE / 'carl-camera.json').read_text(encoding='utf8')); RED = (230, 50, 55); N = 30
g = np.arange(0, 1, 0.01); TOPS = 0.2 * np.arange(1, 91)
XY = np.array([(x, y) for x in np.arange(80, 150) for y in np.arange(60, 200)], float)
PTS = np.vstack([np.column_stack([XY, np.full(len(XY), z), np.full(len(XY), k)]) for k, z in enumerate(TOPS[:N])])


def frame(k, change=None, seed=0):
    r = np.random.default_rng(k + seed); f = np.clip(r.normal(45, 6, (540, 960, 3)), 0, 255).astype(np.uint8); m = W.expected(np.array(CAM['pose']), PTS[PTS[:, 3] <= k], TOPS[k])
    if change == 'moved': m = np.roll(m, 14, 1)
    if change == 'gone': x = np.flatnonzero(m.any(0)); m[:, x[0]:x[0] + (x[-1] - x[0]) // 3] = 0
    f[m > 0] = RED[::-1]
    if change == 'strand': cv2.line(f, (380, 260), (470, 292), (60, 55, 200), 2)
    return f


def warned(change=None, start=15, n=N):
    w = W.Watch(CAM, PTS, TOPS, RED); out = []
    for k in range(n): out += [(k, s) for s in w.see(frame(k, change if k >= start else None), k)[1]]
    return out


def test_quiet_on_a_good_print(): assert warned() == []
def test_strand(): assert warned('strand')[0] == (16, 'stray material')
def test_part_gone(): assert (16, 'missing material') in warned('gone')
def test_moved(): assert (16, 'moved outline') in warned('moved')
def test_one_odd_frame_is_no_warning():
    w = W.Watch(CAM, PTS, TOPS, RED); assert not any(w.see(frame(k, 'strand' if k == 15 else None), k)[1] for k in range(N))
def test_too_tall_is_cannot_tell(): m, c = W.Watch(CAM, PTS, TOPS, RED).see(frame(29), 80); assert 'cannot_tell' in m and not c


if __name__ == '__main__':
    bad = 0
    for n, f in list(globals().items()):
        if n.startswith('test_'):
            try: f(); print('ok  ', n)
            except AssertionError as e: bad += 1; print('FAIL', n, str(e)[:400])
    sys.exit(bool(bad))
