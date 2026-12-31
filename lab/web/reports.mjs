// Reports that other tools attach to a version or a slice, read by their own format name. A missing or damaged report is an answer, never an error.
import { existsSync, readFileSync } from 'node:fs';

const cache = new Map();
function read(store, f) {
  if (cache.has(f.sha)) return cache.get(f.sha);
  let value = null;
  try { const path = store.pathOf(f.sha); if (f.bytes < 60e6 && existsSync(path)) value = JSON.parse(readFileSync(path, 'utf8')); } catch { /* damaged */ }
  if (cache.size > 60) cache.clear();
  cache.set(f.sha, value); return value;
}
const newest = (store, subject, fits) => {
  for (const f of store.all("SELECT * FROM files WHERE subject=? AND role='report' AND name LIKE '%.json' ORDER BY at DESC,id DESC", subject)) { const value = read(store, f); if (value && typeof value === 'object' && fits(value, f)) return { value, at: f.at, file: f.id }; }
  return null;
};
const list = v => (Array.isArray(v) ? v : []), num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// lab/plan attaches one comparison per run. Every field may be missing.
export function plans(store, id) {
  if (!store.get('SELECT id FROM versions WHERE id=?', id)) return null;
  const r = newest(store, id, v => Array.isArray(v.plans)), p = r?.value;
  if (!p) return { version: id, plans: [], rejected: [], at: null };
  const slim = q => ({
    id: q.id ?? null, mode: q.mode ?? null, variant: q.variant ?? null, pareto: q.pareto ?? null, seconds: num(q.predicted_s) ?? num(q.seconds), slicer_seconds: num(q.seconds), grams: num(q.predicted_g) ?? num(q.grams), changes: num(q.changes), transitions: num(q.transitions),
    purge_g: num(q.purge_g), tower_g: num(q.tower_g), support_g: num(q.support_g), waste_g: num(q.waste_g), strength: num(q.strength), finish: num(q.finish), risk: num(q.risk), actions: Array.isArray(q.actions) ? q.actions.length : num(q.actions), steps: list(q.actions).map(String), warnings: list(q.warnings).map(String), settings: q.settings ?? null,
    plates: list(q.plates).map(x => { const slice = x.slice ?? x.id ?? null, s = slice && store.get('SELECT id,label,seconds,grams,changes FROM slices WHERE id=?', slice); return { slice: s?.id ?? null, label: s?.label ?? x.label ?? null, seconds: num(x.seconds) ?? s?.seconds ?? null, grams: num(x.grams) ?? s?.grams ?? null, support_g: num(x.support_g), reheat: Boolean(x.reheat) }; }),
  });
  return { version: id, at: r.at, recommended: p.recommended ?? null, explanation: p.explanation ?? null, plans: p.plans.map(slim), rejected: list(p.rejected).map(x => ({ mode: x.mode ?? null, variant: x.variant ?? null, reason: x.reason ?? 'no reason given' })), advice: list(p.advice).map(String), limits: p.provenance?.limits ?? null, method: p.provenance?.method ?? null };
}

// lab/verify: what to change first, and points to colour on the model.
export function verified(store, id) {
  const r = newest(store, id, v => v.format === 'print-verify/1'), v = r?.value, o = newest(store, id, x => x.format === 'print-overlay/1')?.value;
  return v || o ? { at: r?.at ?? null, set: v?.set ?? null, problems: [...list(v?.problems), ...list(v?.more_problems)], assumptions: list(v?.assumptions), only_print: list(v?.only_a_print_can_tell), layers: list(o?.layers).filter(l => l.kind === 'points' && Array.isArray(l.points) && Array.isArray(l.values)).map(l => ({ id: l.id, title: l.title, part: l.part ?? null, unit: l.unit, range: l.range, points: l.points, values: l.values })) } : null;
}

