import test from 'node:test';
import assert from 'node:assert/strict';
import { withSlot } from '../slots.mjs';

test('never more jobs than slots, all finish, and a failure frees its slot', async () => {
  let now = 0, most = 0;
  const work = i => async () => { most = Math.max(most, ++now); await new Promise(d => setTimeout(d, 20)); now--; if (i === 0) throw Error('broken'); return i; };
  const r = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => withSlot(work(i), { first: 47901, slots: 2, pollMs: 10 })));
  assert.equal(most, 2); assert.equal(r.filter(x => x.status === 'fulfilled').length, 7);
});
