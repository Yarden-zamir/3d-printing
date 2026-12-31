import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Duplex, Writable } from 'node:stream';
import tls from 'node:tls';
import { openStore } from '../store.mjs';
import { snapshot, storage } from './media.mjs';

// The entire peer is in memory. No real socket, certificate, printer, or home directory.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'lab-media-'));
  const store = openStore(join(root, 'private'));
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  const code = 'Q' + randomBytes(4).toString('hex').slice(1), codeFile = join(root, 'device.json');
  writeFileSync(codeFile, '\ufeff' + JSON.stringify({ serial: '22ETESTFIXTURE1', accessCode: code }) + '\r\n');
  const opts = { host: '192.168.10.1', codeFile, pin: 'ab'.repeat(32) };
  const sim = { code, opts, store, connections: [], writes: 0 };
  t.mock.method(tls, 'connect', ({ host, port, minVersion }) => {
    sim.connections.push({ host, port, minVersion });
    const peer = new Duplex({
      read() {},
      write(chunk, _, done) {
        sim.writes++;
        const data = sim.respond(chunk);
        if (data === null) this.push(null);
        else if (data === 'timeout') setImmediate(() => this.emit('timeout'));
        else if (data) {
          const reply = Buffer.from(data);
          this.push(reply.subarray(0, 3));
          setImmediate(() => this.push(reply.subarray(3)));
        }
        done();
      },
    });
    peer.setTimeout = (_, cb) => peer.once('timeout', cb);
    peer.getPeerCertificate = () => ({ fingerprint256: Array(32).fill('AB').join(':') });
    queueMicrotask(() => peer.emit('secureConnect'));
    return peer;
  });
  return sim;
}

const internal = '/userdata/media/timelapse/video_2026-12-27_18-31-22.mp4';
const recording = '/media/usb0/ipcam/record-1.mp4';
const clip = Buffer.from('\x00\x00\x00\x18ftypisom\n\n\x00\xff\x00\r\n', 'latin1');
const md5 = bytes => createHash('md5').update(bytes).digest('hex');

function frame(body, magic = 0x2013f) {
  const header = Buffer.alloc(16);
  header.writeUInt32LE(body.length);
  header.writeUInt32LE(magic, 4);
  return Buffer.concat([header, body]);
}

function filesPeer(sim, respond) {
  sim.calls = [];
  sim.respond = bytes => {
    if (bytes.readUInt32LE(4) === 0x0101013f) {
      sim.login = bytes.length === 32 && bytes.readUInt32LE() === 16 &&
        bytes.toString('ascii', 16, 24) === 'bblp\0\0\0\0' && bytes.toString('ascii', 24) === sim.code;
      return frame(Buffer.alloc(4), 0x1013f);
    }
    const { mtype, cmdtype, sequence, req } = JSON.parse(bytes.subarray(16));
    const answer = (reply, result = 0, binary, extra) => {
      const json = Buffer.from(JSON.stringify({ mtype, cmdtype, sequence, result, reply, ...extra }));
      return frame(binary ? Buffer.concat([json, Buffer.from('\n\n'), binary]) : json);
    };
    if (mtype === 12291 && sequence === 0) return answer({});
    sim.calls.push({ cmdtype, req });
    return respond(cmdtype, req, answer);
  };
}

test('rejects bad inputs before connecting, even with a code supplied by the caller', async t => {
  const sim = fixture(t), { store, opts } = sim;
  for (const path of ['../x.mp4', '/userdata/model/secret.mp4', '/media/usb0/ipcam/../x.mp4', 'mem:/26',
    '/media/usb0/ipcam/clip.gcode.3mf', recording + '\r\n', recording + '#thumbnail', undefined]) {
    await assert.rejects(storage(store, 'get', { ...opts, path }), /exact media path/);
  }
  await assert.rejects(storage(store, 'delete', opts), /only list and get/);
  for (const host of ['localhost', '203.0.113.2', '172.32.2.1', '10.0.0.1:322', '192.168.0.1\r\n']) {
    await assert.rejects(snapshot(store, { ...opts, host }), /private LAN IPv4/);
  }
  await assert.rejects(snapshot(store, { ...opts, pin: '' }), /fingerprint/);
  await assert.rejects(snapshot(store, { ...opts, job: 'nope' }), /Unknown job/);
  writeFileSync(opts.codeFile, sim.code);
  await assert.rejects(storage(store, 'list', { ...opts, accessCode: sim.code }), /JSON file/);
  assert.equal(sim.connections.length, 0);
});

