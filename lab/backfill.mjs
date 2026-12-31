// Bring the history from before the pipeline into the store. Run it once. It only adds what evidence shows.
//   node lab/backfill.mjs [folder that holds the three design worktrees]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openStore } from './store.mjs';
import { addSlice } from './cli.mjs';

const repo = resolve(import.meta.dirname, '..'), trees = process.argv[2] ?? resolve(repo, '..');
const s = openStore(), missing = [];
if (s.get("SELECT id FROM designs WHERE id='axolotl'") && !process.env.LAB_BACKFILL_AGAIN) throw Error('The history is already in this store. A second import could undo choices made since. Set LAB_BACKFILL_AGAIN=1 to do it anyway.');
const old = join(trees, 'f0c3853b/designs/axolotl'), petal = join(trees, '9485d63e/designs/axolotl'), defy = join(trees, 'main/designs/defy-stand');
const attach = (subject, role, path, options) => existsSync(path) ? s.attach(subject, role, path, options) : missing.push(path);
const seconds = t => { const m = t?.match(/^(?:(\d+)h)?\s*(?:(\d+)m)?$/); return m && (m[1] || m[2]) ? (m[1] ?? 0) * 3600 + (m[2] ?? 0) * 60 : null; };

// --- Prints already on the site
for (const p of JSON.parse(readFileSync(join(repo, 'data/prints.json'), 'utf8'))) {
  const outcomes = Object.values(p.outcomes ?? {}), done = outcomes.every(o => o === 'printed');
  s.put('jobs', {
    id: `job-${p.id}`, title: p.title, printer: p.printer, status: done ? 'finished' : 'failed', started_at: p.date, actual_s: seconds(p.duration), grams: p.weight,
    filaments: [{ material: p.material, grams: p.weight }], outcome: p.summary, story: p.story, meta: { setup: p.setup, models: p.outcomes, public: p.id },
    provenance: { started_at: 'studio history, day only', actual_s: 'studio history, includes pauses', grams: 'slicer estimate', status: 'studio history', paused_s: 'never recorded' },
  });
  for (const m of p.media ?? []) {
    const path = join(repo, 'media', m.file);
    if (m.id === 'illustration') continue;
    attach(`job-${p.id}`, /timelapse/.test(m.id) ? 'timelapse' : /\.mp4$/.test(m.file) ? 'video' : 'photo', path, { meta: { caption: m.caption } });
  }
}

