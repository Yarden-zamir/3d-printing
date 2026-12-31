#!/usr/bin/env node
// The one way to make a release. It runs on the workshop PC, because only its store knows which prints Yarden hid.
//   node tools/release.mjs            sync once, take the hidden list, build dist, mark it as a release
//   node tools/release.mjs --first    the same without the sync, while the live site has no collections for it yet
//   node tools/release.mjs verify     what the build step of kitshn.recipe.ts runs: refuse everything else
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { settings } from '../lab/web/sync.mjs';
import { recordsOf } from './hidden.mjs';

export const RECENT_MS = 24 * 3600e3, GOOD_MS = 6 * 3600e3;
const NOTE = 'release.json';
const stop = (message) => {
  throw Error('No release. ' + message);
};
export const cardOf = (recipe) => /\barchive: site\(\{[\s\S]*?\bcard: '([0-9a-f-]{36})'/.exec(recipe)?.[1] ?? stop('kitshn.recipe.ts names no card for the archive.');

// Reads the store without changing it. Says why it cannot be trusted, else which records are hidden.
export function check({ home, card, prints, root = '.', first = false, since = 0, now = Date.now() }) {
  if (settings(home).card !== card) stop(`The store in ${home} does not belong to the archive site. LAB_HOME may point to a scratch store. On the workshop PC run "node lab/web/sync.mjs setup --card ${card}".`);
  const file = join(home, 'lab.db');
  if (!existsSync(file)) stop('There is no store in ' + home + '.');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const has = (table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
    if (!has('hidden') || !has('site_state')) stop('This store was never opened by the present version, so it cannot say what is hidden. Run "node lab/cli.mjs hidden", read the list and start again.');
    const unknown = prints.filter((p) => p.job && !db.prepare('SELECT 1 FROM jobs WHERE id=?').get(p.job));
    if (unknown.length) stop('The store does not know these prints of the archive, so it is not the one of the workshop: ' + unknown.map((p) => p.id).join(', '));
    const pass = JSON.parse(db.prepare("SELECT value FROM site_state WHERE key='pass'").get()?.value ?? 'null');
    if (first) {
      if (pass) stop('This store has reached the site before, so this is not the first release. Leave out --first.');
    } else {
      if (!pass) stop('This store has never reached the site, or its rows were withdrawn. Run "node lab/web/sync.mjs once". For the very first release use --first.');
      if (pass.card !== card) stop('The last pass of this store went to another site.');
      if (pass.home !== realpathSync.native(home)) stop('This is a copy of the store that syncs. Use the original.');
      if (!(Date.parse(pass.at) >= Math.max(since, now - RECENT_MS))) stop(`The last pass was ${pass.at}. Run "node lab/web/sync.mjs once" and start again.`);
      if (pass.blocked) stop(`The last pass would remove ${pass.blocked} public rows, so this store may be old or empty. Look at it first.`);
    }
    const hidden = recordsOf(db, prints), copy = join(root, 'private/hidden.json');
    if (existsSync(copy)) {
      const other = JSON.parse(readFileSync(copy, 'utf8'));
      if (!Array.isArray(other) || JSON.stringify([...new Set(other)].sort()) !== JSON.stringify(hidden)) stop(`private/hidden.json and the store disagree. Store: ${hidden.join(', ') || 'nothing'}. File: ${Array.isArray(other) ? other.join(', ') || 'nothing' : 'not a list'}. Find out which is right, then correct or remove the file.`);
    }
    return hidden;
  } finally {
    db.close();
  }
}
// The live site before its first release knows no query "lab". Any other answer means that people may already have hidden something there.
export async function isFirst(origin, get = fetch) {
  const r = await get(origin + '/_kitshn/query/lab', { method: 'POST', headers: { origin, 'x-kitshn-requested': '1', 'content-type': 'application/json' }, body: '{"params":{"after":""}}', signal: AbortSignal.timeout(20000) });
  const body = await r.json().catch(() => null);
  return r.status === 404 && body?.error?.code === 'not-found';
}
export const digest = (out) => {
  const hash = createHash('sha256');
  const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).filter((f) => relative(out, f) !== NOTE).sort();
  for (const f of files) hash.update(relative(out, f).replaceAll('\\', '/') + '\0').update(createHash('sha256').update(readFileSync(f)).digest());
  return hash.digest('hex');
};
export async function release({ home, card, prints, root = '.', out = 'dist', origin, first = false, once, build, get, now = Date.now, say = console.log }) {
  check({ home, card, prints, root, first });
  const since = now();
  if (first) {
    if (!(await isFirst(origin, get))) stop('The live site already has the collections of the sync. Run "node lab/web/sync.mjs once", then this command without --first.');
  } else await once({ since, seen: () => { try { return check({ home, card, prints, root, since }) && true; } catch { return false; } } });
  const hidden = check({ home, card, prints, root, first, since: first ? 0 : since });
  await build(hidden);
  writeFileSync(join(out, NOTE), JSON.stringify({ kind: 'release', at: new Date(now()).toISOString(), first, hidden, digest: digest(out) }, null, 2) + '\n');
  say(hidden.length ? `Left out, because Yarden hid them: ${hidden.join(', ')}.` : 'Nothing is hidden.');
  return hidden;
}
export function verify({ home, card, prints, root = '.', out = 'dist', now = Date.now() }) {
  const file = join(out, NOTE), note = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null, again = ' Run "node tools/release.mjs" and deploy its result.';
  if (note?.kind !== 'release') stop('This build is only for tests and may contain hidden prints.' + again);
  if (!(now - Date.parse(note.at) < GOOD_MS)) stop('This release was built more than six hours ago. Yarden may have hidden something since.' + again);
  if (note.digest !== digest(out)) stop('The files changed after the release was built.' + again);
  // After the first release of the comments a pass may already have happened, and that is fine.
  let hidden;
  try { hidden = check({ home, card, prints, root, first: note.first }); } catch (e) { if (!note.first) throw e; hidden = check({ home, card, prints, root }); }
  if (JSON.stringify(hidden) !== JSON.stringify(note.hidden)) stop('Another print was hidden or shown since the build.' + again);
  return note;
}

async function main() {
  const root = resolve(import.meta.dirname, '..'), args = process.argv.slice(2), known = args.every((a) => ['verify', '--first'].includes(a)) && args.length < 2;
  if (!known) throw Error('Use no argument, --first or verify. docs/one-site.md explains them.');
  process.chdir(root);
  const prints = JSON.parse(readFileSync('data/prints.json', 'utf8')), at = { home: resolve(process.env.LAB_HOME || join(homedir(), '.print-lab')), card: cardOf(readFileSync('kitshn.recipe.ts', 'utf8')), prints };
  if (args[0] === 'verify') {
    const note = verify(at);
    return console.log(`Release of ${note.at}, ${note.hidden.length} hidden records left out.`);
  }
  const node = (file, argv, env = {}, stdio = 'inherit') => spawnSync(process.execPath, [file, ...argv], { stdio, encoding: 'utf8', env: { ...process.env, LAB_HOME: at.home, ...env } });
  await release({
    ...at, origin: 'https://prints.yarden-zamir.com', first: args[0] === '--first',
    async once({ seen }) {
      const r = node('lab/web/sync.mjs', ['once'], {}, ['ignore', 'inherit', 'pipe']);
      if (r.status === 0) return;
      if (!/Another sync runs already/.test(r.stderr)) stop('The sync did not finish: ' + r.stderr.trim());
      console.log('The sync runs already. Waiting for its next pass.');
      for (const end = Date.now() + 3 * 60e3; Date.now() < end; await pause(3000)) if (seen()) return;
      stop('The running sync made no pass within three minutes.');
    },
    build(hidden) {
      mkdirSync('.local', { recursive: true });
      writeFileSync('.local/hidden.json', JSON.stringify(hidden));
      if (node('tools/build.mjs', [], { REHEARSE: '', LAB_HIDDEN: '.local/hidden.json' }).status !== 0) stop('The build failed.');
    },
  });
  console.log('dist is ready. Deploy comments, then archive, within six hours: docs/one-site.md, Release.');
}
if (import.meta.main) await main().catch((e) => { console.error(e.message); process.exitCode = 1; });