test('both services pin the peer before sending the first byte', async t => {
  const sim = fixture(t);
  const bad = { ...sim.opts, pin: 'cc'.repeat(32) };
  await assert.rejects(storage(sim.store, 'list', bad), /fingerprint mismatch/);
  await assert.rejects(snapshot(sim.store, bad), /fingerprint mismatch/);
  assert.equal(sim.writes, 0);
});

test('login rejections and stalled handshakes stop without sending a query', async t => {
  const sim = fixture(t);
  sim.respond = () => frame(Buffer.from([1, 0, 0, 0]), 0x1013f);
  await assert.rejects(storage(sim.store, 'list', sim.opts), /login rejected/);
  sim.respond = () => 'timeout';
  await assert.rejects(storage(sim.store, 'list', sim.opts), /timed out/);
  assert.equal(sim.writes, 2);
  assert.equal(sim.connections.length, 2);
});

test('lists both volumes; absent, empty, ignored and unknown stay distinct', async t => {
  const sim = fixture(t);
  filesPeer(sim, (_, req, answer) => {
    if (req.storage === 'internal' && req.type === 'video') return answer({ detail: sim.code }, 17);
    if (req.type === 'video') return answer({ file_lists: [{ path: recording, size: clip.length, time: 100 }] });
    if (!req.storage) return answer({ file_lists: [] });
    return Buffer.concat([answer({}, 0, null, { sequence: 999 }),
      answer({ file_lists: [{ path: internal, name: sim.code }] }, 1),
      answer({ file_lists: [{ path: recording }, { path: '/userdata/model/not-video.mp4' },
        { path: '/userdata/media/timelapse/' + sim.code + '.mp4' }] })]);
  });
  const response = await storage(sim.store, 'list', { ...sim.opts, pin: undefined });
  assert.equal(sim.login, true);
  assert.equal(response.tlsPinned, false);
  assert.equal(response.provenance, 'printer');
  assert.equal(JSON.stringify(response).includes(sim.code), false);
  assert.deepEqual(response.files.map(f => [f.path, f.role, f.bytes, f.printerTime]), [
    [internal, 'timelapse', null, null], [recording, 'recording', clip.length, 100],
  ]);
  assert.deepEqual(response.sources.map(s => s.count), [1, null, 0, 1]);
  assert.equal(response.sources[0].ignored, 3);
  assert.equal(response.sources[1].result, 17);
  assert.equal(sim.store.all('SELECT * FROM files').length, 0);
  assert.deepEqual(sim.calls.map(c => [c.cmdtype, c.req.storage, c.req.type]),
    [[1, 'internal', 'timelapse'], [1, 'internal', 'video'], [1, undefined, 'timelapse'], [1, undefined, 'video']]);
});

test('a dropped internal index is not retried and does not hide USB results', async t => {
  const sim = fixture(t);
  filesPeer(sim, (_, req, answer) => {
    if (req.storage === 'internal') return req.type === 'video' ? null : answer({ file_lists: [{ path: internal }] });
    return answer({ file_lists: req.type === 'video' ? [{ path: recording }] : [] });
  });
  const result = await storage(sim.store, 'list', sim.opts);
  assert.deepEqual(result.files.map(f => f.path), [internal, recording]);
  assert.equal(sim.calls.length, 4);
  assert.equal(sim.connections.length, 2);
  assert.match(result.sources[1].error, /disconnected/);
  assert.equal(result.sources[1].count, null);
});

