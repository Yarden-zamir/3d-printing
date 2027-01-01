# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy","scipy","shapely","matplotlib"]
# ///
"""How thin and how light can a bottle opener in the outline of a credit card be?

  uv run designs/bottle-card/solve.py          # writes out/result.json and out/stress.png

The card is a bending plate on 1 mm cells. Units: mm, N, MPa. x runs along the card, the window is near x = 0.
Forces: the cap pulls the near edge of the window down (`R`), the far edge rests on top of the cap, a hand lifts the end."""
import json
from pathlib import Path

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as sla
from scipy import ndimage

OUT = Path(__file__).parent / "out"
L, W = 86, 54  # ID-1 card, 85.6 x 53.98
CAP = 28.7  # skirt of a closed crown cap
# Force that bends the near side of the skirt open. No measured study was found. Sources that fit a pry-off crown give
# 0.9 to 2.3 N m about the far rim; over the 26.7 mm ring of the bottle that is 34 to 86 N.
RELEASE = (34, 60, 86)
# Low strength along the layers and short-time stiffness, lab/verify/materials.json. Steel: hard 1.4310 / 301 strip.
STUFF = {"PLA": (48, 2775, 1.24), "PETG": (30, 1812, 1.26), "TPU for AMS": (21.8, 1190, 1.26), "hard stainless steel": (900, 190000, 7.9)}


def element(nu):
    """Rectangular plate element with 12 unknowns (w, dw/dx, dw/dy at each corner), 1 x 1 mm, for E t^3/12(1-nu^2) = 1."""
    pw = [(0, 0), (1, 0), (0, 1), (2, 0), (1, 1), (0, 2), (3, 0), (2, 1), (1, 2), (0, 3), (3, 1), (1, 3)]
    f = lambda a, x: x**a if a >= 0 else 0.0
    rows = []
    for x, y in ((0, 0), (1, 0), (1, 1), (0, 1)):
        rows += [[f(a, x) * f(b, y) for a, b in pw], [a * f(a - 1, x) * f(b, y) for a, b in pw], [b * f(a, x) * f(b - 1, y) for a, b in pw]]
    C = np.linalg.inv(np.array(rows, float))
    D = np.array([[1, nu, 0], [nu, 1, 0], [0, 0, (1 - nu) / 2]])
    bend = lambda x, y: np.array([[-a * (a - 1) * f(a - 2, x) * f(b, y) for a, b in pw], [-b * (b - 1) * f(a, x) * f(b - 2, y) for a, b in pw],
                                  [-2 * a * b * f(a - 1, x) * f(b - 1, y) for a, b in pw]]) @ C
    g = np.array([0.5 - np.sqrt(0.15), 0.5, 0.5 + np.sqrt(0.15)])
    w = np.array([5, 8, 5]) / 18
    K = sum(w[i] * w[j] * bend(g[i], g[j]).T @ D @ bend(g[i], g[j]) for i in range(3) for j in range(3))
    return K, D @ bend(0.5, 0.5)


NU = 0.35
KE, MOMENT = element(NU)
X, Y = np.meshgrid(np.arange(L) + 0.5, np.arange(W) + 0.5 - W / 2, indexing="ij")


