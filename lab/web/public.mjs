// What the public site gets from the private store. FIELDS is the whole list: a field that is not named here stops the sync.
// Unknown values are left out, and the page says that they are unknown. Free words and pictures need Yarden's Publish.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { benchmark, foreseen, record, result } from './foresight.mjs';
import { num, plans } from './reports.mjs';

export const WITHHELD = Symbol('withheld');
// A name can carry a path, an address, an account or a serial number. Such a name is withheld, never repaired.
const PRIVATE = [/@/, /https?:/i, /[\\/][\w.-]+[\\/]/, /\b[a-z]:\\/i, /\b\d{1,3}(?:\.\d{1,3}){3}\b/, /\.(?:3mf|gcode|stl|step|obj|mp4|jpe?g|png|webp)\b/i, /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{12,}\b/, /\b(?:access code|serial|password|token)\b/i, /\+?\d[\d ()-]{8,}\d/];
export const isPrivate = v => PRIVATE.some(p => p.test(v));
const text = max => v => (typeof v !== 'string' || !v.trim() ? undefined : v.length > max || isPrivate(v) ? WITHHELD : v.trim());
const name = text(120), prose = text(900);
// Words that Yarden read and published. They are not judged again, only limited.
const words = v => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 4000) : undefined);
const number = v => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^-?\d+(\.\d+)?%?$/.test(v) ? parseFloat(v) : undefined);
const yes = v => (typeof v === 'boolean' ? v : v === '1' ? true : v === '0' ? false : undefined);
const one = (...of) => v => (of.includes(v) ? v : undefined);
const time = v => (typeof v === 'string' && /^\d{4}-\d\d-\d\d(T[\d:.]+(Z|[+-]\d\d:\d\d))?$/.test(v) && Number.isFinite(Date.parse(v)) ? v : undefined);
// The date in an ID is not a phone number.
const slug = v => (typeof v === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(v) && !isPrivate(v.replace(/(?<!\d)20\d\d-\d\d-\d\d(?!\d)/g, 'day')) ? v : WITHHELD);
const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
const link = v => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.port ? u.href : WITHHELD; } catch { return undefined; } };
const picture = v => (typeof v === 'string' && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(v) && v.length < 220e3 ? v : undefined);
const many = shape => [shape];

const counts = { prints: number, failed: number, caught: number, finished: number, false_alarms: number, other: number, unclear: number };
const chance = { p: number, range: many(number), basis: { failed: number, prints: number } };
const recipe = { layer: number, walls: number, infill: number, pattern: slug, support: yes };
export const FIELDS = {
  print: {
    type: one('print'), record: slug, title: name, design: name, version: name, status: one('finished', 'failed', 'cancelled'), result: one('finished', 'incident', 'failed'),
    started: time, ended: time, seconds: { planned: number, real: number, paused: number }, grams: number, grams_from: one('estimate', 'measured'),
    filaments: many({ material: name, hex, grams: number, metres: number }), waste: { purge: number, tower: number, support: number, changes: number },
    layers: number, layer: number, plate: name,
    settings: { layer: number, first_layer: number, walls: number, infill: number, pattern: slug, support: yes, support_type: name, sequence: one('by layer', 'by object'), bed: name, brim: slug, nozzle: number, prime_tower: yes },
    defects: many(one('stringing', 'layer shift', 'warping', 'support marks', 'broken part', 'rough surface', 'other')), fit: one('fits', 'tight', 'loose', 'does not fit'),
    checks: many({ name: slug, status: one('pass', 'warn', 'fail', 'unknown'), value: number, limit: number, unit: name, physical: yes }),
    predictions: many({ by: slug, alarm: yes, ...chance, at: time, timing: one('before', 'after', 'unknown') }),
    source: { title: name, by: name, url: link, license: name }, plans: slug, words: { summary: words, story: words }, pictures: many(slug),
  },
  // The archive holds a record of a print that Yarden hid. The page then leaves it out, and the next release removes it.
  gone: { type: one('gone'), record: slug },
  plans: { type: one('plans'), design: name, version: name, at: time, recommended: slug, plans: many({ id: slug, mode: name, variant: name, seconds: number, grams: number, changes: number, purge: number, tower: number, support: number, waste: number, strength: number, finish: number, risk: number, best: yes, settings: recipe }), rejected: number },
  now: { type: one('now'), print: slug, title: name, state: one('printing', 'paused', 'preparing'), percent: number, layer: number, layers: number, ends: time, at: time },
  foresight: {
    type: one('foresight'), title: name, at: time, not_proven: many(prose), record: many({ by: slug, ...counts }),
    methods: many({ id: slug, title: name, kind: name, test: one('before', 'blind', 'known', 'baseline'), limits: many(prose), notes: many(prose), counts: many({ test: one('before', 'blind', 'known', 'baseline'), ...counts }) }),
    cases: many({ print: slug, outcome: one('failed', 'finished', 'incident'), layers: number, seen: number, seen_as: one('Damage first seen', 'Incident'), answers: many({ method: slug, alarm: yes, ...chance, layers: many(number), score: number, test: one('before', 'blind', 'known', 'baseline') }) }),
  },
  picture: { type: one('picture'), print: slug, width: number, height: number, data: picture },
};
// Copies the listed fields and nothing else. `withheld` collects the places of names that look private.
export function shaped(shape, value, at = '', withheld = []) {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(shape)) return Array.isArray(value) ? value.map((v, i) => shaped(shape[0], v, `${at}[${i}]`, withheld)).filter(v => v !== undefined) : undefined;
  if (typeof shape === 'function') { const v = shape(value); if (v !== WITHHELD) return v; withheld.push(at); return undefined; }
  if (typeof value !== 'object' || Array.isArray(value)) throw Error(`Not public: ${at || 'a row'} has the wrong form.`);
  const extra = Object.keys(value).filter(k => !Object.hasOwn(shape, k));
  if (extra.length) throw Error(`Not public: ${extra.map(k => (at ? `${at}.${k}` : k)).join(', ')} is not in the list of public fields.`);
  const out = Object.fromEntries(Object.keys(shape).map(k => [k, shaped(shape[k], value[k], at ? `${at}.${k}` : k, withheld)]).filter(([, v]) => v !== undefined));
  return Object.keys(out).length ? out : undefined;
}
export function row(data, withheld = []) {
  if (!Object.hasOwn(FIELDS, data?.type)) throw Error(`Not public: rows of type ${data?.type}.`);
  return shaped(FIELDS[data.type], data, '', withheld);
}

