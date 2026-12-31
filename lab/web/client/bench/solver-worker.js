// Loads meshes and answers geometry questions off the drawing thread: overlaps, gaps, wall thickness, differences.
// Every answer names its method. A mesh with holes has no clear inside, so depths against it are marked as uncertain.
import { BufferAttribute, BufferGeometry, Box3, DoubleSide, Line3, Matrix4, Ray, Vector3 } from 'three';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { MeshBVH } from 'three-mesh-bvh';

const parts = new Map(); // key -> { bvh, facts }
const cache = new Map(); // pair -> { relative, result }

let newest = 0, job = 0;

async function load({ key, url }) {
  const answer = await fetch(url);
  if (!answer.ok) throw Error((await answer.json().catch(() => ({}))).error ?? `The file did not load (${answer.status}).`);
  const data = new Uint8Array(await answer.arrayBuffer()), size = new DataView(data.buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + size)));
  await MeshoptDecoder.ready;
  let at = 4 + size;
  const take = n => data.subarray(at, (at += n)), [p, n, i, l, b] = head.sizes;
  const positions = new Float32Array(head.vertices * 3), normals = new Int8Array(head.vertices * 4), index = new Uint32Array(head.indices), lod = new Uint32Array(head.lod);
  const raw = a => new Uint8Array(a.buffer);
  MeshoptDecoder.decodeVertexBuffer(raw(positions), head.vertices, 12, take(p));
  MeshoptDecoder.decodeVertexBuffer(raw(normals), head.vertices, 4, take(n));
  MeshoptDecoder.decodeIndexBuffer(raw(index), head.indices, 4, take(i));
  if (head.lod) MeshoptDecoder.decodeIndexBuffer(raw(lod), head.lod, 4, take(l)); else take(l);
  const bad = new Float32Array(take(b).slice().buffer);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  const bvh = new MeshBVH(geometry, { maxLeafTris: 8 });
  geometry.boundsTree = bvh;
  parts.set(key, { bvh, geometry, normals, facts: head.facts, box: new Box3(new Vector3(...head.facts.min), new Vector3(...head.facts.max)) });
  const copy = MeshBVH.serialize(bvh, { cloneBuffers: true }), out = { positions: positions.slice(), normals: normals.slice(), lod, bad, bvh: copy, facts: head.facts };
  return [out, [out.positions.buffer, out.normals.buffer, lod.buffer, bad.buffer, copy.index.buffer, ...copy.roots.map(r => r.buffer ?? r)]];
}
const ray = new Ray(), skew = new Vector3(0.5773, 0.2113, 0.7887).normalize(), line = new Line3(), v = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3();
function inside(bvh, point) {
  ray.origin.copy(point); ray.direction.copy(skew);
  const hit = bvh.raycastFirst(ray, DoubleSide);
  return Boolean(hit) && hit.face.normal.dot(skew) > 0;
}
// Points spread over the surface of `one` where it can lie in `other`, tested against the solid `other`.
function probe(one, other, toOther, limit) {
  const pos = one.geometry.attributes.position.array, idx = one.geometry.index.array, back = toOther.clone().invert(), zone = other.box.clone().applyMatrix4(back), list = [];
  one.bvh.shapecast({ intersectsBounds: box => box.intersectsBox(zone), intersectsTriangle: (t, i) => { list.push(i); return list.length > 400000; } });
  let deepest = 0, tested = 0;
  const place = new Vector3(), found = {}, step = Math.max(1, list.length / limit), each = Math.max(1, Math.min(40, Math.floor(limit / Math.max(1, list.length))));
  for (let k = 0; k < list.length; k += step) {
    const t = list[Math.floor(k)] * 3;
    a.fromArray(pos, idx[t] * 3); b.fromArray(pos, idx[t + 1] * 3); c.fromArray(pos, idx[t + 2] * 3);
    for (let q = 0; q < each; q++) {
      // The centre first, then a fixed low-discrepancy pattern, so equal poses give equal numbers.
      let r = q ? (0.5 + q * 0.7548776662) % 1 : 1 / 3, s = q ? (0.5 + q * 0.5698402909) % 1 : 1 / 3;
      if (r + s > 1) { r = 1 - r; s = 1 - s; }
      v.copy(a).multiplyScalar(1 - r - s).addScaledVector(b, r).addScaledVector(c, s).applyMatrix4(toOther);
      if (!other.box.containsPoint(v)) continue;
      tested++;
      if (!inside(other.bvh, v)) continue;
      const near = other.bvh.closestPointToPoint(v, found);
      if (near && near.distance > deepest) { deepest = near.distance; place.copy(v); }
    }
  }
  return { depth: deepest, place, tested };
}
function pair(one, two, relative, limit) {
  const A = parts.get(one.key), B = parts.get(two.key), segments = [];
  // `relative` puts the second part into the coordinates of the first.
  A.bvh.bvhcast(B.bvh, relative, { intersectsTriangles: (s, t) => { if (s.intersectsTriangle(t, line, true) && line.distanceSq() > 1e-12) segments.push(line.start.x, line.start.y, line.start.z, line.end.x, line.end.y, line.end.z); return segments.length > 36000; } });
  const back = relative.clone().invert();
  let contained = false;
  if (!segments.length) {
    const some = (from, to, m) => { const p = from.geometry.attributes.position; for (let i = 0; i < 12; i++) { v.fromBufferAttribute(p, Math.floor((i / 12) * p.count)).applyMatrix4(m); if (to.box.containsPoint(v) && inside(to.bvh, v)) return true; } return false; };
    contained = some(B, A, relative) || some(A, B, back);
    if (!contained) return null;
  }
  const x = probe(B, A, relative, limit), y = probe(A, B, back, limit), deep = x.depth >= y.depth ? x : y;
  if (deep === y) deep.place.applyMatrix4(relative);
  return { a: one.id, b: two.id, depth: deep.depth, at: deep.place.toArray(), tested: x.tested + y.tested, contained, capped: segments.length > 36000, open: !A.facts.closed || !B.facts.closed, segments: Float32Array.from(segments) };
}
async function collide({ id, model, items, limit }) {
  const list = items.filter(i => parts.has(i.key)).map(i => { const m = new Matrix4().fromArray(i.matrix); return { ...i, m, box: parts.get(i.key).box.clone().applyMatrix4(m) }; });
  const out = [], begun = performance.now();
  let checked = 0, rested = performance.now();
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const one = list[i], two = list[j];
    if ((one.context && two.context) || !one.box.intersectsBox(two.box)) continue;
    const relative = one.m.clone().invert().multiply(two.m), name = `${model}|${one.key}|${two.key}|${one.id}|${two.id}`, mark = relative.elements.map(e => e.toFixed(6)).join() + (limit > 500 ? '+' : ''), old = cache.get(name);
    let result = old && (old.mark === mark || old.mark === mark + '+') ? old.result : undefined;
    if (result === undefined) { result = pair(one, two, relative, limit); cache.set(name, { mark, result }); checked++; }
    if (result) out.push(result);
    if (performance.now() - rested > 40) { await new Promise(r => setTimeout(r)); rested = performance.now(); if (id !== newest) return [null]; }
  }
  return [{ model, pairs: out, ms: performance.now() - begun, checked, settled: limit > 500 }];
}
function gap({ one, two, relative }) {
  const A = parts.get(one), B = parts.get(two), m = new Matrix4().fromArray(relative), p = {}, q = {};
  const hit = A.bvh.closestPointToGeometry(B.geometry, m, p, q);
  return [hit ? { distance: p.distance, from: p.point.toArray(), to: q.point.toArray() } : null]; // both in the coordinates of the first part
}
// Straight through the material from each vertex. It overstates a wall next to an edge and at a slant.
async function thickness({ key, id }) {
  const { geometry, normals, bvh } = parts.get(key), p = geometry.attributes.position, out = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    ray.direction.set(-normals[i * 4], -normals[i * 4 + 1], -normals[i * 4 + 2]).normalize();
    ray.origin.fromBufferAttribute(p, i).addScaledVector(ray.direction, 0.002);
    out[i] = bvh.raycastFirst(ray, DoubleSide)?.distance ?? 1e3;
    if (i % 8000 === 7999) { await new Promise(r => setTimeout(r)); if (id !== job) return [null]; }
  }
  return [out, [out.buffer]];
}
// How far each vertex lies from the nearest surface of the other version, both at rest.
async function difference({ key, matrix, others, id }) {
  const p = parts.get(key).geometry.attributes.position, own = new Matrix4().fromArray(matrix), out = new Float32Array(p.count), hit = {};
  const list = others.filter(o => parts.has(o.key)).map(o => ({ bvh: parts.get(o.key).bvh, m: new Matrix4().fromArray(o.matrix).invert().multiply(own) }));
  for (let i = 0; i < p.count; i++) {
    let best = 1e3;
    for (const o of list) { const h = o.bvh.closestPointToPoint(v.fromBufferAttribute(p, i).applyMatrix4(o.m), hit, 0, best); if (h && h.distance < best) best = h.distance; }
    out[i] = best;
    if (i % 4000 === 3999) { await new Promise(r => setTimeout(r)); if (id !== job) return [null]; }
  }
  return [out, [out.buffer]];
}
self.onmessage = async ({ data: { ask, id, ...rest } }) => {
  if (ask === 'forget') { for (const k of rest.keys) parts.delete(k); cache.clear(); return; }
  if (ask === 'cancel') { job++; return; }
  if (ask === 'collide') newest = id;
  try {
    const run = { load, collide, gap, thickness, difference }[ask];
    if (ask === 'thickness' || ask === 'difference') rest.id = job;
    const [value, transfer = []] = await run({ id, ...rest });
    self.postMessage({ id, value }, transfer);
  } catch (e) { self.postMessage({ id, error: e.message }); }
};
