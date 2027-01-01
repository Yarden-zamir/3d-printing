// A print as solid parts on joints, and where it breaks. cm, g, s, z up, table top at z = 0. No drawing here, so Node can test it.
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { turn, mul, about, back } from './pieces.js';
import { slices, strain } from './flex.js';
export const DT = 1 / 240,
  DEG = Math.PI / 180,
  FLOOR = -75;
// What the joint of a print in one piece holds, in N for each MPa between its layers. The joints that we
// calculated for our own axolotl hold 35 to 49 N in PETG, and the toy that broke in Yarden's hands was weaker.
const JOINT = 2,
  ARM = 1, // cm: how far apart the two sides of a joint carry a bend, unless the joint has its own `arm`
  SLACK = 0.2, // the share of a knock that is left in a chain of loose links
  YIELD = 0.25, // and in a print that bends: both are set by what breaks and what must not
  PATCH = 0.25; // cm²: where a hard thing meets a print
const MPA = 1e7, // 1 MPa in g/(cm s²)
  NEWTON = 1e5,
  G = 981;
// A crown cap on a bottle, in cm: from its top down to the skirt, and the radius of the skirt.
export const CROWN = { high: 0.6, skirt: 1.435 };
export const GIVE = { pull: 7, lever: 2.6 }; // N per cm
const V = (a) => ({ x: a[0], y: a[1], z: a[2] });
const A = (v) => [v.x, v.y, v.z];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const still = { x: 0, y: 0, z: 0, w: 1 };
export const ready = () => RAPIER.init();
export const euler = (x, y, z) => mul(about([0, 0, 1], z), mul(about([0, 1, 0], y), about([1, 0, 0], x))); // x first, then y, then z
// The number of the solid that holds a point, from the cuts of the tool. Point in cm in the frame of its part.
export function cellOf(cuts, p) {
  while (Array.isArray(cuts)) cuts = cuts[p[cuts[0]] * 1000 < cuts[1] ? 2 : 3];
  return cuts || 0;
}

// A hollow turned thing as solid wedges: a thin skin would let a print get stuck halfway.
function* sectors({ cells }, n = 28) {
  for (const c of cells)
    for (let i = 0; i < n; i++)
      yield new Float32Array(
        c.flatMap(([r, z]) =>
          [i, i + 1].flatMap((k) => {
            const a = (2 * Math.PI * k) / n;
            return [r * Math.cos(a), r * Math.sin(a), z];
          }),
        ),
      );
}

