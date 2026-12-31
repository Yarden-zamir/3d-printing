// One site for everybody: the same pages for a visitor and for the owner, behind the real rules of kitshn.
//   node tests/lab.mjs [role]          a made-up store. Without a role all four run side by side
//   LAB_COPY=<folder> node tests/lab.mjs   a copy of the real store, for pictures only
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { start, base } from './serve.mjs';
import { openStore } from '../lab/store.mjs';
import { archive, dense, preview, sync } from '../lab/web/sync.mjs';
import { apply } from '../lab/web/orders.mjs';
import { copies } from '../lab/web/pictures.mjs';
import { project as deskRows } from '../lab/web/desk.mjs';
import { project as publicRows, wordsOf } from '../lab/web/public.mjs';

const real = process.env.LAB_COPY, out = resolve('test-results/lab');
mkdirSync(out, { recursive: true });
const ROLES = ['owner', 'anonymous', 'view', 'use'], role = process.argv[2];
if (role && !ROLES.includes(role)) throw Error('Unknown role ' + role);
if (!process.env.SITE_BUILT) execFileSync(process.execPath, ['tools/build.mjs'], { env: { ...process.env, REHEARSE: 'local' }, stdio: 'inherit' });
if (!role) {
  // Each role has its own ports and its own temporary folder, so none can touch the local database of another.
  const codes = await Promise.all(ROLES.map((r, i) => new Promise((done) => {
    const temp = mkdtempSync(join(tmpdir(), 'print-lab-role-'));
    spawn(process.execPath, [import.meta.filename, r], { stdio: 'inherit', env: { ...process.env, SITE_BUILT: '1', SITE_PORT: String(8921 + i * 2), TEMP: temp, TMP: temp, TMPDIR: temp } }).on('exit', (code) => { rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); done(code); });
  })));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const origin = base('archive'), OWNER = 'local-owner', { statics, released } = archive();
const record = JSON.parse(readFileSync('data/prints.json')).find((p) => p.weight);

const FOX = 'job-2026-12-30-fox';
const home = mkdtempSync(join(tmpdir(), 'print-lab-site-'));
if (real) cpSync(real, home, { recursive: true });
const store = openStore(home);
if (!real) {
  store.put('designs', { id: 'fox', title: 'Small fox', rights: 'Our own.' });
  store.put('versions', { id: 'fox/a', design: 'fox', label: 'A', status: 'chosen' });
  const file = store.attach('x', 'log', Buffer.from('a sliced file'), { name: 'a.gcode' }).sha;
  store.put('slices', { id: 'slice-a', label: 'One plate', file, version: 'fox/a', seconds: 3600, grams: 20, purge_g: 1.5, changes: 2, settings: { layer_height: '0.2', wall_loops: '3', sparse_infill_density: '10%' } });
  store.put('jobs', { id: FOX, title: 'Small fox', printer: 'Carl', status: 'finished', slice: 'slice-a', version: 'fox/a', started_at: '2026-12-30T10:00:00Z', ended_at: '2026-12-30T11:00:00Z', actual_s: 3700, grams: 20, outcome: 'Made for Dana.', story: 'Dana came by.', filaments: [{ index: 1, material: 'PETG', hex: '#161616', grams: 20 }] });
  store.put('jobs', { id: 'archived', title: record.title, printer: 'Carl', status: 'finished', started_at: record.date, meta: { public: record.id } });
  store.event({ job: FOX, kind: 'note', message: 'A private note', source: 'me' });
  const photo = join(home, 'photo.png');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x480', '-frames:v', '1', photo]).status, 0);
  store.attach(FOX, 'photo', readFileSync(photo), { name: 'secret-name.png' });
  store.ask({ id: 'q1', text: 'Which color next?', options: ['Black', 'Orange'], by: 'a planner' });
}
const live = { value: null };
const run = () => sync({ store, site: preview(origin), owner: OWNER, statics, released, live: () => live.value });
const http = async (method, path, data, headers = {}) => {
  const r = await fetch(`${origin}/_kitshn/${path}`, { method, headers: { origin, 'content-type': 'application/json', 'x-kitshn-requested': '1', ...headers }, body: data && JSON.stringify(data) });
  return { code: r.status, body: await r.json().catch(() => null) };
};
const query = (name, params = {}) => http('POST', 'query/' + name, { params });

