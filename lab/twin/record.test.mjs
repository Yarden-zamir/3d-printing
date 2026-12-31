import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../store.mjs';
import { advise } from './cli.mjs';
import { record, state } from './record.mjs';

const lab = t => {
  const home = mkdtempSync(join(tmpdir(), 'lab-twin-')), store = openStore(home); t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }); });
  const { sha } = store.keep(Buffer.from('synthetic slice')); store.put('slices', { id: 'slice-a', label: 'A', file: sha });
  const say = (verdict, p_fail) => () => ({ report: JSON.stringify({ schema: 'virtual-carl/1', predictor: 'twin-t', sha, verdict, p_fail, cannot_tell: [] }), overlay: null });
  return { store, sha, say };
};
const from = ms => new Date(Date.now() + ms).toISOString();

test('a prediction before the start counts, a later one does not', t => {
  const { store, say } = lab(t); store.put('jobs', { id: 'job-old', title: 'old', printer: 'Carl', slice: 'slice-a', status: 'failed', started_at: from(-3600e3) });
  advise(store, 'slice-a', { predict: say('at risk', .6), version: 'v1' }); let r = record(store); assert.equal(r.fair, 0); assert.equal(r.rows[0].before, false);
  store.put('jobs', { id: 'job-new', title: 'new', printer: 'Carl', slice: 'slice-a', status: 'finished', started_at: from(3600e3) }); r = record(store);
  assert.equal(r.fair, 1); assert.equal(r.table.false_alarms, 1); assert.equal(r.brier, null, 'one print is no calibration'); assert.match(r.note, /too few/);
});
test('a start that is unknown, or only a day, never proves the order', t => {
  const { store, say } = lab(t); advise(store, 'slice-a', { predict: say('at risk', .6), version: 'v1' });
  store.put('jobs', { id: 'job-day', title: 'day', printer: 'Carl', slice: 'slice-a', status: 'failed', started_at: '2099-01-01' }); store.put('jobs', { id: 'job-none', title: 'none', printer: 'Carl', slice: 'slice-a', status: 'failed' });
  assert.deepEqual(record(store).rows.map(r => r.before), [false, false]);
});
test('a stored prediction cannot change, move in time or go away', t => {
  const { store, say } = lab(t), one = advise(store, 'slice-a', { predict: say('at risk', .6), version: 'v1' });
  const again = advise(store, 'slice-a', { predict: say('no serious risk', .1), version: 'v1' }); assert.equal(again.verdict, 'at risk'); assert.equal(again.predicted_at, one.predicted_at); assert.equal(again.new, false);
  assert.throws(() => store.db.exec("UPDATE predictions SET at='2000-01-01T00:00:00Z'"), /never changes/); assert.throws(() => store.db.exec('DELETE FROM predictions'), /never removed/);
  store.db.exec('INSERT OR REPLACE INTO predictions SELECT id,slice,file,predictor,code,0,chance,score,report,at FROM predictions'); assert.equal(store.get('SELECT alarm FROM predictions').alarm, 1);
  assert.throws(() => store.db.exec("INSERT INTO predictions (slice,file,predictor,code,alarm,report,at) VALUES ('slice-a','x','p','v9',1,'r','2000-01-01T00:00:00Z')"), /time at which it is stored/);
  assert.throws(() => store.predict('slice-a', { predictor: 'x', code: 'v2', report: JSON.stringify({ sha: 'f'.repeat(64), verdict: 'at risk' }) }), /another file/);
});
test('a newer version after the print does not hide the earlier answer', t => {
  const { store, say } = lab(t); advise(store, 'slice-a', { predict: say('no serious risk', .1), version: 'v1' });
  const at = store.get('SELECT at FROM predictions').at; while (Date.now() <= Date.parse(at) + 1); const began = new Date().toISOString(); while (Date.now() <= Date.parse(began) + 1);
  store.put('jobs', { id: 'job-a', title: 'a', printer: 'Carl', slice: 'slice-a', status: 'failed', started_at: began }); advise(store, 'slice-a', { predict: say('at risk', .6), version: 'v2' });
  const r = record(store); assert.equal(r.table.misses, 1); assert.equal(r.rows[0].alarm, false);
});
test('a reported result wins over the printer status, and unknown facts stay unknown', t => {
  const { store, say } = lab(t); advise(store, 'slice-a', { predict: say('no serious risk', .1), version: 'v1' }); store.put('jobs', { id: 'job-a', title: 'a', printer: 'Carl', slice: 'slice-a', status: 'finished', started_at: from(3600e3) });
  store.event({ job: 'job-a', kind: 'twin-outcome', message: 'supports broke', source: 'user', data: { result: 'failed', layer: 7 } }); assert.equal(record(store).table.misses, 1);
  assert.equal(state(store).facts.plate_cleaned, null); assert.equal(state(store).nozzle_hours, null);
  store.event({ kind: 'carl-fact', message: 'nozzle', source: 'user', data: { what: 'nozzle', value: '0.4 hardened' } }); assert.equal(state(store).facts.nozzle.value, '0.4 hardened');
});
