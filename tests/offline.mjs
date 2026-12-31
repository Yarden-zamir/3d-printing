import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { archive } from '../dist/archive/origins.js';

const { models, prints, linked, sources } = JSON.parse(readFileSync('dist/archive/catalog.json'));
const file = pathToFileURL('.local/Print-Lab.html').href;
const browser = await chromium.launch({
  args: ['--enable-unsafe-swiftshader'],
  executablePath: process.env.TEST_CHROMIUM || undefined,
});
try {
  const page = await browser.newPage({
    offline: true,
    reducedMotion: 'reduce',
    viewport: { width: 385, height: 842 },
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) || r.url().includes('/_kitshn/')) errors.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(file + '#prints');
  await page.locator('.log').first().waitFor();
  assert.equal(await page.locator('.log').count(), prints.length);
  const go = (path) =>
    page.evaluate((hash) => {
      location.hash = hash;
    }, path);
  for (const job of prints) {
    for (const item of job.media) {
      await go('print/' + job.id + '/' + item.id);
      await page.locator(`[data-topic="media-${job.id}-${item.id}"]`).waitFor({ state: 'attached' });
      if (item.poster) await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2);
      else await page.waitForFunction(() => document.querySelector('.image-open img')?.naturalWidth > 0);
      assert.equal(await page.locator('h1').innerText(), job.title);
      assert.equal(await page.locator('[href^="#requests"]:visible, [data-topic]:visible').count(), 0);
    }
  }
  await go('models');
  await page.locator('#results').waitFor();
  assert.equal(await page.locator('#results .model').count(), models.length + linked.length);
  for (const design of linked) {
    const card = page.locator('#results .published-card').filter({ hasText: design.name });
    assert.equal(await card.locator('.original').getAttribute('href'), sources[design.id].url);
    const print = prints.find((p) => p.id === design.printId);
    if (print.media.length) {
      await card.locator('img').evaluate((img) => img.decode());
    } else {
      assert.equal(await card.locator('img').count(), 0, design.name);
      assert.ok(await card.locator('.art > svg').isVisible(), design.name + ' needs a visible box placeholder');
    }
  }
  await page.locator('#results .view-ready canvas').first().waitFor();
  assert.ok((await page.locator('#results canvas').count()) < models.length);

  // Hold 3D until the real cover is painted. Compare normalized pixels on the same canvas.
  await page.evaluate((n) => {
    const open = window.PrintLab3D.openPreview;
    window.PrintLab3D = {
      openPreview: async (...args) => {
        await new Promise((resolve) => (window.resume3D = resolve));
        return open(...args);
      },
    };
    const grid = (window.grid = document.createElement('canvas'));
    grid.width = 12 * 100;
    grid.height = 140 * Math.ceil(n / 12);
    window.capture = (i) => {
      const canvas = document.querySelector('#zoom canvas');
      const sample = document.createElement('canvas');
      sample.width = sample.height = 100;
      const ctx = sample.getContext('2d');
      ctx.drawImage(canvas, 0, 0, 100, 100);
      if (i !== undefined) {
        const proof = grid.getContext('2d'),
          x = (i % 12) * 100,
          y = Math.floor(i / 12) * 140;
        const w = Math.min(98, (135 * canvas.width) / canvas.height),
          h = (w * canvas.height) / canvas.width;
        proof.fillStyle = '#f6f3ec';
        proof.fillRect(x, y, 100, 140);
        proof.drawImage(canvas, x + (100 - w) / 2, y + (140 - h) / 2, w, h);
      }
      return ctx.getImageData(0, 0, 100, 100).data;
    };
  }, models.length);
  const scores = [];
  for (const [i, model] of models.entries()) {
    await go('model/' + model.id);
    await page.locator('#request-model[href="#requests/' + model.id + '"]').waitFor({ state: 'attached' });
    await page.locator('#zoom[data-frame="cover-0"]').waitFor();
    await page.waitForFunction(() => !!window.resume3D);
    await page.evaluate(() => {
      window.startCanvas = document.querySelector('#zoom canvas');
      window.before = window.capture();
      window.resume3D();
      window.resume3D = null;
    });
    await page.locator('#zoom[data-frame="three"]').waitFor();
    const score = await page.evaluate((i) => {
      if (
        document.querySelector('#zoom canvas') !== window.startCanvas ||
        document.documentElement.scrollWidth > innerWidth + 1
      )
        throw Error('Viewer changed or overflowed');
      const a = window.before,
        b = window.capture(i);
      let both = 0,
        either = 0,
        diff = 0;
      for (let k = 0; k < b.length; k += 4) {
        if (a[k + 3] > 128 || b[k + 3] > 128) either++;
        if (a[k + 3] < 210 || b[k + 3] < 210) continue;
        both++;
        for (let j = 0; j < 3; j++) diff += Math.abs(a[k + j] - b[k + j]);
      }
      return { overlap: both / either, error: diff / (3 * both) };
    }, i);
    scores.push({ id: model.id, ...score });
    if (model.id === 'defy-stand')
      assert.match(await page.locator('.copy dl').innerText(), /606\.6 × 347\.1 × 141\.9 mm/);
    if (model.id === 'poppy-axolotl') {
      // Matching pictures alone would not catch a regression to all black.
      const paints = await page.evaluate(() => [window.before, window.capture()].map((px) => {
        let red = 0, black = 0;
        for (let k = 0; k < px.length; k += 4) {
          if (px[k + 3] < 200) continue;
          if (px[k] > px[k + 1] + 90) red++;
          if (Math.max(px[k], px[k + 1], px[k + 2]) < 90) black++;
        }
        return { red, black };
      }));
      for (const { red, black } of paints) assert.ok(red > 30 && black > 250, JSON.stringify(paints));
      console.log('Poppy cover / WebGL', paints, score);
    }
    await page.locator('[data-view="180"]').click();
    await page.locator('#zoom .straight').waitFor();
    assert.ok(await page.evaluate(() => window.capture().some((v, j) => j % 4 === 3 && v > 200)), model.id);
  }
  mkdirSync('test-results', { recursive: true });
  writeFileSync(
    'test-results/preview-grid.png',
    Buffer.from(await page.evaluate(() => grid.toDataURL().split(',')[1]), 'base64'),
  );
  console.log(
    'Lowest coverage and highest color difference',
    scores.sort((a, b) => a.overlap - b.overlap)[0],
    scores.sort((a, b) => b.error - a.error)[0],
  );
  for (const score of scores) assert.ok(score.overlap > 0.94 && score.error < 14, JSON.stringify(score));
  console.log(models.length, 'inline model pages passed at phone width.');
  for (const id of ['daybreak', 'makerworld-545133', 'poppy-axolotl/10601+any-tpu-yellow', 'unknown']) {
    await page.goto(file + '#requests/' + id);
    const path = id === 'unknown' ? 'requests' : 'requests/' + id;
    await page.locator(`.request-page a[href="${archive}/#${path}"]`).waitFor();
    assert.match(await page.locator('main').innerText(), /offline copy is read-only/);
    assert.equal(await page.locator('form, #retry').count(), 0);
  }
  await page.goto(file + '?discuss=print-infinity-cube');
  await page.locator('.print-detail').waitFor();
  assert.equal(await page.locator('h1').innerText(), 'Infinity Cube');
  assert.equal(await page.locator('iframe, dialog[open]').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Offline catalog, media and direct links passed with networking disabled.');
} finally {
  await browser.close();
}
