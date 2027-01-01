import {
  readFileSync as read,
  writeFileSync as write,
  copyFileSync,
  rmSync,
  mkdirSync,
  lstatSync,
  realpathSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate, topicsFor } from '../site/shared/core.js';
import { checkFilaments } from '../site/archive/filaments.js';
import { linkedDesigns } from './linked-designs.mjs';
import { leaveOut, listed } from './hidden.mjs';
import { approvedParts, playBundle, playData, viewerBundle } from './preview-build.mjs';
import { viewFiles } from './view-files.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const json = (name) => JSON.parse(read('data/' + name + '.json', 'utf8'));
const local = process.env.REHEARSE === 'local';
if (process.env.REHEARSE && !local) throw Error('Unknown build mode');
let models = ['cases', 'studies', 'published-models'].flatMap(json);
const colors = json('view-colors');
let prints = json('prints').sort((a, b) => b.date.localeCompare(a.date));
let sources = json('sources');
// tools/release.mjs passes the hidden records. Without it, the build is for tests and says so in its note.
const hidden = listed(process.env.LAB_HIDDEN, prints);
if (new Set(prints.filter((p) => p.job).map((p) => p.job)).size !== prints.filter((p) => p.job).length) throw Error('Two records name the same job');
const filaments = { ...json('filaments'), shades: json('filament-colors'), spools: json('spools') };
const { choices } = checkFilaments(filaments);
validate({ models, prints, sources });
const assetsOf = () => new Set([
  ...linkedDesigns(prints, sources, models).map((m) => m.image).filter(Boolean),
  ...models.map((m) => m.image),
  ...models.flatMap(viewFiles),
  ...prints.flatMap((p) => p.media.flatMap((x) => [x.file, x.poster].filter(Boolean))),
]);
const manifest = { ...json('published'), ...json('turntables') };
if (Object.keys(manifest).length !== assetsOf().size) throw Error('Publication list and media count differ');
({ models, prints, sources } = leaveOut({ models, prints, sources }, hidden));
validate({ models, prints, sources });
const linked = linkedDesigns(prints, sources, models);
const assets = assetsOf();
for (const f of assets) {
  const file = resolve('media', f);
  if (!file.startsWith(resolve('media') + sep) || realpathSync(file) !== file || !lstatSync(file).isFile())
    throw Error('Unsafe media ' + f);
  const data = read(file);
  if (createHash('sha256').update(data).digest('hex') !== manifest[f])
    throw Error('Review the publication hash for ' + f);
  const format =
    data.subarray(8, 12).toString() === 'WEBP' && data.subarray(0, 4).toString() === 'RIFF'
      ? 'webp'
      : data.readUInt16BE(0) === 0xffd8
        ? 'jpg'
        : data.subarray(4, 8).toString() === 'ftyp'
          ? 'mp4'
          : '';
  if (
    !format ||
    !f.endsWith('.' + format) ||
    data.includes(Buffer.from('Exif\0\0')) ||
    data.includes(Buffer.from('http://ns.adobe.com/xap/'))
  )
    throw Error('Unexpected format or metadata in ' + f);
}
const safe = (value, keys) => {
  for (const k of Object.keys(value)) if (!keys.includes(k)) throw Error('Unexpected public field ' + k);
};
for (const m of models) {
  safe(m, ['id', 'name', 'series', 'source', 'device', 'variant', 'description', 'image', 'photo', 'estimate', 'mm', 'size', 'areas']);
  for (const area of m.areas || []) {
    safe(area, ['name', 'filament']);
    if (!choices.get(area.filament)?.paints.length) throw Error('Missing area color for ' + m.id);
  }
  if (!/^#[0-9a-f]{6}$/i.test(colors[m.id])) throw Error('Missing or invalid preview color for ' + m.id);
  m.tone = colors[m.id];
  if (m.estimate) safe(m.estimate, ['minutes', 'grams', 'warning']);
}
for (const p of prints) {
  safe(p, [
    'id',
    'title',
    'date',
    'summary',
    'story',
    'outcomes',
    'material',
    'printer',
    'setup',
    'duration',
    'weight',
    'media',
    'job',
  ]);
  if (p.job !== undefined && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(p.job)) throw Error('Invalid job of ' + p.id);
  for (const x of p.media) safe(x, ['id', 'file', 'poster', 'caption', 'by', 'of']);
}
for (const s of Object.values(sources))
  safe(s, [
    'title',
    'by',
    'url',
    'license',
    'licenseUrl',
    'change',
    'creditUrl',
    'creditTitle',
    'standalone',
    'device',
    'illustration',
    'photo',
  ]);
const fileLimits = json('file-limits');
safe(fileLimits, ['perFileBytes', 'perRequest', 'perPerson', 'siteBytes', 'formats']);
const previews = json('previews');
const parts = await approvedParts(models, previews);
const data = JSON.stringify({ models, linked, prints, sources, filaments, fileLimits });
if (/\/Users\/|\.3mf\b|\.gcode|\.stl\b|@[\w-]+\.\w+|:\/\/localhost/i.test(data))
  throw Error('Private data in public manifest');
const topics = topicsFor(models, prints);
if (new Set(topics).size !== topics.length || topics.some((t) => t.length > 64))
  throw Error('Duplicate or long discussion target');
const out = '.local';
const path = local ? process.env.SITE_OUT || '.local/preview' : 'dist';
if (local && !/^\.local\/preview(-[\w-]+)?$/.test(path)) throw Error('Unsafe build path');
if (local) {
  mkdirSync(out, { recursive: true });
  if (realpathSync(out) !== resolve(out)) throw Error('Unsafe build path');
}
rmSync(path, { recursive: true, force: true });
const add = (dest, src) => {
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
};
const folders = ['archive', 'comments'];
for (const app of folders) {
  for (const file of ['index.html', 'app.js', 'style.css'])
    add(path + '/' + app + '/' + file, 'site/' + app + '/' + file);
  for (const file of ['core.js', 'forms.js', 'base.css', 'mark.svg'])
    add(path + '/' + app + '/' + file, 'site/shared/' + file);
  for (const font of ['space-grotesk', 'dm-sans'])
    for (const ext of ['.woff2', '-LICENSE.txt'])
      add(path + '/' + app + '/' + font + ext, 'site/fonts/' + font + ext);
  const hosts = local
    ? ['http://127.0.0.1:8911', 'http://127.0.0.1:8912']
    : ['https://prints.yarden-zamir.com', 'https://print-comments.yarden-zamir.com'];
  const base = path + '/' + app + '/';
  write(
    base + 'origins.js',
    `export const archive=${JSON.stringify(hosts[0])}, comments=${JSON.stringify(hosts[1])};\n`,
  );
  if (local)
    write(
      base + 'index.html',
      read(base + 'index.html', 'utf8').replaceAll('https://print-comments.yarden-zamir.com', hosts[1]),
    );
}
const extra = [
  'filaments.js',
  'picker.js',
  'picker.css',
  'share.jpg',
  'orbit.js',
  'controls.css',
  'choices.js',
  'files.js',
  'request-input.js',
  'fields.js',
  'lab.js',
  'lab.css',
  'desk.js',
  'desk-state.js',
];
// Load the modules and the catalog together instead of one after another.
const page = path + '/archive/index.html';
const early = ['core.js', 'forms.js', 'origins.js', ...extra.filter((f) => f.endsWith('.js') && !f.startsWith('desk'))]
  .map((f) => `<link rel="modulepreload" href="/${f}" />`)
  .concat('<link rel="preload" href="/catalog.json" as="fetch" crossorigin />')
  .join('\n    ');
const entry = '<script type="module" src="/app.js"></script>';
if (!read(page, 'utf8').includes(entry)) throw Error('Update the preload list');
write(page, read(page, 'utf8').replace(entry, early + '\n    ' + entry));
for (const file of extra)
  add(path + '/archive/' + file, 'site/archive/' + file);
for (const f of assets) add(path + '/archive/' + f, 'media/' + f);
mkdirSync(path + '/archive/shapes');
for (const [digest, part] of parts) write(path + '/archive/shapes/' + digest + '.bin', part);
write(path + '/archive/viewer.js', await viewerBundle());
const playground = await playBundle();
write(path + '/archive/play.js', playground.script);
write(path + '/archive/rapier.wasm', playground.engine);
add(path + '/archive/play.css', 'site/archive/play.css');
mkdirSync(path + '/archive/play');
for (const [id, text] of playData(models, previews)) write(path + '/archive/play/' + id + '.json', text);
write(path + '/archive/catalog.json', data);
write(path + '/comments/topics.json', JSON.stringify(topics));
// Outside of both sites. The build step of the recipe refuses this note; only tools/release.mjs writes another one.
write(path + '/release.json', JSON.stringify({ kind: 'test' }) + '\n');
console.log(
  `Built ${models.length} 3D models, ${linked.length} linked designs, ${parts.size} preview parts, ${prints.length} print records, ${assets.size} reviewed media files and ${topics.length} comment topics.${hidden.length ? ` ${hidden.length} hidden records were left out.` : ''}`,
);
