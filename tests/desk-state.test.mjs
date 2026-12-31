import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PC_QUIET_MS, orderId, orderState, pcState } from '../site/archive/desk-state.js';

const now = Date.parse('2026-12-31T12:00:00Z'), pc = (more = {}) => ({ seen: new Date(now - 60e3).toISOString(), owner_known: true, trusted: true, ...more });
test('the PC is offline once it is quiet, stopped or unknown', () => {
  assert.equal(pcState(pc(), now).online, true);
  assert.equal(pcState(pc({ seen: new Date(now - PC_QUIET_MS).toISOString() }), now).online, false);
  assert.equal(pcState(pc({ seen: 'broken' }), now).online, false);
  assert.deepEqual(pcState(pc({ stopped: new Date(now - 5e3).toISOString() }), now), { online: false, since: now - 5e3 });
  assert.equal(pcState(undefined, now).online, false);
});
test('only a receipt says that an order worked', () => {
  const on = pcState(pc(), now), off = pcState(pc({ stopped: new Date(now).toISOString() }), now), state = (o) => orderState({ pc: on, ...o }).state;
  assert.equal(state({}), 'waiting');
  assert.equal(state({ pc: off }), 'offline');
  assert.equal(state({ sent: 'unsure' }), 'unsure');
  assert.equal(state({ sent: 'failed' }), 'failed');
  assert.equal(state({ sent: 'unsure', receipt: { state: 'done', message: 'x' } }), 'done');
  assert.equal(state({ pc: off, receipt: { state: 'refused', message: 'x' } }), 'refused');
  assert.equal(state({ receipt: { state: 'something new', message: 'x' } }), 'refused');
  for (const more of [{ owner_known: false }, { trusted: false }]) assert.notEqual(orderState({ pc: pcState(pc(more), now) }).text, orderState({ pc: on }).text);
  assert.match(orderId(), /^[A-Za-z0-9_-]{1,64}$/);
});
