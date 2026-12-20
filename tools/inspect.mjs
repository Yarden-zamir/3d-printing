import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function checkCode(code, log) {
  const required = [
    'curr_bed_type = Textured PEI Plate',
    'printer_model = Bambu Lab P2S',
    'nozzle_diameter = 0.4',
    'filament_type = TPU-AMS',
    'filament_settings_id = "Bambu TPU for AMS @BBL P2S"',
    'print_settings_id = 0.16mm Standard @BBL P2S',
    'enable_support = 0',
  ];
  for (const setting of required) {
    if (!code.includes('; ' + setting + '\n')) throw Error('Missing expected profile setting ' + setting);
  }
  if (code.includes('; FEATURE: Support')) throw Error('Unexpected support paths');
  const layers = [...code.matchAll(/^; Z_HEIGHT: ([\d.]+)\s*$/gm)].map((m) => Number(m[1]));
  if (!layers.length || layers.some((z, i) => !Number.isFinite(z) || z <= (layers[i - 1] ?? 0)))
    throw Error('No valid increasing layer heights');
  const errors = log.split('\n').filter((line) => line.includes('[error]'));
  const endSequence = code.slice(code.lastIndexOf('\nM73 L'));
  const stockUnload =
    endSequence.includes('; pull back filament to AMS\nM620 S65535\nT65535\n') &&
    code.split('\nT65535\n').length === 2;
  if (errors.some((e) => !stockUnload || !e.includes('Invalid T command (T65535)')) || errors.length > 1) {
    throw Error('Unexpected error in the slicer log. Inspect the generated plate before proceeding.');
  }
  return {
    layers: layers.length,
    finalZ: layers.at(-1),
    bridgePaths: code.split('; FEATURE: Bridge').length - 1,
    logNote: errors.length ? 'Studio flagged T65535 in the preset AMS end sequence.' : null,
  };
}
export function verify(folder) {
  const dir = resolve(folder);
  const plate = join(dir, 'simulation.gcode.3mf');
  const sum = JSON.parse(readFileSync(join(dir, 'summary.json')));
  const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
  if (hash(plate) !== sum.outputSha256 || hash(join(dir, 'part.stl')) !== sum.stlSha256)
    throw Error('Output or source changed');
  const code = execFileSync('/usr/bin/unzip', ['-p', plate, 'Metadata/plate_1.gcode'], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const facts = checkCode(code.replaceAll('\r', ''), readFileSync(join(dir, 'slicer.log'), 'utf8'));
  writeFileSync(join(dir, 'audit.json'), JSON.stringify(facts, null, 2) + '\n');
  return facts;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw Error('Supply a slice directory.');
  for (const folder of process.argv.slice(2)) console.log(folder, verify(folder));
}
