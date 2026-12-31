import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../lab/store.mjs';
import { recordsOf } from '../tools/hidden.mjs';
import { cardOf, check, digest, hold, neverSynced, release, verify } from '../tools/release.mjs';
import { passed } from '../lab/web/sync.mjs';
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
});
const CARD = cardOf(readFileSync('kitshn.recipe.ts', 'utf8'));
// A store as on the workshop PC: it names the card, knows the jobs of the archive and has just synced.
function workshop(t, { pass = true, card = CARD } = {}) {
  let store;
  t.after(() => store.close());
  const root = temp(t);
  store = openStore(join(root, 'home'));
  for (const p of prints) store.put('jobs', { id: p.job, title: p.title, printer: 'Carl', status: 'finished' });
  writeFileSync(join(store.home, 'site.json'), JSON.stringify({ card }));
  if (pass) passed(store, CARD, { blocked: 0 });
  const at = { home: store.home, card: CARD, prints, root, out: join(root, 'dist') };
  const calls = [];
  const run = (more = {}) =>
    release({
      ...at, origin: 'https://site.example', say: () => {},
      once: async () => { calls.push('once'); await new Promise((r) => setTimeout(r, 5)); passed(store, CARD, { blocked: 0 }); },
      build: async (hidden) => { calls.push('build ' + hidden); mkdirSync(join(at.out, 'archive'), { recursive: true }); writeFileSync(join(at.out, 'archive/catalog.json'), JSON.stringify({ prints: prints.filter((p) => !hidden.includes(p.id)) })); },
      get: async () => { calls.push('look'); return new Response('{"error":{"code":"not-found"}}', { status: 404 }); },
      ...more,
    });
  return { store, root, at, calls, run };
}
test('A. a release syncs, then reads what is hidden, then builds, and only its result can be deployed', async (t) => {
  const { store, at, calls, run } = workshop(t);
  // The hide is still on the site when the release starts. The sync brings it.
  await run({ once: async () => { calls.push('once'); await new Promise((r) => setTimeout(r, 5)); store.hide(prints[1].job, true, 'site'); passed(store, CARD, { blocked: 0 }); } });
  assert.deepEqual(calls, ['once', 'build ' + prints[1].id]);
  assert.deepEqual(verify(at).hidden, [prints[1].id]);
  assert.throws(() => verify({ ...at, now: Date.now() + 7 * 3600e3 }), /six hours/);
  store.hide(prints[2].job, true, 'site');
  assert.throws(() => verify(at), /hidden or shown since/);
  store.hide(prints[2].job, false, 'site');
  writeFileSync(join(at.out, 'other.json'), '["changed"]');
  assert.throws(() => verify(at), /files changed/);
  writeFileSync(join(at.out, 'release.json'), '{"kind":"test"}');
  assert.throws(() => verify(at), /only for tests/);
  rmSync(join(at.out, 'release.json'));
  assert.throws(() => verify(at), /only for tests/);
});
test('A. a store that may not know every hide makes no release', async (t) => {
  const refuses = async (w, why, more) => { await assert.rejects(w.run(more), why); assert.ok(!w.calls.some((c) => c.startsWith('build')), String(why)); };
  await refuses(workshop(t, { card: 'another' }), /does not belong/);
  await refuses(workshop(t, { pass: false }), /never reached the site/);
  let w = workshop(t);
  passed(w.store, CARD, { blocked: 0 }, Date.now() - 25 * 3600e3);
  await refuses(w, /last pass was/);
  w = workshop(t);
  passed(w.store, 'another', { blocked: 0 });
  await refuses(w, /another site/);
  await refuses(workshop(t), /last pass was/, { once: async () => {} });
  await refuses(workshop(t), /would remove 9/, { once: async () => { passed(w.store, CARD, { blocked: 0 }); throw Error('would remove 9'); } });
  w = workshop(t);
  passed(w.store, CARD, { blocked: 9 });
  await refuses(w, /would remove 9/);
  // A copy for tests, also one with its site.json.
  w = workshop(t);
  w.store.siteState('pass', { ...w.store.siteState('pass'), home: 'C:/original' });
  await refuses(w, /copy of the store/);
  w = workshop(t);
  w.store.db.exec('DROP TABLE hidden');
  await refuses(w, /never opened by the present version/);
  w = workshop(t);
  w.store.db.exec('DELETE FROM jobs');
  await refuses(w, /does not know these prints/);
  w = workshop(t);
  mkdirSync(join(w.root, 'private'));
  writeFileSync(join(w.root, 'private/hidden.json'), JSON.stringify([prints[0].id]));
  await refuses(w, /disagree/);
  w.store.hide(prints[0].job, true, 'test');
  await w.run();
  assert.throws(() => check({ ...w.at, home: temp(t) }), /does not belong/);
});
test('A. a release needs no sync until the first one has run', async (t) => {
  const w = workshop(t, { pass: false });
  w.store.hide(prints[0].job, true, 'cli');
  await w.run({ beforeSync: true });
  assert.deepEqual(w.calls, ['look', 'build ' + prints[0].id]);
  assert.equal(verify(w.at).beforeSync, true);
  // Days later, still without a sync: the collections exist and are empty, and a new print can go out.
  const empty = async () => new Response('{"rows":[]}');
  await w.run({ beforeSync: true, get: empty });
  assert.equal(verify(w.at).beforeSync, true);
  // The comments are out, and the first pass may come before the archive follows.
  passed(w.store, CARD, { blocked: 0 });
  assert.equal(verify(w.at).beforeSync, true);
  await assert.rejects(w.run({ beforeSync: true, get: empty }), /reached the site before/);
  const later = workshop(t, { pass: false });
  await assert.rejects(later.run({ beforeSync: true, get: async () => new Response('{"rows":[{"id":"now"}]}') }), /already has rows/);
  await assert.rejects(later.run({ beforeSync: true, get: async () => { throw Error('offline'); } }), /offline/);
  for (const [body, status] of [['<h1>Not found</h1>', 404], ['{}', 200], ['{"rows":[]}', 503]]) assert.equal(await neverSynced('https://x.example', async () => new Response(body, { status })), false, 'an unknown answer proves nothing');
});
test('R2. the files are checked for hidden prints, not only the mark, and two releases never share a build', async (t) => {
  const { store, at, run } = workshop(t);
  store.hide(prints[1].job, true, 'site');
  await run();
  const note = JSON.parse(readFileSync(join(at.out, 'release.json')));
  writeFileSync(join(at.out, 'archive/catalog.json'), JSON.stringify({ prints }));
  writeFileSync(join(at.out, 'release.json'), JSON.stringify({ ...note, digest: digest(at.out) }));
  assert.throws(() => verify(at), new RegExp('still holds hidden prints: ' + prints[1].id));
  const free = hold(at.root);
  assert.throws(() => hold(at.root), /Another release runs/);
  free();
  hold(at.root)();
});
test('R3. after the first sync a deploy asks for a pass that is newer than its own start', async (t) => {
  const { store, at, run } = workshop(t);
  await run();
  const since = Date.now() + 1;
  assert.throws(() => verify({ ...at, since }), /last pass was/);
  await new Promise((r) => setTimeout(r, 5));
  store.hide(prints[1].job, true, 'site');
  passed(store, CARD, { blocked: 0 });
  assert.throws(() => verify({ ...at, since }), /hidden or shown since/);
});
test('R4. a mark or a pass from the future is refused', async (t) => {
  const { store, at, run } = workshop(t);
  await run();
  const file = join(at.out, 'release.json'), note = readFileSync(file, 'utf8'), later = Date.now() + 100 * 24 * 3600e3;
  writeFileSync(file, JSON.stringify({ ...JSON.parse(note), at: new Date(later).toISOString() }));
  assert.throws(() => verify(at), /in the future/);
  writeFileSync(file, note);
  passed(store, CARD, { blocked: 0 }, later);
  assert.throws(() => verify(at), /in the future/);
});
test('A. an ordinary build is refused by the step that a deploy runs', (t) => {
  const { at, store } = workshop(t);
  const out = '.local/preview-plain-' + process.pid;
  t.after(() => rmSync(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const run = spawnSync(process.execPath, ['tools/build.mjs'], { encoding: 'utf8', env: { ...process.env, REHEARSE: 'local', SITE_OUT: out, LAB_HIDDEN: '' } });
  assert.equal(run.status, 0, run.stderr);
  assert.throws(() => verify({ ...at, out }), /only for tests/);
  assert.equal(existsSync(join(out, 'archive/release.json')), false, 'the note is not published');
  const recipe = readFileSync('kitshn.recipe.ts', 'utf8');
  assert.deepEqual([...recipe.matchAll(/build: '([^']+)'/g)].map((m) => m[1]), Array(2).fill('node tools/release.mjs verify'));
  // The command itself, with a store that never synced.
  const cli = spawnSync(process.execPath, ['tools/release.mjs', 'verify'], { encoding: 'utf8', env: { ...process.env, LAB_HOME: join(store.home, 'none') } });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /No release/);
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
