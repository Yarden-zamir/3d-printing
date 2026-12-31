// What only Yarden sees on the site. Every collection behind it needs `control`.
// Serial numbers, codes, addresses, file paths and contacts of visitors stay on the PC.
import { DEFECTS, FITS, resultOf } from './orders.mjs';
import { LOOK, event } from './caution.mjs';
import { selection } from './data.mjs';
import { advice } from './foresight.mjs';
import { defectsOf, fitOf, wordsOf } from './public.mjs';

const clean = v => (typeof v === 'string' ? v.replace(/(?:[a-z]:)?(?:[\\/][\w .@-]+){2,}/gi, '[file]').replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[address]').slice(0, 2000) : v ?? null);
const QUIET = ['layer', 'ams', 'camera', 'temperature', 'cleared'];
export const rowId = id => id.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 64);

function job(store, j, pictures, statics) {
  const design = j.version?.split('/')[0] ?? null, files = store.filesOf(j.id), record = statics.has(j.meta.public) ? j.meta.public : null, words = record ? null : wordsOf(j); // the archive tells the story of its own records
  const sha = item => store.get('SELECT sha FROM published WHERE subject=? AND item=?', j.id, item)?.sha ?? null, planned = ['planned', 'preparing'].includes(j.status);
  const has = roles => files.some(f => roles.includes(f.role)), chosen = JSON.parse(store.marksOf(j.id).public?.value ?? '[]') ?? [];
  return {
    type: 'job', job: j.id, title: clean(j.title), status: j.status, at: j.started_at ?? j.ended_at ?? j.created_at, record, design, design_title: design && store.get('SELECT title FROM designs WHERE id=?', design)?.title,
    hidden: store.isHidden(j.id), design_hidden: store.isHidden(design), result: resultOf(store, j.id), fit: fitOf(store, j.id), defects: defectsOf(store, j.id),
    words: words && { sha: words, summary: clean(j.outcome), story: clean(j.story), public: sha('words') === words, changed: sha('words') !== null && sha('words') !== words },
    pictures: pictures.of(j.id).map(p => ({ id: rowId(`${j.id.slice(0, 40)}-${p.sha.slice(0, 12)}`), sha: p.sha, public: sha(`picture:${p.sha}`) !== null })),
    film: !record && has(['timelapse', 'video']) ? (chosen.some(f => ['timelapse', 'video'].includes(f.role)) ? 'chosen' : 'private') : null, model: j.version && store.filesOf(j.version).some(f => ['mesh', 'glb'].includes(f.role)) ? 'private' : null,
    events: store.all(`SELECT * FROM events WHERE job=? AND kind NOT IN (${QUIET.map(() => '?').join(',')}) ORDER BY julianday(at) DESC,id DESC LIMIT 25`, j.id, ...QUIET).map(event).map(e => ({ at: e.at, kind: e.kind, severity: e.severity, text: clean(e.message) })),
    advice: planned && j.slice ? (a => a && { by: a.standing?.title ?? a.by, alarm: a.alarm, p: a.p, range: a.range, basis: a.basis && { failed: a.basis.failed, prints: a.basis.prints }, look: a.look.map(clean), tests: a.standing.tests.map(t => ({ test: t.test, finished: t.finished, false_alarms: t.false_alarms, failed: t.failed, caught: t.caught })) })(advice(store, [j.slice])[j.slice]) : null,
  };
}
export function machine(live) {
  if (!live || live.link === 'never') return { link: 'never' };
  return { link: live.link, at: live.at, state: live.state, title: clean(live.title), layer: live.layer, layers: live.layers, percent: live.percent, remaining_s: live.remaining_s, temps: live.temps, trays: (live.trays ?? []).map(t => ({ slot: t.slot, material: t.material, hex: t.hex, remaining: t.remaining, active: t.active })), problems: (live.problems ?? []).map(p => ({ code: p.code, text: clean(p.message), action: clean(p.action), at: p.at })), look: live.problems?.length || live.state === 'paused' ? LOOK : null };
}
export function project(store, { pictures, statics = new Set() }) {
  const desk = new Map(), previews = new Map();
  for (const j of store.all("SELECT * FROM jobs ORDER BY coalesce(started_at,ended_at,created_at) DESC LIMIT 200")) {
    desk.set(rowId(`job-${j.id}`), job(store, j, pictures, statics));
    for (const p of pictures.of(j.id)) previews.set(rowId(`${j.id.slice(0, 40)}-${p.sha.slice(0, 12)}`), { type: 'preview', job: j.id, sha: p.sha, width: p.width, height: p.height, data: `data:image/webp;base64,${p.data}` });
  }
  for (const q of store.all('SELECT * FROM questions WHERE answer IS NULL ORDER BY at')) desk.set(rowId(`question-${q.id}`), { type: 'question', question: q.id, subject: q.subject, text: clean(q.text), options: q.options, by: q.asked_by, at: q.at });
  desk.set('stock', { type: 'stock', spools: store.all('SELECT * FROM spools ORDER BY slot,id').map(s => ({ slot: s.slot, brand: s.brand, material: s.material, color: s.color, hex: s.hex, remaining: s.remaining_g, measured: s.measured_at })) });
  desk.set('requests', { type: 'requests', done: Object.fromEntries(store.all("SELECT subject,kind FROM orders WHERE kind IN ('idea','decline') AND state='done' ORDER BY at").map(o => [o.subject, o.kind])) });
  desk.set('release', { type: 'release', waiting: [
    ...selection(store).map(s => ({ title: clean(s.title), needs: s.todo.filter(t => t.level !== 'info').map(t => clean(t.text)) })),
    ...store.all('SELECT * FROM jobs').filter(j => statics.has(j.meta.public) && (store.isHidden(j.id) || store.isHidden(j.version?.split('/')[0]))).map(j => ({ title: clean(j.title), needs: ['You hid this print. Its story and pictures are part of the published archive and leave with the next release.'] })),
  ] });
  desk.set('choices', { type: 'choices', fits: FITS, defects: DEFECTS });
  return { desk, previews };
}
