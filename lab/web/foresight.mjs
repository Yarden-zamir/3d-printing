// Can software foresee a failed print? Predictions, when they were made, and what then happened.
// Three kinds of evidence never mix: made before the start (the only track record), made after it, and a stored test on past prints.
import { list, newest, num, readings } from './reports.mjs';

const text = v => (typeof v === 'string' && v.trim() ? v.trim() : null), object = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
// A date without a time counts from its first minute here, so a prediction of the same day never passes as earlier.
const moment = at => (at ? Date.parse(at.length === 10 ? `${at}T00:00:00` : at) : NaN);
export function timing(job, at) {
  const made = Date.parse(at), start = moment(job.started_at), end = moment(job.ended_at);
  if (Number.isFinite(start)) return made < start ? 'before' : 'after';
  return Number.isFinite(end) && made >= end ? 'after' : 'unknown';
}
const warns = v => (v.verdict === 'at risk' ? true : v.verdict === 'no serious risk' ? false : null);
const slim = r => {
  const top = list(r.value.risks).filter(a => num(a?.risk) !== null).sort((a, b) => b.risk - a.risk)[0];
  return { at: r.at, by: text(r.value.predictor), alarm: warns(r.value), p: num(r.value.p_fail), range: list(r.value.p_range).map(num), blind: text(r.meta?.blind?.made), top: top ? { what: text(top.mechanism), on: text(top.on), first: num(top.first), last: num(top.last) } : null };
};
const predictions = (store, slice) => (slice ? [...readings(store, slice.id, v => v.schema === 'virtual-carl/1' && v.sha === slice.file)] : []);

// Per predictor and per timing one prediction counts for a print: the last one before the start, the newest one after it.
export function foreseen(store, job) {
  const slice = job.slice && store.get('SELECT id,file FROM slices WHERE id=?', job.slice), out = new Map();
  for (const r of predictions(store, slice)) { const p = { ...slim(r), timing: timing(job, r.at) }, key = `${p.timing}|${p.by}`; if (!out.has(key)) out.set(key, p); }
  return [...out.values()];
}
// A defect in a finished print is neither a failure nor a clean finish, so it proves no alarm right or wrong.
const result = (store, j) => (j.status === 'failed' ? 'failed' : store.get("SELECT 1 AS n FROM events WHERE job=? AND kind='defect'", j.id) ? 'incident' : 'finished');

const count = rows => {
  const of = (outcome, alarm) => rows.filter(r => r.outcome === outcome && (alarm === undefined ? r.alarm !== null : r.alarm === alarm)).length;
  return { prints: rows.length, unclear: rows.filter(r => r.alarm === null).length, failed: of('failed'), caught: of('failed', true), finished: of('finished'), false_alarms: of('finished', true), other: rows.filter(r => r.alarm !== null && !['failed', 'finished'].includes(r.outcome)).length };
};
export function record(store) {
  const rows = [];
  for (const j of store.all("SELECT * FROM jobs WHERE slice IS NOT NULL AND status IN ('finished','failed') ORDER BY coalesce(started_at,ended_at,created_at) DESC"))
    for (const p of foreseen(store, j)) rows.push({ job: j.id, title: j.title, ...p, failed: j.status === 'failed', outcome: result(store, j), before: p.timing === 'before', started_at: j.started_at });
  const fair = rows.filter(r => r.before && r.p !== null), names = [...new Set(rows.filter(r => r.before).map(r => r.by))];
  return {
    rows, fair: fair.length,
    by: names.map(by => { const own = fair.filter(r => r.by === by); return { by, ...count(rows.filter(r => r.before && r.by === by)), with_chance: own.length, expected: own.reduce((n, r) => n + r.p, 0), happened: own.filter(r => r.failed).length }; }),
  };
}