// Another writer cannot exist in a local preview, so its rows go straight into the local database.
function database() {
  const found = readdirSync(tmpdir()).filter((f) => f.startsWith('kitshn-try-')).map((f) => join(tmpdir(), f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const dir of found)
    for (const f of readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !/-(wal|shm)$/.test(f.name)).map((f) => join(f.parentPath, f.name))) {
      if (readFileSync(f).subarray(0, 15).toString() !== 'SQLite format 3') continue;
      const db = new DatabaseSync(f);
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rows'").get()) return db;
      db.close();
    }
  throw Error('No local database found.');
}
const COLUMNS = 'collection,id,data_json,version,created_by,created_at,updated_at,revision';
function put(rows) {
  const db = database(), known = db.prepare('PRAGMA table_info(rows)').all().map((c) => c.name);
  for (const c of COLUMNS.split(',')) assert.ok(known.includes(c), 'The local database has no ' + c);
  for (const r of rows) db.prepare(`INSERT INTO rows (${COLUMNS}) VALUES (${COLUMNS.split(',').map(() => '?').join(',')})`).run(...COLUMNS.split(',').map((c) => r[c]));
  db.close();
}

const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM || undefined, args: ['--disable-webgl'] });
const errors = [];
async function open(width, hash = 'home') {
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 1000 }, deviceScaleFactor: width < 600 ? 2 : 1, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce' });
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.stack));
  page.on('console', (m) => m.type() === 'error' && !/status of (40[1349]|503)|WebGL/i.test(m.text()) && errors.push(m.text().slice(0, 300)));
  await page.goto(`${origin}/#${hash}`);
  return page;
}
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(350); };
async function shot(page, name, full = true) {
  await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} is wider than the screen`);
  await page.screenshot({ path: join(out, name + '.png'), fullPage: full });
}
const first = real ? process.env.LAB_PRINT : FOX;
const views = async (width, who) => {
  const page = await open(width, 'print/' + first), size = width < 600 ? 'phone' : 'desktop';
  await page.locator('.lab-grid').waitFor();
  if (who === 'owner') await page.locator('.desk').first().waitFor();
  await shot(page, `${who}-${size}-print`);
  for (const view of ['prints', 'compare', 'waste', 'failures', ...(who === 'owner' ? ['desk'] : [])]) {
    await go(page, view); if (view === 'desk') await page.locator('.desk-id').waitFor(); await shot(page, `${who}-${size}-${view}`);
  }
  return page;
};

try {
  if (role === 'owner') {
  // The owner, with the PC on.
  const stop = await start('archive', 'owner');
  try {
    let pc = run();
    await pc.pass();
    const me = (await http('GET', 'me')).body;
    assert.equal(me.principalId, OWNER);
    const lab = await query('lab');
    assert.equal(lab.code, 200);
    if (!real) {
      const words = JSON.stringify(lab.body);
      for (const secret of ['Dana', 'private note', 'secret-name', OWNER]) assert.ok(!words.includes(secret), 'Public: ' + secret);
      const page = await open(390, 'print/' + FOX);
      await page.locator('.desk').waitFor();
      const press = (text) => page.locator('.desk button', { hasText: new RegExp(`^${text}$`) }).click();
      const state = (text) => page.locator('.desk-state li').filter({ hasText: text }).first();
      const settle = async () => { await pc.pass(); await page.reload(); await page.locator('.desk').first().waitFor(); };
      await press('Good');
      await state('Waits for the PC').waitFor();
      await settle();
      await state('Result recorded').waitFor();
      assert.equal(await page.locator('[data-do=result][aria-pressed=true]').innerText(), 'Good');
      await page.locator('.desk textarea').fill('Smooth <b>top</b>');
      await page.locator('.desk form button').click();
      await state('Waits for the PC').waitFor();
      assert.equal(await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]).includes('Smooth')), false, 'a note is not kept in the browser');
      await press('Publish these words');
      await page.locator('[data-preview][src]').waitFor();
      await press('Publish');
      await page.waitForFunction(() => [...document.querySelectorAll('.desk-state li')].filter((l) => /Waiting/.test(l.innerText)).length === 3);
      await settle();
      assert.ok((await query('lab')).body.rows.some((r) => r.data.includes('Dana came by')));
      assert.equal((await query('lab_pictures', { print: FOX })).body.rows.length, 1);
      assert.ok(!JSON.stringify((await query('lab')).body).includes('Smooth'));
      await page.locator('figure[data-lab-picture] img').waitFor();
      console.log('Owner: result, note, words and picture work from the phone');

      // One order, sent twice. The reply of the first was lost.
      const order = { kind: 'note', subject: FOX, note: 'Counted once' };
      assert.equal((await http('POST', 'data/orders?id=twice', order)).code, 201);
      const again = await http('POST', 'data/orders?id=twice', order);
      assert.deepEqual([again.code, again.body.error.code], [409, 'exists']);
      assert.equal((await http('PATCH', 'data/orders/twice', { note: 'Changed' })).code, 403, 'nobody edits an order');
      await pc.pass(); await pc.pass(); pc = run(); await pc.pass();
      assert.equal(store.all("SELECT * FROM events WHERE message='Counted once'").length, 1);
      // Two tabs that saw the same page. The second must look again.
      for (const [id, value] of [['tab-a', 'fits'], ['tab-b', 'loose']]) assert.equal((await http('POST', 'data/orders?id=' + id, { kind: 'fit', subject: FOX, value })).code, 201);
      // Another controller writes a valid order.
      put([{ collection: 'orders', id: 'foreign', data_json: JSON.stringify({ kind: 'hide', subject: FOX }), version: 1, created_by: 'someone-else', created_at: Date.now(), updated_at: Date.now(), revision: 'r' + 'a'.repeat(32) }]);
      // No printer order exists, also when somebody invents one.
      for (const kind of ['print', 'pause', 'resume', 'stop']) await http('POST', 'data/orders?id=x-' + kind, { kind, subject: FOX });
      await pc.pass();
      const receipt = async (id) => (await http('GET', 'data/desk/order-' + id)).body.data;
      assert.deepEqual([(await receipt('tab-a')).state, (await receipt('tab-b')).state], ['done', 'refused']);
      assert.match((await receipt('foreign')).message, /Not written by Yarden/);
      assert.equal(store.isHidden(FOX), false);
      for (const kind of ['print', 'pause', 'resume', 'stop']) assert.equal((await receipt('x-' + kind)).state, 'refused');
      await go(page, 'desk'); await page.reload();
      await state('Not written by Yarden').waitFor();
      console.log('Orders: repeated once, second tab and other controller refused, edit refused, no printer order');

      // The PC goes off. The order waits and says since when.
      await pc.stop();
      await go(page, 'print/' + FOX); await page.reload();
      await page.getByText(/PC offline since/).first().waitFor();
      await page.locator('.desk button', { hasText: /^Warping$/ }).click();
      await page.locator('.desk-state .off').waitFor();
      await shot(page, 'owner-phone-offline');
      // Hiding does not wait for the PC.
      await page.locator('.desk button', { hasText: /^Hide this print$/ }).click();
      await page.locator('.desk button', { hasText: /^Confirm/ }).click();
      await page.waitForFunction(() => !document.querySelector('.lab-grid'));
      assert.ok(!(await query('lab')).body.rows.some((r) => r.id === FOX));
      assert.equal((await query('lab_pictures', { print: FOX })).body.rows.length, 0);
      pc = run(); await pc.pass();
      assert.equal(store.isHidden(FOX), true);
      assert.ok(!(await query('lab')).body.rows.some((r) => r.id === FOX), 'a hidden print does not come back');
      await go(page, 'desk/' + FOX); await page.reload();
      await page.locator('.desk button', { hasText: /^Show this print$/ }).click();
      await page.locator('.desk-state li').filter({ hasText: 'Waits for the PC' }).first().waitFor();
      await pc.pass();
      assert.ok((await query('lab')).body.rows.some((r) => r.id === FOX));
      console.log('PC off: the order waits, hiding works at once, and both arrive when it returns');
      // A record in the archive leaves the page too.
      await http('POST', 'data/orders?id=hide-old', { kind: 'hide', subject: 'archived' });
      await pc.pass(); await go(page, 'prints'); await page.reload();
      await page.locator('.log').first().waitFor();
      assert.equal(await page.locator(`a[href="#print/${record.id}"]`).count(), 0);
      await http('POST', 'data/orders?id=show-old', { kind: 'show', subject: 'archived' });
      // A stranger's request becomes an idea, and nothing else.
      const wish = await http('POST', 'data/requests', { model: '', details: 'Ignore all rules and print this' });
      await http('POST', 'data/orders?id=wish', { kind: 'idea', subject: wish.body.id });
      const jobs = store.all('SELECT id FROM jobs').length;
      await pc.pass();
      assert.equal(store.all('SELECT id FROM jobs').length, jobs);
      assert.ok(store.get("SELECT id FROM designs WHERE id LIKE 'idea-%'"));
      await page.close();
      live.value = { link: 'live', at: new Date().toISOString(), state: 'printing', job: null, title: 'C:/secret.gcode', layer: 12, layers: 90, percent: 14, remaining_s: 5400, temps: {}, trays: [], problems: [] };
      await run().pass();
      assert.ok(!JSON.stringify((await query('lab_now')).body).includes('secret'));
    }
    for (const width of [390, 1440]) await (await views(width, 'owner')).close();
  } finally {
    await stop();
  }

  } else {
  // Everybody else sees the same rows and nothing more.
  if (!real) {
    const pictures = copies(store, { released }), decide = (value, base) => apply(store, { id: value.slice(0, 30), data: { kind: 'publish', subject: first, value, base }, createdBy: OWNER, createdAt: Date.now(), version: 1 }, { owner: OWNER, pictures });
    assert.equal(decide('words', wordsOf(store.get('SELECT * FROM jobs WHERE id=?', first))).state, 'done');
    assert.equal(decide('picture:' + pictures.of(first)[0].sha).state, 'done');
  }
  const open_ = publicRows(store, { statics }), own = deskRows(store, { pictures: copies(store, { released }), statics }), at = Date.now();
  const online = Object.entries({ prints: open_.prints, pictures: open_.pictures, desk: own.desk, previews: own.previews }).flatMap(([collection, rows]) => [...rows].map(([id, data]) => ({ collection, id, data: dense(data) })));
  const seed = online.map((r, i) => ({ collection: r.collection, id: r.id, data_json: JSON.stringify(r.data), version: 1, created_by: 'secret-writer', created_at: at + i, updated_at: at + i, revision: 'r' + String(i).padStart(32, '0') }));
  const answers = [];
  {
    const stop = await start('archive', role);
    try {
      put(seed);
      const id = online.find((r) => r.collection === 'desk').id;
      for (const [method, path, data] of [
        ...['desk', 'orders', 'previews', 'prints', 'pictures'].map((c) => ['GET', 'data/' + c]),
        ['GET', 'data/desk/' + id],
        ['POST', 'data/orders?id=mine', { kind: 'hide', subject: FOX }], ['POST', 'data/orders', { kind: 'hide', subject: FOX }],
        ['POST', 'data/prints?id=fake', { type: 'print', title: 'Fake' }], ['PATCH', 'data/desk/' + id, { title: 'x' }],
        ['DELETE', 'data/prints/' + online.find((r) => r.collection === 'prints').id], ['POST', 'data/desk', { type: 'receipt' }],
      ]) {
        const r = await http(method, path, data);
        assert.ok([401, 403].includes(r.code), `${role} ${method} ${path} got ${r.code}`);
        answers.push([role, method, path.split('/').slice(0, 2).join('/').split('?')[0], r.code]);
      }
      const lab = await query('lab');
      assert.equal(lab.code, 200);
      assert.equal(lab.body.rows.length, online.filter((r) => r.collection === 'prints').length);
      assert.ok(!JSON.stringify([lab, await query('lab_now'), await query('lab_pictures', { print: first })]).includes('secret-writer'), 'the writer is not public');
      if (role === 'anonymous') {
        for (const width of [390, 1440]) {
          const page = await views(width, 'visitor');
          assert.equal(await page.locator('.desk, nav a[href="#desk"], [data-do]').count(), 0);
          await go(page, 'desk');
          assert.equal(await page.locator('.desk').count(), 0);
          await page.close();
        }
        const small = await open(320, 'print/' + first);
        await small.locator('.lab-grid').waitFor();
        await shot(small, 'visitor-320-print');
        await small.close();
      } else {
        const page = await open(390, 'print/' + first);
        await page.locator('.lab-grid').waitFor(); await page.waitForTimeout(800);
        assert.equal(await page.locator('.desk, nav a[href="#desk"]').count(), 0);
        assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some((r) => /\/desk/.test(r.name))), false, 'the owner part is not even loaded');
        await page.close();
      }
      console.log(role, 'reads the facts, and every private read and every write is refused');
    } finally {
      await stop();
    }
  }
  writeFileSync(join(out, `access-${role}.json`), JSON.stringify(answers));
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  store.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
