import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { openStore } from '../store.mjs';
import { diagnose } from './diagnose.mjs';

function fresh(t) {
  const home = mkdtempSync(join(tmpdir(), 'lab-diagnose-'));
  const store = openStore(home);
  t.after(() => { store.close(); rmSync(home, { recursive: true }); });
  return store;
}

// Small uncompressed ZIPs exercise the real slice reader without shipping private slices.
function archive(store, ...plates) {
  const local = [], index = [];
  let offset = 0;
  for (const [i, text] of plates.entries()) {
    const name = Buffer.from(`Metadata/plate_${i + 1}.gcode`), bytes = Buffer.from(text);
    const h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4);
    h.writeUInt32LE(crc32(bytes), 14); h.writeUInt32LE(bytes.length, 18); h.writeUInt32LE(bytes.length, 22);
    h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20, 4); h.copy(c, 6, 4); c.writeUInt32LE(offset, 42);
    local.push(h, name, bytes); index.push(c, name);
    offset += h.length + name.length + bytes.length;
  }
  const end = Buffer.alloc(22), directory = Buffer.concat(index);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(plates.length, 8); end.writeUInt16LE(plates.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  const path = join(store.home, 'test.gcode.3mf');
  writeFileSync(path, Buffer.concat([...local, directory, end]));
  return path;
}

const layer = (n, z) => `; CHANGE_LAYER\r\n; Z_HEIGHT: ${z}\r\nM73 L${n}\r\nM991 S0 P${n - 1}\r\n`;
const code = layer(64, 16) + layer(65, 16.25) + `; FEATURE: Outer wall
G1 X100 Y20 E.2
G1 X110 Y25 E.1
G1 X200 Y30 E-.7
M400 S5
; M400 U1
T65535
` + layer(66, 16.5);

test('imported notes: compare the defect height, not its lateral distance or the final job layer', t => {
  const s = fresh(t);
  const { sha } = s.keep(archive(s, code));
  s.put('slices', { id: 's', label: 'fixture', file: sha });
  s.put('jobs', { id: 'j', title: 'fixture', printer: 'test', slice: 's', status: 'finished', layer: 267 });
  const event = (kind, message) => s.event({ job: 'j', kind, message, source: 'thread notes' });
  event('pause', 'Paused at layer 65 of 267, 74%. The camera suspected spaghetti.');
  event('resume', 'Later seen running.');
  event('defect', 'Photos show a layer shift of about 1 to 2 mm, about 16 mm up the stand.');
  const d = diagnose(s, { job: 'j' });
  assert.deepEqual([d.layer, d.zMm, d.shiftMm, d.shiftLayer, d.deltaMm], [65, 16.25, 16, 64, 0.25]);
  assert.equal(d.provenance.layer, 'thread notes');
  assert.equal(d.provenance.shiftMm, 'thread notes');
  assert.deepEqual(d.evidence.events.map(e => e.layer), [65, null, null]);
  assert.deepEqual(d.evidence.pictures, []);
  assert.deepEqual(d.evidence.temperatures, []);
  assert.equal(d.evidence.gcode.sha, sha);
  const center = d.evidence.gcode.layers[1];
  assert.deepEqual(center.outerWallEndpointsMm, { minX: 100, maxX: 110, minY: 20, maxY: 25 });
  assert.deepEqual([center.pauses, center.toolOrHeatCommands], [[], []]);
  assert.match(d.guesses[0].cause, /pause or resume/);
  assert.match(d.guesses[0].evidence.join(' '), /16\.25.*0\.25 mm/);
  assert.ok(d.guesses.some(g => /before the pause/.test(g.cause)));
  assert.ok(d.guesses.every((g, i) => g.rank === i + 1 && g.evidence.length && g.check));
  assert.deepEqual(JSON.parse(JSON.stringify(d)), d);
  event('problem', 'Unrelated error at layer 250');
  assert.equal(diagnose(s, { job: 'j' }).layer, 65);
  assert.match(diagnose(s, { job: 'j', layer: 64 }).guesses[0].evidence.join(' '), /layer 65 is Z 16.25/);
});

test('join only job-local samples, faults and annotated pictures near the selected layer', t => {
  const s = fresh(t);
  for (const id of ['j', 'other']) s.put('jobs', { id, title: 'same', printer: 'test', status: 'paused' });
  const emit = (job, kind, layer, temperatures) => s.event({
    job, kind, at: '2026-12-31T09:00:00Z', source: 'printer', code: '1234', message: kind, data: { layer, temperatures },
  });
  emit('other', 'pause', 65, { nozzle: 34 });
  emit('j', 'problem', 18, { nozzle: 110 });
  emit('j', 'sample', 64, { nozzle: 228, nozzleTarget: 250, bed: 75, bedTarget: 75, chamber: 42 });
  emit('j', 'pause', 65, { nozzle: null, nozzleTarget: 250, bed: 70, bedTarget: 0 });
  emit('j', 'problem', 65, { nozzle: null, nozzleTarget: 250, bed: 70, bedTarget: 0 });
  emit('j', 'resume', 66);
  const photo = join(s.home, 'test.jpg');
  writeFileSync(photo, 'no image decoding');
  s.attach('j', 'photo', photo, { meta: { layer: 65, annotations: ['corner lifting', { text: 'strand visible' }] } });
  s.attach('j', 'photo', photo, { name: 'earlier.jpg', meta: { layer: 50, caption: 'a shift' } });
  const d = diagnose(s, { job: 'j' });
  assert.equal(d.layer, 65);
  assert.deepEqual(d.evidence.temperatures.map(t => t.nozzle), [228, null]);
  assert.equal(d.evidence.temperatures[0].chamber, 42);
  assert.deepEqual(d.evidence.events.map(e => e.kind), ['pause', 'problem', 'resume']);
  assert.deepEqual(d.evidence.pictures.map(p => p.annotations), [['corner lifting', 'strand visible']]);
  assert.ok(d.guesses.some(g => g.evidence.some(e => e.includes('corner lifting'))));
  assert.ok(d.guesses.some(g => g.evidence.some(e => e.includes('228 °C'))));
  assert.ok(d.guesses.some(g => g.check.includes('1234')));
  assert.ok(!d.guesses.some(g => /shift|bed temperature/.test(g.cause)));
  assert.match(d.limitations.join(' '), /pixels/);
});

