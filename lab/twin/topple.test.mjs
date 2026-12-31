// No test here needs topple. A small script plays the executable.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { openStore } from '../store.mjs';
import { ofJob, twin } from '../web/foresight.mjs';
import { project } from '../web/public.mjs';
import { home, zip } from '../web/tests/fixture.mjs';
import { both } from './cli.mjs';
import { advice, advise, locate } from './topple.mjs';

// The page code only needs a document to listen on.
globalThis.document ??= { addEventListener() {} };
const { stability } = await import('../web/client/foresight.js');

const LEAK = 'thin support bends', FIND = { level: 'fail', check: 'sway', body: 'support1', value: 0.26, limit: 0.2, layer: 7, say: LEAK };
const good = { file: 'C:/private/a', verdict: 'fail', layers: 9, minutes: 3, findings: [FIND], bodies: [{ id: 'support1', sway: 0.26 }] }, calm = { ...good, verdict: 'pass', findings: [] };
function lab(t, { layers = 9, plates = [1], settings = {} } = {}) {
  const dir = home(), s = openStore(join(dir, 'a store')); t.after(() => { s.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const file = s.keep(zip(plates.map(n => [`Metadata/plate_${n}.gcode`, `; plate ${n}`]))).sha; s.put('slices', { id: 'slice-a', label: 'A', file, layers, settings });
  // The fake writes down how it was called, says `out` and stops with `code`.
  const fake = (out, code = 0, { err = '', id = 'a'.repeat(64) } = {}) => {
    const js = join(dir, 'fake topple.mjs'), log = join(dir, 'calls'); writeFileSync(log, '');
    writeFileSync(js, `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n'); process.stderr.write(${JSON.stringify(err)}); process.stdout.write(${JSON.stringify(typeof out === 'string' ? out : JSON.stringify(out))}); process.exitCode = ${code};`);
    return { command: [process.execPath, js], version: { sha256: id, commit: 'f373018' }, calls: () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(JSON.parse) };
  };
  return { s, dir, file, fake };
}

test('a failure of topple is a warning, with its version, and is asked once', t => {
  const { s, file, fake } = lab(t), tool = fake(good, 2), r = advise(s, 'slice-a', tool);
  assert.deepEqual([r.answer, r.topple_says, r.version.commit, r.sha, r.advice_only], ['warn', 'fail', 'f373018', file, true]); assert.deepEqual(r.findings, [FIND]);
  assert.deepEqual(tool.calls(), [['check', '--json', '--plate', '1', s.pathOf(file)]], 'the path has a space'); assert.ok(!JSON.stringify(r).includes('private'), 'no path is kept');
  advise(s, 'slice-a', tool); assert.equal(tool.calls().length, 1); assert.deepEqual(advice(s, 'slice-a'), r);
  assert.equal(advise(s, 'slice-a', fake(calm, 0, { id: 'b'.repeat(64) })).answer, 'quiet', 'another version answers for itself');
});
test('nothing over the limits is quiet, never a pass', t => {
  const { s, fake } = lab(t), r = advise(s, 'slice-a', fake(calm)); assert.equal(r.answer, 'quiet');
  const page = String(stability(r)); assert.match(page, /That is not a pass/); assert.match(page.split('<details>')[0], /missed the layer shift/, 'visible without a click'); assert.match(page, /layer shift of the left stand/); assert.match(page, /chosen after the one known failure/); assert.match(page, /tall part alone/); assert.doesNotMatch(page, /alarm/);
});
test('missing, broken and contradicting answers are unknown', t => {
  const { s, fake } = lab(t), un = (tool, why) => { const r = advise(s, 'slice-a', tool); assert.equal(r.answer, 'unknown'); assert.match(r.reason, why); assert.match(String(stability(r)), /Unknown\./); };
  un(null, /not installed/); assert.equal(s.filesOf('slice-a').length, 0, 'a missing tool leaves no trace');
  un({ ...fake(good), command: [join(s.home, 'gone')] }, /did not start: ENOENT/); un(fake('', 65, { err: `topple: cannot read ${s.pathOf(s.get('SELECT file FROM slices').file)}` }), /stopped with 65: topple: cannot read the file$/); un(fake('', 1), /no message/);
  un(fake('not json'), /no readable/); un(fake('null'), /contradicts/); un(fake(good, 0), /contradicts/); un(fake(calm, 2), /contradicts/); un(fake({ ...calm, bodies: [] }), /contradicts/); un(fake({ ...calm, verdict: 'warn' }), /contradicts/); un(fake({ ...good, findings: [{}] }, 2), /contradicts/);
  un(fake({ ...calm, layers: 4 }), /read 4 layers, the slice has 9/);
  assert.equal(advise(s, 'slice-a', fake(good, 2)).answer, 'warn', 'an unknown answer is asked again'); assert.equal(advise(s, 'slice-a', null).answer, 'warn', 'and a real one stays'); assert.equal(advise(s, 'slice-a', fake('', 1, { id: 'c'.repeat(64) })).answer, 'unknown'); assert.equal(advice(s, 'slice-a').answer, 'warn', 'a later failure does not hide it');
});
test('the right plate is judged, or none', t => {
  const two = lab(t, { plates: [1, 2] }), tool = two.fake(calm), r = advise(two.s, 'slice-a', tool); assert.match(r.reason, /plates 1, 2/); assert.equal(tool.calls().length, 0);
  two.s.put('slices', { id: 'slice-a', settings: { plate: 2 } }); assert.equal(advise(two.s, 'slice-a', tool).answer, 'quiet'); assert.deepEqual(tool.calls()[0].slice(2, 4), ['--plate', '2']);
  const none = lab(t, { plates: [] }); assert.match(advise(none.s, 'slice-a', none.fake(calm)).reason, /no sliced plate/);
  const raw = lab(t), g = raw.s.keep(Buffer.from('; plain G-code')).sha, plain = raw.fake(calm); raw.s.put('slices', { id: 'slice-a', file: g }); assert.equal(advise(raw.s, 'slice-a', plain).answer, 'quiet'); assert.ok(!plain.calls()[0].includes('--plate'));
  writeFileSync(raw.s.pathOf(g), 'other bytes'); assert.match(advise(raw.s, 'slice-a', raw.fake(calm, 0, { id: 'd'.repeat(64) })).reason, /damaged/);
});
test('an answer belongs to exactly these bytes', t => {
  const { s, fake } = lab(t); advise(s, 'slice-a', fake(good, 2)); s.put('slices', { id: 'slice-a', file: 'f'.repeat(64) }); assert.equal(advice(s, 'slice-a').answer, 'unknown');
});
test('topple and the prediction do not hide or stop each other', t => {
  const { s, file } = lab(t), off = process.env.LAB_TOPPLE; process.env.LAB_TOPPLE = 'off'; t.after(() => { if (off === undefined) delete process.env.LAB_TOPPLE; else process.env.LAB_TOPPLE = off; });
  const report = JSON.stringify({ schema: 'virtual-carl/1', predictor: 'p', sha: file, verdict: 'no serious risk', risks: [] }), r = both(s, 'slice-a', { predict: () => ({ report }), version: 'v' });
  assert.deepEqual([r.verdict, r.topple.answer], ['no serious risk', 'unknown']);
  const broken = both(s, 'slice-a', { predict: () => { throw Error('no uv'); }, version: 'w' }); assert.deepEqual([broken.error, broken.topple.answer], ['no uv', 'unknown']);
});
test('the workbench shows it before a print; checks, predictions and the public site never get it', t => {
  const { s, fake } = lab(t); s.put('jobs', { id: 'next', title: 'Next', printer: 'Carl', slice: 'slice-a', status: 'planned' }); s.put('jobs', { id: 'done', title: 'Done', printer: 'Carl', slice: 'slice-a', status: 'finished', started_at: '2026-01-01T10:00:00Z' });
  const site = () => JSON.stringify([...project(s).prints], (k, v) => (k === 'at' ? null : v)), before = site(); assert.match(before, /Done/); advise(s, 'slice-a', fake(good, 2));
  const job = ofJob(s, s.get("SELECT * FROM jobs WHERE id='next'")); assert.equal(job.stability.answer, 'warn'); assert.equal(twin(s, 'slice-a').stability.answer, 'warn'); assert.deepEqual(job.predictions, []);
  assert.match(String(stability(job.stability)), /neither blocks nor approves/); assert.equal(site(), before); assert.ok(!before.includes(LEAK));
  assert.deepEqual([s.checksOf('slice-a'), s.all('SELECT * FROM predictions')], [[], []]);
});
test('the commit counts only for the executable it was written for', t => {
  const dir = home(t), file = join(dir, 'topple'), id = createHash('sha256').update('x').digest('hex'); writeFileSync(file, 'x'); const at = env => locate(env)?.version;
  assert.deepEqual(at({ LAB_TOPPLE: file }), { sha256: id, commit: null }); writeFileSync(join(dir, 'topple.json'), JSON.stringify({ commit: 'abc', sha256: id })); assert.equal(at({ LAB_TOPPLE: file }).commit, 'abc');
  writeFileSync(file, 'y'); assert.equal(at({ LAB_TOPPLE: file }).commit, null); assert.equal(at({ LAB_TOPPLE: 'off' }), undefined); assert.equal(at({ LOCALAPPDATA: dir }), undefined);
});
