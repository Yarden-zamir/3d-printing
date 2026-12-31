import { createHash } from 'node:crypto';
import { mergeReport, stateOf, compare, number } from './report.mjs';
import { spaghettiAlert } from './explain.mjs';

const active = { PREPARE: 'preparing', RUNNING: 'printing', PAUSE: 'paused', PAUSED: 'paused' };
const terminal = { FINISH: 'finished', FAILED: 'failed', CANCELLED: 'cancelled', CANCELED: 'cancelled' };
const seconds = (from, to) => Math.max(0, Date.parse(to) - Date.parse(from)) / 1000;
const changed = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
const task = r => r?.subtask_id && String(r.subtask_id) !== '0' ? String(r.subtask_id) : null;
const load = store => store.get("SELECT meta FROM printer_state WHERE id='carl'")?.meta ?? {};
const save = (store, meta) => store.put('printer_state', { id: 'carl', meta });
const digest = s => createHash('sha256').update(s).digest('hex').slice(0, 20);
export const watchPeer = pin => digest(pin.replaceAll(':', '').toUpperCase());
const source = 'printer';

export function atomic(store, work) {
  store.db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    store.db.exec('COMMIT');
    return result;
  } catch (error) {
    store.db.exec('ROLLBACK');
    throw error;
  }
}

export function status(store, now = Date.now()) {
  const m = load(store);
  const ageSeconds = m.at ? seconds(m.at, now instanceof Date ? now.toISOString() : new Date(now).toISOString()) : null;
  const stale = !m.connected || ageSeconds == null || ageSeconds > 90;
  return { printer: 'Carl', provenance: source, observedAt: m.at ?? null, ageSeconds, stale,
    connected: !stale, job: m.job ?? null, pausedSince: m.pausedSince ?? null,
    pendingStart: m.pendingStart ? { slice: m.pendingStart.slice, at: m.pendingStart.at } : null,
    observedPauseSeconds: m.pausedSince ? m.interval : null,
    ...stateOf(m.report) };
}
export const history = store => store.all('SELECT * FROM jobs ORDER BY julianday(coalesce(started_at, ended_at, created_at)) DESC');
export const problems = (store, { job } = {}) => store.all(
  "SELECT * FROM events WHERE (severity!='info' OR kind IN ('problem','defect','pause'))" +
  (job ? ' AND job=?' : '') + ' ORDER BY julianday(at) DESC,id DESC', ...(job ? [job] : []));
export function materials(store, { slice } = {}) {
  const { ams, observedAt, stale } = status(store);
  const row = slice && store.get('SELECT filaments FROM slices WHERE id=?', slice);
  if (slice && !row) throw Error('Unknown slice.');
  return { observedAt, stale, ...ams, comparison: row ? compare(ams, row.filaments) : null,
    provenance: { needs: 'slicer estimate', trays: source, estimatedGrams: 'calculated from reported percentage and nominal spool weight, not weighed' } };
}

function match(store, report, state) {
  const name = report.gcode_file?.split?.(/[\\/]/).at(-1);
  // A dispatch ties the unique remote file and subtask to the exact approved bytes.
  if (task(report)) {
    const sent = store.get("SELECT data FROM events WHERE kind='dispatch' AND json_extract(data,'$.subtask')=? ORDER BY id DESC LIMIT 1", task(report));
    if (sent && (name === sent.data.file || state.title === sent.data.title)) {
      const slice = store.get('SELECT * FROM slices WHERE id=? AND file=?', sent.data.slice, sent.data.sha);
      if (slice) return { slice, method: 'approved dispatch, unique task and filename' };
    }
  }
  if (!name || !state.layers) return null;
  const rows = store.all("SELECT s.id FROM slices s JOIN files f ON f.subject=s.id AND f.role='gcode' AND f.sha=s.file WHERE f.name=? AND s.layers=?", name, state.layers);
  return rows.length === 1 ? { candidate: { id: rows[0].id, method: 'calculated: filename and layer count only; bytes unverified' } } : null;
}

export function disconnected(store, at = new Date().toISOString(), message = 'Status stream disconnected') {
  atomic(store, () => {
    const m = load(store);
    if (!m.connected || at < m.at) return;
    store.event({ job: m.job, at, source, kind: 'disconnect', message, severity: 'warning', key: 'carl:offline:' + at });
    save(store, { ...m, connected: false, gap: true, idleWatch: null, lastEdge: at });
  });
}