// lab/twin: a prediction for exactly these bytes. A report about another file is ignored.
export function twin(store, slice) {
  const s = store.get('SELECT * FROM slices WHERE id=?', slice);
  if (!s) return null;
  const r = newest(store, slice, v => v.schema === 'virtual-carl/1' && v.sha === s.file), o = newest(store, slice, v => v.schema === 'virtual-carl-overlay/1' && v.sha === s.file)?.value, v = r?.value;
  if (!v) return { slice, prediction: null, record: record(store) };
  return {
    slice, record: record(store),
    prediction: { at: r.at, by: v.predictor ?? null, verdict: v.verdict ?? null, p: num(v.p_fail), range: list(v.p_range).map(num), cannot_tell: list(v.cannot_tell).map(String), layers: o ? list(o.layers).map(l => num(l.risk) ?? 0) : null,
      risks: list(v.risks).map(a => ({ what: a.mechanism, on: a.on, p: num(a.p), low: num(a.p_low), high: num(a.p_high), risk: num(a.risk), effect: a.effect ?? null, first: num(a.first), last: num(a.last), z: a.z ?? null, evidence: a.evidence ?? null, lower: list(a.lower).map(String), count: num(a.count) ?? 1, places: list(a.places).filter(q => num(q.x) !== null && num(q.y) !== null).map(q => ({ x: q.x, y: q.y, z: q.z, layers: q.layers, p: q.p, area: q.area ?? null })) })) },
  };
}
// How often the predictor was right. Only a prediction stored before the start counts; later ones know the result.
export function record(store) {
  const rows = [];
  for (const j of store.all("SELECT id,title,slice,status,started_at,ended_at FROM jobs WHERE slice IS NOT NULL AND status IN ('finished','failed') ORDER BY coalesce(started_at,created_at) DESC")) {
    const s = store.get('SELECT file FROM slices WHERE id=?', j.slice), r = s && newest(store, j.slice, v => v.schema === 'virtual-carl/1' && v.sha === s.file);
    if (r) rows.push({ job: j.id, title: j.title, p: num(r.value.p_fail), failed: j.status === 'failed', before: Boolean(j.started_at) && Date.parse(r.at) < Date.parse(j.started_at), at: j.started_at });
  }
  const fair = rows.filter(r => r.before && r.p !== null);
  return { rows, fair: fair.length, failed: fair.filter(r => r.failed).length, expected: fair.reduce((n, r) => n + r.p, 0), brier: fair.length ? fair.reduce((n, r) => n + (r.p - Number(r.failed)) ** 2, 0) / fair.length : null };
}

// Proven parts: ordinary designs with meta.library {kind, use}. The word "proven" needs a real print that Yarden or an agent judged.
export function library(store, row) {
  return store.all('SELECT * FROM designs ORDER BY title').filter(d => d.meta.library).map(d => {
    const versions = store.all('SELECT * FROM versions WHERE design=? ORDER BY created_at DESC,id', d.id).map(v => {
      const jobs = store.all('SELECT id,title,status,outcome,ended_at,filaments FROM jobs WHERE version=? ORDER BY started_at DESC', v.id), checks = store.checksOf(v.id), physical = checks.filter(c => c.detail.physical === true);
      const bad = physical.some(c => c.status === 'fail') || jobs.some(j => j.status === 'failed'), good = physical.some(c => c.status === 'pass');
      return { ...row(store, v), engine: v.engine, parameters: v.provenance.parameters?.items ?? [], jobs, evidence: checks.map(c => ({ name: c.name, status: c.status, value: c.value, unit: c.unit, limit_value: c.limit_value, method: c.method, limitations: c.limitations, physical: c.detail.physical === true, at: c.at })),
        proof: bad && good ? 'mixed' : bad ? 'failed' : good ? 'proven' : jobs.some(j => j.status === 'finished') ? 'printed' : checks.some(c => c.status === 'pass') ? 'computed' : 'none' };
    });
    return { id: d.id, title: d.title, brief: d.brief, kind: d.meta.library.kind ?? 'part', use: d.meta.library.use ?? null, versions, best: versions.find(v => v.status === 'chosen') ?? versions.find(v => v.proof === 'proven') ?? versions[0] ?? null };
  });
}

// Everything the store knows about the printer itself, and plan against result.
export function carl(store, live) {
  const jobs = store.all("SELECT * FROM jobs WHERE status IN ('finished','failed','cancelled') ORDER BY coalesce(ended_at,started_at,created_at) DESC LIMIT 40"), last = jobs[0] ?? null;
  const results = jobs.map(j => { const s = j.slice && store.get('SELECT seconds,grams FROM slices WHERE id=?', j.slice); return { id: j.id, title: j.title, status: j.status, at: j.ended_at ?? j.started_at, plan_s: s?.seconds ?? j.estimated_s ?? null, real_s: j.actual_s, paused_s: j.paused_s, outcome: j.outcome, materials: [...new Set(j.filaments.map(f => f.material).filter(Boolean))], problems: store.get("SELECT count(*) AS n FROM events WHERE job=? AND severity<>'info'", j.id).n }; });
  const nozzle = store.all('SELECT settings,created_at FROM slices ORDER BY created_at DESC LIMIT 1')[0]?.settings.nozzle_diameter;
  return { live, last: last && { id: last.id, title: last.title, status: last.status, at: last.ended_at }, results, spools: store.all('SELECT * FROM spools ORDER BY slot,id'), planned_nozzle: nozzle ? String([nozzle].flat()[0]) : null, record: record(store), problems: store.all("SELECT e.*,j.title FROM events e LEFT JOIN jobs j ON j.id=e.job WHERE e.severity<>'info' ORDER BY julianday(e.at) DESC,e.id DESC LIMIT 12") };
}