export class Sim {
  constructor(data, material) {
    this.data = data;
    this.material = material;
    this.bodies = []; // { body, part, cells }
    this.joints = [];
    this.things = {};
    this.loose = [];
    this.hand = undefined;
    this.pins = [];
    this.breaks = true;
    this.brittle = 1; // above 1, the print breaks sooner than a real one
    this.load = 0; // the highest share of the strength since the print was laid down
    this.broken = 0;
    const w = (this.world = new RAPIER.World({ x: 0, y: 0, z: -G }));
    w.timestep = DT;
    w.integrationParameters.numSolverIterations = 16;
    w.integrationParameters.numInternalPgsIterations = 4;
    w.integrationParameters.lengthUnit = 1;
    this.hooks = {
      filterContactPair: (_, __, b1, b2) => {
        const p = this.partOf.get(b1),
          q = this.partOf.get(b2);
        return p !== undefined && q !== undefined && p !== q && this.apart[p].has(q) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE;
      },
      filterIntersectionPair: () => true,
    };
    this.partOf = new Map();
    this.events = new RAPIER.EventQueue(true); // without a queue the engine ignores the hooks
    this.base = data;
    this.made = material;
    this.form({});
  }
  // The same print in another thickness or material. Scales along z, so only for a flat model of one part.
  form({ thick = this.thick || 1, material = this.material }) {
    const w = this.world,
      heavy = material.density / this.made.density,
      k = thick,
      flat = (list) => list.map((x, i) => (i % 3 === 2 ? x * k : x));
    const lower = (cuts) => (Array.isArray(cuts) ? [cuts[0], cuts[0] === 2 ? cuts[1] * k : cuts[1], lower(cuts[2]), lower(cuts[3])] : cuts);
    // A steel one is solid. A print keeps its infill.
    const grams = material.solid ? this.base.volume * k * material.density : this.base.grams * k * heavy,
      share = grams / this.base.grams;
    Object.assign(this, { thick, material });
    let data = {
      ...this.base,
      grams,
      volume: this.base.volume * k,
      size: flat(this.base.size),
      parts: this.base.parts.map((p) => ({
        ...p,
        at: flat(p.at),
        grams: p.grams * share,
        hulls: k === 1 ? p.hulls : p.hulls.map(flat),
        cuts: lower(p.cuts),
        // [i, j, axis, area, middle xyz, spread xx yy zz xy xz yz]
        seams: p.seams?.map(([i, j, a, area, x, y, z, xx, yy, zz, xy, xz, yz]) => [i, j, a, a === 2 ? area : area * k, x, y, z * k, xx, yy, zz * k * k, xy, xz * k, yz * k]),
      })),
    };
    // Infill is softer than a solid. Anything up to 3.5 mm is all wall.
    const filled = Math.min(1, Math.max(0.35 / Math.min(...data.size), data.grams / (data.volume * material.density)));
    const bent = data.parts.length === 1 && !data.joints.length && slices(data, { young: material.strong.young * filled, breaks: data.breaks });
    if (bent) data = bent;
    this.data = data;
    w.integrationParameters.numSolverIterations = data.flex ? 30 : 16;
    this.checked = false;
    // Neighbors on a joint overlap inside it. Their joint keeps them apart, not their surfaces.
    const near = data.parts.map((_, i) => new Set([i]));
    for (const { a, b } of data.joints) near[a].add(b), near[b].add(a);
    this.apart = near.map((s) => new Set([...s].flatMap((i) => [...near[i]])));
    // Nested parts are filled solids here, so they would push each other out. Their joints keep them in place.
    if (data.ghost) for (const s of this.apart) data.parts.forEach((_, i) => s.add(i));
    this.solids = data.parts.map((p) => {
      const points = p.hulls.map((h) => Float32Array.from(h, (x) => x / 1000));
      const bulk = points.map((h) => {
        const c = RAPIER.ColliderDesc.convexHull(h);
        const t = w.createCollider(c.setDensity(1));
        const o = { volume: t.mass(), at: A(center(h)) };
        w.removeCollider(t, false);
        return o;
      });
      const volume = bulk.reduce((s, x) => s + x.volume, 0);
      return points.map((h, i) => ({ points: h, at: bulk[i].at, volume: bulk[i].volume, grams: (p.grams * bulk[i].volume) / volume }));
    });
    if (data.flex) {
      // Each slice weighs what its solids hold.
      const space = this.solids.map((l) => l.reduce((s, x) => s + x.volume, 0)),
        all = space.reduce((s, x) => s + x, 0);
      data.parts.forEach((p, i) => {
        p.grams = (data.grams * space[i]) / all;
        for (const x of this.solids[i]) x.grams = (p.grams * x.volume) / space[i];
      });
    }
    this.sections = data.parts.map(sectionsOf);
  }
  solid(desc, body, friction = 0.5) {
    return this.world.createCollider(desc.setFriction(friction).setRestitution(0.1), body);
  }
  ground(half, [x, y]) {
    const D = RAPIER.ColliderDesc;
    this.solid(D.cuboid(half[0], half[1], 2).setTranslation(x, y, -2));
    this.solid(D.cuboid(600, 600, 10).setTranslation(0, 0, FLOOR - 10));
    this.desk = { half, at: [x, y] };
  }
  // `mesh(part)` gives { vertices, indices } for round shapes that are not simple
  addThing(t, [x, y], mesh) {
    const D = RAPIER.ColliderDesc,
      R = RAPIER.RigidBodyDesc;
    const b = this.world.createRigidBody((t.grams ? R.dynamic().setCcdEnabled(true).setAngularDamping(0.6) : R.kinematicPositionBased()).setTranslation(x, y, t.z || 0));
    // A ring as a mesh is hollow, and a flat print gets stuck in its wall. So it is made of solid rods.
    const rods = (p, n = 18) => {
      const q = p.rot ? euler(...p.rot) : still,
        at = (k) => add(p.at, turn(q, [p.R * Math.cos((2 * Math.PI * k) / n), p.R * Math.sin((2 * Math.PI * k) / n), 0]));
      return Array.from({ length: n }, (_, k) => ({ kind: 'rod', a: at(k), b: at(k + 1), r: p.r }));
    };
    for (const p of t.parts.flatMap((p) => (p.kind === 'ring' ? rods(p) : [p]))) {
      if (p.cells) {
        for (const h of sectors(p)) this.solid(D.convexHull(h).setTranslation(...p.at), b);
        continue;
      }
      let c,
        q = p.rot ? euler(...p.rot) : still,
        at = p.at;
      if (p.kind === 'box') {
        const [a, e, h] = p.size.map((s) => s / 2 - p.r);
        c = D.roundCuboid(a, e, h, p.r);
      } else if (p.kind === 'rod') {
        const d = add(p.b, p.a, -1),
          L = Math.hypot(...d),
          u = d.map((v) => v / L),
          k = Math.hypot(1 + u[1], u[2], u[0]);
        at = p.a.map((v, i) => (v + p.b[i]) / 2);
        c = D.capsule(L / 2, p.r);
        q = k > 1e-6 ? { x: u[2] / k, y: 0, z: -u[0] / k, w: (1 + u[1]) / k } : { x: 1, y: 0, z: 0, w: 0 };
      } else if (p.kind === 'ball' && p.s.every((s) => s === 1)) c = D.ball(p.r);
      else {
        const m = mesh(p);
        c = p.kind === 'ball' ? D.convexHull(m.vertices) : D.trimesh(m.vertices, m.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
      }
      const made = this.solid(c.setTranslation(...at).setRotation(q), b);
      if (t.grams) made.setMass(t.grams / t.parts.length);
      if (t.bounce) made.setRestitution(t.bounce);
    }
    this.things[t.id] = b;
    if (t.grams) this.loose.push(b);
    return b;
  }

  // ---- the print ----
  clear() {
    this.later = undefined;
    this.release();
    this.unpin();
    for (const o of this.bodies) this.world.removeRigidBody(o.body);
    this.partOf.clear();
    this.bodies = [];
    this.joints = [];
    this.load = this.broken = 0;
    this.worst = undefined;
  }
  // A new body from some solids of one part, in the pose of `from`.
  #piece(part, cells, position, rotation) {
    const { friction, bounce } = this.material,
      many = this.data.parts.length > 1;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(...position)
        .setRotation(rotation)
        .setLinearDamping(0.15)
        .setAngularDamping(many && !this.data.flex ? 2.5 : 0.4)
        .setCcdEnabled(true)
        .setCanSleep(true),
    );
    let grams = 0;
    for (const i of cells) {
      const s = this.solids[part][i];
      const c = RAPIER.ColliderDesc.convexHull(s.points).setMass(s.grams).setFriction(friction).setRestitution(many ? 0 : bounce); // loose links swallow a bounce
      if (many) c.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      this.world.createCollider(c, body);
      grams += s.grams;
    }
    // Small linked parts turn too easily for a steady chain.
    if (many) {
      const k = this.data.flex ? 3 : Math.min(15, 2 * grams); // slices need it for stiff springs, measured against the beam
      // A part of half a gram that carries fifty pulls its joint open. So very light parts are harder to move, yet weigh the same.
      const more = Math.max(0.001, (this.data.grams / this.data.parts.length) * 1.5 - grams);
      body.setAdditionalMassProperties(more, V([0, 0, 0]), V([k, k, k]), still, true);
      body.setGravityScale(grams / (grams + more), true);
    }
    const o = { body, part, cells, grams, v: [0, 0, 0], w: [0, 0, 0] };
    this.partOf.set(body.handle, part);
    this.bodies.push(o);
    return o;
  }
  // Lay the print out as it was made. `p` is where its middle goes, `q` its turn.
  // `hang`: joints with a `hang` of their own start opened by up to this many degrees, such as arms over a finger.
  place(p, q = still, hang = 0) {
    this.clear();
    const { parts, joints } = this.data;
    // Its center of weight goes over the spot. A few mm decide whether it stays on a finger.
    const total = parts.reduce((s, x) => s + x.grams, 0);
    const weigh = this.solids.flatMap((list, i) => list.map((s) => [s.grams, add(parts[i].at, turn(about([0, 0, 1], (parts[i].heading || 0) * DEG), s.at))]));
    const mid = [0, 1].map((k) => weigh.reduce((s, [g, at]) => s + at[k] * g, 0) / total);
    const from = [mid[0], mid[1], this.data.size[2] / 2];
    this.middle = from;
    parts.forEach((x, i) =>
      this.#piece(i, this.solids[i].map((_, k) => k), add(p, turn(q, add(x.at, from, -1))), mul(q, about([0, 0, 1], (x.heading || 0) * DEG))),
    );
    for (const j of hang ? joints : []) {
      const axis = ['roll', 'pitch', 'yaw'].findIndex((k) => j[k]);
      if (!j.hang || axis < 0) continue;
      const { body } = this.bodies[j.b],
        opened = mul(body.rotation(), about([0, 1, 2].map((k) => +(k === axis)), Math.sign(j.hang) * Math.min(hang, Math.abs(j.hang)) * DEG)),
        local = add(j.at, parts[j.b].at, -1),
        at = add(p, turn(q, add(j.at, from, -1)));
      body.setRotation(opened, true);
      body.setTranslation(V(add(at, turn(opened, turn(about([0, 0, 1], -(parts[j.b].heading || 0) * DEG), local)), -1)), true);
    }
    for (const j of joints) this.#link(j, this.bodies[j.a], this.bodies[j.b]);
    if (!this.checked && !hang) this.#touching();
  }
  // Solids are a little fatter than the print. Parts that touch as printed would push each other forever.
  #touching() {
    this.checked = true;
    const reach = this.solids.map((list) => Math.max(...list.flatMap(({ points }) => Array.from({ length: points.length / 3 }, (_, i) => Math.hypot(points[i * 3], points[i * 3 + 1], points[i * 3 + 2])))));
    const c = this.bodies.map(({ body }) => Array.from({ length: body.numColliders() }, (_, i) => body.collider(i)));
    for (let a = 0; a < c.length; a++)
      for (let b = 0; b < a; b++)
        if (!this.apart[a].has(b) && Math.hypot(...add(this.data.parts[a].at, this.data.parts[b].at, -1)) < reach[a] + reach[b] && c[a].some((x) => c[b].some((y) => x.contactCollider(y, 0.03))))
          this.apart[a].add(b), this.apart[b].add(a);
  }
  #link(j, a, b) {
    const M = RAPIER.JointAxesMask,
      local = (o) => turn(about([0, 0, 1], -(this.data.parts[o.part].heading || 0) * DEG), add(j.at, this.data.parts[o.part].at, -1));
    const free = [
      [j.roll, 3, M.AngX],
      [j.pitch, 4, M.AngY],
      [j.yaw, 5, M.AngZ],
    ];
    let mask = M.LinX | M.LinY;
    for (const [range, , bit] of [...free, [j.slide, 2, M.LinZ]]) if (!range && !(j.spring && bit !== M.LinZ)) mask |= bit;
    const at = [local(a), local(b)];
    const made = this.world.createImpulseJoint(RAPIER.JointData.generic(V(at[0]), V(at[1]), V([1, 0, 0]), mask), a.body, b.body, true);
    // The public call sets limits for single-axis joints only. The engine takes them for each axis.
    for (const [range, axis] of free) if (range) made.rawSet.jointSetLimits(made.handle, axis, range[0] * DEG, range[1] * DEG);
    if (j.spring)
      for (const k of [0, 1, 2]) {
        // A little of the energy is lost in the plastic, more of it in a soft one.
        const inert = Math.min(a.grams, b.grams) * 0.6,
          damp = 2 * this.material.loss * Math.sqrt(j.spring[k] * inert);
        made.rawSet.jointConfigureMotorModel(made.handle, 3 + k, 1);
        made.rawSet.jointConfigureMotor(made.handle, 3 + k, 0, 0, j.spring[k], damp);
        made.rawSet.jointSetLimits(made.handle, 3 + k, -1.2, 1.2);
      }
    if (j.slide) {
      made.rawSet.jointSetLimits(made.handle, 2, j.slide[0] / 10, j.slide[1] / 10);
      // Plastic on plastic: it stays where it was pushed until something heavier than `drag` moves it.
      made.rawSet.jointConfigureMotorVelocity(made.handle, 2, 0, 1e5);
      made.rawSet.jointSetMotorMaxForce(made.handle, 2, (j.drag ?? 0.1) * NEWTON);
    }
    made.setContactsEnabled(false);
    this.joints.push({ j, a, b, at, made, cells: [a, b].map((o, i) => cellOf(this.data.parts[o.part].cuts, at[i])) });
  }

  // ---- hands ----
  // Fingers: a hand that follows the pointer, joined to the print where it was taken.
  #hold(o, point) {
    const q = o.body.rotation(),
      local = turn(back(q), add(point, A(o.body.translation()), -1));
    const h = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...point).setRotation(q));
    const hold = { h, o, local, goal: [...point], rot: undefined, cell: cellOf(this.data.parts[o.part]?.cuts, local) };
    this.#tie(hold);
    return hold;
  }
  #tie(g) {
    if (g.made) this.world.removeImpulseJoint(g.made, true);
    const o = V([0, 0, 0]);
    g.made = this.world.createImpulseJoint(
      g.rot ? RAPIER.JointData.fixed(o, still, V(g.local), still) : RAPIER.JointData.spherical(o, V(g.local)),
      g.h,
      g.o.body,
      true,
    );
  }
  // A bending print follows the hand as far as it likes. So against a pin the hand pulls with a spring instead of
  // leading the piece, and back in the air it leads again.
  #yield(g) {
    g.spring = !g.spring;
    if (g.spring) {
      this.world.removeImpulseJoint(g.made, true);
      const k = (this.hook ? GIVE.lever : GIVE.pull) * NEWTON;
      g.h.setTranslation(V(g.goal), true);
      g.made = this.world.createImpulseJoint(RAPIER.JointData.spring(0, k, 2 * Math.sqrt(k * 4), V([0, 0, 0]), V(g.local)), g.h, g.o.body, true);
    } else {
      g.h.setTranslation(V(this.spot(g.o, g.local)), true);
      this.#tie(g);
    }
  }
  grab(o, point) {
    this.release();
    return (this.hand = this.#hold(o, point));
  }
  grabThing(id, point) {
    this.release();
    this.hand = this.#hold({ body: this.things[id], part: -1, cells: [] }, point);
  }
  // A pin keeps one piece where it is, also in the air. Several pins may hold one print.
  hold(o, point) {
    const pin = this.#hold(o, point);
    pin.rot = pin.h.rotation();
    this.#tie(pin);
    this.pins.push(pin);
    return pin;
  }
  twist(axis, angle) {
    const g = this.hand;
    if (!g) return;
    if (!g.rot) {
      g.rot = { ...g.o.body.rotation() };
      g.h.setRotation(g.rot, true);
      this.#tie(g);
    }
    g.rot = mul(about(axis, angle), g.rot);
  }
  release() {
    if (this.hand) this.world.removeRigidBody(this.hand.h);
    this.hand = undefined;
  }
  unpin(pin) {
    if (this.hook && (!pin || pin === this.hook.pin)) this.hook = undefined;
    for (const p of pin ? [pin] : this.pins) this.world.removeRigidBody(p.h);
    this.pins = pin ? this.pins.filter((p) => p !== pin) : [];
    for (const o of this.bodies) o.body.wakeUp();
  }
  // What a pointer meets first: a piece of the print or a thing.
  find(from, way) {
    const ray = new RAPIER.Ray(V(from), V(way)),
      ids = new Map(Object.entries(this.things).map(([id, b]) => [b.handle, id]));
    const hit = this.world.castRayAndGetNormal(ray, 900, true, undefined, undefined, undefined, undefined, (c) => {
      const h = c.parent()?.handle;
      return h === undefined || this.partOf.has(h) || ids.has(h);
    });
    const handle = hit?.collider.parent()?.handle;
    if (handle === undefined) return;
    return { far: hit.timeOfImpact, normal: A(hit.normal), o: this.bodies.find((o) => o.body.handle === handle), thing: ids.get(handle) };
  }
  spot(o, local) {
    return add(turn(o.body.rotation(), local), A(o.body.translation()));
  }
  slip(g = this.hand) {
    return g ? Math.hypot(...add(this.spot(g.o, g.local), A(g.h.translation()), -1)) : 0;
  }

  step() {
    const g = this.hand;
    if (g && !!g.spring !== !!(this.data.flex && this.pulling())) this.#yield(g);
    if (g?.spring) g.h.setNextKinematicTranslation(V(g.goal));
    else if (g) {
      const p = A(g.h.translation()),
        d = add(g.goal, p, -1),
        L = Math.hypot(...d);
      // A print held at both ends cannot follow once it is taut. The hand stops and the distance becomes the pull.
      const far = this.pulling() ? Math.max(0, 0.03 - this.slip() - Math.max(0, ...this.pins.map((p) => this.slip(p)), ...this.gaps())) : Infinity;
      const m = Math.min(L * 28.8 * DT, 90 * DT, far) / (L || 1);
      g.h.setNextKinematicTranslation(V(add(p, d, m)));
      if (g.rot) g.h.setNextKinematicRotation(g.rot);
      // Pulled against something solid: it slips out of the fingers.
      if (this.slip() > 2.5) this.release();
    }
    for (const p of this.pins) if (!p.hook && this.slip(p) > 2.5) this.unpin(p);
    if (this.tank) this.#float();
    // The engine lets nothing go faster than 400 length units a second. So a long fall gets a larger unit, up to 8 m/s or
    // 3.2 m, and everything slower keeps the unit that its contacts and joints were tuned with.
    const fast = [...this.bodies.map((o) => o.body), ...this.loose].some((b) => Math.hypot(...A(b.linvel())) > 380);
    this.world.integrationParameters.lengthUnit = fast ? 2 : 1;
    if (this.data.parts.length > 1) this.world.step(this.events, this.hooks);
    else this.world.step();
    this.#strain();
    if (this.hook) this.#lever();
    if (this.later && !--this.later.steps) {
      this.later.run();
      this.later = undefined;
    }
  }

  // Water lifts what is under its surface and slows it down.
  #float() {
    const { at, half, deep } = this.tank;
    const inside = (p) => Math.abs(p[0] - at[0]) < half[0] && Math.abs(p[1] - at[1]) < half[1] && p[2] < deep + 3 && p[2] > 0;
    const space = this.data.volume / this.data.grams; // cm3 of print for each g
    for (const o of this.bodies) {
      o.body.resetForces(false);
      o.body.resetTorques(false);
      if (!inside(A(o.body.worldCom()))) continue;
      const v = A(o.body.linvel()),
        w = A(o.body.angvel()),
        com = A(o.body.worldCom());
      for (const i of o.cells) {
        const s = this.solids[o.part][i],
          p = this.spot(o, s.at),
          r = Math.cbrt(s.volume) / 2,
          under = Math.max(0, Math.min(1, (deep - p[2] + r) / (2 * r)));
        if (!under) continue;
        const speed = add(v, cross(w, add(p, com, -1)));
        o.body.addForceAtPoint(V(add([0, 0, s.grams * space * G * under], speed, -s.grams * 9 * under)), V(p), true);
      }
    }
  }

  // ---- an opener on a crown cap ----
  // The far bar lies on top of the cap, the tab sits under its skirt. The cap holds the tab until the lever wins.
  hang({ at, top, release, open }) {
    const { bar, tab, hand } = this.data.opener,
      z = (p) => [p[0], p[1], p[2] * this.thick];
    const reach = tab[0] - bar[0],
      rise = tab[2] * this.thick,
      wide = Math.sqrt(reach ** 2 + rise ** 2 - CROWN.high ** 2),
      lean = Math.atan2(CROWN.high, wide) + Math.atan2(rise, reach),
      q = about([0, 1, 0], lean);
    if (!this.bodies.length) this.place([0, 0, 50]);
    // Lay the whole print back as it was made, leaning on the cap. It may be one body or many slices.
    const to = (p) => add([at[0] + CROWN.skirt - wide, at[1], top], turn(q, add(p, z(bar), -1)));
    for (const o of this.bodies) {
      o.body.setRotation(q, true);
      o.body.setTranslation(V(to(this.data.parts[o.part].at)), true);
      o.body.setLinvel(V([0, 0, 0]), true);
      o.body.setAngvel(V([0, 0, 0]), true);
      o.v = o.w = [0, 0, 0];
      // The card lies around the cap closer than its solids do. On the hook the lever decides, not their contact.
      this.#touch(o, false);
    }
    // A place of the print as made, on the body that holds it.
    const on = (p) => {
      const o = this.data.flex ? this.bodies.find((o) => p[this.data.flex.axis] < this.data.flex.edges[o.part + 1]) || this.bodies.at(-1) : this.bodies[0];
      return { o, local: add(z(p), this.data.parts[o.part].at, -1) };
    };
    const grip = on(hand),
      hold = on(tab),
      pin = this.hold(hold.o, this.spot(hold.o, hold.local));
    pin.hook = true;
    this.hook = { pin, bar: on(bar), grip, axis: [0, 1, 0], need: release * NEWTON * reach, release, open };
    return { o: grip.o, at: this.spot(grip.o, grip.local) };
  }
  // What the hand must give at its place, in N.
  needed() {
    const { need, grip, bar } = this.hook;
    return need / Math.hypot(...add(this.spot(grip.o, grip.local), this.spot(bar.o, bar.local), -1)) / NEWTON;
  }
  #touch(o, on) {
    for (let i = 0; i < o.body.numColliders(); i++) o.body.collider(i).setCollisionGroups(on ? 0xffffffff : 0);
  }
  #lever() {
    const h = this.hook,
      pull = this.pulling() && this.pull();
    if (!pull) return (h.now = 0);
    const moment = -dot(cross(add(pull.at, this.spot(h.bar.o, h.bar.local), -1), pull.f), h.axis);
    h.now = Math.max(0, moment / h.need);
    if (h.now < 1) return;
    const newtons = pull.newtons;
    this.unpin(h.pin);
    // It comes up with the cap and touches things again once it is clear of the bottle.
    this.hand.goal = add(this.spot(this.hand.o, this.hand.local), [2, 0, 3]);
    this.later = { steps: 90, run: () => this.bodies.forEach((o) => this.#touch(o, true)) };
    h.open(newtons);
  }

  // ---- strength ----
  linked(o) {
    const seen = new Set([o]);
    for (const x of seen)
      for (const j of this.joints) {
        if (j.a === x) seen.add(j.b);
        if (j.b === x) seen.add(j.a);
      }
    return seen;
  }
  // Newton's law for the piece on one side of every section. What its motion needs and contact does not
  // give must come through the section. Only hard moments are worth the work.
  #strain() {
    let jolt = 0;
    for (const o of this.bodies) {
      const v = A(o.body.linvel()),
        w = A(o.body.angvel());
      o.acc = add(v, o.v, -1).map((x) => x / DT);
      o.spin = add(w, o.w, -1).map((x) => x / DT);
      o.v = v;
      o.w = w;
      jolt = Math.max(jolt, Math.hypot(...o.acc));
    }
    // A print on the desk hardly moves under a falling brick, yet carries all of it. So the brick counts too.
    for (const b of this.loose) {
      const v = A(b.linvel());
      jolt = Math.max(jolt, Math.hypot(...add(v, b.before || v, -1)) / DT);
      b.before = v;
    }
    const pull = this.pulling() ? this.pull() : undefined;
    this.strainNow = 0;
    if (jolt < 40 * G && !pull) return;
    const { strong, tough = 1 } = this.material,
      soft = pull ? 1 : this.material.soft,
      // Infill and the air in it carry nothing.
      solid = Math.min(1, this.data.grams / (this.data.volume * this.material.density));
    let worst = { share: 0 };
    const loose = this.data.flex || this.data.joints.some((j) => j.yaw || j.pitch || j.roll);
    for (const o of this.bodies) {
      o.outer = undefined;
      o.q = o.body.rotation();
      o.p = A(o.body.translation());
      o.com = A(o.body.worldCom());
    }
    const outer = (o) => (o.outer ||= this.#contacts(o));
    // Force and moment that solids `cells` of body `o` need from the rest, about `at`.
    const needs = (o, cells, at, sum) => {
      const w = o.w;
      for (const i of cells) {
        const s = this.solids[o.part][i],
          p = add(turn(o.q, s.at), o.p),
          r = add(p, o.com, -1);
        const a = add(add(add(o.acc, cross(o.spin, r)), cross(w, cross(w, r))), [0, 0, G]);
        const f = a.map((x) => x * s.grams);
        sum.f = add(sum.f, f);
        sum.m = add(sum.m, cross(add(p, at, -1), f));
      }
      const own = new Set(cells);
      for (const c of outer(o))
        if (own.has(c.cell)) {
          sum.f = add(sum.f, c.f, -1);
          sum.m = add(sum.m, cross(add(c.at, at, -1), c.f), -1);
        }
      for (const g of [this.hand, ...this.pins]) if (g && g.o === o && own.has(g.cell)) sum.held.push(g);
    };
    const beyond = (o, from, at, sum) => {
      const seen = new Set([from, o]),
        todo = [o];
      while (todo.length) {
        const x = todo.pop();
        needs(x, x.cells, at, sum);
        for (const j of this.joints) {
          const y = j.a === x ? j.b : j.b === x ? j.a : undefined;
          if (y && !seen.has(y)) seen.add(y), todo.push(y);
        }
      }
    };
    const judge = (sum, other, limit, found) => {
      // A hand on this side carries an unknown load, so take the free side. Between two hands the pull decides.
      let load = sum.held.length ? (other.held.length ? undefined : other) : sum;
      if (pull) {
        const g = [...sum.held, ...other.held];
        if (!load && g.includes(this.hand)) load = { f: pull.f, m: cross(add(pull.at, found.at, -1), pull.f) };
      }
      if (!load) return;
      const share = limit(load) * soft * (pull || !loose ? 1 : this.data.flex ? YIELD : SLACK);
      if (share > worst.share) worst = { share, ...found };
    };
    const empty = () => ({ f: [0, 0, 0], m: [0, 0, 0], held: [] });
    for (const o of this.bodies) {
      if (this.data.parts[o.part].grams < 0.15) continue; // a pin: its joint says what it holds
      const mine = new Set(o.cells);
      for (const s of this.sections[o.part]) {
        const sides = [0, 1].map((k) => s.sides[k].filter((i) => mine.has(i)));
        if (!sides[0].length || !sides[1].length) continue;
        // A sliver is not a piece worth breaking off.
        if (sides.some((c) => c.reduce((t, i) => t + this.solids[o.part][i].grams, 0) < Math.max(0.1, o.grams * 0.005))) continue;
        const seam = s.measure(mine);
        if (!seam) continue;
        const at = add(turn(o.q, seam.at), o.p);
        const [sum, other] = sides.map((cells) => {
          const t = empty();
          needs(o, cells, at, t);
          const own = new Set(cells);
          for (const j of this.joints)
            for (const [x, y, k] of [[j.a, j.b, 0], [j.b, j.a, 1]]) if (x === o && own.has(j.cells[k])) beyond(y, o, at, t);
          return t;
        });
        // Layers are stacked along z as the print lies, so a section across z opens between two layers.
        const limit = strong[s.axis === 2 ? 'z' : 'xy'] * MPA * tough * Math.min(1, Math.max(solid, 0.35 / seam.thick)) / (this.data.crack ?? this.material.crack); // the outer walls fill anything up to 3.5 mm
        judge(sum, other, (load) => seam.stress(turn(back(o.q), load.f), turn(back(o.q), load.m)) / limit, { o, sides, at, axis: s.axis, place: s.place });
      }
    }
    for (const j of this.joints) {
      const at = this.spot(j.a, j.at[0]);
      const [sum, other] = [[j.b, j.a], [j.a, j.b]].map(([x, from]) => {
        const t = empty();
        beyond(x, from, at, t);
        return t;
      });
      if (j.j.section) {
        const s = j.j.section,
          limit = (strong[s.axis === 2 ? 'z' : 'xy'] * MPA * Math.min(1, Math.max(solid, 0.175 / Math.min(...s.far))) * tough) / (tough > 1 ? 1 : (this.data.crack ?? this.material.crack));
        const local = back(j.a.q);
        judge(sum, other, (load) => strain(s, turn(local, load.f), turn(local, load.m)) / limit, { joint: j, at });
        continue;
      }
      const holds = (j.j.holds || JOINT * strong.z) * NEWTON;
      // Inside its range a joint just turns. At a stop, or about a locked axis, it has to carry the bend.
      const r = mul(back(j.a.body.rotation()), j.b.body.rotation()),
        s = r.w < 0 ? -2 / DEG : 2 / DEG,
        free = [['roll', r.x], ['pitch', r.y], ['yaw', r.z]].map(([k, v]) => j.j[k] && v * s > j.j[k][0] + 1.5 && v * s < j.j[k][1] - 1.5);
      const bend = (m) => Math.hypot(...turn(back(j.a.q), m).map((x, k) => (free[k] ? 0 : x)));
      const z = j.j.slide && turn(back(j.a.q), add(this.spot(j.b, j.at[1]), at, -1))[2] * 10,
        sliding = j.j.slide && z > j.j.slide[0] + 0.3 && z < j.j.slide[1] - 0.3;
      const force = (f) => (sliding ? Math.hypot(...turn(back(j.a.q), f).slice(0, 2)) : Math.hypot(...f));
      judge(sum, other, (load) => (force(load.f) + bend(load.m) / (j.j.arm / 10 || ARM)) / holds, { joint: j, at });
    }
    // Crushed between a hard thing and the desk: no section is bent, but the walls give way where it hits.
    for (const o of this.bodies) {
      const hit = outer(o).reduce((a, c) => (Math.hypot(...c.f) > Math.hypot(...(a?.f || [0, 0, 0])) ? c : a), undefined);
      // Squeezed from two sides or hit on one: many small contacts add up to one force.
      const all = outer(o).reduce((t, c) => [t[0] + Math.hypot(...c.f), add(t[1], c.f)], [0, [0, 0, 0]]),
        share = hit ? ((all[0] + Math.hypot(...all[1])) / 2 / (PATCH * strong.xy * MPA * solid * tough)) * soft : 0;
      if (share <= Math.max(1 / this.brittle, worst.share)) continue;
      const found = this.#nearest(o, hit.at);
      if (found) worst = { share, ...found };
    }
    this.strainNow = worst.share;
    if (worst.share > this.load) Object.assign(this, { load: worst.share, worst });
    if (this.breaks && worst.share * this.brittle > 1 && this.bodies.length < this.data.parts.length + 40) this.#part(worst);
  }
  // The place where a crushed part comes apart: the section closest to the hit, else its closest joint.
  #nearest(o, at) {
    const mine = new Set(o.cells),
      p = turn(back(o.q), add(at, o.p, -1));
    const cuts = this.sections[o.part]
      .map((s) => ({ s, far: Math.abs(p[s.axis] - s.place), sides: [0, 1].map((k) => s.sides[k].filter((i) => mine.has(i))) }))
      .filter((c) => c.sides.every((cells) => cells.reduce((t, i) => t + this.solids[o.part][i].grams, 0) > Math.max(0.1, o.grams * 0.03)))
      .sort((a, b) => a.far - b.far);
    if (cuts.length) return { o, sides: cuts[0].sides, at, axis: cuts[0].s.axis, place: cuts[0].s.place };
    const near = this.joints.filter((j) => j.a === o || j.b === o).map((j) => ({ joint: j, at: this.spot(j.a, j.at[0]) }));
    return near.sort((a, b) => Math.hypot(...add(a.at, at, -1)) - Math.hypot(...add(b.at, at, -1)))[0];
  }
  // Two hands: so many N for each cm between the pulling hand and its goal, up to what strong arms manage. Yarden
  // wants to see the force grow before something gives, so a long way makes a little force.
  pulling() {
    if (!this.pins.length || !this.hand) return false;
    const chain = this.linked(this.hand.o);
    return this.pins.some((p) => chain.has(p.o));
  }
  pull() {
    const g = this.hand,
      at = g.spring ? this.spot(g.o, g.local) : A(g.h.translation()),
      d = add(g.goal, at, -1),
      L = Math.hypot(...d),
      newtons = Math.min(400, Math.max(0, L - (g.spring ? 0 : 0.5)) * (this.hook ? GIVE.lever : GIVE.pull));
    return newtons ? { at, newtons, f: d.map((x) => (x / L) * newtons * NEWTON) } : undefined;
  }
  #contacts(o) {
    const found = [];
    for (let i = 0; i < o.body.numColliders(); i++) {
      const c = o.body.collider(i);
      this.world.contactPairsWith(c, (other) =>
        this.world.contactPair(c, other, (m, flipped) => {
          const n = A(m.normal()),
            sign = flipped ? 1 : -1;
          for (let k = 0; k < m.numContacts(); k++) {
            const size = m.contactImpulse(k) / DT;
            if (!size) continue;
            const p = flipped ? m.localContactPoint2(k) : m.localContactPoint1(k);
            if (p) found.push({ cell: o.cells[i], at: add(turn(o.q, A(p)), o.p), f: n.map((x) => x * sign * size) });
          }
        }),
      );
    }
    return found;
  }
  #part({ o, sides, joint, at, axis, place }) {
    let pieces;
    this.broken++;
    if (joint) {
      this.world.removeImpulseJoint(joint.made, true);
      this.joints.splice(this.joints.indexOf(joint), 1);
    } else {
      const p = A(o.body.translation()),
        q = { ...o.body.rotation() },
        v = A(o.body.linvel()),
        w = A(o.body.angvel()),
        com = A(o.body.worldCom());
      const holds = [this.hand, ...this.pins].filter((g) => g?.o === o);
      const hinges = this.joints.filter((j) => j.a === o || j.b === o);
      this.joints = this.joints.filter((j) => !hinges.includes(j));
      this.partOf.delete(o.body.handle);
      this.world.removeRigidBody(o.body);
      this.bodies.splice(this.bodies.indexOf(o), 1);
      pieces = sides.map((cells) => {
        const x = this.#piece(o.part, cells, p, q);
        x.body.recomputeMassPropertiesFromColliders();
        const speed = add(v, cross(w, add(A(x.body.worldCom()), com, -1)));
        x.body.setLinvel(V(speed), true);
        x.body.setAngvel(V(w), true);
        x.v = speed;
        x.w = w;
        return x;
      });
      const side = (cell) => pieces.find((x) => x.cells.includes(cell)) || pieces[0];
      for (const j of hinges) this.#link(j.j, j.a === o ? side(j.cells[0]) : j.a, j.b === o ? side(j.cells[1]) : j.b);
      for (const g of holds) {
        const x = side(g.cell),
          at = this.spot(x, g.local);
        this.world.removeRigidBody(g.h);
        if (g === this.hand) this.hand = Object.assign(this.#hold(x, at), { goal: g.goal });
        else {
          // The same pin, so the page can go on showing it.
          Object.assign(g, this.#hold(x, at));
          g.rot = g.h.rotation();
          this.#tie(g);
        }
      }
    }
    this.onbreak?.({ at, joint: joint && !joint.j.section, slice: joint?.j.section && joint.j.a, o, pieces, axis, place });
  }

  // ---- for tests and the page ----
  // Degrees beyond a limit, per joint, from the real poses.
  over() {
    return this.joints.map(({ j, a, b }) => {
      if (j.spring) return 0;
      const r = mul(back(a.body.rotation()), b.body.rotation()),
        s = r.w < 0 ? -1 : 1;
      return Math.max(
        ...[['roll', r.x], ['pitch', r.y], ['yaw', r.z]].map(([k, v]) => {
          const deg = (2 * Math.asin(Math.max(-1, Math.min(1, v * s)))) / DEG,
            [lo, hi] = j[k] || [0, 0];
          return Math.max(deg - hi, lo - deg);
        }),
      );
    });
  }
  gaps() {
    return this.joints.map(({ j, a, b, at }) => {
      const d = add(this.spot(b, at[1]), this.spot(a, at[0]), -1);
      if (!j.slide) return Math.hypot(...d);
      // Along z it may slide. Only what goes beyond its ends is a gap.
      const own = turn(back(a.body.rotation()), d),
        past = Math.max(0, own[2] - j.slide[1] / 10, j.slide[0] / 10 - own[2]);
      return Math.hypot(own[0], own[1], past);
    });
  }
  speed() {
    return Math.max(...this.bodies.map((o) => Math.hypot(...A(o.body.linvel()))));
  }
  mass() {
    return this.bodies.reduce((s, o) => s + o.grams, 0);
  }
  asleep() {
    return !this.hand && this.bodies.every((o) => o.body.isSleeping() || !o.body.isEnabled()) && Object.values(this.things).every((b) => !b.isDynamic() || b.isSleeping());
  }
}

