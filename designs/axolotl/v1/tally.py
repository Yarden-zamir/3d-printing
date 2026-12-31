"""Read the slices and write out/candidates.json. python tally.py"""
import re, json, sys
from pathlib import Path
O = Path(__file__).resolve().parent / 'out'; R = {}
for d in sorted((O / 'slices').iterdir()):
    r = json.loads((d / 'result.json').read_text())['sliced_plates'][0]; g = (d / 'plate_1.gcode').read_text(encoding='utf8', errors='ignore').split('CONFIG_BLOCK_END')[-1]
    toy, tot = [sum(f[k] for f in r['filaments']) for k in ('main_used_g', 'total_used_g')]
    R[d.name] = dict(toy=round(toy, 1), waste=round(tot - toy, 1), per_filament=[round(f['total_used_g'], 1) for f in r['filaments']], changes=len(re.findall(r'^M620 S\d+A', g, re.M)), h=round(r['total_predication'] / 3600, 2), hottest=max(map(int, re.findall(r'^M(?:10[49]|620\.10)\b.*?[ST](\d{3})\b', g, re.M)), default=None), warning=r.get('warning_message') or 'none')
b, r = R['black'], R['red']; R['parts'] = dict(toy=round(b['toy'] + r['toy'], 1), waste=0., changes=0, h=round(b['h'] + r['h'], 2))
(O / 'candidates.json').write_text(json.dumps(R, indent=1)); [print(k, v) for k, v in R.items()]
