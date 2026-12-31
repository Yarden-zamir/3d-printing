"""Joint cut-away and candidate chart from the finished meshes and slices. sh run.sh figures.py"""
import json, numpy as np, trimesh, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.path import Path as MP; from matplotlib.patches import PathPatch
from model import *
V = O / 'pictures'; V.mkdir(exist_ok=True)
L = lambda n: trimesh.load(O / 'parts' / (n + '.stl')); i = 5; A, B, j, x = L(NAMES[i]), L(NAMES[i + 1]), JOINTS[i], JX[i]
def draw(ax, m, org, nrm, u, v, col):
    s = m.section(plane_origin=org, plane_normal=nrm); P, C = [], []
    for d in s.discrete: q = np.c_[d @ u, d @ v]; P.append(q); C += [MP.MOVETO] + [MP.LINETO] * (len(q) - 2) + [MP.CLOSEPOLY]
    ax.add_patch(PathPatch(MP(np.vstack(P), C), fc=col, ec='#222', lw=.6))
f, ax = plt.subplots(1, 3, figsize=(15, 5.2), width_ratios=(1.25, 1, 1)); ex, ey, ez = np.eye(3); c1, c2 = '#8fa3b8', '#e0a458'
for a, (org, n, u, v, t) in zip(ax, [((0, .01, 0), ey, ex, ez, 'Cut along the middle, seen from the side'), ((0, 0, 4.), ez, ex, ey, 'Cut 4 mm above the plate'), ((0, 0, 8.2), ez, ex, ey, 'Cut 8.2 mm above the plate: a closed ring')]):
    draw(a, A, org, n, u, v, c1); draw(a, B, org, n, u, v, c2); a.set_aspect('equal'); a.set_title(t, fontsize=11); a.set_xlim(x - 12, x + 15); a.spines[['top', 'right']].set_visible(False); a.set_xlabel('mm')
ax[0].set_ylim(-3, 18); [a.set_ylim(-13, 13) for a in ax[1:]]
def note(a, t, p, q): a.annotate(t, p, q, fontsize=9, arrowprops=dict(arrowstyle='-', lw=.8), ha='center')
note(ax[0], f'closed hood over the knuckle', (x, 11.3), (x + 2, 17.2)); note(ax[0], f'neck {j.w} x {j.hn} mm', (x + 7, 3.5), (x + 10, -2.2)); note(ax[0], f'lip {j.b} mm under the knuckle', (x - 4.4, 1.2), (x - 4, -2.2))
note(ax[1], f'side walls {j.wall} mm', (x + .5, 6.7), (x + 1, 11.6)); note(ax[1], f'{j.gap:.2f} mm gap', (x - 5.0, -1), (x - 5, -11.8)); note(ax[2], 'no opening here', (x + 5, 2), (x + 8, 11.6))
f.tight_layout(); f.savefig(V / 'joint-section.png', dpi=110)

R = json.loads((O / 'candidates.json').read_text()); order = ['parts', 'one-by-one', 'in-place-low', 'in-place', 'together']
label = {'parts': 'Red parts on their own plate', 'one-by-one': 'Black first, then red, one plate', 'in-place-low': 'Red gills and feet printed in place', 'in-place': 'Red gills, feet and tail end in place', 'together': 'Black and red side by side'}
f, a = plt.subplots(figsize=(10, 3.9))
for k, n in enumerate(order):
    r = R[n]; y = len(order) - k; a.barh(y, r['toy'], color='#3b6ea5', height=.62); a.barh(y, r['waste'], left=r['toy'] + .4, color='#e0a458', height=.62)
    a.text(r['toy'] + r['waste'] + 1.6, y, f"{r['toy'] + r['waste']:.1f} g, {r["changes"]} change{"" if r["changes"] == 1 else "s"}, {int(r['h'])} h {round(r['h'] % 1 * 60):02d} min", va='center', fontsize=9.5)
a.set_yticks([len(order) - k for k in range(len(order))], [label[n] for n in order]); a.set_xlim(0, 150); a.set_xlabel('grams of plastic, from the slicer: blue is the toy, orange is flushed and tower plastic'); a.spines[['top', 'right']].set_visible(False)
f.tight_layout(); f.savefig(V / 'waste.png', dpi=110)
