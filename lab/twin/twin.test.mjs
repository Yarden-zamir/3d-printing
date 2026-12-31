// The twin is Python. This runs its own tests, so `npm test` covers it. Without uv it says so and skips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const uv = spawnSync('uv', ['--version']).status === 0;
for (const [file, what] of [['test_twin.py', 'virtual Carl speaks on broken parts and stays quiet on sound ones'], ['test_watch.py', 'the camera check warns on synthetic failures and stays quiet on a good print']]) test(what, { skip: !uv && 'uv is not installed' }, () => {
  const r = spawnSync('uv', ['run', fileURLToPath(new URL(file, import.meta.url))], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