// --- Axolotl
s.put('designs', { id: 'axolotl', title: 'Articulated axolotl', brief: 'A cute bendy axolotl of our own that survives handling and wastes little filament on color changes.', rights: 'Original geometry made for Yarden. Prompted by a broken print of MakerWorld 2825204, which was not downloaded, traced or measured. Publication undecided.' });
const { jx, turn } = JSON.parse(readFileSync(join(petal, 'out/layout.json'), 'utf8'));
const CHAIN = ['head', 'body-1', 'body-2', 'body-3', 'tail-1', 'tail-2', 'tail-3', 'paddle'];
const joints = CHAIN.slice(1).map((child, i) => ({ id: `joint-${i + 1}`, type: 'revolute', parent: CHAIN[i], child, origin: [jx[i], 0, 0], axis: [0, 0, 1], limits: [-turn[i] + 2, turn[i] - 2], status: 'designed' }));
const PETG = { material: 'PETG', color: '#222425' }, TPU = { material: 'TPU for AMS', color: '#C12E1F' };
// Gills of the first versions were exported flat for printing. This puts them into the head.
const lean = Math.PI / 6, inHead = [Math.sin(lean), 0, Math.cos(lean), 0, 0, 1, 0, 0, Math.cos(lean), 0, -Math.sin(lean), 0, 18.2, 0, 0, 1];
function axolotl(id, { dir, extra = [], body = dir, ...fields }) {
  const parts = [...CHAIN.map((name, i) => ({ name, path: join(body, `${name}.stl`), ...PETG, explode: [0, 0, 0], at: i })), ...extra].map(({ path, at, ...p }) => ({ id: p.name, transform: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1], explode: [0, 0, 0], ...p, path }));
  for (const [name, path] of Object.entries(fields.swap ?? {})) parts.find(p => p.name === name).path = path;
  delete fields.swap;
  const attached = extra.map(p => ({ id: `${p.name}-seat`, type: 'fixed', parent: p.on ?? 'head', child: p.name, status: 'designed' }));
  s.put('versions', { id: `axolotl/${id}`, design: 'axolotl', engine: 'signed distance fields in numpy, manifold3d', status: 'superseded', ...fields,
    assembly: { units: 'mm', parts: parts.map(({ path, on, ...p }) => ({ ...p, file: `${p.name}.stl` })), joints: [...joints, ...attached] }, provenance: { limits: 'designed range; not measured on a print' } });
  for (const p of parts) attach(`axolotl/${id}`, 'mesh', p.path, { name: `${p.name}.stl` });
}
const v1 = join(old, 'v1/out/parts'), v2 = join(old, 'out/parts'), faces = join(old, 'out/faces-v3/parts');
const oldRed = (dir, pupils) => [{ name: 'face-red', path: join(dir, 'face-red.stl'), ...TPU, explode: [0, 0, -30] }, { name: 'gills-red', path: join(dir, 'gills-red.stl'), ...TPU, transform: inHead, explode: [-15, 0, 40] }, ...(pupils ? [{ name: 'pupils-black', path: join(dir, 'pupils-black.stl'), ...PETG, explode: [0, 0, -55] }] : [])];
axolotl('v1', { label: 'First version', dir: v1, extra: oldRed(v1), created_at: '2026-12-29T12:00:00+02:00', rationale: 'Printed ball joints broke on the toy we had. Thick captured links, and red parts that snap in, so that no layer changes color.', changes: 'First shape: plain red eyes, flat head, low tail fin.' });
axolotl('v2', { label: 'Rounder face', parent: 'axolotl/v1', dir: v2, extra: oldRed(v2, true), created_at: '2026-12-29T16:00:00+02:00', rationale: 'The first face was not cute enough.', changes: 'Higher forehead, black pupils in red rims, fuller tail fin. Same joints.' });
const WORDS = { E: "Yarden: 'E is best so far'" };
for (const f of 'ABCDE') {
  const has = n => existsSync(join(faces, `${f}-${n}.stl`));
  axolotl(`face-${f.toLowerCase()}`, { label: `Face ${f}`, parent: 'axolotl/v2', status: f === 'E' ? 'candidate' : 'rejected', dir: v2, swap: { head: join(faces, `${f}-head.stl`), 'body-1': join(faces, 'arms-1.stl'), 'body-3': join(faces, 'arms-3.stl') }, created_at: `2026-12-30T12:0${'ABCDE'.indexOf(f)}:00+02:00`,
    extra: [['eyes', TPU, [0, 0, -30]], ['gills', TPU, [-15, 0, 40]], ['cores', PETG, [-30, 0, 60]]].filter(([n]) => has(n)).map(([n, m, explode]) => ({ name: n, path: join(faces, `${f}-${n}.stl`), ...m, explode }))
      .concat([1, 3].map(n => ({ name: `hands-${n}`, path: join(faces, `hands-${n}.stl`), ...TPU, on: `body-${n}`, explode: [0, 0, -25] }))),
    rationale: "Yarden: the original is much cuter, make five face variants.", changes: `One of five faces on the same joints. ${WORDS[f] ?? ''}`.trim() });
  attach(`axolotl/face-${f.toLowerCase()}`, 'render', join(old, `out/pictures/faces-v3/${f}.png`));
}
const petals = (f, veins) => ({ dir: join(petal, `out/petal/${f}`), engine: 'signed distance fields in numpy, manifold3d', extra: [{ name: 'face', ...TPU, explode: [0, 0, -30] }, { name: 'gills', ...TPU, explode: [-15, 0, 40] }, ...(veins ? [{ name: 'veins', ...PETG, on: 'gills', explode: [15, 0, 55] }] : []), { name: 'hands-1', ...TPU, on: 'body-1', explode: [0, 0, -25] }, { name: 'hands-3', ...TPU, on: 'body-3', explode: [0, 0, -25] }].map(p => ({ ...p, path: join(petal, `out/petal/${f}/${p.name}.stl`) })) });
axolotl('mochi-f', { label: 'F · Mochi', parent: 'axolotl/face-e', status: 'candidate', ...petals('F'), created_at: '2026-12-30T20:00:00+02:00', rationale: 'Make face E cuter.', changes: 'Closed smiling eyes in one red stamp, one-piece gill plate, separate paws.' });
axolotl('poppy-g', { label: 'G · Poppy', parent: 'axolotl/mochi-f', status: 'chosen', ...petals('G', true), created_at: '2026-12-30T22:00:00+02:00', rationale: "Yarden: 'G. Prepare to print'", changes: 'Laughing face, wavy red gills with black veins that snap in.' });
for (const [id, f] of [['mochi-f', 'F'], ['poppy-g', 'G']]) {
  for (const view of ['front', 'three', 'whole']) attach(`axolotl/${id}`, 'render', join(petal, `out/pictures/petal/${f}-${view}.png`));
  attach(`axolotl/${id}`, 'report', join(petal, `out/petal/check-${f}.json`));
}
for (const f of ['petal.py', 'petal_plates.py', 'petal_check.py', 'model.py', 'base.py', 'joints.py', 'POPPY.md', 'one_plate.py', 'one_plate.mjs', 'slice.mjs']) attach('axolotl/poppy-g', 'source', join(petal, f));
for (const f of ['plate-black', 'plate-red', 'assembly', 'one-plate', 'poppy']) attach('axolotl/poppy-g', 'render', join(petal, `out/poppy/pictures/${f}.png`));
for (const f of ['model.py', 'variants.py', 'joints.py', 'README.md']) attach('axolotl/v2', 'source', join(old, f));
attach('axolotl/v2', 'video', join(old, 'out/pictures/axolotl-film.mp4'));
const slice = (path, version, label, strategy) => { if (!existsSync(path)) return missing.push(path); const r = addSlice(s, path, { version, label }); return s.put('slices', { id: r.id, strategy }); };
slice(join(old, 'out/slices/together/together.gcode.3mf'), 'axolotl/v2', 'Everything at once, colors within layers', { note: 'comparison only', colors: 'within layers' });
slice(join(old, 'out/slices/in-place-low/in-place-low.gcode.3mf'), 'axolotl/v2', 'Red printed in place, low', { note: 'comparison only', colors: 'within low layers' });
slice(join(old, 'out/slices/black/black.gcode.3mf'), 'axolotl/v2', 'Black plate', { colors: 'by part' });
slice(join(old, 'out/slices/red/red.gcode.3mf'), 'axolotl/v2', 'Red plate', { colors: 'by part' });
for (const c of ['black', 'red']) { slice(join(petal, `out/mochi/${c}/${c}.gcode.3mf`), 'axolotl/mochi-f', `${c} plate`, { colors: 'by part' }); slice(join(petal, `out/poppy/slices/${c}/${c}.gcode.3mf`), 'axolotl/poppy-g', `${c} plate`, { colors: 'by part' }); }
const poppy = slice(join(petal, 'out/poppy/one-plate/slices-send/poppy-one-plate/poppy-one-plate.gcode.3mf'), 'axolotl/poppy-g', 'One plate, red first', { colors: 'by part, one change', why: "Yarden: 'one plate red then black'" });

