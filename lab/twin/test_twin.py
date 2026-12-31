# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "numba==0.63.1"]
# ///
"""Tests on tiny hand-made G-code. Each check must stay quiet on a sound part and speak on the same part after we break it."""
import math, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import frame, predict as T

FIL = math.pi * 1.75 ** 2 / 4


def solid(x, y, sx, sy, z, h=0.2, w=0.42, feature='Outer wall'):
    """One filled rectangle from closed loops, inside to outside."""
    out = [f'; FEATURE: {feature}']; n = max(1, round(min(sx, sy) / 2 / 0.38))
    for k in reversed(range(n)):
        d = w / 2 + k * 0.38; a, b, c, e = x - sx / 2 + d, y - sy / 2 + d, x + sx / 2 - d, y + sy / 2 - d
        if c <= a or e <= b: continue
        pts = [(a, b), (c, b), (c, e), (a, e), (a, b)]; out.append(f'G1 X{a:.3f} Y{b:.3f} F30000')
        for p, q in zip(pts, pts[1:]): out.append(f'G1 X{q[0]:.3f} Y{q[1]:.3f} E{math.dist(p, q) * h * (w - h * (1 - math.pi / 4)) / FIL:.5f} F3000')
    return out


def gcode(layers, kind='PLA', extra=''):
    g = ['; HEADER_BLOCK_START', '; HEADER_BLOCK_END', 'M83', 'G90']
    for i, shapes in enumerate(layers):
        z = 0.2 * (i + 1); g += ['; CHANGE_LAYER', f'; Z_HEIGHT: {z:.2f}', '; LAYER_HEIGHT: 0.2', f'G1 Z{z + 0.4:.2f}']
        for s in shapes:
            if isinstance(s, str): g.append(s); continue
            g += [f'G1 X{s[0]} Y{s[1]} Z{z + 0.4:.2f} F30000', f'G1 Z{z:.2f}'] + solid(*s[:4], z, feature=s[4] if len(s) > 4 else 'Outer wall') + [f'G1 Z{z + 0.4:.2f}']
    return '\n'.join(g + ['; EXECUTABLE_BLOCK_END', '; CONFIG_BLOCK_START', f'; filament_type = {kind}', '; nozzle_temperature = 220,240', extra, '; CONFIG_BLOCK_END']) + '\n'


def judge(text):
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / 'synthetic.gcode'; p.write_text(text); r, P, R = T.predict(p, quiet=True); return r, P, R


def found(r, name, limit=T.SERIOUS): return any(a['mechanism'] == name and a['risk'] >= limit for a in r['risks'])


def test_beam():
    f = frame.Frame(); a, h, prev = 5.0, 0.2, frame.GROUND
    for i in range(400):
        I = a ** 4 / 12; c = f.step({i: (0, 0, (i + 1) * h)}, [(i, prev, 0, 0, (i + .5) * h, frame.spring(a * a, 0, 0, I, I, 0, h, 2000))], {i - 1} if i else set()); prev = i
    exact = 80 ** 3 / 3 / 2000 / I + 80 / (0.83 * 0.38 * 2000 * a * a); assert abs(c[399][0, 0] / exact - 1) < 0.05


def test_mass_and_sound_block():
    r, P, R = judge(gcode([[(128, 128, 15, 15)]] * 100)); assert r['verdict'] == 'no serious risk', r['risks']
    assert abs(R['mass'].max() / (15 * 15 * 20 * 1.25e-3) - 1) < 0.08


def test_thin_column(): r, *_ = judge(gcode([[(128, 128, 2.6, 2.6)]] * 400)); assert r['verdict'] == 'at risk' and found(r, 'sways under the nozzle') and found(r, 'comes off the plate')


def test_stiffness_of_the_material():
    # Same family, other filament: the exact profile decides, never the word TPU.
    import materials as M
    M.BOOK['soft'] = dict(names=['synthetic soft tpu'], use=dict(modulus_z_mpa=[8, 10, 12], strength_z_mpa=[5, 6, 7])); part = [[(128, 128, 9, 9)]] * 350
    give = lambda name, kind='TPU': found(judge(gcode(part, kind, f'; filament_settings_id = "{name} @BBL P2S"'))[0], 'sways under the nozzle')
    assert not give('x', 'PETG'); assert not give('Bambu TPU for AMS'); assert give('Synthetic soft TPU')


