import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openStore } from '../../store.mjs';
import { withoutResume, problem } from '../caution.mjs';
import { advice, benchmark, foreseen, ofJob, record, standing, testOf, timing } from '../foresight.mjs';
import { BENCH, home } from './fixture.mjs';

function lab(t) {
  const path = home(), s = openStore(path); t.after(async () => { s.close(); (await import('node:fs')).rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const file = s.attach('x', 'log', Buffer.from('a sliced file'), { name: 'a.gcode' }).sha; s.put('slices', { id: 'slice-a', label: 'A', file });
  s.predict = (name, at, more = {}, meta = {}) => { const f = s.attach('slice-a', 'report', Buffer.from(JSON.stringify({ schema: 'virtual-carl/1', predictor: 'one', sha: file, verdict: 'at risk', p_fail: 0.5, p_range: [0.4, 0.6], risks: [], ...more })), { name, meta }); s.db.prepare('UPDATE files SET at=? WHERE id=?').run(at, f.id); };
  s.job = (id, more) => s.put('jobs', { id, title: id, printer: 'Carl', slice: 'slice-a', status: 'finished', ...more });
  s.report = v => s.attach('printer/carl', 'report', Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)), { name: 'failure-benchmark.json' });
  return s;
}
test('a prediction is early only when the store proves it', () => {
  const j = { started_at: '2026-03-05T10:00:00Z', ended_at: '2026-03-05T12:00:00Z' };
  assert.deepEqual(['2026-03-05T09:59:59Z', '2026-03-05T10:00:00Z', '2026-03-05T13:00:00Z'].map(at => timing(j, at)), ['before', 'after', 'after']);
  assert.equal(timing({ started_at: '2026-03-05' }, new Date(2026, 2, 5, 8).toISOString()), 'after', 'the hour of the start is not known'); assert.equal(timing({ started_at: '2026-03-05' }, new Date(2026, 2, 4, 23, 59).toISOString()), 'before');
  assert.equal(timing({ started_at: null, ended_at: '2026-03-05T12:00:00Z' }, '2026-03-05T11:00:00Z'), 'unknown'); assert.equal(timing({ started_at: null, ended_at: '2026-03-05T12:00:00Z' }, '2026-03-05T13:00:00Z'), 'after'); assert.equal(timing({}, '2026-03-05T13:00:00Z'), 'unknown');
});
test('only early predictions make a track record, one per print and predictor', t => {
  const s = lab(t); s.job('good', { started_at: '2026-03-05T10:00:00Z' }); s.predict('late.json', '2026-03-06T10:00:00Z', {}, { blind: { made: 'after the print, without access to the outcome' } });
  assert.deepEqual(record(s).by, [], 'a blind test made later is no track record'); assert.equal(foreseen(s, s.job && s.get("SELECT * FROM jobs WHERE id='good'"))[0].blind, 'after the print, without access to the outcome');
  s.predict('first.json', '2026-03-05T08:00:00Z', { p_fail: 0.9 }); s.predict('second.json', '2026-03-05T09:00:00Z', { p_fail: 0.3 }); s.predict('other.json', '2026-03-05T09:30:00Z', { predictor: 'two', verdict: 'no serious risk', p_fail: 0.1 });
  const r = record(s); assert.equal(r.rows.length, 3, 'the later prediction does not hide the earlier one'); assert.equal(r.fair, 2);
  const one = r.by.find(b => b.by === 'one'); assert.deepEqual([one.false_alarms, one.finished, one.failed, one.expected], [1, 1, 0, 0.3], 'the last one before the start counts'); assert.equal(r.by.find(b => b.by === 'two').false_alarms, 0);
  s.event({ job: 'good', kind: 'defect', severity: 'warning', message: 'A shift', source: 'photo' }); const after = record(s).by.find(b => b.by === 'one'); assert.deepEqual([after.false_alarms, after.finished, after.other], [0, 0, 1], 'a defect settles neither way');
  s.job('bad', { status: 'failed', started_at: '2026-03-05T11:00:00Z' }); assert.equal(record(s).by.find(b => b.by === 'one').caught, 1);
});
test('the report is shown as it is: any methods, any prints, gaps stay gaps', t => {
  const s = lab(t); assert.equal(benchmark(s), null); s.job('job-bad', { status: 'failed' }); s.report(BENCH); const b = benchmark(s);
  assert.deepEqual(b.methods.map(m => [m.id, m.test, m.untested]), [['twin-test', 'blind', 1], ['known', 'known', 3], ['odd', null, 3], ['extra', null, 2]]);
  assert.equal(b.cases[0].cells.known.alarm, null, 'a bad score is not an alarm'); assert.deepEqual(b.cases[0].cells.known.layers, [17, 17]); assert.equal(b.cases[0].cells.odd, null); assert.equal(b.cases[1].cells.odd.alarm, null, 'words are not a yes'); assert.equal(b.cases[1].cells['twin-test'].range, null);
  assert.deepEqual([b.cases[2].job, b.cases[2].seen, b.cases[2].seen_as, b.cases[2].layers], [null, 4, 'Incident', null]); assert.deepEqual(b.outcomes, { failed: 1, finished: 1, other: 2 });
  assert.deepEqual(b.methods[0].counts, [{ test: 'blind', prints: 3, unclear: 0, failed: 1, caught: 1, finished: 1, false_alarms: 1, other: 1 }]); assert.deepEqual(b.methods[3].counts.map(c => [c.test, c.failed, c.caught, c.finished]), [[null, 1, 0, 0], ['before', 0, 0, 1]], 'kinds of test never share a count');
  s.report({ ...BENCH, methods: null, cases: [null, 3, { results: 'x', truth: [] }] }); assert.deepEqual([benchmark(s).methods.length, benchmark(s).cases.length], [0, 1]); s.report('{'); assert.equal(benchmark(s), null);
});
test('the kind of a test is read carefully', () => {
  assert.deepEqual(['blind test on past prints', 'test with known outcome', 'baseline', 'made before the print', 'not blind', 'something new', null].map(testOf), ['blind', 'known', 'baseline', 'before', 'known', null, null]);
});
test('advice carries the standing of exactly this predictor, and only for exactly this file', t => {
  const s = lab(t); s.report({ ...BENCH, methods: { one: { title: 'First', kind: 'blind' } }, cases: [{ outcome: 'finished', results: { one: { alarm: true } } }] }); s.predict('a.json', '2026-03-05T08:00:00Z');
  const a = advice(s, ['slice-a', 'none']); assert.equal(a.none, null); assert.equal(a['slice-a'].standing.tests[0].false_alarms, 1); assert.equal(a['slice-a'].standing.before, null); assert.deepEqual(standing(s, 'two').tests, []);
  s.job('next', { status: 'planned' }); const j = ofJob(s, s.job && s.get("SELECT * FROM jobs WHERE id='next'")); assert.equal(j.planned, true); assert.equal(j.predictions[0].standing.title, 'First');
  s.put('slices', { id: 'slice-a', file: 'f'.repeat(64) }); assert.equal(advice(s, ['slice-a'])['slice-a'], null);
});
test('no text of the printer may suggest a resume', () => {
  assert.equal(withoutResume('Spaghetti was detected. Please clean the plate and click "Resume" to continue the print job.'), 'Spaghetti was detected.'); assert.equal(withoutResume('Click Retry.'), null); assert.equal(withoutResume('Never resume over missing supports.'), 'Never resume over missing supports.');
  const p = problem({ code: '1', message: 'Resume the print.', action: 'If it is fine, continue.' }); assert.equal(p.message, 'The printer reports 1.'); assert.equal(p.action, null); assert.match(p.look, /head cover/);
});
