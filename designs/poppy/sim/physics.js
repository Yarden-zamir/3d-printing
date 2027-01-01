// Poppy as rigid parts on hinges. cm, g, s; model frame: nose at x = 0, tail +x, z up. No drawing here, so Node can test it.
import RAPIER from '@dimforge/rapier3d-compat';
export const DT = 1 / 480, DEG = Math.PI / 180;
export const LIMITS = { spine: [-6 * DEG, 41 * DEG], arm: [-4 * DEG, 104 * DEG] };
const group = (own, hits) => (own << 16) | hits, G = { thing: 1, front: 2, middle: 4, tail: 8 };
export const euler = (x, y, z) => { const c = Math.cos, s = Math.sin, [a, b, d] = [x / 2, y / 2, z / 2];   // x first, then y, then z
  return { x: s(a) * c(b) * c(d) - c(a) * s(b) * s(d), y: c(a) * s(b) * c(d) + s(a) * c(b) * s(d), z: c(a) * c(b) * s(d) - s(a) * s(b) * c(d), w: c(a) * c(b) * c(d) + s(a) * s(b) * s(d) }; };
export const turn = (q, v) => { const [x, y, z] = v, tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x); return [x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx]; };
export const mul = (a, b) => ({ w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z, x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w });
const V = a => ({ x: a[0], y: a[1], z: a[2] });
export const ready = () => RAPIER.init();

// a hollow turned thing as solid wedges: a thin skin would let her get stuck halfway
function* sectors({ cells }, n = 28) { for (const c of cells) for (let i = 0; i < n; i++) yield new Float32Array(c.flatMap(([r, z]) => [i, i + 1].flatMap(k => { const a = 2 * Math.PI * k / n; return [r * Math.cos(a), r * Math.sin(a), z]; }))); }

