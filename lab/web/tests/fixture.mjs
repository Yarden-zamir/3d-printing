// Made-up shapes and records for the tests. Nothing here comes from a real print.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { openStore } from '../../store.mjs';

export function home(t) {
  const path = mkdtempSync(join(tmpdir(), 'print-lab-web-'));
  t?.after(() => rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return path;
}
export function stl(triangles) { // [[x,y,z] × 3] per triangle
  const b = Buffer.alloc(84 + triangles.length * 50); b.writeUInt32LE(triangles.length, 80); let at = 84;
  for (const t of triangles) { at += 12; for (const p of t) for (const v of p) { b.writeFloatLE(v, at); at += 4; } at += 2; }
  return b;
}
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];
export function box([x0, y0, z0], [x1, y1, z1], { open = false } = {}) {
  const p = (x, y, z) => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0];
  return [...quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)), ...(open ? [] : quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1))), ...quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)), ...quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)), ...quad(p(1, 1, 0), p(0, 1, 0), p(0, 1, 1), p(1, 1, 1)), ...quad(p(0, 1, 0), p(0, 0, 0), p(0, 0, 1), p(0, 1, 1))];
}
export function turned(profile, n = 48, [cx, cy] = [0, 0]) { // a closed profile [[radius, z]…] around Z
  const out = [], at = (i, [r, z]) => { const a = ((i % n) / n) * 2 * Math.PI; return [cx + r * Math.cos(a), cy + r * Math.sin(a), z]; };
  for (let i = 0; i < n; i++) for (let k = 0; k < profile.length - 1; k++) { const [a, b] = [profile[k], profile[k + 1]]; if (a[0]) out.push([at(i, a), at(i + 1, a), at(i + 1, b)]); if (b[0]) out.push([at(i, a), at(i + 1, b), at(i, b)]); }
  return out;
}
export function big(count) { // a wavy ball with about `count` triangles, as one binary STL
  const rows = Math.round(Math.sqrt(count / 4)), cols = rows * 2, n = 2 * cols * (rows - 1), b = Buffer.alloc(84 + n * 50); b.writeUInt32LE(n, 80);
  const v = (i, j) => { const u = (i / rows) * Math.PI, w = ((j % cols) / cols) * 2 * Math.PI, r = 40 + 1.5 * Math.sin(9 * u) * Math.sin(12 * w); return [r * Math.sin(u) * Math.cos(w), r * Math.sin(u) * Math.sin(w), 42 + r * Math.cos(u)]; };
  let at = 84; const put = (...t) => { at += 12; for (const p of t) for (const x of p) { b.writeFloatLE(x, at); at += 4; } at += 2; };
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const [p, q, r, s] = [i === 0 ? v(0, 0) : v(i, j), v(i + 1, j), v(i + 1, j + 1), i === 0 ? v(0, 0) : v(i, j + 1)]; if (i < rows - 1) put(p, i === rows - 1 ? v(rows, 0) : q, r); if (i > 0) put(p, i === rows - 1 ? v(rows, 0) : r, s); }
  return b;
}
export function zip(entries) {
  const local = [], index = []; let offset = 0;
  for (const [filename, text] of entries) {
    const name = Buffer.from(filename), bytes = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc32(bytes), 14); h.writeUInt32LE(bytes.length, 18); h.writeUInt32LE(bytes.length, 22); h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20, 4); h.copy(c, 6, 4); c.writeUInt32LE(offset, 42);
    local.push(h, name, bytes); index.push(c, name); offset += h.length + name.length + bytes.length;
  }
  const end = Buffer.alloc(22), dir = Buffer.concat(index); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}
export function gcode(layers = 20) { // a square tower; the filament changes half way
  const g = ['; total layer number: ' + layers, 'M83', 'M73 P0 R40', '; MACHINE_START_GCODE_END', 'T0']; let length = [0, 0];
  for (let i = 0; i < layers; i++) {
    const z = 0.2 * (i + 1), t = i < layers / 2 ? 0 : 1; if (i === layers / 2) g.push('T1');
    g.push('; CHANGE_LAYER', `; Z_HEIGHT: ${z.toFixed(2)}`, '; LAYER_HEIGHT: 0.2', `M73 P${Math.round((i / layers) * 100)} R${40 - 2 * i}`, '; FEATURE: Outer wall', '; LINE_WIDTH: 0.42', `G1 X100 Y100 Z${z.toFixed(2)} F6000`);
    for (const [x, y] of [[140, 100], [140, 140], [100, 140], [100, 100]]) { g.push(`G1 X${x} Y${y} E1.3`); length[t] += 1.3; }
    g.push('; FEATURE: Sparse infill', 'G1 X101 Y101', 'G1 X139 Y139 E1.8'); length[t] += 1.8;
  }
  return `; filament: 1,2\n; total filament length [mm] : ${length.map(v => v.toFixed(2)).join(',')}\n${g.join('\n')}\n; MACHINE_END_GCODE_START\n`;
}
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const part = (id, color, more = {}) => ({ id, name: id, file: `${id}.stl`, material: 'PETG', color, transform: I, ...more });

