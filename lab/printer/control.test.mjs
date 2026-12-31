import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { fresh, zip } from './fixtures.mjs';
import { baseline, instant, frame } from './simulate.mjs';
import { stateOf, mergeReport } from './report.mjs';
import { status, record } from './recorder.mjs';
import { control } from './control.mjs';
import { fullStatus } from './lan.mjs';

const unsigned = { ...baseline, fun: '3EC18FFF9CFF' };
const active = { ...unsigned, subtask_id: '935', subtask_name: 'fixture', gcode_state: 'RUNNING' };
const pin = 'ab'.repeat(32);
function peer(initial = unsigned) {
  const io = {
    sent: [], uploaded: [], ack: true, timelapse: true, age: 0,
    async connect(opts, callback) {
      let report, snapshot;
      const receive = data => {
        report = mergeReport(report, data);
        if (fullStatus(data)) snapshot = mergeReport({}, data);
        opts.onReport(frame(data));
      };
      receive(initial);
      if (io.delta) receive(io.delta);
      io.receive = receive;
      return callback({
        get report() { return report; },
        get snapshot() { return snapshot; },
        get snapshotAge() { return io.age; },
        pushAll() {},
        async refresh() { if (!io.noRefresh) receive(io.after ?? initial); else throw Error('No fresh report'); },
        get age() { return io.age; },
        publish: request => io.sent.push(request),
        async waitFor(predicate) {
          const { print: p, system } = io.sent.at(-1) ?? {};
          const delta = system ? { lights_report: [{ node: 'chamber_light', mode: system.led_mode }] } :
            p.command === 'print_speed' ? { spd_lvl: p.param } :
            p.command === 'project_file' ? { gcode_state: 'RUNNING', subtask_id: p.subtask_id,
              subtask_name: p.subtask_name, gcode_file: p.file, ipcam: { timelapse: io.timelapse === null ? 'unknown' : io.timelapse ? 'enable' : 'disable' } } :
              { gcode_state: { pause: 'PAUSE', stop: 'FAILED' }[p.command] ?? 'RUNNING' };
          if (p?.command === 'project_file') {
            opts.onReport({ print: { ...p, result: 'success' } });
            assert.equal(predicate(mergeReport(report, { gcode_state: 'RUNNING', subtask_id: 'different' }), delta), false);
            assert.equal(predicate(mergeReport(report, delta), { gcode_state: 'RUNNING' }), false);
          }
          if (io.ack) {
            receive(delta);
            if (predicate(report, delta, stateOf(report))) return stateOf(report);
          }
          throw Error('No confirming report');
        },
      });
    },
    async transfer(opts, file, bytes) {
      io.uploaded.push(file);
      return createHash('sha256').update(bytes).digest('hex');
    },
  };
  return io;
}

