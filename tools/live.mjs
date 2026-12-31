// Compare the public, signed-out responses to the release files. No printer or write operations.
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { archive, comments } from '../dist/archive/origins.js';
const targets = { archive, comments };

async function check(name) {
  const host = targets[name];
  if (!host?.startsWith('https://')) throw Error('Use a production build.');
  const root = resolve('dist', name);
  const get = async (path, init = {}) =>
    fetch(host + path, { redirect: 'manual', signal: AbortSignal.timeout(40000), ...init });
  const page = await get('/');
  if (page.status !== 200) throw Error(name + ' guest home returned ' + page.status);
  const release = page.headers.get('x-kitshn-release');
  assert.ok(release, 'No active Kitshn release header');
  assert.ok(
    Buffer.from(await page.arrayBuffer()).equals(readFileSync(resolve(root, 'index.html'))),
    'Unexpected home document',
  );
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name !== 'index.html')
    .map((f) => resolve(f.parentPath, f.name).slice(root.length));
  const queue = [...files];
  async function compare() {
    while (queue.length) {
      const file = queue.shift();
      const response = await get(file);
      assert.equal(response.status, 200, file);
      assert.ok(
        Buffer.from(await response.arrayBuffer()).equals(readFileSync(root + file)),
        'File mismatch ' + file,
      );
      if (response.headers.get('x-kitshn-release'))
        assert.equal(response.headers.get('x-kitshn-release'), release);
    }
  }
  await Promise.all(Array.from({ length: 5 }, compare));
  const who = await (await get('/_kitshn/me')).json();
  assert.equal(who.signedIn, false);
  assert.equal(who.canView, true);
  assert.equal(who.canUse, false);
  const next = name === 'comments' ? '/' : '/#requests/daybreak/10601';
  const login = await get('/_kitshn/login?next=' + encodeURIComponent(next));
  assert.ok([301, 302, 303, 307, 308].includes(login.status));
  const location = new URL(login.headers.get('location'), host);
  assert.notEqual(location.href, new URL(next, host).href, 'Login loops back to the signed-out page');
  const path = name === 'comments' ? 'conversation' : 'mine';
  const params = name === 'comments' ? { topic: 'home', before: Number.MAX_SAFE_INTEGER, tie: 'z' } : {};
  const read = await get('/_kitshn/query/' + path, {
    method: 'POST',
    headers: { origin: host, 'x-kitshn-requested': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ params }),
  });
  if (name === 'archive') {
    for (const collection of ['prints', 'pictures', 'desk', 'previews', 'orders'])
      assert.ok([401, 403].includes((await get('/_kitshn/data/' + collection)).status), 'Unexpected public access to ' + collection);
    const facts = await get('/_kitshn/query/lab', { method: 'POST', headers: { origin: host, 'x-kitshn-requested': '1', 'content-type': 'application/json' }, body: '{"params":{"after":""}}' });
    assert.equal(facts.status, 200);
    for (const row of (await facts.json()).rows) assert.deepEqual(Object.keys(row).sort(), ['at', 'data', 'id']);
    assert.ok([401, 403].includes(read.status), 'Unexpected request history access');
    for (const query of ['my_uploads', 'my_files', 'inbox_files', 'request_access', 'inbox_access']) {
      const answer = await get('/_kitshn/query/' + query);
      assert.ok([401, 403].includes(answer.status), 'Unexpected public access to ' + query);
    }
    assert.ok(who.recovery.actions.includes('upload'), 'Upload support missing');
    assert.ok(
      [401, 403].includes((await get('/_kitshn/data/requests')).status),
      'Unexpected request collection access',
    );
  } else {
    assert.equal(read.status, 200);
    const data = await read.json();
    for (const row of data.rows)
      assert.ok(Object.keys(row).every((k) => ['id', 'at', 'alias', 'body', 'mine'].includes(k)));
  }
  console.log(name, release, files.length + 1, 'files match. Anonymous view and login route verified.');
}
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(targets)) await check(name);
