// This is a separate, manual export. A normal site build never opens the workshop vault.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';
import assert from 'node:assert/strict';
import { decodePart } from '../site/geometry/codec.js';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const read = (name) => JSON.parse(readFileSync('data/' + name + '.json'));
const all = [...read('cases'), ...read('studies'), ...read('published-models')];
// Pass IDs to export only those models. A split family must be exported as a whole.
const only = process.argv.slice(2);
for (const id of only) assert(all.some((m) => m.id === id), 'Unknown model ' + id);
const models = all.filter((m) => !only.length || only.includes(m.id));
for (const m of models)
  assert(all.every((x) => x.source !== m.source || models.includes(x)), 'Export the whole ' + m.source + ' family');
const root = '.local/preview-proofs';
mkdirSync(root, { recursive: true });
const manifest = {};
const bytes = (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

// Weld only bit-identical positions, never nearby points on a thin wall.
function load(model) {
  const { id, mm } = model;
  assert.match(id, /^[a-z0-9-]+$/);
  const text = readFileSync('.local/Studio/models/' + id + '.js', 'utf8').trim();
  const prefix = 'window.workshopMesh("' + id + '","';
  assert(text.startsWith(prefix) && text.endsWith('");'));
  const raw = gunzipSync(Buffer.from(text.slice(prefix.length, -3), 'base64'));
  const count = raw.readUInt32LE(),
    faces = raw.readUInt32LE(4);
  const end = 8 + count * 12 + faces * 12;
  assert.equal(raw.length, end + (model.areas?.length || 0) * 4);
  const counts = model.areas?.map((_, i) => raw.readUInt32LE(end + i * 4));
  if (counts) assert(counts.every(Boolean) && counts.reduce((a, b) => a + b) === faces, id);
  const input = new Float32Array(raw.buffer, raw.byteOffset + 8, count * 3);
  const triangles = new Uint32Array(raw.buffer, raw.byteOffset + 8 + count * 12, faces * 3);
  const unique = new Map(),
    remap = new Uint32Array(count),
    positions = [];
  const extents = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    const key = raw.toString('base64', 8 + 12 * i, 20 + 12 * i);
    if (!unique.has(key)) {
      unique.set(key, unique.size);
      for (let k = 0; k < 3; k++) {
        const value = input[3 * i + k];
        extents[k] = Math.max(extents[k], Math.abs(value) * 2);
        positions.push(value);
      }
    }
    remap[i] = unique.get(key);
  }
  assert(
    extents.every((v, i) => Math.abs(v - mm[i]) < 0.011),
    id,
  );
  const indices = triangles.map((j) => {
    assert(j < count);
    return remap[j];
  });
  return { id, unique, positions: new Float32Array(positions), indices, counts };
}

// Preserve winding while allowing cyclic permutations. Only faces present in every
// variant can go into the common part. Integer keys must fit the JS safe range.
function shared(group) {
  const master = group[0].unique;
  const radix = master.size;
  assert(Number.isSafeInteger(radix ** 3));
  const code = (a, b, c) => (a * radix + b) * radix + c;
  let common;
  for (const g of group) {
    const ids = new Int32Array(g.unique.size);
    for (const [key, i] of g.unique) ids[i] = master.get(key) ?? -1;
    const ix = g.indices;
    g.keys = new Float64Array(ix.length / 3);
    for (let i = 0; i < ix.length; i += 3) {
      const a = ids[ix[i]],
        b = ids[ix[i + 1]],
        c = ids[ix[i + 2]],
        min = Math.min(a, b, c);
      g.keys[i / 3] = min < 0 ? -1 : min === a ? code(a, b, c) : min === b ? code(b, c, a) : code(c, a, b);
    }
    const present = new Set(g.keys);
    if (!common) common = present;
    else for (const key of common) if (!present.has(key)) common.delete(key);
  }
  return common;
}

