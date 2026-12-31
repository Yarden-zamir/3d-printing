import { readFileSync } from 'node:fs';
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
    // Color first, then type. The list stays empty until there is a color.
    await click('[data-picker="catalog-filament"] .choice-button');
    assert.equal(await locate('.choice-results [role=option]').count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await click('.pick-tones [data-tone="blue"]');
    await page.screenshot({ path: join(output, 'catalog-steps-390.png') });
    await page.setViewportSize({ width: 1380, height: 1090 });
    assert.match(await locate('.choice-results [role=option]').first().textContent(), /PLA.*On hand/s);
    await page.screenshot({ path: join(output, 'catalog-steps.png') });
    await locate('.choice-results [role=option]').first().click();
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
    const withPhoto = JSON.parse(readFileSync('data/published-models.json')).filter((m) => m.photo);
    assert.equal((await covers()).length, withPhoto.length);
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
    assert.equal(await locate('[data-tone="blue"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await locate('[data-type="any-pla"]').getAttribute('aria-pressed'), 'true');
    await click('[data-type="any-tpu"]');
    assert.ok(page.url().endsWith('#model/two-to-one-d2/any-tpu-blue'));
    await click('[data-tone="red"]');
    assert.match(await locate('[data-type="any-tpu"]').textContent(), /On hand/);
    assert.ok(page.url().endsWith('#model/two-to-one-d2/53200'));
    assert.equal(await locate('#request-model').getAttribute('href'), '#requests/two-to-one-d2/53200');
    await page.locator('[data-clear-filament]').click();
    assert.ok(page.url().endsWith('#model/two-to-one-d2'));
    // The color shows on the model at once. The type completes the choice.
    assert.ok(await locate('[data-type="any-pla"]').isDisabled());
    await click('[data-tone="blue"]');
    await blue('#zoom');
    assert.equal(await locate('#request-model').getAttribute('href'), null);
    assert.match(await locate('.chosen').textContent(), /Now choose a filament type/);
    await click('[data-all-types]');
    await click('[data-type="any-asa"]');
    assert.match(await locate('.choice-line').textContent(), /ASA · Blue/);
    await page.locator('[data-clear-filament]').click();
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
    await click('.more-options');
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
    // A color without a type cannot be sent. The form leads to the missing step.
    await page.fill('textarea', 'Blue test');
    await click('[data-tone="white"]');
    await click('form [type=submit]');
    assert.ok(await page.evaluate(() => document.activeElement.matches('[data-type]')));
    assert.equal(await locate('.post').count(), 0);
    await click('.more-options');
    await page.fill('.filament-search', '10604');
    await click('[data-line="GFA00"]');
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
    await click('[data-tone="black"]');
    await click('[data-type="any-petg"]');
    assert.match(await locate('.choice-line').textContent(), /eSUN PETG\+HS · Black/);
    // Every picture of a print stands on the page of its object, and only of that object.
    const captions = () => locate('.pictures figcaption').allTextContents();
    assert.equal((await captions()).length, 10);
    // Six pictures show at first. One press shows them all.
    assert.equal(await locate('.pictures figure:visible').count(), 6);
    await click('.all-pictures');
    assert.equal(await locate('.pictures figure:visible').count(), 10);
    assert.ok(!(await captions()).some((text) => text.includes('Superbloom case on the phone')));
    await locate('#zoom.view-ready canvas').waitFor();
    await page.waitForFunction(() => {
      const c = document.querySelector('#zoom canvas');
      const [r, g, b, a] = c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
      return a && Math.max(r, g, b) < 80;
    });
    await click('[data-tone="blue"]');
    await click('[data-type="any-pla"]');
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
    await page.fill('.filament-search', 'PPS-CF');
    await click('[data-line="GFT02"]');
    assert.match(await locate('.supply-note').textContent(), /cannot print/);
    await click('[data-tone="red"]');
    await click('[data-type="any-tpu"]');
    await click('#request-model');
    await locate('form').waitFor();
    assert.match(await locate('.choice-line').textContent(), /TPU for AMS · Red/);
    await page.fill('textarea', 'On hand test');
    await click('form [type=submit]');
    await page.getByText('On hand test', { exact: true }).waitFor();
    assert.doesNotMatch(await locate('.post .saved-filament').first().textContent(), /supply/);
    // A legacy one-filament link recolors the body but leaves the red trim.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + '/#model/poppy-axolotl/10601');
    const areas = locate('.area-choice');
    const expectPoppy = (root, body, accent) => page.waitForFunction(([root, body, accent]) => {
      const c = document.querySelector(root + ' canvas');
      if (!c) return false;
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const count = { blue: 0, yellow: 0, red: 0, black: 0 };
      for (let i = 0; i < px.length; i += 16) {
        if (px[i + 3] < 200) continue;
        const r = px[i], g = px[i + 1], b = px[i + 2];
        if (r > g + 90 && r > b + 90) count.red++;
        if (b > r + 90 && b > g + 50) count.blue++;
        if (Math.min(r, g) > b + 60) count.yellow++;
        if (Math.max(r, g, b) < 80) count.black++;
      }
      return count[body] > 500 && count[accent] > 100;
    }, [root, body, accent]);
    await expectPoppy('#zoom', 'blue', 'red');
    assert.match(await locate('.copy dl').innerText(), /176\.1 × 64\.6 × 29\.0 mm/);
    assert.equal(await areas.count(), 2);
    assert.match(await areas.nth(1).locator('summary').innerText(), /Gills, face & paws.*Red/s);
    await locate('#picker [data-original]').press('Enter');
    await expectPoppy('#zoom', 'black', 'red');
    assert.ok(page.url().endsWith('#model/poppy-axolotl'));
    for (const [i, color, type] of [[0, 'blue', 'pla'], [1, 'yellow', 'tpu']]) {
      const area = areas.nth(i);
      await area.locator('summary').press('Enter');
      await area.locator('[data-tone="' + color + '"]').press('Space');
      await area.locator('[data-type="any-' + type + '"]').press('Space');
      await area.locator('summary').press('Enter');
    }
    const path = 'poppy-axolotl/10601+any-tpu-yellow';
    assert.ok(page.url().endsWith('#model/' + path));
    await page.reload();
    await expectPoppy('#zoom', 'blue', 'yellow');
    await click('a.back');
    await locate('[data-spin="poppy-axolotl"]').scrollIntoViewIfNeeded();
    await expectPoppy('[data-spin="poppy-axolotl"]', 'blue', 'yellow');
    await click('[href="#model/' + path + '"] h3');
    await click('#request-model');
    await expectPoppy('#request-preview', 'blue', 'yellow');
    assert.match(await locate('[data-picker="requested-model"] button').textContent(), /176\.1 × 64\.6 × 29\.0 mm/);
    assert.equal(await areas.count(), 2);
    await click('form [type=submit]');
    await page.locator('.saved-filament').filter({ hasText: /Body, head & gill veins: .*Blue.*Gills, face & paws: TPU · Yellow.*supply/ }).waitFor();
    // Switching models in an existing draft replaces the controls, not the form.
    await page.fill('textarea', 'Keep my draft');
    for (const [term, n] of [['Poppy', 2], ['Daybreak', 0]]) {
      await click('[data-picker="requested-model"] button');
      await page.fill('.choice-search', term);
      await page.keyboard.press('Enter');
      assert.equal(await areas.count(), n);
      assert.equal(await locate('textarea').inputValue(), 'Keep my draft');
    }
    assert.equal(await locate('.filament-search').count(), 1);
    assert.deepEqual(errors, []);
    console.log('Workshop, model tint, shades, custom names and per-area request choices passed.');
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
