import assert from 'node:assert/strict';

const visibility = async (page, hidden) =>
  page.evaluate((flag) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: flag });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

export async function changesWhileReading(page) {
  // A tab that lost its owner account must not render results from a delayed read.
  let done,
    open,
    switched = false;
  const blocked = new Promise((r) => (done = r)),
    release = new Promise((r) => (open = r));
  const user = async (route) => {
    const current = await route.fetch();
    const me = await current.json();
    await route.fulfill({
      response: current,
      json: switched
        ? { ...me, canUse: false, canControl: false, level: 'view', principalId: 'different' }
        : { ...me, canUse: true, canControl: true, level: 'control' },
    });
  };
  const stale = async (route) => {
    done();
    await release;
    await route.fulfill({
      json: {
        rows: [
          {
            id: 'private',
            createdAt: 1,
            createdBy: 'original',
            data: { model: 'daybreak', details: 'PRIOR ACCOUNT REQUEST' },
          },
        ],
      },
    });
  };
  await page.route('**/_kitshn/me', user);
  // This fixture simulates a controller on a use-only test site, including its private file query.
  await page.route('**/_kitshn/query/inbox_files', (r) => r.fulfill({ json: { rows: [] } }), { times: 1 });
  await page.route('**/_kitshn/data/requests?**', stale, { times: 1 });
  await page.locator('.request').click();
  await Promise.race([
    blocked,
    page.waitForTimeout(9000).then(() => {
      throw Error('History read missing');
    }),
  ]);
  await visibility(page, true);
  switched = true;
  await visibility(page, false);
  await page.locator('[name=contact]').waitFor();
  const old = page.waitForResponse((r) => r.url().includes('/_kitshn/data/requests?'));
  open();
  await old;
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal(await page.getByText('PRIOR ACCOUNT REQUEST').count(), 0);
  // The new identity gets an empty guest form.
  assert.equal(await page.locator('textarea').inputValue(), '');
  assert.equal(await page.locator('#requests').count(), 0);
  await page.unroute('**/_kitshn/me', user);
}

export async function preparingTwice(page) {
  let entered, send;
  const pending = new Promise((r) => (entered = r)),
    release = new Promise((r) => (send = r));
  const submit = 'form [type=submit]';
  const message = 'Single save across navigation';
  let writes = 0;
  const count = (r) => {
    if (r.url().includes('/recovery/create/requests')) writes++;
  };
  page.on('request', count);
  await page.route(
    '**/_kitshn/recovery/init',
    async (route) => {
      const res = await route.fetch();
      entered();
      await release;
      await route.fulfill({ response: res });
    },
    { times: 1 },
  );
  const originalEditor = await page.locator('textarea').elementHandle();
  await page.fill('textarea', message);
  await page.click(submit);
  await Promise.race([
    pending,
    page.waitForTimeout(9000).then(() => {
      throw Error('No receipt was prepared');
    }),
  ]);
  await page.locator('nav [href="#models"]').click();
  await page.locator('.search').waitFor();
  await page.locator('.request').click();
  await page.fill('textarea', message);
  await page.click(submit);
  await page.locator('.post').filter({ hasText: message }).waitFor();
  const reply = page.waitForResponse((r) => r.url().endsWith('/recovery/init'));
  send();
  await reply;
  await page.waitForFunction((editor) => !editor.disabled, originalEditor);
  await originalEditor.dispose();
  assert.equal(writes, 1);
  page.off('request', count);
}

export async function offlineDuringCheck(page) {
  const draft = 'Draft should remain private while offline';
  await page.fill('textarea', draft);
  await page.route('**/_kitshn/me', (r) => r.abort(), { times: 1 });
  await visibility(page, true);
  await visibility(page, false);
  await page.getByRole('button', { name: 'Try again' }).waitFor();
  assert.ok(!(await page.locator('textarea').isVisible()));
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator('textarea').waitFor();
  assert.equal(await page.inputValue('textarea'), draft);
}
