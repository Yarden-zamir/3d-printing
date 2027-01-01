// Lay a print on things, take it by its ends, shake it and let it fall. A joint must hold, stay in its limits and never explode.
//   node tools/play-check.mjs <id> [...]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Sim, ready, DT } from '../site/geometry/play/physics.js';
import { materialsFrom } from '../site/geometry/play/materials.js';
import { THINGS, SPOTS, DESK } from '../site/geometry/play/world.js';
import { solid } from '../site/geometry/play/shapes.js';
import { strengths } from './play-data.mjs';

export async function check(data, { material = 'pla', say = () => {}, things = ['forearm', 'box', 'ring', 'ball'] } = {}) {
  await ready();
  const sim = new Sim(data, materialsFrom(strengths()).find((m) => m.id === material));
  sim.breaks = false;
  // A print that bends has slices here, not the parts of its file.
  data = sim.data;
  sim.ground(DESK.half, DESK.at);
  const big = Math.max(...data.size) > 30,
    use = THINGS.filter((t) => t.parts.length && !big && things.includes(t.id));
  for (const t of use) sim.addThing(t, SPOTS[t.id], solid);
  const bad = [];
  let steps = 0;
  const start = performance.now();
  const run = (n) => {
    for (let i = 0; i < n; i++, steps++) sim.step();
  };
  const look = (name, rest) => {
    const gap = Math.max(0, ...sim.gaps()),
      // A hinge pin under 0.15 g is hidden in its joint and may wedge for a moment. Its gap still counts.
      over = Math.max(0, ...sim.over().filter((_, i) => Math.min(sim.joints[i].a.grams, sim.joints[i].b.grams) > 0.15)),
      speed = sim.speed(),
      low = Math.min(...sim.bodies.map((o) => o.body.translation().z));
    const faults = [
      !Number.isFinite(speed) && 'not a number',
      gap > 0.06 && `joint open by ${(gap * 10).toFixed(1)} mm`,
      over > (rest ? 8 : 30) && `${over.toFixed(0)} degrees beyond a limit`,
      rest && speed > 4 && `still moving at ${speed.toFixed(1)} cm/s`,
      low < -77 && 'fell through the floor',
      sim.bodies.length !== data.parts.length && 'lost a part',
    ].filter(Boolean);
    say(`${faults.length ? 'BAD' : 'ok '} ${name.padEnd(20)} speed ${speed.toFixed(2)} gap ${(gap * 10).toFixed(2)} mm over ${over.toFixed(1)} deg, load ${(sim.load * 100).toFixed(0)}% ${sim.worst?.joint ? 'joint ' + sim.worst.joint.j.b : sim.worst ? 'part ' + sim.worst.o.part : ''} ${faults.join(', ')}`);
    bad.push(...faults.map((f) => name + ': ' + f));
  };
  for (const t of [...use, THINGS.at(-1)]) {
    const [x, y] = SPOTS[t.id],
      [dx, dy] = t.shift || [0, 0];
    sim.place([x + dx, y + dy, t.top + data.size[2] / 2 + 0.5], undefined, t.hang);
    run(1200);
    look(t.name, true);
  }
  // The ends of the chain, or one corner of a single part.
  const ends = data.parts.map((_, i) => i).filter((i) => data.joints.filter((j) => j.a === i || j.b === i).length < 2);
  if (!ends.length) ends.push(0, data.parts.length - 1); // a ring of parts has no ends
  const heavy = (i) => data.parts[i].grams;
  for (const i of ends.sort((a, b) => heavy(b) - heavy(a)).slice(0, 2)) {
    sim.place([...SPOTS.table, data.size[2] / 2 + 0.3]);
    run(200);
    const o = sim.bodies[i],
      at = sim.spot(o, sim.solids[i][0].at),
      g = sim.grab(o, at);
    g.goal = [at[0], at[1], 32];
    run(500);
    for (let k = 0; k < 900; k++) {
      g.goal = [at[0] + 12 * Math.sin(k / 50), at[1] + 8 * Math.cos(k / 34), 32];
      if (k > 400) sim.twist([0, 0, 1], 0.005);
      run(1);
    }
    look('shaken by ' + data.parts[i].name, false);
    if (!sim.hand) bad.push(data.parts[i].name + ': slipped out of the hand');
    sim.release();
    run(1300);
    look('dropped', true);
  }
  const pace = (steps * DT * 1000) / (performance.now() - start);
  say(`${pace.toFixed(1)}x real time, ${sim.mass().toFixed(1)} g`);
  return { bad, pace, sim };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const id of process.argv.slice(2)) {
    console.log(id);
    const { bad } = await check(JSON.parse(readFileSync(new URL(`../media/play/${id}.json`, import.meta.url))), { say: (s) => console.log('  ' + s) });
    if (bad.length) process.exitCode = 1;
  }
