import { connect } from 'node:tls';
import { isIPv4 } from 'node:net';
import { readFileSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mergeReport, stateOf } from './report.mjs';

// P2S 01.02 can hang on a TLS 1.3 ClientHello. Only target a literal private LAN address.
// For the first read use a trusted, isolated LAN; pin subsequent sessions to that leaf.
export function credentials({ host, codeFile, pin }) {
  if (!isIPv4(host) || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) throw Error('Provide a private LAN IPv4 address.');
  if (pin != null && (typeof pin !== 'string' || !/^(?:[\da-f]{64}|(?:[\da-f]{2}:){31}[\da-f]{2})$/i.test(pin)))
    throw Error('Expected a SHA-256 fingerprint.');
  if (process.env.DEBUG || process.env.NODE_DEBUG || process.env.NODE_DEBUG_NATIVE)
    throw Error('Disable debug logging before connecting.');
  try {
    const info = statSync(codeFile);
    if (!info.isFile() || info.size > 4096) throw Error();
    const { serial, accessCode } = JSON.parse(readFileSync(codeFile, 'utf8').replace(/^\uFEFF/, ''));
    if (typeof serial === 'string' && /^22E[A-Z0-9]{8,20}$/.test(serial) &&
        typeof accessCode === 'string' && /^[A-Za-z0-9]{8}$/.test(accessCode)) return { serial, accessCode };
  } catch { /* no path, contents or parser exceptions */ }
  throw Error('Provide --code-file pointing to a private UTF-8 JSON file with serial and accessCode for the P2S.');
}
export const tlsOptions = { minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', rejectUnauthorized: false };
export function fingerprint(socket, pin) {
  const id = socket.getPeerCertificate()?.fingerprint256;
  if (!id || (pin && id.replaceAll(':', '').toUpperCase() !== pin.replaceAll(':', '').toUpperCase()))
    throw Error('Printer TLS fingerprint mismatch. No login attempted.');
  return id;
}

// A delta which happens to contain gcode_state is not a safe control snapshot.
export function fullStatus(p) {
  return (p?.msg == null || p.msg === 0) && typeof p?.gcode_state === 'string' && Array.isArray(p.hms) &&
    p.hms.every(h => Number.isInteger(h?.attr) && Number.isInteger(h?.code)) &&
    Number.isInteger(p.print_error) && (typeof p.fun === 'string' || Number.isInteger(p.flag3));
}

// MQTT 3.1.1, clean session, no command queue, QoS 0. Only the read-only watcher reconnects.
// The packet codec handles fragmentation, variable lengths and coalesced frames.
export async function session(opts, use, dial = connect) {
  const { serial, accessCode } = credentials(opts);
  const { parser, generate } = await import('mqtt-packet');
  const topic = 'device/' + serial;
  const socket = dial({ ...tlsOptions, host: opts.host, port: 8883 });
  const decoder = parser();
  const opened = Date.now();
  const done = Promise.withResolvers();
  let finished = false, started = false, id, report, last = Date.now(), waiting, snapshot, snapshotAt;
  const close = err => {
    if (finished) return;
    finished = true;
    if (waiting) waiting.reject(err ?? Error('Connection closed.'));
    if (err) done.reject(err); else done.resolve();
  };
  const write = packet => {
    if (finished || socket.destroyed) throw Error('Connection lost; verify printer before another action.');
    socket.write(generate(packet));
  };
  const publish = request => write({ cmd: 'publish', qos: 0, topic: topic + '/request', payload: JSON.stringify(request) });
  const pushAll = () => publish({ pushing: { sequence_id: '0', command: 'pushall', version: 1, push_target: 1 } });
  const channel = {
    get connected() { return !finished && !socket.destroyed; },
    get report() { return report; },
    get snapshot() { return snapshot; },
    get snapshotAge() { return Date.now() - snapshotAt; },
    async refresh() {
      pushAll();
      await channel.waitFor((_, delta) => fullStatus(delta));
    },
    get fingerprint() { return id; },
    publish, pushAll,
    closed: done.promise,
    waitFor(predicate, timeout = 30000, sequence = null) {
      if (finished || waiting) throw Error('Status stream is not available.');
      const w = waiting = { ...Promise.withResolvers(), predicate, sequence };
      const timer = setTimeout(() => w.reject(Error('No confirming report. Verify printer before another action.')), timeout);
      return w.promise.finally(() => { clearTimeout(timer); waiting = null; });
    },
  };
  const abort = () => close();
  const ping = setInterval(() => {
    if (Date.now() - (started ? last : opened) >= (started ? 90000 : 20000)) close(Error('No usable status from Carl.'));
    else if (started && !socket.destroyed && !finished) write({ cmd: 'pingreq' });
  }, 10000);
  opts.signal?.addEventListener('abort', abort);
  socket.on('error', () => close(Error('Printer TLS connection failed.')));
  socket.on('close', () => close(Error('Printer disconnected.')));
  socket.once('secureConnect', () => {
    try {
      id = fingerprint(socket, opts.pin);
      write({ cmd: 'connect', protocolVersion: 4, clean: true, keepalive: 30, clientId: 'lab-' + randomUUID().slice(0, 12),
        username: 'bblp', password: Buffer.from(accessCode) });
    } catch (e) { close(e); }
  });
  decoder.on('error', () => close(Error('Invalid MQTT response.')));
  socket.on('data', chunk => {
    try { decoder.parse(chunk); } catch { close(Error('Invalid MQTT stream.')); }
  });
  decoder.on('packet', packet => {
    if (finished) return;
    if (packet.cmd === 'connack') {
      if (packet.returnCode !== 0) return close(Error('MQTT login refused. Check private file and firmware.'));
      write({ cmd: 'subscribe', messageId: 1, subscriptions: [{ topic: topic + '/report', qos: 0 }] });
    } else if (packet.cmd === 'suback') {
      if (packet.granted[0] !== 0) return close(Error('MQTT subscription refused.'));
      pushAll();
    } else if (packet.cmd === 'publish' && !packet.retain && packet.topic === topic + '/report') {
      let frame;
      try {
        frame = JSON.parse(packet.payload.toString(), (_, v) => typeof v === 'string'
          ? v.replaceAll(accessCode, '[private]').replaceAll(serial, '[private]') : v);
      } catch { return; }
      const p = frame?.print;
      if (p?.command !== 'push_status') {
        const response = p ?? frame?.system;
        if (waiting?.sequence && waiting.sequence === response?.sequence_id?.toString() &&
            (response.result != null && !['success', '0'].includes(String(response.result).toLowerCase()) || +response.reason > 0))
          waiting.reject(Error('Printer refused the command. Inspect the reported errors.'));
        return;
      }
      last = Date.now();
      report = mergeReport(report, p);
      if (fullStatus(p)) {
        snapshot = mergeReport({}, p);
        if (opts.requireFull) report = snapshot;
        snapshotAt = last;
      }
      try {
        opts.onReport?.({ print: p });
        if (!started && report.gcode_state && (opts.requireFull ? fullStatus(p) : p.msg === 0 || report.fun || report.flag3 != null || p.ams)) {
          started = true;
          Promise.resolve().then(() => use(channel)).then(done.resolve, done.reject);
        }
        if (waiting && waiting.predicate(report, p, stateOf(report))) waiting.resolve(stateOf(report));
      } catch { close(Error('Status processing failed; check local storage and report format.')); }
    }
  });
  try { return await done.promise; }
  finally {
    close();
    clearInterval(ping);
    opts.signal?.removeEventListener('abort', abort);
    socket.destroy();
  }
}
