// Build a self-contained read-only companion. Distributed inputs are the same public files as the website.
import { readFileSync as read, writeFileSync as write, mkdirSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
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
for (const [path, hash] of Object.entries(published)) {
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
  `
  #discuss,.request,[data-topic],[data-copy],a[href^="#requests"]{display:none!important}
  .tools::after{content:'Offline copy';font-weight:550;color:var(--muted);font-size:14px}
`;
const app = file('app.js')
  .replace(/^import .+;$/gm, '')
  .replace('src="/models/daybreak.webp"', 'src="${localAssets["models/daybreak.webp"]}"')
  .replace(/(src|poster)="\/\$\{([^}]+)\}"/g, (_, attr, ref) => attr + '="${localAssets[' + ref + ']}"')
  .replace("await fetch('/catalog.json').then((r) => r.json())", 'snapshot')
  .replace("const response = await fetch('/' + file);", 'const response = await fetch(localAssets[file]);')
  .replace('requests(id);', "main.textContent = 'Sign in on the Kitshn site for print requests.';");
if (
  app.includes('src="/') ||
  !app.includes('catalog = snapshot;') ||
  !app.includes('fetch(localAssets[file])')
)
  throw Error('Update the offline mapping before packaging');
const script = `const localAssets=${JSON.stringify(images)};
const snapshot=${file('catalog.json')};
${file('core.js')}
${file('forms.js')}
${file('origins.js')}
${app}`.replaceAll('</script', '<\\/script');
const license = ['space-grotesk', 'dm-sans'].map((font) => file(font + '-LICENSE.txt')).join('\n');
const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'";
const output = file('index.html')
  .replace(
    /<head>[\s\S]*?<\/head>/,
    () => `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="${policy}"><title>Print Lab · Offline</title><style>${styles}</style></head>`,
  )
  .replaceAll('/mark.svg', dataURL('mark.svg'))
  .replace(
    '</body>',
    () => `<!-- ${license.replaceAll('--', '–')} --><script type="module">${script}</script></body>`,
  );
mkdirSync('.local', { recursive: true });
write('.local/Print-Lab.html', output);
console.log(resolve('.local/Print-Lab.html'));
