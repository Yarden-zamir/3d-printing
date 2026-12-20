/**
 * Fresh, local-only Bambu Studio slice of one STL. No device or account access.
 * Set BAMBU_STUDIO to a verified macOS .app directory. Takes model path and a new output folder.
 */
import fs from 'node:fs';
import { verify } from './inspect.mjs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const [input, output] = process.argv.slice(2);
const app = process.env.BAMBU_STUDIO || '/Applications/BambuStudio.app';
const exe = path.resolve(app, 'Contents/MacOS/BambuStudio');
if (!input || !/\.stl$/i.test(input) || !output || !fs.existsSync(exe)) {
  throw Error('Set BAMBU_STUDIO to the .app and supply one STL and a new output directory.');
}
const dir = path.resolve(output);
fs.mkdirSync(dir, { mode: 0o700 });
const save = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2) + '\n');
const file = fs.readFileSync(input);
fs.writeFileSync(path.join(dir, 'part.stl'), file);
const digest = (content) => createHash('sha256').update(content).digest('hex');
const names = {
  machine: 'Bambu Lab P2S 0.4 nozzle',
  process: '0.16mm Standard @BBL P2S',
  filament: 'Bambu TPU for AMS @BBL P2S',
};
for (const [kind, name] of Object.entries(names)) {
  const resolve = (n) => {
    const {
      inherits,
      include = [],
      ...profile
    } = JSON.parse(fs.readFileSync(path.join(app, 'Contents/Resources/profiles/BBL', kind, n + '.json')));
    return Object.assign({}, inherits ? resolve(inherits) : {}, ...include.map(resolve), profile);
  };
  const profile = resolve(name);
  if (kind === 'process')
    Object.assign(profile, {
      curr_bed_type: 'Textured PEI Plate',
      enable_support: '0',
      brim_type: 'no_brim',
      wall_loops: '2',
      sparse_infill_density: '15%',
    });
  if (kind === 'filament') profile.filament_colour = ['#C12E1F'];
  save(kind + '.json', profile);
}
const args = [
  '--datadir',
  path.join(dir, 'settings'),
  '--debug',
  '2',
  '--outputdir',
  dir,
  '--load-settings',
  'machine.json;process.json',
  '--load-filaments',
  'filament.json',
  '--check-preset',
  '--arrange',
  '1',
  '--orient',
  '0',
  '--enable-timelapse',
  '--slice',
  '0',
  '--export-3mf',
  'simulation.gcode.3mf',
  path.join(dir, 'part.stl'),
];
const call = spawnSync(exe, args, {
  cwd: dir,
  timeout: 240000,
  encoding: 'utf8',
  maxBuffer: 4 * 1024 * 1024,
});
fs.writeFileSync(path.join(dir, 'slicer.log'), (call.stdout || '') + (call.stderr || ''));
if (call.status !== 0) throw Error('Studio did not finish. See ' + dir + '/slicer.log');
const result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json')));
const p = result.sliced_plates?.[0];
if (
  result.return_code !== 0 ||
  result.sliced_plates.length !== 1 ||
  p.filaments.length !== 1 ||
  p.filaments[0].filament_id !== 'GFU02'
)
  throw Error('Unexpected plate or filament.');
const report = {
  profiles: names,
  stlSha256: digest(file),
  outputSha256: digest(fs.readFileSync(path.join(dir, 'simulation.gcode.3mf'))),
  warning: p.warning_message,
  grams: p.filaments[0].total_used_g,
  seconds: p.total_predication,
};
save('summary.json', report);
const audit = verify(dir);
if (audit.logNote) console.log(audit.logNote);
console.log(
  input,
  report.grams.toFixed(2) + ' g',
  Math.round(report.seconds) + ' s',
  report.warning || 'no warnings',
);
