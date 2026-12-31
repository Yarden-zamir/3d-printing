import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { fresh, zip } from './fixtures.mjs';
import { openStore } from '../store.mjs';
import { baseline, instant, frame } from './simulate.mjs';
import { stateOf, mergeReport } from './report.mjs';
import { status, record, disconnected } from './recorder.mjs';
import { approveContinuation, control } from './control.mjs';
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
      opts.watchReport?.();
      if (io.delta) receive(io.delta);
      io.receive = receive;
      return callback({
        get report() { return report; },
        get snapshot() { return snapshot; },
        get snapshotAge() { return io.age; },
        pushAll() {},
        async refresh() { if (!io.noRefresh) receive(io.after ?? initial); else throw Error('No fresh report'); },
        get age() { return io.age; },
        publish: request => { io.sent.push(request); io.onPublish?.(); },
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

function approved(store, { timelapse = 0, clear = true, watching = true, ready = unsigned } = {}) {
  const file = zip(store, [
    ['Metadata/plate_1.gcode','; total layer number: 12\n; CHANGE_LAYER\nG1 X1'],
    ['Metadata/slice_info.config', '<plate><metadata key="index" value="1"/><filament id="1" tray_info_idx="GFG99" type="PETG" used_g="20"/></plate>'],
    ['Metadata/project_settings.config', JSON.stringify({ printer_settings_id: 'Bambu Lab P2S 0.4 nozzle', nozzle_diameter: ['0.4'], timelapse_type: String(timelapse) })],
  ]);
  const { sha } = store.keep(file);
  const slice = 'slice-' + sha.slice(0, 12);
  store.put('slices', { id: slice, file: sha, label: 'fixture', settings: { plate: 1 } });
  const watchReport = watching ? at => record(store, frame(ready), at, 'watch-fixture', pin) : undefined;
  watchReport?.(new Date(Date.now() - 1));
  const approval = store.approve(slice, { words: 'test', plateClear: clear }).id;
  return { slice, approval, pin, map: 'A1', confirmReady: true, watchReport };
}

const pausedTask = { ...active, gcode_state: 'PAUSE' };
const observe = (s, p, at) => record(s, frame(p), at, 'watch-fixture', pin);
function observedPause(s) {
  observe(s, unsigned, Date.now() - 2);
  observe(s, { ...active, layer_num: 1 }, Date.now() - 1);
  observe(s, pausedTask);
  return { job: status(s).job, pin, confirmReady: true, watchReport: () => observe(s, { bed_temper: 26 }) };
}
const permit = (s, job) => approveContinuation(s, { job, action: 'resume', words: 'resume now' }).approval;

test('first contact paused, two hours offline and a restarted watcher all forbid resume', t => {
  for (const mode of ['partial','offline','restart']) {
    const s = fresh(t);
    if (mode !== 'partial') {
      const base = Date.now() - (mode === 'offline' ? 7200000 : 1000);
      observe(s, unsigned, base);
      observe(s, { ...active, layer_num: 1 }, base + 1);
      if (mode === 'offline') disconnected(s, new Date(base + 2).toISOString());
    }
    record(s, frame(pausedTask), undefined, 'second-watcher', pin);
    assert.throws(() => permit(s, status(s).job), /coverage|gap|watch|partial/i, mode);
  }
});

test('a first active report already paused on layer one is not proof of the start', t => {
  const s = fresh(t);
  observe(s, unsigned, Date.now() - 1000);
  observe(s, { ...pausedTask, layer_num: 1 });
  assert.throws(() => permit(s, status(s).job), /coverage|watch|partial/i);
});

test('a live control connection does not itself break continuous watch or grant it to another peer', async t => {
  const s = fresh(t), opts = observedPause(s), io = peer(pausedTask);
  opts.approval = permit(s, opts.job);
  await assert.rejects(control(s, 'resume', { ...opts, pin: 'cd'.repeat(32) }, io), /pin|watch/);
  await control(s, 'resume', opts, io);
  assert.equal(s.job(opts.job).meta.gap, false);
  assert.equal(io.sent.length, 1);
});

test('clock corrected back ten minutes: future is stale, then record the second pause and cleared cover fault', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  const s = fresh(t), opts = observedPause(s), io = peer(pausedTask);
  opts.approval = permit(s, opts.job);
  t.mock.timers.setTime(now - 600000);
  assert.ok(status(s).stale);
  assert.throws(() => permit(s, opts.job), /fresh/);
  observe(s, active);
  observe(s, { ...pausedTask, print_error: 0x0300800B });
  observe(s, { print_error: 0 });
  assert.equal(status(s).observedAt, new Date().toISOString());
  const { events, meta } = s.job(opts.job);
  assert.ok(meta.gap);
  assert.equal(events.filter(e => e.kind === 'pause').length, 2);
  for (const kind of ['reconnect','problem','cleared']) assert.ok(events.some(e => e.kind === kind), kind);
  await assert.rejects(control(s, 'resume', opts, io), /pause|fault|gap/);
  assert.equal(io.sent.length, 0);
});

test('unknown-source observation on job or jobless after pause or approval vetoes resume', async t => {
  for (const withJob of [true, false]) for (const approved of [true, false]) {
    const s = fresh(t), opts = observedPause(s), io = peer(pausedTask);
    if (approved) opts.approval = permit(s, opts.job);
    s.event({ job: withJob ? opts.job : null, kind: 'observation', message: 'Part knocked loose', source: 'agent' });
    if (approved) await assert.rejects(control(s, 'resume', opts, io), /damage|report/i);
    else assert.throws(() => permit(s, opts.job), /damage|report/i);
    assert.equal(io.sent.length, 0);
  }
});

test('jobless note inserted after approval is unsafe even when backdated', async t => {
  const s = fresh(t), opts = observedPause(s), io = peer(pausedTask);
  opts.approval = permit(s, opts.job);
  s.event({ kind: 'observation', at: instant(0), source: 'camera', message: 'Something moved' });
  await assert.rejects(control(s, 'resume', opts, io), /damage|report/i);
  assert.equal(io.sent.length, 0);
});

test('disconnect or restart between permission and command invalidates a fully watched pause', async t => {
  const s = fresh(t), opts = observedPause(s), io = peer(pausedTask);
  opts.approval = permit(s, opts.job);
  disconnected(s);
  opts.watchReport = () => record(s, frame(pausedTask), undefined, 'replacement', pin);
  opts.watchReport();
  await assert.rejects(control(s, 'resume', opts, io), /gap|watch/i);
  assert.equal(io.sent.length, 0);
});

test('a backward step also invalidates a plate go when the clock later catches up', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  const s = fresh(t), io = peer(), opts = approved(s);
  t.mock.timers.setTime(now - 60000);
  opts.watchReport();
  t.mock.timers.tick(61000);
  opts.watchReport();
  await assert.rejects(control(s, 'send', opts, io), /invalidated/);
  assert.equal(io.uploaded.length, 0);
  assert.equal(io.sent.length, 0);
});

