import assert from 'node:assert/strict';
import { test } from 'node:test';
import { request } from 'node:http';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openStore } from '../../store.mjs';
import { packMesh } from '../mesh.mjs';
import { packPaths } from '../gcode.mjs';
import { fromPrinter, judge, readLive } from '../live.mjs';
import { start } from '../serve.mjs';
import { big, box, fresh, gcode, home, stl, turned, zip } from './fixture.mjs';

const head = b => JSON.parse(b.subarray(4, 4 + b.readUInt32LE(0)).toString());
async function app(t, options = {}) { const path = fresh(), a = await start({ port: 0, home: path, ...options }); t.after(async () => { await a.close(); rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }); return a; }
// fetch hides some headers, so attacks are sent with plain http.
const raw = (url, { method = 'GET', headers = {}, body } = {}) => new Promise((done, fail) => { const r = request(url, { method, headers }, s => { let text = ''; s.on('data', c => (text += c)).on('end', () => done({ status: s.statusCode, headers: s.headers, text })); }); r.on('error', fail); r.end(body); });

test('a mesh keeps its facts, and faults are named', async () => {
  const good = head(await packMesh(stl(box([0, 0, 0], [10, 20, 30])), 'a.stl')), open = head(await packMesh(stl(box([0, 0, 0], [10, 20, 30], { open: true })), 'a.stl')), cone = head(await packMesh(stl(turned([[0, 0], [10, 0], [0, 10]], 24)), 'a.stl'));
  assert.equal(good.facts.closed, true); assert.deepEqual(good.facts.max, [10, 20, 30]); assert.ok(Math.abs(good.facts.volume_mm3 - 6000) < 0.01);
  assert.equal(open.facts.closed, false); assert.equal(cone.facts.closed, true);
  await assert.rejects(async () => packMesh(Buffer.from('this is not a mesh'), 'a.stl'), /no triangle/);
  const cut = stl(box([0, 0, 0], [10, 10, 10])); assert.match(head(await packMesh(cut.subarray(0, cut.length - 60), 'a.stl')).facts.notes.join(), /ends early/);
  assert.ok(head(await packMesh(big(20000), 'b.stl')).facts.closed);
});
test('a toolpath keeps layers, tools and length', t => {
  const file = join(home(t), 'x.3mf'); writeFileSync(file, zip([['Metadata/plate_1.gcode', gcode(20)]]));
  const h = head(packPaths(file, 1)); assert.equal(h.layers.length, 20); assert.equal(h.layers[19].z, 4); assert.equal(h.moves, 100); assert.deepEqual(h.filament_mm.map(f => f.read), [70, 70]); assert.throws(() => packPaths(file, 2), /Plate 2/);
});
test('an old report is never live', t => {
  const now = Date.parse('2026-01-01T12:00:00Z'), at = s => new Date(now - s * 1000).toISOString();
  assert.equal(judge({ at: at(5), connected: true }, now).link, 'live'); assert.equal(judge({ at: at(46), connected: true }, now).link, 'stale'); assert.equal(judge({ at: at(5), connected: false }, now).link, 'disconnected'); assert.equal(judge({ at: at(-120), connected: true }, now).link, 'stale'); assert.equal(judge({ connected: true }, now).link, 'never');
  assert.equal(fromPrinter({ observedAt: null, stale: true }).link, 'never'); assert.equal(fromPrinter({ observedAt: at(200), ageSeconds: 200, stale: true, state: 'RUNNING' }).link, 'stale'); assert.equal(fromPrinter({ observedAt: at(5), ageSeconds: 5, stale: true }).link, 'disconnected');
  const live = fromPrinter({ observedAt: at(5), ageSeconds: 5, stale: false, state: 'PAUSE', layer: 7 }); assert.deepEqual([live.link, live.state, live.layer, live.percent, live.temps.nozzle], ['live', 'paused', 7, null, [null, null]]); assert.equal(fromPrinter(undefined).link, 'never');
  const path = home(t); assert.equal(readLive(path).link, 'never'); mkdirSync(join(path, 'live')); writeFileSync(join(path, 'live', 'state.json'), '{"at":'); assert.match(readLive(path).reason, /cannot be read/);
});
test('other websites get nothing', async t => {
  const a = await app(t), host = new URL(a.url).host, api = `${a.url}api/jobs`, write = { method: 'POST', body: JSON.stringify({ subject: 'arm/one', kind: 'favourite', value: '1' }) }, json = { 'content-type': 'application/json' };
  assert.equal((await raw(api)).status, 200);
  assert.equal((await raw(api, { headers: { host: 'evil.example' } })).status, 421); assert.equal((await raw(api, { headers: { host: `evil.example:${host.split(':')[1]}` } })).status, 421);
  assert.equal((await raw(api, { headers: { origin: 'https://evil.example' } })).status, 403); assert.equal((await raw(api, { headers: { origin: 'null' } })).status, 403); assert.equal((await raw(api, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403); assert.equal((await raw(api, { headers: { 'sec-fetch-site': 'same-site' } })).status, 403);
  assert.equal((await raw(a.url, { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } })).status, 200, 'a link to the page itself still opens');
  assert.equal((await raw(a.url + 'api/mark', { ...write, headers: json })).status, 403, 'no origin'); assert.equal((await raw(a.url + 'api/mark', { ...write, headers: { ...json, origin: 'https://evil.example' } })).status, 403); assert.equal((await raw(a.url + 'api/mark', { ...write, headers: { 'content-type': 'text/plain', origin: `http://${host}` } })).status, 403);
  assert.deepEqual(a.store.marksOf('arm/one'), {}); const ok = await raw(a.url + 'api/mark', { ...write, headers: { ...json, origin: `http://${host}` } }); assert.equal(ok.status, 200); assert.equal(a.store.marksOf('arm/one').favourite.value, '1');
  assert.equal((await raw(a.url + 'api/mark', { method: 'DELETE' })).status, 405); assert.equal((await raw(a.url + 'api/__proto__')).status, 404);
  const page = await raw(a.url); assert.match(page.headers['content-security-policy'], /default-src 'none'/); assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/); assert.equal(page.headers['access-control-allow-origin'], undefined);
});
test('a private address may read, and writes only when allowed', async t => {
  const a = await app(t, { hosts: ['lab.example'] }), headers = { host: 'lab.example', origin: 'https://lab.example', 'content-type': 'application/json' };
  assert.equal((await raw(a.url + 'api/jobs', { headers: { host: 'lab.example' } })).status, 200); assert.equal((await raw(a.url + 'api/mark', { method: 'POST', headers, body: '{}' })).status, 403);
});
test('files outside the store and wrong ids stay closed', async t => {
  const a = await app(t);
  for (const p of ['file/999', 'file/../../store.sqlite', 'mesh/abc', 'paths/none', 'api/job?id=none', 'lab.db']) assert.equal((await raw(a.url + p)).status, 404, p);
  const source = a.store.get("SELECT id FROM files WHERE role='source'"), f = await raw(`${a.url}file/${source.id}`); assert.match(f.headers['content-type'], /^text\/plain/); assert.match(f.headers['content-security-policy'], /sandbox/);
  const mesh = a.store.get("SELECT id FROM files WHERE name='damaged.stl'"); const bad = await raw(`${a.url}mesh/${mesh.id}`); assert.equal(bad.status, 422); assert.match(bad.text, /no triangle/);
});
test('marks keep their history and check the bytes', async t => {
  const a = await app(t), headers = { origin: new URL(a.url).origin, 'content-type': 'application/json' }, post = (name, body) => raw(`${a.url}api/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  await post('mark', { subject: 'arm/one', kind: 'verdict', value: 'chosen', note: 'good' }); await post('mark', { subject: 'arm/two', kind: 'verdict', value: 'chosen' });
  assert.deepEqual(['arm/one', 'arm/two'].map(id => a.store.version(id).status), ['superseded', 'chosen']); assert.equal(a.store.all("SELECT * FROM marks WHERE kind='verdict'").length, 2);
  const f = a.store.filesOf('arm/one').find(f => f.name === 'base.stl'), one = { role: f.role, name: f.name, sha: f.sha };
  assert.equal((await post('mark', { subject: 'arm/one', kind: 'public', value: [{ ...one, sha: '0'.repeat(64) }] })).status, 409); assert.equal((await post('mark', { subject: 'arm/one', kind: 'public', value: [one] })).status, 200);
  a.store.attach('arm/one', 'mesh', stl(box([0, 0, 0], [1, 1, 1])), { name: 'base.stl' }); const s = JSON.parse((await raw(a.url + 'api/selection')).text); assert.equal(s[0].files[0].state, 'changed'); assert.equal(s[0].ready, false);
  assert.equal((await post('mark', { subject: 'arm/one', kind: 'comment', note: 'x', value: { part: 'base', at: [1, 'a', 2] } })).status, 400); assert.equal((await post('mark', { subject: 'none', kind: 'favourite', value: '1' })).status, 404);
});
test('a blind round gives no name away', async t => {
  const a = await app(t), headers = { origin: new URL(a.url).origin, 'content-type': 'application/json' }, get = q => raw(`${a.url}api/evaluation?${new URLSearchParams(q)}`);
  const blind = await get({ id: 'round-1', object: 'gauge-a' }); assert.doesNotMatch(blind.text, /tool(wood|stone|glass)/i); const e = JSON.parse(blind.text); assert.equal(e.open, false); assert.equal(e.contestants.length, 3);
  assert.match((await get({ id: 'round-1', object: 'gauge-a', names: '1' })).text, /toolwood/);
  const letter = e.contestants.find(c => c.entries.some(x => x.stage === 1)).letter; assert.equal((await raw(`${a.url}api/pick`, { method: 'POST', headers, body: JSON.stringify({ object: 'gauge-a', letter, stage: 1, note: 'nice', blind: true }) })).status, 200);
  const after = JSON.parse((await get({ id: 'round-1', object: 'gauge-a' })).text); assert.equal(after.open, true); assert.ok(after.contestants.find(c => c.letter === letter).name); assert.doesNotMatch((await get({ id: 'round-1', object: 'gauge-b' })).text.replace(/"gauge-b"/g, ''), /tool(wood|stone|glass)/i, 'the next object is still blind');
});
test('reports from other tools may be missing, damaged or about another file', async t => {
  const a = await app(t), get = async p => JSON.parse((await raw(`${a.url}api/${p}`)).text);
  const p = await get('plans?id=arm/one'); assert.equal(p.plans[1].waste_g, null); assert.equal(p.rejected.length, 1); assert.deepEqual((await get('plans?id=arm/two')).plans, []); assert.equal((await get('verified?id=arm/two')).report, null);
  const w = await get('twin?slice=slice-tower'); assert.equal(w.prediction.p, 0.42); assert.equal(w.record.fair, 0, 'a prediction made after the print proves nothing'); assert.equal(w.record.rows.length, 2);
  a.store.attach('arm/one', 'report', Buffer.from('{'), { name: 'print-plan-2.json' }); assert.equal((await get('plans?id=arm/one')).plans.length, 2);
  a.store.put('slices', { id: 'slice-tower', file: 'f'.repeat(64) }); assert.equal((await get('twin?slice=slice-tower')).prediction, null, 'the prediction belongs to other bytes');
  const l = await get('library'); assert.equal(l[0].best.proof, 'proven');
});
test('the printer module drives the page, and an old report turns stale', async t => {
  const { record } = await import('../../printer/recorder.mjs'), { baseline, frame } = await import('../../printer/simulate.mjs'), a = await app(t), now = async () => JSON.parse((await raw(`${a.url}api/now`)).text).live; assert.equal((await now()).link, 'never');
  const at = s => new Date(Date.now() - s * 1000).toISOString(); record(a.store, frame(baseline), at(30)); record(a.store, frame({ gcode_state: 'RUNNING', subtask_id: '42', subtask_name: 'Stand', layer_num: 7, total_layer_num: 267, mc_percent: 3, nozzle_temper: 244, nozzle_target_temper: 245, ams: { tray_now: '0' } }), at(5));
  const l = await now(); assert.deepEqual([l.link, l.state, l.title, l.layer, l.layers, l.percent, l.temps.nozzle], ['live', 'printing', 'Stand', 7, 267, 3, [244, 245]]); assert.deepEqual([l.trays[0].slot, l.trays[0].remaining, l.trays[0].active, l.trays[1].remaining, l.trays[3].material], ['A1', 47, true, null, null]); assert.equal(l.units[0].humidity, 24); assert.equal(l.remaining_s, null);
  a.store.db.prepare("UPDATE printer_state SET meta=json_set(meta,'$.at',?)").run(at(200)); assert.equal((await now()).link, 'stale');
});
test('the store of an older version opens', t => { const path = home(t), s = openStore(path); s.db.exec('DROP TABLE marks'); s.close(); const again = openStore(path); assert.deepEqual(again.marksOf('x'), {}); again.close(); });