def test_one_warning_sign_alone_is_no_alarm():
    # A standing wall breaks the stability rule. The model finds nothing, so it is only a place to look.
    r = judge(gcode([[(128, 128, 60, 4)]] * 200))[0]; assert r['rules']['stability']['alarm'] and r['verdict'] == 'no serious risk' and r['look']


def test_no_answer_is_certain():
    r = judge(gcode([[(128, 128, 3, 3)]] * 400))[0]; assert 0.1 < r['p_fail'] < 0.9 and r['p_range'][1] - r['p_range'][0] > 0.3 and all(a['p'] is None for a in r['risks'])


def test_exact_filament_before_family():
    import materials as M
    t = M.filament('Bambu TPU for AMS @BBL P2S', 'TPU-AMS', 'GFU02'); assert t['known'] and t['E_range'] == [131, 600] and 131 < t['E'] < 600
    assert M.filament('My own profile', 'TPU-AMS', 'GFU02')['known']; u = M.filament('Generic TPU @BBL P2S', 'TPU'); assert not u['known'] and u['sE'] > 1


def test_bench_plate_reads_back_what_we_put_in():
    import bench_plate as B
    tip = lambda E, g, f: g * B.G * f['free'] ** 3 / (3 * E * f['width'] * f['thickness'] ** 3 / 12); high = lambda E, t, push: (0.3 * 3 * E * t ** 4 / 12 / push) ** (1 / 3)
    d = dict(filament='red-tpu', strips=[dict(piece='flat-1', grams=20, tip_mm=tip(700, 20, B.FLAT)), dict(piece='upright-1', grams=100, tip_mm=tip(300, 100, B.UPRIGHT))], posts=[dict(post=t, first_bad_mm=high(300, t, 0.02)) for t in B.POSTS])
    r = B.read(d); assert r['along_layers']['mpa'] == 700 and r['across_layers']['mpa'] == 300 and r['push_mn'] == dict(low=20.0, high=20.0) and not r['notes']
    d['posts'][0]['first_bad_mm'] *= 0.5; assert any('disagree' in n for n in B.read(d)['notes'])
    clean = B.read(dict(filament='red-tpu', strips=d['strips'], posts=[dict(post=3.2)])); assert clean['push_mn']['low'] is None and clean['push_mn']['high'] > 0


def test_removed_support():
    foot, leg = (120, 128, 12, 12), (150, 128, 12, 12)
    good = [[foot, (150, 128, 13, 13, 'Support')]] * 40 + [[foot, leg]] * 40 + [[(135, 128, 42, 12)]] * 10
    bad = [[s for s in l if len(s) == 4] for l in good]
    assert not found(judge(gcode(good))[0], 'starts in the air')
    r = judge(gcode(bad))[0]; assert found(r, 'starts in the air') and r['risks'][0]['first'] == 41, r['risks'][0]


def test_seam_of_two_materials():
    # A thin column: at 4 mm square even an 8 % bond would hold the push of the nozzle.
    part = lambda second: [[(128, 128, 2.4, 2.4)]] * 20 + [[second, (128, 128, 2.4, 2.4)]] + [[(128, 128, 2.4, 2.4)]] * 250
    same, other = judge(gcode(part('T1'), 'PLA;PLA'))[0], judge(gcode(part('T1'), 'PLA;PETG'))[0]
    assert not found(same, 'parts at a seam of two materials', 0) and found(other, 'parts at a seam of two materials')


def test_travel_through_the_print():
    tall, low = (100, 128, 15, 15), (150, 128, 15, 15)
    layers = [[tall]] * 60 + [['G1 X80 Y128 F30000', 'G1 Z6 F3000', 'G1 X120 Y128 F30000', low]]
    assert found(judge(gcode(layers))[0], 'nozzle runs into the print'); assert not found(judge(gcode([[tall, low]] * 60))[0], 'nozzle runs into the print', 0)


if __name__ == '__main__':
    bad = 0
    for n, f in list(globals().items()):
        if n.startswith('test_'):
            try: f(); print('ok  ', n)
            except AssertionError as e: bad += 1; print('FAIL', n, str(e)[:400])
    sys.exit(bool(bad))