const MAX_TRIANGLES = 120000;
function save(id, positions, ix, diameter, reduce) {
  let indices = ix;
  if (reduce) {
    // Absolute error in mm. Lock the seams where each design meets the shared part.
    const simplify = (target, error) =>
      MeshoptSimplifier.simplify(ix, positions, 3, 3 * Math.floor(target), error, ['ErrorAbsolute', 'LockBorder'])[0];
    indices = simplify((ix.length / 3) * 0.15, 0.04);
    // A dense model gets a looser target, so a phone can still load and turn it.
    if (indices.length / 3 > MAX_TRIANGLES) indices = simplify(MAX_TRIANGLES, 0.15);
  }
  assert(indices.length > 0, id);
  const [map, count] = MeshoptEncoder.reorderMesh(indices, true, true);
  const points = new Float32Array(count * 3);
  for (let i = 0; i < map.length; i++)
    if (map[i] !== 0xffffffff) {
      for (let k = 0; k < 3; k++) points[map[i] * 3 + k] = positions[i * 3 + k] / diameter;
    }
  const v = MeshoptEncoder.encodeVertexBuffer(bytes(points), count, 12);
  const f = MeshoptEncoder.encodeIndexBuffer(bytes(indices), indices.length, 4);
  const header = Buffer.alloc(16);
  header.write('PLV1');
  header.writeUInt32LE(count, 4);
  header.writeUInt32LE(indices.length, 8);
  header.writeUInt32LE(v.length, 12);
  const raw = Buffer.concat([header, v, f]);
  const part = decodePart(raw, MeshoptDecoder);
  assert.deepEqual(part.positions, points);
  for (let i = 0; i < indices.length; i += 3) {
    const k = [0, 1, 2].find((n) => part.indices[i + n] === indices[i]);
    assert(k !== undefined && [1, 2].every((n) => part.indices[i + ((k + n) % 3)] === indices[i + n]), id);
  }
  const data = gzipSync(raw, { level: 9 });
  manifest[id] = createHash('sha256').update(data).digest('hex');
  writeFileSync(root + '/' + id + '.bin', data);
  console.log(id, ix.length / 3, '->', indices.length / 3, 'triangles', data.length, 'bytes');
}

for (const [source, items] of Object.entries(Object.groupBy(models, (m) => m.source))) {
  // Split only a whole family with a common local coordinate system.
  if (items.length < 2 || !items.every((m) => m.mm.join() === items[0].mm.join())) {
    for (const m of items) {
      const g = load(m);
      const diameter = Math.hypot(...m.mm);
      if (!g.counts) save(m.id, g.positions, g.indices, diameter, true);
      else {
        // Simplify each color separately, preserving the one center and scale of the assembly.
        let start = 0;
        for (const [i, count] of g.counts.entries()) {
          const end = start + count * 3;
          save(m.id + '-' + (i + 1), g.positions, g.indices.subarray(start, end), diameter, true);
          start = end;
        }
      }
    }
    continue;
  }
  const group = items.map(load);
  const common = shared(group),
    diameter = Math.hypot(...items[0].mm);
  const split = common.size > 1000 && group.every((g) => g.keys.length > common.size);
  for (const g of group) {
    if (!split) {
      save(g.id, g.positions, g.indices, diameter, true);
      continue;
    }
    const base = [],
      detail = [];
    for (let i = 0; i < g.keys.length; i++) {
      const target = common.has(g.keys[i]) ? base : detail;
      target.push(g.indices[i * 3], g.indices[i * 3 + 1], g.indices[i * 3 + 2]);
    }
    assert.equal(base.length, common.size * 3);
    if (g === group[0]) save('shell-' + source, g.positions, new Uint32Array(base), diameter, true);
    save(g.id, g.positions, new Uint32Array(detail), diameter, false);
  }
}
writeFileSync(root + '/previews.json', JSON.stringify(manifest, null, 2) + '\n');
