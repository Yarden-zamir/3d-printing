import { strict as assert } from 'node:assert';
import { join } from 'node:path';

// Exercise a real Kitshn test instance. Only the passkey round-trip uses a fake identity.
export async function materialPages(browser, base, output) {
  const page = await browser.newPage({ viewport: { width: 1380, height: 1090 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(9000);
  const locate = (s) => page.locator(s);
  const click = (s) => locate(s).click();
  const snapshot = async (tag, width) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo(0, 0);
    });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), tag);
    await page.screenshot({ path: join(output, 'filaments-' + tag + '.png'), fullPage: true });
  };
  try {
    await page.goto(base + '/#models');
    const card = '[data-spin="daybreak"]';
    await locate(card + ' canvas').waitFor();
    const total = await locate('#results [data-spin]').count();
    const choose = async (query) => {
      await click('[data-picker="catalog-filament"] .choice-button');
      await page.fill('.choice-search', query);
      await page.locator('.choice-search').press('Enter');
    };
    await choose('10601');
    assert.equal(await locate('#results a[href$="/10601"]').count(), total);
    assert.ok((await locate('#results canvas').count()) < total);
    const blue = (selector) =>
      page.waitForFunction((sel) => {
        const c = document.querySelector(sel + ' canvas');
        if (!c) return false;
        // Average the painted pixels. The middle of a design can be an opening.
        const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0,
          red = 0,
          blue = 0;
        for (let i = 0; i < px.length; i += 4)
          if (px[i + 3] > 200) {
            n++;
            red += px[i];
            blue += px[i + 2];
          }
        return n && (blue - red) / n > 40;
      }, selector);
    await blue(card);
    // Designs with a photo on the card switch to the painted model, and back.
    const covers = () =>
      page.evaluate(() => [...document.querySelectorAll('.cover-photo')].map((x) => getComputedStyle(x).opacity));
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.cover-photo')].every((x) => getComputedStyle(x).opacity === '0'),
    );
    assert.equal((await covers()).length, 4);
    await blue('[data-spin="makerworld-2094802"]');
    await page.screenshot({ path: join(output, 'published-painted.png') });
    // The list opens at the current choice and offers a one-step reset.
    await click('[data-picker="catalog-filament"] .choice-button');
    assert.ok(
      await locate('.choice-results [aria-selected="true"]').evaluate((row) => {
        const box = row.getBoundingClientRect(),
          frame = row.parentElement.getBoundingClientRect();
        return row.classList.contains('highlight') && box.top >= frame.top && box.bottom <= frame.bottom;
      }),
    );
    await click('[data-original]');
    assert.equal(await locate('#catalog-filament').inputValue(), 'auto');
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.cover-photo')].every((x) => getComputedStyle(x).opacity === '1'),
    );
    // A floating list closes when the keyboard leaves it, and Escape returns to its button.
    await click('[data-picker="series"] .choice-button');
    await locate('[data-state=""]').focus();
    assert.equal(await locate('.choice-panel').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.state), '');
    await click('[data-picker="series"] .choice-button');
    await page.keyboard.press('Escape');
    assert.equal(await locate('.choice-panel').count(), 0);
    assert.ok(await page.evaluate(() => document.activeElement.matches('[data-picker="series"] .choice-button')));
    await choose('10601');
    // The back link returns to the row the visitor left.
    const far = '#results .model[href^="#model/two-to-one-d2"]';
    await locate(far).scrollIntoViewIfNeeded();
    const depth = await page.evaluate(() => scrollY);
    assert.ok(depth > 900);
    await click(far + ' h3');
    await blue('#zoom');
    assert.ok(await locate('.related .model').count());
    assert.equal(await locate('.related .model a[href$="/10601"], .related a.model[href$="/10601"]').count(), await locate('.related .model').count());
    // The address follows the filament, so a reload and a shared link agree with the page.
    await click('[data-spool="53200"]');
    assert.ok(page.url().endsWith('#model/two-to-one-d2/53200'));
    assert.equal(await locate('#request-model').getAttribute('href'), '#requests/two-to-one-d2/53200');
    await page.locator('[data-clear-filament]').click();
    assert.ok(page.url().endsWith('#model/two-to-one-d2'));
    await click('a.back');
    await locate('#results').waitFor();
    assert.ok(Math.abs((await page.evaluate(() => scrollY)) - depth) < 60);
    await page.evaluate(() => scrollTo(0, 0));
    await page.fill('.search input', 'assembly line');
    await blue('[data-spin="assembly-line"]');
    await page.fill('.search input', '');
    await blue(card);
    await click(card);
    await blue('#zoom');
    assert.equal(await locate('#request-model').getAttribute('href'), '#requests/daybreak/10601');
    await click('#request-model');
    await locate('form').waitFor();
    assert.match(await locate('.choice-line').textContent(), /PLA Basic · Blue/);
    await click('nav [href="#models"]');
    assert.equal(await locate('#catalog-filament').inputValue(), '10601');
    await choose('original colors');
    assert.equal(await locate('#results a[href$="/10601"]').count(), 0);
    assert.equal(await locate('#catalog-filament').inputValue(), 'auto');
    await page.goto(base + '/#filaments');
    await locate('.sample .view-ready canvas').waitFor();
    assert.equal(await locate('.stock-card').count(), 3);
    await snapshot('shelf', 1380);
    for (const width of [320, 390, 768, 771, 820, 960]) await snapshot('shelf-' + width, width);
    await click('[data-spool="10601"]');
    await locate('.chosen .on-hand').waitFor();
    assert.match(await locate('.choice-line').textContent(), /PLA Basic · Blue/);
    await click('[data-picker="sample-model"] button');
    await page.fill('.choice-search', 'Two to one D2');
    await page.keyboard.press('Enter');
    await locate('.sample .view-ready canvas').waitFor();
    await click('[data-choice="bambu"]');
    assert.equal(await locate('[data-line]').count(), 51);
    await page.fill('.filament-search', 'PLA Basic white');
    await click('[data-line="GFA00"]');
    assert.match(await locate('.choice-line').textContent(), /Jade White/);
    assert.match(await locate('.supply-note').textContent(), /buy him/);
    await page.fill('.filament-search', 'PLA Basic green');
    await page.keyboard.press('Enter');
    assert.equal(await locate('.swatches.named button').count(), 3);
    assert.equal(await locate('#sample-request').getAttribute('href'), null);
    await click('.swatches.named button[aria-label^="Bright Green"]');
    assert.match(await locate('.choice-line').textContent(), /Bright Green/);
    assert.match(await locate('.supply-note').textContent(), /buy him/);
    await page.fill('.filament-search', 'PLA Basic Gradient Blue');
    await page.keyboard.press('Enter');
    assert.match(await locate('.choice-line').textContent(), /Gradient · Blueberry Bubblegum/);
    assert.match(await locate('.supply-note').textContent(), /buy him/);
    await page.fill('.filament-search', '10903');
    await click('[data-line="GFA00"]');
    assert.match(await locate('.choice-line').textContent(), /Gradient · Pink Citrus/);
    assert.match(await locate('.supply-note').textContent(), /buy him/);
    await snapshot('gradient', 1380);
    await click('[data-paint="10601"]');
    assert.doesNotMatch(await locate('.supply-note').textContent(), /buy/);
    await click('[data-paint="10604"]');
    assert.match(await locate('.supply-note').textContent(), /buy him/);
    assert.equal(await locate('#sample-request').getAttribute('href'), '#requests/two-to-one-d2/10604');
    await click('#sample-request');
    await locate('[name=details]').waitFor();
    assert.equal(await locate('[name=model]').inputValue(), 'two-to-one-d2');
    assert.match(await locate('.choice-line').textContent(), /Cobalt Blue/);
    await snapshot('supply', 390);
    await page.fill('textarea', 'Blue test');
    await click('form [type=submit]');
    await locate('.post .saved-filament').waitFor();
    assert.match(await locate('.post .saved-filament').first().textContent(), /Cobalt Blue.*supply/);
    await click('.more-options');
    await click('[data-choice="custom"]');
    await page.fill('[name=customFilament]', 'Bambu Lab PETG HF · White');
    assert.match(await locate('.supply-note').textContent(), /discontinued/);
    const custom = 'Pearl <b>test</b> silver';
    await page.fill('[name=customFilament]', custom);
    await page.fill('textarea', 'Custom test');
    assert.match(await locate('.supply-note').textContent(), /buy him/);
    assert.equal(await locate('.choice-line b b').count(), 0);
    await snapshot('by-name', 320);
    await click('form [type=submit]');
    await page.getByText('Custom test', { exact: true }).waitFor();
    assert.ok((await locate('.post .saved-filament').first().textContent()).includes(custom));
    assert.equal(await locate('.saved-filament b').count(), 0);
    assert.ok(!page.url().includes('Pearl'));
    assert.ok(!(await page.evaluate(() => JSON.stringify(sessionStorage))).includes('Pearl'));
    await page.goto(base + '/#model/daybreak');
    await click('[data-spool="esun-petg-hs-black"]');
    await locate('#zoom.view-ready canvas').waitFor();
    await page.waitForFunction(() => {
      const c = document.querySelector('#zoom canvas');
      const [r, g, b, a] = c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
      return a && Math.max(r, g, b) < 80;
    });
    await click('[data-spool="10601"]');
    await page.waitForFunction(() => {
      const c = document.querySelector('#zoom canvas');
      const [r, , b] = c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
      return b > r + 40;
    });
    await click('[data-view="0"]');
    await locate('#zoom[data-frame="inspect-0"]').waitFor();
    assert.equal(await locate('dialog[open]').count(), 0);
    assert.match(await locate('.choice-line').textContent(), /PLA Basic · Blue/);
    await snapshot('blue', 1380);
    await click('.more-options');
    await click('[data-choice="bambu"]');
    await page.fill('.filament-search', 'PPS-CF');
    await click('[data-line="GFT02"]');
    assert.match(await locate('.supply-note').textContent(), /cannot print/);
    await click('[data-spool="53200"]');
    await click('#request-model');
    await locate('form').waitFor();
    assert.match(await locate('.choice-line').textContent(), /TPU for AMS · Red/);
    await page.fill('textarea', 'On hand test');
    await click('form [type=submit]');
    await page.getByText('On hand test', { exact: true }).waitFor();
    assert.doesNotMatch(await locate('.post .saved-filament').first().textContent(), /supply/);
    assert.deepEqual(errors, []);
    console.log('Workshop, model tint, shades, custom names and three saved request choices passed.');
  } finally {
    await page.close();
  }
}