export function seed(store, { large = 0 } = {}) {
  const add = (id, name, triangles) => store.attach(id, 'mesh', Buffer.isBuffer(triangles) ? triangles : stl(triangles), { name });
  const version = (id, more, files) => { store.put('versions', { id, design: id.split('/')[0], label: id.split('/')[1], status: 'candidate', ...more }); for (const [name, t] of Object.entries(files)) add(id, name, t); };
  store.put('designs', { id: 'arm', title: 'Test arm', brief: 'A made-up arm with one hinge.', rights: 'Made for the tests, MIT.' });
  const arm = { joints: [{ id: 'hinge', type: 'revolute', parent: 'base', child: 'lever', origin: [0, 0, 15], axis: [0, 1, 0], limits: [-90, 90], status: 'designed' }], mates: [], loads: [{ part: 'lever', at: [40, 0, 15], force_n: [0, 0, -5], why: 'a hand on the tip' }] };
  version('arm/one', { rationale: 'First try', assembly: { ...arm, parts: [part('base', '#333333'), part('lever', '#d33a2c')] } }, { 'base.stl': box([-10, -10, 0], [10, 10, 10]), 'lever.stl': box([-5, -4, 10.5], [45, 4, 19.5]) });
  version('arm/two', { parent: 'arm/one', rationale: 'The tip was too short', changes: 'The lever is 5 mm longer.', assembly: { ...arm, parts: [part('base', '#333333'), part('lever', '#d33a2c')] } }, { 'base.stl': box([-10, -10, 0], [10, 10, 10]), 'lever.stl': box([-5, -4, 10.5], [50, 4, 19.5]) });
  version('arm/broken', { parent: 'arm/two', assembly: { joints: [], parts: [part('fine', '#333333'), part('open', '#2c7bd3'), part('damaged', '#d3a32c'), part('missing', '#888888')] } }, { 'fine.stl': box([0, 0, 0], [10, 10, 10]), 'open.stl': box([20, 0, 0], [30, 10, 10], { open: true }), 'damaged.stl': Buffer.from('this is not a mesh') });
  version('arm/empty', { assembly: { parts: [], joints: [] } }, {});
  store.check('arm/one', { name: 'mesh.wall', status: 'fail', value: 0.31, limit_value: 0.8, unit: 'mm', method: 'Rays through the part', limitations: 'Slanted walls read too thick.', detail: { part: 'lever', at: [40, 0, 19.5] } });
  store.check('arm/one', { name: 'mesh.closed', status: 'pass', value: 0, limit_value: 0, unit: 'parts', method: 'Edge count' });
  store.attach('arm/one', 'report', Buffer.from(JSON.stringify({ format: 'print-verify/1', problems: [{ weight: 60, check: 'mesh.wall', part: 'lever', what: 'The tip is thinner than one line', change: 'Make it 0.84 mm.', at: [40, 0, 19.5] }], assumptions: ['Room temperature'], only_a_print_can_tell: ['Wear'] })), { name: 'verify.json' });
  store.attach('arm/one', 'report', Buffer.from(JSON.stringify({ format: 'print-overlay/1', layers: [{ id: 'w', kind: 'points', title: 'Thin places', unit: 'mm', range: [0, 1], points: [40, 0, 19.5, 30, 0, 19.5], values: [0.3, 0.9] }] })), { name: 'verify-overlay.json' });

  const path = store.attach('arm/one', 'log', zip([['Metadata/plate_1.gcode', gcode()]]), { name: 'tower.gcode.3mf' }), slice = 'slice-tower';
  store.put('slices', { id: slice, version: 'arm/one', label: 'Tower', file: path.sha, seconds: 2400, grams: 12, layers: 20, changes: 1, purge_g: 0.4, support_g: 0, filaments: [{ index: 1, material: 'PETG', hex: '#222425', grams: 7 }, { index: 2, material: 'PETG', hex: '#C12E1F', grams: 5 }], settings: { plate: 1, nozzle_diameter: ['0.4'] }, provenance: { seconds: 'slicer estimate' } });
  store.predict(slice, { predictor: 'twin-test', code: 'test', report: JSON.stringify({ sha: path.sha, verdict: 'at risk', p_fail: 0.42 }) });
  store.attach(slice, 'report', Buffer.from(JSON.stringify({ schema: 'virtual-carl/1', predictor: 'twin-test', sha: path.sha, verdict: 'at risk', p_fail: 0.42, p_range: [0.2, 0.7], cannot_tell: ['Wet filament'], risks: [{ mechanism: 'sways under the nozzle', on: 'part', p: 0.5, p_low: 0.2, p_high: 0.8, risk: 0.4, effect: 'print lost', first: 12, last: 20, z: [2.4, 4], evidence: 'Thin.', lower: ['Make it thicker.'], count: 1, places: [{ x: 120, y: 120, z: [2.4, 4], layers: [12, 20], p: 0.5 }] }] })), { name: 'tower.twin.json' });
  store.attach(slice, 'report', Buffer.from(JSON.stringify({ schema: 'virtual-carl-overlay/1', sha: path.sha, layers: Array.from({ length: 20 }, (_, i) => ({ layer: i + 1, risk: i > 11 ? 0.4 : 0 })) })), { name: 'tower.overlay.json' });
  store.put('jobs', { id: 'job-done', title: 'Tower, finished', printer: 'Carl', slice, version: 'arm/one', status: 'finished', started_at: '2026-01-02T08:00:00.000Z', ended_at: '2026-01-02T08:50:00.000Z', estimated_s: 2400, actual_s: 3000, paused_s: 0, grams: 12, filaments: [{ material: 'PETG', hex: '#222425', grams: 12 }], outcome: 'It works.', provenance: { actual_s: 'studio history', grams: 'slicer estimate' } });
  store.put('jobs', { id: 'job-bare', title: 'A print that nobody wrote down', printer: 'Carl', status: 'unknown' });
  store.put('jobs', { id: 'job-bad', title: 'Tower, failed', printer: 'Carl', slice, status: 'failed', started_at: '2026-01-03T08:00:00.000Z', ended_at: '2026-01-03T08:20:00.000Z', actual_s: 1200 });
  store.put('jobs', { id: 'job-2026-12-31-poppy', title: 'The job that the simulation names', printer: 'Carl', slice, status: 'printing' });
  store.event({ job: 'job-bad', at: '2026-01-03T08:19:00.000Z', kind: 'problem', severity: 'error', code: '0300-8003', message: 'Loose plastic', source: 'printer', key: 'k1' });
  store.attach('arm/one', 'report', Buffer.from(JSON.stringify({ recommended: 'plan-a', explanation: 'Choose plan-a.', plans: [{ id: 'plan-a', mode: 'one_plate', predicted_s: 2400, predicted_g: 12, waste_g: 0.4, changes: 1, strength: 60, finish: 80, actions: 2, risk: 4, pareto: true, plates: [{ slice, seconds: 2400, grams: 12 }], warnings: ['Unknown rest on the spool'] }, { id: 'plan-b', mode: 'per_color', predicted_s: 3000, plates: [] }], rejected: [{ mode: 'by_layer', reason: 'Different bed temperatures.' }] })), { name: 'print-plan-1.json' });

  store.put('jobs', { id: 'job-plan', title: 'Tower, planned', printer: 'Carl', slice, status: 'planned' });
  store.attach('printer/carl', 'report', Buffer.from(JSON.stringify(BENCH)), { name: 'failure-benchmark.json' });

  // One round with three contestants, one of them without a model.
  const e = (id, object, order) => store.put('designs', { id, title: object, brief: 'A gauge.', meta: { evaluation: { id: 'round-1', title: 'Which tool models best?', object, order, brief: 'Three tools, the same gauge.', stages: [{ label: 'First', request: 'Make the gauge.' }, { label: 'Edit 1', request: 'Make it taller.' }] } } });
  e('gauge-a', 'Gauge', 0); e('gauge-b', 'Post', 1);
  const shapes = { toolwood: h => box([-12, -8, 0], [12, 8, h]), toolstone: h => turned([[0, 0], [12, 0], [12, h * 0.6], [5, h], [0, h]]) };
  for (const design of ['gauge-a', 'gauge-b']) for (const [tool, make] of Object.entries(shapes)) for (const stage of [0, 1]) {
    const id = `${design}/${tool}-${stage}`;
    version(id, { parent: stage ? `${design}/${tool}-0` : undefined, engine: tool, label: `${tool} step ${stage}`, provenance: { entry: { contestant: tool, stage, numbers: { seconds: tool === 'toolwood' ? 90 : 140, cost_usd: 0.31 } } }, assembly: { joints: [], parts: [part(`${tool}-body`, '#4a6fa5')] } }, { [`${tool}-body.stl`]: make(stage ? 30 : 20) });
    store.check(id, { name: 'size', status: tool === 'toolwood' ? 'pass' : 'fail', value: 0.02, limit_value: 0.1, unit: 'mm', method: `Measured in ${tool}` });
  }
  store.put('versions', { id: 'gauge-a/toolglass-0', design: 'gauge-a', label: 'toolglass', status: 'draft', provenance: { entry: { contestant: 'toolglass', stage: 0, missing: 'It gave no file.' } } });

  store.put('designs', { id: 'clip', title: 'Snap clip', meta: { library: { kind: 'snap', use: 'Holds a lid.' } } });
  version('clip/one', { provenance: { parameters: { entry: 'clip.mjs', items: [{ name: 'height', label: 'Height', value: 10, min: 5, max: 20, step: 1, unit: 'mm' }, { name: 'round', label: 'Round', value: false, type: 'boolean' }] } }, assembly: { joints: [], parts: [part('clip', '#cc5533')] } }, { 'clip.stl': box([0, 0, 0], [8, 2, 10]) });
  store.check('clip/one', { name: 'print.cycles', status: 'pass', method: 'Opened by hand 20 times', detail: { physical: true } });
  store.attach('clip/one', 'source', Buffer.from(CLIP), { name: 'clip.mjs' });
  if (large) { store.put('designs', { id: 'large', title: 'Large model' }); version('large/one', { assembly: { joints: [], parts: [part('ball', '#4a6fa5')] } }, { 'ball.stl': big(large) }); }
}
// A test with four methods and values that are missing on purpose. `extra` has results but no description.
export const BENCH = {
  format: 'print-benchmark/1', title: 'Can a made-up tool foresee it?', at: '2026-02-01T10:00:00.000Z', not_proven: ['Four towers prove little.'], notes: [{ about: 'twin-test', text: 'The result depends on a stiffness that nobody measured.' }],
  methods: { 'twin-test': { title: 'Test twin', kind: 'blind test on past prints', limits: ['Knows no wet filament.'] }, known: { title: 'Hindsight', kind: 'test with known outcome', summary: ['It saw the photos.'] }, odd: { title: 'Odd one', kind: 'a try' } },
  cases: [
    { job: 'job-bad', slice: 'slice-tower', title: 'Tower, failed', outcome: 'failed', truth: { first_seen_layer: 15, layers: 20, what: 'It fell over.', cause: 'Not known.' }, results: { 'twin-test': { alarm: true, p: 0.8, range: [0.6, 0.9], layers: [9, 18], first: 'sways' }, known: { overall: 81, flagged_place: 'layer 17, over air' }, odd: null, extra: { alarm: false } } },
    { job: 'job-done', slice: 'slice-tower', title: 'Tower, finished', outcome: 'finished', truth: { defects: 'None.' }, results: { 'twin-test': { alarm: true, p: 0.7, layers: [9, 18] }, known: null, odd: { alarm: 'perhaps', p: null }, extra: { alarm: false, test: 'before the print' } } },
    { job: 'job-gone', title: 'A print that left the store', outcome: 'incident', truth: { layer: 4 }, results: { 'twin-test': { alarm: false, p: 0.1 } } },
    { title: 'Nothing known' },
  ],
};
// The contract of a source that can be built again: read parameters.json, write meshes and assembly.json into the current folder.
const CLIP = `import { readFileSync, writeFileSync } from 'node:fs';
const p = JSON.parse(readFileSync('parameters.json', 'utf8')), h = p.height, X = 8, Y = 2;
const v = (x, y, z) => [x ? X : 0, y ? Y : 0, z ? h : 0], q = (a, b, c, d) => [[a, b, c], [a, c, d]];
const t = [...q(v(0,0,0),v(0,1,0),v(1,1,0),v(1,0,0)), ...q(v(0,0,1),v(1,0,1),v(1,1,1),v(0,1,1)), ...q(v(0,0,0),v(1,0,0),v(1,0,1),v(0,0,1)), ...q(v(1,0,0),v(1,1,0),v(1,1,1),v(1,0,1)), ...q(v(1,1,0),v(0,1,0),v(0,1,1),v(1,1,1)), ...q(v(0,1,0),v(0,0,0),v(0,0,1),v(0,1,1))];
const b = Buffer.alloc(84 + t.length * 50); b.writeUInt32LE(t.length, 80); let at = 84; for (const s of t) { at += 12; for (const c of s) for (const n of c) { b.writeFloatLE(n, at); at += 4; } at += 2; }
writeFileSync('clip.stl', b);
writeFileSync('assembly.json', JSON.stringify({ parts: [{ id: 'clip', name: 'clip', file: 'clip.stl', color: '#cc5533' }], joints: [] }));
`;
export const fresh = (t, options) => { const path = home(t), store = openStore(path); seed(store, options); store.close(); return path; };
