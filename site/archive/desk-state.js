// What the owner's page may claim about an order. Pure rules, so they can be tested without a page.
export const PC_QUIET_MS = 11 * 60e3;

export function pcState(pc, now) {
  if (!pc) return { online: false, text: 'The PC has never reported here.' };
  const seen = Date.parse(pc.seen);
  if (pc.stopped) return { online: false, since: Date.parse(pc.stopped) };
  if (!(now - seen < PC_QUIET_MS)) return { online: false, since: seen };
  return { online: true, since: seen, held: !pc.owner_known ? 'unknown' : !pc.trusted ? 'same' : '' };
}
// `sent` is what this page knows: sending, unsure or saved. A receipt from the PC always wins.
export function orderState({ sent = 'saved', receipt, pc, mine = true }) {
  if (receipt) return { state: receipt.state === 'done' ? 'done' : 'refused', text: receipt.message };
  if (sent === 'sending') return { state: 'sending', text: 'Sending…' };
  if (sent === 'unsure') return { state: 'unsure', text: 'Not confirmed. The connection broke before the answer.' };
  if (sent === 'failed') return { state: 'failed', text: 'Not sent. Nothing changed.' };
  if (!mine) return { state: 'waiting', text: 'Not written by you. The PC will refuse it.' };
  if (!pc.online) return { state: 'offline', since: pc.since, text: pc.text || 'Waits for the PC.' };
  if (pc.held) return { state: 'waiting', text: pc.held === 'unknown' ? 'Waits until the PC knows your ID.' : 'Waits. The PC uses your own account, so it cannot tell who wrote this.' };
  return { state: 'waiting', text: 'Waits for the PC. This takes about a minute.' };
}
export const orderId = () => 'o' + crypto.randomUUID().replaceAll('-', '');
