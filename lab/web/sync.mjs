#!/usr/bin/env node
// Between the private store and prints.yarden-zamir.com. The site keeps working when this PC is off.
//   node lab/web/sync.mjs once                 one pass
//   node lab/web/sync.mjs watch                until it is stopped
//   node lab/web/sync.mjs plan                 what would go online, without a call to the site
//   node lab/web/sync.mjs setup --card <id> --owner <principal id>
// Order of one pass: read the orders, apply them, then change the site. Without the orders nothing public changes, so a hidden print cannot come back.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { HOME, openStore } from '../store.mjs';
import { machine, project as deskRows, rowId } from './desk.mjs';
import { apply } from './orders.mjs';
import { copies } from './pictures.mjs';
import { project as publicRows } from './public.mjs';
import { liveOf } from './live.mjs';

export const BEAT_MS = 5 * 60e3, LIVE_MS = 60e3, SOON_MS = 15e3, KEEP_ORDERS_MS = 7 * 864e5;
const PAGE = { pictures: 10, previews: 10 };
export class SiteError extends Error { constructor(code, message) { super(message); this.code = code; } }

// JSON Merge Patch (RFC 7396). A row holds no null, so null always means: remove this field.
export function patchOf(old, next) {
  const out = {};
  for (const k of Object.keys(old)) if (!Object.hasOwn(next, k)) out[k] = null;
  for (const [k, v] of Object.entries(next)) if (!isDeepStrictEqual(old[k], v)) out[k] = plain(old[k]) && plain(v) ? patchOf(old[k], v) : v;
  return out;
}
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export function dense(v) {
  if (Array.isArray(v)) return v.map(x => (x === null || x === undefined ? null : dense(x)));
  return plain(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, dense(x)])) : v;
}

