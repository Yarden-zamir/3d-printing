import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixtures.mjs';
import { baseline, frame, instant, simulate } from './simulate.mjs';
import { disconnected, history, materials, record, problems, status } from './recorder.mjs';
import { stateOf, mergeReport } from './report.mjs';
import { frames } from './watch.mjs';
import { lookup } from './explain.mjs';
import { diagnose } from './diagnose.mjs';

test('two same-title jobs, deltas, gap during a pause, restart and a complete replay are idempotent', t => {
  const store = fresh(t);
  const first = simulate(store.home);
  const { jobs } = first;
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].title, jobs[1].title);
  assert.deepEqual([jobs[0].actual_s, jobs[0].paused_s, jobs[1].paused_s], [10, 0, null]);
  assert.equal(jobs[1].meta.observedPausedSeconds, 28); // 20–23 plus 35–60; never the gap.
  assert.equal(jobs[1].actual_s, null);
  const { events } = store.job(jobs[1].id);
  const of = kind => events.filter(e => e.kind === kind);
  for (const kind of ['pause','resume','disconnect','reconnect','finish']) assert.equal(of(kind).length, 1);
  assert.deepEqual(of('problem').map(e => e.code), ['0C00030000030008', '0C00C004']);
  const diagnosis = diagnose(store, { job: jobs[1].id });
  assert.equal(diagnosis.layer, 65);
  assert.match(diagnosis.guesses[0].cause, /Loose strands/);
  assert.equal(of('resume')[0].data.uncertain, true);
  assert.equal(of('pause')[0].data.temperatures.nozzle, 244);
  assert.deepEqual(of('layer').map(e => e.data.layer), [1,64,65,66,267]);
  assert.equal(of('ams').at(-1).data.ams.units[0].humidityPercent, 30);
  assert.equal(of('ams').at(-1).data.ams.units[0].trays[0].material, 'PETG');
  assert.deepEqual(simulate(store.home), first);
  assert.equal(store.job(jobs[1].id).events.length, events.length);
});

test('first sight mid-job, one measured pause, a changed id, an orphan terminal and failure', t => {
  const s = fresh(t);
  const push = (i, p) => record(s, frame(p), instant(i));
  push(0, { ...baseline, gcode_state: 'FINISH' });
  assert.equal(history(s).length, 0);
  push(2, { gcode_state: 'PAUSE', layer_num: 65, subtask_id: '1' });
  const id = status(s).job;
  assert.equal(s.job(id).started_at, null);
  push(4, { gcode_state: 'RUNNING', subtask_id: '2' });
  assert.equal(s.job(id).status, 'unknown');
  const next = status(s).job;
  assert.notEqual(next, id);
  push(5, { gcode_state: 'FAILED', print_error: 42 });
  assert.equal(s.job(next).status, 'failed');
  push(6, baseline);
  push(7, { gcode_state: 'RUNNING', layer_num: 1 });
  push(8, { gcode_state: 'PAUSE' });
  assert.equal(status(s, Date.parse(instant(10))).observedPauseSeconds, 0);
  push(11, { nozzle_temper: 90 });
  assert.equal(status(s).observedPauseSeconds, 3);
  const another = status(s).job;
  push(15, { gcode_state: 'FINISH' });
  assert.equal(s.job(another).paused_s, 7);
  assert.equal(problems(s, { job: another }).filter(e => e.kind === 'pause').length, 1);
  assert.equal(status(s).job, null);
  assert.equal(status(s, Date.parse(instant(111))).stale, true);
});

test('an anonymous panel print after a gap never renames or finishes the earlier job', t => {
  for (const change of [{ gcode_file: 'boat.3mf', total_layer_num: 100 }, { gcode_file: 'boat.3mf' }, { total_layer_num: 100 }]) {
    const s = fresh(t);
    record(s, frame({ ...baseline, gcode_state: 'RUNNING', subtask_id: '42', subtask_name: 'Stand',
      gcode_file: 'stand.3mf', total_layer_num: 267, layer_num: 64 }), instant(0));
    const original = status(s).job;
    disconnected(s, instant(1));
    record(s, frame({ gcode_state: 'RUNNING', subtask_id: '0', subtask_name: 'Benchy',
      gcode_file: 'stand.3mf', total_layer_num: 267, layer_num: 80, ...change }), instant(20));
    const panel = status(s).job;
    record(s, frame({ gcode_state: 'FINISH' }), instant(25));
    assert.notEqual(original, panel);
    assert.deepEqual([s.job(original).title, s.job(original).status, s.job(original).ended_at], ['Stand', 'unknown', null]);
    assert.deepEqual([s.job(panel).title, s.job(panel).status], ['Benchy', 'finished']);
  }
});

