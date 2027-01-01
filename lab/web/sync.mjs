#!/usr/bin/env node
// Between the private store and prints.yarden-zamir.com. The site keeps working when this PC is off.
//   node lab/web/sync.mjs once                 one pass
//   node lab/web/sync.mjs watch                until it is stopped
//   node lab/web/sync.mjs plan                 what would go online, without a call to the site
//   node lab/web/sync.mjs setup --card <id> --owner <principal id>
//   node lab/web/sync.mjs withdraw             the way back: apply what waits, then remove every row of the sync
// Order of one pass: list the rows, read and apply the orders, then change the site, then read the orders again. Without the orders nothing public changes, so a hidden print cannot come back.
// The site is never trusted: every pass lists every row again and restores what somebody else changed.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { HOME, UNSURE, openStore } from '../store.mjs';
import { machine, project as deskRows } from './desk.mjs';
import { apply, read, setAside } from './orders.mjs';
import { copies } from './pictures.mjs';
import { project as publicRows, publicId, tagOf } from './public.mjs';
import { liveOf } from './live.mjs';
import { loginEnv } from './login.mjs';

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
export function kitshn(card, { bin = 'kitshn', timeout = 60e3, env } = {}) {
  const call = (op, input) => new Promise((done, fail) => {
    const child = spawn(bin, ['op', op, '--input', '-', '--intent', 'Keep the Print Lab site in step with the workshop'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env });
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

export function sync({ store, site, owner = null, records = new Map(), released = new Set(), prose, live = () => null, now = () => Date.now(), log = () => {}, convert, allowDelete = false, newAccount = false }) {
  const seen = new Map(), wrote = new Map(), used = { reads: 0, writes: 0 }; // seen: collection → id → row, as this pass listed it. wrote: the revision that this program left there.
  let self = site.self ?? null, writer = null, former = new Set(), started = false, beat = 0, liveAt = 0, blocked = 0, refused = [];
  async function all(collection, extra = {}) {
    const rows = []; let cursor = null;
    do { const page = await site.list(collection, { limit: PAGE[collection] ?? 200, ...extra, ...(cursor && { cursor }) }); used.reads++; rows.push(...page.rows); cursor = page.cursor; } while (cursor);
    return rows;
  }
  const mine = c => { if (!wrote.has(c)) wrote.set(c, new Map()); return wrote.get(c); };
  const relist = async c => { seen.set(c, new Map((await all(c)).map(r => [r.id, r]))); return seen.get(c); };
  const known = async c => seen.get(c) ?? relist(c);
  // True when the row is as wanted. False when somebody else was faster; the caller then looks again. A row that the site refuses is reported and never stops the others.
  async function write(c, id, act) {
    try { used.writes++; await act(await known(c)); return true; } catch (e) {
      if (!(e instanceof SiteError)) throw e;
      if (e.code === 'invalid') { refused.push(`${c}/${id}: the site refused this row.`); return true; }
      if (e.code !== 'approval') seen.delete(c);
      if (['missing', 'changed', 'exists'].includes(e.code)) return false;
      throw e;
    }
  }
  const save = (c, id, data) => write(c, id, async rows => {
    const old = rows.get(id), next = dense(data);
    if (old && isDeepStrictEqual(old.data, next)) { used.writes--; mine(c).set(id, old.revision); return; }
    const row = old ? await site.patch(c, id, patchOf(old.data, next), old.revision) : await site.create(c, id, next);
    rows.set(id, row); mine(c).set(id, row.revision);
  });
  const drop = (c, id) => write(c, id, async rows => { const old = rows.get(id); if (!old) { used.writes--; return; } try { await site.remove(c, id, old.revision); } catch (e) { if (e.code !== 'missing') throw e; } rows.delete(id); mine(c).delete(id); });
  const settled = async work => { for (let i = 0; i < 5; i++) if (await work()) return; throw new SiteError('changed', 'Somebody keeps changing the same rows.'); };
  const notice = text => { const list = store.siteState('notices') ?? []; store.siteState('notices', [{ at: new Date(now()).toISOString(), text }, ...list].slice(0, 20)); log(text); };
  const hiddenTags = () => new Set(store.all('SELECT subject FROM hidden').map(h => tagOf(h.subject)));
  const ours = r => r.createdBy === writer || former.has(r.createdBy);
  const names = (row, tags) => Array.isArray(row?.data?.needs) && row.data.needs.some(t => tags.has(t));

  // The state row says that this PC is here, what the printer reports, and whether orders can work.
  const state = (more = {}) => ({ type: 'pc', seen: new Date(now()).toISOString(), owner_known: Boolean(owner), owner: owner && tagOf(owner), trusted: Boolean(self && self !== owner), blocked: blocked || null, machine: machine(live()), ...more });
  async function start() {
    if (started) return;
    // A fresh row tells who this program is on the site. If it were Yarden, a row by Yarden would prove nothing.
    const known_ = store.siteState('accounts') ?? [], others = new Set([(await known('desk')).get('stock')?.createdBy].filter(Boolean)); // only the PC writes this row; Yarden's page also writes to prints
    await settled(() => drop('desk', 'pc')); await settled(() => save('desk', 'pc', state()));
    const by = (await known('desk')).get('pc')?.createdBy; if (!by) throw new SiteError('unreachable', 'The site did not say who wrote the row.');
    // The rows and hides of the earlier account would look like somebody else's, and lose their protection. A person has to say that the change is meant.
    const before = known_.length ? known_ : [...others].filter(a => a !== by);
    if (before.length && before[0] !== by && !newAccount) {
      await settled(() => save('desk', 'pc', state({ stopped: new Date(now()).toISOString() })));
      throw new SiteError('account', `The sync signs in with another account than before (now ${by}, before ${before.join(', ')}). Only the status row was written. If this is meant, run \`once --new-account\`: the rows and hides of the earlier account then count as our own. Else sign in with the earlier account.`);
    }
    store.siteState('accounts', [by, ...before.filter(a => a !== by)]); former = new Set(before.filter(a => a !== by));
    writer = by; self ??= by; beat = now(); started = true;
    await settled(() => save('desk', 'pc', state()));
  }
  // An older store may have lost a hide. The owner's side of the site still has it, and only a later "show" takes it back.
  async function remembered() {
    for (const r of (await known('desk')).values()) {
      if (!r.id.startsWith('hide-') || !ours(r) || typeof r.data.subject !== 'string' || r.id !== `hide-${tagOf(r.data.subject)}` || store.isHidden(r.data.subject)) continue;
      if (!((store.get('SELECT at FROM shown WHERE subject=?', r.data.subject)?.at ?? '') >= String(r.data.at))) { store.hide(r.data.subject, true, 'the site remembered it'); notice('This store did not know a hide that the site remembers. It is hidden again.'); }
    }
  }
  const verified = () => Boolean(owner && self && self !== owner);
  // Applies what is new. A hide that nobody can check yet goes into the store as unverified: it counts until the owner decides, also after a withdraw.
  async function orders(pictures) {
    const open = await all('orders', { sort: 'createdAt', dir: 'asc' }), receipts = new Map(); let applied = 0;
    for (const o of open) {
      if (!verified()) { if (waits(o)) store.hide(o.data.subject, true, UNSURE + o.id); continue; }
      const old = store.get('SELECT * FROM orders WHERE id=?', o.id), request = !old && o.data.kind === 'idea' ? (await all('requests')).find(x => x.id === o.data.subject) ?? null : null;
      let r;
      try { r = apply(store, o, { owner, now: now(), pictures, request }); } catch (e) {
        // One order that this PC cannot carry out never stops the others. A hide still keeps its print offline.
        const tries = (stuck.get(o.id) ?? 0) + 1; stuck.set(o.id, tries); log(`Order ${o.id} failed (${tries} of 3): ${e.message.split('\n')[0]}`);
        if (o.data?.kind === 'hide' && o.createdBy === owner && typeof o.data.subject === 'string') store.hide(o.data.subject, true, UNSURE + o.id);
        if (tries < 3) continue;
        r = setAside(store, o); notice('One order could not be carried out and was set aside. Its receipt says so.');
      }
      if (r.kind === 'hide' && r.state === 'refused' && r.made_by !== owner && store.get('SELECT 1 AS n FROM hidden WHERE subject=? AND by=?', r.subject, UNSURE + o.id)) store.hide(r.subject, false, 'the PC');
      if (!old) { applied++; if (r.kind === 'hide' && r.state === 'refused' && r.made_by !== owner) notice('Another account tried to hide a print. The print is visible again.'); else log(`Order ${read(o).kind}: ${r.state}. ${r.message}`); }
      receipts.set(o.id, { row: o, r });
    }
    return { open: open.length, applied, receipts };
  }
  // Is there an order that this pass has not seen? Then stop writing, apply it first.
  // Orders of other accounts change nothing, so they can wait for the next pass and never keep this one from ending.
  const news = async () => (await all('orders', { sort: 'createdAt', dir: 'desc' })).some(o => (verified() ? o.createdBy === owner && !stuck.has(o.id) && !store.get('SELECT id FROM orders WHERE id=?', o.id) : waits(o)));
  const stuck = new Map(); // order → how often it failed
  // A hide that is not in the store yet. A later "show" on this PC has decided it already.
  const waits = o => o.data?.kind === 'hide' && typeof o.data.subject === 'string' && o.data.subject.length <= 130 && !store.isHidden(o.data.subject) && !(Date.parse(store.get('SELECT at FROM shown WHERE subject=?', o.data.subject)?.at) >= Number(new Date(o.createdAt)));
  async function receipts(done, want) {
    const old = at => now() - Date.parse(at) > KEEP_ORDERS_MS, form = r => ({ type: 'receipt', order: r.id, kind: r.kind, subject: r.subject, state: r.state, message: r.message, at: r.at }), rows = await known('desk');
    for (const r of store.all('SELECT * FROM orders')) if (!old(r.at)) want.set(`order-${r.id}`, form(r));
    for (const [id, { row, r }] of done.receipts) {
      if (old(r.at) && rows.has(`order-${id}`)) { try { await site.remove('orders', id, row.revision); used.writes++; } catch (e) { if (e.code !== 'missing') throw e; } } else want.set(`order-${id}`, form(r));
    }
  }

  // The public rows. A hide always goes through; any other big removal waits for a person, because an empty or old store looks the same.
  async function publish(open) {
    const hidden = hiddenTags(), want = { pictures: open.pictures, prints: open.prints }, prints = await known('prints'), pictures = await known('pictures');
    const gone = [...pictures.values()].map(r => ['pictures', r]).concat([...prints.values()].map(r => ['prints', r])).filter(([c, r]) => !want[c].has(r.id));
    const expected = ([c, r]) => !ours(r) || names(r, hidden) || (c === 'prints' && (r.id === 'now' || r.id.startsWith('gone-'))) || (c === 'pictures' && open.prints.has(r.data.print));
    const doubt = gone.filter(g => !expected(g)), total = [...pictures.values(), ...prints.values()].filter(r => ours(r) && r.id !== 'now').length;
    blocked = !allowDelete && doubt.length * 4 > total ? doubt.length : 0;
    for (const [c, r] of gone) if (!(blocked && doubt.some(d => d[1] === r))) if (!(await drop(c, r.id))) return false;
    for (const c of ['pictures', 'prints']) for (const [id, data] of want[c]) {
      // A new row may belong to a print that was hidden a moment ago.
      if (!(await known(c)).has(id) && (await news())) return false;
      if (!(await save(c, id, data))) return false;
    }
    return true;
  }
  async function pass() {
    const before = { ...used }, pictures = copies(store, { released, ...(convert && { convert }) }), report = live(); let applied = 0, done, open; refused = [];
    for (const c of ['desk', 'prints', 'pictures', 'previews']) await relist(c);
    // Judge what others did before this pass writes anything.
    const others = ['prints', 'pictures', 'desk', 'previews'].flatMap(c => [...mine(c)].filter(([id, revision]) => seen.get(c).get(id)?.revision !== revision).map(([id]) => [c, id, wasNeeds.get(`${c}/${id}`)]));
    await start(); await remembered();
    const quiet = report?.link !== 'live';
    for (let round = 0; ; round++) {
      done = await orders(pictures); applied += done.applied;
      open = publicRows(store, { live: report, records, ...(prose && { prose }) });
      // The running print keeps its last row when the printer is silent: the page then says when that was. A minute is the fastest it changes.
      const last = store.siteState('now'), hidden = hiddenTags(), keep = last && !last.needs?.some(t => hidden.has(t)) && (quiet ? !(last.job && store.get("SELECT 1 AS n FROM jobs WHERE id=? AND status IN ('finished','failed','cancelled')", last.job)) : open.prints.has('now') && now() - liveAt < LIVE_MS - 2e3);
      if (keep) open.prints.set('now', last.data); else if (open.prints.has('now')) { liveAt = now(); const data = open.prints.get('now'), job = report.job && store.get('SELECT id FROM jobs WHERE id=? OR external=?', report.job, report.job)?.id; store.siteState('now', { data, needs: data.needs ?? [], job: job ?? null }); }
      if ((await publish(open)) && !(await news())) break;
      if (round === 4) throw new SiteError('changed', 'The site keeps changing.');
    }
    const lost = others.filter(([c, id, needs]) => !(c === 'desk' && id === 'pc') && !needs?.some(t => hiddenTags().has(t)));
    if (lost.length) notice(`Somebody else changed or removed ${lost.length} ${lost.length === 1 ? 'row' : 'rows'} of the site. The PC wrote them again.`);
    if (blocked) log(`${blocked} public rows are not in this store. They stay online. Look at the store; if this is right, run once with --allow-delete.`);
    const own = deskRows(store, { pictures, records }), withheld = [...open.withheld, ...refused];
    own.desk.set('withheld', { type: 'withheld', places: withheld.slice(0, 50) }); own.desk.set('notices', { type: 'notices', items: store.siteState('notices') ?? [] });
    await receipts(done, own.desk);
    for (const c of ['desk', 'previews']) await settled(async () => {
      for (const id of [...(await known(c)).keys()]) if (!own[c].has(id) && !(c === 'desk' && id === 'pc') && !blocked && !(await drop(c, id))) return false;
      for (const [id, data] of own[c]) if (!(await save(c, id, data))) return false;
      return true;
    });
    store.siteState('names', [...new Set([...(store.siteState('names') ?? []), ...open.names.map(n => `${n.field}: ${n.value}`)])]);
    const busy = ['printing', 'paused', 'preparing'].includes(report?.state) && !quiet, pc = (await known('desk')).get('pc');
    if (now() - beat >= (busy ? LIVE_MS - 2e3 : BEAT_MS - 2e3) || applied || pc?.revision !== mine('desk').get('pc') || pc.data.blocked !== (blocked || undefined) || !isDeepStrictEqual(dense(machine(report)).link, pc.data.machine?.link)) { await settled(() => save('desk', 'pc', state())); beat = now(); }
    for (const c of ['prints', 'pictures']) for (const [id, r] of await known(c)) wasNeeds.set(`${c}/${id}`, r.data.needs);
    return { open: done.open, applied, writes: used.writes - before.writes, reads: used.reads - before.reads, withheld, blocked, restored: lost.length };
  }
  const wasNeeds = new Map();
  // The way back. Orders are applied first, so a hide is never lost. The store keeps everything.
  async function withdraw() {
    seen.clear(); await start(); await remembered(); const done = await orders(copies(store, { released, ...(convert && { convert }) })); let removed = 0;
    for (const c of ['prints', 'pictures', 'previews', 'orders', 'desk']) await settled(async () => { for (const id of [...(await relist(c)).keys()]) { if (!(await drop(c, id))) return false; removed++; } return true; });
    started = false; return { removed, waiting: verified() ? 0 : done.open };
  }
  return { pass, withdraw, used, stop: async () => { if (started) await save('desk', 'pc', state({ stopped: new Date(now()).toISOString() })).catch(() => {}); }, forget: () => seen.clear() };
}

const repo = resolve(import.meta.dirname, '../..');
export function archive(root = repo) {
  const load = f => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
  const prints = load('prints.json').filter(p => p.job); if (new Set(prints.map(p => p.job)).size !== prints.length) throw Error('Two records in data/prints.json name the same job.');
  return { records: new Map(prints.map(p => [p.job, p.id])), released: new Set(Object.values(load('published.json'))) };
}
// The release asks this store when its last pass was, for which card and in which folder. A copy of the store has another folder.
export const passed = (store, card, r, at = Date.now()) => store.siteState('pass', r && { at: new Date(at).toISOString(), card, home: realpathSync.native(store.home), blocked: r.blocked });
// When `watch` gives up. Only what a person has to change ends it. Rows that keep changing and a lost line only make it wait longer.
export function after(e, failed) {
  if (!(e instanceof SiteError) || ['approval', 'refused', 'account'].includes(e.code)) return { stop: true };
  if (['changed', 'exists'].includes(e.code)) return { stop: false, wait: Math.min(5 * 60e3, 5e3 * 2 ** (failed - 1)) };
  if (e.code === 'unreachable') return { stop: false, wait: Math.min(15 * 60e3, LIVE_MS * 2 ** (failed - 1)) };
  return failed > 5 ? { stop: true } : { stop: false, wait: 5e3 };
}
export function settings(home) {
  const f = join(home, 'site.json'); if (!existsSync(f)) return {};
  let v; try { v = JSON.parse(readFileSync(f, 'utf8')); } catch { throw Error('site.json in LAB_HOME is broken. Run setup with --card and --owner again after you moved it away.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v) || ['card', 'owner'].some(k => v[k] !== undefined && (typeof v[k] !== 'string' || !v[k].trim()))) throw Error('site.json in LAB_HOME is broken: card and owner must be text.');
  return v;
}
// One sync for each store. The system frees a database lock when the process ends, also after a crash, so nothing has to be cleaned up.
export function lock(home) {
  const db = new DatabaseSync(join(home, 'site-lock.db'));
  try { db.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE'); } catch (e) { db.close(); if (/locked|busy/i.test(e.message)) throw Error('Another sync runs already for this store.'); throw e; }
  return () => { try { db.exec('ROLLBACK'); } finally { db.close(); } };
}

async function main() {
  const { values: v, positionals: [mode = 'help'] } = parseArgs({ allowPositionals: true, options: { card: { type: 'string' }, owner: { type: 'string' }, preview: { type: 'string' }, 'allow-delete': { type: 'boolean' }, 'new-account': { type: 'boolean' } } });
  const home = HOME(), file = join(home, 'site.json');
  if (!['once', 'watch', 'plan', 'setup', 'withdraw'].includes(mode)) { console.log('Use once, watch, plan, setup or withdraw. docs/one-site.md explains them.'); if (mode !== 'help') process.exitCode = 1; return; }
  const set = settings(home);
  if (mode === 'setup') {
    const next = { ...set, ...(v.card && { card: v.card }), ...(v.owner && { owner: v.owner }) };
    writeFileSync(`${file}.part`, JSON.stringify(next, null, 2) + '\n'); renameSync(`${file}.part`, file);
    return console.log(`Saved. Card: ${next.card ?? 'missing'}. Owner: ${next.owner ? 'set' : 'missing'}.`);
  }
  if (v['allow-delete'] && mode !== 'once') throw Error('--allow-delete works with once only.');
  if (v['new-account'] && mode !== 'once') throw Error('--new-account works with once only.');
  // A preview has made-up people. Their orders must never reach the real store.
  if (v.preview && !process.env.LAB_HOME) throw Error('A preview needs its own LAB_HOME with a copy of the store.');
  const store = openStore(home); let free = () => {};
  try {
    const live = await liveOf(store);
    if (mode === 'plan') {
      const p = publicRows(store, { live: live(), records: archive().records }), before = new Set(store.siteState('names') ?? []);
      return console.log(JSON.stringify({ read_these_new_names: p.names.filter(n => !before.has(`${n.field}: ${n.value}`)), withheld: p.withheld, renamed_ids: store.all('SELECT id FROM jobs').filter(j => publicId(j.id) !== j.id).map(j => [j.id, publicId(j.id)]), pictures: [...p.pictures.keys()], prints: Object.fromEntries(p.prints) }, null, 2));
    }
    if (!v.preview && !set.card) throw Error('The site is not set. Run setup first.');
    free = lock(home);
    const say = s => console.log(`${new Date().toISOString().slice(0, 19)}Z ${s}`), run = sync({ store, site: v.preview ? preview(v.preview) : kitshn(set.card, { env: loginEnv(home) }), owner: set.owner, ...archive(), live, log: say, allowDelete: v['allow-delete'], newAccount: v['new-account'] });
    if (mode === 'withdraw') { if (!v.preview) store.siteState('pass', null); const r = await run.withdraw(); return say(`${r.removed} rows removed.${r.waiting ? ` ${r.waiting} orders were never applied, because the owner is not set. Their hides stay in the store until Yarden decides.` : ''} The store is unchanged. The pages show the archive alone.`); }
    if (!set.owner) say('The owner is not set, so orders wait. The signed-in page shows the ID.');
    let stop = new AbortController(), lastOrder = 0, failed = 0;
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => stop.abort());
    for (;;) {
      let wait = LIVE_MS;
      try {
        const r = await run.pass(); failed = 0; if (!v.preview) passed(store, set.card, r); if (r.applied) lastOrder = Date.now();
        if (mode === 'once' || r.writes) say(`${r.writes} written, ${r.reads} read, ${r.applied} orders applied${r.withheld.length ? `, ${r.withheld.length} withheld` : ''}`);
        if (mode === 'once') { for (const w of r.withheld) say(`Withheld: ${w}`); if (r.blocked) process.exitCode = 1; }
        if (Date.now() - lastOrder < 10 * 60e3) wait = SOON_MS;
      } catch (e) {
        const next = after(e, ++failed); if (mode === 'once' || next.stop) throw e;
        wait = next.wait; say(`${e.code}: ${e.message.split('\n')[0]} Next try in ${Math.round(wait / 1e3)} s.`);
      }
      if (mode === 'once' || stop.signal.aborted) break;
      await pause(wait, null, { signal: stop.signal }).catch(() => {});
      if (stop.signal.aborted) break;
    }
    if (mode === 'watch') await run.stop();
  } finally { free(); store.close(); }
}
if (import.meta.main) await main().catch(e => { console.error(e.message); process.exitCode = e.code === 'approval' ? 3 : 1; });
