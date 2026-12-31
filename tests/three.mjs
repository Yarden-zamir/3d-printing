import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

export async function testThree(browser, base, output) {
  const page = await browser.newPage({ viewport: { width: 1300, height: 930 }, reducedMotion: 'reduce' });
  const errors = [],
    requests = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of 40[13]/.test(m.text())) errors.push(m.text().slice(0, 180));
  });
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      const context = get.call(this, type, ...args);
      if (type === 'webgl2') window.gpu = context;
      return context;
    };
  });
  const go = async (id) => {
    await page.evaluate((id) => (location.hash = 'model/' + id), id);
    await page.locator('#request-model[href="#requests/' + id + '"]').waitFor({ state: 'attached' });
  };
  const ready = async (selector = '#zoom') => {
    await page.locator(selector + ':is([data-frame="three"],.mesh-fallback)').waitFor();
    assert.equal(await page.locator(selector).getAttribute('data-frame'), 'three', JSON.stringify(errors));
  };
  const turn = async (selector) =>
    page
      .locator(selector)
      .evaluate((el) => el.dispatchEvent(new WheelEvent('wheel', { deltaX: -1, cancelable: true })));
  const card = '[data-spin="daybreak"]';
  const loads = () => requests.filter((p) => p.startsWith('/shapes/'));
  async function dragPreview(selector) {
    const surface = page.locator(selector);
    await surface.scrollIntoViewIfNeeded();
    const url = page.url();
    const box = await surface.boundingBox();
    const x = box.x + box.width * 0.3;
    await surface.evaluate((el) => {
      window.dragEvents = [];
      const link = el.closest('a');
      for (const type of ['dragstart', 'pointercancel', 'pointerup'])
        link.addEventListener(type, () => window.dragEvents.push(type), { once: true });
    });
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 45, y, { steps: 5 });
    const halfway = await surface.locator('canvas').evaluate((c) => c.toDataURL());
    await page.mouse.move(x + 110, y, { steps: 6 });
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => window.dragEvents), ['pointerup'], selector);
    assert.equal(page.url(), url);
    await page.waitForFunction(
      ([s, prior]) => document.querySelector(s + ' canvas').toDataURL() !== prior,
      [selector, halfway],
    );
  }
  try {
    await page.goto(base + '/#models');
    await page.locator('[data-spin="daybreak"]').first().scrollIntoViewIfNeeded();
    await page.locator(card + '[data-frame="cover-0"]').waitFor();
    assert.deepEqual(loads(), []);
    assert.ok(!requests.includes('/viewer.js'));
    assert.equal(await page.locator('#results .model:not(:has(.license-tag))').count(), 0);
    const start = await page.locator(card + ' canvas').elementHandle();
    const pose = () =>
      start.evaluate((el) => [
        getComputedStyle(el.parentElement).transform,
        getComputedStyle(el.parentElement).filter,
      ]);
    const initial = await pose();
    let resume;
    const gate = new Promise((r) => (resume = r));
    await page.route(
      '**/shapes/*.bin',
      async (route) => {
        await gate;
        await route.continue();
      },
      { times: 1 },
    );
    const pending = page.waitForRequest('**/shapes/*.bin');
    await turn(card);
    await pending;
    assert.equal(await page.locator(card).getAttribute('data-frame'), 'cover-0');
    resume();
    await ready(card);
    assert.deepEqual(await pose(), initial);
    assert.ok(!requests.some((p) => p.endsWith('-spin.webp')));
    await dragPreview(card);
    // Turning cards of different shapes together must reuse the renderer's buffers.
    const square = '[data-spin="makerworld-2094802"]';
    await page.locator(square).scrollIntoViewIfNeeded();
    await turn(square);
    await ready(square);
    await turn(card);
    const allocations = await page.evaluate(
      async (cards) => {
        let count = 0;
        for (const name of ['texImage2D', 'texStorage2D', 'renderbufferStorage']) {
          const original = window.gpu[name];
          window.gpu[name] = function (...args) {
            count++;
            return original.apply(this, args);
          };
        }
        for (let i = 0; i < 8; i++) {
          for (const selector of cards)
            document
              .querySelector(selector)
              .dispatchEvent(new WheelEvent('wheel', { deltaX: -3, cancelable: true }));
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
        return count;
      },
      [card, square],
    );
    assert.equal(allocations, 0, 'Buffers were reallocated while turning');
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator(card).click();
    await ready();
    assert.ok(await start.evaluate((el) => el === document.querySelector('#zoom canvas')));
    assert.equal(loads().length, 2);
    const change = async (action) => {
      await page.evaluate(() => (window.prior = document.querySelector('#zoom canvas').toDataURL()));
      await action();
      await page.waitForFunction(() => document.querySelector('#zoom canvas').toDataURL() !== window.prior);
    };
    await change(() => turn('#zoom'));
    await change(() => page.click('[data-tone="blue"]'));
    await page.click('[data-type="any-pla"]');
    await change(() => page.locator('.camera-tools input').press('End'));
    await change(() => page.click('[data-view="180"]'));
    await change(() => page.click('[data-home]'));
    await page.click('.preview-credits summary');
    assert.match(
      await page.locator('.preview-credits').innerText(),
      /MakerWorld Standard Digital File License/,
    );
    await page.screenshot({ path: join(output, 'three-desktop.png') });
    const { models } = JSON.parse(readFileSync(join(process.env.SITE_OUT || '.local/preview', 'archive/catalog.json')));
    const pair = models.filter((m) => m.source === 'oneplus' && m.parts.length === 2).slice(0, 2);
    for (const model of pair) {
      await go(model.id);
      await ready();
      await page.click('.preview-credits summary');
      assert.match(await page.locator('.preview-credits').innerText(), /Eggbag.*paul.cunnane/);
      assert.equal(await page.locator('.preview-credits [href*="creativecommons.org"]').count(), 1);
    }
    assert.equal(loads().length, 5);
    await page.reload();
    await ready();
    assert.equal(loads().length, 5);
    // A late or corrupt preview must never destroy a usable fallback.
    await page.route('**/shapes/*.bin', (r) => r.fulfill({ body: 'invalid' }), { times: 1 });
    await go('superbloom');
    await page.locator('#zoom.mesh-fallback.view-ready').waitFor();
    await page.click('[data-view="180"]');
    await page.locator('#zoom[data-frame="inspect-1"]').waitFor();
    await page.goto(base + '/#home');
    await page.locator('.stage.view-ready').waitFor();
    await dragPreview('.stage');
    await page.locator('.stage').click();
    await ready('#zoom.featured');
    await page.locator('[data-home]').click();
    await page.evaluate(() => window.gpu.getExtension('WEBGL_lose_context').loseContext());
    await page.locator('#zoom.mesh-fallback[data-frame="cover-0"]').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }

  const slow = await browser.newPage({ viewport: { width: 1300, height: 930 }, reducedMotion: 'reduce' });
  slow.setDefaultTimeout(10000);
  try {
    let resume;
    const gate = new Promise((r) => (resume = r));
    await slow.route('**/shapes/*.bin', async (route) => {
      await gate;
      await route.continue();
    });
    await slow.goto(base + '/#models');
    await slow.locator('[data-spin="daybreak"]').first().scrollIntoViewIfNeeded();
    await slow.locator(card + '[data-frame="cover-0"]').waitFor();
    const box = await slow.locator(card).boundingBox();
    const x = box.x + box.width * 0.3,
      y = box.y + box.height * 0.5;
    await slow.locator(card).evaluate((el) => {
      window.steps = [];
      new MutationObserver(() => window.steps.push(el.dataset.frame)).observe(el, {
        attributes: true,
        attributeFilter: ['data-frame'],
      });
    });
    await slow.mouse.move(x, y);
    const pending = slow.waitForRequest('**/shapes/*.bin');
    await slow.mouse.down();
    await pending;
    await slow.mouse.move(x + 90, y, { steps: 4 });
    await slow.mouse.up();
    await slow.waitForFunction(() => window.steps.filter((x) => x.startsWith('spin-')).length >= 3);
    const frames = await slow.evaluate(() => window.steps);
    assert.ok(Number(frames[0].split('-')[1]) <= 5, frames.join(','));
    assert.ok(slow.url().endsWith('#models'));
    resume();
    await slow.locator(card + '[data-frame="three"]').waitFor();
  } finally {
    await slow.close();
  }
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
    reducedMotion: 'reduce',
  });
  mobile.setDefaultTimeout(10000);
  try {
    // A tap must hit the button that was aimed at, also while the model still loads.
    let arrive;
    const late = new Promise((r) => (arrive = r));
    await mobile.route('**/shapes/*.bin', async (route) => {
      await late;
      await route.continue();
    });
    const places = () => mobile.evaluate(() => ['[data-free]', '[data-home]', '[data-view="0"]'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().y + scrollY)));
    await mobile.goto(base + '/#model/assembly-line');
    await mobile.locator('#zoom.view-ready').waitFor();
    await mobile.evaluate(() => document.fonts.ready);
    const early = await places();
    arrive();
    await mobile.locator('#zoom[data-frame="three"]').waitFor();
    assert.deepEqual(await places(), early, 'the camera buttons moved while the model loaded');
    const session = await mobile.context().newCDPSession(mobile);
    const touch = (type, points) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y], id) => ({ x, y, id })),
      });
    await mobile.evaluate(() => (window.before = document.querySelector('#zoom canvas').toDataURL()));
    await touch('touchStart', [[132, 311]]);
    await touch('touchMove', [[194, 311]]);
    await touch('touchEnd', []);
    await mobile.waitForFunction(() => document.querySelector('#zoom canvas').toDataURL() !== window.before);
    await mobile.tap('[data-free]');
    assert.deepEqual(await places(), early, 'the camera buttons moved after a press');
    await touch('touchStart', [
      [130, 300],
      [230, 300],
    ]);
    await touch('touchMove', [
      [90, 300],
      [270, 300],
    ]);
    await touch('touchEnd', []);
    await mobile.waitForFunction(() =>
      document.querySelector('#zoom canvas').style.transform.includes('scale(1.8'),
    );
    await mobile.tap('[data-home]');
    await mobile.locator('#zoom:not(.free-orbit)').waitFor();
    await mobile.screenshot({ path: join(output, 'three-phone.png'), scale: 'css' });
    console.log(
      'Three.js card, fine turns, credits, color, lighting, shared cache, fallback and phone gestures passed.',
    );
  } finally {
    await mobile.close();
  }
}