// Middle of the box around a solid, close enough to its center of weight.
const center = (h) => {
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  h.forEach((x, i) => {
    lo[i % 3] = Math.min(lo[i % 3], x);
    hi[i % 3] = Math.max(hi[i % 3], x);
  });
  return V(lo.map((x, k) => (x + hi[k]) / 2));
};
// Every cut of the tool, carried through the whole part, is a place where the part can break.
function sectionsOf(part) {
  if (!part.cuts) return [];
  const middle = part.hulls.map((h) => A(center(h)).map((x) => x / 1000));
  const planes = new Map();
  (function walk(t) {
    if (!Array.isArray(t)) return;
    planes.set(t[0] + ':' + t[1], [t[0], t[1] / 1000]);
    walk(t[2]);
    walk(t[3]);
  })(part.cuts);
  return [...planes.values()].map(([axis, place]) => {
    const sides = [[], []];
    middle.forEach((m, i) => sides[m[axis] < place ? 0 : 1].push(i));
    const low = new Set(sides[0]);
    const across = part.seams.filter(([i, j]) => low.has(i) !== low.has(j));
    // Join the seams that still exist: area in cm², middle, and the spread for bending.
    function measure(mine) {
      const list = across.filter(([i, j]) => mine.has(i) && mine.has(j));
      const area = list.reduce((s, x) => s + x[3], 0) / 100;
      if (!area) return;
      const at = [0, 1, 2].map((k) => list.reduce((s, x) => s + x[3] * x[4 + k], 0) / area / 1000);
      const sum = [0, 0, 0, 0, 0, 0];
      for (const x of list) {
        const d = [0, 1, 2].map((k) => x[4 + k] / 10 - at[k]);
        [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]].forEach(([a, b], k) => (sum[k] += (x[3] / 100) * (x[7 + k] / 100 + d[a] * d[b])));
      }
      const spread = (k) => Math.max(sum[k], area * 0.002); // a wall of 1.5 mm at least
      return {
        at,
        area,
        thick: Math.sqrt((12 * Math.min(...[0, 1, 2].filter((k) => k !== axis).map(spread))) / area),
        // Pull and shear over the area, and bending over the two directions in the section.
        stress(f, m) {
          const [u, v] = [0, 1, 2].filter((k) => k !== axis);
          const bend = (Math.abs(m[v]) * 2 * Math.sqrt(spread(u) / area)) / spread(u) + (Math.abs(m[u]) * 2 * Math.sqrt(spread(v) / area)) / spread(v);
          return Math.hypot(...f) / area + bend;
        },
      };
    }
    return { axis, place, sides, measure };
  }).filter((s) => s.sides[0].length && s.sides[1].length);
}
