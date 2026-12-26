import assert from 'node:assert/strict';
import { join } from 'node:path';

const tiny = (n) => ({
  name: 'test-' + n + '.stl',
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(
    'solid ' +
      n +
      '\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid ' +
      n,
  ),
});

export async function attachmentChecks(browser, base, output, owner) {
  const page = await browser.newPage({ viewport: { width: owner ? 1280 : 390, height: 940 } });
  page.setDefaultTimeout(12000);
  const errors = [],
    external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().startsWith('https://')) external.push(r.url());
  });
  const locate = (s) => page.locator(s);
  const files = locate('[type=file]'),
    details = locate('textarea'),
    submit = locate('form [type=submit]');
  const shot = async (name) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: join(output, name + '.png'), fullPage: true });
  };
  try {
    await page.goto(base + '/#requests');
    await details.waitFor();
    assert.match(await locate('.attachments').innerText(),/512 MiB across all requests/);
    assert.equal(await locate('select').count(), 0);
    await locate('[data-picker="requested-model"] button').click();
    assert.equal(await locate('form .choice-panel').count(), 1);
    assert.equal(await locate('dialog[open]').count(), 0);
    await locate('.choice-search').fill('pixel 9a');
    await locate('.pick-sections [data-scope=printed]').click();
    assert.equal(await locate('.choice-results [role=option]').count(), 1);
    await shot('pick-a-model');
    await locate('.choice-results [role=option]').click();
    assert.equal(await locate('[name=model]').inputValue(), 'daybreak');
    await locate('[data-tone="red"]').click();
    await locate('[data-type="any-tpu"]').click();
    const url = 'https://www.printables.com/model/1482697-test-print';
    await locate('[name=modelUrl]').fill(url);
    assert.equal(await locate('iframe').count(), 0);
    assert.equal(external.length, 0);
    await page.route('https://www.printables.com/embed/*', (route) =>
      route.fulfill({ body: '<html><body>Model</body></html>', contentType: 'text/html' }),
    );
    await locate('#url-preview button').click();
    await locate('.model-embed').waitFor();
    assert.equal(
      await locate('.model-embed').getAttribute('src'),
      'https://www.printables.com/embed/1482697',
    );
    await locate('#url-preview button').click();
    await files.setInputFiles({ ...tiny(0), name: 'unwanted.gcode.3mf' });
    await locate('.file-error').filter({ hasText: 'before slicing' }).waitFor();
    await files.setInputFiles([tiny(1), tiny(2), tiny(3), tiny(4)]);
    await locate('.file-error').filter({ hasText: 'up to 3' }).waitFor();
    await files.setInputFiles([tiny(1), tiny(2)]);
    await details.fill('Attachment test');
    await shot('request-files');
    let writes = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/recovery/upload')) writes++;
    });
    // A committed upload with a lost acknowledgement must not send a second copy.
    await page.route(
      '**/_kitshn/recovery/upload',
      async (route) => {
        const result = await route.fetch();
        if (result.status() !== 201)
          console.log('Upload error', result.status(), (await result.text()).slice(0, 240));
        await route.abort();
      },
      { times: 1 },
    );
    await submit.click();
    await locate('.post .file-summary').first().waitFor();
    assert.equal(writes, 2);
    assert.equal(await locate('.post .file-summary').count(), 2);
    assert.equal(await locate('.post .model-link a').getAttribute('href'), url);
    const stored = await page.evaluate(async () => {
      const { default: kit } = await import('/_kitshn/sdk.js');
      return (await kit.query('my_uploads', {})).rows;
    });
    assert.equal(stored.length, 2);
    assert.ok(stored.every((x) => x.linked));
    const response = await page.request.get(base + '/_kitshn/uploads/' + stored[0].id);
    if (owner) {
      assert.equal(response.status(), 200);
      assert.equal(await locate('a.file-summary').count(), 2);
      assert.equal(
        (await response.body()).toString(),
        tiny(stored[0].filename === 'test-1.stl' ? 1 : 2).buffer.toString(),
      );
      assert.equal(await locate('a.file-summary').first().getAttribute('download'), stored[0].filename);
    } else {
      assert.equal(await locate('a.file-summary').count(), 0);
      assert.ok([401, 403].includes(response.status()));
    }
    await files.setInputFiles([tiny(3), tiny(4), tiny(5)]);
    await locate('.file-error').filter({ hasText: 'up to 4' }).waitFor();
    await files.setInputFiles([tiny(3), tiny(4)]);
    await details.fill('Second file request');
    await submit.click();
    await page.getByText('Second file request', { exact: true }).waitFor();
    assert.equal(await locate('.post .file-summary').count(), 4);
    await files.setInputFiles(tiny(5));
    await locate('.file-error').filter({ hasText: 'up to 4' }).waitFor();
    await shot(owner ? 'manager-downloads' : 'family-files');
    // Simulate another device racing us with one additional transfer.
    const result = await page.evaluate(async () => {
      const { default: kit } = await import('/_kitshn/sdk.js');
      const f = await kit.upload(new File(['fifth'], 'race.stl'));
      await kit.collection('requests').add({ model: '', details: 'Out of quota', file1: f.id });
      return { id: f.id, visible: (await kit.query('my_files', {})).rows.map((x) => x.id) };
    });
    assert.equal(result.visible.length, 4);
    assert.ok(!result.visible.includes(result.id));
    assert.deepEqual(errors, []);
    console.log(
      owner ? 'Controller' : 'Requester',
      'file recovery, downloads, link preview, account quota and cross-device race passed.',
    );
  } catch (e) {
    console.log('Attachment debug', (await locate('main').innerText()).slice(-890), errors);
    throw e;
  } finally {
    await page.close();
  }
}

