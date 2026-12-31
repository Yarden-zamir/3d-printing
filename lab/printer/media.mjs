// P2S only. See MEDIA.md for the wire references, trust boundary and limits.
import childProcess from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, openSync, readFileSync, statfsSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { join } from 'node:path';
import tls from 'node:tls';

const MiB = 1024 * 1024;
class MediaError extends Error {}
function check(condition, message = 'Invalid P2S media response.') {
  if (!condition) throw new MediaError(message);
}

// TLS records do not correspond to message boundaries. Keep surplus bytes for the next frame.
function reader(socket) {
  const chunks = socket[Symbol.asyncIterator]();
  let buffer = Buffer.alloc(0);
  async function more() {
    const { value, done } = await chunks.next();
    check(!done, 'Printer disconnected before completing the media request.');
    buffer = buffer.length ? Buffer.concat([buffer, value]) : value;
  }
  async function take(n) {
    while (buffer.length < n) await more();
    const head = buffer.subarray(0, n);
    buffer = buffer.subarray(n);
    return head;
  }
  async function headers() {
    let end;
    while ((end = buffer.indexOf('\r\n\r\n')) === -1) {
      check(buffer.length < 16384);
      await more();
    }
    check(end < 16384);
    return (await take(end + 4)).toString('latin1');
  }
  return { take, headers };
}

async function withPrinter(store, { host, codeFile, job, pin, path }, port, run) {
  check(isIPv4(host) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host),
    'Use the printer’s private LAN IPv4 address.');
  check(pin == null || (typeof pin === 'string' && /^(?:[\da-f]{64}|(?:[\da-f]{2}:){31}[\da-f]{2})$/i.test(pin)),
    'Expected a SHA-256 fingerprint in hex.');
  check(job == null || (typeof job === 'string' && store.job(job)), 'Unknown job.');
  let code;
  try {
    const file = statSync(codeFile);
    if (file.isFile() && file.size <= 4096) code = JSON.parse(readFileSync(codeFile, 'utf8').trim()).accessCode;
  } catch { /* Never forward filesystem errors or file contents. */ }
  check(typeof code === 'string' && /^[a-z0-9]{8}$/i.test(code), 'Supply a JSON file with an eight-character accessCode.');
  check(!job?.includes(code) && (path == null || (typeof path === 'string' && !path.includes(code))), 'Invalid media request.');

  let socket, deadline;
  const service = port === 322 ? 'RTSPS camera (check LAN Only Liveview)' : 'storage tunnel';
  try {
    // The printer uses a device certificate, not a publicly trusted hostname.
    socket = tls.connect({ host, port, minVersion: 'TLSv1.2', rejectUnauthorized: false });
    const timeout = () => socket.destroy(new MediaError(`P2S ${service} timed out.`));
    socket.setTimeout(15000, timeout);
    deadline = setTimeout(timeout, port === 322 ? 25000 : 1200000);
    await once(socket, 'secureConnect');
    if (pin != null) {
      const actual = socket.getPeerCertificate().fingerprint256;
      check(actual?.replaceAll(':', '').toLowerCase() === pin.replaceAll(':', '').toLowerCase(),
        'Printer fingerprint mismatch. No credentials sent.');
    }
    const result = await run({ socket, ...reader(socket), code, subject: job ?? 'printer/carl' });
    return { provenance: 'printer', tlsPinned: pin != null, ...result };
  } catch (error) {
    // Parsing exceptions, peer responses and child diagnostics may contain private data.
    if (error instanceof MediaError) throw error;
    throw new MediaError(`P2S ${service} failed. Check the LAN connection, printer settings and private store.`);
  } finally {
    clearTimeout(deadline);
    socket?.destroy();
  }
}

