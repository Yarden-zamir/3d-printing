import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
// Raise this when tools/play.mjs or tools/play-solids.py changes what it makes.
const MAKER = 2;
export const playModels = () => ({
  models: ['cases', 'studies', 'published-models'].flatMap((n) => json(`data/${n}.json`)),
  previews: json('data/previews.json'),
});
export const shapeKeys = (m, previews) =>
  m.areas ? m.areas.map((_, i) => `${m.id}-${i + 1}`) : Object.hasOwn(previews, 'shell-' + m.source) ? ['shell-' + m.source, m.id] : [m.id];
export const notesOf = (id) => (existsSync(`data/play/${id}.json`) ? json(`data/play/${id}.json`) : {});
// Play data belongs to exact shapes, notes and weight. A change in any of them asks for a new run of the tool.
export const stampOf = (m, previews) =>
  createHash('sha256')
    .update(JSON.stringify([MAKER, shapeKeys(m, previews).map((k) => previews[k]), m.mm, m.estimate?.grams, notesOf(m.id)]))
    .digest('hex')
    .slice(0, 16);
// The low values of a short load, in MPa: along the layers (xy) and between them (z). Real prints have weak spots.
// `young` is the stiffness along the layers.
export function strengths() {
  const { materials } = json('lab/verify/materials.json');
  return Object.fromEntries(
    ['pla', 'petg-esun-hs', 'tpu-ams', 'tpu-95a'].map((id) => [id, { xy: materials[id].use.strength_xy_mpa[0], z: materials[id].use.strength_z_mpa[0], young: materials[id].use.modulus_xy_mpa[0] }]),
  );
}
