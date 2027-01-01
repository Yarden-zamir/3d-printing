import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { playModels, shapeKeys, stampOf, strengths } from '../tools/play-data.mjs';
import { check } from '../tools/play-check.mjs';
import { Sim, ready, DT, GIVE } from '../site/geometry/play/physics.js';
import { materialsFrom, materialFor } from '../site/geometry/play/materials.js';
import { piecesOf, about } from '../site/geometry/play/pieces.js';
import { solid } from '../site/geometry/play/shapes.js';
import { SPOTS, DESK, LOOSE, THINGS, BOTTLE } from '../site/geometry/play/world.js';

const { models, previews } = playModels();
const read = (id) => JSON.parse(readFileSync(`media/play/${id}.json`, 'utf8'));
const plastics = materialsFrom(strengths());
const bar = (joints = []) => ({
  // Two bars of 6 x 1 x 1 cm in line. Each is two solids with 100 mm² between them.
  size: [12.4, 1, 1], grams: 15, volume: 12,
  parts: [-3.1, 3.1].map((x, i) => ({
    name: 'bar-' + i, at: [x, 0, 0.5], grams: 7.5,
    hulls: [[-3000, 0], [0, 3000]].map(([a, b]) => [a, b].flatMap((u) => [-500, 500].flatMap((v) => [-500, 500].flatMap((w) => [u, v, w])))),
    cuts: [0, 0, 0, 1],
    seams: [[0, 1, 0, 100, 0, 0, 0, 0, 8.33, 8.33, 0, 0, 0]],
  })),
  joints,
});

test('every model has play data of exactly its public shape', () => {
  assert.deepEqual(readdirSync('media/play').sort(), models.map((m) => m.id + '.json').sort());
  for (const m of models) {
    const d = read(m.id);
    assert.equal(d.stamp, stampOf(m, previews), `Run node tools/play.mjs ${m.id}`);
    assert.deepEqual(d.shapes, shapeKeys(m, previews).map((k) => previews[k]), m.id);
    assert(d.grams > 0 && d.parts.length && d.parts.every((p) => p.hulls.length && p.grams > 0), m.id);
    assert(d.joints.every((j) => d.parts[j.a] && d.parts[j.b] && j.a !== j.b), m.id);
    assert(Math.abs(d.parts.reduce((s, p) => s + p.grams, 0) - d.grams) < 0.2, m.id);
  }
});
test('play data holds numbers and part names only', () => {
  const keys = new Set();
  (function walk(x) {
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      if (!Array.isArray(x)) keys.add(k);
      if (typeof v === 'string') assert.match(v, /^[a-z0-9-]{1,64}$/, v);
      walk(v);
    }
  })(models.map((m) => read(m.id)));
  const known = 'v stamp shapes scale pose q t size grams volume weighed pieces parts name at heading hulls cuts seams joints a b yaw pitch roll slide drag arm holds hang split piece axis ghost opener bar tab hand thickness made from to crack breaks crease'.split(' ');
  assert.deepEqual([...keys].filter((k) => !known.includes(k)), []);
});
test('pieces are numbered by their first triangle', () => {
  const { piece, count } = piecesOf(new Uint32Array([4, 5, 6, 0, 1, 2, 6, 5, 7, 2, 1, 3]), 8);
  assert.equal(count, 2);
  assert.deepEqual([...piece], [0, 1, 0, 1]);
});
// The long part. Each jointed model is a test of its own, so one failure names one model.
for (const m of models.filter((m) => read(m.id).joints.length))
  test(`${m.name} holds together on things, in the hand and after a fall`, async () => {
    assert.deepEqual((await check(read(m.id), { things: ['ball', 'box'] })).bad, []);
  });
test('a phone case lies, falls and stays whole', async () => {
  assert.deepEqual((await check(read('solstice'), { things: ['mug', 'box'] })).bad, []);
});
test('the check fails when joints are wrong', async () => {
  assert.deepEqual((await check(bar([{ a: 0, b: 1, at: [0, 0, 0.5], yaw: [-10, 10] }]), { things: [] })).bad, []);
  // Two joints that want the same part in two places.
  const loose = bar([{ a: 0, b: 1, at: [0, 0, 0.5], yaw: [40, 60] }]);
  loose.joints.push({ a: 0, b: 1, at: [0, 2, 0.5], yaw: [-60, -40] });
  assert.notEqual((await check(loose, { things: [] })).bad.length, 0);
});

