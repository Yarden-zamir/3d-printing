// Read the facts that Bambu Studio wrote into a sliced .gcode.3mf. Absent facts stay null.
import { inflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

export function readZip(path) {
  const b = readFileSync(path);
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw Error(`Not a zip file: ${path}`);
  const entries = new Map();
  let at = b.readUInt32LE(end + 16);
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) {
    if (b.readUInt32LE(at) !== 0x02014b50) throw Error(`Damaged zip index: ${path}`);
    const method = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), nameLength = b.readUInt16LE(at + 28);
    const local = b.readUInt32LE(at + 42), name = b.toString('utf8', at + 46, at + 46 + nameLength);
    entries.set(name.replaceAll('\\', '/'), () => {
      const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
      const data = b.subarray(start, start + size);
      return method === 0 ? data : inflateRawSync(data);
    });
    at += 46 + nameLength + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return entries;
}
const attrs = text => Object.fromEntries([...text.matchAll(/([\w:]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const number = v => v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);

export function readSliceFile(path) {
  const zip = readZip(path);
  const info = zip.get('Metadata/slice_info.config')?.().toString('utf8');
  if (!info) throw Error(`This file is not sliced: ${path}`);
  const settings = JSON.parse(zip.get('Metadata/project_settings.config')?.().toString('utf8') ?? '{}');
  const plates = [...info.matchAll(/<plate>([\s\S]*?)<\/plate>/g)].map(([, body]) => {
    const meta = Object.fromEntries([...body.matchAll(/<metadata ([^>]*)\/>/g)].map(m => { const a = attrs(m[1]); return [a.key, a.value]; }));
    const filaments = [...body.matchAll(/<filament ([^>]*)\/>/g)].map(m => { const a = attrs(m[1]); return { index: number(a.id), profile: a.tray_info_idx || null, material: a.type || null, hex: a.color || null, grams: number(a.used_g), metres: number(a.used_m) }; });
    const index = number(meta.index);
    const gcode = zip.get(`Metadata/plate_${index}.gcode`)?.().toString('latin1') ?? '';
    const count = p => (gcode.match(p) ?? []).length;
    const layers = number(gcode.match(/^; total layer number: (\d+)/m)?.[1]);
    // Studio indents some tool lines. T255 and above are the empty nozzle and the end sequence.
    const tools = gcode ? [...gcode.matchAll(/^[ \t]*T(\d+)\b/gm)].map(m => Number(m[1])).filter(n => n < 255) : null;
    // One flush per change: its length in mm of 1.75 mm filament, at the density of the new filament.
    const flushes = gcode ? [...gcode.matchAll(/^[ \t]*M620\.10 A1 F[\d.]+ L([\d.]+)[^\n]*[\s\S]*?^[ \t]*T(\d+)\b/gm)].filter(m => Number(m[2]) < 255) : null;
    const density = n => number(settings.filament_density?.[n]);
    const purge = flushes && flushes.every(m => density(Number(m[2])) !== null)
      ? flushes.reduce((g, m) => g + Number(m[1]) * Math.PI * 0.875 ** 2 / 1000 * density(Number(m[2])), 0) : null;
    return {
      index, seconds: number(meta.prediction), grams: number(meta.weight), support: meta.support_used === undefined ? null : meta.support_used === 'true',
      layers, changes: tools && tools.reduce((n, t, i) => n + (i > 0 && t !== tools[i - 1] ? 1 : 0), 0),
      purge_g: purge === null ? null : Math.round(purge * 100) / 100,
      filaments, warnings: [...body.matchAll(/<warning ([^>]*)\/>/g)].map(m => attrs(m[1])),
      pauses: gcode ? count(/^(?:M400 U1|PAUSE)\b/gm) : null,
    };
  });
  const pick = keys => Object.fromEntries(keys.filter(k => settings[k] !== undefined).map(k => [k, settings[k]]));
  return {
    slicer: attrs(info.match(/<header_item key="X-BBL-Client-Version"[^>]*>/)?.[0] ?? '').value ?? null,
    plates, overrides: settings.different_settings_to_system ?? null,
    settings: pick(['printer_settings_id', 'print_settings_id', 'filament_settings_id', 'layer_height', 'initial_layer_print_height', 'wall_loops', 'sparse_infill_density', 'sparse_infill_pattern', 'top_shell_layers', 'bottom_shell_layers', 'enable_support', 'support_type', 'enable_prime_tower', 'print_sequence', 'curr_bed_type', 'brim_type', 'nozzle_diameter', 'flush_volumes_matrix', 'flush_multiplier', 'flush_into_infill', 'flush_into_objects', 'flush_into_support', 'nozzle_temperature', 'textured_plate_temp', 'filament_type']),
  };
}
