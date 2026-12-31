"""Replay of 16 printed ABS snap hooks: Manan and Zahid, 2025. uv run --group trial python trial/hooks.py [first] [step]

The paper gives the angles, thickness, length and both forces, as in ROWS. It does not give the height of the undercut: UNDERCUT is
one value fitted to all 16 push-in forces. The fillet at the root is left out. So this shows if the bench orders and scales hooks
well. It does not prove a force for another shape, for TPU or for this printer."""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import common  # noqa: I001  first: it limits the threads
import numpy as np
import snap
import trimesh
from shapely.geometry import Polygon

UNDERCUT = 1.0  # mm, fitted
WIDTH = 7.0
# insertion angle, retention angle, thickness, length over thickness, measured push in, measured pull out (N)
ROWS = [
    (25, 35, 3.0, 5, 24.59, 34.67),
    (25, 35, 3.0, 10, 3.67, 1.66),
    (25, 35, 3.6, 5, 31.02, 31.56),
    (25, 35, 3.6, 10, 5.73, 1.89),
    (25, 45, 3.0, 5, 24.55, 41.14),
    (25, 45, 3.0, 10, 3.3, 2.04),
    (25, 45, 3.6, 5, 31.33, 11.52),
    (25, 45, 3.6, 10, 4.78, 2.01),
    (30, 35, 3.0, 5, 20.13, 30.49),
    (30, 35, 3.0, 10, 3.25, 1.82),
    (30, 35, 3.6, 5, 24.62, 31.99),
    (30, 35, 3.6, 10, 3.25, 1.9),
    (30, 45, 3.0, 5, 32.18, 10.79),
    (30, 45, 3.0, 10, 3.41, 1.87),
    (30, 45, 3.6, 5, 24.39, 37.96),
    (30, 45, 3.6, 10, 3.23, 1.95),
]
ABS = common.Material("abs", 0.35, 1.05, e_xy=(2174,) * 3, e_z=(2174,) * 3, s_xy=(29.6,) * 3, s_z=(29.6,) * 3)
RIGID = common.Material("catch", 0.3, 1, rigid=True)


def hook(alpha, beta, t, k):
    L, y = t * k, UNDERCUT
    a, b = np.tan(np.radians([alpha, beta]))
    shape = [(-6, -6), (0, -6), (0, 0), (L + y / b + 0.5 + y / a, 0), (L + y / b + 0.5 + y / a, t), (L + y / b + 0.5, t + y), (L + y / b, t + y), (L, t), (0, t), (0, t + 6), (-6, t + 6)]
    part = common.Part("hook", trimesh.creation.extrude_polygon(Polygon(shape), WIDTH), ABS, "")
    catch = common.Part("catch", trimesh.creation.extrude_polygon(Polygon([(L - 3, t + 0.01), (L - 0.02, t + 0.01), (L - 0.02, t + 6), (L - 3, t + 6)]), WIDTH + 4), RIGID, "")
    catch.mesh.apply_translation([0, 0, -2])
    out, _, _ = snap.snap(part, catch, np.array([-1.0, 0, 0]), 3 + y / b + 0.5 + y / a + 0.3, t / 2.4, hold_a=lambda P: P[:, 0] < -5.95, steps=36)
    return out


if __name__ == "__main__":
    first, step = (int(x) for x in (*sys.argv[1:], "0", "1")[:2]) if len(sys.argv) > 2 else (0, 1)
    for i, (alpha, beta, t, k, push, pull) in list(enumerate(ROWS, 1))[first::step]:
        s = time.perf_counter()
        r = hook(alpha, beta, t, k)
        p, q = r["push_in"], r["pull_out"]
        print(f"{i:2} push in {push:5.2f} N, bench {p['nominal']:5.1f} [{p['low']:.1f} {p['high']:.1f}] {'inside' if p['low'] <= push <= p['high'] else 'OUTSIDE'} | pull out {pull:5.2f} N, bench {q['nominal']:5.1f} [{q['low']:.1f} {q['high']:.1f}] | {time.perf_counter() - s:.1f} s", flush=True)
