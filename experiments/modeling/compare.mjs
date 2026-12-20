import { readFileSync as read, writeFileSync as write } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const runs = JSON.parse(read(resolve(dir, 'results.json')));
const data = [
  ['A', 'build123d', 2453, 8, 8],
  ['B', 'CadQuery', 3873, 8, 8],
  ['C', 'OpenSCAD', 837, 9, 8],
  ['D', 'Blender', 1292, 7, 10],
];
const words = (k) =>
  read(resolve(dir, 'prompts/' + k + '.md'), 'utf8')
    .trim()
    .split(/\s+/).length;
const card = (key, score) => {
  const r = runs.find((x) => x.trial === key);
  const src = '../../media/models/two-to-one-' + key.toLowerCase() + '.webp';
  return `<figure><img src="${src}" alt="${key} strap label, reconstructed from its mesh"><figcaption>${score}/10 <span>· ${r.depositedGap.toFixed(2)} mm</span></figcaption></figure>`;
};
const rows = data
  .map(([key, name, n, a, b]) => {
    const small = words(key);
    return `<section>
  <div class="metric"><b>${name}</b><small>${n.toLocaleString('en-US')} → ${small} words</small>
    <div class="bar"><i style="width:${n / 38.73}%"></i><i style="width:${small / 38.73}%"></i></div>
    <small>${Math.round((1 - small / n) * 100)}% shorter</small>
  </div>
  ${card(key + '1', a)}${card(key + '2', b)}
 </section>`;
  })
  .join('');
const output = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Printable modeling trials</title>
<style>
:root{font-family:var(--font-sans,system-ui);color:var(--foreground,inherit);color-scheme:light dark}
*{box-sizing:border-box}body{margin:0}header,section{display:grid;align-items:center;grid-template-columns:minmax(92px,1.15fr) 1fr 1fr;column-gap:clamp(6px,2vw,20px);border-bottom:1px solid var(--border,#89898955);padding:12px 0}
header{padding:0 0 8px;font-size:13px;text-align:center;color:var(--muted-foreground,inherit)}
header span:first-child{text-align:left}
small,figcaption{display:block;font-size:13px;line-height:1.45;font-variant-numeric:tabular-nums}
.metric{display:grid;gap:4px}b{font-size:16px}
small,figcaption span,.note{color:var(--muted-foreground,inherit)}
figure{margin:0;text-align:center}img{display:block;width:100%;max-height:108px;object-fit:contain;margin-bottom:5px}
.bar{display:grid;gap:4px;margin:3px 0}.bar i{height:6px;background:var(--chart-2,#7184ad);border-radius:3px;min-width:3px}.bar i+i{background:var(--chart-1,#dd582e)}
.note{font-size:13px;line-height:1.5;margin:12px 0 0}
@media(max-width:500px){header,small,figcaption{font-size:11px}b{font-size:13px}figcaption span{display:block;font-size:10px}.metric{gap:3px}.note{font-size:12px}}
</style></head><body>
<header><span>Skill length</span><span>Original</span><span>Rewritten</span></header>
${rows}
<p class="note">Each label shows the blind visual score and the estimated gap between gears in the final layer. All eight kept the two strap openings and all 36 teeth. Scores reflect a single review.</p>
</body></html>`;
write(resolve(dir, 'comparison.html'), output + '\n');
