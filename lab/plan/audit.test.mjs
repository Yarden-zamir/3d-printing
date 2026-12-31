import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { audit } from './audit.mjs';

// Tiny stored ZIPs, generated in scratch. Exercise the real readZip path
// without requiring a local slicer, store or any private models.
function archive(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, 'test.gcode.3mf');
  const data = [], index = [];
  let offset = 0;
  for (const [name, value] of Object.entries(files)) {
    const key = Buffer.from(name), bytes = Buffer.from(value);
    const local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(key.length, 26);
    entry.writeUInt32LE(0x02014b50);
    local.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    data.push(local, key, bytes);
    offset += local.length + key.length + bytes.length;
    index.push(entry, key);
  }
  const end = Buffer.alloc(22), central = Buffer.concat(index);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(index.length / 2, 8);
  end.writeUInt16LE(index.length / 2, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  writeFileSync(path, Buffer.concat([...data, central, end]));
  return path;
}

const settings = {
  filament_type: ['TPU-AMS', 'PETG'], filament_density: [1.26, 1.27], filament_diameter: [1.75, 1.75],
  support_top_z_distance: '0.2', support_bottom_z_distance: '0.2',
};
const start = [
  '; model printing time: 2h; total estimated time: 2h 14m 52s',
  '; total filament weight [g] : 999', '; max_z_height: 256',
  'M83', 'M140 S35', 'M620.10 A1 F400 T240 P230', '  T0', 'M190 S35', 'T0', 'M109 S230',
  'G1 X1 Y1 Z1 F600', 'G1 X5 E50', // startup load line, not deposition
  '; CHANGE_LAYER', '; LAYER_HEIGHT: 0.2', '; OBJECT_ID: 47',
  'G1 X10 Y10 Z.2 F600', '; FEATURE: Outer wall', '; LINE_WIDTH: 0.4', 'G1 X20 E100',
];
function check(t, lines, config = settings) {
  const result = audit(archive(t, {
    'Metadata/plate_3.gcode': lines.join('\r\n'),
    'Metadata/project_settings.config': JSON.stringify(config),
    'Metadata/slice_info.config': '<plate><metadata key="weight" value="999"/></plate>',
  }));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  return result;
}
const grams = (a, b = 0) => Number(((a * 1.26 + b * 1.27) * Math.PI * 0.875 ** 2 / 1000).toFixed(2));

test('sequential AMS change: count incoming flush once, skip preparation, wait before a hotter bed', t => {
  const lines = [...start, 'G1 X19 E-.8', 'G1 E.8', 'G1 Z10',
    'M104 S170', 'M140 S75', 'M190 S75', 'G4 S90', 'M109 S230',
    'M620.10 A0 F449 L80.2401 T240 P230', 'M620.10 A1 F299 L80.2401 T255 P255', ' T1',
    ';VG1 E80.2401', ';VM109 S255', 'M104 S255', 'M140 S75',
    '; CHANGE_LAYER', '; OBJECT_ID: 58', 'G1 X40 Y45 Z.2', 'G1 Y50 E50',
    '; FEATURE: Prime tower', 'G1 X110 Y110', 'G1 X120 E15', 'T255', 'T65535',
    '; MACHINE_END_GCODE_START', 'M140 S0', 'M104 S0', 'G1 X150 Y65 E35', 'M400 S180'];
  const r = check(t, lines);
  assert.deepEqual(r.errors, []);
  assert.equal(r.seconds, 8092);
  assert.equal(r.dwell_seconds, 90);
  assert.ok(r.motion_seconds > 0 && r.motion_seconds < r.seconds);
  assert.deepEqual(r.tools, [0, 1]);
  assert.equal(r.changes, 1);
  assert.equal(r.purge_g, grams(0, 80.2401));
  assert.equal(r.tower_g, grams(0, 15));
  assert.equal(r.deposited_g, grams(100, 65));
  assert.equal(r.grams, grams(100, 145.2401));
  assert.equal(r.height_mm, 0.2);
  assert.deepEqual(r.objects, [
    { id: 47, bbox: [9.8, 9.8, 20.2, 10.2], height_mm: 0.2, tools: [0] },
    { id: 58, bbox: [39.8, 44.8, 40.2, 50.2], height_mm: 0.2, tools: [1] },
  ]);
  assert.deepEqual(r.temperatures, [
    { tool: 0, material: 'TPU-AMS', bed_c: [35], nozzle_c: [230] },
    { tool: 1, material: 'PETG', bed_c: [75], nozzle_c: [255] },
  ]);
  assert.deepEqual(r.reheats[0].objects, [47]);
  assert.equal(r.reheats[0].wait_line, lines.indexOf('M190 S75') + 1);
  assert.equal(r.temperature_changes.at(-1).wait_line, null);
  assert.match(r.warnings.join(' '), /without explicit M109/);
});