test('remote AMS retry is removed, even with authority; use the panel', async t => {
  const s = fresh(t), opts = observedPause(s), io = peer(pausedTask);
  assert.throws(() => approveContinuation(s, { job: opts.job, action: 'ams', words: 'retry' }), /panel/);
  await assert.rejects(control(s, 'ams', { ...opts, value: 'retry' }, io), /panel/);
  assert.equal(io.sent.length, 0);
});

test('a pinned FINISH observed before the go permits a new print; other finishes do not', async t => {
  const finished = { ...active, gcode_state: 'FINISH' };
  for (const why of ['valid','after','different','fault','once']) {
    const s = fresh(t);
    const opts = approved(s, { ready: why === 'after' ? unsigned : finished, watching: why !== 'once' });
    const io = peer({ ...finished, ...(why === 'different' ? { subtask_id: '936' } :
      why === 'fault' ? { print_error: 42 } : {}) });
    if (why === 'valid') assert.ok((await control(s, 'send', opts, io)).started);
    else await assert.rejects(control(s, 'send', opts, io), /idle|fault|observation|finish|watch|activity/i);
    assert.equal(io.sent.length, why === 'valid' ? 1 : 0, why);
    assert.equal(io.uploaded.length, io.sent.length);
  }
});

test('watching a real transition to FINISH allows a later empty-plate go without cycling power', async t => {
  const s = fresh(t), finished = { ...active, gcode_state: 'FINISH' }, now = Date.now();
  observe(s, unsigned, now - 4000);
  observe(s, { ...active, layer_num: 1 }, now - 3000);
  const first = status(s).job;
  observe(s, finished, now - 2000);
  assert.equal(s.job(first).status, 'finished');
  const opts = approved(s, { ready: finished }), io = peer(finished);
  await control(s, 'send', opts, io);
  assert.equal(io.sent.length, 1);
  assert.notEqual(first, status(s).job);
  assert.equal(s.job(status(s).job).slice, opts.slice);
});