test('a failed reconnect preserves earlier results and reports every remaining source as unknown', async t => {
  const sim = fixture(t);
  filesPeer(sim, (_, req, answer) => req.type === 'timelapse' ? answer({ file_lists: [{ path: internal }] }) : 'timeout');
  const respond = sim.respond;
  sim.respond = chunk => sim.connections.length === 1 ? respond(chunk) : null;
  const result = await storage(sim.store, 'list', sim.opts);
  assert.deepEqual(result.sources.map(s => s.count), [1, null, null, null]);
  assert.match(result.sources[1].error, /timed out/);
  assert.equal(result.files[0].path, internal);
  assert.equal(sim.connections.length, 2);
});

test('a fresh listing precedes each download; exact binary survives the tunnel and private store', async t => {
  const sim = fixture(t), { opts, store } = sim;
  store.put('jobs', { id: 'job-1', title: 'Sim', printer: 'carl', status: 'paused' });
  for (const path of [internal, recording, '/media/usb0/timelapse/t.mp4', '/userdata/media/video/r.mp4']) {
    filesPeer(sim, (cmd, _, answer) => {
      if (cmd === 1) return answer({ file_lists: [{ path, size: clip.length, time: 123 }] });
      return Buffer.concat([
        answer({ total: clip.length, offset: 0, size: 12 }, 1, clip.subarray(0, 12)),
        answer({ total: clip.length, offset: 12, file_md5: md5(clip) }, 0, clip.subarray(12)),
      ]);
    });
    const job = path === internal ? 'job-1' : undefined;
    const result = await storage(store, 'get', { ...opts, path, job });
    assert.equal(result.tlsPinned, true);
    assert.equal(result.file.subject, job ?? 'printer/carl');
    assert.equal(result.file.meta.path, path);
    assert.equal(result.file.meta.checksumVerified, true);
    assert.equal(result.file.role, path.includes('timelapse') ? 'timelapse' : 'recording');
    assert.deepEqual(readFileSync(store.pathOf(result.file.sha)), clip);
    assert.deepEqual(sim.calls.map(c => c.cmdtype), [1, 4]);
    assert.deepEqual(sim.calls[1].req, { path, offset: 0 });
    await storage(store, 'get', { ...opts, path, job });
  }
  assert.equal(store.job('job-1').files.length, 1);
  assert.equal(store.filesOf('printer/carl').length, 3);
  assert.equal(JSON.stringify(store.all('SELECT * FROM files')).includes(sim.code), false);
  assert.equal(readdirSync(store.home).some(n => n.endsWith('.part')), false);
});

test('no download outside the fresh list; no link or staging file on interruption, error or mismatch', async t => {
  const sim = fixture(t), { store, opts } = sim;
  const read = () => storage(store, 'get', { ...opts, path: recording });
  filesPeer(sim, (_, __, answer) => answer({ file_lists: [{ path: internal }] }));
  await assert.rejects(read(), /not uniquely present/);
  assert.deepEqual(sim.calls.map(c => c.cmdtype), [1]);
  for (const respond of [
    answer => answer({ offset: 0, file_md5: 'wrong' }, 0, clip),
    answer => answer({ offset: 0 }, 0, clip.subarray(1)),
    answer => answer({ offset: 42 }, 0, clip),
    answer => answer({ total: clip.length + 1 }, 0, clip),
    answer => answer({ message: sim.code }, 14),
    () => frame(Buffer.from('invalid ' + sim.code)),
    () => null,
  ]) {
    filesPeer(sim, (cmd, _, answer) => cmd === 1 ? answer({ file_lists: [{ path: recording, size: clip.length }] }) : respond(answer));
    await assert.rejects(read(), e => !e.stack.includes(sim.code));
    assert.equal(store.filesOf('printer/carl').length, 0);
    assert.equal(readdirSync(store.home).some(n => n.endsWith('.part')), false);
  }
});

