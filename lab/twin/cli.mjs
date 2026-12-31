#!/usr/bin/env node
// Advice before a print, and what became of it. Prints JSON. It never blocks a print and never talks to the printer.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { withSlot } from '../slots.mjs';
import { openStore } from '../store.mjs';
import { FACTS, record, state } from './record.mjs';
import { advise as stability } from './topple.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url)), PARTS = ['baselines', 'deposit', 'frame', 'gcode', 'materials', 'predict', 'simulate'];
export const code = () => { const h = createHash('sha256'); for (const p of PARTS) h.update(readFileSync(join(HERE, `${p}.py`), 'utf8').replaceAll('\r\n', '\n')); for (const [id, m] of Object.entries(JSON.parse(readFileSync(join(HERE, '../verify/materials.json'), 'utf8')).materials)) h.update(JSON.stringify([id, m.names, m.filament_ids, m.use?.modulus_z_mpa, m.use?.strength_z_mpa])); return h.digest('hex').slice(0, 16); };

export function run(store, slice) {
  const s = store.get('SELECT * FROM slices WHERE id=?', slice);
  if (!s) throw Error(`Unknown slice: ${slice}`);
  const dir = mkdtempSync(join(tmpdir(), 'twin-'));
  try {
    const file = join(dir, `${slice}.gcode.3mf`), threads = Object.fromEntries(['OMP', 'OPENBLAS', 'NUMBA'].map(k => [`${k}_NUM_THREADS`, '4']));
    copyFileSync(store.pathOf(s.file), file);
    const r = spawnSync('uv', ['run', join(HERE, 'predict.py'), file, '--quiet', '--out', dir, ...(s.settings.plate ? ['--plate', String(s.settings.plate)] : [])], { encoding: 'utf8', env: { ...process.env, ...threads } });
    if (r.status !== 0) throw Error(`The predictor failed: ${(r.stderr || r.error?.message || '').trim().split('\n').at(-1)}`);
    return { report: readFileSync(join(dir, `${slice}.twin.json`), 'utf8'), overlay: readFileSync(join(dir, `${slice}.overlay.json`)) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
export function advise(store, slice, { predict = run, version = code() } = {}) {
  const s = store.get('SELECT file FROM slices WHERE id=?', slice), known = s && store.get('SELECT * FROM predictions WHERE slice=? AND file=? AND code=?', slice, s.file, version);
  if (known) return brief(store, { ...known, added: false });
  const { report, overlay } = predict(store, slice), row = store.predict(slice, { predictor: JSON.parse(report).predictor, code: version, report });
  // The workbench reads the newest of these by its format name. The row above, not the file, holds the time.
  if (row.added) { const name = `virtual-carl-${row.predictor}-${version.slice(0, 8)}`; store.attach(slice, 'report', Buffer.from(report), { name: `${name}.json` }); if (overlay) store.attach(slice, 'report', overlay, { name: `${name}-overlay.json` }); }
  return brief(store, row);
}
// topple is a second opinion beside the prediction. Neither may hide or stop the other.
export function both(store, slice, options) {
  let topple;
  try { topple = stability(store, slice); } catch (e) { topple = { tool: 'topple', answer: 'unknown', reason: e.message, advice_only: true }; }
  try { return { ...advise(store, slice, options), topple }; } catch (e) { return { slice, error: e.message, topple }; }
}
function brief(store, row) {
  const r = JSON.parse(readFileSync(store.pathOf(row.report), 'utf8'));
  return { slice: row.slice, file: row.file, predictor: row.predictor, code: row.code, predicted_at: row.at, new: row.added, verdict: r.verdict, why: r.why ?? [], look: r.look ?? [], chance: { value: r.p_fail, range: r.p_range, basis: r.p_basis ?? null }, cannot_tell: r.cannot_tell, advice_only: true };
}
const HELP = {
  'advise <slice>': 'predict and store the answer with its time, with the warnings of topple beside it. A repeat returns the first answer of this code.', 'advise new': 'every slice without an answer from this code',
  'outcome <job> <finished|incident|failed> --note <text> [--layer n] --source <who>': 'what really happened', record: 'predictions beside results, with the sample size',
  'fact <name> <value> --source <who>': `one of ${FACTS.join(', ')}`, state: 'what is known about plate, nozzle and filament',
};
async function main(store) {
  const { values: v, positionals: [verb, a, b] } = parseArgs({ allowPositionals: true, options: { note: { type: 'string' }, layer: { type: 'string' }, source: { type: 'string' } } });
  if (verb === 'advise' && a === 'new') {
    const version = code(), out = [];
    for (const { id } of store.all('SELECT id FROM slices s WHERE NOT EXISTS (SELECT 1 FROM predictions p WHERE p.slice=s.id AND p.file=s.file AND p.code=?) ORDER BY created_at DESC', version)) {
      try { out.push(await withSlot(() => both(store, id, { version }))); } catch (e) { out.push({ slice: id, error: e.message }); }
    }
    return out;
  }
  if (verb === 'advise' && a) { const r = await withSlot(() => both(store, a)); if (r.error) process.exitCode = 1; return r; }
  if (verb === 'record') return record(store);
  if (verb === 'state') return state(store);
  if (verb === 'outcome' && a) {
    if (!['finished', 'incident', 'failed'].includes(b) || !v.note || !v.source) throw Error('Give finished, incident or failed, with --note and --source.');
    if (!store.get('SELECT id FROM jobs WHERE id=?', a)) throw Error(`Unknown job: ${a}`);
    if (v.layer !== undefined && !(Number.isInteger(+v.layer) && +v.layer > 0)) throw Error('A layer is a whole number from 1.');
    return { added: store.event({ job: a, kind: 'twin-outcome', severity: b === 'failed' ? 'error' : b === 'incident' ? 'warning' : 'info', message: v.note, source: v.source, data: { result: b, layer: v.layer ? +v.layer : null } }), record: record(store).note };
  }
  if (verb === 'fact' && FACTS.includes(a) && b && v.source) return { added: store.event({ kind: 'carl-fact', message: `${a}: ${b}`, source: v.source, data: { what: a, value: b } }) };
  return { usage: 'node lab/twin/cli.mjs <command>', commands: HELP };
}
if (import.meta.main) {
  let store;
  try { store = openStore(); console.log(JSON.stringify(await main(store), null, 2)); }
  catch (e) { console.log(JSON.stringify({ error: e.message })); process.exitCode = 1; }
  finally { store?.close(); }
}