export async function checkOwnerPath(browser, base) {
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  const next = '/#requests/daybreak/53200';
  let passkey = false;
  let inboxReads = 0;
  await page.route('**/_kitshn/me', async (route) => {
    const original = await route.fetch();
    await route.fulfill({
      response: original,
      json: {
        ...(await original.json()),
        signedIn: true,
        passkey,
        canUse: passkey,
        canControl: passkey,
        level: passkey ? 'control' : 'view',
      },
    });
  });
  await page.route('**/_kitshn/data/requests?**', (route) => {
    inboxReads++;
    return route.continue();
  });
  await page.route('**/_kitshn/query/request_access', (route) =>
    route.fulfill({ status: 401, json: { error: { code: 'passkey' }, login: '/_kitshn/login/passkey' } }),
  );
  await page.route('**/_kitshn/login/passkey?**', async (route) => {
    const redirect = new URL(route.request().url()).searchParams.get('next');
    assert.equal(redirect, next);
    passkey = true;
    await route.fulfill({ status: 302, headers: { location: redirect } });
  });
  try {
    await page.goto(base + next);
    await page.getByText('Finish signing in', { exact: true }).waitFor();
    assert.equal(inboxReads, 0);
    assert.equal(await page.locator('form').count(), 0);
    await page.getByRole('button', { name: 'Continue with passkey' }).click();
    await page.getByText('Recent requests', { exact: true }).waitFor();
    assert.equal(await page.locator('[name=model]').inputValue(), 'daybreak');
    assert.match(await page.locator('.choice-line').textContent(), /TPU for AMS · Red/);
    assert.equal(inboxReads, 1);
    console.log('Simulated passkey upgrade restores the selected model, spool and owner inbox.');
  } finally {
    await page.close();
  }
}
