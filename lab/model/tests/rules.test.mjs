import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = fileURLToPath(new URL('.', import.meta.url));
const run = code => {
  const r = spawnSync('uv', ['run', '--project', '..', '--locked', '-'], { cwd: here, encoding: 'utf8', input: `import sys, json\nsys.path.insert(0, '..')\nfrom kit import Assembly\nimport manifold3d as md\nbox = md.Manifold.cube((5, 5, 5))\na = Assembly()\n${code}\nprint(json.dumps(a.description()))` });
  return r.status ? r.stderr.trim().split('\n').at(-1) : JSON.parse(r.stdout.trim().split('\n').at(-1));
};

test('the kit fills in what it knows about the plate and refuses names that are used twice', () => {
  const up = Object.fromEntries(run(`
a.add('foot', box, keep_pose=True); a.add('arm', box); a.add('hand', box); a.add('lid', box)
a.joint('foot', 'arm', (-5, 5), print_in_place=True); a.joint('arm', 'hand', (-5, 5), print_in_place=True)
a.joint('foot', 'lid', (-5, 5))`).parts.map(p => [p.id, p.print_up]));
  assert.deepEqual(up, { foot: [0, 0, 1], arm: [0, 0, 1], hand: [0, 0, 1], lid: undefined });

  const two = `a.add('foot', box, print_up=(0, 0, 1)); a.add('lid', box, print_up=(1, 0, 0))\n`;
  assert.match(run(`${two}a.joint('foot', 'lid', (-5, 5), print_in_place=True)`), /print_up differs/);
  assert.match(run(`a.add('foot', box, keep_pose=True, print_up=(1, 0, 0))`), /print_up is Z/);
  assert.deepEqual(run(`${two}a.load('foot', (0, 0, 5), (0, 0, -1), 'hand'); a.load('foot', (0, 0, 5), (0, 0, -9), 'hand')`).loads.map(l => l.id), ['load-1', 'load-2']);
  assert.match(run(`${two}a.load('foot', (0, 0, 5), (0, 0, -1), 'x', id='p'); a.load('lid', (0, 0, 5), (0, 0, -1), 'y', id='p')`), /Repeated load id/);
  assert.match(run(`${two}a.support('foot', (0, 0, 0), load='0')`), /does not exist/);
  assert.match(run(`${two}a.mate('foot', 'lid', 0.2); a.mate('lid', 'foot', 0.4)`), /One mate for each pair/);
});