function approved(store, { timelapse = 0, clear = true } = {}) {
  const file = zip(store, [
    ['Metadata/plate_1.gcode','; total layer number: 12\n; CHANGE_LAYER\nG1 X1'],
    ['Metadata/slice_info.config', '<plate><metadata key="index" value="1"/><filament id="1" tray_info_idx="GFG99" type="PETG" used_g="20"/></plate>'],
    ['Metadata/project_settings.config', JSON.stringify({ printer_settings_id: 'Bambu Lab P2S 0.4 nozzle', nozzle_diameter: ['0.4'], timelapse_type: String(timelapse) })],
  ]);
  const { sha } = store.keep(file);
  const slice = 'slice-' + sha.slice(0, 12);
  store.put('slices', { id: slice, file: sha, label: 'fixture', settings: { plate: 1 } });
  const approval = store.approve(slice, { words: 'test', plateClear: clear }).id;
  return { slice, approval, pin, map: 'A1', confirmReady: true };
}
test('pause and stop require no approval and are logged even if signing is required', async t => {
  const s = fresh(t);
  for (const [action, expected] of [['pause','PAUSE'],['stop','FAILED']]) {
    const io = peer(active);
    assert.equal((await control(s, action, { pin }, io)).observed.state, expected);
    assert.equal(io.sent.length, 1);
    for (const fun of [baseline.fun, '']) {
      const denied = peer({ ...active, fun });
      await assert.rejects(control(s, action, { pin }, denied), /Signed/);
      assert.equal(denied.sent.length, 0);
    }
  }
  assert.equal(s.get("SELECT count(*) AS n FROM events WHERE kind='control-request'").n, 6);
});
test('resume, light, speed, AMS require intent, verified state and damage veto', async t => {
  for (const [action, value] of [['resume'],['light','on'],['speed','2'],['ams','retry']]) {
    const s = fresh(t);
    const initial = ['resume','ams'].includes(action) ? { ...active, gcode_state: 'PAUSE' } : active;
    const io = peer(initial);
    record(s, frame(initial), instant(0));
    const job = status(s).job;
    const opts = { job, value, pin, confirmReady: true };
    await assert.rejects(control(s, action, { ...opts, confirmReady: false }, io), /authorization/);
    if (action !== 'light') await assert.rejects(control(s, action, { ...opts, job: 'another' }, io), /matching/);
    assert.equal(io.sent.length, 0);
    assert.equal((await control(s, action, opts, io)).action, action);
    if (['resume','ams'].includes(action)) {
      s.event({ job, kind: 'damage', message: 'Support missing', source: 'user' });
      await assert.rejects(control(s, action, opts, io), /damage/);
    }
    assert.equal(io.sent.length, 1);
  }
});
test('single-use exact 3MF, Traditional and matching RUNNING status, not an echo or another job', async t => {
  const s = fresh(t), opts = approved(s), io = peer();
  const result = await control(s, 'send', opts, io);
  assert.equal(result.timelapse, 'Traditional');
  assert.equal(result.recordingVerified, false);
  assert.equal(result.savedFileVerified, false);
  assert.equal(io.sent[0].print.timelapse, true);
  assert.deepEqual(io.sent[0].print.ams_mapping2, [{ ams_id: 0, slot_id: 0 }]);
  assert.equal(io.sent[0].print.file, io.uploaded[0]);
  assert.equal(s.job(status(s).job).slice, opts.slice);
  await assert.rejects(control(s, 'start', opts, io), /valid go/);
  assert.equal(io.uploaded.length, 1);
});
test('refuse missing go, signed firmware, busy plate, wrong mapping, changed bytes or smooth mode before transfer', async t => {
  const s = fresh(t), opts = approved(s), io = peer();
  for (const [key, value, message] of [['approval', null, /valid go/],['pin', null, /Pin/],['map','A2', /tray/],['route','studio', /unattended/]]) {
    await assert.rejects(control(s, 'send', { ...opts, [key]: value }, io), message);
  }
  const locked = peer(baseline);
  await assert.rejects(control(s, 'send', opts, locked), /Signed/);
  assert.equal(locked.uploaded.length, 0);
  await assert.rejects(control(s, 'send', opts, peer(active)), /idle/);
  await assert.rejects(control(s, 'send', approved(s, { clear: false }), io), /valid go/);
  await assert.rejects(control(s, 'send', approved(s, { timelapse: 1 }), io), /Traditional/);
  writeFileSync(s.pathOf(s.get('SELECT file FROM slices WHERE id=?', opts.slice).file), 'changed');
  await assert.rejects(control(s, 'send', opts, io), /hash/);
  assert.equal(io.uploaded.length, 0);
});
test('interrupted upload, hash mismatch, busy after transfer, lost reply and disabled timelapse never replay', async t => {
  for (const [why, expected, count] of [['interrupt',/disconnect/,0],['wrong',/readback/,0],['busy',/idle/,0],
    ['ack',/confirming/,1],['timelapse',/not verified/,1]]) {
    const s = fresh(t), opts = approved(s), io = peer(), upload = io.transfer;
    io[why] = false;
    io.transfer = async (...args) => {
      const sha = await upload(...args);
      if (why === 'interrupt') throw Error('disconnected');
      if (why === 'busy') { io.receive(active); io.after = active; }
      return why === 'wrong' ? 'corrupt' : sha;
    };
    await assert.rejects(control(s, 'send', opts, io), expected);
    await assert.rejects(control(s, 'send', opts, io), /valid go/);
    assert.equal(io.sent.length, count);
    assert.equal(io.uploaded.length, 1);
  }
});

test('sparse, contradictory or stale authorization evidence cannot drive a physical action', async t => {
  const s = fresh(t);
  const paused = { ...active, gcode_state: 'PAUSE' };
  record(s, frame({ ...paused, fun: baseline.fun, print_error: 42 }), instant(1));
  const opts = { pin, confirmReady: true, job: status(s).job };
  for (const data of [{ gcode_state: 'PAUSE', subtask_id: '935', flag3: 0 },
    { ...paused, flag3: 0x10 }, { ...paused, flag3: 0, fun: '' }, { ...paused, msg: 1 }, { ...paused, hms: null }]) {
    const io = peer(data);
    await assert.rejects(control(s, 'resume', opts, io), /Signed|fresh/);
    assert.equal(io.sent.length, 0);
  }
  const io = peer(paused);
  io.age = 31000;
  await assert.rejects(control(s, 'resume', opts, io), /fresh/);
  assert.equal(io.sent.length, 0);
});

test('zero subtask followed by a new id cannot inherit a paused job or its permissions', async t => {
  const s = fresh(t);
  record(s, frame({ ...active, gcode_state: 'PAUSE' }), instant(1));
  const job = status(s).job;
  record(s, frame({ subtask_id: '0' }), instant(2));
  const io = peer({ ...active, gcode_state: 'PAUSE', subtask_id: '936' });
  await assert.rejects(control(s, 'resume', { pin, confirmReady: true, job }, io), /matching/);
  assert.notEqual(status(s).job, job);
  assert.equal(s.job(job).status, 'unknown');
  assert.equal(io.sent.length, 0);
});

