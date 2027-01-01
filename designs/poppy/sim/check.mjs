// Lay her on every thing and let her be taken by the tail. node designs/poppy/sim/check.mjs [flame]
import { readFileSync } from 'node:fs';
import { Sim, ready, LIMITS, DEG } from './physics.js'; import { THINGS, SPOTS } from './world.js'; import { solid } from './shapes.js';
await ready(); const toy = JSON.parse(readFileSync(new URL(`../out/sim/${process.argv[2] || 'flame'}.json`, import.meta.url))); let bad = 0;
const sim = new Sim(toy); for (const t of THINGS) if (t.parts.length) sim.addThing(t, SPOTS[t.id], solid);
const look = (name, still) => {
  const gap = Math.max(...sim.gaps()), over = Math.max(...sim.angles().map(({ kind, deg }) => Math.max(deg - LIMITS[kind][1] / DEG, LIMITS[kind][0] / DEG - deg))), v = sim.speed(), z = Math.min(...Object.values(sim.parts).map(b => b.translation().z)), ok = Number.isFinite(v) && gap < .05 && over < 6 && (!still || v < 3);
  bad += !ok; const h = sim.parts.head.translation(); console.log(ok ? 'ok  ' : 'BAD ', name.padEnd(30), `speed ${v.toFixed(2)} gap ${gap.toFixed(3)} over ${over.toFixed(1)}° feet ${sim.feet().filter(f => f[1]).length}/4  spine ${sim.angles().filter(a => a.kind === 'spine').map(a => a.deg.toFixed(0)).join(' ')}  arms ${sim.angles().filter(a => a.kind === 'arm').map(a => a.deg.toFixed(0)).join(' ')}`); };
let steps = 0; const t0 = performance.now(), run = n => { for (let i = 0; i < n; i++, steps++) sim.step(); };
const half = process.argv[3]; for (const t of THINGS.filter((_, i) => !half || i % 2 == half)) for (const k of [0, 1]) { sim.dropOn(t, SPOTS[t.id], k); run(1440); const on = sim.parts['link-2'].translation(); look(t.id + (Math.hypot(sim.parts['link-2'].localCom().x) && on.z > t.top - 3.5 ? ' (on it)' : ' (fell)') + (k ? ' crosswise' : ''), true); }
for (const part of half === '1' ? [] : ['link-7', 'head', 'arm-0-L']) {
  sim.dropOn(THINGS.at(-1), SPOTS.table); run(400); const p = sim.parts[part].translation(), at = { 'link-7': [18, 0, 1], head: [2, 0, 1.5], 'arm-0-L': [5, 3.8, .5] }[part], o = [SPOTS.table[0] - 7.4 + at[0], SPOTS.table[1] + at[1], p.z + at[2]];
  const g = sim.grab(part, o); g.goal = [o[0], o[1], 26]; run(800); look('lift by ' + part, false); const held = !!sim.hand;
  if (held) for (let i = 0; i < 960; i++) { g.goal = [o[0] + 12 * Math.sin(i / 50), o[1] + 8 * Math.cos(i / 34), 26]; if (i > 400) sim.twist([0, 0, 1], .005); run(1); } look('shake ' + part + (held && sim.hand ? '' : ' (let go!)'), false); bad += !(held && sim.hand); sim.release(); run(1200); look('let fall', true);
}
console.log(`middle ${sim.middle.toFixed(4)} cm, ${(1000 * steps / (performance.now() - t0) / 480).toFixed(1)}x real time, ${sim.mass().toFixed(0)} g`); console.log(bad ? `${bad} bad` : 'all fine'); process.exit(bad ? 1 : 0);