export const sha = v => createHash('sha256').update(v).digest('hex');
export const wordsOf = job => (job.outcome || job.story ? sha(JSON.stringify([job.outcome ?? '', job.story ?? ''])) : null);
const published = (store, subject, item) => store.get('SELECT sha FROM published WHERE subject=? AND item=?', subject, item)?.sha ?? null;
export const picturesOf = (store, subject) => store.all("SELECT item,sha FROM published WHERE subject=? AND item LIKE 'picture:%' ORDER BY at,item", subject);
const designOf = (store, job) => { const v = job.version && store.get('SELECT * FROM versions WHERE id=?', job.version); return { version: v ?? null, design: v ? store.get('SELECT * FROM designs WHERE id=?', v.design) : null }; };
export const hiddenPrint = (store, job) => store.isHidden(job.id, designOf(store, job).design?.id);
const lastEvent = (store, job, kind) => store.get('SELECT data FROM events WHERE job=? AND kind=? ORDER BY id DESC LIMIT 1', job, kind)?.data ?? null;
export const fitOf = (store, job) => lastEvent(store, job, 'fit')?.fit ?? null;
export const defectsOf = (store, job) => [...new Set(store.all("SELECT data FROM events WHERE job=? AND kind='defect' ORDER BY id", job).map(e => e.data.what).filter(Boolean))];
export const pictureId = (job, item) => `${job.slice(0, 40)}-${item.replace('picture:', '').slice(0, 12)}`;

