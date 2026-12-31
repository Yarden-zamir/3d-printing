"""Run the predictor over the synthetic corpus, two at a time, so that other agents keep two slots, and compare with what was planted.

  uv run lab/twin/evaluate.py <folder> [name-prefix…]"""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[1]


def main(folder, *only):
    folder = Path(folder).resolve(); expected = json.loads((folder / 'expected.json').read_text()); out = folder / 'twin'
    names = [n for n in expected if (folder / f'{n}.gcode.3mf').exists() and (not only or n.startswith(tuple(only)))]
    def one(part): return subprocess.run(['node', str(ROOT / 'lab/slots.mjs'), 'uv', 'run', str(HERE / 'predict.py'), '--quiet', '--out', str(out), *[str(folder / f'{n}.gcode.3mf') for n in part]], capture_output=True, text=True, encoding='utf8')
    with ThreadPoolExecutor(2) as ex:
        for r in ex.map(one, [p for p in (names[i::2] for i in range(2)) if p]):
            if r.returncode: print(r.stderr[-1500:])
    right = wrong = alarm = labelled = 0
    for n in names:
        f = out / f'{n}.twin.json'
        if not f.exists(): print(f'{n:18} no result'); continue
        r = json.loads(f.read_text(encoding='utf8')); want = expected[n]['prints']; quiet = r['verdict'] == 'no serious risk'; good = quiet and not r['look']; alarm += want is not None and want == quiet; labelled += want is not None; mark = '?' if want is None else 'ok' if want == good else 'WRONG'
        right += mark == 'ok'; wrong += mark == 'WRONG'
        print(f"{n:18} {mark:5} {r['verdict']:15} model={r['model_score']:.2f} {r['model_range']} {r['seconds']:5.1f}s planted={expected[n]['planted'] or '-'}")
        for a in r['risks'][:3]: print(f"      {a['risk']:.2f} p={a['model_p']:.2f} {a['on']} {a['mechanism']} L{a['first']}-{a['last']} z{a['z']} n={a['count']} | {a['evidence'][:150]}")
    print(f'Alarm or place to look: {right} as expected, {wrong} not. Alarm alone: {alarm} of {labelled} as expected.')


if __name__ == '__main__': main(*sys.argv[1:])
