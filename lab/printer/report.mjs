// Only push_status can prove a change. In particular, project_file echoes the *request*.
// Never persist raw frames (some carry camera URLs, access codes and hardware identifiers).
export const number = (v, min = 0, max = Infinity) =>
  (typeof v === 'number' || typeof v === 'string' && v.trim() !== '') &&
  Number.isFinite(+v) && +v >= min && +v <= max ? +v : null;
const toggle = v => [true, 'enable', 'on', 1].includes(v) ? true :
  [false, 'disable', 'off', 0].includes(v) ? false : null;
const hex = v => /^[\da-f]+$/i.test(v ?? '') ? BigInt('0x' + v) : null;
const bit = (v, n) => v == null ? null : Boolean(BigInt(v) & (1n << BigInt(n)));
const code = n => (Number(n) >>> 0).toString(16).toUpperCase().padStart(8, '0');
const safe = v => typeof v === 'string' && !/:\/\/|[\x00-\x1f]/.test(v) ? v.slice(0, 200)
  : typeof v === 'number' || typeof v === 'boolean' ? v : null;
function fields(latest, old, keys) {
  return Object.fromEntries(keys.split(' ').map(k => [k, Object.hasOwn(latest, k) ? safe(latest[k]) : old?.[k] ?? null]));
}

function byId(previous = [], partial, merge) {
  if (!Array.isArray(partial)) return previous;
  if (!partial.length) return [];
  const out = new Map(previous.map(p => [p.id, p]));
  for (const p of partial) {
    const id = number(p?.id, 0, 255);
    if (Number.isInteger(id)) out.set(id, { id, ...merge(p, out.get(id)) });
  }
  return [...out.values()].sort((a, b) => a.id - b.id);
}

const jobKeys = 'subtask_name subtask_id task_id gcode_file gcode_start_time layer_num total_layer_num mc_percent mc_remaining_time stg_cur print_error spd_lvl';
const telemetryKeys = 'gcode_state fun flag3 bed_temper bed_target_temper nozzle_temper nozzle_target_temper chamber_temper home_flag sdcard nozzle_diameter ams_status';

// Preserve missing keys in deltas; reset job-scoped fields on a new run even if the title repeats.
export function mergeReport(old = {}, p, newJob = false) {
  const prev = newJob ? {} : old;
  const ams = p.ams ?? {};
  const previousUnits = p.msg === 0 && Array.isArray(ams.ams) ? [] : old.ams?.units;
  const units = byId(previousUnits, ams.ams, (u, last) => ({
    ...fields(u, last, 'humidity_raw humidity temp dry_time'),
    trays: byId(last?.trays, u.tray, (t, prior) => {
      if (['tray_type','tray_info_idx','tray_color'].some(k => t[k] != null && t[k] !== prior?.[k])) prior = {};
      return fields(t, prior, 'tray_info_idx tray_type tray_color tray_weight remain');
    }),
  }));
  return {
    ...fields(p, old, telemetryKeys), ...fields(p, prev, jobKeys),
    ams: { ...fields(ams, old.ams, 'tray_now tray_exist_bits ams_exist_bits'), units },
    hms: Array.isArray(p.hms) ? p.hms.filter(h => Number.isInteger(h?.attr) && Number.isInteger(h?.code))
      .map(h => code(h.attr) + code(h.code)) : prev.hms ?? [],
    invalidFaultData: Boolean(prev.invalidFaultData ||
      Object.hasOwn(p, 'print_error') && !Number.isInteger(p.print_error) ||
      Object.hasOwn(p, 'hms') && !(Array.isArray(p.hms) && p.hms.every(h => Number.isInteger(h?.attr) && Number.isInteger(h?.code)))),
    light: toggle(p.lights_report?.find?.(x => x?.node === 'chamber_light')?.mode) ?? old.light ?? null,
    timelapse: toggle(p.ipcam?.timelapse ?? p.timelapse ?? p.xcam?.timelapse) ?? prev.timelapse ?? null,
    recording: Object.hasOwn(p, 'home_flag') ? bit(number(p.home_flag, -2147483648, 4294967295), 5) : prev.recording ?? null,
    camera: fields(p.ipcam ?? {}, old.camera, 'ipcam_record resolution'),
    storage: fields(p.device?.cam ?? {}, old.storage,
      'tl_internal_free_kb tl_internal_total_kb tl_external_free_kb tl_external_total_kb timelapse_path'),
  };
}

