// STL or GLB to one compact file for the bench. Positions stay exact 32-bit floats, so a measurement on
// screen is a measurement of the stored mesh. Problems of the mesh are counted and never repaired.
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

export const PACK = 3; // change it when the format or the counting changes; old cache files are then ignored
const COS_CREASE = Math.cos((32 * Math.PI) / 180);

export function readMesh(bytes, name = '') {
  if (bytes.length >= 4 && bytes.readUInt32LE(0) === 0x46546c67) return readGlb(bytes);
  if (/\.gl(b|tf)$/i.test(name)) throw Error('This is not a GLB file.');
  return readStl(bytes);
}
function readStl(b) {
  const count = b.length >= 84 ? b.readUInt32LE(80) : 0;
  if (b.length >= 84 && 84 + count * 50 === b.length) return binary(b, count, []);
  const head = b.subarray(0, 4096).toString('latin1');
  if (/^\s*solid\b/i.test(head) && /\bfacet\b/i.test(head)) {
    const out = [];
    const text = b.toString('latin1');
    for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) out.push(+m[1], +m[2], +m[3]);
    const notes = [];
    if (!/endsolid/i.test(text.slice(-400))) notes.push('The file ends early. Triangles are missing.');
    return { soup: Float32Array.from(out.slice(0, out.length - (out.length % 9))), notes };
  }
  if (b.length < 134) throw Error('The file holds no triangle.');
  const whole = Math.floor((b.length - 84) / 50);
  if (whole > count) return binary(b, count, [`${b.length - 84 - count * 50} bytes follow the last triangle.`]);
  return binary(b, whole, [`The file names ${count} triangles and holds ${whole}. It ends early.`]);
}
function binary(b, count, notes) {
  if (!count) throw Error('The file holds no triangle.');
  const soup = new Float32Array(count * 9), view = new DataView(b.buffer, b.byteOffset, b.length);
  for (let i = 0, o = 0; i < count; i++) for (let k = 0, at = 96 + i * 50; k < 9; k++, at += 4) soup[o++] = view.getFloat32(at, true);
  return { soup, notes };
}
// Only what modelling tools write: triangle primitives, plain buffers, node transforms. glTF is metres and Y up;
// our own exports are millimetres and Z up, so the numbers are read as they stand and the page says so.
function readGlb(b) {
  let json, bin;
  for (let at = 12; at + 8 <= b.length; ) {
    const size = b.readUInt32LE(at), type = b.readUInt32LE(at + 4), body = b.subarray(at + 8, at + 8 + size);
    if (body.length < size) throw Error('The GLB file ends early.');
    if (type === 0x4e4f534a) json = JSON.parse(body.toString('utf8'));
    if (type === 0x004e4942) bin = body;
    at += 8 + size;
  }
  if (!json || !bin) throw Error('The GLB file has no geometry inside.');
  if (json.extensionsRequired?.length) throw Error(`The GLB file needs ${json.extensionsRequired.join(', ')}. Export it without compression.`);
  const sizes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const read = (index, width) => {
    const a = json.accessors[index], v = json.bufferViews[a.bufferView], s = sizes[a.componentType], step = v.byteStride ?? s * width;
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Float64Array(a.count * width);
    const get = { 5121: o => bin.readUInt8(o), 5123: o => bin.readUInt16LE(o), 5125: o => bin.readUInt32LE(o), 5126: o => bin.readFloatLE(o) }[a.componentType];
    if (!get) throw Error('The GLB file stores positions in a form that this reader does not know.');
    for (let i = 0; i < a.count; i++) for (let k = 0; k < width; k++) out[i * width + k] = get(start + i * step + k * s);
    return out;
  };
  const parts = [];
  const visit = (index, parent) => {
    const n = json.nodes[index], m = multiply(parent, n.matrix ?? compose(n));
    for (const p of n.mesh === undefined ? [] : json.meshes[n.mesh].primitives) {
      if ((p.mode ?? 4) !== 4) continue;
      const pos = read(p.attributes.POSITION, 3), idx = p.indices === undefined ? null : read(p.indices, 1);
      const count = idx ? idx.length : pos.length / 3, out = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const v = (idx ? idx[i] : i) * 3, x = pos[v], y = pos[v + 1], z = pos[v + 2];
        for (let k = 0; k < 3; k++) out[i * 3 + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k];
      }
      parts.push(out);
    }
    for (const c of n.children ?? []) visit(c, m);
  };
  const scene = json.scenes?.[json.scene ?? 0]?.nodes ?? json.nodes.map((_, i) => i);
  for (const n of scene) visit(n, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const soup = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (soup.set(p, at), at + p.length), 0);
  if (!soup.length) throw Error('The GLB file holds no triangle.');
  return { soup, notes: [] };
}
const multiply = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
function compose({ translation: t = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1] }) {
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
const powerOfTwo = n => 2 ** Math.ceil(Math.log2(Math.max(16, n)));

// Equal positions become one vertex. Nothing is moved or merged by distance.
function weld(soup) {
  const total = soup.length / 3, size = powerOfTwo(total * 1.5), table = new Int32Array(size).fill(-1);
  for (let i = 0; i < soup.length; i++) if (soup[i] === 0) soup[i] = 0; // -0 is 0
  const bits = new Uint32Array(soup.buffer, soup.byteOffset, soup.length), ids = new Uint32Array(total), pos = new Float32Array(soup.length);
  let count = 0;
  for (let i = 0; i < total; i++) {
    const a = bits[i * 3], b = bits[i * 3 + 1], c = bits[i * 3 + 2];
    let h = Math.imul(a ^ Math.imul(b, 0x9e3779b1) ^ Math.imul(c, 0x85ebca6b), 0xc2b2ae35);
    h = (h ^ (h >>> 15)) & (size - 1);
    for (; ; h = (h + 1) & (size - 1)) {
      const v = table[h];
      if (v < 0) { table[h] = count; pos.set(soup.subarray(i * 3, i * 3 + 3), count * 3); ids[i] = count++; break; }
      if (pos[v * 3] === soup[i * 3] && pos[v * 3 + 1] === soup[i * 3 + 1] && pos[v * 3 + 2] === soup[i * 3 + 2]) { ids[i] = v; break; }
    }
  }
  return { ids, pos: pos.slice(0, count * 3), count };
}
function topology(tri, pos, count) {
  const n = tri.length, size = powerOfTwo(n * 0.9), slot = new Int32Array(size).fill(-1);
  const lo = new Uint32Array(n), hi = new Uint32Array(n), forward = new Uint16Array(n), backward = new Uint16Array(n);
  const up = Uint32Array.from({ length: count }, (_, i) => i), root = v => { while (up[v] !== v) v = up[v] = up[up[v]]; return v; };
  let edges = 0;
  for (let i = 0; i < n; i++) {
    const a = tri[i], b = tri[i % 3 === 2 ? i - 2 : i + 1], l = Math.min(a, b), g = Math.max(a, b);
    up[root(a)] = root(b);
    let h = Math.imul(l ^ Math.imul(g, 0x9e3779b1), 0x85ebca6b);
    h = (h ^ (h >>> 14)) & (size - 1);
    for (; ; h = (h + 1) & (size - 1)) {
      const e = slot[h];
      if (e < 0) { slot[h] = edges; lo[edges] = l; hi[edges] = g; a === l ? (forward[edges] = 1) : (backward[edges] = 1); edges++; break; }
      if (lo[e] === l && hi[e] === g) { a === l ? forward[e]++ : backward[e]++; break; }
    }
  }
  let open = 0, crowded = 0, flipped = 0;
  const bad = [];
  for (let e = 0; e < edges; e++) {
    const uses = forward[e] + backward[e];
    if (uses === 1) open++;
    else if (uses > 2) crowded++;
    else if (forward[e] !== 1) flipped++;
    else continue;
    if (bad.length < 120000) for (const v of [lo[e], hi[e]]) bad.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
  }
  const used = new Set();
  for (let i = 0; i < n; i += 3) used.add(root(tri[i]));
  return { open_edges: open, crowded_edges: crowded, flipped_edges: flipped, shells: used.size, bad: Float32Array.from(bad) };
}
// One normal per corner from the faces around it that lie within the crease angle, then one vertex per distinct normal.
function shade(tri, pos, count) {
  const faces = tri.length / 3, normal = new Float32Array(tri.length), unit = new Float32Array(tri.length);
  let area = 0, volume = 0;
  for (let f = 0; f < faces; f++) {
    const [a, b, c] = [tri[f * 3] * 3, tri[f * 3 + 1] * 3, tri[f * 3 + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
    area += l / 2; volume += (pos[a] * x + pos[a + 1] * y + pos[a + 2] * z) / 6;
    normal.set([x, y, z], f * 3); if (l > 0) unit.set([x / l, y / l, z / l], f * 3);
  }
  const start = new Uint32Array(count + 1), around = new Uint32Array(tri.length);
  for (const v of tri) start[v + 1]++;
  for (let v = 0; v < count; v++) start[v + 1] += start[v];
  const fill = start.slice();
  for (let i = 0; i < tri.length; i++) around[fill[tri[i]]++] = (i / 3) | 0;
  const index = new Uint32Array(tri.length), first = new Int32Array(count).fill(-1);
  let next = new Int32Array(tri.length), packed = new Int32Array(tri.length), from = new Uint32Array(tri.length), made = 0;
  for (let i = 0; i < tri.length; i++) {
    const v = tri[i], f = ((i / 3) | 0) * 3;
    let x = 0, y = 0, z = 0;
    for (let k = start[v]; k < start[v + 1]; k++) {
      const g = around[k] * 3;
      if (g === f || unit[f] * unit[g] + unit[f + 1] * unit[g + 1] + unit[f + 2] * unit[g + 2] > COS_CREASE) { x += normal[g]; y += normal[g + 1]; z += normal[g + 2]; }
    }
    const l = Math.hypot(x, y, z) || 1, q = c => Math.round((c / l) * 127) & 255, key = q(x) | (q(y) << 8) | (q(z) << 16);
    let s = first[v];
    while (s >= 0 && packed[s] !== key) s = next[s];
    if (s < 0) { s = made++; packed[s] = key; from[s] = v; next[s] = first[v]; first[v] = s; }
    index[i] = s;
  }
  return { index, packed: packed.subarray(0, made), from: from.subarray(0, made), area, volume };
}

export async function packMesh(bytes, name) {
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const { soup, notes } = readMesh(bytes, name);
  const total = soup.length / 9;
  let kept = 0, broken = 0;
  for (let t = 0; t < total; t++) {
    let fine = true;
    for (let k = 0; k < 9; k++) if (!(Math.abs(soup[t * 9 + k]) < 1e6)) fine = false;
    if (!fine) broken++; else { if (kept !== t) soup.copyWithin(kept * 9, t * 9, t * 9 + 9); kept++; }
  }
  if (broken) notes.push(`${broken} triangles have a corner that is not a number or lies over a kilometre away. They are left out.`);
  if (!kept) throw Error('No triangle of this file can be used.');
  const { ids, pos, count } = weld(soup.subarray(0, kept * 9));
  let used = 0, flat = 0;
  for (let t = 0; t < ids.length; t += 3) {
    if (ids[t] === ids[t + 1] || ids[t] === ids[t + 2] || ids[t + 1] === ids[t + 2]) { flat++; continue; }
    ids.copyWithin(used, t, t + 3); used += 3;
  }
  if (!used) throw Error('Every triangle of this file has no area.');
  const tri = ids.subarray(0, used), { bad, ...edges } = topology(tri, pos, count);
  const { index, packed, from, area, volume } = shade(tri, pos, count);
  const [remap, vertices] = MeshoptEncoder.reorderMesh(index, true, true); // rewrites index in place
  const positions = new Float32Array(vertices * 3), normals = new Int32Array(vertices);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let s = 0; s < packed.length; s++) {
    const to = remap[s];
    if (to === 0xffffffff) continue;
    normals[to] = packed[s];
    for (let k = 0; k < 3; k++) { const c = pos[from[s] * 3 + k]; positions[to * 3 + k] = c; if (c < min[k]) min[k] = c; if (c > max[k]) max[k] = c; }
  }
  let lod = new Uint32Array(0), lodError = 0;
  if (index.length > 90000) {
    const [small, error] = MeshoptSimplifier.simplify(index, positions, 3, Math.floor(Math.max(30000, index.length * 0.12) / 3) * 3, 0.004);
    if (small.length < index.length * 0.7) { lod = small; lodError = error * MeshoptSimplifier.getScale(positions, 3); }
  }
  const raw = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const sections = [
    MeshoptEncoder.encodeVertexBuffer(raw(positions), vertices, 12), MeshoptEncoder.encodeVertexBuffer(raw(normals), vertices, 4),
    MeshoptEncoder.encodeIndexBuffer(raw(index), index.length, 4), lod.length ? MeshoptEncoder.encodeIndexBuffer(raw(lod), lod.length, 4) : new Uint8Array(0), raw(bad),
  ];
  const closed = !edges.open_edges && !edges.crowded_edges && !edges.flipped_edges;
  const facts = {
    triangles: index.length / 3, file_triangles: total, flat_triangles: flat, broken_triangles: broken, ...edges, closed, vertices,
    min, max, area_mm2: area, volume_mm3: closed ? volume : null, inside_out: closed && volume < 0, notes, lod_error_mm: lodError,
  };
  const head = Buffer.from(JSON.stringify({ v: PACK, facts, vertices, indices: index.length, lod: lod.length, sizes: sections.map(s => s.length) }));
  const lead = Buffer.alloc(4); lead.writeUInt32LE(head.length);
  return Buffer.concat([lead, head, ...sections]);
}
