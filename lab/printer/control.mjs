import { createHash, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';
import { readZip, readSliceFile } from '../slice-file.mjs';
import { credentials, fingerprint, session, tlsOptions } from './lan.mjs';
import { stateOf, compare, mergeReport } from './report.mjs';
import { atomic, record, status } from './recorder.mjs';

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
  requireThat(channel.snapshot && channel.snapshotAge < 30000 &&
    !channel.report.invalidFaultData &&
    channel.snapshot.gcode_state === channel.report.gcode_state &&
    channel.snapshot.subtask_id === channel.report.subtask_id, 'Need a fresh, complete report for this operation.');
}

function readyToStart(channel) {
  fresh(channel);
  const state = stateOf(channel.report);
  requireThat(unsigned(channel.report) && unsigned(channel.snapshot), blocked);
  requireThat(['IDLE', 'FINISH'].includes(state.state) && !state.codes.length && !stateOf(channel.snapshot).codes.length,
    'Require fresh idle/finished status with no reported problems.');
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

async function start(store, opts, channel, log, transfer) {
  requireThat(opts.route !== 'studio', 'Studio cannot enforce and verify unattended sends.');
  const state = readyToStart(channel);
  const { plate, bytes, dispatch } = sliceForStart(store, opts, state);
  const map = mapping(state, plate, opts.map);
  const fence = atomic(store, () => {
    const go = store.consumeApproval(opts.approval ?? null, dispatch.sha);
    requireThat(go.slice === dispatch.slice, 'Approval belongs to a different slice.');
    requireThat(!store.get("SELECT id FROM events WHERE kind IN ('dispatch','start') AND at>=? LIMIT 1", go.at),
      'Another dispatch or print invalidated this plate confirmation.');
    log('dispatch', 'Go consumed before transfer; not proof of printing.', dispatch);
    return store.get('SELECT max(id) AS id FROM events').id;
  });
  const sha = await transfer(opts, dispatch.file, bytes);
  requireThat(sha === dispatch.sha, 'USB readback does not match approved bytes. No start requested.');
  log('uploaded', 'USB readback matched the approved file.', dispatch);
  await channel.refresh();
  const current = readyToStart(channel);
  requireThat(!store.get("SELECT id FROM events WHERE kind IN ('start','dispatch','disconnect','reconnect') AND id>? LIMIT 1", fence),
    'Intervening activity or gap invalidated plate clearance. No start requested.');
  requireThat(current.nozzleDiameter === state.nozzleDiameter &&
    mapping(current, plate, opts.map).join() === map.join(), 'Printer changed during transfer.');
  const { title, file, subtask } = dispatch;
  const sequence_id = nextId();
  channel.publish({ print: {
    command: 'project_file', sequence_id, subtask_name: title, file, url: 'ftp://' + file,
    param: 'Metadata/plate_' + plate.index + '.gcode', task_id: subtask, subtask_id: subtask, project_id: subtask, profile_id: '0',
    bed_type: 'auto', timelapse: true, bed_leveling: true, auto_bed_leveling: 1, flow_cali: true,
    vibration_cali: false, layer_inspect: true, use_ams: true, ams_mapping: map,
    ams_mapping2: map.map(slot_id => ({ ams_id: 0, slot_id })),
  } });
  log('start-request', 'Requested Traditional timelapse. Awaiting active status.', dispatch);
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
  if (action === 'ams') {
    requireThat(value === 'retry', 'Only AMS retry is exposed. No arbitrary motion or heater commands.');
    return { print: { command: 'ams_control', param: 'resume' } };
  }
  requireThat(['pause', 'stop', 'resume'].includes(action), 'Unsupported action.');
  return { print: { command: action, param: '' } };
}

function allowAction(store, opts, r, action, snapshot) {
  if (['pause', 'stop', 'light'].includes(action)) return;
  const current = store.get("SELECT meta FROM printer_state WHERE id='carl'")?.meta;
  requireThat(current?.job && current.job === opts.job && r.subtask_id && String(r.subtask_id) !== '0' &&
    current.boundTask === String(r.subtask_id) && String(current.report.subtask_id) === current.boundTask,
    'Require --job matching the active observed subtask.');
  if (action === 'speed') return requireThat(r.gcode_state === 'RUNNING', 'Speed change requires a running job.');
  requireThat(['PAUSE', 'PAUSED'].includes(r.gcode_state), 'Require a paused job.');
  const job = store.job(opts.job);
  // Do not try to prove arbitrary operator prose safe with a vocabulary of damage terms.
  const blockedByReport = job.meta.damage || job.story?.trim() || job.outcome?.trim() || job.events.some(e =>
    ['damage', 'defect', 'collision'].includes(e.kind) || e.data?.damage ||
    ['user', 'thread notes'].includes(e.source) || (e.kind === 'problem' && e.source !== 'printer'));
  requireThat(!blockedByReport, 'Manual report or possible physical damage recorded. Do not resume. Stop and inspect safely.');
  const faults = [...stateOf(r).codes, ...stateOf(snapshot).codes];
  requireThat(!faults.length || action === 'ams' && faults.every(c => c.startsWith('07')),
    'Unresolved printer fault. Check the printer before further action.');
}

export async function control(store, action, opts, { connect = session, transfer = upload, studio } = {}) {
  const attempt = randomUUID();
  const log = (kind, message, data = {}, severity = 'info') => store.event({ kind, message, source: 'operator',
    job: status(store).job, severity, data: { action, attempt, ...data } });
  log('control-request', 'Operator requested ' + action);
  try {
    requireThat(opts.pin, 'Pin the printer fingerprint for control. Use watch --once first on a trusted LAN.');
    requireThat(['pause', 'stop'].includes(action) || opts.confirmReady === true,
      'Require explicit authorization and --confirm-ready after checking physical readiness.');
    requireThat(!opts.route || ['lan', 'studio'].includes(opts.route), 'Choose lan or studio.');
    const requireFull = !['pause', 'stop'].includes(action);
    const result = await connect({ ...opts, requireFull, onReport: frame => record(store, frame, undefined, attempt) }, async channel => {
      if (requireFull) fresh(channel);
      if (['send', 'start'].includes(action)) return start(store, opts, channel, log, transfer);
      const r = channel.report;
      const packet = request(action, opts.value);
      allowAction(store, opts, r, action, channel.snapshot);
      const sequence = nextId();
      if (opts.route === 'studio') {
        const invoke = studio ?? (await import('./studio.mjs')).studio;
        await invoke(action, { job: r.subtask_id, title: r.subtask_name, printer: 'Carl', value: opts.value });
      } else {
        requireThat(unsigned(r) && (!requireFull || unsigned(channel.snapshot)), blocked);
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
