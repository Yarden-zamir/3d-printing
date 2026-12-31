#!/usr/bin/env node
// The one command for agents. Every command prints JSON. A failure prints {"error"} and exits 1.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openStore } from './store.mjs';
import { readSliceFile } from './slice-file.mjs';
import { recordsOf } from '../tools/hidden.mjs';

const HELP = {
  'design list': '', 'design show <id>': 'with every version', 'design put <file.json|->': 'create or change a design',
  'version show <id>': 'with files, checks, slices and jobs', 'version put <file.json|->': 'create or change a draft: design, label, parent, rationale, changes, engine, assembly',
  'file add <subject> <role> <path>': 'roles: source, step, mesh, glb, render, video, report, project, gcode, photo, timelapse, recording, log',
  'check add <subject> <file.json|->': 'one check or a list: name, status, value, limit_value, unit, method, limitations, detail',
  'slice add <file.gcode.3mf> [--version id] [--label text]': 'reads time, grams, filaments and changes from the file, and starts the risk advice of lab/twin in the background',
  'slice show <id>': '', 'job list': '', 'job show <id>': 'with events, files and checks', 'job put <file.json|->': '',
  'event add <file.json|->': '', 'spool list': '', 'spool put <file.json|->': '',
  'mark list [subject]': "what Yarden marked as favourite, chosen, rejected or public, with their note. Marks are made in lab/web.",
  'question add <file.json|->': 'ask Yarden on the site: text, by, and if useful options. Name the slice or job in subject, so an answer can never pass as a go for it. Nobody else sees it', 'question list': 'with the answers',
  'hide <job|design>': 'keep it off the public site, such as a gift. `show <job|design>` takes it back', 'show <job|design>': '',
  hidden: 'the archive records that the next release leaves out',
  "approve <slice> --words <Yarden's words> [--plate-clear]": 'one print of one file, valid for an hour. Never invent these words.',
};
const input = path => JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'));
const { values, positionals: [noun, verb, ...rest] } = parseArgs({
  allowPositionals: true,
  options: { version: { type: 'string' }, label: { type: 'string' }, words: { type: 'string' }, 'plate-clear': { type: 'boolean' }, plate: { type: 'string' } },
});
export function addSlice(store, path, { version = null, label = basename(path).replace(/\.gcode\.3mf$/, ''), plate } = {}) {
  const facts = readSliceFile(path);
  const p = plate ? facts.plates.find(x => x.index === Number(plate)) : facts.plates[0];
  if (!p || (!plate && facts.plates.length > 1)) throw Error(`Choose one of plates ${facts.plates.map(x => x.index).join(', ')} with --plate`);
  const { sha } = store.keep(path);
  const known = store.get('SELECT id FROM slices WHERE file=?', sha);
  const slice = store.put('slices', {
    id: known?.id ?? `slice-${sha.slice(0, 12)}`, version: version ?? undefined, label, file: sha, seconds: p.seconds, grams: p.grams, layers: p.layers, changes: p.changes, purge_g: p.purge_g,
    filaments: p.filaments, settings: { slicer: facts.slicer, overrides: facts.overrides, plate: p.index, support: p.support, warnings: p.warnings, ...facts.settings },
    provenance: { seconds: 'slicer estimate', grams: 'slicer estimate', purge_g: 'flush lengths in the G-code, without the prime tower' },
  });
  store.attach(slice.id, 'gcode', path);
  return slice;
}
function run(store) {
  const need = v => { if (v === undefined) throw Error('An argument is missing. Run without arguments for help.'); return v; };
  const found = (v, id) => { if (!v) throw Error(`Not found: ${id}`); return v; };
  switch (`${noun ?? ''} ${verb ?? ''}`) {
    case 'design list': return store.all('SELECT d.id,d.title,d.created_at,(SELECT count(*) FROM versions v WHERE v.design=d.id) AS versions FROM designs d ORDER BY d.created_at DESC');
    case 'design show': return found(store.design(need(rest[0])), rest[0]);
    case 'version show': return found(store.version(need(rest[0])), rest[0]);
    case 'slice show': return found(store.get('SELECT * FROM slices WHERE id=?', need(rest[0])), rest[0]);
    case 'job list': return store.all('SELECT id,title,status,started_at,ended_at,estimated_s,actual_s,grams FROM jobs ORDER BY started_at DESC');
    case 'job show': return found(store.job(need(rest[0])), rest[0]);
    case 'mark list': return store.all(`SELECT * FROM marks ${rest[0] ? 'WHERE subject=?' : ''} ORDER BY id DESC`, ...rest.slice(0, 1));
    case 'spool list': return store.all('SELECT * FROM spools ORDER BY slot,id');
    case 'design put': case 'version put': case 'job put': case 'spool put': return store.put(`${noun}s`, input(need(rest[0])));
    case 'question add': return store.ask(input(need(rest[0])));
    case 'question list': return store.all('SELECT * FROM questions ORDER BY at DESC');
    case 'file add': return store.attach(need(rest[0]), need(rest[1]), need(rest[2]));
    case 'check add': return [input(need(rest[1]))].flat().map(c => store.check(rest[0], c));
    case 'slice add': {
      const slice = addSlice(store, need(rest[0]), values);
      // Advice counts only when it is older than the print, so it starts here, on its own, and never delays or blocks.
      if (!process.env.LAB_NO_ADVICE) spawn(process.execPath, [fileURLToPath(new URL('twin/cli.mjs', import.meta.url)), 'advise', slice.id], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return { ...slice, advice: process.env.LAB_NO_ADVICE ? 'not started' : `started: node lab/twin/cli.mjs advise ${slice.id}` };
    }
    case 'hidden ': return recordsOf(store.db, JSON.parse(readFileSync(new URL('../data/prints.json', import.meta.url), 'utf8')));
    case 'event add': return { added: store.event(input(need(rest[0]))) };
    default:
      if ((noun === 'hide' || noun === 'show') && verb) {
        found(store.get('SELECT id FROM jobs WHERE id=? UNION SELECT id FROM designs WHERE id=?', verb, verb), verb);
        store.hide(verb, noun === 'hide', 'cli');
        return { subject: verb, hidden: store.isHidden(verb), note: 'The site follows when lab/web/sync.mjs runs. A record in data/prints.json also needs a release with tools/release.mjs.' };
      }
      if (noun === 'approve') return store.approve(need(verb), { words: values.words, plateClear: values['plate-clear'] });
      return { usage: 'node lab/cli.mjs <command>', commands: HELP };
  }
}
if (import.meta.main) {
  let store;
  try { store = openStore(); console.log(JSON.stringify(run(store), null, 2)); }
  catch (e) { console.log(JSON.stringify({ error: e.message })); process.exitCode = 1; }
  finally { store?.close(); }
}
