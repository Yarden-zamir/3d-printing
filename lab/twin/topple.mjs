// topple reads a sliced file and names layers that may sway, tip or start over air: https://github.com/Yarden-zamir/topple
// It only warns. It never says pass, never stops anything, and is `unknown` when it is missing, fails or read another print than the store knows.
// The answer is a report file and not a row in `checks` or `predictions`, because the sync sends those two to the public site.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { readZip } from '../slice-file.mjs';
import { newest } from '../web/reports.mjs';

export const SCHEMA = 'topple-advice/1';
export const LIMITS = [
  'Its limits were chosen after the one known failure, two tall cases on tree supports. That it warns about them proves nothing.',
  'It missed the layer shift of the left stand. A quiet answer is not a pass.',
  'Judge a tall part alone and not only as part of the plate: read its own row, and check a slice with only that part. Parts that touch count as one.',
  'It does not know adhesion, warping, clogs or wet filament.',
];
const sha = b => createHash('sha256').update(b).digest('hex'), number = v => typeof v === 'number' && Number.isFinite(v), text = v => typeof v === 'string';

// LAB_TOPPLE names another executable, or `off`. topple.json beside it names the commit, and counts only for exactly that executable.
export function locate(env = process.env) {
  const file = env.LAB_TOPPLE || join(env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'topple-tools', 'topple', process.platform === 'win32' ? 'topple.exe' : 'topple');
  if (file === 'off' || !existsSync(file)) return null;
  const id = sha(readFileSync(file)); let note = {};
  try { note = JSON.parse(readFileSync(join(dirname(file), 'topple.json'), 'utf8')); } catch { /* the hash still names it */ }
  return { command: [file], version: { sha256: id, commit: note?.sha256 === id && text(note.commit) ? note.commit : null } };
}

// Without a plate number topple silently takes the first plate, so a file with several needs one.
function plateOf(bytes, path, plate) {
  if (bytes.readUInt16BE(0) !== 0x504b) return [];
  const all = [...readZip(path).keys()].map(n => /^Metadata\/plate_(\d+)\.gcode$/.exec(n)?.[1]).filter(Boolean).map(Number);
  if (!all.length) throw Error('The file has no sliced plate.');
  if (!plate && all.length > 1) throw Error(`The file has plates ${all.join(', ')} and the slice does not say which one.`);
  return ['--plate', String(plate ?? all[0])];
}
function ask(tool, store, s) {
  const path = store.pathOf(s.file), bytes = readFileSync(path);
  if (sha(bytes) !== s.file) throw Error('The stored file is damaged.');
  const r = spawnSync(tool.command[0], [...tool.command.slice(1), 'check', '--json', ...plateOf(bytes, path, s.settings.plate), path], { encoding: 'utf8', timeout: 60e3, maxBuffer: 64e6, windowsHide: true });
  if (r.error) throw Error(r.error.code === 'ETIMEDOUT' ? 'topple gave no answer in 60 seconds.' : `topple did not start: ${r.error.code}.`);
  if (r.status !== 0 && r.status !== 2) throw Error(`topple stopped with ${r.status ?? r.signal}: ${(r.stderr || '').replaceAll(path, 'the file').trim().split('\n').at(-1).slice(0, 300) || 'no message'}`);
  let v; try { v = JSON.parse(r.stdout); } catch { throw Error('topple gave no readable answer.'); }
  const sound = ['pass', 'warn', 'fail'].includes(v?.verdict) && (v.verdict === 'fail') === (r.status === 2) && number(v.layers) && Array.isArray(v.bodies) && v.bodies.length > 0 && Array.isArray(v.findings) && v.findings.every(f => text(f?.check) && text(f.say) && number(f.value) && number(f.limit)) && (v.verdict === 'pass') === !v.findings.length;
  if (!sound) throw Error('topple gave an answer that contradicts itself or lacks a part.');
  if (s.layers !== null && v.layers !== s.layers) throw Error(`topple read ${v.layers} layers, the slice has ${s.layers}.`);
  return { answer: v.findings.length ? 'warn' : 'quiet', topple_says: v.verdict, layers: v.layers, findings: v.findings, bodies: v.bodies };
}

const stored = (store, s, fits = () => true) => newest(store, s.id, v => v.schema === SCHEMA && v.sha === s.file && fits(v));
const brief = r => ({ ...r.value, at: r.at, read_with: LIMITS, advice_only: true });
// What the pages show: the newest answer about exactly these bytes. An older answer wins over a later try that failed.
export function advice(store, id) {
  const s = id && store.get('SELECT id,file FROM slices WHERE id=?', id), r = s && (stored(store, s, v => v.answer !== 'unknown') ?? stored(store, s));
  return r ? brief(r) : { tool: 'topple', answer: 'unknown', reason: 'topple did not check this file.', findings: [], bodies: [], at: null, read_with: LIMITS, advice_only: true };
}
// Ask once per file and version. A later question returns the first answer.
export function advise(store, id, tool = locate()) {
  const s = store.get('SELECT * FROM slices WHERE id=?', id);
  if (!s) throw Error(`Unknown slice: ${id}`);
  if (!tool) { const old = advice(store, id); return old.answer === 'unknown' ? { ...old, reason: 'topple is not installed here.' } : old; }
  const known = stored(store, s, v => v.answer !== 'unknown' && v.version?.sha256 === tool.version.sha256);
  if (known) return brief(known);
  const base = { schema: SCHEMA, tool: 'topple', version: tool.version, sha: s.file }; let v;
  try { v = { ...base, ...ask(tool, store, s) }; } catch (e) { v = { ...base, answer: 'unknown', reason: e.message, findings: [], bodies: [] }; }
  const f = store.attach(id, 'report', Buffer.from(JSON.stringify(v)), { name: `topple-${v.answer === 'unknown' ? 'unknown' : tool.version.sha256.slice(0, 12)}.json` });
  return brief({ value: v, at: f.at });
}