test('first terminal observation 25 hours after disconnect is an upper bound, not a finish time', t => {
  const s = fresh(t);
  record(s, frame(baseline), instant(0));
  record(s, frame({ gcode_state: 'RUNNING', subtask_id: '42', layer_num: 1 }), instant(1));
  const id = status(s).job;
  disconnected(s, instant(3));
  record(s, frame({ gcode_state: 'FINISH', subtask_id: '42' }), instant(90003));
  const job = s.job(id);
  assert.equal(job.status, 'finished');
  assert.equal(job.ended_at, null);
  assert.equal(job.actual_s, null);
  assert.equal(job.meta.endedAtUpperBound, instant(90003));
  assert.match(job.provenance.ended_at, /upper bound/);
});

test('equal layer count and no filename cannot tie anonymous prints together across a gap', t => {
  for (const before of ['0','42']) for (const after of ['RUNNING','FINISH']) {
    const s = fresh(t);
    record(s, frame({ ...baseline, gcode_state: 'RUNNING', subtask_id: before, subtask_name: 'Stand',
      total_layer_num: 100, layer_num: 64 }), instant(0));
    const original = status(s).job;
    disconnected(s, instant(1));
    record(s, frame({ gcode_state: after, subtask_id: '0', subtask_name: 'Benchy',
      total_layer_num: 100, layer_num: 80 }), instant(20));
    record(s, frame({ gcode_state: 'FINISH' }), instant(25));
    assert.equal(s.job(original).status, 'unknown');
    assert.equal(s.job(original).ended_at, null);
    assert.equal(s.job(original).title, 'Stand');
  }
});

test('a re-slice under the same name with the same layer count is only a candidate', t => {
  const s = fresh(t);
  const bytes = Buffer.from('example');
  const { sha } = s.keep(bytes);
  const need = { material: 'PETG', profile: 'GFG99', hex: '#161616', grams: 480 };
  s.put('slices', { id: 'sample', label: 'Stand', file: sha, seconds: 3600, layers: 267, filaments: [need] });
  s.attach('sample','gcode',bytes,{ name: 'stand.gcode.3mf' });
  record(s, frame({ ...baseline, gcode_state: 'RUNNING', subtask_name: 'Stand', gcode_file: 'stand.gcode.3mf' }), instant(1));
  const job = status(s).job;
  assert.equal(s.job(job).slice, null);
  record(s, frame({ total_layer_num: 267 }), instant(2));
  assert.equal(s.job(job).slice, null);
  assert.equal(s.job(job).meta.sliceCandidate.id, 'sample');
  assert.equal(s.job(job).version, null);
  assert.deepEqual(s.job(job).filaments, []);
  assert.equal(s.job(job).grams, null);
  assert.equal(s.job(job).estimated_s, null);
  const { units, comparison } = materials(s, { slice: 'sample' });
  assert.equal(units[0].trays[0].estimatedGrams, 470);
  assert.equal(units[0].trays[1].estimatedGrams, null);
  assert.equal(comparison[0].candidates[0].enoughEstimate, false);
  record(s, frame({ ams: { tray_exist_bits: '6' } }), instant(3));
  assert.equal(materials(s, { slice: 'sample' }).comparison[0].candidates.length, 0);
});

test('never record an ACK as status or persist an unrecognized field, URL or hardware id', t => {
  const s = fresh(t);
  record(s, { print: { command: 'project_file', gcode_state: 'RUNNING', timelapse: true } }, instant(0));
  assert.equal(status(s).state, null);
  record(s, frame({ ...baseline, access_code: 'private', ams: { ...baseline.ams, sn: 'private' },
    ipcam: { rtsp_url: 'private' }, gcode_file: 'https://private' }), instant(1));
  assert.ok(!JSON.stringify(s.all('SELECT * FROM printer_state')).includes('private'));
  for (const [fun, flag3, expected] of [['3EC1AFFF9CFF', 0, true], ['3EC18FFF9CFF', 16, false], ['', 0x10, true], ['', 0, false], ['', null, null]])
    assert.equal(stateOf(mergeReport({}, { fun, flag3 })).signaturesRequired, expected);
  const nulls = stateOf({});
  assert.equal(nulls.camera.recording, null);
  assert.equal(nulls.temperatures.bed, null);
});

