// The twin is Python. This runs its own tests, so `npm test` covers it. Without uv it says so and skips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const uv = spawnSync('uv', ['--version']).status === 0;
test('virtual Carl speaks on broken parts and stays quiet on sound ones', { skip: !uv && 'uv is not installed' }, () => {
  const r = spawnSync('uv', ['run', fileURLToPath(new URL('test_twin.py', import.meta.url))], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
