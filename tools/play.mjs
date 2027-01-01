// Make the play data of a model: which pieces move together, their joints and simple solid shapes for contact.
//   node tools/play.mjs <id> [...]      also  --all,  --look (list the pieces, write nothing)
//   and  --suggest (find out if the model moves and write its notes)
// Reads only the public shape in media/previews and the optional notes in data/play/<id>.json. See docs/play.md.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { decodePart } from '../site/geometry/codec.js';
import { piecesOf, splitPieces, turn, mul, about } from '../site/geometry/play/pieces.js';
import { playModels, shapeKeys, notesOf, stampOf } from './play-data.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const run = promisify(execFile);
const args = process.argv.slice(2),
  look = args.includes('--look'),
  suggest = args.includes('--suggest');
const { models, previews } = playModels();
const ids = args.includes('--all') ? models.map((m) => m.id) : args.filter((a) => !a.startsWith('--'));
if (!ids.length) throw Error('Name a model, or --all');
await MeshoptDecoder.ready;
mkdirSync('.local/play', { recursive: true });
mkdirSync('media/play', { recursive: true });
const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const round = (v, n = 4) => +v.toFixed(n);

async function make(id) {
  const model = models.find((m) => m.id === id);
  if (!model) throw Error('Unknown model ' + id);
  const notes = notesOf(id),
    keys = shapeKeys(model, previews);
  const diameter = Math.hypot(...model.mm);
  let q = { x: 0, y: 0, z: 0, w: 1 };
  for (const [axis, deg] of notes.undo || []) q = mul(about(AXES[axis], (deg * Math.PI) / 180), q);
  const files = keys.map((key) => {
    const part = decodePart(gunzipSync(readFileSync(`media/previews/${key}.bin`)), MeshoptDecoder);
    return { ...part, ...piecesOf(part.indices, part.positions.length / 3) };
  });
  const bounds = () => {
    const lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9];
    for (const f of files)
      for (let i = 0; i < f.positions.length; i += 3)
        turn(q, [f.positions[i], f.positions[i + 1], f.positions[i + 2]]).forEach((v, k) => {
          lo[k] = Math.min(lo[k], v * diameter);
          hi[k] = Math.max(hi[k], v * diameter);
        });
    return [lo, hi];
  };
  let [lo, hi] = bounds();
  // The things to lay a model on expect its long side along x.
  if (!notes.undo && hi[1] - lo[1] > (hi[0] - lo[0]) * 1.3) {
    q = mul(about(AXES.z, -Math.PI / 2), q);
    [lo, hi] = bounds();
  }
  const shift = [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]];
  const splits = (notes.split || []).map((s) => ({ piece: s.piece, axis: 'xyz'.indexOf(s.axis), at: s.at }));
  if (splits.length && files.length > 1) throw Error('A split needs a model of one color');
  for (const file of files)
    Object.assign(file, splitPieces(file, file.indices, splits, (i) => turn(q, [0, 1, 2].map((k) => file.positions[i * 3 + k] * diameter)).map((x, k) => x + shift[k])));
  // One buffer for Python: corners in mm in the play frame, triangles, piece numbers.
  let points = 0,
    pieces = 0;
  const v = [],
    f = [],
    p = [];
  for (const file of files) {
    for (let i = 0; i < file.positions.length; i += 3)
      v.push(...turn(q, [0, 1, 2].map((k) => file.positions[i + k] * diameter)).map((x, k) => x + shift[k]));
    for (const i of file.indices) f.push(i + points);
    for (const i of file.piece) p.push(i + pieces);
    points += file.positions.length / 3;
    pieces += file.count;
  }
  const work = `.local/play/${id}${look || suggest ? '-look' : ''}`;
  writeFileSync(work + '.bin', Buffer.concat([new Float32Array(v), new Uint32Array(f), new Int32Array(p)].map((a) => Buffer.from(a.buffer))));
  writeFileSync(work + '.json', JSON.stringify({ points, faces: p.length, pieces, notes, look, suggest }));
  const { stdout } = await run('uv', ['run', 'tools/play-solids.py', work], { maxBuffer: 1e9 });
  if (look) return console.log(id + '\n' + stdout);
  if (suggest) {
    const found = JSON.parse(stdout),
      file = `data/play/${id}.json`;
    if (!found.notes) return console.log(id, 'is one solid piece. It needs no notes.');
    const text = JSON.stringify({ ...(notes.undo && { undo: notes.undo }), ...found.notes });
    if (Object.keys(notes).some((k) => k !== 'undo')) return console.log(id, `has notes already. From its shape alone: ${text}`);
    writeFileSync(file, text + '\n');
    console.log(id, `${found.parts} parts that can move. Wrote ${file}: ${text}\n  Now: node tools/play.mjs ${id} && node tools/play-check.mjs ${id}. Then look at it on the page.`);
    return;
  }
  const solid = JSON.parse(readFileSync(work + '-out.json'));
  const known = notes.grams || model.estimate?.grams;
  const volume = solid.parts.reduce((s, x) => s + x.volume, 0);
  // Most prints are walls with a light filling. 0.75 g for each cm3 is what our sliced parts come to.
  const grams = known || volume * 0.75;
  let start = 0;
  const data = {
    v: 1,
    stamp: stampOf(model, previews),
    shapes: keys.map((k) => previews[k]),
    scale: round(diameter / 10, 6),
    pose: { q: [q.x, q.y, q.z, q.w].map((x) => round(x, 6)), t: shift.map((x) => round(x / 10)) },
    size: hi.map((x, k) => round((x - lo[k]) / 10, 2)),
    grams: round(grams, 1),
    volume: round(volume, 1),
    weighed: known ? 'slice' : 'volume',
    ...(notes.opener && { opener: Object.fromEntries(Object.entries(notes.opener).map(([k, at]) => [k, at.map((x) => x / 10)])) }),
    ...(notes.thickness && { thickness: notes.thickness }),
    ...(notes.crack && { crack: notes.crack }),
    ...(notes.crease && { crease: notes.crease }),
    ...(notes.breaks && { breaks: notes.breaks }),
    ...(splits.length && { split: splits.map((s) => ({ ...s, at: s.at / 10 })) }),
    ...(solid.ghost && { ghost: true }),
    ...(solid.parts.length > 1 && {
      pieces: files.map((x) => {
        const list = solid.label.slice(start, start + x.count);
        start += x.count;
        return list;
      }),
    }),
    parts: solid.parts.map((x) => ({
      name: x.name,
      at: x.at.map((c) => round(c / 10)),
      ...(x.heading && { heading: round(x.heading, 2) }),
      grams: round((grams * x.volume) / volume, 3),
      hulls: x.hulls,
      ...(x.hulls.length > 1 && { cuts: x.cuts, seams: x.seams }),
    })),
    joints: solid.joints.map((j) => ({ ...j, at: j.at.map((c) => round(c / 10)) })),
  };
  const text = JSON.stringify(data) + '\n';
  writeFileSync(`media/play/${id}.json`, text);
  console.log(id, `${data.parts.length} parts, ${data.joints.length} joints, ${data.parts.reduce((s, x) => s + x.hulls.length, 0)} solids, ${data.grams} g, ${(text.length / 1024).toFixed(0)} KB`);
}
// A family with one shared shell differs only in shallow relief, so its first member does the work for all.
const done = new Map(),
  todo = [],
  copies = [];
for (const id of ids) {
  const model = models.find((m) => m.id === id);
  const family = model && Object.hasOwn(previews, 'shell-' + model.source) && !existsSync(`data/play/${id}.json`) && model.source;
  if (look || suggest || !family || !done.has(family)) {
    todo.push(id);
    if (family) done.set(family, id);
  } else copies.push([id, model, done.get(family)]);
}
await Promise.all(
  [1, 2, 3, 4].map(async () => {
    while (todo.length) await make(todo.shift());
  }),
);
for (const [id, model, first] of copies) {
  const data = JSON.parse(readFileSync(`media/play/${first}.json`));
  Object.assign(data, { stamp: stampOf(model, previews), shapes: shapeKeys(model, previews).map((k) => previews[k]) });
  const scale = (model.estimate?.grams || data.grams) / data.grams;
  data.grams = round(data.grams * scale, 1);
  for (const x of data.parts) x.grams = round(x.grams * scale, 3);
  writeFileSync(`media/play/${id}.json`, JSON.stringify(data) + '\n');
  console.log(id, 'solids of', first);
}