const first = v => (Array.isArray(v) ? v[0] : v);
function print(store, j) {
  const { version, design } = designOf(store, j), s = j.slice ? store.get('SELECT * FROM slices WHERE id=?', j.slice) : null, q = s?.settings ?? {};
  const checks = [j.id, j.version, j.slice].filter(Boolean).flatMap(id => store.checksOf(id)), source = design?.meta.source, compared = version && plans(store, version.id);
  const shown = wordsOf(j) !== null && published(store, j.id, 'words') === wordsOf(j);
  // The purge comes from the G-code. The slicer reports support only for plates of the planner.
  return {
    type: 'print', record: j.meta.public, title: j.title, design: design?.title, version: version?.label, status: j.status, result: j.status === 'cancelled' ? null : result(store, j), started: j.started_at, ended: j.ended_at,
    seconds: { planned: s?.seconds ?? j.estimated_s, real: j.actual_s, paused: j.paused_s }, grams: j.grams, grams_from: j.grams === null ? null : /estimate/.test(j.provenance.grams ?? '') ? 'estimate' : /measured|weighed/.test(j.provenance.grams ?? '') ? 'measured' : null,
    filaments: j.filaments.map(f => ({ material: f.material, hex: f.hex, grams: f.grams, metres: f.metres })), waste: s && { purge: s.purge_g, support: s.support_g, changes: s.changes },
    layers: j.layers ?? s?.layers, layer: j.layer, plate: s?.label,
    settings: s && { layer: first(q.layer_height), first_layer: first(q.initial_layer_print_height), walls: first(q.wall_loops), infill: first(q.sparse_infill_density), pattern: first(q.sparse_infill_pattern), support: typeof q.support === 'boolean' ? q.support : first(q.enable_support), support_type: (q.support === true || first(q.enable_support) === '1') ? first(q.support_type) : null, sequence: first(q.print_sequence), bed: first(q.curr_bed_type), brim: first(q.brim_type), nozzle: first(q.nozzle_diameter), prime_tower: first(q.enable_prime_tower) },
    defects: defectsOf(store, j.id), fit: fitOf(store, j.id), checks: checks.map(c => ({ name: c.name, status: c.status, value: c.value, limit: c.limit_value, unit: c.unit, physical: c.detail.physical === true })),
    predictions: foreseen(store, j).map(p => ({ by: p.by, alarm: p.alarm, p: p.p, range: p.range.every(x => x !== null) ? p.range : [], basis: p.basis && { failed: p.basis.failed, prints: p.basis.prints }, at: p.at, timing: p.timing })),
    source: source && { title: source.title, by: source.by, url: source.url, license: source.license }, plans: compared?.plans.length ? plansId(version.id) : null,
    words: shown ? { summary: j.outcome, story: j.story } : null, pictures: picturesOf(store, j.id).map(p => pictureId(j.id, p.item)),
  };
}
const plansId = version => `plans-${version.replaceAll('/', '-').slice(0, 56)}`;
function comparison(store, id) {
  const p = plans(store, id), v = store.get('SELECT * FROM versions WHERE id=?', id), d = store.get('SELECT * FROM designs WHERE id=?', v.design);
  return { type: 'plans', design: d.title, version: v.label, at: p.at, recommended: p.recommended, rejected: p.rejected.length, plans: p.plans.map(x => ({ id: x.id, mode: x.mode, variant: x.variant, seconds: x.seconds, grams: x.grams, changes: x.changes, purge: x.purge_g, tower: x.tower_g, support: x.support_g, waste: x.waste_g, strength: x.strength, finish: x.finish, risk: x.risk, best: x.pareto, settings: x.settings && Object.fromEntries(Object.keys(recipe).map(k => [k, x.settings[k]])) })) };
}
const tally = c => Object.fromEntries(Object.keys(counts).map(k => [k, c[k]]));
function tested(store, isPublic) {
  const b = benchmark(store, isPublic), r = record(store, isPublic);
  if (!b && !r.by.length) return null;
  return {
    type: 'foresight', title: b?.title ?? 'Can software foresee a failed print?', at: b?.at, not_proven: b?.not_proven, record: r.by.map(x => ({ by: x.by, ...tally(x) })),
    methods: b?.methods.map(m => ({ id: m.id, title: m.title, kind: m.kind, test: m.test, limits: m.limits, notes: m.notes.map(n => n.text), counts: m.counts.map(c => ({ test: c.test, ...tally(c) })) })),
    cases: b?.cases.map(c => ({ print: c.job, outcome: c.outcome, layers: c.layers, seen: c.seen, seen_as: c.seen_as, answers: Object.entries(c.cells).filter(([, a]) => a).map(([method, a]) => ({ method, alarm: a.alarm, p: a.p, range: a.range, basis: a.basis && { failed: a.basis.failed, prints: a.basis.prints }, layers: a.layers, score: a.score, test: a.test })) })),
  };
}
// The print running now. Without a fresh report there is no row to write: the page then says when it last heard something.
export function running(store, live) {
  if (live?.link !== 'live' || !['printing', 'paused', 'preparing'].includes(live.state)) return null;
  const j = live.job && store.get('SELECT * FROM jobs WHERE id=? OR external=?', live.job, live.job);
  if (j && hiddenPrint(store, j)) return null;
  const left = num(live.remaining_s), ends = left === null || live.state === 'paused' ? null : new Date(Math.round((Date.parse(live.at) + left * 1e3) / 3e5) * 3e5).toISOString();
  // The printer sends the name of a file. Only the title of a stored job is public.
  return { type: 'now', print: j?.id, title: j?.title, state: live.state, percent: live.percent, layer: live.layer, layers: live.layers, ends, at: new Date(live.at).toISOString() };
}
// Every row that should be online, by collection and id. The caller removes what is not in here.
export function project(store, { live = null, statics = new Set() } = {}) {
  const prints = new Map(), pictures = new Map(), withheld = [], put = (into, id, data) => { const lost = [], v = row(data, lost); withheld.push(...lost.map(p => `${id}: ${p}`)); into.set(id, v); };
  const jobs = store.all("SELECT * FROM jobs WHERE status IN ('finished','failed','cancelled') ORDER BY created_at,id"), open = jobs.filter(j => !hiddenPrint(store, j)), ids = new Set(open.map(j => j.id));
  for (const j of jobs) if (!ids.has(j.id) && statics.has(j.meta.public)) put(prints, `gone-${j.meta.public}`, { type: 'gone', record: j.meta.public });
  for (const j of open) {
    put(prints, j.id, print(store, j));
    for (const p of picturesOf(store, j.id)) { const m = store.get("SELECT meta FROM files WHERE subject=? AND role='public-picture' AND sha=?", j.id, p.sha)?.meta; put(pictures, pictureId(j.id, p.item), { type: 'picture', print: j.id, width: m?.width, height: m?.height, data: `data:image/webp;base64,${readPicture(store, p.sha)}` }); }
  }
  for (const v of new Set(open.map(j => j.version).filter(Boolean))) if (plans(store, v)?.plans.length) put(prints, plansId(v), comparison(store, v));
  const test = tested(store, id => ids.has(id)); if (test) put(prints, 'foresight', test);
  const now = running(store, live); if (now) put(prints, 'now', now);
  return { prints, pictures, withheld };
}
const readPicture = (store, hash) => readFileSync(store.pathOf(hash)).toString('base64');