test('release-start needs words, same claim, same pinned peer and fresh unrelated idle or finished proof; never republishes', async t => {
  for (const state of ['IDLE','FINISH']) {
    const s = fresh(t), opts = approved(s), sender = peer();
    sender.ack = false;
    await assert.rejects(control(s, 'send', opts, sender), /confirming/);
    const task = sender.sent[0].print, claim = status(s).pendingStart.claim;
    const release = { claim, pin, words: 'I checked the printer. Release this claim.' };
    const other = { ...unsigned, gcode_state: state, subtask_id: state === 'IDLE' ? '0' : '123' };
    const io = peer(other);
    for (const wrong of [{ words: ' ' }, { pin: null }, { claim: 'wrong' }, { pin: 'cd'.repeat(32) }])
      await assert.rejects(control(s, 'release-start', { ...release, ...wrong }, io));
    for (const change of [{ gcode_state: 'RUNNING' }, { subtask_id: task.subtask_id },
      { subtask_name: task.subtask_name }, { gcode_file: task.file }, { subtask_id: undefined },
      { task_id: task.task_id }, { subtask_id: '0' + task.subtask_id }]) {
      const refused = peer({ ...other, ...change });
      await assert.rejects(control(s, 'release-start', release, refused));
      assert.equal(refused.sent.length, 0);
    }
    io.age = 33000;
    await assert.rejects(control(s, 'release-start', release, io), /fresh/);
    io.age = 0;
    const sentAgo = ms => {
      const m = s.get("SELECT meta FROM printer_state WHERE id='carl'").meta;
      s.put('printer_state', { id: 'carl', meta: { ...m, pendingStart: { ...m.pendingStart, at: new Date(Date.now() - ms).toISOString() } } });
    };
    for (const ms of [0, 200000, -60000]) { sentAgo(ms); await assert.rejects(control(s, 'release-start', release, io), /four minutes/); }
    sentAgo(241000);
    assert.equal((await control(s, 'release-start', release, io)).released, claim);
    assert.equal(status(s).pendingStart, null);
    assert.equal(s.get("SELECT data FROM events WHERE kind='start-release'").data.words, release.words);
    assert.ok(s.get('SELECT used_at FROM approvals WHERE id=?', opts.approval).used_at);
    await assert.rejects(control(s, 'release-start', release, io), /claim/);
    assert.equal(io.sent.length, 0);
    assert.equal(sender.sent.length, 1);
  }
});
test('pause stays free; stop requires the owner’s own words on the durable request', async t => {
  const s = fresh(t), io = peer(active);
  await control(s, 'pause', { pin }, io);
  for (const words of [undefined, '  ']) await assert.rejects(control(s, 'stop', { pin, words }, io), /words/);
  const words = 'Stop this print now';
  io.onPublish = () => assert.equal(s.get("SELECT data FROM events WHERE kind='control-request' ORDER BY id DESC LIMIT 1").data.words, words);
  await control(s, 'stop', { pin, words }, io);
  assert.deepEqual(io.sent.map(p => p.print.command), ['pause','stop']);
});