test('database error rolls back all job, event and checkpoint changes', t => {
  const s = fresh(t);
  const broken = { ...s, event() { throw Error('injected'); } };
  const f = frame({ ...baseline, gcode_state: 'RUNNING' });
  assert.throws(() => record(broken, f, instant(1)), /injected/);
  assert.deepEqual(history(s), []);
  assert.equal(status(s).state, null);
  record(s, f, instant(1));
  assert.equal(history(s).length, 1);
});

test('short-lived sessions do not claim to have observed the intervening pause', t => {
  const s = fresh(t);
  record(s, frame(baseline), instant(0), 'session1');
  record(s, frame({ gcode_state: 'PAUSE', layer_num: 1, subtask_id: '42' }), instant(1), 'session1');
  record(s, frame({ gcode_state: 'RUNNING', subtask_id: '42' }), instant(76), 'session2');
  const job = s.job(status(s).job);
  assert.equal(job.paused_s, null);
  assert.equal(job.meta.observedPausedSeconds, 0);
  assert.equal(job.meta.gap, true);
  assert.equal(job.events.find(e => e.kind === 'resume').data.uncertain, true);
});

test('watch frame budget survives a restart, alarms bypass interval, no guessed exposure age', async t => {
  const s = fresh(t), shots = [];
  const capture = async (s, { job, meta, maxBytes }) => {
    shots.push({ job, meta, maxBytes });
    return { file: s.attach(job, 'photo', Buffer.alloc(524288), { name: 'shot' + shots.length, meta }), receivedAt: instant(15) };
  };
  const opts = { frames: 180, budgetMb: 1 };
  let camera = frames(s, opts, capture);
  const send = (i, p) => camera.observe(record(s, frame(p), instant(i)));
  send(0, { ...baseline, gcode_state: 'RUNNING', layer_num: 64 });
  send(1, { gcode_state: 'PAUSE', layer_num: 65 });
  await camera.drain();
  camera = frames(s, opts, capture);
  send(3, { print_error: 42 });
  await camera.drain();
  assert.equal(shots.length, 2);
  assert.equal(shots[1].maxBytes, 524288);
  assert.deepEqual(shots[1].meta, { layer: 65, observedAt: instant(1), trigger: 'pause' });
  const { events } = s.job(shots[0].job);
  assert.equal(events.find(e => e.kind === 'frame').data.age, null);
  assert.ok(events.some(e => e.kind === 'frame-gap'));
});

test('official-format HMS and print codes stay distinct; unknown is not an invented fix', () => {
  const list = { data: { device_hms: { en: [{ ecode: '0500050000010007', intro: 'Failed. Please update.' }] },
    device_error: { en: [{ ecode: '0C00C004', intro: 'Possible spaghetti.' }] } } };
  assert.equal(lookup('HMS_0500_0500_0001_0007', list).fix, 'Please update.');
  assert.match(lookup('0c00-c004', list).fix, /Stop if unsafe/);
  assert.equal(lookup('ABCDABCD', list).cause, null);
  assert.throws(() => lookup('XYZ', list), /hex/);
});

test('after a gap, reports without an identity keep the job open but can never finish it', t => {
  const begin = () => {
    const s = fresh(t);
    record(s, frame(baseline), instant(0), 'first');
    record(s, frame({ gcode_state: 'RUNNING', subtask_id: '42', gcode_file: 'stand.3mf', total_layer_num: 267, layer_num: 1 }), instant(1), 'first');
    record(s, frame({ bed_temper: 70 }), instant(2), 'second');
    return { s, id: status(s).job };
  };
  for (const [next, expected, sameJob] of [
    [[{ layer_num: 2 }, { gcode_state: 'FINISH', subtask_id: '42' }], 'finished', true],
    [[{ gcode_file: 'stand.3mf' }, { gcode_state: 'FINISH' }], 'finished', true],
    [[{ layer_num: 2 }, { gcode_state: 'FINISH' }], 'unknown', true],
    [[{ layer_num: 2 }, { subtask_id: '43', layer_num: 3 }], 'unknown', false],
    [[{ gcode_state: 'IDLE' }], 'unknown', true],
  ]) {
    const { s, id } = begin();
    assert.ok(id);
    assert.equal(s.job(id).status, 'printing');
    next.forEach((p, i) => record(s, frame(p), instant(3 + i), 'second'));
    assert.equal(s.job(id).status, expected, JSON.stringify(next));
    assert.equal(s.job(id).ended_at, null);
    if (!sameJob) assert.notEqual(status(s).job, id);
  }
});
