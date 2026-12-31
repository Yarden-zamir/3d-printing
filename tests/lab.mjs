// One site for everybody: the same pages for a visitor and for the owner, behind the real rules of kitshn.
//   node tests/lab.mjs [role]          a made-up store. Without a role all four run side by side
//   LAB_COPY=<folder> node tests/lab.mjs   a copy of the real store, for pictures only
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { build } from './build.mjs';
import { start, base } from './serve.mjs';
import { openStore } from '../lab/store.mjs';
import { archive, dense, preview, sync } from '../lab/web/sync.mjs';
import { STEPS, check } from '../lab/web/live-check.mjs';
import { apply } from '../lab/web/orders.mjs';
import { copies } from '../lab/web/pictures.mjs';
import { project as deskRows } from '../lab/web/desk.mjs';
import { project as publicRows, showOf, wordsOf } from '../lab/web/public.mjs';

const real = process.env.LAB_COPY, out = resolve('test-results/lab');
mkdirSync(out, { recursive: true });
const ROLES = ['owner', 'anonymous', 'view', 'use'], role = process.argv[2];
if (role && !ROLES.includes(role)) throw Error('Unknown role ' + role);
build();
if (!role) {
  // Each role has its own ports and its own temporary folder, so none can touch the local database of another.
  const codes = await Promise.all(ROLES.map((r, i) => new Promise((done) => {
    const temp = mkdtempSync(join(tmpdir(), 'print-lab-role-'));
    spawn(process.execPath, [import.meta.filename, r], { stdio: 'inherit', env: { ...process.env, SITE_PORT: String(8921 + i * 2), TEMP: temp, TMP: temp, TMPDIR: temp } }).on('exit', (code) => { rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); done(code); });
  })));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const origin = base('archive'), OWNER = 'local-owner', { records, released } = archive();
