import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readZip, readSliceFile } from '../slice-file.mjs';
import { withSlot } from '../slots.mjs';

export const hash = data => createHash('sha256').update(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data)).digest('hex');
export const json = path => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, data) => writeFileSync(path, JSON.stringify(data));
const machine = 'Bambu Lab P2S 0.4 nozzle';
const standard = '0.20mm Standard @BBL P2S';
const bed = 'Textured PEI Plate';
const here = import.meta.dirname;

export function tool(cmd, args, cwd, timeout = 360000) {
  return new Promise((done, fail) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true, timeout, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' } });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', b => { stdout += b; });
    child.stderr.setEncoding('utf8').on('data', b => { stderr = (stderr + b).slice(-2048); });
    child.once('error', e => fail(Error('Cannot start local CLI: ' + e.code)));
    child.once('close', (code, signal) => {
      if (code === 0) return done(stdout);
      const result = join(cwd, 'result.json');
      let why;
      try { why = existsSync(result) && json(result).error_string; } catch {}
      fail(Error(why || (cmd === 'uv' ? stderr.trim().split('\n').at(-1) : null) || 'CLI failed: ' + (signal ?? code)));
    });
  });
}

export function studio(root = process.env.BAMBU_STUDIO || 'C:/Program Files/Bambu Studio') {
  const mac = root.endsWith('.app');
  const exe = resolve(root, mac ? 'Contents/MacOS/BambuStudio' : 'bambu-studio.exe');
  if (!existsSync(exe)) throw Error('Bambu Studio CLI not installed; set BAMBU_STUDIO to its folder.');
  const folder = join(root, mac ? 'Contents/Resources' : 'resources', 'profiles/BBL');
  function load(kind, name) {
    const { inherits, include = [], ...p } = json(join(folder, kind, name + '.json'));
    return Object.assign({}, inherits ? load(kind, inherits) : {}, ...include.map(i => load(kind, i)), p);
  }
  const mc = load('machine', machine);
  const clearance = { radius: +mc.extruder_clearance_max_radius, rod: +mc.extruder_clearance_height_to_rod,
    lid: +mc.extruder_clearance_height_to_lid, offset: +mc.extruder_clearance_dist_to_rod, nozzle: +mc.nozzle_height };
  if (!Object.values(clearance).every(x => x > 0) || +mc.printable_height !== 256 || +mc.nozzle_diameter[0] !== .4
      || mc.bed_exclude_area.length) throw Error('Unrecognized Carl build volume or toolhead.');
  const dll = join(root, 'BambuStudio.dll');
  return { exe, load, mc, clearance, process: load('process', standard),
    binary: { executable: hash(readFileSync(exe)), library: existsSync(dll) ? hash(readFileSync(dll)) : null } };
}

// The tested TPU → eSUN PETG+HS change. Warm over the chute before flushing, not
// during the first PETG layer. Do not extrapolate this to arbitrary combinations.
const air = 'M145 P1\nM106 P3 S0\nM106 P10 S0\nM106 P2 S127\nM142 P6 R30 S40 U0.3 V0.8\nM142 P1 R40 S45 U0.3 V0.5 O50\n';
const warm = '{if next_filament_id == 1}\n; Bed warm-up\nM400\nG90\nG1 Z{max_layer_z + 5.0} F1200\nM106 P1 S0\n'
  + air + 'M104 S170\nM140 S75\nG150.3\nM190 S75\nG4 S90\nM109 S[old_filament_temp]\n; Bed warm-up end\n{endif}\n';

export function limits(s, m) {
  const f = s.load('filament', m.profile);
  return { ...m, nozzle_range_c: m.nozzle_range_c ?? [+f.nozzle_temperature_range_low[0], +f.nozzle_temperature_range_high[0]],
    nozzle_c: +f.nozzle_temperature[0], first_nozzle_c: +f.nozzle_temperature_initial_layer[0],
    bed_c: m.grade === 'hs' ? 75 : +f.textured_plate_temp[0], chamber_setpoint_c: +f.chamber_temperatures[0] || null,
    chamber: 'No active heating requested; environment and actual chamber temperature unknown.',
    preset_source: 'Installed BBL P2S profile: ' + m.profile };
}