const world = async (data, id = 'pla') => {
  await ready();
  const sim = new Sim(data, plastics.find((p) => p.id === id));
  sim.ground(DESK.half, DESK.at);
  return sim;
};
const run = (sim, seconds) => {
  for (let i = 0; i < seconds / DT; i++) sim.step();
};
test('limits keep their side: yaw about z, pitch about y, roll about x', async () => {
  for (const [name, axis] of [['roll', [1, 0, 0]], ['pitch', [0, 1, 0]], ['yaw', [0, 0, 1]]]) {
    const sim = await world(bar([{ a: 0, b: 1, at: [0, 0, 0.5], [name]: [-10, 40] }]));
    for (const [way, limit] of [[1, 40], [-1, -10]]) {
      sim.place([0, 0, 40]);
      const [a, b] = sim.bodies.map((o) => o.body);
      a.setBodyType(1, true);
      b.setGravityScale(0, true);
      for (let i = 0; i < 400; i++) {
        b.resetTorques(true);
        b.addTorque({ x: axis[0] * way * 4e4, y: axis[1] * way * 4e4, z: axis[2] * way * 4e4 }, true);
        sim.step();
      }
      const q = b.rotation(),
        deg = (2 * Math.asin(axis[0] * q.x + axis[1] * q.y + axis[2] * q.z) * 180) / Math.PI;
      assert(Math.abs(deg - limit) < 2, `${name} ${way}: ${deg.toFixed(1)}`);
    }
  }
});
test('a pull breaks the weaker thing, at about the force that it should', async () => {
  const pull = async (data, newtons, plastic) => {
    const sim = await world(data, plastic);
    sim.place([0, 0, 20]);
    run(sim, 0.02);
    const [a, b] = [sim.bodies[0], sim.bodies.at(-1)];
    sim.hold(a, sim.spot(a, [-3, 0, 0]));
    const at = sim.spot(b, [3, 0, 0]);
    sim.grab(b, at).goal = [at[0] + 0.5 + newtons / GIVE.pull, at[1], at[2]];
    run(sim, 0.5);
    return sim;
  };
  const joint = (holds) => bar([{ a: 0, b: 1, at: [0, 0, 0.5], yaw: [-10, 10], holds }]);
  assert.equal((await pull(joint(60), 40)).broken, 0);
  const apart = await pull(joint(60), 90);
  assert.equal(apart.broken, 1);
  assert.equal(apart.joints.length, 0);
  // A joint that holds, and a neck of 5 mm² in PLA: 48 MPa x 5 mm², a third of it at a sharp corner = 80 N.
  const neck = joint(1e6);
  for (const p of neck.parts) p.seams[0] = [0, 1, 0, 5, 0, 0, 0, 0, 0.4, 0.4, 0, 0, 0];
  assert.equal((await pull(neck, 50)).broken, 0);
  const snapped = await pull(neck, 130);
  assert(snapped.broken > 0);
  assert.equal(snapped.bodies.length, 2 + snapped.broken);
  assert(Math.abs(snapped.mass() - 15) < 1e-6, 'nothing is lost');
  snapped.place([0, 0, 20]);
  assert.equal(snapped.bodies.length, 2, 'mended');
});
// Yarden's real toy broke easily while the first version here hardly broke at all. These keep both ends honest.
const weight = async (id, plastic, high, piece = 0) => {
  const d = read(id),
    sim = await world(d, plastic),
    steel = LOOSE.find((t) => t.id === 'steel'),
    ball = sim.addThing(steel, [60, 0]);
  sim.place([...SPOTS.table, d.size[2] / 2 + 0.05]);
  run(sim, 0.3);
  const p = sim.bodies[piece].body.worldCom();
  ball.setTranslation({ x: p.x, y: p.y, z: d.size[2] + steel.z + high }, true);
  ball.setLinvel({ x: 0, y: 0, z: 0 }, true);
  run(sim, 0.7);
  return sim.broken;
};
test('1 kg of steel breaks a stiff print that lies on the desk, and not a soft case', async () => {
  for (const id of ['makerworld-2094802', 'makerworld-3784714']) assert((await weight(id, 'petg-esun-hs', 40)) > 0, id);
  // A chain gives way, so not every hit breaks it.
  const hits = [];
  for (const piece of [0, 3, 6, 9]) hits.push(await weight('makerworld-2825204', 'petg-esun-hs', 40, piece));
  assert(hits.some(Boolean), hits.join());
  assert.equal(await weight('solstice', 'tpu-ams', 30), 0);
  assert.equal(await weight('makerworld-3784714', 'petg-esun-hs', 1), 0, 'laid on gently');
});
test('the joint of a printed toy comes apart in strong hands', async () => {
  const d = read('makerworld-2825204'),
    sim = await world(d, 'petg-esun-hs');
  sim.place([0, 0, 30]);
  run(sim, 0.02);
  const [a, b] = [sim.bodies[0], sim.bodies.at(-1)];
  sim.hold(a, sim.spot(a, [0, 0, 0]));
  const at = sim.spot(b, [0, 0, 0]);
  const way = Math.sign(at[0] - a.body.translation().x);
  sim.grab(b, at).goal = [at[0] + way * (0.5 + 62 / GIVE.pull), at[1], at[2]];
  run(sim, 0.7);
  assert(sim.broken > 0);
});
test('nested rings slide to their ends and no further, whoever hangs on them', async () => {
  const d = read('makerworld-2034355'),
    sim = await world(d, 'pla');
  assert(d.joints.every((j) => j.slide[1] > 2 && j.slide[1] < 4), 'measured from the shape');
  sim.place([0, 0, 40]);
  const [handle, rim] = [sim.bodies[0], sim.bodies.at(-1)];
  const apart = () => handle.body.translation().z - rim.body.translation().z;
  const rest = apart(),
    room = d.joints.reduce((s, j) => s + j.slide[1], 0) / 10;
  sim.hold(handle, sim.spot(handle, [0, 0, 3]));
  run(sim, 2);
  assert(Math.abs(apart() - rest - room) < 0.3, 'it hangs open like an umbrella');
  assert(Math.max(...sim.gaps()) < 0.02);
  assert.equal(sim.broken, 0);
});
test('a joint that is measured from the shape is close to the one we designed', () => {
  // Poppy's own checks: free to 20 degrees, stops at 22.5 to 24.5. Her yaw is written down, the rest is measured.
  for (const j of read('poppy-axolotl').joints) {
    assert.deepEqual(j.yaw, [-22, 22]);
    assert(j.pitch[1] > 4 && j.pitch[1] < 45, String(j.pitch));
  }
});
test('a fall of 3 m lands as fast as it should', async () => {
  const sim = await world(read('plate'), 'pla');
  sim.breaks = false;
  sim.place([0, 0, 300]);
  let fastest = 0;
  for (let i = 0; i < 400; i++) {
    sim.step();
    fastest = Math.max(fastest, Math.abs(sim.bodies[0].body.linvel().z));
  }
  // 767 without air; the bodies have a little drag.
  assert(fastest > 720 && fastest < 775, `${fastest} cm/s`);
  const { z } = sim.bodies[0].body.translation();
  assert(z > 0 && z < 3, 'on the desk, not through it');
});
test('the bottle card opens or breaks where the 3D calculation says', async () => {
  const d = read('bottle-card');
  const lift = async (id, mm, release) => {
    const sim = await world(d, 'pla');
    sim.form({ thick: mm / d.thickness.made, material: plastics.find((p) => p.id === id) });
    let newtons;
    const hand = sim.hang({ at: BOTTLE.at, top: BOTTLE.top, release, open: (n) => (newtons = n) });
    const g = sim.grab(hand.o, hand.at);
    for (let i = 0; i < 1500 && !newtons && !sim.broken; i++) {
      g.goal = [hand.at[0], hand.at[1], hand.at[2] + i / 20];
      sim.step();
    }
    return { newtons, broken: sim.broken, grams: sim.mass() };
  };
  // designs/bottle-card/check3d.py: 2.0 mm of PLA is just enough for the hardest cap of 86 N.
  assert((await lift('pla', 2, 86)).newtons > 15);
  assert((await lift('pla', 1.7, 86)).broken);
  const usual = await lift('pla', 2, 60);
  assert(usual.newtons > 11 && usual.newtons < 18, String(usual.newtons));
  assert((await lift('pla', 1.4, 60)).broken);
  // A real credit card is 0.76 mm thick.
  assert((await lift('pla', 0.76, 34)).broken);
  const steel = await lift('steel', 0.76, 86);
  assert(steel.newtons && steel.grams > 12 && steel.grams < 32, JSON.stringify(steel));
});
test('a print bends as a beam of its material does', async () => {
  const d = read('bottle-card');
  // Held at one end, pressed at the other. In cm.
  const bend = async (id, newtons) => {
    const sim = await world(d, 'pla');
    sim.breaks = false;
    sim.form({ material: plastics.find((p) => p.id === id) });
    assert(sim.data.flex, id + ' bends');
    sim.place([0, 0, 60]);
    const end = sim.bodies.at(-1).body,
      start = end.translation().z;
    sim.hold(sim.bodies[0], sim.spot(sim.bodies[0], [0, 0, 0]));
    for (const o of sim.bodies) o.body.setGravityScale(0, true);
    for (let i = 0; i < 1200; i++) {
      for (const o of sim.bodies) o.body.resetForces(false);
      end.addForce({ x: 0, y: 0, z: -newtons * 1e5 }, true);
      sim.step();
    }
    const far = sim.data.parts.at(-1).at[0];
    const beam = sim.data.joints.reduce((s, j) => s + (newtons * 1e5 * (far - j.at[0]) ** 2) / j.spring[1], 0);
    return { real: start - end.translation().z, beam };
  };
  for (const [id, n] of [['pla', 3], ['tpu-ams', 0.3], ['tpu-95a', 0.05]]) {
    const { real, beam } = await bend(id, n);
    assert(Math.abs(real / beam - 1) < 0.25, `${id}: ${real.toFixed(2)} cm, beam ${beam.toFixed(2)} cm`);
  }
  // The same push bends TPU for AMS at least five times as far as PLA.
  assert((await bend('tpu-ams', 0.3)).real > 5 * (await bend('pla', 0.3)).real);
  const figure = await world(read('makerworld-3784714'), 'pla');
  assert(!figure.data.flex, 'a thick figure stays stiff');
});
test('laying a print down never breaks it', async () => {
  for (const [id, plastic] of [['makerworld-2825204', 'petg-esun-hs'], ['makerworld-2207601', 'pla'], ['solstice', 'pla']]) {
    const d = read(id),
      sim = await world(d, plastic);
    const use = THINGS.filter((t) => ['forearm', 'ball', 'books', 'laptop', 'table'].includes(t.id));
    for (const t of use) if (t.parts.length) sim.addThing(t, SPOTS[t.id], solid);
    for (const t of use) {
      sim.place([SPOTS[t.id][0] + (t.shift?.[0] || 0), SPOTS[t.id][1], t.top + d.size[2] / 2 + 0.1], about([0, 0, 1], t.turn), t.hang);
      run(sim, 1.5);
      assert.equal(sim.broken, 0, `${id} on ${t.name}`);
    }
  }
});
test('at rest the desk carries the weight, and a light print floats', async () => {
  const d = read('solstice'),
    sim = await world(d, 'tpu-ams');
  sim.place([...SPOTS.table, d.size[2] / 2 + 0.1]);
  run(sim, 2);
  assert(sim.load < 0.05 && sim.speed() < 0.5);
  sim.tank = { at: [0, 0], half: [20, 14], deep: 20 };
  const height = (volume) => {
    sim.data.volume = volume;
    sim.place([0, 0, 16]);
    run(sim, 3);
    return sim.bodies[0].body.worldCom().z;
  };
  assert(height(d.grams / 0.7) > 17);
  assert(height(d.grams / 1.25) < 3);
});
test('the plastic follows the filament names of the site', () => {
  for (const [text, id] of [['TPU TPU for AMS', 'tpu-ams'], ['TPU 95A HF', 'tpu-95a'], ['PETG PETG+HS', 'petg-esun-hs'], ['PLA Matte', 'pla'], ['', 'pla']]) assert.equal(materialFor(plastics, text).id, id);
});
