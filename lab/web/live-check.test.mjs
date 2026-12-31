import assert from 'node:assert/strict';
import test from 'node:test';
import { letters } from './live-check.mjs';
import { publicId } from './public.mjs';

test('the made-up print of the live check keeps its ID on the public site', () => {
  for (let n = 1798754400000; n < 1798754400000 + 9e10; n += 1234567891) {
    const id = `check-${letters(n)}-print`;
    assert.equal(publicId(id), id);
  }
});