test('a rotated name keeps both clips; a missing wire checksum stays unverified', async t => {
  const sim = fixture(t);
  for (const bytes of [clip, Buffer.concat([clip, Buffer.from('rotated')])]) {
    filesPeer(sim, (cmd, _, answer) => {
      if (cmd === 1) return answer({ file_lists: [{ path: recording }] });
      const head = answer({ total: bytes.length }).subarray(16);
      return frame(Buffer.concat([head, Buffer.from('\r\n\r\n'), bytes]));
    });
    const { file } = await storage(sim.store, 'get', { ...sim.opts, path: recording });
    assert.equal(file.meta.checksumVerified, false);
    assert.deepEqual(readFileSync(sim.store.pathOf(file.sha)), bytes);
  }
  assert.equal(sim.store.filesOf('printer/carl').length, 2);
});

// Tiny synthetic blue 32x32 frame, generated with ffmpeg lavfi color and libx264.
const sps = 'Z2QACqzZSWwEQAAAAwBAAAAMg8SJZYA=', pps = 'aOvjyyLA';
const idr = Buffer.from('ZYiEACv//tjn8yyn9Nq78KzEmYqlmrEL8Q==', 'base64');
function rtp(payload, sequence, marker) {
  const header = Buffer.alloc(16);
  header[0] = 36;
  header.writeUInt16BE(12 + payload.length, 2);
  header[4] = 128;
  header[5] = marker ? 224 : 96;
  header.writeUInt16BE(sequence, 6);
  return Buffer.concat([header, payload]);
}
function cameraPeer(sim, { gap = false, reject = false, inBand = false } = {}) {
  sim.methods = [];
  sim.respond = chunk => {
    const text = chunk.toString(), [method, uri] = text.split(' ');
    sim.methods.push(method);
    const seq = /CSeq: (\d+)/.exec(text)[1];
    const reply = (header = '', body = '', status = '200 OK') =>
      Buffer.from(`RTSP/1.0 ${status}\r\nCSeq: ${seq}\r\n${header}Content-Length: ${body.length}\r\n\r\n${body}`);
    const realm = 'LIVE555 Streaming Media', nonce = 'feedface';
    if (reject || !text.includes('Authorization: Digest ')) {
      return reply(`WWW-Authenticate: Digest realm="${realm}", nonce="${nonce}"\r\n`, sim.code, '401 Unauthorized');
    }
    const response = md5(md5('bblp:' + realm + ':' + sim.code) + ':' + nonce + ':' + md5(method + ':' + uri));
    if (!text.includes(`response="${response}"`) || text.includes(sim.code)) return reply('', '', '403 Forbidden');
    if (method === 'DESCRIBE') return reply('', 'v=0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\n' +
      (inBand ? '' : `a=fmtp:96 packetization-mode=1;sprop-parameter-sets=${sps},${pps}\r\n`) + 'a=control:track1\r\n');
    if (method === 'SETUP' && uri.endsWith('/track1') && text.includes('interleaved=0-1')) return reply('Session: test;timeout=60\r\n');
    if (method === 'PLAY' && inBand) {
      const units = [sps, pps].map(x => Buffer.from(x, 'base64')).flatMap(n => [Buffer.from([0, n.length]), n]);
      return Buffer.concat([reply(), rtp(Buffer.concat([Buffer.from([24]), ...units]), 1, false), rtp(idr, 2, true)]);
    }
    if (method === 'PLAY' && text.includes('Session: test\r\n')) return Buffer.concat([
      rtp(Buffer.concat([Buffer.from([0x7c, 0x85]), idr.subarray(1, 10)]), 65535, false),
      reply(), Buffer.from([36, 1, 0, 2, 99, 0]), // RTCP
      rtp(Buffer.concat([Buffer.from([0x7c, 0x45]), idr.subarray(10)]), gap ? 1 : 0, true),
    ]);
    return null;
  };
}