export async function attachmentRecovery(browser, base) {
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  const button = page.locator('form [type=submit]');
  const hint = (text) => page.locator('form [role=status]').filter({ hasText: text }).waitFor();
  const files = page.locator('[type=file]');
  const errors = [];
  let submissions = 0;
  let uploads = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().endsWith('/recovery/create/requests')) submissions++;
    if (r.url().endsWith('/recovery/upload')) uploads++;
  });
  try {
    await page.goto(base + '/#requests');
    // Follow a filament-only link while the preceding request still has a receipt.
    await page.locator('textarea').fill('Prior request');
    await page.route(
      '**/_kitshn/recovery/create/requests',
      async (route) => {
        const result = await route.fetch();
        assert.equal(result.status(), 201);
        await route.abort();
      },
      { times: 1 },
    );
    await button.click();
    await page.locator('[data-check]:enabled').waitFor();
    await page.goto(base + '/#requests/idea/53200');
    await hint('new draft is still here');
    assert.match(await page.locator('.choice-line').innerText(), /TPU for AMS · Red/);
    assert.equal(submissions, 1);
    submissions = 0;
    await page.locator('textarea').fill('Keep my draft');
    await files.setInputFiles({ ...tiny(1), name: 'x'.repeat(125) + '.stl' });
    await page.locator('.file-error').filter({ hasText: '128 characters' }).waitFor();
    await files.setInputFiles({ ...tiny(1), name: '.stl' });
    await page.locator('.file-error').filter({ hasText: 'supported' }).waitFor();
    await files.setInputFiles({ ...tiny(1), name: 'new part.stl' });
    // An expired receipt returns "unknown". Never upload again without resolving the old one.
    await page.route(
      '**/_kitshn/recovery/prepare',
      async (route) => {
        const result = await route.fetch();
        await route.fulfill({ response: result, json: { ...(await result.json()), expires: 1 } });
      },
      { times: 1 },
    );
    await page.route(
      '**/_kitshn/recovery/upload',
      (route) => route.fulfill({ status: 409, json: { error: { code: 'full', message: 'Staging full' } } }),
      { times: 1 },
    );
    await button.click();
    await hint('no space');
    await button.click();
    await hint('receipt expired');
    assert.equal(uploads, 1);
    assert.equal(submissions, 0);
    await page.locator('[data-resolve]').click();
    await page.locator('[data-resolve]').click();
    // The service saves a valid fixture but the reply carries a changed name.
    await page.route(
      '**/_kitshn/recovery/upload',
      async (route) => {
        const result = await route.fetch();
        await route.fulfill({
          response: result,
          json: { ...(await result.json()), filename: 'truncated.st' },
        });
      },
      { times: 1 },
    );
    await button.click();
    await hint('filename or size changed');
    assert.equal(submissions, 0);
    assert.equal(uploads, 2);
    await page.locator('[data-unpick]').click();
    await page.locator('[data-reuse]').click();
    await page.route('**/_kitshn/recovery/create/requests', (route) => route.abort(), { times: 1 });
    await button.click();
    await page.locator('[data-retry]:enabled').waitFor();
    assert.equal(submissions, 1);
    await page.locator('[data-unpick]').click();
    assert.ok(await page.locator('[data-clean]').isDisabled());
    await page.locator('[data-reuse]').click();
    // The same user on another device has deleted a loose file after the interrupted submission.
    await page.evaluate(async () => {
      const { default: kit } = await import('/_kitshn/sdk.js');
      const stored = (await kit.query('my_uploads', {})).rows;
      if (stored.length !== 1 || stored[0].filename !== 'new_part.stl') throw Error('Missing stored fixture');
      await kit.cleanupUpload(stored[0].id);
    });
    await page.locator('[data-retry]').click();
    await hint('no longer available');
    assert.equal(submissions, 1);
    assert.equal(uploads, 2);
    assert.ok(await button.isDisabled());
    assert.equal(await page.locator('textarea').inputValue(), 'Keep my draft');
    assert.deepEqual(errors, []);
    console.log(
      'Storage exhaustion, expired upload, changed filename, unresolved cleanup and deleted-file retry passed.',
    );
  } finally {
    await page.close();
  }
}
