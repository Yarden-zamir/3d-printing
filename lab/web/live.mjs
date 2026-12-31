// What the printer says now. lab/printer writes LAB_HOME/live/state.json (whole file, by rename) and
// LAB_HOME/live/camera.jpg. This page only reads them. An old report is never shown as the present.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { problem } from './caution.mjs';
import { optional } from './data.mjs';

export const FRESH_S = 45;
export function readLive(home, now = Date.now()) {
  const path = join(home, 'live', 'state.json');
  let s;
  try { s = JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { return { link: 'never', reason: e.code === 'ENOENT' ? null : `The last report cannot be read: ${e.message}` }; }
  return judge(s, now, () => { try { return new Date(statSync(join(home, 'live', 'camera.jpg')).mtimeMs).toISOString(); } catch { return null; } });
}
export function judge(s, now, cameraAt = () => null) {
  const at = Date.parse(s.at);
  if (!Number.isFinite(at)) return { link: 'never', reason: 'The last report has no time, so nobody can say how old it is.' };
  const age = Math.round((now - at) / 1000);
  const link = age < -30 ? 'stale' : s.connected === false ? 'disconnected' : age > FRESH_S ? 'stale' : 'live';
  return { ...s, problems: Array.isArray(s.problems) ? s.problems.map(problem) : [], link, age_s: age, reason: age < -30 ? 'The clock of the report runs ahead of this PC.' : (s.error ?? null), camera_at: cameraAt() ?? s.camera_at ?? null };
}

// A made-up printer for work on the page. Only `--simulate <scene>` starts it, and nothing of it enters the store.
export const SCENES = ['printing', 'paused', 'idle', 'stale', 'disconnected', 'never'];
export function simulate(scene) {
  const born = Date.now();
  return () => {
    const now = Date.now();
    if (scene === 'never') return { link: 'never', reason: null, simulated: true };
    if (scene === 'idle') return { ...judge({ at: new Date(now).toISOString(), printer: 'Carl', state: 'idle', temps: { nozzle: [27, 0], bed: [26, 0], chamber: [25, null] }, trays: TRAYS, problems: [] }, now), simulated: true };
    const run = scene === 'printing' ? (now - born) / 1000 : 0, percent = Math.min(99, 61 + run / 60), layer = Math.min(186, 104 + Math.floor(run / 40));
    const s = {
      at: new Date(scene === 'stale' ? born - 11 * 60e3 : scene === 'disconnected' ? born - 95e3 : now).toISOString(), connected: scene !== 'disconnected', error: scene === 'disconnected' ? 'The printer does not answer on the local network.' : null,
      printer: 'Carl', state: scene === 'paused' ? 'paused' : 'printing', title: 'Axolotl G · Poppy', job: 'job-2026-12-31-poppy', layer, layers: 186, percent: Math.floor(percent), remaining_s: Math.max(60, 3360 - run),
      started_at: new Date(born - 82 * 60e3).toISOString(), stage: scene === 'paused' ? 'Paused by the camera check' : 'Inner wall',
      temps: { nozzle: [scene === 'paused' ? 170 : 254 + Math.round(Math.sin(now / 9e3)), 255], bed: [75, 75], chamber: [38, null] }, trays: TRAYS,
      problems: scene === 'paused' ? [{ severity: 'warning', code: '0300-8003', message: 'The camera suspects loose plastic on the plate.', action: 'If strands hang in the air or a part is loose, stop the print on the printer.', at: new Date(born - 4 * 60e3).toISOString() }] : [],
    };
    return { ...judge(s, now), simulated: true };
  };
}
const TRAYS = [
  { slot: 'A1', material: 'PETG', color: 'Black', hex: '#222425', remaining: null, active: true }, { slot: 'A2', material: 'PLA', color: 'Blue', hex: '#0A2989', remaining: 41, active: false },
  { slot: 'A3', material: 'TPU for AMS', color: 'Red', hex: '#C12E1F', remaining: null, active: false }, { slot: 'A4', material: null, color: null, hex: null, remaining: null, active: false },
];

// The state of lab/printer, in the words of this page. A field that the printer did not send stays null.
const STATES = { RUNNING: 'printing', PAUSE: 'paused', PAUSED: 'paused', PREPARE: 'preparing', SLICING: 'preparing', FINISH: 'finished', FAILED: 'failed', CANCELLED: 'cancelled', IDLE: 'idle' };
export function fromPrinter(s, { problems = [], startedAt = null, cameraAt = null } = {}) {
  if (!s || typeof s !== 'object') return { link: 'never', reason: 'The printer module answered in a form that this page does not know.' };
  if (!s.observedAt) return { link: 'never', reason: null };
  const age = Math.max(0, Math.round(s.ageSeconds ?? 0)), t = s.temperatures ?? {}, units = s.ams?.units ?? [];
  return {
    printer: s.printer ?? 'Carl', link: !s.stale ? 'live' : age <= 90 ? 'disconnected' : 'stale', at: s.observedAt, age_s: age, reason: null, camera_at: cameraAt,
    state: STATES[s.state] ?? (s.state ? String(s.state).toLowerCase() : null), title: s.title ?? null, job: s.job ?? null, layer: s.layer ?? null, layers: s.layers ?? null, percent: s.percent ?? null,
    remaining_s: s.remainingMinutes == null ? null : s.remainingMinutes * 60, started_at: startedAt, stage: null, paused_since: s.pausedSince ?? null, nozzle: s.nozzleDiameter ?? null, recording: s.camera ?? null,
    temps: { nozzle: [t.nozzle ?? null, t.nozzleTarget ?? null], bed: [t.bed ?? null, t.bedTarget ?? null], chamber: [t.chamber ?? null, null] },
    trays: units.flatMap(u => (u.trays ?? []).map(x => ({ slot: x.slot, material: x.material, color: null, hex: x.hex, remaining: x.remainingPercent ?? null, active: s.ams.current === x.index }))),
    units: units.map(u => ({ id: u.id, humidity: u.humidityPercent ?? null, humidity_index: u.humidityIndex ?? null, temperature: u.temperature ?? null, drying_min: u.dryingMinutes ?? null })), problems: problems.map(problem),
  };
}

// The live state of this store: from lab/printer, or from the file that it leaves.
export async function liveOf(store) {
  const printer = await optional('printer/index.mjs');
  // Codes that the printer reports now, each with its explanation from the official list. The lookup is cached and may fail.
  const meanings = new Map();
  const meaning = code => { if (!meanings.has(code)) { meanings.set(code, null); Promise.resolve(printer.explain?.(store, code)).then(m => meanings.set(code, m ?? {}), () => meanings.set(code, {})); } return meanings.get(code) ?? {}; };
  const heard = () => {
    const s = printer.status(store), job = s?.job && store.get('SELECT * FROM jobs WHERE id=?', s.job), shot = store.get("SELECT id,sha,at FROM files WHERE role='photo' AND name LIKE 'live-%' ORDER BY at DESC,id DESC LIMIT 1");
    const known = store.all("SELECT code,message,at,data FROM events WHERE kind='problem' AND code IS NOT NULL ORDER BY julianday(at) DESC,id DESC LIMIT 60");
    const problems = (Array.isArray(s?.codes) ? s.codes : []).map(code => { const m = meaning(code), e = known.find(e => e.code === code); return { severity: 'warning', code, message: m.cause ?? e?.message ?? `The printer reports ${code}`, action: m.fix ?? null, action_from: m.guidance ?? null, at: e?.at ?? null }; });
    return { ...fromPrinter(s, { problems, startedAt: job?.started_at ?? null, cameraAt: shot?.at ?? null }), camera_file: shot ? { id: shot.id, sha: shot.sha } : null };
  };
  return () => {
    if (typeof printer?.status === 'function') { try { return heard(); } catch (e) { return { link: 'never', reason: `The printer module failed: ${e.message}` }; } }
    return readLive(store.home);
  };
}
