import { createHash, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { readZip, readSliceFile } from '../slice-file.mjs';
import { credentials, fingerprint, fullStatus, session, tlsOptions } from './lan.mjs';
import { stateOf, compare, mergeReport } from './report.mjs';
import { atomic, controlObserver, readyState, record, status, watchPeer } from './recorder.mjs';

const nextId = () => String(randomInt(10000, 2_147_483_647));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const requireThat = (ok, why) => { if (!ok) throw Error(why); };
const blocked = 'Signed control required or unknown. Use Bambu Handy or Studio. LAN Only + Developer Mode disables cloud and Handy; no mode was changed.';

async function upload(opts, file, bytes) {
  const { Client } = await import('basic-ftp');
  const ftp = new Client(30000);
  const { accessCode } = credentials(opts);
  try {
    await ftp.connectImplicitTLS(opts.host, 990, { ...tlsOptions });
    fingerprint(ftp.ftp.socket, opts.pin);
    await ftp.login('bblp', accessCode);
    await ftp.send('TYPE I');
    await ftp.send('PBSZ 0');
    await ftp.send('PROT P');
    await ftp.uploadFrom(Readable.from([bytes]), file);
    const digest = createHash('sha256');
    await ftp.downloadTo(new Writable({ write(chunk, _, done) { digest.update(chunk); done(); } }), file);
    return digest.digest('hex');
  } catch { throw Error('FTPS upload or readback failed. Check the file on USB before retrying.'); }
  finally { ftp.close(); }
}

function unsigned(r) {
  // An empty fun and zero flag3 are *not* evidence of Developer Mode.
  return stateOf(r).signaturesRequired === false && !(Number(r.flag3) & 0x10) &&
    (Boolean(r.fun && /^[0-9a-f]+$/i.test(r.fun) && /[1-9a-f]/i.test(r.fun)) || Boolean(Number(r.flag3) & 0x10000));
}

function fresh(channel) {
  requireThat(channel.connected !== false && channel.snapshot && channel.snapshotAge >= 0 && channel.snapshotAge < 30000 &&
    !channel.report.invalidFaultData &&
    channel.snapshot.gcode_state === channel.report.gcode_state &&
    channel.snapshot.subtask_id === channel.report.subtask_id, 'Need a fresh, complete report for this operation.');
}

function readyToStart(channel) {
  fresh(channel);
  const state = stateOf(channel.report);
  requireThat(unsigned(channel.report) && unsigned(channel.snapshot), blocked);
  requireThat(readyState(channel.report) && !state.codes.length && !stateOf(channel.snapshot).codes.length,
    'Require fresh idle or finished status with no reported faults.');
  requireThat(state.camera.usbPresent && state.camera.usbAbnormal === false, 'This transfer route requires healthy USB storage.');
  return state;
}

function sliceForStart(store, opts, state) {
  const slice = store.get('SELECT * FROM slices WHERE id=?', opts.slice ?? null);
  requireThat(slice, 'Choose a stored slice.');
  const path = store.pathOf(slice.file);
  const bytes = readFileSync(path);
  requireThat(hash(bytes) === slice.file, 'Stored file hash changed.');
  const zip = readZip(path);
  const settings = JSON.parse(zip.get('Metadata/project_settings.config')());
  const { plates } = readSliceFile(path);
  requireThat(plates.length === 1 && plates[0].index === slice.settings.plate &&
    zip.has('Metadata/plate_' + plates[0].index + '.gcode'), 'Send a single sliced plate only.');
  requireThat(/^Bambu Lab P2S\b/.test(settings.printer_settings_id) &&
    state.nozzleDiameter === Number(settings.nozzle_diameter?.[0]), 'Verify P2S preset and matching nozzle.');
  requireThat(String(settings.timelapse_type) === '0', 'Re-slice in Traditional (Instant) mode. Approved bytes cannot be altered.');
  requireThat(hash(readFileSync(path)) === slice.file, 'Stored file changed during checks.');
  const title = 'lab-' + slice.file.slice(0, 12) + '-' + randomUUID().slice(0, 8);
  const subtask = nextId();
  const file = title + '.gcode.3mf';
  return { bytes, plate: plates[0], dispatch: { slice: slice.id, sha: slice.file, subtask, title, file } };
}

function mapping(state, plate, slots) {
  const requested = slots?.split(',').map(s => s.trim().toUpperCase());
  const needs = compare(state.ams, plate.filaments);
  requireThat(needs.length > 0 && requested?.length === needs.length, 'Map each used filament to a loaded tray with --map A1,A2 in slice order.');
  const result = [];
  needs.forEach(({ need, candidates }, i) => {
    const tray = candidates.find(t => t.slot === requested[i] && t.loaded && t.index < 4);
    requireThat(tray && tray.enoughEstimate !== false && tray.profileMatches !== false, 'AMS A tray is empty, mismatched or estimated insufficient. Verify materials.');
    requireThat(Number.isInteger(need.index) && need.index >= 1 && need.index <= 64, 'Unsupported filament index.');
    result[need.index - 1] = tray.index;
  });
  requireThat(new Set(result).size === needs.length && Array.from(result).every(Number.isInteger), 'Use contiguous filament indices and distinct trays.');
  return result;
}

const checkpoint = store => store.get("SELECT meta FROM printer_state WHERE id='carl'")?.meta;
const invalidators = "kind IN ('start','dispatch','start-request','start-release','disconnect','reconnect','lost','finish')";
function recent(w) {
  const age = Date.now() - Date.parse(w?.at);
  return age >= 0 && age <= 90000;
}

function idleWitness(store, marker) {
  const m = checkpoint(store);
  requireThat(!m?.pendingStart, 'An earlier start claim is still pending. Verify the printer; do not resend.');
  requireThat(marker && m?.connected && readyState(m.report) === marker.ready && m.idleWatch?.stream === marker.stream &&
    m.idleWatch.peer === marker.peer && m.idleWatch.since === marker.since && recent(m.idleWatch),
    'Need unbroken idle or finished observation by pinned continuous watch since before approval.');
  return m;
}

// A recent but dead watcher is insufficient. Require another report on the
// original watch connection after our own complete live snapshot arrived.
async function overlap(marker, read) {
  const deadline = performance.now() + 10000;
  while (read().count <= marker.count) {
    requireThat(performance.now() < deadline, 'No overlapping observation from continuous watch.');
    await delay(100);
  }
}

async function start(store, opts, channel, log, transfer, marker, claim) {
  requireThat(opts.route !== 'studio', 'Studio cannot enforce and verify unattended sends.');
  const state = readyToStart(channel);
  const { plate, bytes, dispatch } = sliceForStart(store, opts, state);
  const map = mapping(state, plate, opts.map);
  requireThat(marker?.peer === watchPeer(opts.pin) && marker.ready === readyState(channel.snapshot),
    'Need continuous idle or finished observation with the same printer pin and task.');
  await overlap(marker, () => idleWitness(store, marker).idleWatch);
  readyToStart(channel);
  const fence = atomic(store, () => {
    const go = store.consumeApproval(opts.approval ?? null, dispatch.sha);
    requireThat(go.slice === dispatch.slice, 'Approval belongs to a different slice.');
    const { idleWatch } = idleWitness(store, marker);
    requireThat(idleWatch.since < go.at && go.at <= idleWatch.at &&
      store.get('SELECT id FROM approvals WHERE id=? AND rowid>?', go.id, idleWatch.lastApproval) &&
      !store.get('SELECT id FROM events WHERE ' + invalidators + ' AND julianday(at)>=julianday(?) LIMIT 1', go.at),
      'Intervening activity or a gap invalidated this plate confirmation.');
    log('dispatch', 'Go consumed before transfer; not proof of printing.', dispatch);
    return { id: store.get('SELECT max(id) AS id FROM events').id, expires: go.expires_at };
  });
  const sha = await transfer(opts, dispatch.file, bytes);
  requireThat(sha === dispatch.sha, 'USB readback does not match approved bytes. No start requested.');
  log('uploaded', 'USB readback matched the approved file.', dispatch);
  await channel.refresh();
  const current = readyToStart(channel);
  requireThat(readyState(channel.snapshot) === marker.ready && current.nozzleDiameter === state.nozzleDiameter &&
    mapping(current, plate, opts.map).join() === map.join(), 'Printer changed during transfer.');
  const { title, file, subtask } = dispatch;
  const sequence_id = nextId();
  // Commit the claim BEFORE publishing. A lost reply or crash remains pending
  // until the recorder sees this exact task and remote filename active.
  atomic(store, () => {
    requireThat(Date.parse(fence.expires) > Date.now() &&
      !store.get('SELECT id FROM events WHERE ' + invalidators + ' AND id>? LIMIT 1', fence.id),
      'Intervening activity, expiry or gap invalidated plate clearance. No start requested.');
    const m = idleWitness(store, marker);
    const pendingStart = { ...dispatch, claim, peer: marker.peer, at: new Date().toISOString() };
    store.put('printer_state', { id: 'carl', meta: { ...m, pendingStart } });
    requireThat(log('start-request', 'Claimed one Traditional timelapse start; awaiting active status.', dispatch),
      'Could not claim the start.');
  });
  channel.publish({ print: {
    command: 'project_file', sequence_id, subtask_name: title, file, url: 'ftp://' + file,
    param: 'Metadata/plate_' + plate.index + '.gcode', task_id: subtask, subtask_id: subtask, project_id: subtask, profile_id: '0',
    bed_type: 'auto', timelapse: true, bed_leveling: true, auto_bed_leveling: 1, flow_cali: true,
    vibration_cali: false, layer_inspect: true, use_ams: true, ams_mapping: map,
    ams_mapping2: map.map(slot_id => ({ ams_id: 0, slot_id })),
  } });
  // Neither an upload, a command echo, a previous job's flag nor a queued PREPARE counts.
  let camera, requested = false;
  await channel.waitFor((r, delta) => {
    if (String(r.subtask_id) !== subtask || (r.subtask_name !== title && r.gcode_file !== file) || r.gcode_state !== 'RUNNING') return false;
    camera = stateOf(mergeReport({}, delta)).camera;
    if (camera.timelapse === null && !requested) { requested = true; channel.pushAll(); }
    return camera.timelapse !== null;
  }, 180000, sequence_id);
  requireThat(camera?.timelapse === true, 'Print started but timelapse not verified. Check Studio immediately. Do not resend.');
  return { started: true, slice: dispatch.slice, timelapse: 'Traditional', camera,
    recordingVerified: camera.recording === true && camera.resolution === '1080p' &&
      camera.usbPresent === true && camera.usbAbnormal === false,
    savedFileVerified: false };
}

function request(action, value) {
  if (action === 'light') {
    requireThat(['on', 'off'].includes(value), 'Expected light on|off.');
    return { system: { command: 'ledctrl', led_node: 'chamber_light', led_mode: value, led_on_time: 500,
      led_off_time: 500, loop_times: 0, interval_time: 0 } };
  }
  if (action === 'speed') {
    requireThat(/^[1-4]$/.test(value), 'Expected speed 1..4.');
    return { print: { command: 'print_speed', param: String(value) } };
  }
  requireThat(['pause', 'stop', 'resume'].includes(action), 'Unsupported action.');
  return { print: { command: action, param: '' } };
}

function allowAction(store, opts, r, action, snapshot) {
  if (['pause', 'stop', 'light'].includes(action)) return;
  const current = checkpoint(store);
  requireThat(current?.job && current.job === opts.job && r.subtask_id && String(r.subtask_id) !== '0' &&
    current.boundTask === String(r.subtask_id) && String(current.report.subtask_id) === current.boundTask,
    'Require --job matching the active observed subtask.');
  if (action === 'speed') return requireThat(r.gcode_state === 'RUNNING', 'Speed change requires a running job.');
  requireThat(['PAUSE', 'PAUSED'].includes(r.gcode_state), 'Require a paused job.');
  const job = store.job(opts.job);
  requireThat(job.status === 'paused' && current.pausedSince, 'No current recorded pause.');
  const since = job.started_at && job.started_at < job.created_at ? job.started_at : job.created_at;
  const reports = [...job.events, ...store.all(
    'SELECT * FROM events WHERE job IS NULL AND (julianday(at)>=julianday(?) OR id>=?)',
    since, job.events.find(e => e.kind === 'pause')?.id ?? 0)];
  // Do not try to prove arbitrary operator prose safe with a vocabulary of damage terms.
  const damage = data => data?.damage || data?.defect || data?.collision || data?.impact || data?.looseCover;
  const blockedByReport = damage(job.meta) || job.story?.trim() || job.outcome?.trim() || reports.some(e =>
    /damage|defect|collision|impact|cover|note/i.test(e.kind) || damage(e.data) ||
    !['printer','operator','calculated'].includes(e.source));
  requireThat(!blockedByReport, 'Manual report or possible physical damage recorded. Do not resume. Stop and inspect safely.');
  const pauses = reports.filter(e => e.kind === 'pause');
  requireThat(pauses.length === 1 && pauses[0].job === opts.job && !reports.some(e => e.kind === 'resume'),
    'Repeated or ambiguous pause. Do not resume.');
  requireThat(!stateOf(r).codes.length && !stateOf(snapshot).codes.length &&
    !reports.some(e => e.severity === 'error' || ['problem','fault','hms','print_error'].includes(e.kind)),
    'Printer fault recorded. Do not resume.');
  requireThat(job.meta.partial === false && job.meta.gap === false && current.connected &&
    current.jobWatch?.count > 0 && recent(current.jobWatch) &&
    (!opts.pin || current.jobWatch.peer === watchPeer(opts.pin)),
    'Require uninterrupted pinned watch coverage from the start of this job. Unknown history or gap; do not resume.');
  return { pause: pauses[0].id, subtask: current.boundTask, slice: job.slice,
    sha: job.slice ? store.get('SELECT file FROM slices WHERE id=?', job.slice)?.file : null };
}

const wordsRequired = words => requireThat(typeof words === 'string' && words.trim(), "Quote the owner's own words for this action.");
const panelOnly = 'Remote AMS retry is not supported. Inspect the printer and use its panel.';

// The append-only event ledger can also authorize a verified cloud job without a local
// slice. Bind to this exact task, pause and operation; never reuse a start/plate approval.
export function approveContinuation(store, { job, action, words }) {
  requireThat(action === 'resume', action === 'ams' ? panelOnly : 'Choose resume.');
  wordsRequired(words);
  return atomic(store, () => {
    const current = checkpoint(store);
    requireThat(current && !status(store).stale, 'Need a fresh recorded pause.');
    const target = allowAction(store, { job }, current.report, action, current.report);
    const approval = randomUUID(), expiresAt = new Date(Date.now() + 5 * 60000).toISOString();
    requireThat(!store.get('SELECT id FROM events WHERE key=?', 'continue:' + target.pause), 'Already requested for this pause; verify at the printer.');
    store.event({ job, source: 'operator', kind: 'continuation-approval', key: 'approval:' + approval,
      message: 'Owner authorized ' + action, data: { ...target, action, words, expiresAt } });
    return { approval, action, job, expiresAt };
  });
}

function claimAction(store, opts, r, action, snapshot) {
  atomic(store, () => {
    const target = allowAction(store, opts, r, action, snapshot);
    if (!target) return;
    const go = store.get("SELECT job,data,at FROM events WHERE source='operator' AND kind='continuation-approval' AND key=?", 'approval:' + opts.approval);
    const now = Date.now();
    requireThat(go && go.job === opts.job && go.data.action === action && Date.parse(go.at) <= now &&
      Date.parse(go.at) > now - 5 * 60000 && Date.parse(go.data.expiresAt) > now &&
      Object.entries(target).every(([k,v]) => go.data[k] === v),
      'Need a fresh approval for this job, pause and action.');
    wordsRequired(go.data.words);
    requireThat(store.event({ job: opts.job, source: 'operator', kind: 'continuation-request', key: 'continue:' + target.pause,
      message: 'Approval consumed before requesting ' + action, data: { approval: opts.approval, action } }),
      'Continuation approval already used for this pause; verify at the printer.');
  });
}

// Only reconcile a known claim, never a generic "last send". This is a local
// state transition, not a printer command. The old go stays spent.
function requireClaim(m, opts) {
  const pending = m?.pendingStart;
  requireThat(opts.claim && pending?.claim === opts.claim && pending.peer === watchPeer(opts.pin),
    'Require the current pending claim and its original printer pin.');
  return pending;
}

function releaseStart(store, opts, channel) {
  return atomic(store, () => {
    fresh(channel);
    const m = checkpoint(store), pending = requireClaim(m, opts);
    // The sender waits 180 s for a reply. "Not visible yet" proves nothing before that wait is over.
    requireThat(Date.now() - Date.parse(pending.at) >= 240000,
      'The printer may still act on this start. Wait four minutes after the send, then check again.');
    const unrelated = r => readyState(r) && /^(0|[1-9]\d*)$/.test(String(r.subtask_id)) &&
      String(r.subtask_id) !== pending.subtask && String(r.task_id) !== pending.subtask && r.subtask_name !== pending.title &&
      r.gcode_file?.split?.(/[\\/]/).at(-1) !== pending.file;
    requireThat(!m.job && !status(store).stale && unrelated(channel.snapshot) && unrelated(channel.report) &&
      m.report.gcode_state === channel.report.gcode_state && m.report.subtask_id === channel.report.subtask_id,
      'Need fresh idle or finished status with a different or explicitly empty task. Do not resend.');
    requireThat(store.event({ kind: 'start-release', key: 'release:' + opts.claim, source: 'operator',
      message: 'Owner released a pending start; nothing resent.',
      data: { claim: opts.claim, words: opts.words, slice: pending.slice, state: channel.report.gcode_state } }),
      'Claim already released.');
    store.put('printer_state', { id: 'carl', meta: { ...m, pendingStart: null, idleWatch: null } });
    return { released: opts.claim, resent: false };
  });
}

export async function control(store, action, opts, { connect = session, transfer = upload, studio } = {}) {
  const attempt = randomUUID();
  const log = (kind, message, data = {}, severity = 'info') => store.event({ kind, message, source: 'operator',
    job: status(store).job, severity, data: { action, attempt, ...data } });
  const release = action === 'release-start';
  log('control-request', 'Operator requested ' + action, action === 'stop' || release ? { words: opts.words } : {});
  try {
    requireThat(action !== 'ams', panelOnly);
    if (action === 'stop' || release) wordsRequired(opts.words);
    requireThat(opts.pin, 'Pin the printer fingerprint for control. Use watch --once first on a trusted LAN.');
    if (release) requireClaim(checkpoint(store), opts);
    requireThat(release || ['pause', 'stop'].includes(action) || opts.confirmReady === true,
      'Require explicit authorization and --confirm-ready after checking physical readiness.');
    requireThat(!opts.route || ['lan', 'studio'].includes(opts.route), 'Choose lan or studio.');
    const requireFull = !['pause', 'stop'].includes(action);
    const sending = ['send','start'].includes(action);
    let marker;
    const onReport = frame => {
      if ((sending || action === 'resume') && marker === undefined && fullStatus(frame.print))
        marker = checkpoint(store)?.[sending ? 'idleWatch' : 'jobWatch'] ?? null;
      record(store, frame, undefined, controlObserver);
    };
    const result = await connect({ ...opts, requireFull, onReport }, async channel => {
      if (requireFull) fresh(channel);
      if (release) return releaseStart(store, opts, channel);
      if (sending) return start(store, opts, channel, log, transfer, marker, attempt);
      if (action === 'resume') {
        if (opts.route !== 'studio') requireThat(unsigned(channel.report) && unsigned(channel.snapshot), blocked);
        allowAction(store, opts, channel.report, action, channel.snapshot);
        requireThat(opts.approval, 'Require a fresh resume approval.');
        await overlap(marker, () => {
          const current = checkpoint(store);
          requireThat(marker && current?.job === opts.job && current.jobWatch?.stream === marker.stream &&
            current.jobWatch.peer === marker.peer && recent(current.jobWatch), 'Lost continuous watch during resume.');
          return current.jobWatch;
        });
        fresh(channel);
      }
      const r = channel.report;
      const packet = request(action, opts.value);
      const sequence = nextId();
      if (opts.route === 'studio') {
        const invoke = studio ?? (await import('./studio.mjs')).studio;
        claimAction(store, opts, r, action, channel.snapshot);
        await invoke(action, { job: r.subtask_id, title: r.subtask_name, printer: 'Carl', value: opts.value });
      } else {
        requireThat(unsigned(r) && (!requireFull || unsigned(channel.snapshot)), blocked);
        claimAction(store, opts, r, action, channel.snapshot);
        (packet.print ?? packet.system).sequence_id = sequence;
        channel.publish(packet);
      }
      const observed = await channel.waitFor((report, delta, s) => {
        if (r.subtask_id && report.subtask_id !== r.subtask_id && !(action === 'stop' && s.state === 'IDLE')) return false;
        switch (action) {
          case 'pause': return ['PAUSE','PAUSED'].includes(delta.gcode_state);
          case 'stop': return ['IDLE','FAILED','CANCELLED','CANCELED'].includes(delta.gcode_state);
          case 'light': return delta.lights_report && s.light === (opts.value === 'on');
          case 'speed': return +delta.spd_lvl === +opts.value;
          default: return delta.gcode_state === 'RUNNING';
        }
      }, 30000, sequence);
      return { action, observed };
    });
    log('control-observed', 'Requested state observed in printer report.', result);
    return result;
  } catch (error) {
    log('control-unconfirmed', 'Not confirmed. Check printer status before further action.', {}, 'warning');
    throw error;
  }
}