test('neither a dwell, a stale wait, a nozzle wait nor a late bed wait cures a bed rise', t => {
  const r = check(t, [...start, 'M190 S75', 'M140 S55', 'M140 S75', 'M140 S75',
    '; M190 S75', 'M109 S255', 'G4 P90000', 'G1 Y20 E5', 'M190 S75']);
  assert.match(r.errors.join(' '), /Bed rise 35 → 75 .*without M190/);
  assert.equal(r.reheats[0].wait_line, null);
  assert.equal(r.dwell_seconds, 90);
  assert.equal(r.temperature_changes.at(-1).wait_line, start.length + 6);
  const cooler = check(t, [...start, 'M140 S30', 'G1 Y20 E5']);
  assert.deepEqual(cooler.errors, []);
  assert.deepEqual(cooler.reheats, []);
  assert.deepEqual(cooler.temperatures[0].bed_c, [35, 30]);
  const parked = check(t, [...start, 'M140 S20', 'G4 S300', 'M140 S35', 'G1 Y20 E5']);
  assert.match(parked.errors[0], /Bed rise 20 → 35/);
});

test('a planned stand pause on layer 65 blocks; ordinary sync and comments do not', t => {
  const lines = [...start, ...Array(64).fill('; CHANGE_LAYER'), 'M73 L65', 'M400', 'M400 U0',
    'M400 S1', '; M400 U1', 'M400 U10', 'M400 P500 ; PAUSE'];
  const clean = check(t, lines);
  assert.deepEqual(clean.pauses, []);
  assert.equal(clean.dwell_seconds, 1.5);
  const r = check(t, [...lines, '  M400   U1;pause']);
  assert.deepEqual(r.pauses, [{ layer: 65, line: lines.length + 1, command: 'M400 U1' }]);
  assert.match(r.errors[0], /pause.*layer 65/);
});

test('an isolated closed loop cannot support itself; a bridge reaching an anchor can span a gap', t => {
  const layer = [...start, '; CHANGE_LAYER', '; LAYER_HEIGHT: 0.2', 'G1 X40 Y10 Z.4', '; FEATURE: Bridge'];
  const span = check(t, [...layer, 'G1 X30 E2', 'G1 X15 E3']);
  assert.equal(span.bridges, 1);
  assert.deepEqual(span.errors, []);
  for (const feature of ['Outer wall', 'Bridge']) {
    const broken = check(t, [...layer, '; FEATURE: ' + feature,
      'G1 X35 E2', 'G1 Y15 E2', 'G1 X40 E2', 'G1 Y10 E2']);
    assert.equal(broken.unsupported_starts.length, 1);
    assert.deepEqual(broken.unsupported_starts[0], {
      layer: 2, line: layer.length + 2, object: 47, tool: 0, x: 40, y: 10, z: 0.4, feature,
    });
    assert.match(broken.errors[0], /unsupported start/);
  }
  const high = check(t, start.map(l => l.replace('Z.2', 'Z5')));
  assert.match(high.errors[0], /unsupported start.*layer 1/);
  const thick = check(t, [...layer, '; LAYER_HEIGHT: 0.4', 'G1 Y15 E10']);
  assert.match(thick.errors[0], /unsupported start.*layer 2/);
});