test('resume cannot use only --confirm-ready or a start approval', async t => {
  const s = fresh(t), io = peer(pausedTask), go = approved(s, { watching: false });
  const options = observedPause(s);
  for (const approval of [undefined, go.approval]) {
    await assert.rejects(control(s, 'resume', { ...options, approval }, io), /approval/);
  }
  assert.equal(io.sent.length, 0);
});

test('continuation is bound to one job, one action, one pause, for five minutes, even after lost reply', async t => {
  const s = fresh(t), io = peer(pausedTask), opts = observedPause(s);
  const { job } = opts, action = 'resume', words = 'operator quote';
  assert.throws(() => approveContinuation(s, { job, action, words: ' ' }), /words/);
  assert.throws(() => approveContinuation(s, { job: 'wrong', action, words }), /matching/);
  const { approval, expiresAt } = approveContinuation(s, { job, action, words });
  const duplicate = permit(s, job);
  assert.ok(Date.parse(expiresAt) - Date.now() <= 300000);
  opts.approval = approval;
  await assert.rejects(control(s, 'ams', { ...opts, value: 'retry' }, io), /panel/);
  io.ack = false;
  io.onPublish = () => assert.equal(s.get("SELECT data FROM events WHERE kind='continuation-request'").data.approval, approval);
  await assert.rejects(control(s, action, opts, io), /confirming/);
  await assert.rejects(control(s, action, opts, io), /used/);
  await assert.rejects(control(s, action, { ...opts, approval: duplicate }, io), /used/);
  assert.equal(io.sent.length, 1);
});

test('expired continuation cannot resume, including the Studio route', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const s = fresh(t), opts = observedPause(s), io = peer(pausedTask);
  opts.approval = permit(s, opts.job);
  for (let i = 0; i < 5; i++) { t.mock.timers.tick(60000); opts.watchReport(); }
  io.studio = async () => assert.fail('must not invoke Studio');
  await assert.rejects(control(s, 'resume', { ...opts, route: 'studio' }, io), /approval/);
  assert.equal(io.sent.length, 0);
});

test('offline CLI authorizes only the current pause without a network connection', async t => {
  const s = fresh(t), io = peer(pausedTask), opts = observedPause(s);
  const { job } = opts, words = 'Resume this job';
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  const { approval } = JSON.parse(execFileSync(process.execPath, [cli, 'approve', 'resume', '--job', job, '--words', words],
    { env: { ...process.env, LAB_HOME: s.home }, encoding: 'utf8' }));
  assert.equal(s.get("SELECT data FROM events WHERE kind='continuation-approval'").data.words, words);
  await control(s, 'resume', { ...opts, approval }, io);
  assert.deepEqual(io.sent.map(p => p.print.command), ['resume']);
});

test('structured damage or a manual note after approval vetoes the armed action', async t => {
  for (const event of [{ kind: 'inspection', data: { collision: true } }, { kind: 'note' }, { kind: 'fault' }]) {
    const s = fresh(t), io = peer(pausedTask), opts = observedPause(s);
    opts.approval = permit(s, opts.job);
    s.event({ ...event, source: 'operator', message: 'Damage suspected' });
    await assert.rejects(control(s, 'resume', opts, io), /damage|fault/);
    assert.equal(io.sent.length, 0);
  }
});

test('a jobless damage or loose cover report since this job began vetoes continuation', async t => {
  for (const [kind, source] of [['damage','user'],['collision','sensor'],['loose-cover','sensor'],['note','user']]) {
    const s = fresh(t), initial = { ...active, gcode_state: 'PAUSE' }, io = peer(initial);
    record(s, frame(initial), instant(1));
    const opts = { pin, job: status(s).job, confirmReady: true };
    s.event({ at: instant(2), kind, source, message: 'The front cover is loose.' });
    await assert.rejects(control(s, 'resume', opts, io), /damage/);
    assert.equal(io.sent.length, 0);
  }
});

