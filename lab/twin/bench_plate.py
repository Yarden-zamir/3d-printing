# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "trimesh==4.9.0", "manifold3d==3.3.2"]
# ///
"""One small test plate for each filament, and what its readings say.

  uv run lab/twin/bench_plate.py make <folder> <red-tpu|black-petg>   five meshes at their place on the plate, and plate.json
  uv run lab/twin/bench_plate.py read <readings.json>  stiffness, and the push of the nozzle, each with its error

The push cannot be read alone. A post wobbles once push / stiffness passes the give that a new line forgives, so the plate measures push divided by that give.
That quotient is what the predictor uses. Its give of 0.3 mm is an assumption; with it the push follows in mN."""
import json, math, sys
from pathlib import Path

FLAT = dict(free=80.0, width=12.0, thickness=2.4, tail=30.0)      # lies on the plate: bends along the layers
UPRIGHT = dict(free=60.0, width=12.0, thickness=3.2, foot=20.0)   # stands: bends across the layers
BASE, POSTS = 2.0, (1.6, 2.0, 2.6, 3.2)                          # square posts on one common base, mm
# Each post ends where the predictor expects about 1 mm of give: past the first wobble at 0.3 mm, but before a post flops and throws loose strands.
HEIGHTS = {'red-tpu': (30.0, 42.0, 60.0, 78.0), 'black-petg': (56.0, 74.0, 78.0, 78.0)}
GIVE, G = 0.30, 9.81e-3                                           # mm, N for each gram


def shapes(filament):
    import trimesh
    from trimesh.creation import box
    def B(x0, y0, z0, x1, y1, z1): m = box([x1 - x0, y1 - y0, z1 - z0]); m.apply_translation([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]); return m
    join = lambda m: trimesh.boolean.union(m, engine='manifold'); cut = lambda a, b: trimesh.boolean.difference([a, *b], engine='manifold'); out = {}
    for n, y in enumerate((84.0, 106.0), 1):
        x, f, w = 72.0, FLAT, FLAT['width'] / 2; end = x + f['tail'] + f['free']
        out[f'flat-{n}'] = cut(join([B(x, y - 9, 0, x + f['tail'], y + 9, f['thickness']), B(x + f['tail'] - 1, y - w, 0, end + 5, y + w, f['thickness'])]), [B(end - .5, y + s * w - 1, -1, end + .5, y + s * w + 1, 9) for s in (-1, 1)])
    for n, x in enumerate((84.0, 114.0), 1):
        y, f, w = 136.0, UPRIGHT, UPRIGHT['width'] / 2; end = f['foot'] + f['free']
        out[f'upright-{n}'] = cut(join([B(x, y - w, 0, x + 14, y + w, f['foot']), B(x, y - w, f['foot'] - 1, x + f['thickness'], y + w, end + 4)]), [B(x - 1, y + s * w - 1, end - .5, x + 9, y + s * w + 1, end + .5) for s in (-1, 1)])
    x0, y = 86.0, 172.0; posts = [B(x0 + 22 * k - t / 2, y - t / 2, BASE - .5, x0 + 22 * k + t / 2, y + t / 2, BASE + h) for k, (t, h) in enumerate(zip(POSTS, HEIGHTS[filament]))]
    # The missing corner marks the end of the thinnest post.
    corner = B(-5, -5, -1, 5, 5, 9); corner.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 4, [0, 0, 1])); corner.apply_translation([x0 - 10, y - 8, 0])
    out['posts'] = cut(join([B(x0 - 10, y - 8, 0, x0 + 76, y + 8, BASE), *posts]), [corner]); return out


def bending(grams, free, width, thickness, tip):
    """MPa from the tip of a clamped strip. The error holds reading 0.3 mm, thickness 0.05 mm and 5 % for the clamp."""
    e = grams * G * free ** 3 / (3 * width * thickness ** 3 / 12 * tip); return e, math.sqrt((0.3 / tip) ** 2 + (0.15 / thickness) ** 2 + 0.05 ** 2)


def middle(v):
    m = math.exp(sum(math.log(a) for a, _ in v) / len(v)); own = math.sqrt(sum(r * r for _, r in v) / len(v)); apart = max(abs(math.log(a / m)) for a, _ in v); r = max(own, apart); return dict(mpa=round(m), low=round(m / (1 + r)), high=round(m * (1 + r)), pieces=len(v))


def read(d):
    out, notes = {}, []
    for kind, f, key in (('flat', FLAT, 'along_layers'), ('upright', UPRIGHT, 'across_layers')):
        v = []
        for p in d.get('strips', []):
            if not p['piece'].startswith(kind): continue
            if not p['tip_mm'] > 0: raise SystemExit(f"{p['piece']}: the tip must move down")
            if p['tip_mm'] < 2: notes.append(f"{p['piece']}: the tip moved under 2 mm. Use a heavier weight.")
            if p['tip_mm'] > 0.15 * f['free']: notes.append(f"{p['piece']}: the tip moved too far for the simple formula. Use a lighter weight.")
            v.append(bending(p['grams'], f['free'], p.get('width_mm', f['width']), p.get('thickness_mm', f['thickness']), p['tip_mm']))
        out[key] = middle(v) if v else None
    if out['across_layers'] and d.get('posts'):
        E = out['across_layers']['mpa']; rows = []; full = dict(zip(POSTS, HEIGHTS[d['filament']]))
        for p in d['posts']:
            t = p.get('side_mm', p['post']); bad = p.get('first_bad_mm'); h = bad or p.get('height_mm', full[p['post']])
            rows.append(dict(post=p['post'], height_mm=h, push_mn=round(1000 * GIVE * 3 * E * t ** 4 / 12 / h ** 3, 1), meaning='push at this height' if bad else 'the push is below this'))
        out['posts'] = rows; seen = [r['push_mn'] for r in rows if r['meaning'].startswith('push')]; limit = [r['push_mn'] for r in rows if not r['meaning'].startswith('push')]
        out['push_mn'] = dict(low=min(seen), high=max(seen)) if seen else dict(low=None, high=min(limit)); out['push_per_give_n_mm'] = {k: v and round(v / 1000 / GIVE, 4) for k, v in out['push_mn'].items()}
        if len(seen) > 1 and max(seen) > 3 * min(seen): notes.append('The posts disagree by more than three times. Then a steady push and one fixed give do not explain the wobble; do not feed this into the predictor.')
        if len(seen) == 1: notes.append('Only one post wobbled. One post cannot show whether the idea of a steady push holds.')
        if seen and limit and min(limit) < min(seen): notes.append('A post stayed clean that should have wobbled at this push. Check the readings.')
    out['notes'] = notes; return out


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    if not (len(sys.argv) == 3 and sys.argv[1] == 'read' or len(sys.argv) == 4 and sys.argv[1] == 'make' and sys.argv[3] in HEIGHTS): raise SystemExit(__doc__)
    if sys.argv[1] == 'read': print(json.dumps(read(json.loads(Path(sys.argv[2]).read_text(encoding='utf8'))), indent=1)); raise SystemExit
    out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True); rows = []
    for n, m in shapes(sys.argv[3]).items():
        assert m.is_watertight and m.body_count == 1, n; m.export(out / f'{n}.stl'); rows.append(dict(id=n, file=f'{n}.stl', bounds=m.bounds.round(3).tolist(), cm3=round(m.volume / 1000, 2)))
    (out / 'plate.json').write_text(json.dumps(rows, indent=1)); print(json.dumps(rows))
