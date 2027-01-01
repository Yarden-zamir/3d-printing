// Build a self-contained read-only companion. Distributed inputs are the same public files as the website.
import { readFileSync as read, writeFileSync as write, mkdirSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { viewerBundle, verifyExport } from './preview-build.mjs';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const studio = process.argv.includes('--studio');
const file = (key) => read(resolve('dist/archive', key), 'utf8');
const mime = {
  '.mp4': 'video/mp4',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
const dataURL = (f) => 'data:' + mime[extname(f)] + ';base64,' + read('dist/archive/' + f).toString('base64');
const published = JSON.parse(read('data/published.json'));
const images = {};
// Only what the build put into the catalog. A hidden print is not in it.
const named = new Set(file('catalog.json').match(/(?:models|approved)\/[a-z0-9-]+\.(?:jpg|mp4|webp)/g));
for (const path of named) {
  const hash = published[path];
  if (!/^(models|approved)\/[a-z0-9-]+\.(jpg|mp4|webp)$/.test(path)) throw Error('Unexpected file');
  if (
    createHash('sha256')
      .update(read('dist/archive/' + path))
      .digest('hex') !== hash
  )
    throw Error('Rebuild before exporting');
  images[path] = dataURL(path);
}
const fontCSS = file('base.css').replace(
  /url\(['"]?\/([\w-]+\.woff2)['"]?\)/g,
  (_, font) => 'url(' + dataURL(font) + ')',
);
const styles =
  fontCSS +
  file('style.css') +
  file('picker.css') +
  file('controls.css') +
  file('lab.css') +
  `
  #discuss,.request,[data-topic],[data-copy],a[href^="#requests"],a[href^="#play"],#account{display:none!important}
  .tools::after{content:'Offline copy';font-weight:550;color:var(--muted);font-size:14px}
`;
const bundled = (name) => file(name).replace(/^import\s+\{[^}]+\}\s+from '\.\/[^']+';$/gm, '');
const app = bundled('app.js')
  .replace(/(src|poster)="\/\$\{([^}]+)\}"/g, (_, attr, ref) => attr + '="${localAssets[' + ref + ']}"')
  .replace("await fetch('/catalog.json').then((r) => r.json())", 'snapshot')
  .replace("const response = await fetch('/' + file);", 'const response = await fetch(localAssets[file]);');
if (
  app.includes('src="/') ||
  !app.includes('catalog = snapshot;') ||
  !app.includes('fetch(localAssets[file])')
)
  throw Error('Update the offline mapping before packaging');
const script = `${studio ? read('tools/studio-viewer.js', 'utf8') : ''}
const localAssets=${JSON.stringify(images)};
const snapshot=${file('catalog.json')};
${file('core.js')}
${file('forms.js')}
${file('origins.js')}
${file('filaments.js')}
${['picker.js', 'orbit.js', 'choices.js', 'files.js', 'request-input.js', 'fields.js', 'lab.js'].map(bundled).join('\n')}
${app}`.replaceAll('</script', '<\\/script');
const license = ['space-grotesk', 'dm-sans'].map((font) => file(font + '-LICENSE.txt')).join('\n');
const policy =
  "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'" +
  (studio ? ' file:' : '') +
  "; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'";
const approved = await verifyExport(
  JSON.parse(file('catalog.json')).models,
  ['cases', 'studies', 'published-models'].flatMap((name) => JSON.parse(read('data/' + name + '.json'))),
  JSON.parse(read('data/previews.json')),
);
const shapes = [...approved.keys()]
  .map((hash) => {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw Error('Invalid shape');
    const bytes = read('dist/archive/shapes/' + hash + '.bin');
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Rebuild before exporting');
    return `<script id="shape-${hash}" type="application/octet-stream">${bytes.toString('base64')}</script>`;
  })
  .join('\n');
const embeddedViewer = (await viewerBundle(true)).replaceAll('</script', '<\\/script');
const output = file('index.html')
  .replace(
    /<head>[\s\S]*?<\/head>/,
    () => `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="${policy}"><title>Print Lab · Offline</title><style>${styles}</style></head>`,
  )
  .replaceAll('/mark.svg', dataURL('mark.svg'))
  .replace(
    '</body>',
    () =>
      `<!-- ${license.replaceAll('--', '–')} -->${shapes}<script>${embeddedViewer}</script><script type="module">${script}</script></body>`,
  );
mkdirSync('.local', { recursive: true });
// Keep the contact sheets out of the JS heap. Each is decoded only when a visitor turns a model.
const tables = JSON.parse(read('data/turntables.json'));
const gallery = Object.entries(tables)
  .map(([name, digest]) => {
    if (!/^orbit\/[a-z0-9-]+\.webp$/.test(name)) throw Error('Unexpected sheet');
    const bytes = read('dist/archive/' + name);
    if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Rebuild before exporting');
    return `<script id="sheet-${name.slice(6, -5)}" type="application/octet-stream">${bytes.toString('base64')}</script>`;
  })
  .join('\n');
const filename = studio ? '.local/Studio/index.html' : '.local/Print-Lab.html';
if (studio) {
  for (const m of JSON.parse(file('catalog.json')).models) {
    if (
      !read('.local/Studio/models/' + m.id + '.js', 'utf8').startsWith('window.workshopMesh("' + m.id + '",')
    )
      throw Error('Missing private model ' + m.id);
  }
}
write(
  filename,
  output
    .replace('</body>', () => gallery + '</body>')
    .replace('Offline copy', studio ? 'Private 3D' : 'Offline copy'),
);
console.log(resolve(filename));