test('clearing front-cover and spaghetti faults at the panel cannot erase the interlock', async t => {
  for (const [count, fault] of [[4, true],[1, true],[2, false]]) {
    const s = fresh(t), paused = { ...active, gcode_state: 'PAUSE' }, io = peer(paused);
    record(s, frame(active), instant(1));
    for (let n = 0; n < count; n++) {
      record(s, frame({ gcode_state: 'PAUSE', print_error: fault ? (n === 3 ? 0x0C00C004 : 0x0300800B) : 0 }), instant(2 + n * 2));
      record(s, frame({ gcode_state: n + 1 === count ? 'PAUSE' : 'RUNNING', print_error: 0 }), instant(3 + n * 2));
    }
    const opts = { pin, job: status(s).job, confirmReady: true };
    await assert.rejects(control(s, 'resume', opts, io), /damage|fault|pause/);
    await assert.rejects(control(s, 'ams', { ...opts, value: 'retry' }, io), /panel/);
    assert.equal(io.sent.length, 0);
  }
});

test('a same-millisecond resume and second pause cannot inherit the earlier permission', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const s = fresh(t), io = peer(pausedTask), opts = observedPause(s);
  opts.approval = permit(s, opts.job);
  observe(s, active);
  observe(s, pausedTask);
  assert.equal(s.job(opts.job).events.filter(e => e.kind === 'pause').length, 2);
  await assert.rejects(control(s, 'resume', opts, io), /pause/);
  assert.equal(io.sent.length, 0);
});

test('a Handy print may have run and finished without a watcher since the go', async t => {
  for (const state of ['FINISH','IDLE']) {
    const s = fresh(t), io = peer({ ...unsigned, gcode_state: state });
    await assert.rejects(control(s, 'send', approved(s, { watching: false }), io), /idle|observation/i);
    assert.equal(io.uploaded.length, 0);
    assert.equal(io.sent.length, 0);
  }
});

test('an idle snapshot, wrong peer, watcher restart, stale stream or gap is not continuous proof', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  for (const why of ['once','wrong peer','restart','stale','gap','finish','start']) {
    const s = fresh(t), io = peer(), opts = approved(s, { watching: why !== 'once' });
    t.mock.timers.tick(why === 'stale' ? 90001 : 100);
    if (why === 'once') record(s, frame(unsigned), undefined, 'one-shot');
    if (why === 'wrong peer') opts.pin = 'cd'.repeat(32);
    if (why === 'restart') record(s, frame(unsigned), undefined, 'new-watcher', pin);
    if (why === 'gap') disconnected(s);
    if (why === 'finish' || why === 'start') s.event({ kind: why, source: 'printer', message: 'Other print' });
    await assert.rejects(control(s, 'send', opts, io), /observation|invalidated|watch|pin/i, why);
    assert.equal(io.uploaded.length, 0, why);
    assert.equal(io.sent.length, 0, why);
  }
});

test('a go that expires during transfer cannot be published', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const s = fresh(t), opts = approved(s), io = peer(), transfer = io.transfer;
  io.transfer = async (...args) => {
    t.mock.timers.tick(3600000);
    return transfer(...args);
  };
  await assert.rejects(control(s, 'send', opts, io), /expiry|invalidated/);
  assert.equal(io.sent.length, 0);
});

function twoStores(t) {
  let other;
  t.after(() => other?.close()); // Windows: close both handles before fresh removes the database.
  const s = fresh(t);
  other = openStore(s.home);
  return { s, other };
}

test('a competing start-request between dispatch and publish voids the go', async t => {
  const { s, other } = twoStores(t), io = peer(), opts = approved(s);
  const upload = io.transfer;
  io.transfer = async (...args) => {
    const sha = await upload(...args);
    other.event({ kind: 'start-request', source: 'operator', message: 'competing sender' });
    return sha;
  };
  await assert.rejects(control(s, 'send', opts, io), /Intervening|claim/);
  assert.equal(io.sent.length, 0);
});

