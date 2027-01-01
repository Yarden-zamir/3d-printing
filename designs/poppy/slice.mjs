// Slice the two plates on this computer. Nothing is sent. node designs/poppy/slice.mjs <new folder in out/slices> [black|red]
import { mkdirSync, readFileSync, copyFileSync } from 'node:fs'; import { join } from 'node:path';
import { studio, recipe, slice, hash } from '../../lab/plan/studio.mjs'; import { grades } from '../../lab/plan/materials.mjs';
const here = import.meta.dirname, folder = join(here, 'out/plates'), out = join(here, 'out/slices', process.argv[2]), plates = JSON.parse(readFileSync(join(folder, 'plates.json')));
mkdirSync(out, { recursive: true }); const s = studio();
const materials = [{ id: 'petg', hex: '#161616', grade: 'propetg', ...grades.propetg }, { id: 'tpu', hex: '#C12E1F', grade: 'tpu', ...grades.tpu }];
const extra = {
  black: { process: { bridge_speed: ['18'] }, petg: { nozzle_temperature: ['255'], nozzle_temperature_initial_layer: ['255'], textured_plate_temp: ['75'], textured_plate_temp_initial_layer: ['75'] } },
  // the few layers of black lie on red: the plate stays cool, or the soft parts warp
  red: { process: { brim_type: 'outer_only', brim_width: '4', brim_object_gap: '0.1', bridge_angle: '90' }, petg: { nozzle_temperature: ['255'], textured_plate_temp: ['40'], textured_plate_temp_initial_layer: ['40'] } }
};
const go = async name => {
  const red = name.endsWith('red');
  Object.assign(extra, { 'test-black': extra.black, 'test-red': extra.red }); const plate = { objects: plates[name], together: red, poses: 'as in plates.json' }, q = { layer: .2, walls: 4, infill: red ? 100 : 30, pattern: red ? 'zig-zag' : 'gyroid', flush: 'tower', gentle: !red };
  const r = recipe(s, plate, { id: 'axolotl/poppy-flame', hashes: { shape: hash(readFileSync(join(here, 'shape.py'))), real: hash(readFileSync(join(here, 'real.py'))) }, materials }, q, 'by layer', folder);
  const same = (base, k, v) => Array.isArray(base[k]) ? base[k].map(() => v[0]) : Array.isArray(v) ? v[0] : v;
  for (const [k, v] of Object.entries(extra[name].process)) r.profiles[0].changes[k] = same(r.profiles[0].base, k, v);
  r.meta.order.forEach((id, i) => { if (id === 'petg') for (const [k, v] of Object.entries(extra[name].petg)) r.profiles[i + 1].changes[k] = same(r.profiles[i + 1].base, k, v); });
  r.meta.labels = r.profiles.map(p => Object.keys(p.changes).sort().join(';'));
  const f = await slice(s, r, plate, folder, join(out, name)), p = f.facts.plates[0]; console.log(name, JSON.stringify(p).slice(0, 900)); copyFileSync(f.path, join(out, `poppy-flame-${name}.gcode.3mf`));
};
const only = process.argv[3]; const done = await Promise.allSettled((only ? [only] : Object.keys(plates)).map(go)); for (const d of done) if (d.status === 'rejected') { console.log('FAILED', d.reason.message); process.exitCode = 1; }
