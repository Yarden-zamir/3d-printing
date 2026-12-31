// Predictions beside what happened. Only a prediction that the store dated before a known start counts as a test.
const day = 86400e3;
// A date without a time, or no start at all, proves nothing about the order.
const start = j => (typeof j.started_at === 'string' && j.started_at.length > 10 && Number.isFinite(Date.parse(j.started_at)) ? Date.parse(j.started_at) : null);

// What a person or an agent reported wins over the status of the printer, which calls a shifted print "finished".
export function outcomeOf(store, job) {
  const e = store.get("SELECT * FROM events WHERE job=? AND kind='twin-outcome' ORDER BY id DESC LIMIT 1", job.id);
  return e ? { result: e.data.result, layer: e.data.layer ?? null, note: e.message, source: e.source } : { result: job.status, layer: null, note: job.outcome, source: 'job status' };
}

export function record(store) {
  const rows = [];
  for (const j of store.all("SELECT * FROM jobs WHERE slice IS NOT NULL AND status IN ('finished','failed') ORDER BY coalesce(started_at,created_at) DESC")) {
    const s = store.get('SELECT file FROM slices WHERE id=?', j.slice), all = s ? store.all('SELECT * FROM predictions WHERE slice=? AND file=? ORDER BY id', j.slice, s.file) : [], began = start(j);
    const early = began === null ? [] : all.filter(p => Date.parse(p.at) < began), p = early.at(-1) ?? all.at(-1), o = outcomeOf(store, j);
    if (p) rows.push({ job: j.id, title: j.title, predictor: p.predictor, alarm: p.alarm === 1, p: p.chance, failed: o.result === 'failed', result: o.result, before: early.length > 0, predicted_at: p.at, at: j.started_at });
  }
  const fair = rows.filter(r => r.before && r.p !== null), count = (alarm, failed) => fair.filter(r => r.alarm === alarm && r.failed === failed).length;
  // Each version keeps its own count, so a new one never inherits the record of an old one.
  const by_version = {};
  for (const r of fair) { const j = store.get('SELECT * FROM jobs WHERE id=?', r.job), s = store.get('SELECT file FROM slices WHERE id=?', j.slice), last = {};
    for (const p of store.all('SELECT * FROM predictions WHERE slice=? AND file=? ORDER BY id', j.slice, s.file)) if (Date.parse(p.at) < start(j)) last[p.predictor] = p;
    for (const [v, p] of Object.entries(last)) { const c = by_version[v] ??= { prints: 0, hits: 0, false_alarms: 0, misses: 0 }; c.prints++; if (p.alarm && r.failed) c.hits++; else if (p.alarm) c.false_alarms++; else if (r.failed) c.misses++; } }
  return {
    by_version, rows, fair: fair.length, failed: fair.filter(r => r.failed).length, expected: fair.reduce((n, r) => n + r.p, 0),
    table: { hits: count(true, true), false_alarms: count(true, false), misses: count(false, true), quiet_and_fine: count(false, false) },
    // Below ten prints a score says nothing, so it is not shown.
    brier: fair.length >= 10 ? fair.reduce((n, r) => n + (r.p - Number(r.failed)) ** 2, 0) / fair.length : null,
    note: `${fair.length} prints were predicted before their start.${fair.length < 10 ? ' That is too few to judge the predictor.' : ''}`,
  };
}

// The state of virtual Carl: the newest report of each fact. Nothing is assumed; what nobody reported is null.
export const FACTS = ['plate', 'plate_cleaned', 'nozzle', 'nozzle_changed', 'cold_pull', 'filament_dried', 'head_cover', 'damage'];
export function state(store) {
  const known = {};
  for (const e of store.all("SELECT * FROM events WHERE kind='carl-fact' ORDER BY id")) known[e.data.what] = { value: e.data.value, at: e.at, source: e.source, age_days: Math.round((Date.now() - Date.parse(e.at)) / day) };
  const since = known.nozzle_changed?.at ?? null, jobs = store.all("SELECT * FROM jobs WHERE status IN ('finished','failed','cancelled') ORDER BY julianday(coalesce(ended_at,started_at,created_at)) DESC");
  const worn = since ? jobs.filter(j => start(j) !== null && start(j) >= Date.parse(since)) : [];
  return {
    facts: Object.fromEntries(FACTS.map(k => [k, known[k] ?? null])), last_results: jobs.slice(0, 5).map(j => ({ job: j.id, title: j.title, at: j.ended_at ?? j.started_at, ...outcomeOf(store, j) })),
    nozzle_hours: since ? { hours: Math.round(worn.reduce((n, j) => n + (j.actual_s ?? 0), 0) / 360) / 10, jobs: worn.length, without_time: worn.filter(j => j.actual_s === null).length } : null,
    used_by_predictor: 'Not yet. No print has shown how any of these facts changes a risk.',
  };
}