test('two senders with separate approvals cannot both publish against delayed IDLE', async t => {
  const { s, other } = twoStores(t);
  const a = peer(), b = peer(), opts = approved(s), transfer = a.transfer;
  let second, claim;
  a.transfer = async (...args) => {
    second = { ...opts, approval: other.approve(opts.slice, { words: 'second attempt', plateClear: true }).id };
    return transfer(...args);
  };
  a.ack = false;
  a.onPublish = () => { claim = other.get("SELECT id FROM events WHERE kind='start-request'"); };
  await assert.rejects(control(s, 'send', opts, a), /confirming/);
  await assert.rejects(control(other, 'send', second, b), /invalidated|claim|pending/);
  assert.ok(claim, 'claim must be committed and visible to another process at publish time');
  assert.equal(a.sent.length + b.sent.length, 1);
});

test('after a lost reply a fresh process sees the pending claim until that exact task appears', async t => {
  const s = fresh(t), opts = approved(s), io = peer();
  io.ack = false;
  await assert.rejects(control(s, 'send', opts, io), /confirming/);
  const reopened = openStore(s.home);
  try {
    assert.equal(status(reopened).pendingStart?.slice, opts.slice);
    const { subtask_id, subtask_name } = io.sent[0].print;
    record(reopened, frame({ ...active, subtask_name }));
    assert.equal(status(reopened).pendingStart?.slice, opts.slice);
    record(reopened, frame({ ...active, subtask_name, subtask_id }));
    assert.equal(status(reopened).pendingStart, null);
  } finally { reopened.close(); }
});

test('pause and stop are logged even if signing is required', async t => {
  const s = fresh(t);
  for (const [action, expected] of [['pause','PAUSE'],['stop','FAILED']]) {
    const io = peer(active);
    assert.equal((await control(s, action, { pin, words: 'stop' }, io)).observed.state, expected);
    assert.equal(io.sent.length, 1);
    for (const fun of [baseline.fun, '']) {
      const denied = peer({ ...active, fun });
      await assert.rejects(control(s, action, { pin, words: 'stop' }, denied), /Signed/);
      assert.equal(denied.sent.length, 0);
    }
  }
  assert.equal(s.get("SELECT count(*) AS n FROM events WHERE kind='control-request'").n, 6);
});
test('resume, light, speed require intent, verified state and damage veto', async t => {
  for (const [action, value] of [['resume'],['light','on'],['speed','2']]) {
    const s = fresh(t);
    const io = peer(action === 'resume' ? pausedTask : active);
    if (action !== 'resume') record(s, frame(active));
    const opts = action === 'resume' ? observedPause(s) : { job: status(s).job, value, pin, confirmReady: true };
    const { job } = opts;
    if (action === 'resume') opts.approval = permit(s, job);
    await assert.rejects(control(s, action, { ...opts, confirmReady: false }, io), /authorization/);
    if (action !== 'light') await assert.rejects(control(s, action, { ...opts, job: 'another' }, io), /matching/);
    assert.equal(io.sent.length, 0);
    assert.equal((await control(s, action, opts, io)).action, action);
    if (action === 'resume') {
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
  assert.ok(s.get('SELECT used_at FROM approvals WHERE id=?', opts.approval).used_at);
  await assert.rejects(control(s, 'start', opts, io), /valid go|observation/);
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
    assert.ok(s.get('SELECT used_at FROM approvals WHERE id=?', opts.approval).used_at);
    await assert.rejects(control(s, 'send', opts, io), /valid go|observation|pending/);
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

test('manual damage interlocks survive subsequent full reports on resume', async t => {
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
  await assert.rejects(control(s, 'resume', opts, io), /damage/);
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
    const io = peer({ ...unsigned, home_flag: 288, ipcam: { timelapse: 'enable', resolution: '1080p' } });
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