// --- Keyboard stand
s.put('designs', { id: 'defy-stand', title: 'Dygma Defy stand', brief: 'A strong tented stand for a split keyboard. Office desk first, coffee shop with a laptop second. The halves must keep a set distance and angle.', rights: "Yarden: 'I confirm defy is my own'. Starting reference: printables 1464768. Keyboard dimensions from Dygma's published information." });
function stand(id, folder, fields) {
  s.put('versions', { id: `defy-stand/${id}`, design: 'defy-stand', engine: 'Shapely outlines, Blender booleans', status: 'superseded', ...fields });
  if (!existsSync(folder)) return missing.push(folder);
  const parts = readdirSync(folder).filter(f => f.endsWith('.stl')).map(file => {
    const name = file.replace(/\.stl$/, ''), side = /-L$/.test(name) ? -1 : /-R$/.test(name) ? 1 : 0;
    const context = /^(defy|keys|palm|trackpad|laptop)/.test(name), metal = /^(screw|bolt)/.test(name), foot = /^foot/.test(name);
    const z = /^(defy|keys|palm)/.test(name) ? 90 : /^stud/.test(name) ? 60 : /^stand|^frame|^saddle/.test(name) ? 35 : metal || foot ? -25 : 0;
    s.attach(`defy-stand/${id}`, 'mesh', join(folder, file));
    return { id: name, name, file, material: context ? 'existing device' : metal ? 'steel' : foot ? 'rubber' : 'PETG', color: context ? '#5b6068' : metal ? '#b8bcc4' : foot ? '#111111' : '#222425', context, transform: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1], explode: [side * 40, 0, z] };
  });
  s.put('versions', { id: `defy-stand/${id}`, assembly: { units: 'mm', parts, joints: [] } });
}
stand('rails', join(defy, 'out/assembly'), { label: 'Frames on rails', created_at: '2026-12-28T09:07:00+02:00', rationale: 'A modular stand: 20 or 25 degrees, set distance and angle.', changes: 'Frames, saddles, rail bars, pads and pins.' });
stand('raised', join(defy, 'out/raised/assembly'), { label: 'Raised for the laptop', parent: 'defy-stand/rails', created_at: '2026-12-28T01:38:00+02:00', rationale: 'Raise the laptop screen and fold into a 32 l backpack.', changes: 'Adds a laptop riser to the rails.' });
stand('simple-20', join(defy, 'out/simple/assembly'), { label: 'Few parts, 20°', parent: 'defy-stand/rails', created_at: '2026-12-28T17:40:00+02:00', rationale: "Yarden: 'Too many moving parts… Can we simplify while keeping it as strong or stronger?'", changes: 'One solid stand per half and two locking boards.' });
stand('simple-25', join(defy, 'out/simple25/desk/assembly'), { label: 'Few parts, 25°, trackpad shelf', parent: 'defy-stand/simple-20', status: 'chosen', created_at: '2026-12-28T18:13:00+02:00', rationale: 'Yarden chose 25° and a trackpad in front of the right half.', changes: 'Fewer plates, one screw type, paired studs, trackpad shelf.' });
for (const f of ['simple.py', 'model.py', 'plates.py', 'plate_one.py', 'plate_two.py', 'plate_three.py', 'stiff.py', 'check.py', 'slice.mjs']) attach('defy-stand/simple-25', 'source', join(defy, f));
attach('defy-stand/simple-25', 'video', join(defy, 'out/defy-stand-v7.mp4')); attach('defy-stand/rails', 'video', join(defy, 'out/defy-stand-v6.mp4'));
const plate = (path, label) => slice(join(defy, 'out', path), 'defy-stand/simple-25', label, { colors: 'one' });
const shelf = plate('sliced-one-3/defy-stand-shelf-print.gcode.3mf', 'Right stand, trackpad shelf, studs'), left = plate('sliced-two-min/defy-stand-left-print.gcode.3mf', 'Left board and left stand'), right = plate('sliced-three-min/defy-board-right-print.gcode.3mf', 'Right board');

