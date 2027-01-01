#!/usr/bin/env node
// What only the live site can prove, in this order. Run it after a release, with `watch` stopped:
//   node lab/web/live-check.mjs            all steps
//   node lab/web/live-check.mjs 3 4        only these
//   node lab/web/live-check.mjs 6 --wait 90   minutes to wait for the phone in step 6
//   node lab/web/live-check.mjs cleanup    remove made-up data that a crash left behind
// It writes made-up rows and one made-up print named "check-…", and removes them at the end, also after a failure.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { recordsOf } from '../../tools/hidden.mjs';
import { HOME, openStore } from '../store.mjs';
import { liveOf } from './live.mjs';
import { loginEnv } from './login.mjs';
import { tagOf } from './public.mjs';
import { archive, kitshn, lock, passed, preview, settings, sync } from './sync.mjs';

// Letters only: the privacy filter takes a mix of letters and digits for a serial number and renames the row.
export const letters = n => [...String(n)].map(d => 'abcdefghij'[d]).join('');
const ALL = ['prints', 'pictures', 'desk', 'previews', 'orders'];
const must = (ok, text) => { if (!ok) throw Error(text); };
const every = async (site, c, limit = 10) => { const rows = []; let cursor = null; do { const p = await site.list(c, { limit, ...(cursor && { cursor }) }); rows.push(...p.rows); cursor = p.cursor; } while (cursor); return rows; };
const failing = async work => { try { await work(); return 'nothing'; } catch (e) { return e.code ?? e.message; } };