def solve(solid, edge, span, grip=10):
    """Moments per mm of width (N) in each cell for 1 N at the tab. `edge`: x of the tab, `span`: fulcrum to tab."""
    n = lambda i, j: i * (W + 1) + j
    i, j = np.nonzero(solid)
    nodes = np.stack([n(i, j), n(i + 1, j), n(i + 1, j + 1), n(i, j + 1)], 1)
    dof = (nodes[:, :, None] * 3 + np.arange(3)).reshape(len(i), 12)
    N = (L + 1) * (W + 1) * 3
    K = sp.coo_matrix((np.tile(KE.ravel(), len(i)), (np.repeat(dof, 12, 1).ravel(), np.tile(dof, (1, 12)).ravel())), (N, N)).tocsr()
    f = np.zeros(N)
    mid = np.arange(W // 2 - 4, W // 2 + 5)  # three teeth of the cap, 9 mm
    f[n(edge, mid) * 3] = -1 / len(mid)
    far = L - grip
    hand = np.arange(W // 2 - 9, W // 2 + 10)  # a thumb and a finger
    hand = hand[[solid[min(far, L - 1), min(k, W - 1)] for k in hand]]
    lift = span / (far - (edge - span))
    f[n(far, hand) * 3] = lift / len(hand)
    rest = np.arange(W // 2 - 5, W // 2 + 6)  # the far edge on the top of the cap
    used = np.zeros(N, bool)
    used[dof.ravel()] = True
    fixed = np.r_[n(edge - span, rest) * 3]
    used[fixed] = False
    # The cap is round, so it does not stop a roll; the hand does.
    roll = n(far, hand) * 3 + 2
    used[roll] = False
    u = np.zeros(N)
    u[used] = sla.spsolve(K[used][:, used].tocsc(), f[used])
    m = np.zeros((L, W, 3))
    m[i, j] = u[dof] @ MOMENT.T
    return m, u[n(far, W // 2) * 3], lift


def peak(m):
    """Largest principal moment of each cell, N."""
    a, b, c = m[..., 0], m[..., 1], m[..., 2]
    return np.abs((a + b) / 2) + np.hypot((a - b) / 2, c)


def card(edge, span, tail=0.0):
    """The outline with a window whose corners are round. It must let the cap through up to its middle."""
    r = 3.2
    solid = (np.maximum(abs(X - L / 2) - (L / 2 - r), 0) ** 2 + np.maximum(abs(Y) - (W / 2 - r), 0) ** 2) < r**2
    lo, hi, half, c = edge - span, edge, CAP / 2 + 0.7, 7.0
    inside = (X > lo) & (X < hi) & (abs(Y) < half)
    corner = (np.maximum(abs(X - (lo + hi) / 2) - (span / 2 - c), 0) ** 2 + np.maximum(abs(Y) - (half - c), 0) ** 2) < c**2
    return solid & ~(inside & corner)


def measure(solid, edge, span):
    m, w, lift = solve(solid, edge, span)
    p = peak(m)
    # Cells that touch the cap or the hand carry a point load of the model, not of the real contact.
    touch = ((abs(X - edge) < 2.1) & (abs(Y) < 5.5)) | ((abs(X - edge + span) < 2.1) & (abs(Y) < 6.5)) | ((abs(X - (L - 10)) < 2.1) & (abs(Y) < 11))
    q = np.where(touch | ~solid, 0, p)
    return p, float(np.sort(q.ravel())[-4:].mean()), w, lift


def grow(mask, r):
    k = int(np.ceil(r))
    a, b = np.mgrid[-k : k + 1, -k : k + 1]
    return ndimage.binary_dilation(mask, a**2 + b**2 <= r**2)


def smooth(mask, r):
    """No arm thinner and no hole smaller than 2 r, and only round corners."""
    shrink = lambda q: ~grow(~q, r)
    return grow(shrink(shrink(grow(mask, r))), r) & mask | grow(shrink(mask), r)


def carve(full, edge, span, allow):
    """Take away what carries the least, as long as the peak stays under `allow` times that of the full card."""
    keep = grow((abs(X - edge) < 3.5) & (abs(Y) < 8), 1) | grow((abs(X - edge + span) < 3) & (abs(Y) < 8), 1)
    keep |= (X > L - 17) & (abs(Y) < 13)  # where two fingers hold it
    keep &= full
    solid, limit = full.copy(), measure(full, edge, span)[1] * allow
    share = 0.03
    while share > 0.002:
        p = measure(solid, edge, span)[0]
        p = ndimage.gaussian_filter(np.where(solid, p, 0), 1.6) / np.maximum(ndimage.gaussian_filter(solid.astype(float), 1.6), 0.2)
        p = (p + p[:, ::-1]) / 2
        edge_cells = solid & grow(~solid | (X < 1) | (X > L - 1) | (abs(Y) > W / 2 - 1), 1.5) & ~keep
        inner = solid & ~keep
        order = np.where(edge_cells, p, np.where(inner, p * 1.6, np.inf))
        n = int(solid.sum() * share)
        cut = order <= np.sort(order.ravel())[n]
        new = smooth(solid & ~cut, 2.0) | keep
        new &= full
        piece, count = ndimage.label(new)
        if count > 1:
            new = piece == piece[int(edge) + 2, W // 2]
        if (keep & ~new).any() or measure(new, edge, span)[1] > limit:
            share /= 2
            continue
        if new.sum() >= solid.sum():
            break
        solid = new
    return solid


def thickness(moment, release, strength, factor):
    return float(np.sqrt(6 * moment * release * factor / strength))


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    span, strip = 15, 7
    edge = strip + span
    full = card(edge, span)
    shapes = {"full": full, **{f"carved {a}": carve(full, edge, span, a) for a in (1.05, 1.2, 1.5)}}
    result = dict(window=dict(tab=edge, fulcrum=strip, half_width=CAP / 2 + 0.7), release_n=RELEASE, shapes={})
    fig, axes = plt.subplots(2, 2, figsize=(12, 8))
    for ax, (name, solid) in zip(axes.ravel(), shapes.items()):
        p, top, w, lift = measure(solid, edge, span)
        row = dict(area_mm2=int(solid.sum()), moment_per_n=round(top, 4), hand_per_n=round(lift, 4), stuff={})
        for stuff, (strength, young, density) in STUFF.items():
            t = [round(thickness(top, r, strength, 1), 2) for r in RELEASE]
            safe = thickness(top, RELEASE[2], strength, 1)
            D = young * safe**3 / 12 / (1 - NU**2)
            row["stuff"][stuff] = dict(thinnest_mm=t, grams_at_hard_cap=round(solid.sum() * safe * density / 1000, 1), bend_at_hand_mm=round(float(w * RELEASE[2] / D), 1))
        result["shapes"][name] = row
        ax.imshow(np.where(solid, p, np.nan).T, origin="lower", cmap="turbo", vmin=0, vmax=top)
        ax.set_title(f"{name}: {row['area_mm2']} mm2, PLA {row['stuff']['PLA']['thinnest_mm']} mm")
        print(name, json.dumps(row))
        np.save(OUT / f"{name.replace(' ', '-')}.npy", solid)
    fig.tight_layout()
    fig.savefig(OUT / "stress.png", dpi=90)
    (OUT / "result.json").write_text(json.dumps(result, indent=1))
