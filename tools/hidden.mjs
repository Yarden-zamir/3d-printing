// Prints that Yarden hid leave the next release: the record, its pictures and films, and a source that only it uses.
// The list comes from LAB_HIDDEN (a file, or the word none), else from the store on this PC, else from private/hidden.json.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const has = (db, table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
// The records of the archive that belong to a hidden print or a hidden design.
export function recordsOf(db, prints) {
  if (!has(db, 'hidden') || !has(db, 'jobs')) return [];
  const hidden = new Set(db.prepare('SELECT subject FROM hidden').all().map((h) => h.subject));
  const jobs = db.prepare('SELECT id,version,meta FROM jobs').all();
  const out = new Set(prints.filter((p) => hidden.has(p.job)).map((p) => p.id));
  for (const j of jobs) {
    if (!hidden.has(j.id) && !hidden.has(j.version?.split('/')[0])) continue;
    const named = JSON.parse(j.meta || '{}')?.public;
    for (const p of prints) if (p.id === named || p.job === j.id) out.add(p.id);
  }
  return [...out].sort();
}
const list = (file) => {
  const ids = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) throw Error(file + ' must hold a list of record IDs.');
  return ids;
};
export function hiddenRecords(prints, { env = process.env, root = '.' } = {}) {
  if (env.LAB_HIDDEN === 'none') return [];
  if (env.LAB_HIDDEN) return list(env.LAB_HIDDEN);
  const store = join(env.LAB_HOME || join(homedir(), '.print-lab'), 'lab.db');
  if (existsSync(store)) {
    const db = new DatabaseSync(store, { readOnly: true });
    try {
      return recordsOf(db, prints);
    } finally {
      db.close();
    }
  }
  const copy = join(root, 'private/hidden.json');
  if (existsSync(copy)) return list(copy);
  throw Error(
    'This computer does not know which prints are hidden. On the workshop PC run "node lab/cli.mjs hidden", save the list as private/hidden.json here and build again. If nothing is hidden, set LAB_HIDDEN=none.',
  );
}
export function leaveOut({ models, prints, sources }, ids) {
  const gone = new Set(ids), kept = prints.filter((p) => !gone.has(p.id)), left = prints.filter((p) => gone.has(p.id));
  const files = (of) => new Set(of.flatMap((p) => p.media.flatMap((x) => [x.file, x.poster].filter(Boolean))));
  const lost = files(left), still = files(kept);
  const only = new Set(left.flatMap((p) => Object.keys(p.outcomes)).filter((key) => sources[key]?.standalone && !kept.some((p) => key in p.outcomes) && !models.some((m) => m.source === key)));
  return {
    prints: kept,
    sources: Object.fromEntries(Object.entries(sources).filter(([key]) => !only.has(key))),
    models: models.map(({ photo, ...m }) => (photo && !(lost.has(photo) && !still.has(photo)) ? { ...m, photo } : m)),
  };
}
