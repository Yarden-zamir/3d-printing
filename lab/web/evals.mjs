// Evaluations: one brief, many contestants. Everything lives on ordinary designs and versions:
//   designs.meta.evaluation   {id, title, object, order, brief, stages:[{label, request}]}   one design per object of the brief
//   versions.provenance.entry {contestant, stage, run, numbers:{seconds, cost_usd, …}, missing, notes}   one version per entry; an edit has its parent
// Checks and sliced files stay where every version has them. While a round is blind the server leaves the names out.
import { createHash } from 'node:crypto';

const parse = store => store.all('SELECT * FROM designs ORDER BY id').filter(d => d.meta.evaluation?.id);
const entries = (store, design) => store.all('SELECT * FROM versions WHERE design=? ORDER BY created_at,id', design).filter(v => v.provenance.entry?.contestant).map(v => ({ ...v, entry: { stage: 0, run: 1, numbers: {}, ...v.provenance.entry } }));
const who = e => `${e.entry.contestant}${e.entry.run > 1 ? ` · run ${e.entry.run}` : ''}`;
const count = n => String.fromCharCode(65 + (n % 26)) + (n > 25 ? Math.floor(n / 26) : '');
// A fixed shuffle per object, so a letter means nothing outside its own round.
const letters = (design, list) => new Map([...new Set(list.map(who))].sort((a, b) => (key(design, a) < key(design, b) ? -1 : 1)).map((w, i) => [w, count(i)]));
const key = (design, w) => createHash('sha256').update(`${design}\n${w}`).digest('hex');

export function evaluations(store) {
  const groups = new Map();
  for (const d of parse(store)) { const e = d.meta.evaluation; groups.set(e.id, [...(groups.get(e.id) ?? []), d]); }
  return [...groups].map(([id, designs]) => {
    const lists = designs.map(d => entries(store, d.id)), names = new Set(lists.flat().map(who)), judged = designs.filter((d, i) => lists[i].some(v => store.marksOf(v.id).favourite?.value)).length;
    return { id, title: designs[0].meta.evaluation.title ?? designs[0].title, brief: designs[0].meta.evaluation.brief ?? designs[0].brief, objects: designs.map(d => ({ design: d.id, title: d.meta.evaluation.object ?? d.title })), contestants: names.size, entries: lists.flat().length, judged, created_at: designs[0].created_at };
  });
}

function shape(store, v, version, open) {
  const checks = store.checksOf(v.id), slices = store.all('SELECT seconds,grams,purge_g,support_g,changes FROM slices WHERE version=? AND seconds IS NOT NULL ORDER BY seconds LIMIT 1', v.id)[0] ?? null, full = version(store, v.id);
  const waste = slices && slices.purge_g !== null && slices.support_g !== null ? slices.purge_g + slices.support_g : null;
  return {
    stage: v.entry.stage, numbers: v.entry.numbers, missing: v.entry.missing ?? null, favourite: store.marksOf(v.id).favourite ?? null, print: slices && { ...slices, waste_g: waste },
    checks: checks.map(c => ({ name: c.name, status: c.status, value: c.value, limit_value: c.limit_value, unit: c.unit, ...(open ? { method: c.method, limitations: c.limitations } : {}) })),
    assembly: { parts: full.assembly.parts.map((p, i) => ({ id: open ? p.id : `part-${i + 1}`, name: open ? p.name : `Part ${i + 1}`, transform: p.transform, color: p.color, explode: p.explode, mesh: p.mesh })), joints: [], loads: [], mates: [] },
    ...(open ? { version: v.id, label: v.label, engine: v.engine, changes: v.changes, notes: v.entry.notes ?? null } : {}),
  };
}
export function evaluation(store, { id, object, names }, version) {
  const designs = parse(store).filter(d => d.meta.evaluation.id === id).sort((a, b) => (a.meta.evaluation.order ?? 0) - (b.meta.evaluation.order ?? 0));
  if (!designs.length) return null;
  const d = designs.find(d => d.id === object) ?? designs[0], e = d.meta.evaluation, list = entries(store, d.id), code = letters(d.id, list);
  const picked = list.some(v => store.marksOf(v.id).favourite?.value), open = picked || names === '1';
  const contestants = [...code].sort((a, b) => (a[1] < b[1] ? -1 : 1)).map(([w, letter]) => ({ letter, name: open ? w : null, entries: list.filter(v => who(v) === w).map(v => shape(store, v, version, open)) }));
  return {
    id, title: e.title ?? d.title, object: d.id, brief: e.brief ?? d.brief, open, picked, stages: e.stages ?? [...new Set(list.map(v => v.entry.stage))].sort().map(n => ({ label: n ? `Edit ${n}` : 'First' })),
    objects: designs.map(x => ({ design: x.id, title: x.meta.evaluation.object ?? x.title, picked: entries(store, x.id).some(v => store.marksOf(v.id).favourite?.value) })), contestants,
  };
}
// The page sends a letter, because in a blind round it does not know which version it looks at.
export function pick(store, { object, letter, stage, note, blind }) {
  const list = entries(store, object), code = letters(object, list), found = list.find(v => code.get(who(v)) === letter && v.entry.stage === stage);
  if (!found) return null;
  for (const v of list) if (v.id !== found.id && store.marksOf(v.id).favourite?.value) store.mark(v.id, { kind: 'favourite', value: null, note: `Replaced by another pick in the same round.`, by: 'Yarden, in Print Lab' });
  store.mark(found.id, { kind: 'favourite', value: '1', note, by: blind ? 'Yarden, in Print Lab, without seeing the names' : 'Yarden, in Print Lab, with the names visible' });
  return { picked: true };
}
