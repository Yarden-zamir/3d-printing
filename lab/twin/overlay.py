"""Compact data for lab/web: toolpath by feature, and risk by layer and place.

<name>.overlay.json holds the index; <name>.overlay.bin holds little-endian records of 6 uint16 and 2 uint8, 14 bytes each:
x0, y0, x1, y1 in 0.01 mm, z in 0.01 mm, width in 0.001 mm, feature, tool. `layers` gives the first record of each layer."""
import json
import numpy as np
import gcode as G, simulate as S
REC = np.dtype([('x0', '<u2'), ('y0', '<u2'), ('x1', '<u2'), ('y1', '<u2'), ('z', '<u2'), ('w', '<u2'), ('feature', 'u1'), ('tool', 'u1')])


def write(P, R, result, stem):
    o = np.argsort(P.ext_i[:, 0], kind='stable'); e, i = P.ext[o], P.ext_i[o]; a = np.zeros(len(e), REC); c = lambda v, k: np.clip(np.round(v * k), 0, 65535)
    for n, col in (('x0', 0), ('y0', 1), ('x1', 3), ('y1', 4), ('z', 5)): a[n] = c(e[:, col], 100)
    a['w'] = c(e[:, 6], 1000); a['feature'] = i[:, 1]; a['tool'] = i[:, 2]; a.tofile(stem + '.bin')
    K = S.COLS; n = R['nodes']; rows = []
    # Per layer: the highest chance of each kind, so the page can draw a strip beside the layer slider.
    top = {}
    for r in result['risks']:
        for p in r['places']:
            for b in range(p['layers'][0], p['layers'][1] + 1): top[b] = max(top.get(b, 0), round(p['model_p'] * r['severity'], 2))
    give = np.zeros(len(P.block_z)); np.maximum.at(give, n[:, K['b']].astype(int), n[:, K['give']])
    json.dump({'schema': 'virtual-carl-overlay/1', 'sha': P.sha, 'features': G.FEATURES, 'record': 'x0 y0 x1 y1 z w: uint16; feature tool: uint8', 'count': len(a),
               'layers': [{'layer': b + 1, 'z': round(float(z), 2), 'first': int(k), 'risk': top.get(b + 1, 0), 'give_mm': round(float(g), 3)} for b, (z, k, g) in enumerate(zip(P.block_z, np.searchsorted(i[:, 0], np.arange(len(P.block_z))), give))],
               'risks': [{k: r[k] for k in ('mechanism', 'on', 'class', 'model_p', 'risk', 'effect', 'first', 'last', 'z', 'places', 'object')} for r in result['risks']]}, open(stem + '.json', 'w'), separators=(',', ':'), default=float)
