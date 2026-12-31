// Change the sizes of a version and build it again. The page sends only values. The code is the stored source of that version,
// it runs in an empty folder with a clean environment, and a success becomes a new draft with its parent. Nothing is overwritten.
//   versions.provenance.parameters = {entry:'model.py', items:[{name, label, value, min, max, step, unit, why} | {type:'boolean'} | {options:[…]}]}
//   The source reads parameters.json and writes assembly.json plus the mesh files that it names, all in the current folder.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { withSlot } from '../slots.mjs';
import { packMesh } from './mesh.mjs';

export class Refused extends Error {}
const plain = name => typeof name === 'string' && name === basename(name) && /^[\w][\w .-]{0,120}$/.test(name);

export function checkValues(items, values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Refused('No values arrived.');
  const known = new Map(items.map(i => [i.name, i])), out = Object.fromEntries(items.map(i => [i.name, i.value]));
  for (const [name, v] of Object.entries(values)) {
    const i = known.get(name); if (!i) throw new Refused(`This model has no size “${name}”.`);
    if (Array.isArray(i.options)) { if (!i.options.includes(v)) throw new Refused(`${i.label ?? name}: choose one of ${i.options.join(', ')}.`); }
    else if (i.type === 'boolean') { if (typeof v !== 'boolean') throw new Refused(`${i.label ?? name} is yes or no.`); }
    else if (typeof v !== 'number' || !Number.isFinite(v) || !(v >= i.min && v <= i.max)) throw new Refused(`${i.label ?? name} must be from ${i.min} to ${i.max} ${i.unit ?? ''}.`.replace(' .', '.'));
    out[name] = v;
  }
  return out;
}
// JavaScript runs under Node's permission model: this folder only, no network, no other program.
// Python has no such lock. guard.py refuses the same things from inside, which stops mistakes, not a hostile script.
function command(entry, folder) {
  if (/\.m?js$/.test(entry)) return [process.execPath, ['--permission', `--allow-fs-read=${join(folder, '*')}`, `--allow-fs-write=${join(folder, '*')}`, '--max-old-space-size=3072', join(folder, entry)]];
  if (/\.py$/.test(entry)) return ['uv', ['run', '--offline', '--no-project', '--python', '3.13', ...needs(readFileSync(join(folder, entry), 'utf8')), 'python', '-I', join(import.meta.dirname, 'guard.py'), entry]];
  throw new Refused(`The source ${entry} is neither JavaScript nor Python.`);
}
const needs = text => { const block = /^# \/\/\/ script\r?\n([\s\S]*?)^# \/\/\/\s*$/m.exec(text)?.[1].replace(/^# ?/gm, '') ?? '', list = /dependencies\s*=\s*\[([\s\S]*?)\]/.exec(block)?.[1] ?? ''; return [...list.matchAll(/["']([^"']+)["']/g)].flatMap(m => ['--with', m[1]]); };
const reason = said => { const lines = said.split(/\r?\n/).map(l => l.trim()).filter(Boolean), named = lines.filter(l => /^\[?(Uncaught )?[\w.]*(Error|Exception)\b/.test(l)).at(-1), code = /code: '(\w+)'/.exec(said)?.[1]; return `${named ?? lines.at(-1) ?? 'It gave no reason.'}${code ? ` (${code})` : ''}`.slice(0, 500); };
function run([program, args], folder, seconds) {
  const keep = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'PATHEXT', 'NUMBER_OF_PROCESSORS'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const cache = process.env.UV_CACHE_DIR ?? (process.platform === 'win32' ? join(process.env.LOCALAPPDATA ?? '', 'uv', 'cache') : join(homedir(), '.cache', 'uv')), pythons = process.env.UV_PYTHON_INSTALL_DIR ?? (process.platform === 'win32' ? join(process.env.APPDATA ?? '', 'uv', 'python') : join(homedir(), '.local', 'share', 'uv', 'python'));
  return new Promise((done, fail) => {
    const child = spawn(program, args, { cwd: folder, env: { ...keep, TEMP: folder, TMP: folder, TMPDIR: folder, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', UV_CACHE_DIR: cache, UV_PYTHON_INSTALL_DIR: pythons, UV_LINK_MODE: 'copy' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    let said = '', late = false; for (const s of [child.stdout, child.stderr]) s.on('data', d => { said = (said + d).slice(-6000); });
    const clock = setTimeout(() => { late = true; if (process.platform === 'win32') spawn('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }); else process.kill(-child.pid, 'SIGKILL'); }, seconds * 1000);
    child.on('error', e => { clearTimeout(clock); fail(new Refused(`The build did not start: ${e.message}`)); });
    child.on('close', code => { clearTimeout(clock); if (late) fail(new Refused(`The build took longer than ${seconds} s and was stopped.`)); else if (code) fail(new Refused(`The build failed. ${reason(said)}`)); else done(); });
  });
}

let busy = false;
export async function rebuild(store, { version, values, note = null }, { seconds = 180, by = 'Yarden, in Print Lab' } = {}) {
  const v = store.version(version), p = v?.provenance.parameters;
  if (!v) throw new Refused('This version is not in the store.');
  if (!Array.isArray(p?.items) || !plain(p.entry)) throw new Refused('This version has no sizes to change.');
  const next = checkValues(p.items, values), moved = p.items.filter(i => next[i.name] !== i.value), sources = v.files.filter(f => f.role === 'source');
  if (!moved.length) throw new Refused('Change a size first.');
  if (!sources.some(f => f.name === p.entry)) throw new Refused(`The source ${p.entry} is not stored with this version.`);
  if (!sources.every(f => plain(f.name))) throw new Refused('A source file has an unsafe name.');
  const hash = createHash('sha256').update(JSON.stringify([sources.map(f => [f.name, f.sha]), next])).digest('hex').slice(0, 8), id = `${v.design}/sizes-${hash}`;
  if (store.get('SELECT id FROM versions WHERE id=?', id)) return { version: id, existed: true };
  if (busy) throw new Refused('Another build is running. Wait for it.');
  busy = true; const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'print-lab-build-')));
  try {
    for (const f of sources) { const bytes = readFileSync(store.pathOf(f.sha)); if (createHash('sha256').update(bytes).digest('hex') !== f.sha) throw new Refused(`The stored source ${f.name} is damaged.`); writeFileSync(join(folder, f.name), bytes); }
    writeFileSync(join(folder, 'parameters.json'), JSON.stringify(next));
    // Its own slot: a person is waiting, and the agents may hold the four shared ones for many minutes.
    await withSlot(() => run(command(p.entry, folder), folder, seconds), { first: 47815, slots: 1 });
    if (!existsSync(join(folder, 'assembly.json'))) throw new Refused('The build wrote no assembly.json.');
    let assembly; try { assembly = JSON.parse(readFileSync(join(folder, 'assembly.json'), 'utf8')); } catch { throw new Refused('The assembly.json of the build is damaged.'); }
    if (!Array.isArray(assembly?.parts) || !assembly.parts.length) throw new Refused('The build made no part.');
    const meshes = [...new Set(assembly.parts.map(x => x.file))];
    for (const m of meshes) { if (!plain(m) || !existsSync(join(folder, m)) || statSync(join(folder, m)).size > 300e6) throw new Refused(`The build names the mesh ${m}, but did not write it.`); await packMesh(readFileSync(join(folder, m)), m); }
    const say = (i, x) => (i.type === 'boolean' ? (x ? 'yes' : 'no') : `${x}${i.unit ? ` ${i.unit}` : ''}`), changes = moved.map(i => `${i.label ?? i.name}: ${say(i, i.value)} → ${say(i, next[i.name])}`).join('. ');
    // The files go first and the version last, so a half-written draft never shows.
    for (const m of meshes) store.attach(id, 'mesh', join(folder, m), { name: m });
    for (const f of sources) store.attach(id, 'source', store.pathOf(f.sha), { name: f.name });
    store.put('versions', { id, design: v.design, parent: v.id, status: 'draft', label: moved.map(i => `${i.label ?? i.name} ${say(i, next[i.name])}`).join(', ').slice(0, 80), rationale: note, changes, engine: v.engine, assembly: { joints: [], ...assembly }, provenance: { parameters: { ...p, items: p.items.map(i => ({ ...i, value: next[i.name] })) }, rebuild: { from: v.id, by, sources: Object.fromEntries(sources.map(f => [f.name, f.sha])) } } });
    return { version: id, existed: false };
  } finally { busy = false; rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
