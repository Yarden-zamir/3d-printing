// One plate, red TPU first, then black PETG. Same settings as slice.mjs, plus the wait in WARM. Local slice only. Nothing is sent to a printer. node slice.mjs <new output folder> [--poppy] [candidate ...]
import fs from 'node:fs'; import path from 'node:path'; import { execFile } from 'node:child_process';
const root = process.env.BAMBU_STUDIO || 'C:/Program Files/Bambu Studio', exe = path.join(root, 'bambu-studio.exe'), res = path.join(root, 'resources/profiles/BBL');
const here = import.meta.dirname, out = path.resolve(process.argv[2]);
const load = (k, n) => { const { inherits, include = [], ...p } = JSON.parse(fs.readFileSync(path.join(res, k, n + '.json')));
  return Object.assign({}, inherits ? load(k, inherits) : {}, ...include.map((i) => load(k, i)), p); };
// eSUN PETG+HS is listed at 220-260 C, so nothing may go above it, flushing included.
const PETG = { ...load('filament', 'Generic PETG @BBL P2S'), nozzle_temperature_range_high: ['260'], filament_flush_temp: ['255', '255', '255'], filament_colour: ['#161616'] };
const TPU = { ...load('filament', 'Bambu TPU for AMS @BBL P2S'), filament_colour: ['#C12E1F'] };
// plate: files with their filament number, placed in absolute plate coordinates by plates.py
const staged = path.join(here, 'out/poppy/one-plate/plates');
const plates = JSON.parse(fs.readFileSync(path.join(staged, 'plates.json')));
fs.mkdirSync(out, { recursive: true });
// The slicer raises the bed for PETG without waiting. Before the change (so ooze is flushed): lift, park over the waste chute,
// switch the air duct from TPU cooling to PETG heating as the PETG start code does, warm the bed, let the sheet settle.
const AIR = 'M145 P1\nM106 P3 S0\nM106 P10 S0\nM106 P2 S127\nM142 P6 R30 S40 U0.3 V0.8\nM142 P1 R40 S45 U0.3 V0.5 O50\n';
const WARM = '{if next_filament_id == 1}\n; POPPY bed warm-up\nM400\nG90\nG1 Z{max_layer_z + 5.0} F1200\nM106 P1 S0\n' + AIR + 'M104 S170\nM140 S75\nG150.3\nM190 S75\nG4 S90\nM109 S[old_filament_temp]\n; POPPY bed warm-up end\n{endif}\n';
const one = async ([name, p]) => {
  const dir = path.join(out, name); fs.mkdirSync(dir); const save = (k, v) => fs.writeFileSync(path.join(dir, k + '.json'), JSON.stringify(v));
  const mc = load('machine', 'Bambu Lab P2S 0.4 nozzle'); save('machine', { ...mc, change_filament_gcode: WARM + mc.change_filament_gcode });
  save('process', { ...load('process', '0.20mm Standard @BBL P2S'), curr_bed_type: 'Textured PEI Plate', enable_support: '0', wall_loops: '4', sparse_infill_density: '15%', sparse_infill_pattern: 'gyroid', brim_type: 'no_brim',
    ...(p.sequential ? { print_sequence: 'by object' } : {}), ...p.process });
  const petg = p.petgBed ? { ...PETG, filament_start_gcode: ['; filament start gcode\n' + AIR], textured_plate_temp: [String(p.petgBed)], textured_plate_temp_initial_layer: [String(p.petgBed)] } : PETG;
  const fil = p.filaments.map((f, i) => { save('filament' + i, f === 'petg' ? petg : TPU); return `filament${i}.json`; });
  const files = p.parts.map(([f]) => { const t = path.join(dir, f + '.stl'); fs.copyFileSync(path.join(staged, name, f + '.stl'), t); return t; });
  const args = ['--datadir', path.join(dir, 'settings'), '--debug', '2', '--outputdir', dir, '--load-settings', 'machine.json;process.json', '--load-filaments', fil.join(';'), '--load-filament-ids', p.parts.map((q) => q[1]).join(','),
    '--arrange', '0', '--orient', '0', '--enable-timelapse', '--slice', '0', '--min-save', '--export-3mf', name + '.gcode.3mf', ...files];
  const r = await new Promise((done) => execFile(exe, args, { cwd: dir, timeout: 280000, encoding: 'utf8', maxBuffer: 1 << 26 }, (e, stdout, stderr) => done({ status: e ? (e.code ?? e.signal) : 0, stdout, stderr })));
  fs.writeFileSync(path.join(dir, 'slicer.log'), (r.stdout || '') + (r.stderr || ''));
  const j = fs.existsSync(path.join(dir, 'result.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'result.json'))) : {};
  console.log(name, 'exit', r.status, j.error_string || '', JSON.stringify((j.sliced_plates || []).map((q) => ({ g: q.filaments, s: q.total_predication, warning: q.warning_message || 'none' }))));
};
const only = process.argv.slice(3).filter(a => a !== '--poppy'), queue = Object.entries(plates).filter(([n]) => !only.length || only.includes(n));
await Promise.all([0, 1, 2].map(async () => { while (queue.length) await one(queue.shift()); }));
