// Joints as recorded: origin and axis in assembly coordinates at rest, angles in degrees, travel in millimetres.
import { Matrix4, Quaternion, Vector3 } from 'three';

const rad = Math.PI / 180;
export const free = j => ['revolute', 'prismatic', 'ball'].includes(j.type);
export const limitsOf = j => {
  const known = Array.isArray(j.limits) && j.limits.length === 2 && j.limits.every(Number.isFinite) && j.limits[0] < j.limits[1];
  return { min: known ? j.limits[0] : j.type === 'prismatic' ? -20 : -45, max: known ? j.limits[1] : j.type === 'prismatic' ? 20 : 45, known };
};
export const axisOf = j => { const v = new Vector3(...(j.axis ?? [0, 0, 1])); return v.lengthSq() > 1e-12 ? v.normalize() : new Vector3(0, 0, 1); };

// Each part hangs on one parent. A second parent closes a loop, which this simple model cannot drive, so it is reported.
export function tree(assembly) {
  const above = new Map(), loops = [];
  const root = id => { while (above.has(id)) id = above.get(id).parent; return id; };
  for (const j of assembly.joints) {
    if (above.has(j.child) || root(j.parent) === j.child || j.parent === j.child) loops.push(j.id);
    else above.set(j.child, j);
  }
  const chain = id => { const out = []; for (let j = above.get(id); j; j = above.get(j.parent)) out.push(j); return out; }; // nearest first
  return { above, chain, loops };
}
export function turn(j, value) {
  const o = new Vector3(...(j.origin ?? [0, 0, 0])), m = new Matrix4();
  if (j.type === 'prismatic') return m.makeTranslation(axisOf(j).multiplyScalar(value));
  const q = new Quaternion();
  if (j.type === 'ball') { const v = new Vector3(...value), l = v.length(); if (l) q.setFromAxisAngle(v.divideScalar(l), l * rad); }
  else q.setFromAxisAngle(axisOf(j), value * rad);
  return m.makeRotationFromQuaternion(q).premultiply(new Matrix4().makeTranslation(o)).multiply(new Matrix4().makeTranslation(o.negate()));
}
export const rest = j => (j.type === 'ball' ? [0, 0, 0] : 0);
export function clamp(j, value) {
  const { min, max } = limitsOf(j);
  if (j.type !== 'ball') return Math.min(max, Math.max(min, value));
  const l = Math.hypot(...value), most = Math.max(Math.abs(min), Math.abs(max)); // a ball joint has one cone
  return l > most ? value.map(v => (v * most) / l) : value;
}
export function solve(tree, ids, pose) {
  const done = new Map(), of = id => {
    if (!done.has(id)) { const j = tree.above.get(id); done.set(id, j ? of(j.parent).clone().multiply(free(j) ? turn(j, pose[j.id] ?? rest(j)) : new Matrix4()) : new Matrix4()); }
    return done.get(id);
  };
  for (const id of ids) of(id);
  return done;
}
// Turn the joints above a part, nearest first, so that the held point follows the pointer.
export function reach(tree, ids, pose, part, held, target) {
  const chain = tree.chain(part).filter(free), next = { ...pose };
  for (let round = 0; round < 6; round++) for (const j of chain) {
    const world = solve(tree, ids, next), before = world.get(j.parent), into = before.clone().invert();
    const o = new Vector3(...(j.origin ?? [0, 0, 0])), now = held.clone().applyMatrix4(world.get(part)).applyMatrix4(into), want = target.clone().applyMatrix4(into), axis = axisOf(j);
    if (j.type === 'prismatic') { next[j.id] = clamp(j, (next[j.id] ?? 0) + want.sub(now).dot(axis)); continue; }
    now.sub(o); want.sub(o);
    if (j.type === 'ball') {
      if (now.lengthSq() < 1e-6 || want.lengthSq() < 1e-6) continue;
      const v = new Vector3(...(next[j.id] ?? [0, 0, 0])), q = new Quaternion(), l = v.length();
      if (l) q.setFromAxisAngle(v.divideScalar(l), l * rad);
      q.premultiply(new Quaternion().setFromUnitVectors(now.normalize(), want.normalize()));
      if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      const s = Math.sqrt(Math.max(1e-12, 1 - q.w * q.w)), angle = (2 * Math.acos(Math.min(1, q.w))) / rad;
      next[j.id] = clamp(j, [q.x, q.y, q.z].map(k => (k / s) * angle));
      continue;
    }
    now.addScaledVector(axis, -now.dot(axis)); want.addScaledVector(axis, -want.dot(axis));
    if (now.length() < 0.5 || want.length() < 0.5) continue;
    next[j.id] = clamp(j, (next[j.id] ?? 0) + Math.atan2(now.clone().cross(want).dot(axis), now.dot(want)) / rad);
  }
  return next;
}
