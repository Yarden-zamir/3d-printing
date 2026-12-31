import { openStore } from '../store.mjs';
import { record, disconnected, history, problems, status } from './recorder.mjs';

// Synthetic, intentionally sparse observations. Times are receive times, never reused as
// firmware timestamps. No home, printer or credential is needed to run a replay.
export const baseline = {
  msg: 0, gcode_state: 'IDLE', subtask_id: '0', layer_num: 0, mc_percent: 0,
  fun: '3EC1AFFF9CFF', nozzle_diameter: '0.4', print_error: 0, hms: [],
  bed_temper: 24, bed_target_temper: 0, nozzle_temper: 25, nozzle_target_temper: 0, chamber_temper: 25,
  home_flag: 256, sdcard: true, ipcam: { ipcam_record: 'enable', timelapse: 'disable', resolution: '1080p' },
  device: { cam: { tl_internal_free_kb: 711609, tl_internal_total_kb: 962560,
    tl_external_free_kb: 51692160, tl_external_total_kb: 60080896 } },
  ams: { ams_exist_bits: '1', tray_exist_bits: '7', tray_now: '255', ams: [
    { id: '0', humidity: '2', humidity_raw: '24', temp: '29.1', dry_time: 0,
      tray: [
        { id: '0', tray_type: 'PETG', tray_color: '161616FF', tray_info_idx: 'GFG99', remain: 47, tray_weight: '1000' },
        { id: '1', tray_type: 'PLA', tray_color: '112244FF', tray_info_idx: 'GFA00', remain: -1 },
        { id: '2', tray_type: 'TPU-AMS', tray_color: 'FF0000FF', tray_info_idx: 'GFU02', remain: 15 },
        { id: '3' },
      ] },
  ] },
};
const begin = n => ({ gcode_state: 'RUNNING', subtask_id: String(n), subtask_name: 'Stand',
  gcode_file: 'stand.gcode.3mf', layer_num: 1, total_layer_num: 267, mc_percent: 1,
  home_flag: 288, ipcam: { timelapse: 'enable' }, nozzle_temper: 244, nozzle_target_temper: 245,
  bed_temper: 75, bed_target_temper: 75, ams: { tray_now: '0' } });
const finish = { gcode_state: 'FINISH', mc_percent: 100, layer_num: 267 };
export const scenario = [
  [0, baseline], [5, begin(42)], [15, { layer_num: 64, mc_percent: 73 }],
  [20, { gcode_state: 'PAUSE', layer_num: 65, mc_percent: 74, print_error: 0x0C00C004,
    hms: [{ attr: 0x0C000300, code: 0x00030008 }] }],
  [23, { gcode_state: 'PAUSE' }], [25, 'disconnect'], [30, 'restart'],
  [35, { gcode_state: 'PAUSE', subtask_id: '42', ams: { ams: [{ id: '0', humidity_raw: '30' }] } }],
  [60, { gcode_state: 'RUNNING', hms: [], print_error: 0 }], [70, { layer_num: 66 }], [80, finish],
  [84, baseline], [90, begin(43)], [95, { layer_num: 2 }], [100, finish], [105, baseline],
];
export const frame = print => ({ print: { command: 'push_status', msg: 1, ...print } });
export const instant = offset => new Date(Date.UTC(2026, 0, 1) + offset * 1000).toISOString();
export function simulate(home, rows = scenario) {
  let store = openStore(home);
  try {
    for (const [offset, data] of rows) {
      if (data === 'restart') { store.close(); store = openStore(home); }
      else if (data === 'disconnect') disconnected(store, instant(offset));
      else record(store, frame(data), instant(offset));
    }
    return { simulated: true, home, status: status(store, Date.parse(instant(rows.at(-1)[0]))),
      jobs: history(store), problems: problems(store) };
  } finally { store.close(); }
}
