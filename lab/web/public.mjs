// What the public site gets from the private store. FIELDS in site/archive/fields.js is the whole list. A row that breaks it stays off the site and is reported.
// Unknown values are left out, and the page says that they are unknown. Free words and pictures need Yarden's Publish.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { FIELDS, WITHHELD, isPrivate, shaped } from '../../site/archive/fields.js';
import { benchmark, foreseen, record, result } from './foresight.mjs';
import { num, plans } from './reports.mjs';

export { FIELDS, WITHHELD, isPrivate, shaped };
export function row(data, withheld = []) {
  if (!Object.hasOwn(FIELDS, data?.type)) throw Error(`Not public: rows of type ${data?.type}.`);
  return shaped(FIELDS[data.type], data, '', withheld);
}

export const sha = v => createHash('sha256').update(v).digest('hex');
// Paths and addresses never leave, also not to the owner's side of the site.
export const clean = v => (typeof v === 'string' ? v.replace(/(?:[a-z]:)?(?:[\\/][\w .@-]+){2,}/gi, '[file]').replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[address]').slice(0, 2000) : v ?? null);
// Yarden agrees to words as the Desk shows them, so exactly these words become public. The page makes the same hash from what it displays.
export const shownWords = job => (job.outcome || job.story ? { summary: clean(job.outcome) ?? '', story: clean(job.story) ?? '' } : null);
export const wordsOf = job => { const w = shownWords(job); return w && sha(JSON.stringify([w.summary, w.story])); };
// The same for a hidden print or design that becomes visible again: what it is, by the name and day on the screen.
export const showOf = (kind, x) => sha(JSON.stringify(kind === 'design' ? ['design', clean(x.title) ?? ''] : ['print', clean(x.title) ?? '', x.started_at ?? x.ended_at ?? x.created_at ?? '']));
export const questionOf = q => sha(JSON.stringify([clean(q.text), q.options]));

// Every ID on the site comes from here. The site takes 64 of [A-Za-z0-9_-]; an ID of the store may be longer, hold other signs, look private or be one of our own names.
export const tagOf = subject => sha(String(subject)).slice(0, 20);
export function publicId(raw, prefix = '') {
  const secret = isPrivate(raw);
  if (!secret && /^[A-Za-z0-9_-]+$/.test(raw) && prefix.length + raw.length <= 64 && (prefix || !/^(?:now$|foresight$|plans-|gone-|row-)/.test(raw))) return prefix + raw;
  return `${prefix}${secret ? 'row' : raw.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 63 - 13 - prefix.length)}-${sha(raw).slice(0, 12)}`;
}
const published = (store, subject, item) => store.get('SELECT sha FROM published WHERE subject=? AND item=?', subject, item)?.sha ?? null;
export const picturesOf = (store, subject) => store.all("SELECT item,sha FROM published WHERE subject=? AND item LIKE 'picture:%' ORDER BY at,item", subject);
const designOf = (store, job) => { const v = job.version && store.get('SELECT * FROM versions WHERE id=?', job.version); return { version: v ?? null, design: v ? store.get('SELECT * FROM designs WHERE id=?', v.design) : null }; };
const plansId = version => `plans-${tagOf(version)}`; // the ID of a design stays private
const needsOf = (job, design) => [job && tagOf(job.id), design && tagOf(design.id)].filter(Boolean);
export const hiddenPrint = (store, job) => store.isHidden(job.id, designOf(store, job).design?.id);
const lastEvent = (store, job, kind) => store.get('SELECT data FROM events WHERE job=? AND kind=? ORDER BY id DESC LIMIT 1', job, kind)?.data ?? null;
export const fitOf = (store, job) => lastEvent(store, job, 'fit')?.fit ?? null;
export const defectsOf = (store, job) => [...new Set(store.all("SELECT data FROM events WHERE job=? AND kind='defect' ORDER BY id", job).map(e => e.data.what).filter(Boolean))];
export const pictureId = (job, item) => `${publicId(job).slice(0, 40)}-${sha(`${job} ${item.replace('picture:', '')}`).slice(0, 20)}`;

const first = v => (Array.isArray(v) ? v[0] : v);
function print(store, j, record) {
  const { version, design } = designOf(store, j), s = j.slice ? store.get('SELECT * FROM slices WHERE id=?', j.slice) : null, q = s?.settings ?? {};
  const checks = [j.id, j.version, j.slice].filter(Boolean).flatMap(id => store.checksOf(id)), source = design?.meta.source, compared = version && plans(store, version.id);
  const shown = wordsOf(j) !== null && published(store, j.id, 'words') === wordsOf(j);
  // The purge comes from the G-code. The slicer reports support only for plates of the planner.
  return {
    type: 'print', needs: needsOf(j, design), record: record && publicId(record), title: j.title, design: design?.title, version: version?.label, status: j.status, result: j.status === 'cancelled' ? null : result(store, j), started: j.started_at, ended: j.ended_at,
    seconds: { planned: s?.seconds ?? j.estimated_s, real: j.actual_s, paused: j.paused_s }, grams: j.grams, grams_from: j.grams === null ? null : /estimate/.test(j.provenance.grams ?? '') ? 'estimate' : /measured|weighed/.test(j.provenance.grams ?? '') ? 'measured' : null,
    filaments: j.filaments.map(f => ({ material: f.material, hex: f.hex, grams: f.grams, metres: f.metres })), waste: s && { purge: s.purge_g, support: s.support_g, changes: s.changes },
    layers: j.layers ?? s?.layers, layer: j.layer, plate: s?.label,
    settings: s && { layer: first(q.layer_height), first_layer: first(q.initial_layer_print_height), walls: first(q.wall_loops), infill: first(q.sparse_infill_density), pattern: first(q.sparse_infill_pattern), support: typeof q.support === 'boolean' ? q.support : first(q.enable_support), support_type: (q.support === true || first(q.enable_support) === '1') ? first(q.support_type) : null, sequence: first(q.print_sequence), bed: first(q.curr_bed_type), brim: first(q.brim_type), nozzle: first(q.nozzle_diameter), prime_tower: first(q.enable_prime_tower) },
    defects: defectsOf(store, j.id), fit: fitOf(store, j.id), checks: checks.map(c => ({ name: c.name.replaceAll('-', ' '), status: c.status, value: c.value, limit: c.limit_value, unit: c.unit, physical: c.detail.physical === true })),
    predictions: foreseen(store, j).map(p => ({ by: p.by && publicId(p.by), alarm: p.alarm, p: p.p, range: p.range.every(x => x !== null) ? p.range : [], basis: p.basis && { failed: p.basis.failed, prints: p.basis.prints }, at: p.at, timing: p.timing })),
    source: source && { title: source.title, by: source.by, url: source.url, license: source.license }, plans: compared?.plans.length ? plansId(version.id) : null,
    words: shown ? shownWords(j) : null, pictures: picturesOf(store, j.id).map(p => pictureId(j.id, p.item)),
  };
}
function comparison(store, id, jobs) {
  const p = plans(store, id), v = store.get('SELECT * FROM versions WHERE id=?', id), d = store.get('SELECT * FROM designs WHERE id=?', v.design), plan = x => x && publicId(x);
  return { type: 'plans', needs: [tagOf(d.id), ...jobs.map(j => tagOf(j.id))], design: d.title, version: v.label, at: p.at, recommended: plan(p.recommended), rejected: p.rejected.length, plans: p.plans.map(x => ({ id: plan(x.id), mode: x.mode, variant: x.variant, seconds: x.seconds, grams: x.grams, changes: x.changes, purge: x.purge_g, tower: x.tower_g, support: x.support_g, waste: x.waste_g, strength: x.strength, finish: x.finish, risk: x.risk, best: x.pareto, settings: x.settings && Object.fromEntries(Object.keys(recipe).map(k => [k, x.settings[k]])) })) };
}
const recipe = FIELDS.plans.plans[0].settings, counts = FIELDS.foresight.record[0];
const tally = c => Object.fromEntries(Object.keys(counts).filter(k => k !== 'by').map(k => [k, c[k]]));
// The words of the failure test come only from the copy in this repository, which a person read before the commit. The numbers come from the report.
export const committed = () => JSON.parse(readFileSync(new URL('../../data/failure-test.json', import.meta.url), 'utf8'));
function tested(store, open, prose, lost) {
  const ids = new Set(open.map(j => j.id)), b = benchmark(store, id => ids.has(id)), r = record(store, id => ids.has(id));
  if (!b && !r.by.length) return null;
  const said = b && { title: b.title, not_proven: b.not_proven, methods: Object.fromEntries(b.methods.map(m => [m.id, { title: m.title, kind: m.kind, limits: m.limits, notes: m.notes.map(n => n.text) }])) };
  if (b && b.title !== prose.title || !isDeepStrictEqual(b?.not_proven ?? [], prose.not_proven)) lost.push('foresight: the report has other words than data/failure-test.json');
  for (const [id, m] of Object.entries(said?.methods ?? {})) if (!isDeepStrictEqual(m, prose.methods[id])) lost.push(`foresight: method ${id} has other words than data/failure-test.json`);
  const cases = b?.cases.filter(c => c.job) ?? [], used = open.filter(j => cases.some(c => c.job === j.id) || r.rows.some(x => x.job === j.id));
  return {
    type: 'foresight', needs: [...new Set(used.flatMap(j => needsOf(j, designOf(store, j).design)))], title: prose.title, at: b?.at, not_proven: prose.not_proven, record: r.by.map(x => ({ by: publicId(x.by), ...tally(x) })),
    methods: b?.methods.map(m => ({ id: publicId(m.id), title: prose.methods[m.id]?.title, kind: prose.methods[m.id]?.kind, test: m.test, limits: prose.methods[m.id]?.limits, notes: prose.methods[m.id]?.notes, counts: m.counts.map(c => ({ test: c.test, ...tally(c) })) })),
    cases: cases.map(c => ({ print: publicId(c.job), outcome: c.outcome, layers: c.layers, seen: c.seen, seen_as: c.seen_as, answers: Object.entries(c.cells).filter(([, a]) => a).map(([method, a]) => ({ method: publicId(method), alarm: a.alarm, p: a.p, range: a.range, basis: a.basis && { failed: a.basis.failed, prints: a.basis.prints }, layers: a.layers, score: a.score, test: a.test })) })),
  };
}
// The print running now. Without a fresh report there is no row to write: the page then says when it last heard something.
export function running(store, live) {
  if (live?.link !== 'live' || !['printing', 'paused', 'preparing'].includes(live.state)) return null;
  const j = live.job && store.get('SELECT * FROM jobs WHERE id=? OR external=?', live.job, live.job);
  if (j && hiddenPrint(store, j)) return null;
  const left = num(live.remaining_s), ends = left === null || live.state === 'paused' ? null : new Date(Math.round((Date.parse(live.at) + left * 1e3) / 3e5) * 3e5).toISOString();
  // The printer sends the name of a file. Only the title of a stored job is public.
  return { type: 'now', needs: j ? needsOf(j, designOf(store, j).design) : [], print: j && publicId(j.id), title: j?.title, state: live.state, percent: live.percent, layer: live.layer, layers: live.layers, ends, at: new Date(live.at).toISOString() };
}
// Every row that should be online, by collection and id. The caller removes what is not in here. One bad row never stops the others: it stays off the site and is named in `withheld`.
export function project(store, { live = null, records = new Map(), prose = committed() } = {}) {
  const prints = new Map(), pictures = new Map(), withheld = [], names = [];
  const put = (into, id, make) => {
    try {
      const lost = [], v = row(make(), lost); withheld.push(...lost.map(p => `${id}: ${p}`));
      if (!v) return; if (into.has(id)) throw Error('Two rows want this ID.'); if (JSON.stringify(v).length > 240e3) throw Error('The row is too big for the site.');
      into.set(id, v);
      for (const [k, x] of [['id', v.type === 'print' && !v.record && id], ['title', v.title], ['design', v.design], ['version', v.version], ['plate', v.plate], ...(v.checks ?? []).map(c => ['check', c.name]), ...Object.entries(v.source ?? {}).filter(([k]) => k !== 'url').map(([k, x]) => [`source.${k}`, x])]) if (x && v.type !== 'foresight') names.push({ row: id, field: k, value: x });
    } catch (e) { withheld.push(`${id}: ${e.message}`); }
  };
  const jobs = store.all("SELECT * FROM jobs WHERE status IN ('finished','failed','cancelled') ORDER BY created_at,id"), open = jobs.filter(j => !hiddenPrint(store, j)), ids = new Set(open.map(j => j.id));
  for (const j of jobs) if (!ids.has(j.id) && records.has(j.id)) put(prints, `gone-${sha(records.get(j.id)).slice(0, 20)}`, () => ({ type: 'gone', hash: sha(records.get(j.id)) }));
  for (const j of open) {
    put(prints, publicId(j.id), () => print(store, j, records.get(j.id)));
    for (const p of picturesOf(store, j.id)) put(pictures, pictureId(j.id, p.item), () => { const m = store.get("SELECT meta FROM files WHERE subject=? AND role='public-picture' AND sha=?", j.id, p.sha)?.meta; return { type: 'picture', needs: needsOf(j, designOf(store, j).design), print: publicId(j.id), width: m?.width, height: m?.height, data: `data:image/webp;base64,${readPicture(store, p.sha)}` }; });
  }
  for (const v of new Set(open.map(j => j.version).filter(Boolean))) put(prints, plansId(v), () => (plans(store, v)?.plans.length ? comparison(store, v, open.filter(j => j.version === v)) : null) ?? { type: 'plans' });
  put(prints, 'foresight', () => tested(store, open, prose, withheld) ?? { type: 'foresight' });
  put(prints, 'now', () => running(store, live) ?? { type: 'now' });
  for (const [id, v] of prints) if (Object.keys(v).length === 1) prints.delete(id);
  return { prints, pictures, withheld, names };
}
const readPicture = (store, hash) => readFileSync(store.pathOf(hash)).toString('base64');
