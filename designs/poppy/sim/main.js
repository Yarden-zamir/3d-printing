import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sim, ready, euler, mul, turn, DT } from './physics.js';
import { THINGS, SPOTS } from './world.js';
import { geometry, solid } from './shapes.js';
import toy from 'toy';
await ready();
const $ = id => document.getElementById(id), v3 = (...a) => new THREE.Vector3(...a);
const renderer = new THREE.WebGLRenderer({ antialias: true }); document.body.prepend(renderer.domElement); const el = renderer.domElement;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xe9e1d5); scene.fog = new THREE.Fog(0xe9e1d5, 150, 420);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .55;
const cam = new THREE.PerspectiveCamera(36, 1, 1, 900); cam.up.set(0, 0, 1);
const orbit = new OrbitControls(cam, el); orbit.enableDamping = true; orbit.maxPolarAngle = 1.54; orbit.minDistance = 8; orbit.maxDistance = 260;
const sun = new THREE.DirectionalLight(0xfff1de, 2.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03; Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 10, far: 190 }); scene.add(sun, sun.target);
const table = new THREE.Mesh(new THREE.CircleGeometry(400, 64), new THREE.MeshStandardMaterial({ color: 0xded3c3, roughness: .95 })); table.receiveShadow = true; scene.add(table);

const sim = new Sim(toy), pick = [], black = new THREE.MeshStandardMaterial({ color: 0x1b1a1d, roughness: .36 }), red = new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: .45 });
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer, groups = {}, things = {};
for (const [n, d] of Object.entries(toy.bodies)) {
  const g = groups[n] = new THREE.Group(); scene.add(g);
  for (const m of d.meshes) { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(new Int16Array(bytes(m.v)), x => x / 1000), 3)); b.setIndex(new THREE.BufferAttribute(new Uint32Array(bytes(m.f)), 1)); const o = new THREE.Mesh(toCreasedNormals(b, .7), m.red ? red : black); o.castShadow = o.receiveShadow = true; o.userData.part = n; g.add(o); pick.push(o); }
}
for (const t of THINGS) if (t.parts.length) {
  const g = things[t.id] = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: t.color, roughness: .7, side: THREE.DoubleSide }); g.position.set(...SPOTS[t.id], 0); scene.add(g);
  for (const p of t.parts) { const o = new THREE.Mesh(geometry(p, 2), m); if (p.at && p.kind !== 'rod') { o.position.set(...p.at); if (p.rot) { const q = euler(...p.rot); o.quaternion.set(q.x, q.y, q.z, q.w); } } o.castShadow = o.receiveShadow = true; o.userData.thing = t.id; g.add(o); pick.push(o); }
  sim.addThing(t, SPOTS[t.id], solid);
}
const middle = () => { const p = sim.parts['link-2'], q = turn(p.rotation(), [7, 0, 1]), o = p.translation(); return v3(q[0] + o.x, q[1] + o.y, q[2] + o.z); };

// menu
let now = null, times = 0, fly = null; const buttons = {};
function lay(t) {
  if (now === t.id) times++; else { now = t.id; times = 0; } const p = things[t.id]?.position, spot = p ? [p.x, p.y] : SPOTS[t.id]; sim.dropOn(t, spot, times);
  for (const [k, b] of Object.entries(buttons)) b.classList.toggle('sel', k === t.id); const at = v3(spot[0], spot[1], t.top * .6), a = -2.15; fly = { at, from: at.clone().add(v3(Math.cos(a) * 42, Math.sin(a) * 42, 25)), t: 0 };
}
for (const t of THINGS) { const b = buttons[t.id] = document.createElement('button'); b.textContent = t.name; b.onclick = () => lay(t); $('things').append(b); }
let slow = false, paused = false;
$('slow').onclick = () => $('slow').classList.toggle('sel', slow = !slow); const pause = () => { $('pause').classList.toggle('sel', paused = !paused); }; $('pause').onclick = pause;
$('look').onclick = () => { const at = middle(); fly = { at, from: at.clone().add(cam.position.clone().sub(orbit.target).setLength(40)), t: 0 }; };
$('flip').onclick = () => { const p = middle(), t = THINGS.find(x => x.id === now); sim.place([p.x, p.y, Math.max(p.z, t?.top || 0) + 5], mul(euler(0, 0, t?.turn || 0), euler(Math.PI, 0, 0))); };

