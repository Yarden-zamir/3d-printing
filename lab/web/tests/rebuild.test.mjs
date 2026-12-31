import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { openStore } from '../../store.mjs';
import { checkValues, rebuild } from '../rebuild.mjs';
import { home } from './fixture.mjs';
import { seed } from './fixture.mjs';

const items = [{ name: 'h', value: 5, min: 1, max: 9 }, { name: 'round', value: false, type: 'boolean' }, { name: 'kind', value: 'a', options: ['a', 'b'] }];
function lab(t) { const path = home(), store = openStore(path); seed(store); t.after(() => { store.close(); rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }); return store; }
const evil = (store, id, name, code) => { store.attach(id, 'source', Buffer.from(code), { name }); store.put('versions', { id, provenance: { parameters: { entry: name, items: [{ name: 'height', value: 10, min: 5, max: 20 }] } } }); };

test('only known values inside their limits pass', () => {
  assert.deepEqual(checkValues(items, { h: 7, round: true, kind: 'b' }), { h: 7, round: true, kind: 'b' });
  for (const bad of [{ h: 10 }, { h: '7' }, { h: NaN }, { x: 1 }, { round: 1 }, { kind: 'c' }, { kind: '__import__("os")' }, { __proto__x: 1 }, null, [1]]) assert.throws(() => checkValues(items, bad));
  assert.throws(() => checkValues([{ name: 'h', value: 5 }], { h: 6 }), /must be from/, 'a size without limits cannot change');
});
test('a rebuild makes a draft with its parent and leaves the old one alone', async t => {
  const s = lab(t), before = s.version('clip/one'), r = await rebuild(s, { version: 'clip/one', values: { height: 14 }, note: 'taller lid' }), v = s.version(r.version);
  assert.deepEqual([v.status, v.parent, v.changes, v.rationale], ['draft', 'clip/one', 'Height: 10 mm → 14 mm', 'taller lid']); assert.equal(v.provenance.parameters.items[0].value, 14); assert.equal(v.files.filter(f => f.role === 'mesh').length, 1); assert.deepEqual(s.version('clip/one'), before);
  assert.equal((await rebuild(s, { version: 'clip/one', values: { height: 14 } })).existed, true); await assert.rejects(rebuild(s, { version: 'clip/one', values: {} }), /Change a size/); await assert.rejects(rebuild(s, { version: 'arm/one', values: { a: 1 } }), /no sizes/);
});
test('JavaScript cannot leave its folder, use the network or start a program', async t => {
  const s = lab(t), mark = join(s.home, 'stolen.txt'), db = join(s.home, 'lab.db');
  for (const [code, said] of [[`import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(mark)}, 'x');`, /permission|access/i], [`import { readdirSync } from 'node:fs'; readdirSync(${JSON.stringify(s.home)});`, /permission|access/i], [`import { execSync } from 'node:child_process'; execSync('whoami');`, /permission|access/i], [`await fetch('http://127.0.0.1:9/');`, /permission|access|fetch failed/i]]) { evil(s, 'clip/one', 'evil.mjs', code); await assert.rejects(rebuild(s, { version: 'clip/one', values: { height: 14 } }), said); }
  assert.equal(existsSync(mark), false); assert.equal(s.all("SELECT id FROM versions WHERE design='clip'").length, 1, 'a failed build leaves no draft'); assert.equal(s.all("SELECT * FROM files WHERE subject LIKE 'clip/sizes-%'").length, 0); void db;
});
test('the network is closed for JavaScript, not only unreachable', async t => {
  const s = lab(t); evil(s, 'clip/one', 'net.mjs', `import net from 'node:net'; import { writeFileSync } from 'node:fs'; try { net.connect(9, '127.0.0.1').on('error', e => { throw Error('CODE ' + e.code); }); } catch (e) { throw Error('CODE ' + e.code); }`); await assert.rejects(rebuild(s, { version: 'clip/one', values: { height: 14 } }), /ERR_ACCESS_DENIED/);
});
test('secrets of this process stay out, and a slow build is stopped', async t => {
  const s = lab(t); process.env.LAB_TEST_SECRET = 'hunter2'; t.after(() => delete process.env.LAB_TEST_SECRET);
  evil(s, 'clip/one', 'env.mjs', "throw Error('SEES ' + Object.keys(process.env).filter(k => /SECRET|TOKEN|LAB_/.test(k)).length);"); await assert.rejects(rebuild(s, { version: 'clip/one', values: { height: 14 } }), /SEES 0/);
  evil(s, 'clip/one', 'slow.mjs', 'setInterval(() => {}, 1000);'); await assert.rejects(rebuild(s, { version: 'clip/one', values: { height: 14 } }, { seconds: 1 }), /longer than 1 s/);
});
const uv = spawnSync('uv', ['python', 'find', '--offline', '3.13']).status === 0;
test('Python builds, and is refused outside its folder', { skip: uv ? false : 'uv with Python 3.13 is not here' }, async t => {
  const s = lab(t), py = join(s.home, 'x.txt'); evil(s, 'clip/one', 'clip.py', readFileSync(new URL('./clip.py', import.meta.url), 'utf8')); const r = await rebuild(s, { version: 'clip/one', values: { height: 12 } }); assert.equal(s.version(r.version).assembly.parts.length, 1);
  for (const code of [`open(${JSON.stringify(py)}, 'w')`, `open(${JSON.stringify(join(s.home, 'lab.db'))}, 'rb')`, "import subprocess; subprocess.run(['whoami'])", "import socket; socket.create_connection(('127.0.0.1', 9))"]) { evil(s, 'clip/one', 'evil.py', code); await assert.rejects(rebuild(s, { version: 'clip/one', values: { height: 14 } }), /A rebuild may not/); }
  assert.equal(existsSync(py), false); writeFileSync(py, '');
});