test('direct slice: use actual Z, detect a programmed pause, ignore waits, comments and end commands', t => {
  const s = fresh(t);
  const path = archive(s, layer(1, 0.25) + layer(2, 0.4) + '  M400 U1 ; stop\nM104 S250\nT1\n'
    + layer(3, 0.5) + '; MACHINE_END_GCODE_START\nM400 U1\nM104 S0');
  const d = diagnose(s, { path, shiftMm: '0.4' });
  assert.equal(d.layer, 2);
  assert.equal(d.provenance.layer, 'calculated');
  assert.deepEqual(d.evidence.gcode.layers.map(l => l.pauses), [[], ['M400 U1'], []]);
  assert.deepEqual(d.evidence.gcode.layers.map(l => l.toolOrHeatCommands), [[], ['M104 S250', 'T1'], []]);
  assert.match(d.guesses[0].cause, /slice requests/);
  assert.equal(s.get('SELECT count(*) AS n FROM slices').n, 0);
  assert.equal(diagnose(s, { path, layer: '3', symptom: 'shift of 2 mm' }).shiftMm, null);
});

test('do not correlate a remote defect, missing Z or an unknown layer to a pause', t => {
  const s = fresh(t);
  const path = archive(s, layer(1, 0.25) + code);
  for (const options of [{ layer: 65, shiftMm: 0.25 }, { layer: 67, shiftMm: 16.5 }, { shiftMm: 16 }]) {
    const d = diagnose(s, { path, symptom: 'spaghetti pause', ...options });
    assert.ok(!d.guesses.some(g => g.cause.includes('pause or resume')));
  }
  const direct = diagnose(s, { path, symptom: 'spaghetti pause', layer: '65', shiftMm: '16' });
  assert.equal(direct.deltaMm, 0.25);
  assert.match(direct.guesses[0].cause, /pause or resume/);
  const empty = diagnose(s);
  assert.equal(empty.layer, null);
  assert.equal(empty.zMm, null);
  assert.deepEqual(empty.guesses, []);
  assert.match(empty.limitations.join(' '), /No layer/);
});

test('descriptions of a successful part and negated observations are not failures', t => {
  const s = fresh(t);
  s.put('jobs', { id: 'j', title: 'fixture', printer: 'test', status: 'finished' });
  const photo = join(s.home, 'test.jpg');
  writeFileSync(photo, 'fixture');
  s.attach('j', 'photo', photo, { meta: { caption: 'Cats with their tails curled over their backs.' } });
  const d = diagnose(s, { job: 'j', symptom: 'No visible corner lifting, no layer shift at 16 mm.' });
  assert.equal(d.shiftMm, null);
  assert.deepEqual(d.guesses, []);
});

test('a missing stored file does not discard recorded evidence or turn an observed interval into an exact duration', t => {
  const s = fresh(t);
  s.put('slices', { id: 's', label: 'fixture', file: 'a'.repeat(64) });
  s.put('jobs', { id: 'j', title: 'fixture', printer: 'test', slice: 's', status: 'printing', meta: { gap: true } });
  s.event({ job: 'j', kind: 'pause', message: 'Printer paused', source: 'printer', data: { layer: 65 } });
  s.event({ job: 'j', kind: 'resume', message: 'Printer resumed', source: 'printer',
    data: { layer: 65, observedSeconds: 80, uncertain: true } });
  const d = diagnose(s, { job: 'j' });
  assert.equal(d.zMm, null);
  assert.equal(d.evidence.events[1].observedSeconds, 80);
  assert.equal(d.evidence.events[1].uncertain, true);
  assert.match(d.limitations.join(' '), /missing/);
});

test('do not mix different files, ambiguous plates or unknown IDs', t => {
  const s = fresh(t);
  const path = archive(s, layer(1, 0.3), code);
  const { sha } = s.keep(path);
  s.put('slices', { id: 's', label: 'fixture', file: sha, settings: { plate: 2 } });
  s.put('jobs', { id: 'j', title: 'fixture', printer: 'test', slice: 's', status: 'printing' });
  assert.throws(() => diagnose(s, { path }), /Multiple plates/);
  assert.equal(diagnose(s, { slice: 's', layer: 65 }).zMm, 16.25);
  assert.throws(() => diagnose(s, { job: 'j', slice: 'other' }), /does not match/);
  assert.throws(() => diagnose(s, { job: 'j', path: archive(s, code) }), /does not match/);
  assert.throws(() => diagnose(s, { job: 'none' }), /Unknown job/);
  assert.throws(() => diagnose(s, { slice: 'none' }), /Unknown slice/);
  assert.throws(() => diagnose(s, { layer: 0 }), /positive/);
  assert.throws(() => diagnose(s, { shiftMm: 'NaN' }), /positive/);
});
