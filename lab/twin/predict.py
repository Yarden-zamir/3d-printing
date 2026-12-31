# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "numba==0.63.1"]
# ///
"""Virtual Carl: say where a sliced print is at risk before it starts.

  node lab/slots.mjs uv run lab/twin/predict.py <file.gcode.3mf> [more files] --out <folder>
"""
import argparse, json, math, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import os
for k in ('OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'NUMBA_NUM_THREADS'): os.environ.setdefault(k, '2')
import numpy as np
import baselines as B, gcode as G, materials as M, simulate as S

VERSION = 'twin-3'
K = S.COLS
CLASSES = [(0.05, 'very weak'), (0.20, 'weak'), (0.45, 'some'), (0.75, 'clear'), (1.01, 'strong')]
SERIOUS = 0.25        # below this the answer for a file is "no serious risk"
SHOW = 0.10           # a smaller chance is not listed as a risk
WHO = {0: 'part', 1: 'support', 2: 'prime tower', 3: 'brim'}
CANNOT = ['Wet or old filament, a dirty or worn plate, a worn or partly blocked nozzle, and a tangled spool.',
          'Whether the loaded filament is the one in the file, and whether the plate is empty.',
          'Fit, strength and looks after the print: other checks own those.']


# What may raise an alarm: three facts that follow from the paths alone, or the stability rule and the model together.
# The rule alone also flags a plain standing wall. The model alone flagged a slender post that printed clean, because it rests on forces
# that nobody measured on this printer. One of them alone says where to look, never "at risk".
FACTS = {'starts in the air', 'nozzle runs into the print', 'head hits a finished object'}
# Real prints of Carl behind the chance: (failed, all), by the answer that this version gives. All six were known when the rule was chosen.
RECORD = dict(alarm=(1, 1), quiet=(0, 5))


def chance_from_record(alarm):
    """(failed + 1) / (all + 2) and its 95 % interval. With few prints it stays wide, and no answer is ever certain."""
    from scipy.stats import beta
    k, n = RECORD['alarm' if alarm else 'quiet']; lo, hi = beta.ppf([0.025, 0.975], k + 1, n - k + 1); return (k + 1) / (n + 2), [round(float(lo), 2), round(float(hi), 2)], dict(failed=k, prints=n, basis='outcomes known when the rule was chosen')


def label(p): return next(n for limit, n in CLASSES if p < limit)


def place(x, y):
    a = 'left' if x < 85 else 'right' if x > 171 else 'centre'; b = 'front' if y < 85 else 'back' if y > 171 else 'middle'
    return {'x': round(float(x), 1), 'y': round(float(y), 1), 'area': f'{b} {a}'}


def risks_of(P, R):
    n = R['nodes']; out = []; mass = R['mass']; total = max(mass.max(), 1e-6); all_mass = n[:, K['area']] @ np.ones(len(n))
    zs = np.array([l[1] for l in R['layers']]); h = float(np.median(P.block_h)); last_z = float(zs.max())
    def put(kind, p, sev, rows, x, y, why, lower, spread=2.0, probs=None, who=0, obj=-1, body=None, extra=None):
        lo, hi = probs if probs else (p, p)
        out.append(dict(mechanism=kind, p=float(p), p_low=float(lo), p_high=float(hi), severity=sev, first=int(rows[0]) + 1, last=int(rows[1]) + 1, z=[round(float(rows[2]), 2), round(float(rows[3]), 2)],
                        place=place(x, y), on=WHO.get(who, 'part'), object=P.objects.get(int(obj)) if obj >= 0 else None, object_id=int(obj) if obj >= 0 else None, evidence=why, lower=lower, body=body, **(extra or {})))
    F = M.SPREAD
    # A weak spot that lasts a few layers leaves a mark. One that lasts centimetres ends the print.
    reach = lambda rows: min(0.8, 0.1 + 0.1 * (rows[3] - rows[2]))
    order = np.argsort(n[:, K['r']], kind='stable'); m = n[order]; cut = np.flatnonzero(np.diff(m[:, K['r']])) + 1
    for q in np.split(m, cut):
        r = int(q[0, K['r']]); cls = int(np.bincount(q[:, K['cls']].astype(int)).argmax()); body_mass = float(q[:, K['mass']].max())
        obj = int(q[-1, K['obj']]); tool = int(np.bincount(q[:, K['tool']].astype(int)).argmax()); fam = R['fam'][tool]; mat = R['mats'][tool]; rise = float(q[:, K['rise']].max())
        def judged(col, limit, spreads, sel=None):
            v = q[:, K[col]] if sel is None else np.where(sel, q[:, K[col]], 0)
            i = int(v.argmax()); p = M.chance(v[i], limit, *spreads); band = q[[i]]
            if p >= SHOW:
                # Separate stretches of height are separate risks. The one that costs most speaks for the body.
                pv = np.array([M.chance(a, limit, *spreads) for a in v]); ids = np.flatnonzero(pv >= SHOW); best = -1
                for c in np.split(ids, np.flatnonzero(np.diff(q[ids, K['z']]) > 0.9) + 1):
                    k = c[pv[c].argmax()]; mine = c[pv[c] >= 0.6 * pv[k]]; cost = pv[k] * reach((0, 0, q[mine[0], K['z']], q[mine[-1], K['z']]))
                    if cost > best: best, i, band = cost, k, q[mine]
                p = pv[i]
            return p, q[i], v[i], (band[0, K['b']], band[-1, K['b']], band[0, K['z']], band[-1, K['z']]), (M.chance(v[i] / 2, limit, *spreads), M.chance(v[i] * 2, limit, *spreads))
        # 1. It comes off the plate, or tips off its support.
        for kind, name, spreads in ((0, 'comes off the plate', (F['bed'], F['force'])), (1, 'tips on its support', (F['iface'], F['force']))):
            sel = (q[:, K['kind']] == kind) & (q[:, K['rise']] > (0 if kind == 0 else 1.0))
            if not sel.any(): continue
            p, t, v, rows, pr = judged('tip', 1.0, spreads, sel)
            if p < SHOW: continue
            sev = 1.0 if t[K['mass']] > 0.4 or t[K['rise']] > 15 else 0.5 if t[K['mass']] > 0.05 else 0.2
            put(name, p, sev, rows, t[K['x']], t[K['y']],
                f"{fam}, {t[K['rise']]:.1f} mm tall when it still stands alone. A push of {t[K['force']]:.2f} N at the top reaches {v * 100:.0f} % of what the contact holds (it holds {t[K['cap']]:.0f} N·mm in its weakest direction).",
                ['Add a brim or widen the foot.', 'Join it to a neighbour lower down.', 'Print outer walls slower at this height.'] if kind == 0 else ['Let the support carry a larger area, or start this part on the plate.', 'Turn the part so that it stands on its own foot.'],
                probs=pr, who=cls, obj=obj, body=r)
        # 2. It sways away from the nozzle.
        p, t, v, rows, pr = judged('give', M.SWAY, (F['drag'], mat['sE'], F['sway']))
        if p >= SHOW:
            put('sways under the nozzle', p, reach(rows), rows, t[K['x']], t[K['y']],
                f"{fam}. The top gives {v:.2f} mm under a steady {t[K['drag']] * 1000:.0f} mN at {t[K['z']]:.1f} mm; a new line needs a target that stays within about {M.SWAY} mm. Section there: {t[K['area']]:.0f} mm².",
                ['Make it thicker, tie it to a stiffer body, or print it lying down.', 'Slow this height down.'] + (['Use a stiffer support type or more support walls.'] if cls == 1 else []),
                probs=pr, who=cls, obj=obj, body=r)
        # 3. It breaks at a narrow or badly bonded section.
        p, t, v, rows, pr = judged('neck', 1.0, (F['force'], F['y']))
        if p >= SHOW:
            seam = t[K['neck_pair']] < 0.99
            put('parts at a seam of two materials' if seam else 'breaks at a narrow section', p, reach((0, 0, t[K['neck_z']], rows[3])), rows, t[K['x']], t[K['y']],
                f"{fam}. Section at {t[K['neck_z']]:.1f} mm carries {t[K['z']] - t[K['neck_z']]:.1f} mm of print above it and reaches {v * 100:.0f} % of its strength." + (f" The two materials bond at about {t[K['neck_pair']] * 100:.0f} %." if seam else ''),
                ['Thicken or fillet that section.'] + (['Interlock the two materials, or keep one material through this height.'] if seam else []), probs=pr, who=cls, obj=obj, body=r)
        # 4. Small tops that never cool.
        sel = (q[:, K['cls']] != 2) & (q[:, K['z']] > 3)
        if sel.any():
            p, t, v, rows, pr = judged('hot', 60.0, (0.45,), sel)
            if p >= SHOW and v > 0:
                put('stays soft', p, 0.25, rows, t[K['x']], t[K['y']], f"{fam}. The top stays about {v:.0f} °C above its softening point with {t[K['secs']]:.0f} s for a layer and {t[K['area']]:.0f} mm² of section.", ['Print more copies at once or raise the minimum layer time.'], probs=(p * 0.5, min(1, p * 1.6)), who=cls, obj=obj, body=r)
        # 5. Lift from shrinkage. A rule of thumb.
        s = R['plate'][r]
        if s is not None and cls == 0 and rise > 1.5:
            length = float((s[6:14] + s[14:22]).max()); shrink = {'PLA': 0.25, 'PETG': 0.22, 'TPU': 0.05, 'ABS': 0.8, 'PA': 0.9, 'PC': 0.8}.get(fam, 0.3)
            v = shrink * length * min(1, rise / 8); p = M.chance(v, 90, 0.55)
            if p >= SHOW: put('corners lift', p, 0.6, (0, min(40, len(zs) - 1), zs[0], zs[min(40, len(zs) - 1)]), s[1] / s[0], s[2] / s[0], f'{fam}, {length:.0f} mm long on the plate. Rule of thumb from length and shrinkage; it does not solve the stress.', ['Add a brim, round the corners, keep the door closed.'], probs=(p / 2, min(1, 1.7 * p)), who=cls, obj=obj, body=r)
    # 6. Sections that start in the air.
    seen = {}
    final = R['final']; when = {int(a[K['g']]): a for a in n}
    span = {}
    for a in n[n[:, K['kind']] == 2]: s = span.setdefault(int(a[K['r']]), [a[K['z']], a[K['z']], 0]); s[1] = max(s[1], a[K['z']]); s[2] = max(s[2], a[K['mass']])
    for g, b, z, area, x, y, cls, obj, length, tool in R['air']:
        rr = int(when[g][K['r']]); s = span.get(rr, [z, z, 0]); rise = s[1] - s[0] + h
        if length < 2.0 or area < 0.8: continue
        sev = 1.0 if rise > 3 and s[2] > 0.1 else 0.6 if rise > 1.2 or area > 25 else 0.25
        p = 0.95 if area > 3 else 0.7
        put('starts in the air', p, sev, (b, b + max(0, round((s[1] - s[0]) / h)), z, s[1]), x, y, f'{area:.1f} mm² is laid with nothing within 0.36 mm below, and stays on its own for {rise:.1f} mm of height.', ['Support this spot, or turn the part.'], probs=(p * 0.7, min(1, p * 1.1)), who=int(cls), obj=int(obj), body=rr)
    # 7. Long bridges and strands with one loose end.
    lone, bridge = {}, {}
    for b, L, ends, x, y, feat, tool, z in R['free']:
        cls = int(G.CLASS[int(feat)]); mat = R['mats'][int(tool)]
        d, limit, sp = (bridge, mat['bridge'], 0.35) if ends == 0 else (lone, 4.0, 0.6)
        p = M.chance(L, limit, sp)
        if p < SHOW: continue
        key = (cls, int(x // 25), int(y // 25), int(z // 4)); d.setdefault(key, []).append((p, L, b, z, x, y, tool))
    for d, name in ((bridge, 'long bridge sags'), (lone, 'loose strand in the open')):
        for (cls, *_), v in d.items():
            v.sort(reverse=True); p, L, b, z, x, y, tool = v[0]; tot = sum(a[1] for a in v)
            if tot < 6: continue
            sev = min(0.6, 0.15 + max(tot / 400, (L - 10) / 150)) * (1 if cls != 1 else 0.4)
            put(name, p, sev, (min(a[2] for a in v), max(a[2] for a in v), min(a[3] for a in v), max(a[3] for a in v)), x, y, f"{len(v)} lines, {tot:.0f} mm together, the longest {L:.1f} mm " + (f"between two supports ({R['fam'][int(tool)]} spans about {R['mats'][int(tool)]['bridge']} mm)." if name.startswith('long') else 'with a free end.'), ['Support this area or turn the part.'], probs=(p * 0.6, min(1, p * 1.3)), who=cls)
    # 8. The nozzle meets raised material.
    groups = {}
    for b, over, x, y, solid, own, count in R['hits']:
        p = M.chance(over, 0.45, 0.6)
        if p >= SHOW: groups.setdefault((int(x // 20), int(y // 20), int(b // 40), solid > 0.1), []).append((p, over, b, x, y, own))
    for key, v in groups.items():
        v.sort(reverse=True); p, over, b, x, y, own = v[0]; solid = key[3]; a = when.get(own)
        z = [zs[min(np.searchsorted([l[0] for l in R['layers']], c[2]), len(zs) - 1)] for c in v]
        put('nozzle runs into the print' if solid else 'nozzle scrapes a curled edge', p, 0.9 if solid else 0.3, (min(c[2] for c in v), max(c[2] for c in v), min(z), max(z)), x, y,
            f"{len(v)} travel moves cross material that stands up to {over:.2f} mm above the nozzle tip." + ('' if solid else ' The curl is estimated from the overhang, not measured.'), ['Raise the travel lift, avoid crossing walls, or support the overhang.'], probs=(p * 0.4, min(1, p * 1.6)), who=int(a[K['cls']]) if a is not None else 0, obj=int(a[K['obj']]) if a is not None else -1)
    # 9. One object after another: the head must clear the finished ones.
    if str(P.settings.get('print_sequence', '')) == 'by object':
        radius = G.setting(P.settings, 'extruder_clearance_max_radius', 0, 72) or 72; rod = G.setting(P.settings, 'extruder_clearance_height_to_rod', 0, 32.5) or 32.5
        tops = {}
        for o in np.unique(P.ext_i[:, 3]):
            m_ = P.ext_i[:, 3] == o
            if o >= 0 and m_.any(): e = P.ext[m_]; tops[int(o)] = (e[:, 3].min(), e[:, 4].min(), e[:, 3].max(), e[:, 4].max(), e[:, 5].max(), P.ext_i[m_, 0].min(), P.ext_i[m_, 0].max())
        for a, A in tops.items():
            for b, B in tops.items():
                if A[6] < B[5]:
                    gap = math.hypot(max(0, A[0] - B[2], B[0] - A[2]), max(0, A[1] - B[3], B[1] - A[3])); gy = max(0, A[1] - B[3], B[1] - A[3])
                    if (gap < radius / 2 and A[4] > 4.2) or (gy < 36.5 and A[4] > rod): put('head hits a finished object', 0.9, 1.0, (B[5], B[6], 0.2, B[4]), (B[0] + B[2]) / 2, (B[1] + B[3]) / 2, f'A finished object of {A[4]:.0f} mm stands {gap:.0f} mm away.', ['Move the objects apart or print by layer.'], probs=(0.6, 1.0), obj=b)
    return out


def merge(risks):
    """Many like bodies become one line, with a count. The strongest speaks for them."""
    groups = {}
    for r in risks: groups.setdefault((r['mechanism'], r['on'], r['object_id'], round(r['p'] * r['severity'] * 2.5)), []).append(r)
    out = []
    for v in groups.values():
        v.sort(key=lambda r: -r['p'] * r['severity']); a = dict(v[0]); a['places'] = [x['place'] | {'z': x['z'], 'layers': [x['first'], x['last']], 'p': round(x['p'], 2)} for x in v[:12]]; a['count'] = len(v); out.append(a)
    for a in out:
        a['risk'] = round(a['p'] * a['severity'], 3); a['class'] = label(a['p']); a['effect'] = 'print lost' if a['severity'] >= 0.75 else 'visible damage' if a['severity'] >= 0.45 else 'cosmetic'
    return sorted(out, key=lambda r: -r['risk'])


def overall(risks, key='p', base=0.02):
    best = {}
    for r in risks:
        if r['severity'] >= 0.45: best[r['mechanism']] = max(best.get(r['mechanism'], 0), r[key] * r['severity'])
    v = sorted(best.values(), reverse=True)
    v.append(base); v.sort(reverse=True)
    rest = 1 - math.prod(1 - x for x in v[1:]); return min(0.98, v[0] + (1 - v[0]) * 0.3 * rest)


def predict(path, plate=None, quiet=False):
    t = time.time(); P = G.read(path, plate)
    R = S.run(P, None if quiet else lambda b, n: print(f'  {P.name}: block {b}/{n}', file=sys.stderr))
    risks = merge(risks_of(P, R)); changes = sum(e['kind'] == 'change' for e in P.events)
    # Any print can fail for reasons outside the file. An assumption: 1 %, plus 0.3 % per hour and 0.02 % per filament change.
    base = min(0.15, 0.01 + 0.003 * (P.header['estimate_s'] or 0) / 3600 + 0.0002 * changes); p = overall(risks, base=base); model_range = [round(overall(risks, 'p_low', base / 2), 3), round(overall(risks, 'p_high', base * 2), 3)]; serious = [r for r in risks if r['risk'] >= SERIOUS]
    # The numbers of the model are scores, not chances: they were right once and wrong once. `p` stays empty in what we publish.
    for r in risks:
        r.update(model_p=round(r['p'], 3), model_range=[round(r['p_low'], 3), round(r['p_high'], 3)], p=None, p_low=None, p_high=None)
        for q in r['places']: q['model_p'] = q.pop('p')
    simple = B.rules(P, R['fam']); hard = [r for r in serious if r['mechanism'] in FACTS]; tall = simple['stability']['alarm']; alarm = bool(hard) or (tall and bool(serious)); p_real, span, basis = chance_from_record(alarm)
    say = lambda r: f"{r['on']} {r['mechanism']}, layers {r['first']}–{r['last']}"; why = ([simple['stability']['why'].strip()] if tall and alarm else []) + [say(r) for r in (serious if tall else hard)]
    n = R['nodes']
    cannot = list(CANNOT) + ['Whether a listed place really fails: the push of the nozzle and the hold on the plate are not measured on this printer.']
    if changes: cannot.append(f'{changes} filament changes: a jam or a failed cut is possible at each one, and the file does not show how likely.')
    for t_ in sorted(set(int(t) for t in np.unique(P.ext_i[:, 2]))):
        m = R['mats'][t_]
        if m['known']: cannot.append(f"{m['profile']}: its stiffness across the layers lies between {m['E_range'][0]} and {m['E_range'][1]} MPa. Nobody measured the filament of Carl.")
        else: cannot.append(f"{m['profile']}: no data sheet values for this exact profile. Its stiffness is taken as {m['E']} MPa for {R['fam'][t_]}, good to about a factor of {math.exp(m['sE']):.1f}.")
    if R['frame_lost']: cannot.append(f"{R['frame_lost']} contacts reach a section that was already closed; the give of those spots may be too high.")
    return dict(schema='virtual-carl/1', predictor=VERSION, file=P.name, sha=P.sha, verdict='at risk' if alarm else 'no serious risk', why=why, look=([simple['stability']['why'].strip()] if tall and not alarm else []) + ([] if tall and alarm else [say(r) for r in serious if r not in hard]), p_fail=round(p_real, 2), p_range=span, p_basis=basis,
                model_score=round(p, 3), model_range=model_range, rules=simple, risks=risks, cannot_tell=cannot, base_rate=round(base, 3),
                facts=dict(slicer=P.header.get('slicer'), layers=len(R['layers']), height=round(float(max(l[1] for l in R['layers'])), 2), hours=round((P.header['estimate_s'] or 0) / 3600, 2), materials=sorted(set(R['fam'][int(t)] for t in np.unique(P.ext_i[:, 2]))), changes=changes,
                           pauses=[e['block'] + 1 for e in P.events if e['kind'] == 'pause'], temperature_steps=[e for e in P.events if e['kind'] in ('nozzle', 'bed')][:20], shortest_layer_s=round(float(min(l[2] for l in R['layers'])), 1),
                           bodies=int(len(np.unique(n[:, K['r']]))), notes=P.notes), seconds=round(time.time() - t, 1)), P, R


def markdown(results):
    L = ['# Virtual Carl', '', '| # | File | Answer | Why | Failed before with this answer | Model score |', '|---|---|---|---|---|---|']
    for i, r in enumerate(results, 1):
        L.append(f"| {i} | {r['file']} | {r['verdict']} | {'; '.join(r['why']) or '–'} | {r['p_basis']['failed']} of {r['p_basis']['prints']} | {r['model_score']:.2f} |")
    L += ['', 'The model score sorts files and places. It is not a chance.']
    for r in results:
        L += ['', f"## {r['file']}", '', f"{r['facts']['height']} mm, {r['facts']['layers']} layers, {', '.join(r['facts']['materials'])}, {r['facts']['changes']} changes, {r['facts']['hours']} h. Computed in {r['seconds']} s.", '']
        L.append('Places to look at first: ' + '; '.join(r['look']) + '.' if r['look'] else 'No place stands out.')
        for i, a in enumerate(r['risks'][:12], 1):
            L.append(f"{i}. **{a['on']} {a['mechanism']}** ({a['class']} sign, {a['effect']}). Layers {a['first']}–{a['last']}, {a['z'][0]}–{a['z'][1]} mm, {a['place']['area']} ({a['place']['x']}, {a['place']['y']})" + (f", {a['object']}" if a['object'] else '') + (f", {a['count']} places" if a['count'] > 1 else '') + f". {a['evidence']} Lower it: {' '.join(a['lower'])}")
        L += ['', 'Cannot tell: ' + ' '.join(r['cannot_tell'])]
    return '\n'.join(L) + '\n'


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser(); ap.add_argument('files', nargs='+'); ap.add_argument('--out'); ap.add_argument('--plate', type=int); ap.add_argument('--quiet', action='store_true')
    a = ap.parse_args(); res = []
    for f in a.files:
        r, P, R = predict(f, a.plate, a.quiet); res.append(r)
        if a.out:
            import overlay
            Path(a.out).mkdir(parents=True, exist_ok=True); stem = Path(a.out) / P.name.replace('.gcode', '').replace('.3mf', '')
            Path(f'{stem}.twin.json').write_text(json.dumps(r, indent=1, default=float), encoding='utf8'); overlay.write(P, R, r, f'{stem}.overlay')
    res.sort(key=lambda r: (r['verdict'] != 'at risk', -r['model_score']))
    if a.out: (Path(a.out) / 'report.md').write_text(markdown(res), encoding='utf8'); (Path(a.out) / 'ranking.json').write_text(json.dumps([{k: r[k] for k in ('file', 'sha', 'verdict', 'why', 'look', 'p_fail', 'p_range', 'p_basis', 'model_score', 'model_range')} for r in res], indent=1), encoding='utf8')
    print(markdown(res))
