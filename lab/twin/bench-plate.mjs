#!/usr/bin/env node
// Stores the bench plate as a design and slices it once for each loaded filament. It never sends a print.
//   node lab/twin/bench-plate.mjs <label> [old label] [what changed]     a changed shape needs a new label
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addSlice } from '../cli.mjs';
import { prepare } from '../plan/plan.mjs';
import { recipe, slice, studio } from '../plan/studio.mjs';
import { openStore } from '../store.mjs';

const FILAMENTS = [{ key: 'red-tpu', title: 'red TPU for AMS', material: 'TPU for AMS', color: '#C12E1F' }, { key: 'black-petg', title: 'black PETG+HS', material: 'PETG+HS', color: '#222425' }];
const [label, old, changes] = process.argv.slice(2);
if (!label) { console.error('Give a label, such as a.'); process.exit(2); }
const unit = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], guide = join(import.meta.dirname, 'BENCH.md');
const store = openStore(), dir = mkdtempSync(join(tmpdir(), 'bench-'));
try {
  const s = studio(), spools = store.all('SELECT * FROM spools');
  store.put('designs', { id: 'twin-bench', title: 'Bench plate: stiffness and nozzle push', rights: 'Made for this project, MIT.', brief: 'One small plate for each filament. Strips give the stiffness along and across the layers. Free posts of four thicknesses give the push of the nozzle. A ruler or caliper, a known weight and a photo are enough.' });
  const out = [];
  for (const f of FILAMENTS) {
    const id = `twin-bench/${f.key}-${label}`;
    const meshes = join(dir, `mesh-${f.key}`), parts = JSON.parse(execFileSync('uv', ['run', join(import.meta.dirname, 'bench_plate.py'), 'make', meshes, f.key], { encoding: 'utf8' })), parent = old ? `twin-bench/${f.key}-${old}` : undefined;
    if (store.version(id)) throw Error(`${id} exists. Use a new label for a changed shape.`);
    store.put('versions', { id, design: 'twin-bench', parent, changes, label: `${label.toUpperCase()} · ${f.title}`, status: 'candidate', engine: 'trimesh, manifold3d; lab/twin/bench_plate.py', rationale: 'Two unknowns limit the risk forecast: the stiffness of this filament as printed, and the push of the nozzle.',
      assembly: { units: 'mm', parts: parts.map(p => ({ id: p.id, name: p.id, file: p.file, material: f.material, color: f.color, transform: unit, explode: [0, 0, 0] })), joints: [], mates: [], loads: [], plan: { purpose: 'general', layer_height: 0.2, walls: 3, infill: 100, support: 'never', keep_pose: true } } });
    for (const p of parts) store.attach(id, 'mesh', join(meshes, p.file));
    store.attach(id, 'source', join(import.meta.dirname, 'bench_plate.py')); store.attach(id, 'report', guide);
    const input = prepare(store.version(id), null, spools, store, s), spool = input.materials[0].id;
    const plate = { together: false, poses: parts.map(p => ({ id: p.id, transform: unit })), objects: parts.map(p => ({ file: p.file, ids: [p.id], spool, bounds: p.bounds })) };
    const r = recipe(s, plate, input, { layer: 0.2, walls: 3, infill: 100, pattern: 'zig-zag', support: false }, 'by layer', meshes), work = join(dir, f.key), made = await slice(s, r, plate, meshes, work);
    if (parent) store.put('versions', { id: parent, status: 'superseded' });
    const row = addSlice(store, made.path, { version: id, label: `Bench plate, ${f.title}` }); out.push({ version: id, slice: row.id, seconds: row.seconds, grams: row.grams, layers: row.layers, warnings: row.settings.warnings });
  }
  console.log(JSON.stringify(out, null, 1));
} catch (e) { console.log(JSON.stringify({ error: e.message })); process.exitCode = 1; }
finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