test('support and interface mass include arcs; only a configured support air gap is acceptable', t => {
  const lines = [...start, 'G1 X40 Y40', '; FEATURE: Support', 'G2 X50 Y40 I5 J0 E20',
    '; FEATURE: Support interface', 'G3 X40 Y40 I-5 J0 E30',
    '; CHANGE_LAYER', 'G1 X45 Y45 Z.6', '; FEATURE: Bottom surface', 'G1 X46 E10'];
  const r = check(t, lines);
  assert.deepEqual(r.errors, []);
  assert.equal(r.support_g, grams(50));
  assert.equal(r.grams, grams(160));
  assert.equal(r.support_gap_starts, 1);
  assert.ok(Math.abs(r.objects[0].bbox[3] - 45.2) < 0.02);
  const tooFar = check(t, lines, { ...settings, support_top_z_distance: '0.1' });
  assert.equal(tooFar.unsupported_starts.length, 1);
  const ordinary = check(t, lines.map(l => l.replace(/Support.*/, 'Inner wall')));
  assert.equal(ordinary.unsupported_starts.length, 1);
  const under = check(t, [...start, '; CHANGE_LAYER', 'G1 Z.6', '; FEATURE: Support', 'G1 X10 E2']);
  assert.equal(under.support_gap_starts, 1);
});

test('absolute E and G92, relative moves, tool return and a known zero purge', t => {
  const r = check(t, [...start, 'M82', 'G92 E0', 'G91', 'G1 X1 E20', 'G1 X1 E25', 'G1 E24',
    'G1 E25', 'M83', 'M620.10 A1 L0 P230', 'T1', 'M140 S30', 'G1 X1 E10',
    'M620.10 A1 L0 P230', 'T0', 'G1 X1 E5']);
  assert.deepEqual(r.tools, [0, 1]);
  assert.equal(r.changes, 2);
  assert.equal(r.purge_g, 0);
  assert.equal(r.grams, grams(130, 10));
  assert.equal(r.objects[0].bbox[2], 24.2);
  assert.deepEqual(r.temperatures[0].bed_c, [35, 30]);
});

test('commanded time is independent of header estimates; bad arc geometry cannot pass', t => {
  const slow = check(t, [...start, 'G1 X30 F60 E10']);
  const fast = check(t, [...start, 'G1 X30 F600 E10']);
  assert.equal(slow.seconds, fast.seconds);
  assert.equal(slow.motion_seconds - fast.motion_seconds, 9);
  const bad = check(t, [...start, 'G2 X30 I2 J0 E10']);
  assert.match(bad.errors[0], /unsupported arc/);
  assert.equal(bad.objects, null);
});

test('missing facts stay null, not a zero-waste or summary-only success', t => {
  const r = check(t, [...start, 'M620.10 A0 L80', 'T1', 'G1 X30 E10']);
  assert.equal(r.purge_g, null);
  assert.equal(r.grams, null);
  assert.equal(r.deposited_g, grams(100, 10));
  const bare = check(t, start.slice(1).filter(l => !l.includes('OBJECT_ID')), {});
  assert.equal(bare.seconds, null);
  assert.equal(bare.grams, null);
  assert.equal(bare.objects, null);
  assert.equal(bare.support_g, 0);
  assert.equal(bare.purge_g, 0);
  const empty = check(t, ['; total estimated time: 5s', 'M83']);
  assert.match(empty.errors.join(' '), /No auditable deposition/);
  assert.equal(empty.changes, null);
  assert.equal(empty.bridges, null);
  assert.equal(empty.height_mm, null);
  assert.throws(() => audit(archive(t, {})), /exactly one/);
  assert.throws(() => audit(archive(t, { 'Metadata/plate_1.gcode': '', 'Metadata/plate_2.gcode': '' })), /exactly one/);
});