test('Digest and RTP stay in-process; only an Annex B keyframe reaches the decoder', async t => {
  const sim = fixture(t);
  cameraPeer(sim);
  let decoderOK = false, input;
  t.mock.method(childProcess, 'execFile', (file, args, opts, cb) => {
    decoderOK = file === 'ffmpeg' && args.includes('pipe:0') && !JSON.stringify([args, opts]).includes(sim.code)
      && !args.join(' ').includes(sim.opts.host) && !args.join(' ').includes('rtsp');
    return { stdin: new Writable({ write(data, _, next) { input = data; next(); cb(null, Buffer.from([255, 216, 255, 217])); } }) };
  });
  const meta = { layer: 65, observedAt: '2026-12-27T01:02:03Z', trigger: 'pause', age: 0, accessCode: sim.code };
  sim.store.put('jobs', { id: 'job-1', title: 'Camera', printer: 'carl', status: 'paused' });
  const before = Date.now();
  const result = await snapshot(sim.store, { ...sim.opts, job: 'job-1', meta, maxBytes: 4 });
  assert.equal(result.file.role, 'photo');
  assert.equal(result.file.subject, 'job-1');
  assert.equal(result.file.bytes, 4);
  assert.equal(result.age, null);
  assert.ok(Date.parse(result.receivedAt) >= before && Date.parse(result.receivedAt) <= Date.now());
  assert.deepEqual(sim.store.job('job-1').files[0].meta, { ext: 'jpg', source: 'rtsps', provenance: 'printer', tlsPinned: true,
    layer: 65, observedAt: meta.observedAt, trigger: 'pause', age: null, receivedAt: result.receivedAt });
  assert.equal(result.file.meta.provenance, 'printer');
  assert.equal(sim.connections[0].port, 322);
  assert.deepEqual(sim.methods, ['DESCRIBE', 'DESCRIBE', 'SETUP', 'PLAY', 'TEARDOWN']);
  assert.equal(decoderOK, true);
  const prefix = Buffer.from([0, 0, 0, 1]);
  assert.deepEqual(input, Buffer.concat([prefix, Buffer.from(sps, 'base64'), prefix, Buffer.from(pps, 'base64'), prefix, idr]));
  assert.equal(JSON.stringify(result).includes(sim.code), false);
  await assert.rejects(snapshot(sim.store, { ...sim.opts, maxBytes: 3 }), /exceeds the byte limit/);
  await assert.rejects(snapshot(sim.store, { ...sim.opts, meta: { trigger: sim.code } }), /Invalid snapshot metadata/);
  assert.equal(sim.store.all('SELECT * FROM files').length, 1);
});

test('camera rejects invalid credentials, dropped packets and decoder failures without saving or leaking', async t => {
  const sim = fixture(t);
  const snap = () => snapshot(sim.store, sim.opts);
  cameraPeer(sim, { reject: true });
  await assert.rejects(snap(), e => e.message === 'Camera login rejected.' && !e.stack.includes(sim.code));
  cameraPeer(sim, { gap: true });
  await assert.rejects(snap(), /Gap in camera/);
  cameraPeer(sim);
  t.mock.method(childProcess, 'execFile', (_, __, ___, cb) => { cb(Error(sim.code)); return {}; });
  await assert.rejects(snap(), e => e.message.includes('decode failed') && !e.stack.includes(sim.code));
  assert.equal(sim.store.all('SELECT * FROM files').length, 0);
});

test('local ffmpeg decodes simulated printer RTP to a stored JPEG', async t => {
  const sim = fixture(t);
  if (childProcess.spawnSync('ffmpeg', ['-version'], { windowsHide: true }).error?.code === 'ENOENT') return t.skip('ffmpeg unavailable');
  cameraPeer(sim);
  const { file } = await snapshot(sim.store, sim.opts);
  const image = readFileSync(sim.store.pathOf(file.sha));
  assert.equal(image.readUInt16BE(0), 0xffd8);
  assert.equal(image.readUInt16BE(image.length - 2), 0xffd9);
  assert.ok(image.length > 100);
  cameraPeer(sim, { inBand: true });
  const second = await snapshot(sim.store, sim.opts);
  assert.equal(second.file.sha, file.sha);
  assert.equal(sim.store.filesOf('printer/carl').length, 2);
});