// taking hold
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), plane = new THREE.Plane(), hit = v3(); let drag = null; const keys = new Set();
const aim = e => { mouse.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.setFromCamera(mouse, cam); };
const under = e => { aim(e); return ray.intersectObjects(pick, false)[0]; };
el.addEventListener('pointerdown', e => {
  if (e.button || drag) return; const h = under(e); if (!h) return; fly = null; orbit.enabled = false; el.setPointerCapture(e.pointerId); el.className = 'hold'; const { part, thing } = h.object.userData;
  if (part) { sim.grab(part, h.point.toArray()); plane.setFromNormalAndCoplanarPoint(cam.getWorldDirection(v3()).negate(), h.point); drag = { part }; }
  else { plane.set(v3(0, 0, 1), -h.point.z); drag = { thing, off: h.point.clone().sub(things[thing].position), goal: things[thing].position.clone() }; }
}, true);
el.addEventListener('pointermove', e => { if (!drag) { if (e.pointerType === 'mouse' && !e.buttons) el.className = under(e) ? 'on' : ''; return; } aim(e); if (!ray.ray.intersectPlane(plane, hit)) return; if (drag.part) { if (sim.hand) sim.hand.goal = hit.toArray(); } else drag.goal.set(hit.x - drag.off.x, hit.y - drag.off.y, 0).clampLength(0, 150); });
const drop = () => { if (!drag) return; sim.release(); drag = null; orbit.enabled = true; el.className = ''; };
addEventListener('pointerup', drop); addEventListener('pointercancel', drop); addEventListener('blur', () => { drop(); keys.clear(); });
el.addEventListener('wheel', e => { if (!drag?.part || !sim.hand) return; e.preventDefault(); e.stopImmediatePropagation(); const d = -Math.sign(e.deltaY) * 1.4, n = cam.getWorldDirection(v3()).multiplyScalar(d); plane.translate(n); if (ray.ray.intersectPlane(plane, hit)) sim.hand.goal = hit.toArray(); }, { capture: true, passive: false });
addEventListener('keydown', e => { if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); pause(); } keys.add(e.code); }); addEventListener('keyup', e => keys.delete(e.code));
function twist(dt) {
  if (!sim.hand) return; const a = 2.2 * dt, f = cam.getWorldDirection(v3()), r = v3().crossVectors(f, cam.up).normalize(), t = (v, s) => sim.twist(v.toArray(), s * a);
  if (keys.has('KeyA')) t(v3(0, 0, 1), -1); if (keys.has('KeyD')) t(v3(0, 0, 1), 1); if (keys.has('KeyW')) t(r, -1); if (keys.has('KeyS')) t(r, 1); if (keys.has('KeyQ')) t(f, -1); if (keys.has('KeyE')) t(f, 1);
}
function slide() {                                                // a thing glides to the mouse, at most 60 cm/s
  for (const [id, g] of Object.entries(things)) { const b = sim.things[id]; if (drag?.thing === id) { const p = b.translation(), d = v3(drag.goal.x - p.x, drag.goal.y - p.y, 0); d.multiplyScalar(.03).clampLength(0, 60 * DT); b.setNextKinematicTranslation({ x: p.x + d.x, y: p.y + d.y, z: 0 }); } }
}
const size = () => { renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener('resize', size); size();
let last = performance.now(), rest = 0;
function frame(t) {
  const dt = Math.min((t - last) / 1000, .05); last = t;
  if (!paused) { twist(dt); rest += dt * (slow ? .15 : 1); const end = performance.now() + 24; while (rest >= DT) { slide(); sim.step(); rest -= DT; if (performance.now() > end) { rest = 0; break; } } }
  for (const [n, b] of Object.entries(sim.parts)) { const p = b.translation(), q = b.rotation(); groups[n].position.set(p.x, p.y, p.z); groups[n].quaternion.set(q.x, q.y, q.z, q.w); }
  for (const [id, g] of Object.entries(things)) { const p = sim.things[id].translation(); g.position.set(p.x, p.y, p.z); }
  if (fly) { fly.t += dt; const k = 1 - Math.exp(-dt * 5); orbit.target.lerp(fly.at, k); cam.position.lerp(fly.from, k); if (fly.t > 1.4) fly = null; }
  orbit.update(); const at = middle(); sun.target.position.copy(at); sun.position.copy(at).add(v3(-38, -46, 78)); renderer.render(scene, cam); requestAnimationFrame(frame);
}
orbit.addEventListener('start', () => { fly = null; });
cam.position.set(-46, -96, 62); orbit.target.set(0, -6, 2); lay(THINGS.find(t => t.id === 'forearm')); globalThis.poppy = { sim, cam, orbit, things, lay, THINGS };
requestAnimationFrame(frame);
