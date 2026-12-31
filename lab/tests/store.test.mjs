import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../store.mjs';

function fresh(t) { const home = mkdtempSync(join(tmpdir(), 'lab-')); const s = openStore(home); t.after(() => { s.close(); rmSync(home, { recursive: true }); }); return s; }
const sha = 'a'.repeat(64);

test('an unknown value stays null and a partial change keeps the rest', t => {
  const s = fresh(t);
  s.put('jobs', { id: 'j', title: 'J', printer: 'carl', status: 'finished', grams: 4 });
  const j = s.put('jobs', { id: 'j', actual_s: 60 });
  assert.equal(j.grams, 4); assert.equal(j.actual_s, 60); assert.equal(j.paused_s, null);
});
test('unknown fields, statuses and parents are refused', t => {
  const s = fresh(t);
  assert.throws(() => s.put('jobs', { id: 'j', title: 'J', printer: 'carl', status: 'done' }));
  assert.throws(() => s.put('jobs', { id: 'j', title: 'J', printer: 'carl', status: 'finished', colour: 'x' }), /Unknown fields/);
  assert.throws(() => s.put('versions', { id: 'x/1', design: 'nope', label: '1', status: 'draft' }));
});
test('a go works once, for the same file, with an empty plate', t => {
  const s = fresh(t);
  s.put('slices', { id: 's', label: 'S', file: sha });
  assert.throws(() => s.approve('s', { words: ' ', plateClear: true }));
  const busy = s.approve('s', { words: 'go' });
  assert.throws(() => s.consumeApproval(busy.id, sha), /No valid go/);
  const late = s.approve('s', { words: 'go', plateClear: true, minutes: -1 });
  assert.throws(() => s.consumeApproval(late.id, sha), /No valid go/);
  const go = s.approve('s', { words: 'go, plate is empty', plateClear: true });
  assert.throws(() => s.consumeApproval(go.id, 'b'.repeat(64)), /No valid go/);
  assert.equal(s.consumeApproval(go.id, sha).slice, 's');
  assert.throws(() => s.consumeApproval(go.id, sha), /No valid go/);
});
test('repeated events count once and replaced files keep their old bytes', t => {
  const s = fresh(t), e = { at: '2026-12-31T12:00:00Z', kind: 'pause', message: 'Paused', source: 'test', key: 'k' };
  assert.equal(s.event(e), true); assert.equal(s.event(e), false);
  const p = join(s.home, 'a.txt');
  writeFileSync(p, 'one'); const a = s.attach('x', 'source', p);
  writeFileSync(p, 'two'); const b = s.attach('x', 'source', p);
  assert.notEqual(a.sha, b.sha); assert.equal(s.size(a.sha), 3); assert.equal(s.filesOf('x').length, 1);
});
test('a file larger than one read keeps its exact bytes, and a failed copy leaves nothing', t => {
  const s = fresh(t), p = join(s.home, 'big.bin'), big = Buffer.alloc((1 << 20) * 2 + 7, 'karl');
  writeFileSync(p, big);
  const { sha, bytes } = s.keep(p);
  assert.equal(bytes, big.length); assert.equal(sha, createHash('sha256').update(big).digest('hex')); assert.deepEqual(readFileSync(s.pathOf(sha)), big);
  assert.equal(s.keep(big).sha, sha);
  assert.throws(() => s.keep(join(s.home, 'missing')));
  assert.equal(readdirSync(join(s.home, 'files')).filter(f => f.startsWith('part-')).length, 0);
});

test('an empty LAB_HOME opens the store of the user, never one in the current folder', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'lab-empty-')), home = join(cwd, 'user');
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const { openStore } = await import(${JSON.stringify(new URL('../store.mjs', import.meta.url).href)}); openStore(process.env.LAB_HOME);`],
    { cwd, encoding: 'utf8', env: { ...process.env, LAB_HOME: '', HOME: home, USERPROFILE: home } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(home, '.print-lab', 'lab.db')));
  assert.ok(!existsSync(join(cwd, 'lab.db')));
});
