import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../lab/store.mjs';
import { hiddenRecords, recordsOf } from '../tools/hidden.mjs';
import { html } from '../site/shared/forms.js';

const prints = JSON.parse(readFileSync('data/prints.json'));
const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'print-lab-hidden-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
};
test('page text from a row is escaped at any depth, and a list is not a way around it', () => {
  const bad = '"><img src=x onerror=alert(1)>', safe = '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;';
  assert.equal(String(html`<b title="${bad}">${[bad, html`<i>${bad}</i>`]}</b>${null}${false}${0}`), `<b title="${safe}">${safe}<i>${safe}</i></b>0`);
  assert.equal(String(html`${{ text: bad, toString: () => bad }}`), safe, 'an object that looks like markup is text');
});
test('4. the store names the archive records of a hidden print and a hidden design', (t) => {
  let store;
  t.after(() => store.close());
  store = openStore(temp(t));
  store.put('designs', { id: 'd', title: 'D' });
  store.put('versions', { id: 'd/1', design: 'd', label: '1', status: 'chosen' });
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c', job: 'job-c' }, { id: 'open' }];
  for (const [id, record, version] of [['job-a', 'a'], ['job-b', 'b', 'd/1'], ['job-c', null], ['job-open', 'open']])
    store.put('jobs', { id, title: id, printer: 'Carl', status: 'finished', version, meta: record ? { public: record } : {} });
  assert.deepEqual(recordsOf(store.db, list), []);
  store.hide('job-a', true, 'test');
  store.hide('d', true, 'test');
  store.hide('job-c', true, 'test');
  assert.deepEqual(recordsOf(store.db, list), ['a', 'b', 'c']);
  assert.deepEqual(hiddenRecords(list, { env: { LAB_HOME: store.home }, root: store.home }), ['a', 'b', 'c']);
});
test('4. a computer that does not know what is hidden builds no release', (t) => {
  const root = temp(t), env = { LAB_HOME: join(root, 'none') };
  assert.throws(() => hiddenRecords(prints, { env, root }), /lab\/cli\.mjs hidden/);
  assert.deepEqual(hiddenRecords(prints, { env: { ...env, LAB_HIDDEN: 'none' }, root }), []);
  mkdirSync(join(root, 'private'));
  writeFileSync(join(root, 'private/hidden.json'), '["a"]');
  assert.deepEqual(hiddenRecords(prints, { env, root }), ['a']);
  writeFileSync(join(root, 'private/hidden.json'), '{"a":1}');
  assert.throws(() => hiddenRecords(prints, { env, root }), /list of record IDs/);
});
test('4. a hidden record leaves the build with its media, its sources and every mention', (t) => {
  const dir = temp(t), out = '.local/preview-hidden-' + process.pid;
  t.after(() => rmSync(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const sources = JSON.parse(readFileSync('data/sources.json'));
  const files = (p) => p.media.flatMap((x) => [x.file, x.poster].filter(Boolean));
  const only = (p) => Object.keys(p.outcomes).find((k) => sources[k]?.standalone && prints.every((q) => q === p || !(k in q.outcomes)) && ![...['cases', 'studies', 'published-models'].flatMap((n) => JSON.parse(readFileSync(`data/${n}.json`)))].some((m) => m.source === k));
  const gone = prints.find((p) => files(p).length && only(p)) || prints.find((p) => files(p).length);
  writeFileSync(join(dir, 'hidden.json'), JSON.stringify([gone.id]));
  const run = spawnSync(process.execPath, ['tools/build.mjs'], { encoding: 'utf8', env: { ...process.env, REHEARSE: 'local', SITE_OUT: out, LAB_HIDDEN: join(dir, 'hidden.json') } });
  assert.equal(run.status, 0, run.stderr);
  const catalog = readFileSync(join(out, 'archive/catalog.json'), 'utf8'), built = JSON.parse(catalog);
  assert.equal(built.prints.length, prints.length - 1);
  assert.ok(!catalog.includes(JSON.stringify(gone.title)) && !catalog.includes(gone.story || gone.summary));
  const still = new Set(built.prints.flatMap(files));
  for (const f of files(gone)) if (!still.has(f)) assert.equal(existsSync(join(out, 'archive', f)), false, f);
  if (only(gone)) assert.equal(built.sources[only(gone)], undefined);
  assert.ok(!readFileSync(join(out, 'comments/topics.json'), 'utf8').includes(`"print-${gone.id}"`));
  // Everything that the catalog names is there.
  for (const f of catalog.match(/(?:models|approved|orbit)\/[a-z0-9-]+\.(?:jpg|mp4|webp)/g)) assert.ok(existsSync(join(out, 'archive', f)), f);
  assert.ok(readdirSync(join(out, 'archive/approved')).length < readdirSync('media/approved').length);
});