test('manual damage interlocks survive subsequent full reports on resume and AMS retry', async t => {
  const s = fresh(t), paused = { ...active, gcode_state: 'PAUSE' }, io = peer(paused);
  record(s, frame(paused), instant(1));
  const job = status(s).job;
  const opts = { pin, job, confirmReady: true };
  s.put('jobs', { id: job, meta: { damage: true } });
  await assert.rejects(control(s, 'resume', opts, io), /damage/);
  s.put('jobs', { id: job, meta: {}, story: 'The part detached from the bed' });
  await assert.rejects(control(s, 'resume', opts, io), /damage/);
  s.put('jobs', { id: job, story: null });
  s.event({ job, kind: 'note', message: 'The part came off the bed', source: 'user' });
  await assert.rejects(control(s, 'resume', opts, io), /damage/);
  s.event({ job, kind: 'problem', message: 'Support snapped off and the part detached from the bed', source: 'user' });
  await assert.rejects(control(s, 'ams', { ...opts, value: 'retry' }, io), /damage/);
  assert.equal(io.sent.length, 0);
});

test('incomplete or conflicting deltas cannot clear the fault interlock on a full snapshot', async t => {
  const s = fresh(t), paused = { ...active, gcode_state: 'PAUSE', print_error: 42 };
  record(s, frame(paused), instant(0));
  const opts = { pin, job: status(s).job, confirmReady: true };
  for (const delta of [{ print_error: null }, { print_error: 0 }, { print_error: 0, hms: [{ code: 1 }] }]) {
    const io = peer(paused);
    io.delta = delta;
    await assert.rejects(control(s, 'resume', opts, io), /fresh|fault/);
    assert.equal(io.sent.length, 0);
  }
});

test('a completed intervening print or no fresh observation invalidates plate clearance', async t => {
  for (const mode of ['intervening', 'missing']) {
    const s = fresh(t), io = peer(), opts = approved(s);
    const transfer = io.transfer;
    io.transfer = async (...args) => {
      const sha = await transfer(...args);
      if (mode === 'intervening') { io.receive(active); io.receive({ gcode_state: 'FINISH' }); }
      else io.noRefresh = true;
      return sha;
    };
    await assert.rejects(control(s, 'send', opts, io), /Intervening|fresh/);
    assert.equal(io.sent.length, 0);
    assert.ok(s.get('SELECT used_at FROM approvals WHERE id=?', opts.approval).used_at);
  }
});

test('a carried-over recording flag cannot verify recording or timelapse on the new print', async t => {
  for (const timelapse of [true, null]) {
    const s = fresh(t), opts = approved(s);
    const io = peer({ ...unsigned, gcode_state: 'FINISH', home_flag: 288, ipcam: { timelapse: 'enable', resolution: '1080p' } });
    io.timelapse = timelapse;
    const result = control(s, 'send', opts, io);
    if (timelapse) assert.equal((await result).recordingVerified, false);
    else await assert.rejects(result, /confirming/);
    assert.equal(io.sent.length, 1);
  }
});

test('FTPS adapter pins before login, requires private data and reads back the uploaded bytes', async t => {
  let Client;
  try { ({ Client } = await import('basic-ftp')); }
  catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    return t.skip('npm ci --prefix lab/printer --ignore-scripts for FTPS tests');
  }
  const s = fresh(t), io = peer(), codeFile = join(s.home, 'fixture.json');
  const accessCode = randomBytes(4).toString('hex');
  writeFileSync(codeFile, JSON.stringify({ serial: '22ETESTFIXTURE1', accessCode }));
  const logs = [], remote = new Map();
  let actual = 'ff'.repeat(32);
  t.mock.method(Client.prototype, 'connectImplicitTLS', async function (_, port, tls) {
    logs.push([port, tls.maxVersion]);
    this.ftp.socket.getPeerCertificate = () => ({ fingerprint256: actual });
  });
  t.mock.method(Client.prototype, 'login', async (name, value) => logs.push([name, value === accessCode]));
  t.mock.method(Client.prototype, 'send', async msg => logs.push(msg));
  t.mock.method(Client.prototype, 'uploadFrom', async (stream, name) => {
    for await (const bytes of stream) remote.set(name, bytes);
  });
  t.mock.method(Client.prototype, 'downloadTo', async (out, name) => out.end(remote.get(name)));
  const start = store => control(store, 'send', { ...approved(store), host: '192.168.11.9', codeFile }, { connect: io.connect });
  await assert.rejects(start(s), /FTPS/);
  assert.deepEqual(logs, [[990,'TLSv1.2']]);
  assert.equal(io.sent.length, 0);
  actual = pin;
  await start(fresh(t));
  assert.deepEqual(logs.slice(1), [[990,'TLSv1.2'],['bblp',true],'TYPE I','PBSZ 0','PROT P']);
  assert.equal(io.sent.length, 1);
  assert.ok(remote.has(io.sent[0].print.file));
});