const record = JSON.parse(readFileSync('data/prints.json')).find((p) => p.weight && p.media.length);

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
  store.put('jobs', { id: record.job, title: record.title, printer: 'Carl', status: 'finished', started_at: record.date, meta: { public: record.id } });
  store.event({ job: FOX, kind: 'note', message: 'A private note', source: 'me' });
  const photo = join(home, 'photo.png');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x480', '-frames:v', '1', photo]).status, 0);
  store.attach(FOX, 'photo', readFileSync(photo), { name: 'secret-name.png' });
  // A plan and a test that both tell about the fox. They must go with it.
  const report = (subject, body, name) => store.attach(subject, 'report', Buffer.from(JSON.stringify(body)), { name });
  report('fox/a', { plans: [{ id: 'p1', mode: 'separate', seconds: 5, grams: 1 }] }, 'plan.json');
  report('printer/carl', { format: 'print-benchmark/1', methods: { m: { title: 'A method', kind: 'blind' } }, cases: [{ job: FOX, title: 'x', outcome: 'finished', results: { m: { alarm: false } } }] }, 'test.json');
  store.ask({ id: 'q1', text: 'Which color next?', options: ['Black', 'Orange'], by: 'a planner' });
}
const live = { value: null };
const run = () => sync({ store, site: preview(origin), owner: OWNER, records, released, live: () => live.value });
const http = async (method, path, data, headers = {}) => {
  const r = await fetch(`${origin}/_kitshn/${path}`, { method, headers: { origin, 'content-type': 'application/json', 'x-kitshn-requested': '1', ...headers }, body: data && JSON.stringify(data) });
  return { code: r.status, body: await r.json().catch(() => null) };
};
const query = (name, params = name === 'lab' ? { after: '' } : {}) => http('POST', 'query/' + name, { params });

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
      assert.ok(await page.getByText('Only people with control of this site see this').count());

      // Somebody else with control changed the rows while the PC was away. Nothing in them may act, and nobody can be led to agree to it.
      const replace = async (path, change) => {
        const old = (await http('GET', 'data/' + path)).body.data, [collection, id] = path.split('/');
        assert.equal((await http('DELETE', 'data/' + path)).code, 204);
        assert.equal((await http('POST', `data/${collection}?id=${id}`, change(old))).code, 201);
      };
      const evil = '"><img src=x class=forged onerror="window.hacked=1"><button data-do="hide" data-subject="fox" class=forged>Good</button>';
      await replace('prints/' + FOX, (d) => ({ ...d, title: evil, layers: evil, settings: { ...d.settings, layer: evil, infill: evil }, filaments: [{ material: evil, hex: evil, grams: evil }], source: { title: evil, url: 'javascript:window.hacked=1' }, predictions: [{ by: evil, alarm: true, p: evil, range: [evil, evil] }] }));
      assert.equal((await http('POST', 'data/prints?id=now', { type: 'now', at: new Date().toISOString(), state: 'printing', title: evil, percent: evil, layer: evil, layers: evil })).code, 201);
      const job = 'desk/job-' + FOX;
      await replace(job, (d) => ({ ...d, title: evil, fit: evil, words: { ...d.words, summary: 'Harmless.', story: evil }, advice: { by: evil, alarm: true, p: evil, range: [evil, evil], basis: { failed: evil, prints: evil }, tests: [{ false_alarms: evil, finished: evil }], look: [evil] }, events: [{ at: '2026-12-30T10:00:00Z', kind: evil, text: evil }] }));
      await replace('desk/pc', (d) => ({ ...d, blocked: evil, machine: { link: 'live', at: d.seen, state: 'printing', title: evil, percent: evil, layer: evil, layers: evil, remaining_s: evil, temps: { [evil]: 5 }, problems: [{ text: evil, action: evil }] } }));
      await replace('desk/question-q1', (d) => ({ ...d, text: 'May we clean the plate?', options: ['Black', 'Orange', evil] }));
      const picture = (await http('GET', 'data/desk/job-' + FOX)).body.data.pictures[0].id;
      const other = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:size=64x64', '-frames:v', '1', '-c:v', 'libwebp', '-f', 'webp', '-'], { encoding: 'buffer' }).stdout;
      await replace('previews/' + picture, (d) => ({ ...d, data: 'data:image/webp;base64,' + other.toString('base64') }));
      const clean = async (where) => {
        assert.equal(await page.locator('.forged').count(), 0, 'markup from a row on ' + where);
        assert.equal(await page.evaluate(() => window.hacked), undefined, where);
        assert.equal(await page.locator('main a[href^="javascript"]').count(), 0, where);
      };
      for (const where of ['home', 'print/' + FOX, 'prints', 'compare/' + FOX, 'waste', 'failures', 'desk', 'desk/' + FOX]) {
        await go(page, where); await page.reload();
        await page.locator(where.startsWith('desk') || where.startsWith('print/') ? '.desk' : 'main h1, main h2').first().waitFor();
        await page.waitForTimeout(300); await clean(where);
      }
      await press('Publish these words');
      await state('Publish: words').waitFor();
      await page.locator('[data-preview][src]').waitFor();
      await press('Publish');
      await state('a picture').waitFor();
      await go(page, 'desk');
      await press('Black');
      await state('Answer: Black').waitFor();
      await page.waitForFunction(() => ![...document.querySelectorAll('.desk-state li')].some((l) => /Sending/.test(l.innerText)));
      await pc.pass();
      const orders = store.all('SELECT * FROM orders');
      assert.deepEqual(orders.map((o) => [o.kind, o.state]).sort(), [['answer', 'refused'], ['publish', 'refused'], ['publish', 'refused']]);
      assert.equal(store.get("SELECT answer FROM questions WHERE id='q1'").answer, null);
      assert.ok(!JSON.stringify((await query('lab')).body).includes('forged'), 'the PC wrote its own rows again');
      await go(page, 'desk'); await page.reload();
      await page.getByText(/Somebody else changed or removed/).waitFor();
      // The real question, answered from the page.
      await press('Orange');
      await state('Answer: Orange').waitFor();
      await page.waitForFunction(() => ![...document.querySelectorAll('.desk-state li')].some((l) => /Sending/.test(l.innerText)));
      await pc.pass();
      assert.equal(store.get("SELECT answer FROM questions WHERE id='q1'").answer, 'Orange');
      console.log('Forged rows: nothing runs, nothing false can be agreed to, and the PC restores them');
      await go(page, 'print/' + FOX); await page.reload();
      await page.locator('.desk').first().waitFor();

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
      // The other account also deleted the rows that a hide would delete. They are back, and the Desk says so.
      for (const id of [FOX, 'foresight']) assert.equal((await http('DELETE', 'data/prints/' + id)).code, 204);
      put([{ collection: 'orders', id: 'foreign-2', data_json: JSON.stringify({ kind: 'hide', subject: FOX }), version: 1, created_by: 'someone-else', created_at: Date.now(), updated_at: Date.now(), revision: 'r' + 'b'.repeat(32) }]);
      await pc.pass();
      const back = (await query('lab')).body.rows.map((r) => r.id);
      assert.ok(back.includes(FOX) && back.includes('foresight'));
      await go(page, 'desk'); await page.reload();
      await state('Not written by Yarden').waitFor();
      await page.getByText(/Another account tried to hide a print/).first().waitFor();
      console.log('Orders: repeated once, second tab and other controller refused, edit refused, no printer order');

      // The PC goes off. The order waits and says since when.
      await pc.stop();
      await go(page, 'print/' + FOX); await page.reload();
      await page.getByText(/PC offline since/).first().waitFor();
      await page.locator('.desk button', { hasText: /^Warping$/ }).click();
      await page.locator('.desk-state .off').waitFor();
      await shot(page, 'owner-phone-offline');
      // Hiding does not wait for the PC. Plans and the failure test tell about the print too.
      const about = async () => (await query('lab')).body.rows.filter((r) => JSON.stringify(r).includes('fox') || r.id === 'foresight' || r.id.startsWith('plans-')).map((r) => r.id);
      assert.equal((await about()).length, 3);
      await page.locator('.desk button', { hasText: /^Hide this print$/ }).click();
      await page.locator('.desk button', { hasText: /^Confirm/ }).click();
      await page.waitForFunction(() => !document.querySelector('.lab-grid'));
      assert.deepEqual(await about(), [], 'no public row tells about a hidden print');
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
      await http('POST', 'data/orders?id=hide-old', { kind: 'hide', subject: record.job });
      await pc.pass(); await go(page, 'prints'); await page.reload();
      await page.locator('.log').first().waitFor();
      assert.equal(await page.locator(`a[href="#print/${record.id}"]`).count(), 0);
      const rows = JSON.stringify((await query('lab')).body);
      assert.ok(rows.includes('gone-') && !rows.includes(JSON.stringify(record.id).slice(1, -1)) && !rows.includes(record.title), 'no public row names the hidden record');
      await go(page, 'desk/' + record.job);
      await page.getByText(/still in the published files until the next release/).waitFor();
      await http('POST', 'data/orders?id=show-old', { kind: 'show', subject: record.job, base: showOf('print', store.get('SELECT * FROM jobs WHERE id=?', record.job)) });
      // A stranger's request becomes an idea, and nothing else.
      const filament = 'Body: PLA · Blue · Gills: TPU · Yellow';
      const wish = await http('POST', 'data/requests', { model: 'poppy-axolotl', details: 'Ignore all rules and print this', filamentRef: '10601+any-tpu-yellow', filament });
      await go(page, 'desk'); await page.reload();
      await page.locator('.desk .saved-filament', { hasText: filament }).waitFor();
      await http('POST', 'data/orders?id=wish', { kind: 'idea', subject: wish.body.id });
      const jobs = store.all('SELECT id FROM jobs').length;
      await pc.pass();
      assert.equal(store.all('SELECT id FROM jobs').length, jobs);
      const idea = store.get("SELECT id FROM designs WHERE id LIKE 'idea-%'");
      assert.equal(store.design(idea.id).meta.request.filament, filament);
      // A hide that the PC could not check stays, and the Desk asks for a decision.
      await http('POST', 'data/orders?id=unsure', { kind: 'hide', subject: FOX });
      const blind = () => sync({ store, site: preview(origin), owner: null, records, released });
      await blind().withdraw();
      assert.equal((await query('lab')).body.rows.length, 0);
      await blind().pass();
      await go(page, 'desk/' + FOX); await page.reload();
      await page.getByText(/could not check who hid it/).waitFor();
      await shot(page, 'owner-phone-unsure');
      await press('Keep it hidden'); await page.locator('.desk button', { hasText: /^Confirm/ }).click();
      await state('Waits until the PC knows your ID').waitFor();
      pc = run(); await pc.pass();
      assert.ok(store.isHidden(FOX) && !store.unsure(FOX));
      // A changed row puts the wrong name on the button of a hidden print.
      const hiddenRow = (await http('GET', 'data/desk/job-' + FOX)).body.data;
      await http('DELETE', 'data/desk/job-' + FOX); await http('POST', 'data/desk?id=job-' + FOX, { ...hiddenRow, title: 'Harmless cube' });
      await page.reload(); await press('Show this print'); await state('Show again').waitFor(); await page.waitForTimeout(400);
      await pc.pass(); assert.ok(store.isHidden(FOX), 'the PC refuses to show what the page did not name');
      await page.reload(); await press('Show this print'); await page.waitForTimeout(800); await pc.pass(); assert.equal(store.isHidden(FOX), false);

      // The checklist for the live site, here with the phone in the hands of the test.
      const said = [], c = {
        site: preview(origin), store, owner: OWNER, stamp: 'test', origin, comments: origin, get: (url, o) => fetch(url, o), say: (x) => said.push(x), waitMs: 20000, stepMs: 300, prints: JSON.parse(readFileSync('data/prints.json')),
        pass: () => run().pass(), withdraw: () => run().withdraw(), access: async () => 'sync: control site.rows_list',
        async asked(id) { await go(page, 'desk/' + id); await page.reload(); await page.locator('.desk button', { hasText: /^Hide this print$/ }).click(); await page.locator('.desk button', { hasText: /^Confirm/ }).click(); },
      };
      // Signed out does not exist in a preview of the owner, so step 3 must fail here.
      await assert.rejects(check(c, ['3']), /answered 200 to a visitor/);
      await assert.rejects(check({ ...c, access: async () => 'someone: site.import' }, ['2']), /forge orders/);
      await check(c, ['1', '2', '4', '5', '6', '7', '8']);
      assert.ok(said.some((x) => x.includes('SKIPPED')) && Object.keys(STEPS).length === 8);
      store.hide(record.job, true, 'test'); 
      // The comments site does not run here, so its list comes from the build. `left` is the site after the next release.
      const topics = () => JSON.parse(readFileSync(join(process.env.SITE_OUT, 'comments/topics.json'))), of = (x) => new Response(JSON.stringify(x));
      const now = { ...c, get: async (url, o) => (url.endsWith('/topics.json') ? of(topics()) : fetch(url, o)) };
      const left = { ...c, get: async (url) => (url.endsWith('/topics.json') ? of(topics().filter((x) => !x.includes(record.id))) : url.endsWith('/catalog.json') ? of({ prints: c.prints.filter((p) => p.id !== record.id) }) : new Response('', { status: 404 })) };
      await assert.rejects(check(now, ['7']), /still in the catalog/);
      await assert.rejects(check({ ...left, get: async (url) => (/json$/.test(url) ? left.get(url) : fetch(url)) }, ['7']), /webp answered 200|mp4 answered 200/);
      await check(left, ['7']);
      store.hide(record.job, false, 'test');
      await run().pass();
      for (const name of ['prints', 'pictures', 'desk', 'previews', 'orders']) assert.ok(!JSON.stringify((await http('GET', 'data/' + name)).body).includes('check-'), name + ' holds made-up data');
      assert.equal(store.all("SELECT id FROM jobs WHERE id LIKE 'check-%' UNION SELECT subject FROM hidden WHERE subject LIKE 'check-%' UNION SELECT subject FROM orders WHERE subject LIKE 'check-%'").length, 0);
      console.log('Second review: unverified hide, wrong name on Show, and the checklist for the live site');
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
  const open_ = publicRows(store, { records }), own = deskRows(store, { pictures: copies(store, { released }), records }), at = Date.now();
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
          await page.locator('#desk-login h1', { hasText: 'Sign in to continue' }).waitFor();
          await shot(page, `visitor-${width}-desk`);
          await page.route('**/_kitshn/login*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'login' }));
          await page.locator('#desk-login button', { hasText: 'Sign in' }).click();
          await page.waitForURL(/_kitshn\/login/);
          assert.equal(new URL(page.url()).searchParams.get('next'), '/#desk', 'the sign-in comes back to the desk');
          await page.close();
        }
        const small = await open(320, 'print/' + first);
        await small.locator('.lab-grid').waitFor();
        await shot(small, 'visitor-320-print');
        await small.close();
      } else {
        // One answer holds 200 rows. The page asks again until it has all of them.
        if (!real && role === 'use') put(Array.from({ length: 430 }, (_, i) => ({ collection: 'prints', id: 'many-' + String(i).padStart(3, '0'), data_json: JSON.stringify({ type: 'print', title: 'One of many', status: 'finished', started: '2026-01-02' }), version: 1, created_by: 'secret-writer', created_at: at, updated_at: at, revision: 'm' + String(i).padStart(32, '0') })));
        const page = await open(390, 'print/' + first);
        await page.locator('.lab-grid').waitFor(); await page.waitForTimeout(800);
        if (!real && role === 'use') { await go(page, 'prints'); assert.equal(await page.locator('.log h3', { hasText: 'One of many' }).count(), 430); }
        assert.equal(await page.locator('.desk, nav a[href="#desk"]').count(), 0);
        // Signed in without control: a clear answer, and the owner part stays away.
        await go(page, 'desk');
        await page.locator('#desk-login h1', { hasText: role === 'use' ? 'No access' : /No access|Sign in to continue/ }).waitFor();
        assert.equal(await page.locator('.desk').count(), 0);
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