function filament(s, m, reheat) {
  const base = s.load('filament', m.profile);
  const changes = { filament_colour: [m.hex] };
  if (m.grade === 'hs') {
    Object.assign(changes, { nozzle_temperature_range_high: ['260'], filament_flush_temp: base.filament_flush_temp.map(() => '255'),
      textured_plate_temp: ['75'], textured_plate_temp_initial_layer: ['75'] });
    if (reheat) changes.filament_start_gcode = ['; filament start gcode\n' + air];
  }
  return { base, changes };
}

function settings(s, q, mode) {
  const changes = {
    curr_bed_type: bed, print_sequence: mode === 'by object' ? mode : 'by layer',
    enable_support: q.support ? '1' : '0', brim_type: 'no_brim', layer_height: String(q.layer),
    initial_layer_print_height: String(Math.max(.2, q.layer)), wall_loops: String(q.walls),
    sparse_infill_density: q.infill + '%', sparse_infill_pattern: q.pattern,
    flush_into_infill: q.flush === 'infill' ? '1' : '0', flush_into_support: '0',
  };
  if (q.layer >= .24) changes.top_shell_layers = '4';
  if (q.gentle) for (const [k, v] of Object.entries({ outer_wall_speed: 60, inner_wall_speed: 80,
    outer_wall_acceleration: 2000, inner_wall_acceleration: 3000, initial_layer_speed: 30, initial_layer_infill_speed: 60 }))
    changes[k] = s.process[k].map(() => String(v));
  return { base: s.process, changes };
}

export function recipe(s, plate, input, q, mode, folder) {
  const order = [...new Set(plate.objects.map(o => o.spool))];
  const rolls = order.map(k => input.materials.find(m => m.id === k));
  const reheat = rolls.map(m => m.grade).join() === 'tpu,hs';
  const process = settings(s, q, mode);
  const profiles = [process, ...rolls.map(m => filament(s, m, reheat)),
    { base: s.mc, changes: reheat ? { change_filament_gcode: warm + s.mc.change_filament_gcode } : {} }];
  const files = ['process.json', ...rolls.map((_, i) => 'roll' + i + '.json'), 'machine.json'];
  const labels = profiles.map(p => Object.keys(p.changes).sort().join(';'));
  const objects = plate.objects.map((o, i) => ({ file: 'part' + i + '.stl', ids: o.ids, sha: hash(readFileSync(join(folder, o.file))),
    filament: order.indexOf(o.spool)+1, bounds: o.bounds, ...(q.flush === 'extra' && o.extra ? { flush_into_objects: '1' } : {}) }));
  const assemble = plate.together || q.flush === 'extra';
  const list = assemble ? { plates: [{ plate_name: 'Plan', need_arrange: false, objects: objects.map(o => ({
    path: o.file, count: 1, filaments: [o.filament], assemble_index: [plate.together ? 1 : 0],
    ...(o.flush_into_objects ? { print_params: { flush_into_objects: '1' } } : {}),
  })) }] } : null;
  const args = ['--datadir', 'settings', '--debug', '2', '--outputdir', '.', '--load-settings', 'machine.json;process.json',
    '--load-filaments', files.slice(1, -1).join(';'),
    ...(assemble ? ['--load-assemble-list', 'assembly.json'] : ['--load-filament-ids', objects.map(o => o.filament).join(',')]),
    '--arrange', '0', '--orient', '0', '--enable-timelapse', '--slice', '0', '--min-save', '--export-3mf', 'raw.gcode.3mf',
    ...(assemble ? [] : objects.map(o => o.file))];
  const meta = { schema: 1, version: input.id, inputs: input.hashes, binary: s.binary, mode, order, objects, poses: plate.poses,
    labels, profiles: profiles.map(({ base, changes }, i) => ({ file: files[i], name: base.name, base_sha256: hash(base), overrides: changes })),
    assembly: list, cli: args, timelapse: 'Traditional; must also be enabled at send' };
  return { meta, rolls, files, profiles };
}

