import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { archive } from '../dist/archive/origins.js';

const { models, prints } = JSON.parse(readFileSync('dist/archive/catalog.json'));
const file = pathToFileURL('.local/Print-Lab.html').href;
const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM || undefined });
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 385, height: 842 } });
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
  assert.equal(await page.locator('#results .model').count(), models.length);
  // Decode the off-screen thumbnails too, without depending on a browser's lazy-load distance.
  await page.locator('#results img').evaluateAll((imgs) => imgs.forEach((img) => (img.loading = 'eager')));
  await page.waitForFunction(() =>
    [...document.querySelectorAll('#results img')].every((img) => img.complete && img.naturalWidth > 0),
  );
  for (const model of models) {
    await go('model/' + model.id);
    await page.locator(`#request-model[href="#requests/${model.id}"]`).waitFor({ state: 'attached' });
    await page.locator('[data-view="180"]').click();
    await page.locator('#zoom[data-frame="inspect-1"]').waitFor();
    assert.ok(
      await page.evaluate(() => {
        const image = document.querySelector('#zoom canvas');
        return (
          image.width >= 600 &&
          image.height >= 1000 &&
          !document.querySelector('dialog[open]') &&
          document.documentElement.scrollWidth <= innerWidth + 1
        );
      }),
      model.id,
    );
  }
  console.log(models.length, 'inline model pages passed at phone width.');
  for (const id of ['daybreak', 'makerworld-545133', 'unknown']) {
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
