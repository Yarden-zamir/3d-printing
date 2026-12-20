import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkCode } from '../tools/inspect.mjs';

const fixture = `; curr_bed_type = Textured PEI Plate
; printer_model = Bambu Lab P2S
; nozzle_diameter = 0.4
; filament_type = TPU-AMS
; filament_settings_id = "Bambu TPU for AMS @BBL P2S"
; print_settings_id = 0.16mm Standard @BBL P2S
; enable_support = 0
; Z_HEIGHT: 0.2
M73 L1
; pull back filament to AMS
M620 S65535
T65535
`;
const note = '[error] Invalid T command (T65535)';
test('only the exact preset end sequence explains the Studio log note', () => {
  assert.equal(checkCode(fixture, note).layers, 1);
  assert.throws(() => checkCode(fixture.replace('P2S', 'P1S'), note));
  assert.throws(() => checkCode(fixture.replace('M620 S65535', ''), note));
  assert.throws(() => checkCode(fixture, note + '\n[error] invalid path'));
  assert.throws(() => checkCode(fixture + '; FEATURE: Support\n', note));
  assert.throws(() => checkCode(fixture + '; Z_HEIGHT: 0.1\n', note));
});
test('the sensor checks sample the actual slice and keep the cable exit clear', () => {
  const guards = JSON.parse(readFileSync('experiments/modeling/guard-results.json'));
  assert.equal(guards.length, 3);
  for (const job of guards) {
    assert.ok(job.fit > 0.398 && job.fit <= 0.401);
    assert.equal(job.exit, 10);
    assert.ok(!job.support && !job.bridges && job.sampled > job.layers);
  }
});
test('the two load meshes balance and produce comparable stress and deflection', () => {
  const cases = JSON.parse(readFileSync('experiments/modeling/load-results.json'));
  assert.equal(Object.keys(cases).length, 9);
  for (const pair of Object.values(cases)) {
    const [coarse, fine] = pair;
    assert.equal(fine.reactionN, 10);
    assert.equal(coarse.reactionN, 10);
    assert.ok(Math.abs(fine.p99MPa / coarse.p99MPa - 1) < 0.05);
    assert.ok(Math.abs(fine.extensionMM / coarse.extensionMM - 1) < 0.05);
  }
});
