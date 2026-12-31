// Local slice only. Nothing is sent to a printer. node slice.mjs <new output folder> [plate ...]
import fs from 'node:fs'; import path from 'node:path'; import { execFile } from 'node:child_process';
const root = process.env.BAMBU_STUDIO || 'C:/Program Files/Bambu Studio';
const mac = root.endsWith('.app');
const exe = path.join(root, mac ? 'Contents/MacOS/BambuStudio' : 'bambu-studio.exe');
const res = path.join(root, mac ? 'Contents/Resources' : 'resources', 'profiles/BBL');
const here = import.meta.dirname, out = path.resolve(process.argv[2]);
const load = (k, n) => { const { inherits, include = [], ...p } = JSON.parse(fs.readFileSync(path.join(res, k, n + '.json')));
  return Object.assign({}, inherits ? load(k, inherits) : {}, ...include.map((i) => load(k, i)), p); };
const petg = process.env.FILAMENT || 'Bambu PETG HF @BBL P2S 0.4 nozzle', tpu = 'Bambu TPU for AMS @BBL P2S';
const S = (n) => (process.env.TILT === '25' ? 'simple25/' : 'simple/') + n;
const plates = {
  'three': [petg, [S('plates/three/board-right')]],
  'two': [petg, ['board-left', 'stand-left'].map((n) => S('plates/two/' + n))],
  'one': [petg, ['shelf', 'stand-right', 'studs-1', 'studs-2', 'studs-3', 'studs-4', 'test-pegs', 'test-holes'].map((n) => S('plates/one/' + n))], 'p1': [petg, [S('plates/plate-1')]], 'p2': [petg, [S('plates/plate-2')]], 'p3': [petg, [S('plates/plate-3')]], 'p4': [petg, [S('plates/plate-4')]], 'test': [petg, [S('plates/test')]], 's-shelf': [petg, [S('shelf')]], 's-stands': [petg, [S('stand-left'), S('stand-right'), ...Array(8).fill(S('stud'))]], 's-easel': [petg, [S('easel')]], 's-strips': [petg, [S('strip-left'), S('strip-right'), S('shoe')]], 's-board-left': [petg, [S('board-left')]], 's-board-right': [petg, [S('board-right')]], 's-riser-left': [petg, [S('riser-left')]], 's-riser-right': [petg, [S('riser-right')]], 's-riser-cross': [petg, [S('riser-cross')]],
  bars: [petg, Array(3).fill('bar')], saddles: [petg, ['saddle-left', 'saddle-right', 'pin', 'pin', 'pin', 'pin', ...Array(8).fill('stud'), ...Array(4).fill('pin')]],
  supports: [petg, ['frame-20-left', 'frame-20-left', 'frame-20-right', 'frame-20-right', 'wedge-5-left', 'wedge-5-left', 'wedge-5-right', 'wedge-5-right']],
  'first-fit': [petg, ['saddle-left', 'pin', 'pin', 'frame-20-left', 'frame-20-left', 'wedge-5-left', 'wedge-5-left', 'stud', 'stud', 'stud', 'stud', 'bar', 'bar']],
  pads: [tpu, [...Array(38).fill('pad-tpu'), 'plug-tpu', 'plug-tpu']], 'riser-left': [petg, ['riser-left']], 'riser-right': [petg, ['riser-right']],
  'riser-cross': [petg, ['riser-tie', 'riser-shelf']], 'first-fit-rubber': [tpu, [...Array(8).fill('pad-tpu'), 'plug-tpu']], 'trackpad': [petg, ['track-cradle', 'track-dock', 'track-arm-left', 'track-arm-right', 'track-brace', ...Array(5).fill('pin')]], 'trackpad-rubber': [tpu, [...Array(4).fill('track-clip-tpu'), 'track-shoe-20-tpu', 'track-shoe-25-tpu']], 'riser-grips': [tpu, ['riser-grip-tpu', 'riser-grip-tpu', 'riser-lip-tpu', 'riser-lip-tpu']],
};
fs.mkdirSync(out);
const one = async ([name, [filament, parts]]) => {
  const dir = path.join(out, name); fs.mkdirSync(dir);
  const save = (k, v) => fs.writeFileSync(path.join(dir, k + '.json'), JSON.stringify(v));
  save('machine', load('machine', 'Bambu Lab P2S 0.4 nozzle'));
  save('process', { ...load('process', '0.20mm Standard @BBL P2S'), curr_bed_type: 'Textured PEI Plate',
    enable_support: '0', wall_loops: '4', sparse_infill_density: '25%', ...(name.length === 2 || ['test', 'one', 'two', 'three'].includes(name) ? { layer_height: '0.25', initial_layer_print_height: '0.25', top_shell_layers: '4', bottom_shell_layers: '3' } : {}) });
  // The shelf has a thin post that stands free for 107 mm, so the unattended plate prints its walls gently.
  if (['one', 'two', 'three'].includes(name)) { const f = path.join(dir, 'process.json'), p = JSON.parse(fs.readFileSync(f)), same = (k, v) => { p[k] = Array.isArray(p[k]) ? p[k].map(() => v) : v; };
    for (const [k, v] of Object.entries({ outer_wall_speed: '60', inner_wall_speed: '80', outer_wall_acceleration: '2000', inner_wall_acceleration: '3000', initial_layer_speed: '30', initial_layer_infill_speed: '60' })) { if (!(k in p)) throw new Error(k); same(k, v); }
    fs.writeFileSync(f, JSON.stringify(p)); }
  save('filament', { ...load('filament', filament), ...(process.env.BED ? { textured_plate_temp: [process.env.BED], textured_plate_temp_initial_layer: [process.env.BED] } : {}),
    // eSUN PETG+HS is listed at 220-260 C, so nothing may go above it, flushing included.
    ...(filament.startsWith('Generic PETG') ? { nozzle_temperature_range_high: ['260'], filament_flush_temp: ['255', '255', '255'], filament_colour: ['#161616'] } : {}) });
  const files = parts.map((p, i) => { const f = path.join(dir, `${path.basename(p)}-${i + 1}.stl`); fs.copyFileSync(path.join(here, 'out', p + '.stl'), f); return f; });
  const r = await new Promise((done) => execFile(exe, ['--datadir', path.join(dir, 'settings'), '--debug', '2', '--outputdir', dir, '--load-settings', 'machine.json;process.json',
    '--load-filaments', 'filament.json', '--arrange', ['one', 'two', 'three'].includes(name) ? '0' : '1', '--orient', '0', '--enable-timelapse', '--slice', '0', ...(process.env.MIN ? ['--min-save'] : []), '--export-3mf', name + '.gcode.3mf', ...files],
    { cwd: dir, timeout: 280000, encoding: 'utf8', maxBuffer: 1 << 26 }, (e, stdout, stderr) => done({ status: e ? (e.code ?? e.signal) : 0, stdout, stderr })));
  fs.writeFileSync(path.join(dir, 'slicer.log'), (r.stdout || '') + (r.stderr || ''));
  const j = fs.existsSync(path.join(dir, 'result.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'result.json'))) : {};
  const p = j.sliced_plates || [];
  console.log(name, 'exit', r.status, j.error_string || '', 'plates', p.length, p.map((q) => `${q.filaments.map((f) => f.total_used_g.toFixed(0))} g ${(q.total_predication / 3600).toFixed(2)} h ${q.warning_message || 'no warnings'}`).join(' | '));
};
// Each plate has its own folder and settings, so three can run at once.
const only = process.argv.slice(3), queue = Object.entries(plates).filter(([n]) => !only.length || only.includes(n));
await Promise.all([0, 1, 2].map(async () => { while (queue.length) await one(queue.shift()); }));
