#!/usr/bin/env node
// Print Lab for Yarden: a private page over the store. It listens on this PC only.
//   node lab/web/serve.mjs [--port 4860] [--simulate printing|paused|idle|stale|disconnected|never]
import { createServer } from 'node:http';
import { Worker } from 'node:worker_threads';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { openStore } from '../store.mjs';
import * as data from './data.mjs';
import { evaluation, evaluations, pick } from './evals.mjs';
import { PACK } from './mesh.mjs';
import { PATHS } from './gcode.mjs';
import { Refused, rebuild } from './rebuild.mjs';
import * as reports from './reports.mjs';
import * as foresight from './foresight.mjs';
import { SCENES, fromPrinter, readLive, simulate } from './live.mjs';

const here = import.meta.dirname, repo = resolve(here, '../..');
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; media-src 'self'; font-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const GUARD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin' };
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
const TEXT = /^(txt|md|json|py|mjs|js|csv|log|scad|xml|part|asm)$/;

class Refusal extends Error { constructor(status, message) { super(message); this.status = status; } }

async function bundle() {
  const client = join(here, 'client');
  const out = await build({
    entryPoints: { app: join(client, 'app.js'), bench: join(client, 'bench/index.js'), solver: join(client, 'bench/solver-worker.js') },
    bundle: true, format: 'esm', splitting: true, write: false, outdir: '/', minify: true, target: 'es2023', nodePaths: [join(repo, 'node_modules')], logLevel: 'silent', legalComments: 'none',
  });
  const files = new Map(out.outputFiles.map(f => ['/' + f.path.split(/[\\/]/).pop(), { body: Buffer.from(f.contents), type: 'text/javascript' }]));
  const add = (url, path, type) => files.set(url, { body: readFileSync(path), type });
  add('/', join(client, 'index.html'), 'text/html; charset=utf-8');
  add('/base.css', join(repo, 'site/shared/base.css'), 'text/css'); add('/lab.css', join(client, 'lab.css'), 'text/css');
  add('/mark.svg', join(repo, 'site/shared/mark.svg'), 'image/svg+xml');
  for (const f of ['space-grotesk', 'dm-sans']) add(`/${f}.woff2`, join(repo, `site/fonts/${f}.woff2`), 'font/woff2');
  for (const f of files.values()) if (!f.type.startsWith('font')) f.gzip = gzipSync(f.body);
  return files;
}
function packer(home) {
  const cache = join(home, 'cache', 'web'), waiting = new Map(), idle = [], queue = [];
  mkdirSync(cache, { recursive: true });
  let made = 0;
  const next = () => {
    if (!queue.length) return;
    if (!idle.length && made < Math.min(4, Math.max(1, availableParallelism() - 1))) { made++; const w = new Worker(new URL('./pack-worker.mjs', import.meta.url)); w.unref(); idle.push(w); }
    if (!idle.length) return;
    const worker = idle.pop(), { task, done, fail } = queue.shift();
    const end = (again, act) => { worker.removeAllListeners('message'); worker.removeAllListeners('error'); if (again) idle.push(worker); else made--; act(); next(); };
    worker.once('message', r => end(true, () => (r.error ? fail(new Refusal(422, r.error)) : done())));
    worker.once('error', e => end(false, () => fail(new Refusal(422, `The file could not be read: ${e.message}`))));
    worker.postMessage(task);
    next();
  };
  return async (kind, sha, source, extra = {}) => {
    const target = join(cache, `${sha}${extra.plate ? `-p${extra.plate}` : ''}.${kind}${kind === 'mesh' ? PACK : PATHS}.gz`);
    if (existsSync(target)) return target;
    if (!waiting.has(target)) waiting.set(target, new Promise((done, fail) => { queue.push({ task: { kind, source, target, ...extra }, done, fail }); next(); }).finally(() => waiting.delete(target)));
    await waiting.get(target);
    return target;
  };
}

