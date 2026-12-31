import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const drag = async (page, selector, pixels, dy) => {
  const bounds = await page.locator(selector).boundingBox();
  const x = bounds.x + bounds.width * 0.35,
    y = bounds.y + bounds.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + pixels, y + dy, { steps: 7 });
  await page.mouse.up();
};

// Compare the same canvas before and after one horizontal step, including its outer presentation.
async function firstTurn(page, selector) {
  const surface = page.locator(selector);
  await page.locator(selector + '[data-frame="cover-0"]').waitFor();
  const canvas = await surface.locator('canvas').elementHandle();
  const measure = () =>
    canvas.evaluate((el) => {
      const pose = getComputedStyle(el.parentElement);
      const box = el.getBoundingClientRect();
      const ctx = el.getContext('2d');
      const pixels = ctx.getImageData(0, 0, el.width, el.height).data;
      const rgb = [0, 0, 0];
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i + 3] > 200) {
          count++;
          for (let c = 0; c < 3; c++) rgb[c] += pixels[i + c];
        }
      return {
        frame: [pose.transform, pose.filter, box.width, box.height],
        coverage: count / (el.width * el.height),
        color: rgb.map((x) => x / count),
      };
    });
  const before = await measure();
  await surface.evaluate((el) =>
    el.dispatchEvent(
      new WheelEvent('wheel', {
        deltaX: (-el.clientWidth * 5.625) / 260,
        cancelable: true,
      }),
    ),
  );
  await page.locator(selector + '[data-frame="spin-3"]').waitFor();
  const after = await measure();
  assert.ok(await canvas.evaluate((el) => el.isConnected));
  assert.deepEqual(after.frame, before.frame, selector);
  assert.ok(Math.abs(after.coverage / before.coverage - 1) < 0.055, selector);
  assert.ok(
    after.color.every((x, i) => Math.abs(x - before.color[i]) < 14),
    selector,
  );
  await canvas.dispose();
}

