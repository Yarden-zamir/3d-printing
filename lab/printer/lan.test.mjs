import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { watch } from './watch.mjs';
import { session } from './lan.mjs';
import { baseline, frame } from './simulate.mjs';
import { fresh } from './fixtures.mjs';
import { history } from './recorder.mjs';

// The independent root site installation has no live-transport dependencies.
const codec = await import('mqtt-packet').catch(e => {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  return null;
});
const serial = '22ETESTFIXTURE1';
const pin = 'ab'.repeat(32);
function setup(t) {
  const s = fresh(t);
  const accessCode = randomBytes(4).toString('hex');
  const opts = { host: '192.168.12.1', codeFile: join(s.home,'fixture.json'), pin, once: true };
  writeFileSync(opts.codeFile, '\ufeff' + JSON.stringify({ serial, accessCode }));
  return { s, opts, accessCode };
}
function printer(accessCode, respond) {
  const calls = [];
  function dial({ port }) {
    assert.equal(port, 8883);
    const socket = new EventEmitter(), parser = codec.parser();
    socket.getPeerCertificate = () => ({ fingerprint256: pin });
    socket.destroy = () => { socket.destroyed = true; };
    socket.write = bytes => parser.parse(bytes);
    const push = (...packets) => queueMicrotask(() => {
      const data = Buffer.concat(packets.map(p => codec.generate(p)));
      socket.emit('data', data.subarray(0, 1));
      socket.emit('data', data.subarray(1));
    });
    const report = (body, other = false) => ({
      cmd: 'publish', topic: 'device/' + (other ? 'different' : serial) + '/report', qos: 0, payload: JSON.stringify(body),
    });
    parser.on('packet', p => {
      calls.push(p.cmd);
      if (p.cmd === 'connect') {
        assert.equal(p.username, 'bblp');
        assert.equal(p.password.toString(), accessCode);
        push({ cmd: 'connack', returnCode: 0 });
      } else if (p.cmd === 'subscribe') {
        assert.equal(p.subscriptions[0].topic, 'device/' + serial + '/report');
        push({ cmd: 'suback', messageId: p.messageId, granted: [0] });
      } else if (p.cmd === 'publish') {
        assert.equal(p.topic, 'device/' + serial + '/request');
        const request = JSON.parse(p.payload);
        if (request.pushing) {
          assert.equal(request.pushing.command, 'pushall');
          push(report(frame({ ...baseline, gcode_state: 'FAILED' }), true),
            report({ print: { command: 'project_file', gcode_state: 'RUNNING' } }),
            report(frame({ ...baseline, gcode_state: 'PAUSE', layer_num: 65,
              subtask_name: serial + '-' + accessCode, ipcam: { rtsp_url: accessCode } })));
        } else respond({ push, report, request, socket });
      }
    });
    queueMicrotask(() => socket.emit('secureConnect'));
    return socket;
  }
  return { calls, connect: (opts, use) => session(opts, use, dial) };
}

test('invalid LAN target or missing private file fails before dialing', async t => {
  const { opts } = setup(t);
  const dial = () => assert.fail('unexpected dial');
  await assert.rejects(session({ ...opts, host: '8.8.8.8' }, null, dial), /private LAN/);
  await assert.rejects(session({ ...opts, codeFile: null }, null, dial), /JSON file/);
});

test('only a pinned, still-running watcher witnesses the idle interval', async t => {
  for (const [once, pinned] of [[true, true], [false, false], [false, true]]) {
    const { s, opts } = setup(t);
    const witness = () => s.get("SELECT meta FROM printer_state WHERE id='carl'").meta.idleWatch;
    let during;
    await watch(s, { ...opts, once, pin: pinned ? pin : undefined }, {
      connect: async (options, use) => {
        options.onReport(frame(baseline));
        options.onReport(frame({ bed_temper: 26 }));
        during = witness();
        return use({ fingerprint: pin });
      },
    });
    assert.equal(during?.count ?? 0, !once && pinned ? 2 : 0);
    assert.ok(!witness());
  }
});

