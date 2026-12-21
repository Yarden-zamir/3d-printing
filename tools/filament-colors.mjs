// Import public swatch facts from bundled profiles without accessing Studio account data.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const app = process.env.BAMBU_STUDIO || '/Applications/BambuStudio.app';
const profile = join(app, 'Contents/Resources/profiles/BBL/filament/filaments_color_codes.json');
const { families } = JSON.parse(readFileSync('data/filaments.json'));
const { data } = JSON.parse(readFileSync(profile));
const groups = Object.fromEntries(families.map(({ id }) => [id, []]));
const ids = new Set();
for (const row of data) {
  const code = row.fila_color_code;
  const name = row.fila_color_name.en?.trim();
  if (!groups[row.fila_id] || !name || ids.has(code) || !/^\d{5}$/.test(code))
    throw Error('Review changed family, label or color ' + code);
  ids.add(code);
  const colors = row.fila_color.map((s) => {
    if (!/^#[a-f0-9]{8}$/i.test(s)) throw Error('Unknown swatch format ' + code);
    return s.slice(0, 7);
  });
  groups[row.fila_id].push([code, name, ...colors]);
}
const blocks = Object.entries(groups).map(([id, entries]) => {
  const body = entries.sort(([a], [b]) => a.localeCompare(b)).map((row) => JSON.stringify(row));
  return '  "' + id + '": [' + (body.length ? '\n    ' + body.join(',\n    ') + '\n  ' : '') + ']';
});
writeFileSync('data/filament-colors.json', '{\n' + blocks.join(',\n') + '\n}\n');
console.log('Imported', ids.size, 'swatches for', families.length, 'Bambu families.');