function requireMatch(ok, why) { if (!ok) throw Error('Handoff refused: ' + why); }
export function checkPackage(path, manifest) {
  const { slicer:version, sha256, gcode_sha256, audit, checks, limitations, ...meta } = manifest;
  const z = readZip(path);
  const read = k => z.get(k)?.().toString('utf8');
  const models = [...z.keys()].filter(k => /\.model$/i.test(k));
  requireMatch(models.length === 1 && models[0] === '3D/3dmodel.model'
    && /<build\s*\/>/.test(read(models[0])) && !/<(?:\w+:)?(?:object|mesh|item|component)\b/i.test(read(models[0]))
    && !/<(?:object|part|model_instance)\b/i.test(read('Metadata/model_settings.config') || ''), 'editable model present; Studio could re-slice');
  const g = z.get('Metadata/plate_1.gcode')?.();
  requireMatch(g?.length && [...z.keys()].filter(k => /\.gcode$/i.test(k)).length === 1, 'expected exactly one toolpath');
  requireMatch(createHash('md5').update(g).digest('hex') === read('Metadata/plate_1.gcode.md5')?.trim().toLowerCase(), 'toolpath checksum');
  const settings = JSON.parse(read('Metadata/project_settings.config'));
  const plate = JSON.parse(read('Metadata/plate_1.json'));
  const seq = meta.mode === 'by object';
  const gcode = g.toString('latin1');
  requireMatch(plate.is_seq_print === seq && settings.print_sequence === (seq ? 'by object' : 'by layer')
    && gcode.includes('; print_sequence = ' + settings.print_sequence), 'print sequence changed');
  requireMatch(settings.printer_settings_id === machine && settings.curr_bed_type === bed && plate.bed_type === 'textured_plate'
    && settings.timelapse_type === '0' && /^ *M1002 judge_flag timelapse_record_flag/m.test(gcode), 'wrong machine, bed or timelapse');
  const { slicer, ...embedded } = JSON.parse(read('Metadata/print_plan.json'));
  requireMatch(JSON.stringify(settings.different_settings_to_system) === JSON.stringify(meta.labels)
    && hash(embedded) === hash(meta), 'lost override labels or recipe');
  for (const [i, { name, overrides }] of meta.profiles.entries()) {
    const roll = i > 0 && i <= meta.order.length;
    requireMatch((i === 0 ? settings.print_settings_id : roll ? settings.filament_settings_id[i-1] : settings.printer_settings_id) === name, 'profile changed');
    for (const [k, v] of Object.entries(overrides)) {
      const applied = roll ? settings[k]?.slice((i-1)*v.length, i*v.length) : settings[k];
      requireMatch(JSON.stringify(applied) === JSON.stringify(v), 'unapplied ' + k);
    }
  }
  const facts = readSliceFile(path);
  requireMatch(facts.slicer && slicer === facts.slicer && facts.plates.length === 1 &&
    facts.plates[0].filaments.length === meta.order.length, 'wrong slicer version, missing plate or filament');
  const objects = plate.bbox_objects?.filter(o => o.name !== 'wipe_tower');
  const together = meta.assembly?.plates[0].objects.some(o => o.assemble_index[0] > 0);
  requireMatch(objects?.length === (together ? 1 : meta.objects.length), 'missing objects on plate');
  const sha = hash(readFileSync(path)), toolpath = hash(g);
  if (sha256) requireMatch(sha === sha256 && toolpath === gcode_sha256 && version === slicer, 'changed output');
  return { facts, sha, gcode_sha256: toolpath };
}

export async function slice(s, r, plate, folder, work) {
  const { files, profiles, meta } = r;
  mkdirSync(work);
  profiles.forEach(({ base, changes }, i) => save(join(work, files[i]), { ...base, ...changes }));
  plate.objects.forEach((o, i) => copyFileSync(join(folder, o.file), join(work, meta.objects[i].file)));
  if (meta.assembly) save(join(work, 'assembly.json'), meta.assembly);
  save(join(work, 'recipe.json'), meta);
  return withSlot(async () => {
    await tool(s.exe, meta.cli, work);
    const stats = json(join(work, 'result.json'));
    if (stats.return_code !== 0 || stats.sliced_plates?.length !== 1) throw Error('Studio did not slice exactly one plate.');
    await tool('uv', ['run', '--offline', '--no-project', '--python', '3.13', join(here, 'label.py')], work);
    const path = join(work, 'plate.gcode.3mf');
    const audit = checkPackage(path, meta);
    const loose = readFileSync(join(work, 'plate_1.gcode'));
    requireMatch(hash(loose) === audit.gcode_sha256, 'loose and packaged G-code differ');
    return { path, ...audit };
  });
}
