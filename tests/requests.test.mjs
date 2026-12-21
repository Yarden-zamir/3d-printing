import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileProblem } from '../site/archive/request-input.js';
import { parseModelLink } from '../site/archive/request-input.js';

const limits = JSON.parse(readFileSync('data/file-limits.json'));
test('only recognized public model links resolve to a third-party frame', () => {
  const uid = '7w7pAfrCfjovwykkEeRFLGw5SXS';
  for (const [input, viewer] of [
    ['https://www.printables.com/model/1482697-case/files?x=1', 'https://www.printables.com/embed/1482697'],
    ['https://www.tinkercad.com/things/1zSgcB31i9w-3dbenchy', 'https://www.tinkercad.com/embed/1zSgcB31i9w'],
    ['https://sketchfab.com/3d-models/bob-' + uid, 'https://sketchfab.com/models/' + uid + '/embed'],
    ['https://www.thingiverse.com/thing:12345', ''],
    ['https://makerworld.com/en/models/2031449-pixel-9a-case-tpu#profileId-2190769', ''],
    ['https://example.org/model/1482697', ''],
    ['https://printables.com.other.example/model/1482697', ''],
  ]) {
    assert.equal(parseModelLink(input).embed, viewer);
    assert.equal(parseModelLink(input).href, input);
  }
  for (const invalid of [
    'javascript:void(0)',
    'http://example.org',
    'file:///bad',
    'text',
    'https://a:b@example.org/',
    'https://example.org/' + 'x'.repeat(1201),
  ])
    assert.equal(parseModelLink(invalid), null);
});
test('model attachment formats and exact limits', () => {
  for (const ext of limits.formats)
    assert.equal(fileProblem({ name: 'part.' + ext.toUpperCase(), size: limits.perFileBytes }, limits), '');
  for (const name of ['part.gcode.3mf', 'print.gcode', 'file.html', 'noextension', 'example.zip'])
    assert.ok(fileProblem({ name, size: 20 }, limits));
  for (const size of [0, limits.perFileBytes + 1]) assert.ok(fileProblem({ name: 'ok.stl', size }, limits));
  assert.equal(limits.perRequest, 3);
  assert.equal(limits.perPerson, 4);
  assert.equal(limits.perFileBytes, 25 * 1024 * 1024);
});