export async function testOrbit(browser, base, output) {
  const page = await browser.newPage({ viewport: { width: 1300, height: 940 } });
  const errors = [],
    loaded = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('request', (r) => {
    if (r.url().includes('/orbit/') && !/-(cover|card)(-mask)?\.webp$/.test(r.url())) loaded.push(r.url());
    if (/\/orbit\/daybreak-\w+-mask\.webp$/.test(r.url())) errors.push('Unexpected mask for single-color Daybreak');
  });
  const first = '[data-spin="daybreak"]';
  const waitFrame = (sel) =>
    page
      .locator(sel + '[data-frame]')
      .first()
      .waitFor();
  const shot = (tag) => page.screenshot({ path: join(output, 'orbit-' + tag + '.png') });
  try {
    await page.goto(base + '/#models');
    await page.locator(first).first().scrollIntoViewIfNeeded();
    await page.locator(first + '[data-frame="cover-0"]').waitFor();
    assert.equal(await page.locator('select').count(), 0);
    assert.equal(loaded.length, 0);
    const animation = () =>
      page.locator(first + ' .model-pose').evaluate((el) => getComputedStyle(el).animationName);
    assert.equal(await animation(), 'breathe');
    const roll = () => page.locator(first + ' canvas').evaluate((el) => getComputedStyle(el).rotate);
    const openingRoll = await roll();
    await page.mouse.wheel(0, 225);
    await page.waitForFunction(
      ([selector, angle]) =>
        scrollY > 150 &&
        Math.abs(
          parseFloat(getComputedStyle(document.querySelector(selector + ' canvas')).rotate) -
            parseFloat(angle),
        ) > 1,
      [first, openingRoll],
    );
    assert.equal(loaded.length, 0);
    // The newest prints can push Daybreak outside the active viewport at scrollY = 0.
    await page.locator(first).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.locator(first + '.in-view').waitFor();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await roll(), 'none');
    assert.equal(await animation(), 'none');
    // Hold the first sheet until the next frame. The opening image must stay visible throughout.
    await page.route(
      '**/orbit/daybreak-spin.webp',
      async (route) => {
        const unchanged = await page.locator(first).evaluate(async (el) => {
          const canvas = el.querySelector('canvas');
          const prior = canvas.toDataURL();
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return canvas.isConnected && canvas.toDataURL() === prior && el.dataset.frame === 'cover-0';
        });
        if (!unchanged) errors.push('The preview changed while the first sheet was loading');
        await route.continue();
      },
      { times: 1 },
    );
    await firstTurn(page, first);
    await page.locator(first + '.mesh-fallback').waitFor();
    await page.locator(first).hover();
    await page.mouse.wheel(120, 0);
    await page.waitForFunction((s) => document.querySelector(s).dataset.frame !== 'spin-3', first);
    assert.equal(loaded.length, 1);
    const before = await page.locator(first).getAttribute('data-frame');
    await drag(page, first, 90, 0);
    await page.waitForFunction(([s, f]) => document.querySelector(s)?.dataset.frame !== f, [first, before]);
    assert.ok(page.url().endsWith('#models'), 'A swipe must not open the model');
    await shot('turned-card');
    // A mouse drag in any direction must never open the model. A plain click still does, further down.
    await drag(page, first, 4, 90);
    await drag(page, first, 0, -70);
    assert.ok(page.url().endsWith('#models'), 'A vertical drag must not open the model');
    const covered = page.locator('[data-spin="makerworld-2094802"]');
    const opacity = (value) =>
      page.waitForFunction(
        (v) => getComputedStyle(document.querySelector('[data-spin="makerworld-2094802"] .cover-photo')).opacity === v,
        value,
      );
    await opacity('1');
    await drag(page, '[data-spin="makerworld-2094802"]', 80, 0);
    await opacity('0');
    assert.ok(await covered.evaluate((el) => el.classList.contains('show-model')));
    assert.ok(page.url().endsWith('#models'));
    const turned = await page.locator(first).getAttribute('data-frame');
    await page.locator('.search input').fill('Daybreak');
    assert.equal(await page.locator(first).getAttribute('data-frame'), turned);
    await page.locator('.search input').fill('');
    await page.locator(first).click();
    await page.locator('#zoom[data-frame="' + turned + '"]').waitFor();
    await page.goto(base + '/#models');
    await page.locator(first).waitFor();
    await page.locator('[data-picker=device] button').click();
    await page.locator('.choice-search').fill('Pixel 9a');
    await page.keyboard.press('Enter');
    await page.locator('[data-picker=series] button').click();
    await page.locator('.choice-search').fill('Raised');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#device').inputValue(), 'Pixel 9a');
    assert.equal(await page.locator('#series').inputValue(), 'Raised');
    await page.locator(first).click();
    await firstTurn(page, '#zoom');
    await drag(page, '#zoom', 115, 0);
    await waitFrame('#zoom');
    assert.equal(await page.locator('#lightbox[open]').count(), 0);
    await page.locator('#zoom').click();
    const surface = page.locator('.orbit-surface');
    await waitFrame('.orbit-surface');
    await page.locator('[data-view="0"]').click();
    await page.locator('.orbit-surface[data-frame="inspect-0"]').waitFor();
    await shot('artwork');
    await drag(page, '.orbit-surface', 95, 115);
    await page.locator('.orbit-surface[data-frame^="orbit-"]').waitFor();
    await shot('angle');
    await page.locator('[data-view="180"]').click();
    await page.locator('.orbit-surface[data-frame="inspect-1"]').waitFor();
    await page.locator('[data-scale="1.25"]').click();
    await page.waitForFunction(() =>
      document.querySelector('.orbit-surface canvas').style.transform.includes('1.25'),
    );
    const photo = () => surface.locator('canvas').evaluate((e) => e.toDataURL().slice(0, 65000));
    const left = await photo();
    await page.locator('.adjustments input').fill('90');
    await page.waitForFunction(
      (prev) => document.querySelector('.orbit-surface canvas').toDataURL().slice(0, 65000) !== prev,
      left,
    );
    await page.locator('[data-home]').click();
    for (const [preset, index] of [
      ['top', 4],
      ['base', 5],
    ]) {
      await page.locator('[data-view="' + preset + '"]').click();
      await page.locator('#zoom[data-frame="inspect-' + index + '"]').waitFor();
      if (preset === 'top') await surface.press('ArrowRight');
      else {
        await surface.hover();
        await page.mouse.wheel(110, 0);
      }
      await page.locator('#zoom[data-frame^="orbit-"]').waitFor();
    }
    for (const key of ['ctrlKey', 'metaKey', 'altKey']) {
      assert.ok(
        await surface.evaluate(
          (el, mod) =>
            el.dispatchEvent(new KeyboardEvent('keydown', { key: '0', [mod]: true, cancelable: true })),
          key,
        ),
      );
    }
    // Evict the spin sheet, then check a missing view only retries on a new gesture.
    await page.locator('[data-home]').click();
    await page.locator('#zoom[data-frame="cover-0"]').waitFor();
    let failedLoads = 0;
    await page.route('**/orbit/daybreak-spin.webp', (route) => {
      failedLoads++;
      return route.abort();
    });
    await page.locator('[data-auto]').click();
    await page.locator('.orbit-surface.frame-missing').waitFor();
    assert.equal(await page.locator('[data-auto]').getAttribute('aria-pressed'), 'false');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(failedLoads, 1);
    await page.unroute('**/orbit/daybreak-spin.webp');
    await page.locator('[data-auto]').click();
    await page.locator('.orbit-surface[data-frame^="spin-"]').waitFor();
    await page.locator('[data-auto]').click();
    await page.keyboard.press('Escape');
    await page.locator('#lightbox[open]').waitFor({ state: 'detached' });
    await page.goto(base + '/#home');
    await firstTurn(page, '.stage');
    await shot('turned-hero');
    const alignment = (selector) =>
      page.locator(selector + ' .model-pose').evaluate((el) => {
        const { a, b, c, d } = new DOMMatrixReadOnly(getComputedStyle(el).transform);
        return [a, b, c, d];
      });
    const prior = await alignment('.stage');
    await page.locator('.stage').click();
    await page.locator('#zoom.featured[data-frame="spin-3"]').waitFor();
    assert.deepEqual(await alignment('#zoom'), prior);
    await page.locator('[data-home]').click();
    await page.locator('#zoom[data-frame="cover-0"]').waitFor();
    await shot('featured-inspector');
    await page.goto(base + '/#filaments');
    await firstTurn(page, '.swipe-sample');
    await page.route('**/orbit/superbloom-cover.webp', (route) => route.abort());
    await page.goto(base + '/#model/superbloom');
    await page.locator('#zoom[data-frame="spin-2"]').waitFor();
    assert.equal(await page.locator('#zoom.frame-missing').count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      'Catalog motion, reduced motion, drag, wheel, camera, lights, spin, zoom and filters passed.',
    );
  } finally {
    await page.close();
  }

  const mobile = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  mobile.setDefaultTimeout(12000);
  mobile.on('pageerror', (err) => errors.push(err.message));
  const touch = await mobile.context().newCDPSession(mobile);
  const gesture = (type, points) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  try {
    await mobile.goto(base + '/#models');
    await mobile.locator(first).waitFor();
    // The newest prints lead the catalog, so the card starts further down the page.
    await mobile.locator(first).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const start = await mobile.evaluate(() => scrollY);
    const box = await mobile.locator(first).boundingBox();
    const x = Math.floor(box.x + 25),
      y = Math.floor(box.y + box.height / 2);
    await gesture('touchStart', [[x, y]]);
    for (let i = 1; i <= 6; i++) await gesture('touchMove', [[x + i * 17, y]]);
    await gesture('touchEnd', []);
    await mobile.locator(first + '[data-frame^="spin-"]').waitFor();
    assert.ok(mobile.url().endsWith('#models'));
    await gesture('touchStart', [[x, y]]);
    for (let i = 1; i <= 6; i++) await gesture('touchMove', [[x, y - i * 17]]);
    await gesture('touchEnd', []);
    await mobile.waitForFunction((from) => scrollY > from + 12, start);
    // The swipe has momentum. Left running, it scrolls the next page away from the fixed points below.
    await mobile.evaluate(
      () =>
        new Promise((done) => {
          let last = scrollY,
            still = performance.now();
          const look = (now) => {
            if (scrollY !== last) [last, still] = [scrollY, now];
            if (now - still > 300) done();
            else requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        }),
    );
    await mobile.goto(base + '/#model/daybreak');
    await mobile.locator('#zoom[data-frame="cover-0"]').waitFor();
    await mobile.locator('[data-free]').tap();
    await mobile.locator('.orbit-surface[data-frame]').waitFor();
    await gesture('touchStart', [
      [130, 335],
      [235, 335],
    ]);
    await gesture('touchMove', [
      [85, 330],
      [280, 330],
    ]);
    await gesture('touchEnd', []);
    await mobile.waitForFunction(() =>
      document.querySelector('.orbit-surface canvas').style.transform.includes('scale(1.8'),
    );
    await mobile.locator('#zoom').press('0');
    assert.equal(await mobile.locator('[data-free]').getAttribute('aria-pressed'), 'false');
    await mobile.locator('[data-view="90"]').tap();
    await mobile.locator('.orbit-surface[data-frame="inspect-2"]').waitFor();
    await mobile.screenshot({ path: join(output, 'orbit-touch.png'), scale: 'css' });
    await mobile.locator('[data-free]').tap();
    assert.equal(await mobile.locator('dialog[open]').count(), 0);
    await mobile.setViewportSize({ width: 740, height: 380 });
    const normal = await mobile.locator('#zoom').boundingBox();
    await mobile.locator('[data-wide]').tap();
    const wider = await mobile.locator('#zoom').boundingBox();
    assert.ok(wider.height > normal.height && wider.height < 380);
    assert.equal(await mobile.locator('dialog[open]').count(), 0);
    await mobile.locator('[data-wide]').tap();
    assert.equal((await mobile.locator('#zoom').boundingBox()).height, normal.height);
    assert.deepEqual(errors, []);
    console.log('Emulated phone swipe, vertical page scroll, tap, two-finger pinch and preset views passed.');
  } finally {
    await mobile.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const browser = await chromium.launch({
    executablePath: process.env.TEST_CHROMIUM || undefined,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1160, height: 880 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url().slice(0, 50));
    });
    await page.goto(pathToFileURL('.local/Studio/index.html').href + '#model/daybreak');
    await page.locator('#zoom[data-frame="mesh"]').waitFor({ timeout: 17000 });
    await page.locator('#zoom').click();
    await page.locator('.orbit-surface[data-frame="mesh"]').waitFor();
    await drag(page, '.orbit-surface', 127, 69);
    await page.screenshot({ path: 'test-results/private-view.png' });
    await page.keyboard.press('Escape');
    for (const name of ['assembly-line', 'two-to-one-d2', 'pocket-guard-v']) {
      await page.evaluate((s) => (location.hash = 'model/' + s), name);
      await page.locator('#zoom[data-frame="mesh"]').waitFor({ timeout: 12000 });
      await page.locator('[data-tone="blue"]').click();
      await page.locator('[data-type="any-pla"]').click();
    }
    assert.deepEqual(errors, []);
    console.log('Local mesh rendering works for both phone types, a label and a guard with networking off.');
  } finally {
    await browser.close();
  }
}