export async function start({ port = 4860, simulated = null, home, hosts = (process.env.LAB_WEB_HOSTS ?? '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean) } = {}) {
  if (simulated && !SCENES.includes(simulated)) throw Error(`Choose a scene: ${SCENES.join(', ')}`);
  const store = openStore(home), assets = await bundle(), pack = packer(store.home), listeners = new Set();
  const fake = simulated ? simulate(simulated) : null;
  const printer = await data.optional('printer/index.mjs');
  // Codes that the printer reports now, each with its explanation from the official list. The lookup is cached and may fail.
  const meanings = new Map();
  const meaning = code => { if (!meanings.has(code)) { meanings.set(code, null); Promise.resolve(printer.explain?.(store, code)).then(m => meanings.set(code, m ?? {}), () => meanings.set(code, {})); } return meanings.get(code) ?? {}; };
  const heard = () => {
    const s = printer.status(store), job = s?.job && store.get('SELECT * FROM jobs WHERE id=?', s.job), shot = store.get("SELECT id,sha,at FROM files WHERE role='photo' AND name LIKE 'live-%' ORDER BY at DESC,id DESC LIMIT 1");
    const known = store.all("SELECT code,message,at,data FROM events WHERE kind='problem' AND code IS NOT NULL ORDER BY julianday(at) DESC,id DESC LIMIT 60");
    const problems = (Array.isArray(s?.codes) ? s.codes : []).map(code => { const m = meaning(code), e = known.find(e => e.code === code); return { severity: 'warning', code, message: m.cause ?? e?.message ?? `The printer reports ${code}`, action: m.fix ?? null, action_from: m.guidance ?? null, at: e?.at ?? null }; });
    return { ...fromPrinter(s, { problems, startedAt: job?.started_at ?? null, cameraAt: shot?.at ?? null }), camera_file: shot ? { id: shot.id, sha: shot.sha } : null };
  };
  const live = () => {
    if (fake) return fake();
    if (typeof printer?.status === 'function') { try { return heard(); } catch (e) { return { link: 'never', reason: `The printer module failed: ${e.message}` }; } }
    return readLive(store.home);
  };
  const now = () => {
    const state = live(), last = store.get("SELECT * FROM jobs WHERE status IN ('finished','failed','cancelled') ORDER BY coalesce(ended_at,started_at) DESC LIMIT 1");
    const known = state.job && store.get('SELECT * FROM jobs WHERE id=? OR external=?', state.job, state.job);
    return { live: state, job: known ? data.jobRow(store, known) : null, last: last ? data.jobRow(store, last) : null, spools: store.all('SELECT * FROM spools ORDER BY slot,id'), checked_at: new Date().toISOString() };
  };

  const reads = {
    now, jobs: () => data.jobs(store), designs: () => data.designs(store), selection: () => data.selection(store), plans: q => { const p = reports.plans(store, q.get('id')); return p && { ...p, advice_of: foresight.advice(store, [...new Set(p.plans.flatMap(x => x.plates.map(y => y.slice)).filter(Boolean))]) }; }, benchmark: () => ({ benchmark: foresight.benchmark(store) }), verified: q => ({ report: reports.verified(store, q.get('id')) }), twin: q => foresight.twin(store, q.get('slice')), library: () => reports.library(store, data.versionRow), carl: () => { const b = foresight.benchmark(store); return { ...reports.carl(store, live()), record: foresight.record(store), benchmark: b && { title: b.title, at: b.at, outcomes: b.outcomes, notes: Object.fromEntries(b.methods.map(m => [m.id, m.notes])) } }; }, evaluations: () => evaluations(store), evaluation: q => evaluation(store, Object.fromEntries(q), data.version),
    job: q => { const j = data.job(store, q.get('id')); return j && { ...j, foresight: foresight.ofJob(store, j) }; }, design: q => data.design(store, q.get('id')), version: q => data.version(store, q.get('id')), slice: q => data.slice(store, q.get('id')),
  };
  const writes = {
    // Only on this PC, because it runs a program here.
    async rebuild({ version, values, note = null }, { local }) {
      if (!local) throw new Refusal(403, 'A model is built only on the PC itself.');
      if (note !== null && (typeof note !== 'string' || note.length > 4000)) throw new Refusal(400, 'The note is too long.');
      try { return await rebuild(store, { version, values, note: note?.trim() || null }); } catch (e) { throw e instanceof Refused ? new Refusal(422, e.message) : e; }
    },
    pick({ object, letter, stage, note = null, blind }) {
      if (note !== null && (typeof note !== 'string' || note.length > 4000)) throw new Refusal(400, 'The note is too long.');
      const done = typeof object === 'string' && pick(store, { object, letter, stage, note: note?.trim() || null, blind: blind === true });
      if (!done) throw new Refusal(404, 'This entry is not in the store.');
      return done;
    },
    // The one thing the page changes: Yarden's own opinion. It cannot start, stop or send anything.
    mark({ subject, kind, value = null, note = null }) {
      const known = kind === 'public' ? store.get('SELECT id FROM jobs WHERE id=? UNION SELECT id FROM versions WHERE id=?', subject, subject) : store.get('SELECT id FROM versions WHERE id=?', subject);
      if (!known) throw new Refusal(404, 'This item is not in the store.');
      if (!['favourite', 'verdict', 'public', 'comment'].includes(kind)) throw new Refusal(400, 'Unknown mark.');
      if (note !== null && (typeof note !== 'string' || note.length > 4000)) throw new Refusal(400, 'The note is too long.');
      if (kind === 'favourite' && ![null, '1'].includes(value)) throw new Refusal(400, 'Unknown value.');
      if (kind === 'verdict' && ![null, 'chosen', 'rejected'].includes(value)) throw new Refusal(400, 'Unknown verdict.');
      if (kind === 'public' && value !== null) {
        const files = store.filesOf(subject);
        if (!Array.isArray(value) || !value.length || !value.every(w => files.some(f => f.role === w.role && f.name === w.name && f.sha === w.sha))) throw new Refusal(409, 'A file changed since the page opened. Reload and select again.');
        value = JSON.stringify(value.map(({ role, name, sha }) => ({ role, name, sha })));
      }
      if (kind === 'comment') {
        if (!note?.trim()) throw new Refusal(400, 'Write a comment first.');
        const good = value === null || (typeof value === 'object' && typeof value.part === 'string' && Array.isArray(value.at) && value.at.length === 3 && value.at.every(Number.isFinite));
        if (!good) throw new Refusal(400, 'The place of the comment is not clear.');
        value = value && JSON.stringify({ part: value.part, at: value.at });
      }
      return store.mark(subject, { kind, value, note: note?.trim() || null, by: 'Yarden, in Print Lab' });
    },
  };

  const server = createServer(async (req, res) => {
    const send = (status, body, headers = {}) => { res.writeHead(status, { ...GUARD, 'Cache-Control': 'no-store', ...headers }); res.end(req.method === 'HEAD' ? undefined : body); };
    const json = (status, value) => { const body = Buffer.from(JSON.stringify(value ?? null)), zip = body.length > 2000 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? ''); send(status, zip ? gzipSync(body) : body, { 'Content-Type': 'application/json', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) }); };
    try {
      // A name that is not ours means another website points its own domain at this PC.
      const host = (req.headers.host ?? '').toLowerCase(), local = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`].includes(host);
      if (!local && !hosts.includes(host)) throw new Refusal(421, 'This address is not served here.');
      const url = new URL(req.url, `http://${host}`), site = req.headers['sec-fetch-site'], page = url.pathname === '/' && req.headers['sec-fetch-mode'] === 'navigate';
      if (site && !['same-origin', 'none'].includes(site) && !page) throw new Refusal(403, 'Another website asked for this.');
      const origin = req.headers.origin, own = origin === `${local ? 'http' : 'https'}://${host}`;
      if (origin && !own) throw new Refusal(403, 'Another website asked for this.');
      const [, head, ...rest] = url.pathname.split('/');
      if (req.method === 'POST') {
        if (!own || req.headers['content-type'] !== 'application/json') throw new Refusal(403, 'Only the page itself can write.');
        if (!local && process.env.LAB_WEB_REMOTE_MARKS !== '1') throw new Refusal(403, 'This address can only read.');
        if (head !== 'api' || !Object.hasOwn(writes, rest[0])) throw new Refusal(404, 'Not found.');
        let body = '';
        for await (const c of req) { body += c; if (body.length > 100_000) throw new Refusal(413, 'Too large.'); }
        let input; try { input = JSON.parse(body); } catch { throw new Refusal(400, 'This is not JSON.'); }
        return json(200, await writes[rest[0]](input ?? {}, { local }));
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new Refusal(405, 'Not allowed.');
      if (head === 'api' && rest[0] === 'stream') {
        res.writeHead(200, { ...GUARD, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        res.write('retry: 2000\n\n'); listeners.add(res); req.on('close', () => listeners.delete(res)); return;
      }
      if (head === 'api') {
        if (!Object.hasOwn(reads, rest[0])) throw new Refusal(404, 'Not found.');
        const value = await reads[rest[0]](url.searchParams);
        if (value === null || value === undefined) throw new Refusal(404, 'This item is not in the store.');
        return json(200, value);
      }
      if (head === 'camera') {
        const path = join(store.home, 'live', 'camera.jpg');
        if (fake || !existsSync(path)) throw new Refusal(404, 'No picture.');
        return send(200, readFileSync(path), { 'Content-Type': 'image/jpeg' });
      }
      const keep = { 'Cache-Control': 'private, max-age=31536000, immutable' };
      if (head === 'mesh' || head === 'paths') {
        const row = head === 'mesh' ? store.get("SELECT * FROM files WHERE id=? AND role IN ('mesh','glb')", Number(rest[0])) : store.get('SELECT * FROM slices WHERE id=?', rest[0]);
        if (!row) throw new Refusal(404, 'This file is not in the store.');
        const sha = head === 'mesh' ? row.sha : row.file, source = store.pathOf(sha);
        if (!existsSync(source)) throw new Refusal(410, 'The store has lost the bytes of this file.');
        const target = await pack(head, sha, source, head === 'mesh' ? { name: row.name } : { plate: row.settings.plate ?? 1 });
        res.writeHead(200, { ...GUARD, ...(url.searchParams.get('v') ? keep : { 'Cache-Control': 'no-store' }), 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'gzip', 'Content-Length': statSync(target).size });
        return req.method === 'HEAD' ? res.end() : createReadStream(target).pipe(res);
      }
      if (head === 'file') return sendFile(req, res, store, Number(rest[0]), url.searchParams, keep);
      const asset = assets.get(url.pathname);
      if (!asset) throw new Refusal(404, 'Not found.');
      const zip = asset.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
      return send(200, zip ? asset.gzip : asset.body, { 'Content-Type': asset.type, 'Content-Security-Policy': CSP, 'Cache-Control': 'no-cache', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
    } catch (e) {
      if (res.headersSent) return res.destroy();
      if (!(e instanceof Refusal)) console.error(e);
      json(e.status ?? 500, { error: e instanceof Refusal ? e.message : 'The page could not read the store. The terminal has the details.' });
    }
  });
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  // Tell open pages when an agent wrote to the store, and send the printer state while someone looks.
  let version = store.db.prepare('PRAGMA data_version').get().data_version;
  const timer = setInterval(() => {
    if (!listeners.size) return;
    const v = store.db.prepare('PRAGMA data_version').get().data_version;
    let text = `event: live\ndata: ${JSON.stringify(live())}\n\n`;
    if (v !== version) { version = v; text += 'event: store\ndata: {}\n\n'; }
    for (const l of listeners) l.write(text);
  }, 2000);
  return { url: `http://127.0.0.1:${server.address().port}/`, store, close: () => { clearInterval(timer); for (const l of listeners) l.end(); server.closeAllConnections(); store.close(); return new Promise(r => server.close(r)); } };
}

// Files come from many tools. A picture or video shows, text reads as plain text, and everything else only downloads.
function sendFile(req, res, store, id, query, keep) {
  const f = store.get('SELECT * FROM files WHERE id=?', id);
  if (!f) throw new Refusal(404, 'This file is not in the store.');
  const path = store.pathOf(f.sha);
  if (!existsSync(path)) throw new Refusal(410, 'The store has lost the bytes of this file.');
  const ext = f.meta.ext ?? '', show = !query.has('download') && (TYPES[ext] ?? (TEXT.test(ext) ? 'text/plain; charset=utf-8' : null)), size = statSync(path).size;
  const headers = {
    ...GUARD, ...(query.get('v') === f.sha.slice(0, 8) ? keep : { 'Cache-Control': 'no-store' }), 'Accept-Ranges': 'bytes', 'Content-Type': show || 'application/octet-stream',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox", 'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let from = 0, to = size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])); to = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
    if (from > to) { res.writeHead(416, { ...GUARD, 'Content-Range': `bytes */${size}` }); return res.end(); }
    status = 206; headers['Content-Range'] = `bytes ${from}-${to}/${size}`;
  }
  res.writeHead(status, { ...headers, 'Content-Length': to - from + 1 });
  if (req.method === 'HEAD') return res.end();
  createReadStream(path, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '4860' }, simulate: { type: 'string' } } });
  try {
    const app = await start({ port: Number(values.port), simulated: values.simulate ?? null });
    console.log(`Print Lab: ${app.url}\nStore: ${app.store.home}${values.simulate ? `\nThe printer is SIMULATED (${values.simulate}).` : ''}`);
  } catch (e) { console.error(e.code === 'EADDRINUSE' ? `Port ${values.port} is in use. Choose another with --port.` : e.message); process.exitCode = 1; }
}
