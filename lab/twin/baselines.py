"""Simple rules, on the same files and from the same G-code as the model. A model that does not beat them is not worth an alarm.

`stability` follows the idea of Phyx3D (MIT): each part alone, contact area and height against base. Written anew on the as-printed lines; supports and brims do not count as contact.
`tall-soft-supports` was written after a print failed that way, so its score on that print proves nothing."""
import numpy as np
from scipy import ndimage
import gcode as G

CONTACT, RATIO, SUPPORT = 20.0, 8.0, 30.0      # mm², height over base width, mm


def raster(e):
    n = np.maximum(1, (np.hypot(e[:, 3] - e[:, 0], e[:, 4] - e[:, 1]) / 0.2).astype(int)); k = np.repeat(np.arange(len(e)), n); t = (np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n) + .5) / n[k]
    m = np.zeros((1100, 1100), bool); x = np.clip(((e[k, 0] + (e[k, 3] - e[k, 0]) * t) * 4).astype(int) + 20, 0, 1099); y = np.clip(((e[k, 1] + (e[k, 4] - e[k, 1]) * t) * 4).astype(int) + 20, 0, 1099); m[y, x] = True
    return ndimage.binary_closing(m, np.ones((3, 3)))


def width(m):
    """Narrowest width over all directions, in mm."""
    y, x = np.nonzero(m)
    if not len(x): return 0.0
    a = np.radians(np.arange(0, 180, 5)); return float(min(np.ptp(x * np.cos(q) + y * np.sin(q)) for q in a) / 4 + 0.25)


def parts(P):
    """Contact with the plate, base width and height of each printed object."""
    e, i = P.ext, P.ext_i; cls = G.CLASS[i[:, 1]]; body = cls == 0; low = e[:, 5] <= P.block_z[0] + 0.05; out = []
    for o in np.unique(i[body, 3]):
        m = body & (i[:, 3] == o); foot = m & low; top = float(e[m, 5].max()); g = raster(e[foot]) if foot.any() else np.zeros((2, 2), bool)
        out.append(dict(object=P.objects.get(int(o), str(int(o))), height=round(top, 1), contact=round(float(g.sum()) / 16, 1), base=round(width(g), 1)))
    return out


def rules(P, families):
    ps = parts(P); sup = G.CLASS[P.ext_i[:, 1]] == 1; tall = float(P.ext[sup, 5].max()) if sup.any() else 0.0; z = float(P.ext[:, 5].max()); used = {families[int(t)] for t in np.unique(P.ext_i[:, 2])}
    weak = [p for p in ps if p['contact'] < CONTACT]; slim = [p for p in ps if p['contact'] >= CONTACT and p['height'] / max(p['base'], .1) > RATIO]; first = raster(P.ext[P.ext_i[:, 0] == 0])
    say = lambda v: ', '.join(f"{p['object']} ({p['height']} mm tall, {p['contact']} mm² on the plate, base {p['base']} mm)" for p in v[:3])
    return dict(
        stability=dict(alarm=bool(weak or slim), why=(f'Hardly touches the plate itself: {say(weak)}. ' if weak else '') + (f'Tall for its base: {say(slim)}.' if slim else ''), parts=len(ps), flagged=len(weak) + len(slim)),
        base_area=dict(alarm=bool(weak), why=say(weak)), height_to_width=dict(alarm=bool(slim), why=say(slim)),
        plate_height_to_width=dict(alarm=z / max(width(first), .1) > 1, why=f'{z:.0f} mm tall on a first layer {width(first):.0f} mm wide'),
        tall_soft_supports=dict(alarm='TPU' in used and tall > SUPPORT, why=f'supports {tall:.0f} mm tall' if tall else 'no supports'), detail=ps)
