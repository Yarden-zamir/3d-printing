import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loginEnv, save } from './login.mjs';

test('the sync uses its own login and drops the identity of the caller', () => {
  const home = mkdtempSync(join(tmpdir(), 'lab-login-')), file = join(home, 'site-login.json');
  try {
    const env = { Path: 'x', KITSHN_ATTEST: 'thread', kitshn_attest_file: 'f', KITSHN_TOKEN: 'old' };
    assert.equal(loginEnv(home, env), env, 'Without a file nothing changes.');
    writeFileSync(file, JSON.stringify({ server: 'https://s.test', clientId: 'id', clientSecret: 'made-up' }));
    assert.deepEqual(loginEnv(home, env), { Path: 'x', KITSHN_SERVER: 'https://s.test', KITSHN_TOKEN: 'id:made-up' });
    for (const bad of ['{', '{"clientId":"id"}']) { writeFileSync(file, bad); assert.throws(() => loginEnv(home, env), /login\.mjs again/); }
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('the saved login can be read, written again and moved by this user', () => {
  const home = mkdtempSync(join(tmpdir(), 'lab-login-')), part = join(home, 'a.part'), file = join(home, 'a');
  try {
    save(part, { n: 1 }); save(part, { n: 2 }); renameSync(part, file);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { n: 2 });
  } finally { rmSync(home, { recursive: true, force: true }); }
});
