// The private store of the workshop: one SQLite file and one folder of files named by their SHA-256.
// An unknown value stays null. `provenance` says where a value came from. Never fill a gap with a guess.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';

// Read at each opening, so that a test that sets LAB_HOME late cannot reach the real store.
export const HOME = () => process.env.LAB_HOME || join(homedir(), '.print-lab');
export const STATUS = {
  version: ['draft', 'candidate', 'chosen', 'rejected', 'superseded'],
  check: ['pass', 'warn', 'fail', 'unknown'],
  job: ['planned', 'preparing', 'printing', 'paused', 'finished', 'failed', 'cancelled', 'unknown'],
  severity: ['info', 'warning', 'error'],
};
const oneOf = values => `CHECK (status IN (${values.map(v => `'${v}'`).join(',')}))`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS designs (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, brief TEXT, rights TEXT, meta TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY, design TEXT NOT NULL REFERENCES designs(id), label TEXT NOT NULL, parent TEXT REFERENCES versions(id),
  status TEXT NOT NULL ${oneOf(STATUS.version)}, rationale TEXT, changes TEXT, engine TEXT,
  assembly TEXT NOT NULL DEFAULT '{"parts":[],"joints":[]}', provenance TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS slices (
  id TEXT PRIMARY KEY, version TEXT REFERENCES versions(id), label TEXT NOT NULL, file TEXT NOT NULL UNIQUE,
  seconds REAL, grams REAL, layers INTEGER, changes INTEGER, purge_g REAL, support_g REAL,
  filaments TEXT NOT NULL DEFAULT '[]', settings TEXT NOT NULL DEFAULT '{}', strategy TEXT NOT NULL DEFAULT '{}',
  provenance TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, printer TEXT NOT NULL, slice TEXT REFERENCES slices(id), version TEXT REFERENCES versions(id),
  external TEXT UNIQUE, status TEXT NOT NULL ${oneOf(STATUS.job)}, started_at TEXT, ended_at TEXT,
  estimated_s REAL, actual_s REAL, paused_s REAL, grams REAL, layer INTEGER, layers INTEGER, percent REAL,
  filaments TEXT NOT NULL DEFAULT '[]', outcome TEXT, story TEXT, meta TEXT NOT NULL DEFAULT '{}',
  provenance TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, job TEXT REFERENCES jobs(id), at TEXT NOT NULL, kind TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info','warning','error')), code TEXT, message TEXT NOT NULL,
  source TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', key TEXT UNIQUE
) STRICT;
CREATE TABLE IF NOT EXISTS checks (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL ${oneOf(STATUS.check)},
  value REAL, limit_value REAL, unit TEXT, method TEXT NOT NULL, limitations TEXT, detail TEXT NOT NULL DEFAULT '{}', at TEXT NOT NULL,
  UNIQUE (subject, name)
) STRICT;
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY, subject TEXT NOT NULL, role TEXT NOT NULL, name TEXT NOT NULL, sha TEXT NOT NULL, bytes INTEGER NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}', at TEXT NOT NULL, UNIQUE (subject, role, name)
) STRICT;
CREATE TABLE IF NOT EXISTS printer_state (
  id TEXT PRIMARY KEY, meta TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS spools (
  id TEXT PRIMARY KEY, brand TEXT, material TEXT NOT NULL, color TEXT, hex TEXT, slot TEXT, remaining_g REAL,
  measured_at TEXT, provenance TEXT NOT NULL DEFAULT '{}', meta TEXT NOT NULL DEFAULT '{}'
) STRICT;
-- One go from Yarden covers one file, one time. Consuming it is one atomic update.
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY, slice TEXT NOT NULL REFERENCES slices(id), sha TEXT NOT NULL, words TEXT NOT NULL, plate_clear INTEGER NOT NULL CHECK (plate_clear IN (0,1)),
  at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, job TEXT REFERENCES jobs(id)
) STRICT;
-- What Yarden decided while looking. Rows are only added; the newest row per subject and kind counts.
CREATE TABLE IF NOT EXISTS marks (
  id INTEGER PRIMARY KEY, subject TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('favourite','verdict','public','comment')),
  value TEXT, note TEXT, by TEXT NOT NULL, at TEXT NOT NULL
) STRICT;
-- What a predictor said about one file, and when. The store sets the time. Rows cannot change, so a later prediction can never pose as an earlier one.
CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY, slice TEXT NOT NULL REFERENCES slices(id), file TEXT NOT NULL, predictor TEXT NOT NULL, code TEXT NOT NULL,
  alarm INTEGER NOT NULL CHECK (alarm IN (0,1)), chance REAL, score REAL, report TEXT NOT NULL, at TEXT NOT NULL, UNIQUE (slice, file, code)
) STRICT;
CREATE TRIGGER IF NOT EXISTS predictions_fixed BEFORE UPDATE ON predictions BEGIN SELECT RAISE(ABORT, 'A prediction never changes.'); END;
CREATE TRIGGER IF NOT EXISTS predictions_once BEFORE INSERT ON predictions WHEN EXISTS (SELECT 1 FROM predictions WHERE id=NEW.id OR (slice=NEW.slice AND file=NEW.file AND code=NEW.code)) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS predictions_dated BEFORE INSERT ON predictions WHEN coalesce(abs(julianday(NEW.at)-julianday('now'))*86400>60, 1) BEGIN SELECT RAISE(ABORT, 'A prediction carries the time at which it is stored.'); END;
CREATE TRIGGER IF NOT EXISTS predictions_kept BEFORE DELETE ON predictions BEGIN SELECT RAISE(ABORT, 'A prediction is never removed.'); END;
-- Orders that Yarden gave on the public site. The row is written together with its effect, so an order works once, also after a restart.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, made_by TEXT, made_at TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('done','refused')), message TEXT NOT NULL, at TEXT NOT NULL
) STRICT;
-- A job or a design that must not appear on the public site.
CREATE TABLE IF NOT EXISTS hidden (subject TEXT PRIMARY KEY, by TEXT NOT NULL, at TEXT NOT NULL) STRICT;
-- What Yarden published: the words of a job, or one picture. The hash names exactly what was shown, so a later change is not public.
CREATE TABLE IF NOT EXISTS published (
  subject TEXT NOT NULL, item TEXT NOT NULL, sha TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (subject, item)
) STRICT;
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY, subject TEXT, text TEXT NOT NULL, options TEXT NOT NULL DEFAULT '[]', asked_by TEXT NOT NULL, at TEXT NOT NULL,
  answer TEXT, answered_by TEXT, answered_at TEXT
) STRICT;
-- What an order said, so another order can never use its ID.
CREATE TABLE IF NOT EXISTS order_content (id TEXT PRIMARY KEY, sha TEXT NOT NULL) STRICT;
-- When something was made visible again. Without this row, a hide that only the site remembers wins.
CREATE TABLE IF NOT EXISTS shown (subject TEXT PRIMARY KEY, at TEXT NOT NULL) STRICT;
-- What the sync remembers about the site.
CREATE TABLE IF NOT EXISTS site_state (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS marks_subject ON marks(subject, kind);
CREATE INDEX IF NOT EXISTS events_job ON events(job, at);
CREATE INDEX IF NOT EXISTS files_subject ON files(subject);
`;
// Words that Yarden wrote on the public site carry this name. They are never a go to print.
export const SITE_VOICE = 'Yarden, on the site';
// The PC could not check who wrote this hide. It counts until Yarden decides. The ID of the order follows.
export const UNSURE = 'unverified:';
const plain = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const JSONS = new Set(['meta', 'assembly', 'provenance', 'filaments', 'settings', 'strategy', 'data', 'detail', 'options']);
const KEYS = { designs: 'id', versions: 'id', slices: 'id', jobs: 'id', checks: 'id', spools: 'id', printer_state: 'id' };
const now = () => new Date().toISOString();
const decode = row => row && Object.fromEntries(Object.entries(row).map(([k, v]) => [k, JSONS.has(k) ? JSON.parse(v) : v]));
const encode = (k, v) => v === undefined ? null : JSONS.has(k) ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v;

export function openStore(home) {
  home ||= HOME(); // an empty LAB_HOME must not open a store in the current folder
  mkdirSync(join(home, 'files'), { recursive: true });
  const db = new DatabaseSync(join(home, 'lab.db'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
  db.exec(SCHEMA);
  const all = (sql, ...args) => db.prepare(sql).all(...args).map(decode);
  const get = (sql, ...args) => decode(db.prepare(sql).get(...args));
  const table = name => { if (!Object.hasOwn(KEYS, name)) throw Error(`Unknown table: ${name}`); return name; };
  // Insert, or change only the fields that are given.
  function put(name, row) {
    table(name);
    if (!row.id || !/^[a-z0-9][a-z0-9._@/-]{0,120}$/.test(row.id)) throw Error(`Invalid id: ${row.id}`);
    const known = db.prepare(`SELECT name FROM pragma_table_info('${name}')`).all().map(c => c.name);
    const extra = Object.keys(row).filter(k => !known.includes(k));
    if (extra.length) throw Error(`Unknown fields for ${name}: ${extra.join(', ')}`);
    const old = db.prepare(`SELECT id FROM ${name} WHERE id=?`).get(row.id);
    const full = { ...row };
    if (!old) for (const k of ['created_at', 'at']) if (known.includes(k) && !full[k]) full[k] = now();
    const keys = Object.keys(full).filter(k => full[k] !== undefined && (!old || k !== 'id'));
    const values = keys.map(k => encode(k, full[k]));
    if (old && keys.length) db.prepare(`UPDATE ${name} SET ${keys.map(k => `${k}=?`).join(',')} WHERE id=?`).run(...values, row.id);
    if (!old) db.prepare(`INSERT INTO ${name} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...values);
    return get(`SELECT * FROM ${name} WHERE id=?`, row.id);
  }
  // Hash and copy in one pass, so the name always belongs to the stored bytes. A recording never fills the memory.
  function keep(bytesOrPath) {
    const part = join(home, 'files', `part-${randomUUID()}`), hash = createHash('sha256');
    const out = openSync(part, 'wx');
    let source, bytes = 0;
    try {
      if (Buffer.isBuffer(bytesOrPath)) { writeFileSync(out, bytesOrPath); hash.update(bytesOrPath); bytes = bytesOrPath.length; }
      else {
        source = openSync(bytesOrPath, 'r');
        const chunk = Buffer.allocUnsafe(1 << 20);
        for (let n; (n = readSync(source, chunk)) > 0; bytes += n) { hash.update(chunk.subarray(0, n)); writeFileSync(out, chunk.subarray(0, n)); }
      }
    } catch (e) { closeSync(out); rmSync(part, { force: true }); throw e; }
    finally { if (source !== undefined) closeSync(source); }
    closeSync(out);
    const sha = hash.digest('hex'), target = pathOf(sha);
    if (existsSync(target)) rmSync(part);
    else { mkdirSync(join(home, 'files', sha.slice(0, 2)), { recursive: true }); renameSync(part, target); }
    return { sha, bytes };
  }
  const pathOf = sha => { if (!/^[0-9a-f]{64}$/.test(sha)) throw Error('Invalid file hash'); return join(home, 'files', sha.slice(0, 2), sha); };
  // A changed file under a known name replaces the link. The old bytes stay in the store.
  function attach(subject, role, path, { name = basename(path), meta = {} } = {}) {
    const { sha, bytes } = keep(path);
    db.prepare(`INSERT INTO files (subject,role,name,sha,bytes,meta,at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT (subject,role,name) DO UPDATE SET sha=excluded.sha, bytes=excluded.bytes, meta=excluded.meta, at=excluded.at`)
      .run(subject, role, name, sha, bytes, JSON.stringify({ ext: extname(name).slice(1).toLowerCase(), ...meta }), now());
    return get('SELECT * FROM files WHERE subject=? AND role=? AND name=?', subject, role, name);
  }
  // `key` makes a repeated report of the same event harmless.
  function event(e) {
    const r = db.prepare(`INSERT OR IGNORE INTO events (job,at,kind,severity,code,message,source,data,key) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(e.job ?? null, e.at ?? now(), e.kind, e.severity ?? 'info', e.code ?? null, e.message, e.source, JSON.stringify(e.data ?? {}), e.key ?? null);
    return r.changes === 1;
  }
  function check(subject, c) {
    return put('checks', { ...c, id: `${subject}@${c.name}`, subject, at: now() });
  }
  function approve(slice, { words, plateClear, minutes = 60 }) {
    const row = get('SELECT * FROM slices WHERE id=?', slice);
    if (!row) throw Error(`Unknown slice: ${slice}`);
    if (!words?.trim()) throw Error("Quote Yarden's own words. A request for a slice or research is not a go.");
    // An answer on the site belongs to its question. A visitor's words are a wish.
    const said = plain(words), other = [
      ...all('SELECT answer AS t FROM questions WHERE answered_by=?', SITE_VOICE), ...all('SELECT message AS t FROM events WHERE source=?', SITE_VOICE),
      ...all("SELECT json_extract(meta,'$.request.details') AS t FROM designs WHERE json_extract(meta,'$.idea')=1"),
    ].map(r => plain(r.t)).filter(Boolean);
    if (!said || /\b(?:on|from|via|in) (?:the|a) (?:site|desk|website)\b/.test(said) || other.some(t => t === said || (t.length >= 12 && said.includes(t)) || (said.length >= 12 && t.includes(said)))) throw Error('These words come from the site. An answer or a note there is never a go. Ask Yarden for a go for this file and quote it.');
    // "Yes, go" may only repeat a "Yes" that belongs to a question about this print.
    const near = [slice, row.version, row.version?.split('/')[0], ...all('SELECT id FROM jobs WHERE slice=?', slice).map(j => j.id)].filter(Boolean), day = Date.now() - 24 * 3600e3;
    const answers = all('SELECT subject,answer,answered_at FROM questions WHERE answered_by=? AND answer IS NOT NULL', SITE_VOICE).filter(q => near.includes(q.subject) && Date.parse(q.answered_at) > day).map(q => plain(q.answer)).filter(Boolean);
    if (answers.some(a => ` ${said} `.includes(` ${a} `))) throw Error('Yarden gave this answer on the site for this print in the last 24 hours. An answer there is never a go. Ask Yarden for a go in the thread and quote other words that name the file.');
    const id = randomUUID();
    db.prepare('INSERT INTO approvals (id,slice,sha,words,plate_clear,at,expires_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, slice, row.file, words, plateClear === true ? 1 : 0, now(), new Date(Date.now() + minutes * 60e3).toISOString());
    return get('SELECT * FROM approvals WHERE id=?', id);
  }
  // Call this right before the send. It succeeds once, for the approved bytes, with an empty plate.
  function consumeApproval(id, sha, job = null) {
    const r = db.prepare(`UPDATE approvals SET used_at=?, job=? WHERE id=? AND sha=? AND plate_clear=1 AND used_at IS NULL AND expires_at>?`)
      .run(now(), job, id, sha, now());
    if (r.changes !== 1) throw Error('No valid go: it is missing, used, expired, for another file, or the plate was not confirmed empty.');
    return get('SELECT * FROM approvals WHERE id=?', id);
  }
  // `report` is the JSON of the predictor and must name the file of the slice. The first answer of one version of the code stays; a repeat returns it.
  function predict(slice, { predictor, code, report }) {
    const s = get('SELECT file FROM slices WHERE id=?', slice), r = JSON.parse(report);
    if (!s) throw Error(`Unknown slice: ${slice}`);
    if (r.sha !== s.file) throw Error('This prediction is about another file.');
    if (!predictor || !code || !['at risk', 'no serious risk'].includes(r.verdict)) throw Error('A prediction needs its version, its code and a verdict.');
    const known = get('SELECT * FROM predictions WHERE slice=? AND file=? AND code=?', slice, s.file, code);
    if (known) return { ...known, added: false };
    const { sha } = keep(Buffer.from(report)), at = now();
    const added = db.prepare('INSERT OR IGNORE INTO predictions (slice,file,predictor,code,alarm,chance,score,report,at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(slice, s.file, predictor, code, Number(r.verdict === 'at risk'), r.p_fail ?? null, r.model_score ?? null, sha, at).changes === 1;
    return { ...get('SELECT * FROM predictions WHERE slice=? AND file=? AND code=?', slice, s.file, code), added };
  }
  // favourite: '1' or null. verdict: chosen, rejected or null, and also changes the status of the version.
  // public: a JSON list of {role,name,sha}, so a file that changes later is no longer selected.
  // comment: a remark, with the place on the model as JSON {part,at:[x,y,z]} in part coordinates, or null for the whole.
  function mark(subject, { kind, value = null, note = null, by }) {
    if (!by?.trim()) throw Error('Say who decided this.');
    if (kind === 'verdict' && ![null, 'chosen', 'rejected'].includes(value)) throw Error(`Unknown verdict: ${value}`);
    const own = !db.isTransaction;
    if (own) db.exec('BEGIN IMMEDIATE');
    try {
      if (kind === 'verdict') {
        const v = get('SELECT * FROM versions WHERE id=?', subject);
        if (!v) throw Error(`Unknown version: ${subject}`);
        if (value === 'chosen') db.prepare("UPDATE versions SET status='superseded' WHERE design=? AND status='chosen' AND id<>?").run(v.design, subject);
        if (value || ['chosen', 'rejected'].includes(v.status)) db.prepare('UPDATE versions SET status=? WHERE id=?').run(value ?? 'candidate', subject);
      }
      db.prepare('INSERT INTO marks (subject,kind,value,note,by,at) VALUES (?,?,?,?,?,?)').run(subject, kind, value, note, by, now());
      if (own) db.exec('COMMIT');
    } catch (e) { if (own) db.exec('ROLLBACK'); throw e; }
    return marksOf(subject);
  }
  // One order, one effect. `effect` returns the words for Yarden, or throws an error with `refused: true`. Any other error leaves the order open.
  function settle(order, effect) {
    const known = () => get('SELECT * FROM orders WHERE id=?', order.id);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (known()) {
        const first = get('SELECT sha FROM order_content WHERE id=?', order.id)?.sha; db.exec('COMMIT');
        if (order.sha && first && first !== order.sha) return { ...known(), kind: order.kind, subject: order.subject, state: 'refused', message: 'This ID belongs to an earlier order with other content. Nothing was changed.', repeated: true, clash: true };
        return { ...known(), repeated: true };
      }
      let state = 'done', message;
      db.exec('SAVEPOINT effect');
      try { message = effect(); } catch (e) { if (!e.refused) throw e; db.exec('ROLLBACK TO effect'); state = 'refused'; message = e.message; }
      db.prepare('INSERT INTO orders (id,kind,subject,made_by,made_at,state,message,at) VALUES (?,?,?,?,?,?,?,?)').run(order.id, order.kind, order.subject, order.by ?? null, order.at, state, message, now());
      if (order.sha) db.prepare('INSERT INTO order_content (id,sha) VALUES (?,?)').run(order.id, order.sha);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { ...known(), repeated: false };
  }
  function hide(subject, on, by) {
    if (on) { db.prepare('INSERT INTO hidden (subject,by,at) VALUES (?,?,?) ON CONFLICT (subject) DO UPDATE SET by=excluded.by, at=excluded.at WHERE substr(hidden.by,1,11)=\'unverified:\' AND substr(excluded.by,1,11)<>\'unverified:\'').run(subject, by, now()); db.prepare('DELETE FROM shown WHERE subject=?').run(subject); }
    else { db.prepare('DELETE FROM hidden WHERE subject=?').run(subject); db.prepare('INSERT INTO shown (subject,at) VALUES (?,?) ON CONFLICT (subject) DO UPDATE SET at=excluded.at').run(subject, now()); }
  }
  // A design hides all of its prints and plans.
  const isHidden = (...subjects) => subjects.some(s => s && db.prepare('SELECT 1 FROM hidden WHERE subject=?').get(s) !== undefined);
  const unsure = subject => Boolean(subject && get('SELECT 1 AS n FROM hidden WHERE subject=? AND substr(by,1,11)=?', subject, UNSURE));
  function siteState(key, value) {
    if (value !== undefined) db.prepare('INSERT INTO site_state (key,value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
    const r = db.prepare('SELECT value FROM site_state WHERE key=?').get(key); return r ? JSON.parse(r.value) : null;
  }
  function ask({ id = randomUUID(), subject = null, text, options = [], by }) {
    if (!text?.trim() || !by?.trim()) throw Error('A question needs its text and who asks.');
    if (!Array.isArray(options) || options.some(o => typeof o !== 'string' || !o.trim())) throw Error('options is a list of short answers.');
    db.prepare('INSERT INTO questions (id,subject,text,options,asked_by,at) VALUES (?,?,?,?,?,?)').run(id, subject, text, JSON.stringify(options), by, now());
    return get('SELECT * FROM questions WHERE id=?', id);
  }
  const marksOf = subject => Object.fromEntries(all('SELECT kind,value,note,by,at FROM marks WHERE subject=? AND kind<>\'comment\' ORDER BY id', subject).map(({ kind, ...m }) => [kind, m]));
  const commentsOf = subject => all("SELECT id,value AS place,note,by,at FROM marks WHERE subject=? AND kind='comment' ORDER BY id", subject).map(c => ({ ...c, place: c.place && JSON.parse(c.place) }));
  const filesOf = subject => all('SELECT * FROM files WHERE subject=? ORDER BY role,name', subject);
  const checksOf = subject => all('SELECT * FROM checks WHERE subject=? ORDER BY name', subject);
  return {
    home, db, all, get, put, keep, attach, event, check, approve, consumeApproval, predict, mark, settle, hide, isHidden, unsure, siteState, ask, marksOf, commentsOf, pathOf, filesOf, checksOf,
    size: sha => statSync(pathOf(sha)).size,
    version: id => { const v = get('SELECT * FROM versions WHERE id=?', id); return v && { ...v, marks: marksOf(id), comments: commentsOf(id), files: filesOf(id), checks: checksOf(id), slices: all('SELECT * FROM slices WHERE version=? ORDER BY created_at', id), jobs: all('SELECT * FROM jobs WHERE version=? ORDER BY started_at', id) }; },
    design: id => { const d = get('SELECT * FROM designs WHERE id=?', id); return d && { ...d, versions: all('SELECT * FROM versions WHERE design=? ORDER BY created_at,id', id).map(v => ({ ...v, marks: marksOf(v.id) })) }; },
    job: id => { const j = get('SELECT * FROM jobs WHERE id=?', id); return j && { ...j, files: filesOf(id), events: all('SELECT * FROM events WHERE job=? ORDER BY at,id', id), checks: checksOf(id) }; },
    close: () => db.close(),
  };
}
