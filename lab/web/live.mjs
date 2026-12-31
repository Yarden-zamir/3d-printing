// What the printer says now. lab/printer writes LAB_HOME/live/state.json (whole file, by rename) and
// LAB_HOME/live/camera.jpg. This page only reads them. An old report is never shown as the present.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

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
  return { ...s, link, age_s: age, reason: age < -30 ? 'The clock of the report runs ahead of this PC.' : (s.error ?? null), camera_at: cameraAt() ?? s.camera_at ?? null };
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
      problems: scene === 'paused' ? [{ severity: 'warning', code: '0300-8003', message: 'The camera suspects loose plastic on the plate.', action: 'Look at the print first. If the part is firm and clean, resume on the printer. If strands hang in the air, stop.', at: new Date(born - 4 * 60e3).toISOString() }] : [],
    };
    return { ...judge(s, now), simulated: true };
  };
}
const TRAYS = [
  { slot: 'A1', material: 'PETG', color: 'Black', hex: '#222425', remaining: null, active: true }, { slot: 'A2', material: 'PLA', color: 'Blue', hex: '#0A2989', remaining: 41, active: false },
  { slot: 'A3', material: 'TPU for AMS', color: 'Red', hex: '#C12E1F', remaining: null, active: false }, { slot: 'A4', material: null, color: null, hex: null, remaining: null, active: false },
];