export function stateOf(r = {}) {
  const f = number(r.home_flag, -2147483648, 4294967295);
  const err = number(r.print_error, -2147483648, 4294967295);
  const codes = [...new Set([...(r.hms ?? []), ...(err ? [code(err)] : [])])];
  const signed = bit(hex(r.fun), 29) ?? bit(number(r.flag3), 4);
  const s = r.storage;
  return {
    state: r.gcode_state ?? null, layer: number(r.layer_num), layers: number(r.total_layer_num, 1),
    percent: number(r.mc_percent, 0, 100), remainingMinutes: number(r.mc_remaining_time),
    title: r.subtask_name || r.gcode_file || null, stage: number(r.stg_cur, -1), speed: number(r.spd_lvl, 1, 4),
    light: r.light ?? null, nozzleDiameter: number(r.nozzle_diameter, 0.1, 2),
    signaturesRequired: codes.includes('0500050000010007') || codes.includes('05024007') ? true : signed,
    temperatures: { nozzle: number(r.nozzle_temper), nozzleTarget: number(r.nozzle_target_temper),
      bed: number(r.bed_temper), bedTarget: number(r.bed_target_temper), chamber: number(r.chamber_temper) },
    camera: { timelapse: r.timelapse ?? null, recording: r.recording ?? null, recordOnPrint: toggle(r.camera?.ipcam_record),
      resolution: r.camera?.resolution ?? null, usbPresent: toggle(r.sdcard) ?? bit(f, 8), usbAbnormal: bit(f, 9),
      internalFreeKB: number(s?.tl_internal_free_kb), internalTotalKB: number(s?.tl_internal_total_kb),
      usbFreeKB: number(s?.tl_external_free_kb), usbTotalKB: number(s?.tl_external_total_kb),
      timelapsePath: s?.timelapse_path || null },
    codes, ams: inventory(r.ams), amsStatus: number(r.ams_status),
  };
}

function inventory(ams = {}) {
  const exist = hex(ams.tray_exist_bits), units = hex(ams.ams_exist_bits);
  return {
    current: number(ams.tray_now),
    units: (ams.units ?? []).filter(u => bit(units, u.id) !== false).map(u => ({
      id: u.id, humidityPercent: number(u.humidity_raw, 1, 100), humidityIndex: number(u.humidity, 1, 5),
      temperature: number(u.temp, 0, 100), dryingMinutes: number(u.dry_time),
      trays: u.trays.map(t => {
        const index = 4 * u.id + t.id;
        const loaded = bit(exist, index);
        const percent = loaded === false ? null : number(t.remain, 0, 100);
        const weight = number(t.tray_weight, 1);
        return { index, slot: u.id < 16 ? String.fromCharCode(65 + u.id) + (t.id + 1) : u.id + ':' + t.id,
          loaded, material: loaded === false ? null : t.tray_type || null,
          profile: loaded === false ? null : t.tray_info_idx || null,
          hex: loaded !== false && /^[a-f0-9]{6}([a-f0-9]{2})?$/i.test(t.tray_color ?? '') ? '#' + t.tray_color.slice(0, 6) : null,
          remainingPercent: percent, estimatedGrams: percent == null || weight == null ? null : percent * weight / 100 };
      }),
    })),
  };
}

export function compare(ams, needs) {
  return needs.map(need => {
    const candidates = ams.units.flatMap(u => u.trays).filter(t => t.material && t.material === need.material)
      .map(t => ({ slot: t.slot, index: t.index, loaded: t.loaded,
        profileMatches: need.profile && t.profile ? need.profile === t.profile : null,
        colorMatches: need.hex && t.hex ? need.hex.toUpperCase() === t.hex.toUpperCase() : null,
        enoughEstimate: t.estimatedGrams == null || need.grams == null ? null : t.estimatedGrams >= need.grams }));
    return { need, candidates };
  });
}