// Native file browser: little-endian 16-byte header, binary login, then JSON[LF LF bytes].
// Login and setup have their own acknowledgements. Only LIST_INFO and FILE_DOWNLOAD follow.
async function fileBrowser({ socket, take, code }) {
  let frame = 0, sequence = 0;
  function send(body, magic = 0x0102013f) {
    const data = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const header = Buffer.alloc(16);
    header.writeUInt32LE(data.length);
    header.writeUInt32LE(magic, 4);
    header.writeUInt32LE(frame++, 8);
    socket.write(Buffer.concat([header, data]));
  }
  async function receive(magic = 0x0002013f) {
    const header = await take(16), length = header.readUInt32LE();
    check(header.readUInt32LE(4) === magic && length > 0 && length <= 4 * MiB);
    return take(length);
  }
  const login = Buffer.alloc(16);
  login.write('bblp');
  login.write(code, 8);
  send(login, 0x0101013f);
  check((await receive(0x0001013f)).equals(Buffer.alloc(4)), 'Storage login rejected.');
  send({ sequence, mtype: 12291, req: { t_av: 1, mtype: 12289, peer_t: 3, pid: randomUUID().slice(0, 8), ver: '02.03.00.00' } });
  const setup = JSON.parse(await receive());
  check(setup.result === 0 && setup.sequence === 0 && setup.mtype === 12291, 'Storage session rejected.');

  return async function* request(cmdtype, req) {
    check(cmdtype === 1 || cmdtype === 4);
    send({ mtype: 12289, cmdtype, sequence: ++sequence, req });
    for (;;) {
      const data = await receive();
      const lf = data.indexOf('\n\n'), crlf = data.indexOf('\r\n\r\n');
      const split = crlf >= 0 && (lf < 0 || crlf < lf) ? crlf : lf;
      const message = JSON.parse(split === -1 ? data : data.subarray(0, split));
      // Unsolicited change notifications and late replies are not receipts for this request.
      if (message.sequence !== sequence || message.cmdtype !== cmdtype) continue;
      const { result, reply } = message;
      check(Number.isInteger(result));
      yield { result, reply, bytes: split === -1 ? Buffer.alloc(0) : data.subarray(split + (split === crlf ? 4 : 2)) };
      if (result !== 1) return;
    }
  };
}

function location(path) {
  if (typeof path !== 'string' || path.length > 512) return null;
  const match = /^\/(userdata\/media|media\/usb0)\/(timelapse|ipcam|video)\/([\p{L}\p{N}_. ()-]+\.(?:mp4|avi|mkv|ts))$/iu.exec(path);
  if (!match) return null;
  return { volume: match[1].toLowerCase() === 'userdata/media' ? 'internal' : 'usb',
    role: match[2].toLowerCase() === 'timelapse' ? 'timelapse' : 'recording', name: match[3] };
}

async function list(request, { volume, role }, code) {
  const req = { type: role === 'recording' ? 'video' : 'timelapse', api_version: 2, notify: 'DETAIL' };
  if (volume === 'internal') req.storage = 'internal'; // absent, NOT "udisk", selects USB
  const files = [];
  let ignored = 0, hasList = false;
  for await (const { result, reply } of request(1, req)) {
    if (result !== 0 && result !== 1) return { files: [], error: result === 17 ? 'Storage unavailable' : 'Listing rejected',
      result: result >= 2 && result <= 25 ? result : null };
    if (!Array.isArray(reply?.file_lists)) continue;
    hasList = true;
    check(files.length + ignored + reply.file_lists.length <= 100000, 'Printer media index too large.');
    for (const entry of reply.file_lists) {
      const path = entry?.path, src = location(path);
      if (!src || src.volume !== volume || src.role !== role || path.includes(code)) {
        ignored++;
        continue;
      }
      files.push({ path, ...src, bytes: Number.isSafeInteger(entry.size) && entry.size >= 0 ? entry.size : null,
        printerTime: Number.isSafeInteger(entry.time) && entry.time > 0 ? entry.time : null });
    }
  }
  return hasList ? { files, ignored } : { files: [], error: 'No file list in printer response' };
}

