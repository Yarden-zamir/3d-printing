import { setTimeout as sleep } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { credentials, session } from './lan.mjs';
import { controlObserver, record, disconnected, status } from './recorder.mjs';

// Serialize camera work without ever blocking MQTT. At most one pending periodic request.
// Never delete evidence to free space. Count previous sessions against the same budget.
export function frames(store, opts, capture) {
  const seconds = Number(opts.frames ?? 0), budget = Number(opts.budgetMb ?? 512) * 1024 * 1024;
  if (!Number.isSafeInteger(seconds) || seconds < 0 || !Number.isSafeInteger(budget) || budget < 0)
    throw Error('Expected nonnegative whole frame interval (seconds) and storage budget (MiB).');
  let pending = Promise.resolve(), last = 0, busy = 0, exhausted = false;
  function observe(events) {
    if (!budget || exhausted) return;
    const alarm = events.some(e => ['pause', 'problem'].includes(e.kind));
    if (!alarm && (busy || !seconds || Date.now() - last < seconds * 1000)) return;
    const { observedAt, layer, job } = status(store);
    if (!alarm && !job) return;
    last = Date.now();
    const trigger = events.some(e => e.kind === 'pause') ? 'pause' : alarm ? 'problem' : 'interval';
    const meta = { layer, observedAt, trigger };
    busy++;
    pending = pending.then(async () => {
      if (exhausted) return;
      const used = store.get("SELECT coalesce(sum(bytes),0) AS n FROM files WHERE role='photo' AND json_extract(meta,'$.trigger') IS NOT NULL").n;
      const skip = message => store.event({ job, kind: 'frame-gap', source: 'calculated', severity: 'warning', data: meta, message });
      if (used >= budget) {
        exhausted = true;
        return skip('Camera storage budget exhausted. Existing pictures retained.');
      }
      if (status(store).job !== job) return skip('Job changed before camera request.');
      try {
        const shot = await capture(store, { ...opts, job, meta, maxBytes: budget - used });
        store.event({ job, at: shot.receivedAt, source: 'printer', kind: 'frame', message: 'Camera snapshot received',
          data: { ...meta, file: shot.file.id, age: shot.age ?? null } });
      } catch { skip('Camera snapshot unavailable or over budget.'); }
    }).finally(() => { busy--; });
  }
  return { observe, drain: () => pending };
}

export async function watch(store, opts, { connect = session, capture, output = () => {}, delay = sleep } = {}) {
  credentials(opts);
  const camera = frames(store, opts, capture ?? (await import('./media.mjs')).snapshot);
  let failures = 0;
  const onReport = stream => frame => {
    const events = record(store, frame, undefined, stream, opts.once ? null : opts.pin);
    if (!events) return;
    if (!opts.once) {
      camera.observe(events);
      for (const e of events) output(e);
    }
  };
  try {
    while (!opts.signal?.aborted) {
      try {
        const result = await connect({ ...opts, onReport: onReport(opts.once ? controlObserver : randomUUID()) }, channel => {
          failures = 0;
          const observed = { ...status(store), fingerprint: channel.fingerprint, tlsPinned: Boolean(opts.pin) };
          if (opts.once) return observed;
          output(observed);
          return channel.closed;
        });
        if (opts.once) return result;
        break;
      } catch (error) {
        if (opts.once || error.code === 'ERR_MODULE_NOT_FOUND') throw error;
        disconnected(store);
        const retrySeconds = Math.min(120, 10 * 2 ** failures++);
        output({ connected: false, error: error.message, retrySeconds });
        await delay(retrySeconds * 1000, null, { signal: opts.signal }).catch(() => {});
      }
    }
    disconnected(store, undefined, 'Recorder stopped');
    return { stopped: true };
  } finally { await camera.drain(); }
}