export class Sim {
  constructor(toy, { friction = .45 } = {}) {
    this.toy = toy; this.friction = friction; this.parts = {}; this.links = []; this.things = {}; this.hand = null;
    const w = this.world = new RAPIER.World({ x: 0, y: 0, z: -981 }); w.timestep = DT; w.integrationParameters.numSolverIterations = 16; w.integrationParameters.numInternalPgsIterations = 4; w.integrationParameters.lengthUnit = 1;
    w.createCollider(RAPIER.ColliderDesc.cuboid(200, 200, 5).setTranslation(0, 0, -5).setFriction(friction).setCollisionGroups(group(G.thing, 0xffff)));
  }
  // `mesh(part)` gives { vertices, indices } for round shapes that are not simple
  addThing(t, [x, y], mesh) {
    const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, 0)), D = RAPIER.ColliderDesc;
    for (const p of t.parts) {
      if (p.cells) { for (const h of sectors(p)) this.world.createCollider(D.convexHull(h).setTranslation(...p.at).setFriction(this.friction).setCollisionGroups(group(G.thing, 0xffff)), b); continue; }
      let c, q = p.rot ? euler(...p.rot) : euler(0, 0, 0), at = p.at;
      if (p.kind === 'box') { const [a, e, h] = p.size.map(s => s / 2 - p.r); c = D.roundCuboid(a, e, h, p.r); }
      else if (p.kind === 'rod') { const d = p.b.map((v, i) => v - p.a[i]), L = Math.hypot(...d), u = d.map(v => v / L), k = Math.hypot(1 + u[1], u[2], u[0]); at = p.a.map((v, i) => (v + p.b[i]) / 2); c = D.capsule(L / 2, p.r); q = k > 1e-6 ? { x: u[2] / k, y: 0, z: -u[0] / k, w: (1 + u[1]) / k } : { x: 1, y: 0, z: 0, w: 0 }; }
      else if (p.kind === 'ball' && p.s.every(s => s === 1)) c = D.ball(p.r);
      else { const m = mesh(p); c = p.kind === 'ball' ? D.convexHull(m.vertices) : D.trimesh(m.vertices, m.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES); }
      this.world.createCollider(c.setTranslation(...at).setRotation(q).setFriction(this.friction).setCollisionGroups(group(G.thing, 0xffff)), b);
    }
    this.things[t.id] = b; return b;
  }
  remove() { this.release(); for (const b of this.links) this.world.removeRigidBody(b); this.parts = {}; this.links = []; }
  // lay her out straight: `p` is where the middle of her belly goes
  place(p, q = euler(0, 0, 0), hang = 0) {                      // hang: arms already down by this angle
    this.remove(); const { toy, world } = this, mid = [this.middle || 7.4, 0, 0], o = turn(q, mid).map((v, i) => p[i] - v);
    const body = () => { const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...o).setRotation(q).setLinearDamping(.15).setAngularDamping(2.5).setCcdEnabled(true).setCanSleep(false)); this.links.push(b); return b; };
    for (const [n, d] of Object.entries(toy.bodies)) {
      const b = this.parts[n] = body(), k = n === 'head' ? G.front : /link-[567]/.test(n) ? G.tail : G.middle, hits = G.thing | (k === G.front ? G.tail : k === G.tail ? G.front : 0);
      for (const h of d.hulls) world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(h.flat())).setDensity(.75).setFriction(this.friction).setCollisionGroups(group(k, hits)), b);
    }
    for (const b of this.links) b.setAdditionalMassProperties(0.001, { x: 0, y: 0, z: 0 }, { x: 15, y: 15, z: 15 }, { x: 0, y: 0, z: 0, w: 1 }, true);   // g cm2: steadier small parts
    for (const j of toy.joints) if (hang && j.kind === 'arm') { const a = euler(-j.side * hang, 0, 0), b = this.parts[j.b], t = turn(a, j.at), v = turn(q, j.at.map((x, i) => x - t[i])); b.setRotation(mul(q, a), true); b.setTranslation({ x: o[0] + v[0], y: o[1] + v[1], z: o[2] + v[2] }, true); }
    this.joints = [];
    const hinge = (a, b, at, axis, lim) => { const j = world.createImpulseJoint(RAPIER.JointData.revolute(V(at), V(at), V(axis)), a, b, true); j.setLimits(...lim); j.setContactsEnabled(false); };   // multibody joints ignore limits
    for (const j of toy.joints) {
      const a = this.parts[j.a], b = this.parts[j.b];
      if (j.kind === 'arm') hinge(a, b, j.at, [-j.side, 0, 0], LIMITS.arm);
      else hinge(a, b, j.at, [0, 1, 0], LIMITS.spine);
      this.joints.push({ ...j, a, b });
    }
    if (!this.middle) { world.propagateModifiedBodyPositionsToColliders(); this.middle = this.links.reduce((t, b) => { b.recomputeMassPropertiesFromColliders(); return t + b.mass() * b.localCom().x; }, 0) / this.mass(); return this.place(p, q, hang); }
  }
  dropOn(t, spot, k = 0, lift = .5) { const a = t.turn + k * Math.PI / 2, [x, y] = spot, [dx, dy] = t.shift || [0, 0]; this.place([x + dx, y + dy, t.top + lift], euler(0, 0, a), k % 2 ? 0 : (t.hang || 0) * DEG); }
  // fingers: a hand that follows the mouse, joined to the part at the place where it was taken
  grab(name, point) {
    this.release(); const b = this.parts[name], q = b.rotation(), p = b.translation(), local = turn({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, [point[0] - p.x, point[1] - p.y, point[2] - p.z]);
    const h = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...point).setRotation(q));
    this.hand = { h, b, local, goal: [...point], rot: null, name }; this.#join(); return this.hand;
  }
  #join() { const g = this.hand; if (g.j) this.world.removeImpulseJoint(g.j, true); const o = { x: 0, y: 0, z: 0 }, i = { ...o, w: 1 }; g.j = this.world.createImpulseJoint(g.rot ? RAPIER.JointData.fixed(o, i, V(g.local), i) : RAPIER.JointData.spherical(o, V(g.local)), g.h, g.b, true); }
  twist(axis, angle) {                                          // turn the held part about a direction in the room
    const g = this.hand; if (!g) return; if (!g.rot) { g.rot = { ...g.b.rotation() }; g.h.setRotation(g.rot, true); this.#join(); }
    const s = Math.sin(angle / 2); g.rot = mul({ x: axis[0] * s, y: axis[1] * s, z: axis[2] * s, w: Math.cos(angle / 2) }, g.rot);
  }
  release() { if (!this.hand) return; this.world.removeRigidBody(this.hand.h); this.hand = null; }
  slip() { const g = this.hand; if (!g) return 0; const q = turn(g.b.rotation(), g.local), p = g.b.translation(), h = g.h.translation(); return Math.hypot(q[0] + p.x - h.x, q[1] + p.y - h.y, q[2] + p.z - h.z); }
  step() {
    const g = this.hand;
    if (g) {
      const p = g.h.translation(), d = [g.goal[0] - p.x, g.goal[1] - p.y, Math.max(g.goal[2], .3) - p.z], L = Math.hypot(...d), m = Math.min(L * .06, 90 * DT) / (L || 1);
      g.h.setNextKinematicTranslation({ x: p.x + d[0] * m, y: p.y + d[1] * m, z: p.z + d[2] * m }); if (g.rot) g.h.setNextKinematicRotation(g.rot);
      if (this.slip() > 2.5) this.release();                    // pulled against something solid: it slips out of the fingers
    }
    this.world.step();
  }
  angles() {                                                    // degrees per hinge, from the real poses
    return this.joints.map(({ a, b, kind, side }) => { const q = a.rotation(), r = mul({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, b.rotation()), s = kind === 'arm' ? -side * r.x : r.y; return { kind, deg: 2 * Math.atan2(s, r.w) / DEG }; }).map(o => ({ ...o, deg: ((o.deg + 540) % 360) - 180 }));
  }
  gaps() { return this.joints.map(({ a, b, at }) => { const f = (o) => { const p = o.translation(), v = turn(o.rotation(), at); return [v[0] + p.x, v[1] + p.y, v[2] + p.z]; }, u = f(a), w = f(b); return Math.hypot(u[0] - w[0], u[1] - w[1], u[2] - w[2]); }); }
  speed() { return Math.max(...Object.values(this.parts).map(b => { const v = b.linvel(); return Math.hypot(v.x, v.y, v.z); })); }
  mass() { return this.links.reduce((s, b) => s + b.mass(), 0); }
  feet() { return Object.entries(this.parts).filter(([n]) => n.startsWith('arm')).map(([n, b]) => { let t = false; for (let i = 0; i < b.numColliders(); i++) this.world.contactPairsWith(b.collider(i), () => { t = true; }); return [n, t]; }); }
}