async function download(store, subject, request, file) {
  const { bavail, bsize } = statfsSync(store.home);
  const limit = Math.floor(bavail * bsize / 2); // room for staging and the private store copy
  check(file.bytes == null || (file.bytes > 0 && file.bytes <= limit), 'Empty clip or insufficient private disk space.');
  const part = join(store.home, `media-${randomUUID()}.part`);
  const hash = createHash('md5'); // printer's wire checksum, not TLS identity or the store's SHA-256
  let size = 0, total = file.bytes, checksum;
  const fd = openSync(part, 'wx', 0o600);
  try {
    try {
      for await (const { result, reply, bytes } of request(4, { path: file.path, offset: 0 })) {
        check(result === 0 || result === 1, 'Download rejected. Check the current listing.');
        total ??= reply.total;
        check((reply.offset == null || reply.offset === size) && (reply.size == null || reply.size === bytes.length)
          && (reply.total == null || reply.total === total), 'Clip changed or arrived out of order.');
        size += bytes.length;
        check(Number.isSafeInteger(total) && total <= limit && size <= total, 'Unknown clip size, changed clip or insufficient space.');
        hash.update(bytes);
        writeFileSync(fd, bytes);
        if (result === 0) checksum = reply.file_md5;
      }
    } finally { closeSync(fd); }
    const digest = hash.digest('hex');
    check(size > 0 && size === total, 'Incomplete media download.');
    check(checksum == null || checksum.toLowerCase() === digest, 'Media checksum mismatch.');
    const name = `${file.volume}-${digest.slice(0, 12)}-${file.name}`;
    return store.attach(subject, file.role, part, { name, meta: { provenance: 'printer', path: file.path,
      volume: file.volume, printerTime: file.printerTime, checksumVerified: checksum != null } });
  } finally { unlinkSync(part); }
}

export async function storage(store, verb, opts) {
  check(verb === 'list' || verb === 'get', 'Storage supports only list and get.');
  if (verb === 'get') {
    const src = location(opts.path);
    check(src, 'Supply an exact media path from storage list.');
    return withPrinter(store, opts, 6000, async session => {
      const request = await fileBrowser(session);
      const { files, error } = await list(request, src, session.code);
      check(!error, error);
      const matches = files.filter(f => f.path === opts.path);
      check(matches.length === 1, 'Media path not uniquely present in the current listing.');
      return { file: await download(store, session.subject, request, matches[0]) };
    });
  }

  const files = [], sources = [];
  const pending = ['internal', 'usb'].flatMap(volume => ['timelapse', 'recording'].map(role => ({ volume, role })));
  async function scan(session) {
    const request = await fileBrowser(session);
    while (pending.length) {
      const source = pending.shift();
      try {
        const { files: entries, ...status } = await list(request, source, session.code);
        for (const entry of entries) files.push(entry);
        sources.push({ ...source, count: status.error ? null : entries.length, ...status });
      } catch (error) {
        // Discard a broken tunnel. Try only the remaining indexes, never retry the failed one.
        sources.push({ ...source, count: null, error: error instanceof MediaError ? error.message : 'Storage listing interrupted.' });
        break;
      }
    }
    return { files, sources };
  }
  const result = await withPrinter(store, opts, 6000, scan);
  while (pending.length) {
    try { await withPrinter(store, opts, 6000, scan); }
    catch (error) {
      // A second handshake failed. Preserve any earlier successes and stop reconnecting.
      for (const source of pending) sources.push({ ...source, count: null,
        error: error instanceof MediaError ? error.message : 'Storage unavailable.' });
      break;
    }
  }
  return result;
}

// P2S live555 challenges DESCRIBE with legacy Digest (realm and nonce, no qop).
// The only process that sees the challenge or credentials is this one.
function authorization(challenge, code) {
  const realm = /\brealm="([\w .-]+)"/i.exec(challenge)?.[1];
  const nonce = /\bnonce="([\w+/=-]+)"/i.exec(challenge)?.[1];
  check(/^Digest /i.test(challenge) && realm && nonce && !/\bqop=/i.test(challenge), 'Unsupported camera authentication.');
  const md5 = text => createHash('md5').update(text).digest('hex');
  const userHash = md5(`bblp:${realm}:${code}`);
  return (method, uri) => {
    const response = md5(`${userHash}:${nonce}:${md5(method + ':' + uri)}`);
    return `Authorization: Digest username="bblp", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"\r\n`;
  };
}

