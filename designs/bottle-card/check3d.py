"""The card in full 3D with the loads of a real cap. They balance each other, so nothing is clamped.

  node lab/slots.mjs uv run --project lab/verify python designs/bottle-card/check3d.py <thickness> [cell mm]

Uses out/card.stl. Prints the highest stress along and across the layers for the hardest cap, in MPa."""
import json
import sys
from pathlib import Path

import numpy as np
import scipy.sparse as sp

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parents[1] / "lab/verify"))
import fe  # noqa: E402
from common import Field  # noqa: E402
import trimesh  # noqa: E402

t, h = float(sys.argv[1]), float(sys.argv[2]) if len(sys.argv) > 2 else 0.8
E, EZ, NU = 2750, 2370, 0.35  # Bambu PLA Basic, bending
R = 86
FULCRUM, TAB, HAND, ROUND = 7.0, 22.1, 75.6, 15.1
part = trimesh.load(HERE / "out/card.stl", force="mesh")
mesh = fe.Mesh(*fe.stuff(Field(part), part.bounds, h))
C = fe.layered(E, EZ, NU, [0, 0, 1])
K = fe.stiffness(mesh, C, np.ones((len(mesh.T), 4)))
P, area = mesh.P, mesh.node_area()
skin = area > 0
up = np.zeros(mesh.nodes)
np.add.at(up, mesh.tri[:, 3:], (mesh.tri_normal[:, 2] * mesh.tri_area)[:, None] / 3)
top, low = skin & (up > 0.5 * area), skin & (up < -0.5 * area)
f = np.zeros((mesh.nodes, 3))
lift = R * (TAB + 0.6 - (FULCRUM - 0.6)) / (HAND - (FULCRUM - 0.6))


def press(where, force):
    w = np.where(where, area, 0)
    assert w.sum() > 0, "no surface there"
    f[:, 2] += force * w / w.sum()
    return float((P[:, 0] * w).sum() / w.sum())


# The skirt lies along the arc. Five of its 21 teeth carry, 80 degrees of it.
far = np.hypot(P[:, 0] - FULCRUM, P[:, 1])
teeth = top & (far > ROUND - 0.1) & (far < ROUND + 1.3) & (P[:, 0] > FULCRUM) & (abs(np.arctan2(P[:, 1], P[:, 0] - FULCRUM)) < np.radians(40))
bar = low & (abs(P[:, 0] - FULCRUM + 0.8) < 0.8) & (abs(P[:, 1]) < 8)
grip = low & (abs(P[:, 0] - HAND) < 6) & (abs(P[:, 1]) < 9)
at_tab, at_bar, at_hand = press(teeth, -R), press(bar, R - lift), press(grip, lift)
# Exact balance for the places where the forces really landed.
lift = R * (at_tab - at_bar) / (at_hand - at_bar)
f[:] = 0
press(teeth, -R)
press(bar, R - lift)
press(grip, lift)
K = K + sp.identity(K.shape[0]) * (K.diagonal().mean() * 1e-9)  # keeps it from drifting, carries nothing
u = fe.Solver(K)(f.ravel())
s = fe.stress(mesh, C, u)
xx, yy, zz, xy, yz, xz = np.moveaxis(s, -1, 0)
along = (xx + yy) / 2 + np.hypot((xx - yy) / 2, xy)
across = np.maximum(zz, 0) / 2 + np.sqrt((zz / 2) ** 2 + yz**2 + xz**2)
x, y = mesh.qp[..., 0], mesh.qp[..., 1]
# The first mm around a contact shows the load of the model and not that of the cap.
r = np.hypot(x - FULCRUM, y)
away = ~(((r < ROUND + 1.9) & (x > FULCRUM) & (abs(np.arctan2(y, x - FULCRUM)) < np.radians(45))) | ((abs(x - FULCRUM + 0.8) < 1.8) & (abs(y) < 9)))
U = u.reshape(-1, 3)
place = lambda q: [round(float(v), 1) for v in mesh.qp[np.unravel_index(np.argmax(np.where(away, q, 0)), q.shape)]]
print(json.dumps(dict(thickness_mm=t, cell_mm=h, hand_n=round(lift, 1), along_mpa=round(float(np.percentile(along[away], 99.98)), 1), along_at=place(along),
                      across_mpa=round(float(np.percentile(across[away], 99.98)), 1), across_at=place(across), elements=len(mesh.T))))