// The report names the test in free words. Words that say none of the known kinds stay as they are.
export const testOf = kind => { const k = (text(kind) ?? '').toLowerCase(); return !k ? null : /\b(known|not blind|unblinded)\b/.test(k) ? 'known' : /\bbefore the (print|start)\b/.test(k) ? 'before' : /\bblind\b/.test(k) ? 'blind' : /\bbaseline\b/.test(k) ? 'baseline' : null; };
const span = v => { const [a, b = a] = list(v).map(num); return a === null || a === undefined || b === null ? null : [Math.min(a, b), Math.max(a, b)]; };
const spoken = v => { const m = /^layers?\s+(\d+)(?:\s*(?:to|[-–])\s*(\d+))?\b/i.exec(v ?? ''); return m ? span([+m[1], +(m[2] ?? m[1])]) : null; };
const KNOWN = new Set(['alarm', 'p', 'range', 'first', 'layers', 'test', 'flagged_place', 'input_sha', 'output_sha']);
const cell = (v, method) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return {
    alarm: typeof v.alarm === 'boolean' ? v.alarm : null, p: num(v.p), range: span(v.range), first: text(v.first), place: text(v.flagged_place), layers: span(v.layers) ?? spoken(v.flagged_place), test: v.test === undefined ? method.test : testOf(v.test),
    facts: Object.entries(v).filter(([k, x]) => !KNOWN.has(k) && ['string', 'number', 'boolean'].includes(typeof x)).map(([k, x]) => [k.replaceAll('_', ' '), typeof x === 'boolean' ? (x ? 'yes' : 'no') : String(x)]),
  };
};
export function benchmark(store) {
  const r = newest(store, 'printer/carl', v => v.format === 'print-benchmark/1'), v = r?.value;
  if (!v) return null;
  const said = object(v.methods), raw = list(v.cases).filter(c => c && typeof c === 'object'), ids = [...new Set([...Object.keys(said), ...raw.flatMap(c => Object.keys(object(c.results)))])];
  const methods = ids.map(id => { const m = object(said[id]); return { id, title: text(m.title) ?? id, kind: text(m.kind), test: testOf(m.kind), commit: text(m.commit), evidence: text(m.evidence), summary: list(m.summary).map(String), limits: list(m.limits).map(String) }; });
  const cases = raw.map(c => {
    const job = text(c.job) && store.get('SELECT id,title,layers FROM jobs WHERE id=?', c.job), slice = text(c.slice) && store.get('SELECT id,file,layers FROM slices WHERE id=?', c.slice), t = object(c.truth);
    return {
      job: job?.id ?? null, slice: slice?.id ?? null, title: text(c.title) ?? job?.title ?? 'A print without a name', outcome: text(c.outcome), changed: Boolean(slice && text(c.file_sha) && slice.file !== c.file_sha),
      seen: num(t.first_seen_layer) ?? num(t.layer), seen_as: num(t.first_seen_layer) !== null ? 'Damage first seen' : num(t.layer) !== null ? 'Incident' : null, layers: num(t.layers) ?? slice?.layers ?? job?.layers ?? null, what: text(t.what) ?? (text(t.defects) && `Defects: ${t.defects}`),
      more: Object.entries(t).filter(([k]) => !['first_seen_layer', 'layer', 'layers', t.what ? 'what' : 'defects'].includes(k)).map(([k, x]) => [k.replaceAll('_', ' '), Array.isArray(x) ? x.map(String) : ['string', 'number'].includes(typeof x) ? String(x) : null]).filter(([, x]) => x !== null && x.length),
      cells: Object.fromEntries(methods.map(m => [m.id, cell(object(c.results)[m.id], m)])),
    };
  });
  // One method may be tested in more than one way. Each way keeps its own count.
  for (const m of methods) {
    const done = cases.flatMap(c => (c.cells[m.id] ? [{ outcome: c.outcome, alarm: c.cells[m.id].alarm, test: c.cells[m.id].test }] : []));
    m.untested = cases.length - done.length; m.counts = [...new Set(done.map(d => d.test))].map(test => ({ test, ...count(done.filter(d => d.test === test)) }));
  }
  return { title: text(v.title) ?? 'Can software foresee a failed print?', at: text(v.at) ?? r.at, methods, cases, not_proven: list(v.not_proven).map(String), outcomes: { failed: cases.filter(c => c.outcome === 'failed').length, finished: cases.filter(c => c.outcome === 'finished').length, other: cases.filter(c => !['failed', 'finished'].includes(c.outcome)).length } };
}

// How often this exact predictor was right so far. Another version of it proves nothing about this one.
export function standing(store, by, { rec = record(store), bench = benchmark(store) } = {}) {
  return { by, title: bench?.methods.find(m => m.id === by)?.title ?? null, before: rec.by.find(r => r.by === by) ?? null, tests: by ? (bench?.methods.find(m => m.id === by)?.counts ?? []) : [] };
}
// Advice for a file that may still be printed: its newest prediction and the standing of who made it. It decides nothing.
export function advice(store, ids) {
  const shared = { rec: record(store), bench: benchmark(store) };
  return Object.fromEntries(ids.map(id => { const s = store.get('SELECT id,file FROM slices WHERE id=?', id), r = predictions(store, s)[0]; return [id, r ? { ...slim(r), standing: standing(store, text(r.value.predictor), shared) } : null]; }));
}
// What the page of one print shows: predictions by their timing, and its row in the test.
export function ofJob(store, job) {
  const b = benchmark(store), row = b?.cases.find(c => c.job === job.id), planned = ['planned', 'preparing'].includes(job.status);
  return { predictions: foreseen(store, job).map(p => ({ ...p, standing: planned ? standing(store, p.by) : null })), planned, outcome: ['finished', 'failed'].includes(job.status) ? result(store, job) : null, test: row ? { title: b.title, row, methods: b.methods.map(({ id, title, test, kind }) => ({ id, title, test, kind })) } : null };
}

// lab/twin: a prediction for exactly these bytes. A report about another file is ignored.
export function twin(store, id) {
  const s = store.get('SELECT * FROM slices WHERE id=?', id);
  if (!s) return null;
  const r = predictions(store, s)[0], o = newest(store, id, v => v.schema === 'virtual-carl-overlay/1' && v.sha === s.file && (!v.predictor || v.predictor === r?.value.predictor))?.value, v = r?.value;
  if (!v) return { slice: id, prediction: null, record: record(store) };
  return {
    slice: id, record: record(store),
    prediction: { ...slim(r), verdict: v.verdict ?? null, standing: standing(store, text(v.predictor)), jobs: store.all('SELECT * FROM jobs WHERE slice=? ORDER BY started_at', id).map(j => ({ id: j.id, title: j.title, timing: timing(j, r.at) })), cannot_tell: list(v.cannot_tell).map(String), layers: o ? list(o.layers).map(l => num(l.risk) ?? 0) : null,
      risks: list(v.risks).map(a => ({ what: a.mechanism, on: a.on, p: num(a.p), low: num(a.p_low), high: num(a.p_high), risk: num(a.risk), effect: a.effect ?? null, first: num(a.first), last: num(a.last), z: a.z ?? null, evidence: a.evidence ?? null, lower: list(a.lower).map(String), count: num(a.count) ?? 1, places: list(a.places).filter(q => num(q.x) !== null && num(q.y) !== null).map(q => ({ x: q.x, y: q.y, z: q.z, layers: q.layers, p: q.p, area: q.area ?? null })) })) },
  };
}
