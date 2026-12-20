import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('all four before and after pairs have measured, printable geometry', () => {
  const rows = JSON.parse(readFileSync('experiments/modeling/results.json'));
  assert.deepEqual(
    rows.map((x) => x.trial),
    ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'D3'],
  );
  assert.equal(new Set(rows.map((x) => x.sha256)).size, 9);
  for (const r of rows) {
    assert.ok(r.watertight && r.shells === 1);
    assert.deepEqual(r.mm, [64, 36, 3.84]);
    assert.ok(r.strapGap > 0.4 && r.minimumSampledWeb > 18);
    assert.deepEqual(r.teeth, [24, 12]);
    assert.deepEqual(r.slicedTeeth, [24, 12]);
    assert.ok(r.rollingGap > 0.4 && !r.interference && r.depositedGap > 0.4);
    assert.equal(r.layers, 24);
    assert.equal(r.supports, false);
  }
});