// The two calls of the kitshn command. The input goes through stdin, so no row shows up in a command line.
export function kitshn(card, { bin = 'kitshn', timeout = 60e3 } = {}) {
  const call = (op, input) => new Promise((done, fail) => {
    const child = spawn(bin, ['op', op, '--input', '-', '--intent', 'Keep the Print Lab site in step with the workshop'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = ''; const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', s => (out += s)); child.stderr.on('data', s => (err += s)); child.stdin.on('error', () => {});
    child.on('error', e => { clearTimeout(timer); fail(new SiteError('unreachable', e.message)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) { try { return done(JSON.parse(out)); } catch { return fail(new SiteError('unreachable', 'The answer was cut off.')); } }
      const said = (err || out).trim().slice(0, 600);
      fail(new SiteError(code === 3 ? 'approval' : /not-found|No row /.test(said) ? 'missing' : /already holds a row/.test(said) ? 'exists' : /row changed|is at version/i.test(said) ? 'changed' : /\((refused|unauthorized|forbidden)\)/.test(said) ? 'refused' : /\(invalid\)/.test(said) ? 'invalid' : 'unreachable', said || 'No answer.'));
    });
    child.stdin.end(JSON.stringify({ cardId: card, ...input }));
  });
  return {
    list: (collection, q) => call('site.rows_list', { collection, ...q }),
    create: async (collection, id, data) => (await call('site.rows_mutate', { collection, action: 'create', id, data })).row,
    patch: async (collection, id, patch, revision) => (await call('site.rows_mutate', { collection, action: 'patch', id, patch, ifVersion: revision })).row,
    remove: async (collection, id, revision) => { await call('site.rows_mutate', { collection, action: 'delete', id, ...(revision && { ifVersion: revision }) }); },
  };
}
// The same calls against `kitshn try` on this PC. It has one person, so the PC cannot be told apart from Yarden there; `self` says so.
export function preview(origin) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('A preview runs on 127.0.0.1.');
  const call = async (method, path, body, revision) => {
    let r, value; try { r = await fetch(`${origin}/_kitshn/data/${path}`, { method, headers: { origin, 'x-kitshn-requested': '1', 'content-type': 'application/json', ...(revision && { 'if-match': `"${revision}"` }) }, body: body && JSON.stringify(body) }); value = r.status === 204 ? null : await r.json(); } catch (e) { throw new SiteError('unreachable', e.message); }
    if (r.ok) return value;
    throw new SiteError({ 401: 'refused', 403: 'refused', 404: 'missing', 400: 'invalid', 409: value?.error?.code === 'exists' ? 'exists' : 'changed' }[r.status] ?? 'unreachable', value?.error?.message ?? String(r.status));
  };
  return {
    self: 'preview-pc', list: (c, q) => call('GET', `${c}?${new URLSearchParams(Object.entries(q))}`), create: (c, id, data) => call('POST', `${c}?id=${id}`, data),
    patch: (c, id, patch, revision) => call('PATCH', `${c}/${id}`, patch, revision), remove: (c, id, revision) => call('DELETE', `${c}/${id}`, undefined, revision),
  };
}

export function sync({ store, site, owner = null, statics = new Set(), released = new Set(), live = () => null, now = () => Date.now(), log = () => {}, convert }) {
  const seen = new Map(), used = { reads: 0, writes: 0 }; // collection → id → row, as the site last said
  let self = site.self ?? null, started = false, beat = 0, liveAt = 0;
  async function all(collection, extra = {}) {
    const rows = []; let cursor = null;
    do { const page = await site.list(collection, { limit: PAGE[collection] ?? 200, ...extra, ...(cursor && { cursor }) }); used.reads++; rows.push(...page.rows); cursor = page.cursor; } while (cursor);
    return rows;
  }
  const known = async c => { if (!seen.has(c)) seen.set(c, new Map((await all(c)).map(r => [r.id, r]))); return seen.get(c); };
  // After any doubt the collection is read again. A lost reply is never answered with a blind repeat.
  async function write(c, act) { try { used.writes++; return await act(await known(c)); } catch (e) { if (!(e instanceof SiteError) || e.code !== 'approval') seen.delete(c); throw e; } }
  const save = (c, id, data) => write(c, async rows => {
    const old = rows.get(id), next = dense(data);
    if (old && isDeepStrictEqual(dense(old.data), next)) { used.writes--; return old; }
    const row = old ? await site.patch(c, id, patchOf(old.data, next), old.revision) : await site.create(c, id, next);
    rows.set(id, row); return row;
  });
  const drop = (c, id) => write(c, async rows => { const old = rows.get(id); if (!old) { used.writes--; return; } try { await site.remove(c, id, old.revision); } catch (e) { if (e.code !== 'missing') throw e; } rows.delete(id); });
  async function match(c, want, keep = () => false) {
    const rows = await known(c);
    for (const id of [...rows.keys()]) if (!want.has(id) && !keep(id)) await drop(c, id);
    for (const [id, data] of want) await save(c, id, data);
  }

  // The state row says that this PC is here, what the printer reports, and whether orders can work.
  const state = (more = {}) => ({ type: 'pc', seen: new Date(now()).toISOString(), owner_known: Boolean(owner), trusted: Boolean(self && self !== owner), machine: machine(live()), ...more });
  async function start() {
    if (started) return;
    // A fresh row tells who this program is on the site. If it were Yarden, a row by Yarden would prove nothing.
    await drop('desk', 'pc'); const row = await save('desk', 'pc', state());
    self ??= row.createdBy; beat = now(); started = true;
    await save('desk', 'pc', state());
  }
  async function orders(pictures) {
    const open = await all('orders', { sort: 'createdAt', dir: 'asc' }), desk = await known('desk'); let applied = 0;
    if (!owner || !self || self === owner) return { open: open.length, applied };
    for (const o of open) {
      const id = rowId(`order-${o.id}`); let r = store.get('SELECT * FROM orders WHERE id=?', o.id);
      if (!r) {
        const request = o.data.kind === 'idea' ? (await all('requests')).find(x => x.id === o.data.subject) ?? null : null;
        r = apply(store, o, { owner, now: now(), pictures, request }); applied++; log(`Order ${o.data.kind}: ${r.state}. ${r.message}`);
      }
      const receipt = { type: 'receipt', order: o.id, kind: r.kind, subject: r.subject, state: r.state, message: r.message, at: r.at };
      if (now() - Date.parse(r.at) > KEEP_ORDERS_MS && desk.has(id)) { await site.remove('orders', o.id, o.revision).catch(e => { if (e.code !== 'missing') throw e; }); used.writes++; await drop('desk', id); }
      else await save('desk', id, receipt);
    }
    return { open: open.length, applied };
  }
  async function pass() {
    const before = { ...used }, pictures = copies(store, { released, ...(convert && { convert }) }), report = live();
    await start();
    const done = await orders(pictures);
    const open = publicRows(store, { live: report, statics }), own = deskRows(store, { pictures, statics });
    // The running print keeps its last row when the printer is silent: the page then says when that was. A minute is the fastest it changes.
    const prints = await known('prints'), quiet = report?.link !== 'live', hold = prints.has('now') && (quiet ? !hiddenNow(store, prints.get('now').data.print) : open.prints.has('now') && now() - liveAt < LIVE_MS - 2e3);
    if (hold) open.prints.set('now', prints.get('now').data); else if (open.prints.has('now')) liveAt = now();
    await match('pictures', open.pictures); await match('prints', open.prints);
    own.desk.set('withheld', { type: 'withheld', places: open.withheld.slice(0, 50) });
    await match('previews', own.previews); await match('desk', own.desk, id => id === 'pc' || id.startsWith('order-'));
    const busy = ['printing', 'paused', 'preparing'].includes(report?.state) && !quiet;
    if (now() - beat >= (busy ? LIVE_MS - 2e3 : BEAT_MS - 2e3) || done.applied || !isDeepStrictEqual(dense(machine(report)).link, seen.get('desk').get('pc')?.data.machine?.link)) { await save('desk', 'pc', state()); beat = now(); }
    return { ...done, writes: used.writes - before.writes, reads: used.reads - before.reads, withheld: open.withheld };
  }
  return { pass, used, stop: async () => { if (started) await save('desk', 'pc', state({ stopped: new Date(now()).toISOString() })).catch(() => {}); }, forget: () => seen.clear() };
}
const hiddenNow = (store, id) => { const j = id && store.get('SELECT id,version FROM jobs WHERE id=?', id); return Boolean(j && store.isHidden(j.id, j.version?.split('/')[0])); };

const repo = resolve(import.meta.dirname, '../..');
export function archive(root = repo) {
  const load = f => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
  return { statics: new Set(load('prints.json').map(p => p.id)), released: new Set(Object.values(load('published.json'))) };
}
export const settings = home => { const f = join(home, 'site.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}; };

async function main() {
  const { values: v, positionals: [mode = 'help'] } = parseArgs({ allowPositionals: true, options: { card: { type: 'string' }, owner: { type: 'string' }, preview: { type: 'string' } } });
  const home = HOME(), file = join(home, 'site.json'), set = settings(home);
  if (mode === 'setup') {
    const next = { ...set, ...(v.card && { card: v.card }), ...(v.owner && { owner: v.owner }) };
    writeFileSync(`${file}.part`, JSON.stringify(next, null, 2) + '\n'); renameSync(`${file}.part`, file);
    return console.log(`Saved. Card: ${next.card ?? 'missing'}. Owner: ${next.owner ? 'set' : 'missing'}.`);
  }
  if (!['once', 'watch', 'plan'].includes(mode)) return console.log('Use once, watch, plan or setup. README.md in this folder explains them.');
  // A preview has made-up people. Their orders must never reach the real store.
  if (v.preview && !process.env.LAB_HOME) throw Error('A preview needs its own LAB_HOME with a copy of the store.');
  const store = openStore(home), live = await liveOf(store);
  try {
    if (mode === 'plan') { const p = publicRows(store, { live: live(), statics: archive().statics }); return console.log(JSON.stringify({ prints: Object.fromEntries(p.prints), pictures: [...p.pictures.keys()], withheld: p.withheld }, null, 2)); }
    if (!v.preview && !set.card) throw Error('The site is not set. Run setup first.');
    const only = createServer(); await new Promise((done, fail) => { only.once('error', e => fail(e.code === 'EADDRINUSE' ? Error('Another sync runs already.') : e)); only.listen({ port: v.preview ? 0 : 47831, host: '127.0.0.1', exclusive: true }, done); }); only.unref();
    const say = s => console.log(`${new Date().toISOString().slice(0, 19)}Z ${s}`), run = sync({ store, site: v.preview ? preview(v.preview) : kitshn(set.card), owner: set.owner, ...archive(), live, log: say });
    if (!set.owner) say('The owner is not set, so orders wait. The signed-in page shows the ID.');
    let stop = new AbortController(), lastOrder = 0, failed = 0;
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => stop.abort());
    for (;;) {
      let wait = LIVE_MS;
      try {
        const r = await run.pass(); failed = 0; if (r.applied) lastOrder = Date.now();
        if (mode === 'once' || r.writes) say(`${r.writes} written, ${r.reads} read, ${r.applied} orders applied${r.withheld.length ? `, ${r.withheld.length} names withheld` : ''}`);
        if (Date.now() - lastOrder < 10 * 60e3) wait = SOON_MS;
      } catch (e) {
        if (!(e instanceof SiteError)) throw e;
        // An approval, a refusal or a wrong form does not heal by repeating.
        if (mode === 'once' || ['approval', 'refused', 'invalid'].includes(e.code)) throw e;
        failed++; wait = e.code === 'unreachable' ? Math.min(15 * 60e3, LIVE_MS * 2 ** (failed - 1)) : 5e3; say(`${e.code}: ${e.message.split('\n')[0]} Next try in ${Math.round(wait / 1e3)} s.`);
        if (e.code !== 'unreachable' && failed > 5) throw e;
      }
      if (mode === 'once' || stop.signal.aborted) break;
      await pause(wait, null, { signal: stop.signal }).catch(() => {});
      if (stop.signal.aborted) break;
    }
    if (mode === 'watch') await run.stop();
  } finally { store.close(); }
}
if (import.meta.main) await main().catch(e => { console.error(e.message); process.exitCode = e.code === 'approval' ? 3 : 1; });
