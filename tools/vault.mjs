import { readFileSync, writeFileSync, realpathSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const load = (f) => JSON.parse(readFileSync(f));
const digest = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const [mode, ...targets] = process.argv.slice(2);
if (mode === 'approve') {
  if (!targets.length) throw Error('List each reviewed file under media/ explicitly.');
  const manifest = load('data/published.json');
  for (const f of targets) {
    const path = resolve('media', f);
    if (
      !/^(?:approved\/[a-z0-9-]+\.(?:jpg|webp|mp4)|models\/[a-z0-9-]+\.webp)$/.test(f) ||
      realpathSync(path) !== path
    )
      throw Error('Invalid asset ' + f);
    manifest[f] = digest(path);
    console.log('Recorded publication hash', f);
  }
  writeFileSync('data/published.json', JSON.stringify(manifest, null, 2) + '\n');
} else if (mode === 'approve-views') {
  if (!targets.length) throw Error('List each reviewed model ID.');
  const manifest = load('data/turntables.json');
  const models = ['cases', 'studies', 'published-models'].flatMap((name) => load('data/' + name + '.json'));
  for (const id of targets) {
    if (!models.some((m) => m.id === id) || !/^[a-z0-9-]+$/.test(id)) throw Error('Unknown model ' + id);
    for (const kind of ['cover', 'card', 'spin', 'orbit', 'inspect']) {
      const name = 'orbit/' + id + '-' + kind + '.webp';
      const path = resolve('media', name);
      if (realpathSync(path) !== path || !statSync(path).isFile()) throw Error('Unsafe sheet ' + path);
      manifest[name] = digest(path);
    }
  }
  writeFileSync('data/turntables.json', JSON.stringify(manifest, null, 2) + '\n');
} else if (mode === 'verify' || mode === 'locate') {
  const source = realpathSync(process.env.PRINT_ARCHIVE || 'private/archive');
  const entries = load('data/private-files.json');
  const wanted = targets.length ? targets : Object.keys(entries);
  const seen = new Map();
  for (const key of wanted) {
    if (!Object.hasOwn(entries, key)) throw Error('Unknown case ID ' + key);
    const entry = entries[key];
    for (const [rel, expected] of Object.entries(entry.sha256)) {
      const path = realpathSync(join(source, rel));
      if (!path.startsWith(source + sep) || !statSync(path).isFile()) throw Error('Invalid private path');
      if (!seen.has(path)) seen.set(path, digest(path));
      if (seen.get(path) !== expected) throw Error('Unexpected change to ' + rel);
    }
    if (mode === 'locate') console.log(key, join(source, entry.project), 'object', entry.objectId);
  }
  console.log('Verified', wanted.length, 'cases from', seen.size, 'files.');
} else throw Error('Use verify, locate <case ID>, approve <media path> or approve-views <model ID>.');