// ctx: site (the account of the sync), store, owner, origin, comments, get (signed out), pass, withdraw, access, say, waitMs, stepMs
export const visible = async ({ origin, get }) => {
  const out = [];
  for (let after = ''; ;) {
    const r = await get(`${origin}/_kitshn/query/lab`, { method: 'POST', headers: { origin, 'x-kitshn-requested': '1', 'content-type': 'application/json' }, body: JSON.stringify({ params: { after } }) });
    must(r.status === 200, `The public query answered ${r.status}.`);
    const { rows } = await r.json(); out.push(...rows.map(x => x.id)); if (rows.length < 200) return out; after = rows.at(-1).id;
  }
};
export const STEPS = {
  1: ['The site says who wrote a row, and the sync is not Yarden', async c => {
    must(c.owner, 'Run setup --owner first.'); const id = `check-${c.stamp}`, made = await c.site.create('desk', id, { type: 'check' }), row = (await every(c.site, 'desk')).find(r => r.id === id);
    must(made?.createdBy && row?.createdBy === made.createdBy, 'The site does not say who wrote a row. No order can work.'); must(c.site.self || made.createdBy !== c.owner, 'The sync signs in as Yarden. Give it its own account.');
  }],
  2: ['The rights on the archive card', async c => {
    const text = await c.access(); c.say(text.trim()); must(!/site\.(?:import|\*)/.test(text), 'Somebody may call site.import and could forge orders of Yarden. Take that right away.');
    return 'Look at the list above: the sync has release.deploy, site.configure, site.rows_list and site.rows_mutate, and nobody else may change rows without a reason.';
  }],
  3: ['A signed-out visitor reads no collection', async c => {
    for (const name of ALL) { const r = await c.get(`${c.origin}/_kitshn/data/${name}`); must([401, 403].includes(r.status), `${name} answered ${r.status} to a visitor.`); }
    return 'By hand: sign in with an account without control and open /#desk. It must show the ordinary page.';
  }],
  4: ['The refusals of the site are understood', async c => {
    const id = `check-${c.stamp}-error`; const row = await c.site.create('desk', id, { type: 'check', n: 1 }), wrong = row.revision.replace(/.$/, x => (x === '0' ? '1' : '0'));
    const got = { exists: await failing(() => c.site.create('desk', id, { type: 'check' })), changed: await failing(() => c.site.patch('desk', id, { n: 2 }, wrong)), missing: await failing(() => c.site.remove('desk', `${id}-none`, row.revision)), invalid: await failing(() => c.site.create('orders', id, { kind: 'check', subject: id, unknown: 'field' })) };
    const bad = Object.entries(got).filter(([want, code]) => want !== code); must(!bad.length, `Expected and got: ${bad.map(b => b.join(' → ')).join(', ')}. Correct the patterns in kitshn() of sync.mjs.`);
  }],
  5: ['A list comes in pages without a gap', async c => {
    const ids = Array.from({ length: 12 }, (_, i) => `check-${c.stamp}-page-${i}`); for (const id of ids) await c.site.create('previews', id, { type: 'check' });
    const seen = (await every(c.site, 'previews', 5)).map(r => r.id); must(new Set(seen).size === seen.length, 'A row came twice.'); must(ids.every(id => seen.includes(id)), 'A row is missing.');
  }],
  6: ['A hide from the phone while the PC is off', async c => {
    const id = `check-${c.stamp}-print`; c.store.put('jobs', { id, title: 'Made-up print for a check', printer: 'none', status: 'finished', started_at: '2020-01-01', provenance: { note: 'live-check.mjs, not a real print' } });
    await c.pass(); must((await visible(c)).includes(id), 'The made-up print did not go online.'); const notices = JSON.stringify(c.store.siteState('notices'));
    c.say(`On the phone, signed in as Yarden: open ${c.origin}/#desk/${id}, press "Hide this print" and confirm. The sync is off now. Waiting up to ${Math.round(c.waitMs / 60e3)} minutes.`); await c.asked?.(id);
    let order; for (const end = Date.now() + c.waitMs; !order && Date.now() < end; await pause(c.stepMs)) order = (await every(c.site, 'orders', 200)).find(o => o.data.kind === 'hide' && o.data.subject === id);
    must(order, 'No hide arrived.'); must(order.createdBy === c.owner, 'The hide came from another account than the owner in site.json.');
    for (const end = Date.now() + 15e3; (await visible(c)).includes(id) && Date.now() < end;) await pause(c.stepMs / 2);
    must(!(await visible(c)).includes(id), 'The phone did not remove the row by itself.'); await c.pass(); must(!(await visible(c)).includes(id), 'The sync brought the print back.');
    must(c.store.isHidden(id) && !c.store.unsure(id), 'The store does not know the hide.'); must(JSON.stringify(c.store.siteState('notices')) === notices, 'The sync reported the hide as a foreign change.');
  }],
  7: ['A hidden record is gone from the published files', async c => {
    const hidden = recordsOf(c.store.db, c.prints); if (!hidden.length) return 'SKIPPED: no record of the archive is hidden. Run step 7 again after the first release that leaves one out.';
    const files = of => of.flatMap(p => p.media.flatMap(x => [x.file, x.poster].filter(Boolean))), kept = new Set(files(c.prints.filter(p => !hidden.includes(p.id)))), text = async url => { const r = await c.get(url); must(r.status === 200, `${url} answered ${r.status}.`); return r.json(); };
    const catalog = await text(`${c.origin}/catalog.json`), topics = await text(`${c.comments}/topics.json`);
    for (const id of hidden) { must(!catalog.prints.some(p => p.id === id), `${id} is still in the catalog. Make a release.`); must(!topics.some(t => t === `print-${id}` || t.startsWith(`media-${id}-`)), `${id} is still a topic of the comments.`); }
    for (const f of files(c.prints.filter(p => hidden.includes(p.id)))) if (!kept.has(f)) { const r = await c.get(`${c.origin}/${f}`); must(r.status === 404, `${f} answered ${r.status}.`); }
  }],
  8: ['Withdraw, and back again', async c => {
    const own = ids => ids.filter(id => id !== 'now' && !id.startsWith('check-')).sort(), before = own(await visible(c)); await c.withdraw(); must((await visible(c)).length === 0, 'Public rows are left after withdraw.');
    for (const name of ALL) must((await c.site.list(name, { limit: 5 })).rows.length === 0, `${name} is not empty after withdraw.`);
    await c.pass(); const after = await visible(c); must(JSON.stringify(own(after)) === JSON.stringify(before), 'Other rows came back than before.'); must(!after.some(id => id.startsWith('check-') && c.store.isHidden(id)), 'A hidden print came back.');
  }],
};
export async function cleanup(c) {
  const tags = new Set(c.store.all("SELECT id FROM jobs WHERE id LIKE 'check-%'").map(j => `hide-${tagOf(j.id)}`));
  for (const name of ALL) for (const r of await every(c.site, name, name === 'orders' || name === 'desk' ? 200 : 10)) if (/^(?:job-)?check-/.test(r.id) || tags.has(r.id) || /^check-/.test(r.data?.subject ?? '')) await c.site.remove(name, r.id, r.revision);
  const db = c.store.db; db.exec('BEGIN IMMEDIATE');
  try {
    db.exec("DELETE FROM order_content WHERE id IN (SELECT id FROM orders WHERE subject LIKE 'check-%'); DELETE FROM orders WHERE subject LIKE 'check-%'; DELETE FROM hidden WHERE subject LIKE 'check-%'; DELETE FROM shown WHERE subject LIKE 'check-%'; DELETE FROM jobs WHERE id LIKE 'check-%'; COMMIT");
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  const names = c.store.siteState('names'); if (names) c.store.siteState('names', names.filter(n => !/check-|Made-up print for a check/.test(n)));
}
export async function check(c, wanted = Object.keys(STEPS)) {
  try {
    for (const n of wanted) { const [name, work] = STEPS[n]; c.say(`${n}. ${name}`); const note = await work(c); if (note) c.say(`   ${note}`); if (!note?.startsWith('SKIPPED')) c.say('   Passed.'); }
  } finally { await cleanup(c); c.say('The made-up data is removed.'); }
}

async function main() {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { wait: { type: 'string' }, preview: { type: 'string' } } }), wanted = positionals.length ? positionals : Object.keys(STEPS);
  if (wanted.some(n => n !== 'cleanup' && !Object.hasOwn(STEPS, n))) throw Error('Name steps 1 to 8, or cleanup.');
  if (v.preview && !process.env.LAB_HOME) throw Error('A preview needs its own LAB_HOME with a copy of the store.');
  const home = HOME(), set = settings(home); if (!v.preview && (!set.card || !set.owner)) throw Error('Run setup with --card and --owner first.');
  const free = lock(home), store = openStore(home);
  try {
    const site = v.preview ? preview(v.preview) : kitshn(set.card, { env: loginEnv(home) }), make = async () => sync({ store, site, owner: set.owner, ...archive(), live: await liveOf(store), log: s => console.log(`   ${s}`) });
    const c = {
      site, store, owner: set.owner, stamp: letters(Date.now()), origin: v.preview ?? 'https://prints.yarden-zamir.com', comments: 'https://print-comments.yarden-zamir.com', get: (url, o) => fetch(url, { ...o, signal: AbortSignal.timeout(20e3) }), say: s => console.log(s), waitMs: Number(v.wait ?? 10) * 60e3, stepMs: 5e3,
      prints: JSON.parse(readFileSync(join(resolve(import.meta.dirname, '../..'), 'data/prints.json'), 'utf8')),
      pass: async () => { const r = await (await make()).pass(); if (!v.preview) passed(store, set.card, r); must(!r.blocked, `${r.blocked} public rows are not in this store. Look at it first.`); }, withdraw: async () => (await make()).withdraw(),
      access: async () => { const r = spawnSync('kitshn', ['access', set.card], { encoding: 'utf8' }); must(r.status === 0, `kitshn access failed: ${(r.stderr || '').trim().split('\n')[0]}`); return r.stdout; },
    };
    if (wanted.includes('cleanup')) await cleanup(c); else await check(c, wanted);
    await c.pass();
  } finally { store.close(); free(); }
}
if (import.meta.main) await main().catch(e => { console.error(`FAILED: ${e.message}`); process.exitCode = 1; });