// A checkpoint, its events and the job are one transaction. Retry with the original
// observation timestamp. A command ACK, orphan terminal state or stale replay never opens a job.
export function record(store, frame, at = new Date().toISOString(), stream = null, watchPin = null) {
  const p = frame?.print;
  if (p?.command !== 'push_status') return false;
  at = new Date(at).toISOString();
  return atomic(store, () => {
    const m = load(store);
    if (at < (m.lastEdge ?? m.at)) return false;
    const previous = stateOf(m.report);
    let report = mergeReport(m.report, p);
    if (!watchPin && at === m.at && !changed(m.report, report)) return false;
    // Two one-shot queries are not proof that we observed the interval between them.
    // Conservatively mark an active job incomplete when observers change, even if they overlap.
    const lost = m.at && (!m.connected || seconds(m.at, at) > 90 || m.job && m.stream !== stream);
    // Only a pinned continuous watch can witness idle. A control connection or
    // one-shot query can invalidate that history but can never create or extend it.
    if (lost || report.gcode_state !== 'IDLE' || (m.idleWatch && seconds(m.idleWatch.at, at) > 90)) m.idleWatch = null;
    if (watchPin && stream) {
      const peer = watchPeer(watchPin);
      if (m.idleWatch?.stream !== stream || m.idleWatch.peer !== peer) m.idleWatch = null;
      if (!m.idleWatch && p.gcode_state === 'IDLE') m.idleWatch = { stream, peer, since: at, count: 0 };
      if (m.idleWatch) { m.idleWatch.at = at; m.idleWatch.count++; }
    }
    let job = m.job && store.get('SELECT * FROM jobs WHERE id=?', m.job);
    const events = [];
    const emit = (kind, message, data = {}, severity = 'info', code = null) => {
      const id = job?.id ?? null;
      // Coalesced MQTT frames can pause, resume and pause again in one millisecond.
      const key = ['carl', id, at, kind, code ?? data.occurrence].join(':');
      const e = { job: id, at, kind, message, data, source, severity, code, key };
      if (store.event(e)) events.push(e);
    };
    if (lost) {
      if (job) m.gap = true;
      emit('reconnect', 'Report after a gap; intervening changes are unknown.', { lastReport: m.at }, 'warning');
    }
    const running = Object.hasOwn(active, report.gcode_state);
    const ended = Object.hasOwn(terminal, report.gcode_state);
    // A temporary zero subtask ID must not transfer an old job's permission to its successor.
    // A panel print can have subtask 0 and be further along than the previous task.
    // Compare against the last known identity even when the first deltas omit or clear it.
    const file = m.boundFile || m.report?.gcode_file;
    const layers = m.boundLayers ?? previous.layers;
    const switched = (m.boundTask && task(p) && m.boundTask !== task(p)) ||
      (m.gap && file && report.gcode_file && file !== report.gcode_file) ||
      (m.gap && layers && number(p.total_layer_num, 1) && layers !== +p.total_layer_num);
    const restarted = lost && running && number(p.layer_num) != null && previous.layer > +p.layer_num + 1 &&
      number(p.mc_percent) != null && previous.percent > +p.mc_percent;
    if (job && (switched || restarted || report.gcode_state === 'IDLE')) {
      emit('lost', 'No matching terminal report; outcome and end time unknown.', {}, 'warning');
      store.put('jobs', { id: job.id, status: 'unknown', paused_s: null, meta: { ...job.meta, gap: true } });
      job = null;
    }
    const opening = running && !job;
    if (opening) {
      report = mergeReport(m.report, p, true);
      m.gap = false;
      m.pausedSince = null;
      m.paused = 0;
      m.pauseCount = 0;
      m.boundTask = null;
      m.boundFile = null;
      m.boundLayers = null;
      m.lastSample = null;
      const id = 'job-carl-' + digest(at + ':' + task(report));
      // Never claim that a mid-print first observation was the start.
      const epoch = number(report.gcode_start_time, 1_500_000_000, Date.parse(at) / 1000);
      const started = epoch && (!m.at || epoch * 1000 >= Date.parse(m.at) - 60000) ? new Date(epoch * 1000).toISOString() : null;
      const observedStart = !lost && previous.state === 'IDLE' && number(report.layer_num, 0, 1) != null;
      m.partial = !observedStart;
      job = store.put('jobs', { id, printer: 'Carl', created_at: at,
        external: 'carl:' + id, title: 'Untitled print', status: active[report.gcode_state],
        started_at: started ?? (observedStart ? at : null), meta: { firstSeen: at },
        provenance: { status: source, started_at: started ? source : observedStart ? 'calculated: first active report after idle' : null } });
    }

    const s = stateOf(report);
    const context = { layer: s.layer, percent: s.percent, temperatures: s.temperatures };
    if (opening) emit('start', 'First active report', context);
    for (const c of s.codes) if (opening || !previous.codes.includes(c))
      emit('problem', (c.length === 16 ? 'HMS ' : 'Print error ') + c +
        (spaghettiAlert(c) ? ': possible spaghetti detected' : ''), context, 'error', c);
    for (const c of previous.codes) if (!opening && !s.codes.includes(c)) emit('cleared', 'Code no longer reported', context, 'info', c);
    if (job && (running || ended)) {
      if (running && m.pendingStart && task(report) === m.pendingStart.subtask &&
          (report.subtask_name === m.pendingStart.title || report.gcode_file === m.pendingStart.file))
        m.pendingStart = null;
      m.boundTask ??= task(report);
      m.boundFile ||= report.gcode_file;
      m.boundLayers ??= s.layers;
      const next = ended ? (s.codes.includes('0300400C') ? 'cancelled' : terminal[s.state]) : active[s.state];
      if (m.pausedSince && !lost) m.interval += seconds(m.at, at);
      if (next === 'paused' && !m.pausedSince) {
        m.pausedSince = at;
        m.interval = 0;
        m.pauseCount = (m.pauseCount ?? 0) + 1;
        emit('pause', 'Printer paused', { ...context, occurrence: m.pauseCount }, 'warning');
      } else if (m.pausedSince && next !== 'paused') {
        m.paused += m.interval;
        emit(ended ? 'pause-end' : 'resume', ended ? 'Job ended while paused' : 'Printer resumed',
          { ...context, observedSeconds: m.interval, uncertain: m.gap || m.partial });
        m.pausedSince = null;
      }
      if (s.layer != null && (opening || s.layer !== previous.layer)) emit('layer', 'Layer ' + s.layer, context);
      if (opening || changed(s.ams, previous.ams)) emit('ams', 'Material state', { layer: s.layer, ams: s.ams });
      if (opening || changed(s.camera, previous.camera)) emit('camera', 'Recording state, not file confirmation', { layer: s.layer, ...s.camera });
      if (!m.lastSample || seconds(m.lastSample, at) >= 60 || ended ||
          s.temperatures.bedTarget !== previous.temperatures.bedTarget || s.temperatures.nozzleTarget !== previous.temperatures.nozzleTarget) {
        emit('temperature', 'Reported temperatures', context);
        m.lastSample = at;
      }
      const matchInfo = !job.slice && match(store, report, s);
      const slice = matchInfo?.slice;
      const provenance = { ...job.provenance, layer: source, percent: source, paused_s: m.gap || m.partial ? null : 'calculated: observed intervals' };
      if (slice) Object.assign(provenance, { slice: matchInfo.method, estimated_s: 'slicer estimate', filaments: 'slicer estimate' });
      if (ended) {
        emit('finish', 'Printer reported ' + s.state, context, next === 'finished' ? 'info' : 'error');
        if (s.camera.timelapse !== true || s.camera.recording !== true)
          emit('recording-check', 'Verify saved footage on both storage volumes; recording indicators alone do not confirm a saved file.', s.camera, 'warning');
        provenance.ended_at = m.gap ? 'unknown: first terminal report after a gap is only an upper bound' : 'calculated: first terminal report';
        provenance.actual_s = job.started_at && !m.gap ? 'calculated: wall time including pauses' : null;
      }
      store.put('jobs', { id: job.id, status: next, title: m.gap ? job.title : s.title ?? job.title,
        slice: slice?.id, version: slice?.version, estimated_s: slice?.seconds, filaments: slice?.filaments,
        layer: s.layer, layers: s.layers, percent: s.percent,
        paused_s: m.gap || m.partial ? null : m.paused + (m.pausedSince ? m.interval : 0),
        ended_at: ended && !m.gap ? at : null, actual_s: ended && job.started_at && !m.gap ? seconds(job.started_at, at) : null,
        meta: { ...job.meta, sliceCandidate: matchInfo?.candidate ?? null,
          endedAtUpperBound: ended && m.gap ? at : null,
          observedPausedSeconds: m.paused + (m.pausedSince ? m.interval : 0), lastReport: at, camera: s.camera, gap: m.gap, partial: m.partial },
        provenance });
      if (ended) job = null;
    }
    save(store, { ...m, stream, connected: true, at, lastEdge: at, report, job: job?.id ?? null,
      boundTask: job ? m.boundTask : null, pausedSince: job ? m.pausedSince : null });
    return events;
  });
}