// --- Prints watched from this PC
const watched = 'seen on the Bambu Studio device page';
function job(id, sl, fields) {
  s.put('jobs', { id, printer: 'Bambu Lab P2S', status: 'finished', slice: sl?.id, version: sl?.version, estimated_s: sl?.seconds, grams: sl?.grams, layers: sl?.layers, layer: sl?.layers, percent: 100, filaments: sl?.filaments, ...fields,
    provenance: { status: watched, grams: 'slicer estimate', estimated_s: 'slicer estimate', ...fields.provenance } });
}
const ev = (j, at, kind, severity, message, code) => s.event({ job: j, at, kind, severity, message, code, source: 'thread notes', key: `backfill:${j}:${kind}:${at}` });
job('job-2026-12-28-defy-right-stand', shelf, { title: 'Defy stand: right stand and trackpad shelf', started_at: '2026-12-28T20:18:00+02:00', ended_at: '2026-12-29T09:00:00+02:00', outcome: "Yarden: 'it came out good'", provenance: { started_at: `${watched}, within about 5 minutes`, ended_at: `${watched}, within about 10 minutes`, paused_s: 'no pause seen; two watching gaps' } });
job('job-2026-12-29-defy-left', left, { title: 'Defy stand: left board and left stand', started_at: null, ended_at: '2026-12-30T10:24:00+02:00', outcome: 'Usable. All layers above about 16 mm on the stand are shifted by about 1 to 2 mm. The board is fine.', story: 'Carl paused itself at layer 65 for suspected loose plastic. Yarden looked, saw no fault and resumed hours later. The shift is at the height of the pause. The cause is not proven.', meta: { evening: '2026-12-29' }, provenance: { started_at: 'not recorded; the evening of 29 December', ended_at: `${watched}, within about 2 minutes`, paused_s: 'about 4 h 35 min: noticed later, exact start not recorded' } });
ev('job-2026-12-29-defy-left', '2026-12-30T04:00:00+02:00', 'pause', 'warning', 'Carl paused at layer 65 of 267, 74%. Its camera suspected spaghetti. The time is approximate.');
ev('job-2026-12-29-defy-left', '2026-12-30T08:38:00+02:00', 'resume', 'info', 'Yarden had checked the print and resumed. The time is when we saw it running.');
ev('job-2026-12-29-defy-left', '2026-12-30T10:41:00+02:00', 'defect', 'warning', 'Photos show a layer shift of about 1 to 2 mm, about 16 mm up the left stand.');
ev('job-2026-12-29-defy-left', '2026-12-30T11:00:00+02:00', 'fit', 'info', "Yarden: the pegs fit, it does not wobble, the load test was 'perfect'.");
job('job-2026-12-30-defy-board-right', right, { title: 'Defy stand: right board', started_at: '2026-12-30T11:05:00+02:00', ended_at: '2026-12-30T14:10:00+02:00', outcome: 'Finished without warnings.', provenance: { started_at: `${watched}, within about 10 minutes`, ended_at: 'seen finished; it may have ended some minutes earlier', paused_s: 'no pause seen; two watching gaps' } });
job('job-2026-12-31-poppy', poppy, { title: 'Axolotl G · Poppy', started_at: '2026-12-31T14:00:00+02:00', ended_at: '2026-12-31T16:18:00+02:00', actual_s: 8280, paused_s: 0, outcome: 'Finished. Not inspected or assembled yet.', provenance: { started_at: `${watched}, to the minute`, ended_at: `${watched}, to the minute`, actual_s: 'calculated from both times', paused_s: 'no pause seen, looked every minute' } });
ev('job-2026-12-31-poppy', '2026-12-31T14:39:00+02:00', 'filament', 'info', 'Red TPU finished. Bed warmed from 35 to 75 °C, then black PETG.');
ev('job-2026-12-31-poppy', '2026-12-31T16:18:00+02:00', 'finish', 'info', 'Studio showed Finished, 186 of 186 layers.');

// --- Spools, as Studio showed them
for (const [id, slot, brand, material, color, hex] of [['a1-black-petg', 'A1', 'eSUN', 'PETG+HS', 'Black', '#222425'], ['a2-blue-pla', 'A2', 'Bambu Lab', 'PLA', 'Blue', '#0A2989'], ['a3-red-tpu', 'A3', 'Bambu Lab', 'TPU for AMS', 'Red', '#C12E1F']])
  s.put('spools', { id, slot, brand, material, color, hex, remaining_g: null, provenance: { slot: 'studio, 31 December 2026', remaining_g: 'never weighed' } });

const count = t => s.db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n;
console.log(JSON.stringify({ home: s.home, designs: count('designs'), versions: count('versions'), slices: count('slices'), jobs: count('jobs'), events: count('events'), files: count('files'), missing }, null, 2));
s.close();