// Return a single independently decodable access unit. RFC 6184: single NAL, STAP-A, FU-A.
async function keyframe(video, packet) {
  const pt = Number(/^a=rtpmap:(\d+) H264\/90000/im.exec(video)?.[1]);
  check(pt >= 0 && pt <= 127, 'Camera did not offer H.264.');
  const params = new Map(), slices = [], prefix = Buffer.from([0, 0, 0, 1]);
  function nal(bytes) {
    const type = bytes[0] & 31;
    if (type === 7 || type === 8) params.set(type, bytes); // SPS, PPS
    if (type === 5) slices.push(prefix, bytes); // IDR
  }
  const sets = /sprop-parameter-sets=([a-z0-9+/=,]+)/i.exec(video)?.[1];
  for (const item of sets?.split(',') ?? []) nal(Buffer.from(item, 'base64'));
  let fragments = [], expected, received = 0;
  for (;;) {
    const { rtp, receivedAt } = await packet();
    received += rtp.length;
    check(received <= 16 * MiB, 'No camera keyframe within 16 MiB.');
    check(rtp.length >= 12 && (rtp[0] >> 6) === 2);
    if ((rtp[1] & 127) !== pt) continue;
    const seq = rtp.readUInt16BE(2);
    check(expected == null || expected === seq, 'Gap in camera stream.');
    expected = (seq + 1) & 65535;
    let offset = 12 + (rtp[0] & 15) * 4;
    if (rtp[0] & 16) offset += 4 + 4 * rtp.readUInt16BE(offset + 2);
    const end = rtp.length - ((rtp[0] & 32) ? rtp.at(-1) : 0);
    check(offset < end);
    const payload = rtp.subarray(offset, end), type = payload[0] & 31;
    if (type === 28) {
      check(payload.length > 2);
      if (payload[1] & 128) fragments = [Buffer.from([(payload[0] & 224) | (payload[1] & 31)])];
      if (!fragments.length) continue; // joined in the middle of a fragmented unit
      fragments.push(payload.subarray(2));
      if (payload[1] & 64) { nal(Buffer.concat(fragments)); fragments = []; }
    } else if (type === 24) {
      for (let i = 1; i < payload.length;) {
        const length = payload.readUInt16BE(i);
        i += 2;
        check(length > 0 && i + length <= payload.length);
        nal(payload.subarray(i, i + length));
        i += length;
      }
    } else nal(payload);
    if ((rtp[1] & 128) && slices.length) {
      check(params.has(7) && params.has(8) && !fragments.length, 'Incomplete camera keyframe.');
      return { frame: Buffer.concat([prefix, params.get(7), prefix, params.get(8), ...slices]), receivedAt };
    }
  }
}

