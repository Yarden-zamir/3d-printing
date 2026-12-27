import { testThree } from './three.mjs';
import { preparingTwice, offlineDuringCheck, changesWhileReading } from './session.mjs';
import { materialPages, checkOwnerPath } from './material-pages.mjs';
import { attachmentChecks, attachmentRecovery } from './attachments.mjs';
import { testOrbit } from './orbit.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import {
  mkdirSync,
  readFileSync,
  existsSync,
  mkdtempSync,
  copyFileSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { join, resolve, extname, sep, dirname } from 'node:path';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { setTimeout as pause } from 'node:timers/promises';
const ports = { archive: 8911, comments: 8912 };
const base = (app) => 'http://127.0.0.1:' + ports[app];
const targets = ['cases', 'studies', 'published-models'].flatMap((name) =>
  JSON.parse(readFileSync('data/' + name + '.json')),
).length;
const log = JSON.parse(readFileSync('data/prints.json'));
const sources = JSON.parse(readFileSync('data/sources.json'));
const published = new Set(JSON.parse(readFileSync('data/published-models.json')).map((m) => m.id));
const linkedKeys = Object.keys(sources).filter(
  (key) => sources[key].standalone && log.some((p) => key in p.outcomes),
);
// A printed design without a photo yet leads with its 3D model.
// These designs have no 3D model here. Their card opens the print record.
const pageless = linkedKeys.filter((key) => !published.has(key));
const photoKeys = linkedKeys.filter((key) => published.has(key) && log.some((p) => key in p.outcomes && p.media.length));
const testOut = resolve('test-results');
mkdirSync(testOut, { recursive: true });
execFileSync(process.execPath, ['tools/build.mjs'], {
  env: { ...process.env, REHEARSE: 'local' },
  stdio: 'inherit',
});
const types = {
  '.bin': 'application/octet-stream',
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
};
async function start(app, identity, cwd) {
  const root = resolve('.local/preview', app);
  const upstream = createServer((req, res) => {
    const path = new URL(req.url, 'http://test').pathname;
    const file = join(root, path === '/' ? 'index.html' : path);
    if (!file.startsWith(root + sep) || !existsSync(file) || !types[extname(file)]) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': types[extname(file)] }).end(readFileSync(file));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const child = spawn(
    'kitshn',
    [
      'try',
      '--app',
      app,
      '--port',
      String(ports[app]),
      '--upstream',
      'http://127.0.0.1:' + upstream.address().port,
    ],
    { cwd, env: { ...process.env, KITSHN_TRY_AS: identity }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let log = '';
  child.stdout.on('data', (s) => (log += s));
  child.stderr.on('data', (s) => (log += s));
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit');
      child.kill('SIGINT');
      await done;
    }
    upstream.closeAllConnections();
    upstream.close();
  };
  const end = Date.now() + 60000;
  while (Date.now() < end && child.exitCode === null) {
    if (log.includes(' runs at ')) return stop;
    await pause(120);
  }
  await stop();
  throw Error('Local Kitshn did not start. ' + log.slice(-1000));
}
// Check the actual recipe against the local Kitshn runtime without filling a 512 MiB store.
async function checkUploadBudget() {
  const dir = mkdtempSync(resolve('.local/quota-'));
  let close;
  try {
    for (const file of [
      'kitshn.recipe.ts',
      'tools/attachment-queries.js',
      'site/shared/core.js',
      'data/cases.json',
      'data/studies.json',
      'data/published-models.json',
      'data/prints.json',
    ]) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      copyFileSync(file, join(dir, file));
    }
    const limits = JSON.parse(readFileSync('data/file-limits.json'));
    writeFileSync(
      join(dir, 'data/file-limits.json'),
      JSON.stringify({ ...limits, perFileBytes: 10, siteBytes: 16 }),
    );
    close = await start('archive', 'use', dir);
    const origin = base('archive');
    const upload = (bytes) =>
      fetch(origin + '/_kitshn/uploads', {
        method: 'POST',
        headers: {
          origin,
          'x-kitshn-filename': 'sample.stl',
          'x-kitshn-requested': '1',
          'content-type': 'application/octet-stream',
        },
        body: Buffer.alloc(bytes),
      });
    assert.ok((await upload(10)).ok);
    assert.ok((await upload(6)).ok);
    const over = await upload(1);
    assert.equal(over.status, 413);
    assert.equal((await over.json()).error.code, 'too-large');
    console.log('The shared upload cap accepts its exact limit and refuses the next byte.');
  } finally {
    await close?.();
    rmSync(dir, { recursive: true, force: true });
  }
}
async function api(app, method, path, data, noToken = false) {
  const url = base(app);
  const headers = { 'content-type': 'application/json', origin: url };
  if (!noToken) headers['x-kitshn-requested'] = '1';
  const res = await fetch(url + '/_kitshn/' + path, {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  return { code: res.status, body: await res.json().catch(() => null) };
}
async function verify(app, role) {
  const isA = app === 'archive',
    key = isA ? 'requests' : 'comments';
  const dest = 'data/' + key;
  const form = isA
    ? { details: 'A private request', model: 'daybreak' }
    : { topic: 'model-daybreak', body: 'Test comment', alias: 'Maker' };
  const probe = () =>
    api(app, 'POST', isA ? 'query/mine' : 'query/conversation', {
      params: isA ? {} : { topic: form.topic, before: Number.MAX_SAFE_INTEGER, tie: 'z' },
    });
  const created = await api(app, 'POST', dest, form);
  if (isA && role !== 'paused' && role !== 'expired') {
    for (const scope of ['request_access', 'inbox_access']) {
      const check = await api(app, 'POST', 'query/' + scope, { params: {} });
      if (role === 'owner' || (scope === 'request_access' && role === 'use')) {
        assert.equal(check.code, 200);
        assert.deepEqual(check.body.rows, [{ allowed: 1 }]);
      } else assert.ok([401, 403].includes(check.code));
    }
  }
  const good = ['use', 'owner'].includes(role);
  const reason = JSON.stringify([app, role, created]);
  if (good) {
    assert.equal(created.code, 201, reason);
    assert.equal((await api(app, 'POST', dest, { ...form, extra: 'no' })).code, 400);
    const page = await probe();
    assert.equal(page.code, 200, JSON.stringify(page));
    assert.equal(page.body.rows.length, 1);
    assert.ok(!JSON.stringify(page.body).includes('local-use'));
    const id = created.body.id;
    const read = await api(app, 'GET', dest);
    if (!isA || role === 'owner') assert.equal(read.body.rows.length, 1);
    else assert.equal(read.code, 403);
    assert.equal((await api(app, 'PATCH', dest + '/' + id, { body: 'tamper' })).code, 403);
    assert.equal((await api(app, 'DELETE', dest + '/' + id)).code, isA && role !== 'owner' ? 403 : 204);
    if (!isA) {
      assert.equal((await probe()).body.rows.length, 0);
      for (const invalid of [
        { body: '  ' },
        { body: 't'.repeat(801) },
        { alias: 'test@example.com' },
        { topic: 'unknown-place' },
      ]) {
        assert.equal((await api(app, 'POST', dest, { ...form, ...invalid })).code, 201);
        const hidden = await api(app, 'POST', 'query/conversation', {
          params: { topic: invalid.topic || form.topic, before: Number.MAX_SAFE_INTEGER, tie: 'z' },
        });
        assert.deepEqual(hidden.body.rows, []);
      }
      assert.equal((await api(app, 'POST', dest, form)).code, 429);
    }
  } else {
    assert.ok([401, 403, 503].includes(created.code), reason);
    if (['view', 'anonymous'].includes(role)) {
      const view = await probe();
      if (isA) assert.ok([401, 403].includes(view.code), JSON.stringify(view));
      else assert.deepEqual(view.body.rows, []);
      const direct = await api(app, 'GET', dest);
      if (isA) assert.ok([401, 403].includes(direct.code));
      else assert.ok([401, 403].includes(direct.code) || direct.body.rows.length === 0);
    }
  }
  assert.equal((await api(app, 'POST', dest, form, true)).code, 403);
  console.log(app, role, 'create', created.code);
}
async function browserChecks(browser, role) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 990 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of (40[134]|503)/.test(m.text()))
      errors.push(m.text().slice(0, 200));
  });
  const a = base('archive') + '/';
  const go = async (hash) => {
    await page.goto(a + '#' + hash);
    await page.waitForFunction((h) => location.hash === '#' + h, hash);
  };
  const shot = async (tag) => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images]
          .filter((i) => i.getClientRects().length && i.getBoundingClientRect().top < innerHeight)
          .map((i) => i.decode().catch(() => {})),
      );
    });
    await page.screenshot({ path: join(testOut, tag + '.png') });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'overflow ' + tag,
    );
  };
  try {
    await go('home');
    await page.locator('.stage.view-ready canvas').waitFor();
    if (role === 'anonymous') {
      await shot('desktop');
      // The newest prints and designs lead, so a print added later shows up first by itself.
      assert.deepEqual(
        await page.locator('.home-prints h3').allTextContents(),
        log.slice(0, 4).map((p) => p.title),
      );
      for (const width of [320, 390, 768, 900, 1120]) {
        await page.setViewportSize({ width, height: 860 });
        await shot('home-' + width);
      }
      await page.setViewportSize({ width: 390, height: 850 });
      await page.locator('nav a[href="#models"]').click();
      await page.locator('.search').waitFor();
      assert.equal(await page.locator('#results .model').count(), targets + pageless.length);
      assert.equal(await page.locator('#results [data-spin]').count(), targets);
      assert.equal(await page.locator('#results .cover-photo').count(), photoKeys.length);
      await page.locator('[data-state="printed"]').click();
      assert.equal(await page.locator('#results .model').count(), 1 + linkedKeys.length);
      for (const key of linkedKeys) {
        const src = sources[key];
        const job = log.find((p) => p.outcomes[key] === 'printed' && (p.media.length || !photoKeys.includes(key)));
        const record = page.locator('#results .published-card').filter({ hasText: src.by });
        if (photoKeys.includes(key)) await record.locator('.cover-photo').evaluate((img) => img.decode());
        else assert.equal(await record.locator('.cover-photo').count(), 0);
        assert.equal(await record.locator('.record-link').getAttribute('href'), pageless.includes(key) ? '#print/' + job.id : '#model/' + key);
        if (photoKeys.includes(key))
          assert.equal(
            await record.locator('.picture-label').innerText(),
            job.media[0].by ? 'Photo by ' + job.media[0].by : 'Our print',
          );
        const link = record.locator('.original');
        assert.equal(await link.getAttribute('href'), src.url);
        assert.equal(await link.getAttribute('target'), '_blank');
        assert.equal(await link.getAttribute('rel'), 'noreferrer');
      }
      await shot('printed-designs-mobile');
      await page.setViewportSize({ width: 1380, height: 910 });
      await shot('printed-designs');
      await page.fill('.search input', 'liora');
      assert.equal(await page.locator('#results .model').count(), 1);
      await page.locator('#results .record-link').click();
      await page.locator('.model-full.view-ready').waitFor();
      assert.equal(await page.locator('.logs .log').count(), 1);
      await shot('published-model');
      assert.equal(await page.locator('h1').innerText(), 'Cat Phone Stand');
      await go('models');
      await page.fill('.search input', '');
      await page.setViewportSize({ width: 390, height: 850 });
      await page.locator('[data-state="failed"]').click();
      assert.equal(await page.locator('#results .model').count(), 1);
      assert.ok((await page.locator('#results').innerText()).includes('Superbloom'));
      await page.locator('[data-state=""]').click();
      await page.locator('input[type=search]').fill('daybreak');
      assert.equal(await page.locator('#results .model').count(), 4);
      await page.waitForFunction(() => document.querySelectorAll('#results .view-ready').length === 4);
      await shot('catalog-mobile');
      await page.locator('#results a[href="#model/daybreak"]').click();
      await page.locator('.model-full.view-ready').waitFor();
      assert.equal(await page.locator('.log').count(), 2);
      assert.equal(await page.locator('.caption-line .original').getAttribute('href'), sources.pixel.url);
      await shot('case-mobile');
      await page.locator('[data-wide]').click();
      await page.locator('.wide-model #zoom').waitFor();
      assert.equal(await page.locator('dialog[open]').count(), 0);
      await page.locator('[data-wide]').click();
      await go('print/daybreak-solo/film');
      await page.locator('video').waitFor();
      await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2);
      await page.locator('video').evaluate((v) => {
        v.pause();
        v.currentTime = 4;
      });
      await page.waitForFunction(
        () =>
          Math.abs(document.querySelector('video').currentTime - 4) < 0.2 &&
          !document.querySelector('video').seeking,
      );
      await shot('video');
      await page.locator('.gallery a').nth(1).click();
      await page.locator('.image-open').waitFor();
      await go('prints');
      await page.locator('.log').first().waitFor();
      assert.equal(await page.locator('.log').count(), log.length);
      await shot('history-mobile');
      await page.setViewportSize({ width: 1380, height: 1240 });
      assert.equal(
        await page.locator('.logs .original').count(),
        log.filter((p) => linkedKeys.some((key) => key in p.outcomes)).length,
      );
      await shot('history-desktop');
      for (const job of log) {
        const key = Object.keys(job.outcomes).find((k) => sources[k]?.standalone);
        if (!key) continue;
        await go('print/' + job.id);
        await page.locator(`[data-topic="print-${job.id}"]`).waitFor();
        assert.equal(await page.locator('h1').innerText(), job.title);
        assert.equal(await page.locator('.source strong a').getAttribute('href'), sources[key].url);
        assert.ok((await page.locator('.source').innerText()).includes(sources[key].by));
        assert.equal(await page.locator('.print-detail .original').getAttribute('href'), sources[key].url);
        if (!pageless.includes(key))
          assert.equal(await page.locator('.plate-list a').getAttribute('href'), '#model/' + key);
        if (job.media.length)
        assert.equal(
          await page.locator('.gallery a').last().getAttribute('href'),
          `#print/${job.id}/${job.media.at(-1).id}`,
        );
        assert.equal(await page.locator('.repeat').getAttribute('href'), '#requests/' + key);
        if (job.media.length) {
          await page.locator('.feature img').evaluate((img) => img.decode());
          await page.locator(`[data-topic="media-${job.id}-${job.media[0].id}"]`).click();
          await page.frameLocator('#frame iframe').locator('a.btn').waitFor();
          await page.locator('#discussion .round').click();
        }
        await shot('print-' + job.id);
      }
      await page.setViewportSize({ width: 320, height: 800 });
      await shot('published-mobile');
      await page.setViewportSize({ width: 390, height: 850 });
    }
    if (role === 'use' || role === 'mixed') {
      await go('print/infinity-cube');
      await page.locator('.repeat').click();
      if (role === 'use') {
        await page.locator('textarea').waitFor();
        assert.equal(await page.locator('[name=model]').inputValue(), 'makerworld-545133');
      } else {
        await page.getByText('Access needed', { exact: true }).waitFor();
        assert.equal(await page.getByText('Continue with passkey').count(), 0);
        assert.equal(await page.locator('form').count(), 0);
      }
    }
    await go('model/daybreak');
    await page.locator('.model-full').waitFor();
    await page.locator('#discuss').click();
    const frame = page.frameLocator('#frame iframe');
    if (['use', 'mixed'].includes(role)) {
      await frame.locator('[name=alias]').fill('Maker');
      await frame.locator('textarea').fill('<b>safe & literal</b>');
      await frame.locator('[type=submit]').click();
      await frame.locator('.post').waitFor();
      assert.equal(await frame.locator('.post p').innerText(), '<b>safe & literal</b>');
      assert.equal(await frame.locator('.post p b').count(), 0);
      await shot('comments');
      await frame.locator('.remove').click();
      await frame.locator('.remove').click();
      await frame.locator('.post').waitFor({ state: 'detached' });
    } else {
      await frame.locator('a.btn').waitFor();
      assert.equal(await frame.locator('form').count(), 0);
      assert.ok((await frame.locator('a.btn').getAttribute('href')).includes('model-daybreak'));
      await shot('guest-comments');
    }
    await page.locator('#discussion .round').click();
    await page.locator('a[href="#requests/daybreak"]').click();
    if (role === 'use') {
      await page.locator('textarea').waitFor();
      assert.equal(await page.locator('[name=model]').inputValue(), 'daybreak');
      await page.fill('textarea', 'A request for the red version');
      await page.click('form [type=submit]');
      await page.getByText('A request for the red version', { exact: true }).waitFor();
      await shot('requests');
      // Visibility changes must recheck the principal without discarding the active draft.
      await page.fill('textarea', 'Draft that should survive');
      for (const hidden of [true, false])
        await page.evaluate((flag) => {
          Object.defineProperty(document, 'hidden', { value: flag, configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
        }, hidden);
      await page.locator('textarea').waitFor();
      assert.equal(await page.inputValue('textarea'), 'Draft that should survive');
      await page.fill('textarea', 'Resubmit recovery test');
      let sendCount = 0;
      // Drop just the reply for a committed create, keeping the real Kitshn transaction.
      await page.route(
        '**/_kitshn/recovery/create/requests',
        async (route) => {
          sendCount++;
          const res = await route.fetch();
          assert.equal(res.status(), 201);
          await route.abort();
        },
        { times: 1 },
      );
      await page.click('form [type=submit]');
      await page.locator('[data-check]').waitFor();
      await page.fill('textarea', 'A separate new draft');
      await page.fill('[name=modelUrl]', 'unfinished');
      await page.locator('[type=file]').setInputFiles({
        name: 'draft.stl',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('solid'),
      });
      await page.click('[data-check]');
      await page.locator('[data-check]').waitFor({ state: 'detached' });
      assert.equal(sendCount, 1);
      assert.equal(await page.inputValue('textarea'), 'A separate new draft');
      assert.equal(await page.inputValue('[name=modelUrl]'), 'unfinished');
      await page.locator('[data-unpick]').click();
      await page.fill('[name=modelUrl]', '');
      // A refused retry cannot clear a receipt after an unknown result.
      await page.route('**/_kitshn/recovery/create/requests', (r) => r.abort(), { times: 1 });
      await page.click('form [type=submit]');
      await page.locator('[data-retry]').waitFor();
      await page.route(
        '**/_kitshn/recovery/create/requests',
        (r) => r.fulfill({ status: 403, contentType: 'application/json', body: '{}' }),
        { times: 1 },
      );
      await page.click('[data-retry]');
      await page.locator('[data-retry]:enabled').waitFor();
      assert.equal(await page.locator('form [type=submit]').isDisabled(), true);
      await page.click('[data-retry]');
      await page.locator('article').filter({ hasText: 'A separate new draft' }).waitFor();
      // A delayed response cannot open private history over another page.
      let unblock, mark;
      const gate = new Promise((r) => (unblock = r)),
        started = new Promise((r) => (mark = r));
      await page.route(
        '**/_kitshn/recovery/create/requests',
        async (route) => {
          const response = await route.fetch();
          mark();
          await gate;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      await page.fill('textarea', 'Change pages during submit');
      await page.click('form [type=submit]');
      await Promise.race([
        started,
        pause(8000).then(() => {
          throw Error('Save did not start');
        }),
      ]);
      await page.locator('nav [href="#models"]').click();
      const saved = page.waitForResponse((r) => r.url().endsWith('/recovery/create/requests'));
      unblock();
      await saved;
      await page.waitForFunction(
        () => !Object.keys(sessionStorage).some((k) => k.startsWith('receipt.requests')),
      );
      assert.ok(await page.locator('.search').isVisible());
    } else {
      await page.locator('#sign').waitFor();
      assert.equal(await page.locator('form').count(), 0);
      await go('requests/daybreak/10601');
      await page.locator('.request-selection').waitFor();
      assert.match(await page.locator('.request-selection').innerText(), /Daybreak[\s\S]*PLA Basic · Blue/);
      assert.doesNotMatch(await page.locator('#access').innerText(), /family and friends/i);
      await page.locator('.request-selection .view-ready').waitFor();
      await shot(role + '-guest-requests');
      if (role === 'anonymous') {
        await go('requests/not-a-model/GFT02-black');
        await page.locator('.unknown-model').waitFor();
        await go('requests/daybreak/10601');
        await page.locator('.request-selection .view-ready').waitFor();
        assert.equal(await page.locator('.unknown-model').count(), 0);
        await page.setViewportSize({ width: 320, height: 568 });
        await shot('guest-small');
        await page.route('**/_kitshn/me', async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            json: { ...(await response.json()), signedIn: false, canUse: true },
          });
        });
        await page.reload();
        await page.getByText('Sign-in unavailable', { exact: true }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Sign in' }).count(), 0);
        assert.equal(await page.locator('form').count(), 0);
      }
    }
    assert.deepEqual(
      errors.filter(
        (x) => !x.includes('net::ERR_FAILED') && !x.includes('Failed to load resource: net::ERR_ABORTED'),
      ),
      [],
    );
    console.log(role, 'browser passed');
  } catch (e) {
    await page.screenshot({ path: join(testOut, 'error.png') }).catch(() => {});
    console.error(
      'Browser errors',
      errors,
      'Page',
      await page
        .locator('body')
        .innerText()
        .then((s) => s.slice(0, 350)),
    );
    for (const f of page.frames().slice(1))
      console.error(
        'Embedded page',
        await f
          .locator('body')
          .innerText()
          .catch(() => '?'),
      );
    throw e;
  } finally {
    await page.close();
  }
}
// Someone with a login and no Kitshn account. Kitshn gives them no name, so the form asks for a contact.
async function visitorRequest() {
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
    page.setDefaultTimeout(18000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base('archive') + '/#requests/daybreak');
    await page.locator('textarea').waitFor();
    assert.equal(await page.locator('[name=model]').inputValue(), 'daybreak');
    await page.fill('textarea', 'A visitor would like this one');
    await page.click('form [type=submit]');
    assert.equal(await page.evaluate(() => document.activeElement.name), 'contact');
    assert.equal(await page.locator('article').count(), 0);
    await page.fill('[name=contact]', 'Dana, dana@example.com');
    await page.click('form [type=submit]');
    await page.locator('article').filter({ hasText: 'A visitor would like this one' }).waitFor();
    await page.screenshot({ path: join(testOut, 'visitor-request.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log('A login without an account can send a request and see it');
  } finally {
    await browser.close();
  }
}
const run = async (role) => {
  if (role === 'quota') return checkUploadBudget();
  const stop = [];
  try {
    if (['filaments', 'passkey', 'files', 'file-recovery', 'downloads', 'orbit', 'three'].includes(role)) {
      stop.push(
        await start(
          'archive',
          ['three', 'orbit'].includes(role)
            ? 'anonymous'
            : ['filaments', 'files', 'file-recovery'].includes(role)
              ? 'use'
              : 'owner',
        ),
      );
      const browser = await chromium.launch({
        executablePath: process.env.TEST_CHROMIUM || undefined,
        args: role === 'three' ? ['--enable-unsafe-swiftshader'] : ['--disable-webgl'],
      });
      try {
        if (role === 'three') await testThree(browser, base('archive'), testOut);
        else if (role === 'orbit') await testOrbit(browser, base('archive'), testOut);
        else if (role === 'passkey') await checkOwnerPath(browser, base('archive'));
        else if (role === 'filaments') await materialPages(browser, base('archive'), testOut);
        else if (role === 'file-recovery') await attachmentRecovery(browser, base('archive'));
        else await attachmentChecks(browser, base('archive'), testOut, role === 'downloads');
      } finally {
        await browser.close();
      }
      return;
    }
    if (role === 'visitor') {
      stop.push(await start('archive', role));
      return await visitorRequest();
    }
    if (role === 'switch') {
      stop.push(await start('archive', 'use'));
      const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM || undefined });
      try {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.setDefaultTimeout(18000);
        await page.goto(base('archive') + '/#requests');
        await page.locator('textarea').waitFor();
        await offlineDuringCheck(page);
        await preparingTwice(page);
        await page.locator('nav [href="#models"]').click();
        await page.locator('.search').waitFor();
        await changesWhileReading(page);
        assert.deepEqual(errors, []);
        console.log('Detached forms, network loss and identity switch passed');
      } finally {
        await browser.close();
      }
      return;
    }
    if (!['anonymous', 'use', 'mixed'].includes(role)) {
      for (const app of ['archive', 'comments']) {
        const close = await start(app, role);
        try {
          await verify(app, role);
        } finally {
          await close();
        }
      }
      return;
    }
    for (const app of ['archive', 'comments'])
      stop.push(await start(app, role === 'mixed' ? (app === 'archive' ? 'view' : 'use') : role));
    if (['anonymous', 'use', 'mixed'].includes(role)) {
      const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM || undefined });
      try {
        await browserChecks(browser, role);
      } finally {
        await browser.close();
      }
    }
    for (const s of stop.splice(0)) await s();
    if (role === 'mixed') return;
    for (const app of ['archive', 'comments']) {
      const close = await start(app, role);
      try {
        await verify(app, role);
      } finally {
        await close();
      }
    }
  } finally {
    for (const s of stop) await s();
  }
};
const roles =
  process.argv.length > 2
    ? process.argv.slice(2)
    : [
        'anonymous',
        'use',
        'mixed',
        'visitor',
        'switch',
        'filaments',
        'passkey',
        'files',
        'file-recovery',
        'quota',
        'downloads',
        'orbit',
        'three',
        'view',
        'owner',
        'paused',
        'expired',
      ];
for (const role of roles) await run(role);