test('continuous watch backs off, reconnects to the same task and captures the pause once', async t => {
  const { s, opts } = setup(t);
  const waits = [], photos = [];
  let calls = 0;
  const result = await watch(s, { ...opts, once: false }, {
    delay: async ms => waits.push(ms),
    capture: async (_, { job, meta }) => {
      photos.push({ job, meta });
      return { file: { id: 1 }, receivedAt: meta.observedAt, age: null };
    },
    connect: async (options, use) => {
      calls++;
      if (calls <= 2) throw Error('offline');
      options.onReport(frame({ ...baseline, gcode_state: 'PAUSE', layer_num: 65, subtask_id: '52' }));
      await use({ fingerprint: pin });
      if (calls === 3) throw Error('test disconnect');
      options.onReport(frame({ gcode_state: 'FINISH' }));
    },
  });
  assert.ok(result.stopped);
  assert.deepEqual(waits, [10000,20000,10000]);
  assert.equal(history(s).length, 1);
  assert.equal(history(s)[0].status, 'finished');
  assert.equal(photos.length, 1);
  assert.equal(photos[0].meta.trigger, 'pause');
});
const optional = { skip: !codec && 'npm ci --prefix lab/printer --ignore-scripts for MQTT tests' };
test('fragmented MQTT reports pass through watch once, redacting echoed secrets and ignoring ACKs', optional, async t => {
  const { s, opts, accessCode } = setup(t), io = printer(accessCode);
  const seen = await watch(s, opts, io);
  assert.deepEqual(io.calls, ['connect','subscribe','publish']);
  assert.equal(seen.state, 'PAUSE');
  assert.equal(seen.layer, 65);
  assert.equal(seen.signaturesRequired, true);
  const saved = JSON.stringify([seen, s.job(seen.job), s.all('SELECT * FROM printer_state')]);
  assert.ok(!saved.includes(accessCode) && !saved.includes(serial));
});
test('wrong peer fingerprint cannot receive login or any other packet', optional, async t => {
  const { s, opts, accessCode } = setup(t), io = printer(accessCode);
  await assert.rejects(watch(s, { ...opts, pin: 'aa'.repeat(32) }, io), /mismatch/);
  assert.deepEqual(io.calls, []);
});
test('command reply, verification and lost connection remain separate; session never repeats a command', optional, async t => {
  for (const result of ['success','fail','lost']) {
    const { opts, accessCode } = setup(t);
    const io = printer(accessCode, ({ push, report, request, socket }) => {
      if (result === 'lost') return setImmediate(() => socket.emit('close'));
      push(report({ print: { ...request.print, result } }), report(frame({ gcode_state: 'RUNNING' })));
    });
    const task = io.connect(opts, async channel => {
      channel.publish({ print: { command: 'resume', sequence_id: '9' } });
      return channel.waitFor((r, delta) => delta.gcode_state === 'RUNNING', 1000, '9');
    });
    if (result === 'success') assert.equal((await task).state, 'RUNNING');
    else await assert.rejects(task, result === 'fail' ? /refused/ : /disconnected/);
    assert.deepEqual(io.calls, ['connect','subscribe','publish','publish']);
  }
});

test('a one-shot read during a watched print leaves the watcher and its job alone', async t => {
  const { s, opts } = setup(t);
  await watch(s, { ...opts, once: false }, {
    connect: async (options, use) => {
      options.onReport(frame({ ...baseline, gcode_state: 'IDLE', layer_num: 0 }));
      options.onReport(frame({ gcode_state: 'RUNNING', subtask_id: '42', gcode_file: 'stand.3mf', total_layer_num: 267, layer_num: 1 }));
      const meta = () => s.get("SELECT meta FROM printer_state WHERE id='carl'").meta, job = meta().job, { jobWatch, stream } = meta();
      assert.ok(job && jobWatch);
      await watch(s, opts, { connect: async (once, read) => {
        once.onReport(frame({ gcode_state: 'RUNNING', subtask_id: '42', gcode_file: 'stand.3mf', total_layer_num: 267, layer_num: 1, bed_temper: 71 }));
        return read({ fingerprint: pin });
      } });
      options.onReport(frame({ bed_temper: 72 }));
      assert.deepEqual([meta().job, meta().stream, meta().jobWatch.stream], [job, stream, jobWatch.stream]);
      options.onReport(frame({ gcode_state: 'FINISH' }));
      assert.equal(s.job(job).status, 'finished');
      assert.ok(!s.job(job).events.some(e => e.kind === 'reconnect'));
      options.signal?.throwIfAborted?.();
      use({ fingerprint: pin });
    },
  });
});