async function camera({ socket, take, headers, code }, host) {
  const base = `rtsps://${host}:322/streaming/live/1`;
  let sequence = 0, auth = () => '', session = '';
  const early = []; // live555 can put interleaved RTP ahead of the PLAY reply
  async function interleaved() {
    const header = await take(3), data = await take(header.readUInt16BE(1));
    // Capture receipt before any PLAY prefetch delay or JPEG conversion. Channel 1 carries RTCP.
    return header[0] === 0 ? { rtp: data, receivedAt: new Date().toISOString() } : null;
  }
  async function packet() {
    if (early.length) return early.shift();
    for (;;) {
      check((await take(1))[0] === 36);
      const data = await interleaved();
      if (data) return data;
    }
  }
  function send(method, uri, extra = '') {
    socket.write(`${method} ${uri} RTSP/1.0\r\nCSeq: ${++sequence}\r\n${auth(method, uri)}${session}${extra}\r\n`);
  }
  async function request(method, uri, extra, retry = true) {
    send(method, uri, extra);
    let first = await take(1);
    while (first[0] === 36) {
      check(method === 'PLAY' && early.length < 256);
      const data = await interleaved();
      if (data) early.push(data);
      first = await take(1);
    }
    const lines = (first.toString() + await headers()).trim().split('\r\n');
    const status = /^RTSP\/1\.0 (\d{3})/.exec(lines.shift())?.[1];
    const fields = new Map(lines.map(line => {
      const i = line.indexOf(':');
      return [line.slice(0, i).toLowerCase(), line.slice(i + 1).trim()];
    }));
    const length = Number(fields.get('content-length') ?? 0);
    check(Number(fields.get('cseq')) === sequence && Number.isInteger(length) && length >= 0 && length <= 65536);
    const body = (await take(length)).toString();
    if (status === '401' && retry) {
      auth = authorization(fields.get('www-authenticate'), code);
      return request(method, uri, extra, false);
    }
    check(status === '200', status === '401' ? 'Camera login rejected.' : `Camera rejected ${method}.`);
    return { fields, body };
  }
  const { body } = await request('DESCRIBE', base, 'Accept: application/sdp\r\n');
  const video = body.split(/^m=/m).find(track => track.startsWith('video '));
  const control = /^a=control:(\S+)/m.exec(video)?.[1];
  check(control && /^[\w.=-]+$/.test(control), 'Unsupported camera track.');
  const { fields } = await request('SETUP', `${base}/${control}`, 'Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n');
  const id = fields.get('session')?.split(';')[0];
  check(id && /^[\w.-]+$/.test(id));
  session = `Session: ${id}\r\n`;
  try {
    await request('PLAY', base, 'Range: npt=0.000-\r\n');
    return await keyframe(video, packet);
  } finally {
    if (!socket.destroyed) send('TEARDOWN', base);
  }
}

function jpeg(frame) {
  return new Promise((resolve, reject) => {
    const child = childProcess.execFile('ffmpeg', ['-nostdin', '-loglevel', 'error', '-xerror', '-protocol_whitelist', 'pipe',
      '-f', 'h264', '-i', 'pipe:0', '-frames:v', '1', '-q:v', '2', '-c:v', 'mjpeg', '-f', 'image2pipe', 'pipe:1'],
    { windowsHide: true, timeout: 10000, maxBuffer: 8 * MiB, encoding: 'buffer',
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } }, (error, bytes) => {
      if (error || bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9)
        reject(new MediaError('Camera frame decode failed. Check ffmpeg on PATH with H.264 and MJPEG support.'));
      else resolve(bytes);
    });
    child.stdin?.on('error', () => {}); // process exit is handled above, including a broken pipe
    child.stdin?.end(frame);
  });
}

export async function snapshot(store, opts) {
  const { maxBytes } = opts;
  check(maxBytes == null || (Number.isSafeInteger(maxBytes) && maxBytes >= 0), 'Invalid snapshot byte limit.');
  const context = {};
  for (const key of ['layer', 'observedAt', 'trigger']) {
    const value = opts.meta?.[key];
    if (value === undefined) continue;
    check(value === null || Number.isFinite(value) || typeof value === 'string', 'Invalid snapshot metadata.');
    context[key] = value;
  }
  const { frame, subject, ...result } = await withPrinter(store, opts, 322, async session => {
    check(!JSON.stringify(context).includes(session.code), 'Invalid snapshot metadata.');
    return { ...await camera(session, opts.host), subject: session.subject, age: null };
  });
  const bytes = await jpeg(frame);
  check(maxBytes == null || bytes.length <= maxBytes, 'Snapshot exceeds the byte limit.');
  const name = `live-${Date.now()}-${randomUUID().slice(0, 8)}.jpg`;
  const file = store.attach(subject, 'photo', bytes, { name, meta: { ...context, ...result, source: 'rtsps' } });
  return { ...result, file };
}
