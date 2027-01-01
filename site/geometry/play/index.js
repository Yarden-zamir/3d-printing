// The playground: one print on a desk, in its own colors. Loaded only after somebody presses Play.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import table from 'play-materials';
import { decodePart } from '../codec.js';
import { piecesOf, splitPieces, turn, mul, about } from './pieces.js';
import { Sim, ready, euler, DT, DEG, FLOOR } from './physics.js';
import { THINGS, SPOTS, DESK, LOOSE, TANK, PERSON } from './world.js';
import { geometry, solid } from './shapes.js';
import { materialsFrom, materialFor } from './materials.js';

const v3 = (...a) => new THREE.Vector3(...a);
const materials = materialsFrom(table);

async function unpack(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  await MeshoptDecoder.ready;
  return decodePart(new Uint8Array(await new Response(stream).arrayBuffer()), MeshoptDecoder);
}

// One list of triangles for each part and color: corners and normals in the frame of the part, in cm.
// Faces that meet at less than 40 degrees look round, all others keep their edge.
function triangles(file, number, area, data) {
  const { positions, indices } = file,
    n = positions.length / 3,
    { q, t } = data.pose,
    turned = { x: q[0], y: q[1], z: q[2], w: q[3] };
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = turn(turned, [0, 1, 2].map((k) => positions[i * 3 + k] * data.scale));
    for (let k = 0; k < 3; k++) p[i * 3 + k] = v[k] + t[k];
  }
  const faces = indices.length / 3,
    flat = new Float32Array(faces * 3),
    size = new Float32Array(faces),
    first = new Uint32Array(n + 1);
  for (let f = 0; f < faces; f++) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[f * 3 + k] * 3);
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]],
      w = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const x = u[1] * w[2] - u[2] * w[1],
      y = u[2] * w[0] - u[0] * w[2],
      z = u[0] * w[1] - u[1] * w[0];
    size[f] = Math.hypot(x, y, z) || 1e-12;
    flat.set([x / size[f], y / size[f], z / size[f]], f * 3);
    for (let k = 0; k < 3; k++) first[indices[f * 3 + k] + 1]++;
  }
  for (let i = 0; i < n; i++) first[i + 1] += first[i];
  const around = new Uint32Array(indices.length),
    fill = first.slice();
  for (let i = 0; i < indices.length; i++) around[fill[indices[i]]++] = (i / 3) | 0;
  const pieces = data.pieces && splitPieces(piecesOf(indices, n), indices, data.split, (i) => p.subarray(i * 3, i * 3 + 3)).piece;
  const count = new Uint32Array(data.parts.length),
    owner = (f) => (pieces ? data.pieces[number][pieces[f]] : 0);
  for (let f = 0; f < faces; f++) count[owner(f)]++;
  const out = data.parts.map((_, i) => ({ area, corners: new Float32Array(count[i] * 9), normals: new Float32Array(count[i] * 9), high: new Float32Array(count[i] * 3), at: 0 }));
  const frames = data.parts.map((x) => [x.at, about([0, 0, 1], -(x.heading || 0) * DEG)]);
  for (let f = 0; f < faces; f++) {
    const o = out[owner(f)],
      [at, q] = frames[owner(f)];
    for (let k = 0; k < 3; k++) {
      const i = indices[f * 3 + k];
      let x = 0,
        y = 0,
        z = 0;
      for (let e = first[i]; e < first[i + 1]; e++) {
        const g = around[e] * 3;
        if (flat[g] * flat[f * 3] + flat[g + 1] * flat[f * 3 + 1] + flat[g + 2] * flat[f * 3 + 2] < 0.766) continue;
        x += flat[g] * size[g / 3];
        y += flat[g + 1] * size[g / 3];
        z += flat[g + 2] * size[g / 3];
      }
      const l = Math.hypot(x, y, z) || 1;
      o.corners.set(turn(q, [p[i * 3] - at[0], p[i * 3 + 1] - at[1], p[i * 3 + 2] - at[2]]), o.at * 3);
      o.normals.set(turn(q, [x / l, y / l, z / l]), o.at * 3);
      o.high[o.at++] = positions[i * 3 + 1];
    }
  }
  return out.map((o) => (o.corners.length ? o : undefined));
}
// Cut a list of triangles with a flat plane, as the break does.
function cut(list, axis, place) {
  const sides = [0, 1].map(() => ({ c: [], n: [], h: [] }));
  const corner = (i) => [...list.corners.subarray(i * 3, i * 3 + 3), ...list.normals.subarray(i * 3, i * 3 + 3), list.high[i]];
  const put = (s, ...corners) => {
    for (const c of corners) {
      sides[s].c.push(c[0], c[1], c[2]);
      sides[s].n.push(c[3], c[4], c[5]);
      sides[s].h.push(c[6]);
    }
  };
  // A little unevenness, so the edge looks torn and not sawn.
  const far = (c) => c[axis] - place - 0.05 * Math.sin(c[(axis + 1) % 3] * 23) * Math.cos(c[(axis + 2) % 3] * 19);
  for (let i = 0; i < list.high.length; i += 3) {
    let t = [corner(i), corner(i + 1), corner(i + 2)];
    const d = t.map(far),
      high = d.filter((x) => x >= 0).length;
    if (high === 0 || high === 3) {
      put(high ? 1 : 0, ...t);
      continue;
    }
    const alone = d.findIndex((x) => x >= 0 === (high === 1));
    t = [0, 1, 2].map((k) => t[(alone + k) % 3]);
    const e = [0, 1, 2].map((k) => d[(alone + k) % 3]);
    const mix = (a, b, k) => a.map((x, j) => x + (b[j] - x) * k);
    const ab = mix(t[0], t[1], e[0] / (e[0] - e[1])),
      ac = mix(t[0], t[2], e[0] / (e[0] - e[2]));
    const s = high === 1 ? 1 : 0;
    put(s, t[0], ab, ac);
    put(1 - s, ab, t[1], t[2], ab, t[2], ac);
  }
  return sides.map((s) => s.h.length && { area: list.area, corners: new Float32Array(s.c), normals: new Float32Array(s.n), high: new Float32Array(s.h) });
}

const button = (name, text, label) => `<button type="button" data-do="${name}"${label ? ` aria-label="${label}"` : ''}>${text}</button>`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// options: { model, source, palettes, material, shapes, address, choices, choose, again, closed }
// shapes are promises of the public parts. `choose(id)` opens another model in place of this one.
export async function play(options) {
  const { model, source } = options;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches,
    small = matchMedia('(max-width: 760px)').matches;
  const box = document.createElement('dialog');
  box.className = 'play';
  box.setAttribute('aria-label', 'Play with ' + model.name);
  box.innerHTML = `<canvas aria-label="A simulated desk with the print. The buttons below do everything that a pointer can do."></canvas>
    <header><div><h2>${esc(model.name)}</h2><p>${source.standalone ? '' : 'From a design by '}${source.url ? `<a href="${esc(source.url)}" target="_blank" rel="noreferrer">${esc(source.by)}</a>` : esc(source.by)} · ${esc(source.license)}</p></div>${options.choices?.length > 1 ? button('choose', 'Other model') : ''}${button('close', 'Close', 'Close the playground')}</header>
    <section class="play-choose" aria-label="Choose a model" hidden></section>
    <p class="play-wait" role="status">Getting the desk ready…</p>
    <section class="play-menu" hidden>
      <nav role="tablist">${['Put it on', 'Do', 'Material'].map((t, i) => `<button type="button" role="tab" data-tab="${i}" aria-selected="${!i}">${t}</button>`).join('')}</nav>
      <div class="play-group" data-group="0"></div>
      <div class="play-group" data-group="1" data-off>
        ${button('drop', 'Drop from 1 m')}${button('flip', 'Turn over')}${button('hold', 'Hold one end')}${button('steel', 'Drop 1 kg steel on it')}${button('brick', 'Drop a brick on it')}
        ${button('mend', 'Mend')}${button('slow', 'Slow motion')}${button('pause', 'Pause')}${button('person', 'See the person')}${button('look', 'Find the print')}</div>
      <div class="play-group" data-group="2" data-off>
        <div role="group" aria-label="Plastic">${materials.map((m) => `<button type="button" data-material="${m.id}">${m.name}</button>`).join('')}</div>
        <div role="group" aria-label="Breaking">${[['0', 'Never breaks'], ['1', 'Real strength'], ['6', 'Breaks easily']].map(([k, t]) => `<button type="button" data-break="${k}">${t}</button>`).join('')}</div></div>
      <p class="play-state" role="status"></p>
    </section>
    <footer><span class="play-keys"></span><span>A simulation with rough numbers. It promises nothing about strength, fit or grip.</span></footer>`;
  const $ = (s) => box.querySelector(s),
    canvas = $('canvas');
  document.body.append(box);
  box.showModal();
  let closed = false,
    stop = () => {};
  const end = () => {
    closed = true;
    removeEventListener('popstate', gone);
    stop();
    box.close();
    box.remove();
  };
  const close = (fromHistory) => {
    if (closed) return;
    end();
    options.closed?.();
    if (!fromHistory && history.state?.play) history.back();
  };
  const gone = () => close(true);
  // The Back button of a phone leaves the playground, not the page.
  history[options.again ? 'replaceState' : 'pushState']({ play: true }, '', options.address || location.href);
  addEventListener('popstate', gone);
  box.addEventListener('cancel', (e) => {
    e.preventDefault();
    if (!$('.play-choose').hidden) $('[data-do=choose]').click();
    else close();
  });
  $('[data-do=close]').onclick = () => close();
  const shelf = $('.play-choose');
  const shelve = (open) => {
    shelf.hidden = !open;
    $('[data-do=choose]').setAttribute('aria-expanded', String(open));
    $('[data-do=choose]').textContent = open ? 'Keep this one' : 'Other model';
  };
  if ($('[data-do=choose]')) {
    shelve(false);
    $('[data-do=choose]').onclick = () => {
      // The pictures load with the first look at the shelf.
      if (!shelf.firstChild)
        shelf.innerHTML = options.choices
          .map((c) => `<button type="button" data-model="${esc(c.id)}" aria-pressed="${c.id === model.id}"><img src="/${esc(c.image)}" alt="" loading="lazy" decoding="async"><b>${esc(c.name)}</b><small>${esc(c.by)}</small></button>`)
          .join('');
      shelve(shelf.hidden);
      if (!shelf.hidden) shelf.querySelector('[aria-pressed=true], button').focus();
    };
    shelf.onclick = (e) => {
      const id = e.target.closest('[data-model]')?.dataset.model;
      if (!id) return;
      if (id === model.id) return shelve(false);
      end();
      options.choose(id);
    };
  }
  try {
    const [data, files] = await Promise.all([
      fetch('/play/' + model.id + '.json') // with the login: a private copy of the site needs it
        .then((r) => {
        if (!r.ok) throw Error('No play data');
        return r.json();
      }),
      Promise.all(options.shapes).then((all) => Promise.all(all.map(unpack))),
      ready(),
    ]);
    if (data.v !== 1 || data.shapes.join() !== model.parts.join()) throw Error('Play data of another version');
    if (closed) return;
    stop = stage({ box, $, canvas, data, files, options, calm, small });
  } catch (error) {
    console.error(error);
    if (!closed) $('.play-wait').textContent = `The playground could not start. Close it and try again. (${String(error?.message || error).slice(0, 120)})`;
  }
}

function stage({ box, $, canvas, data, files, options, calm, small }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  Object.assign(renderer.shadowMap, { enabled: true, type: THREE.PCFShadowMap });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(),
    air = 0xe9e6de;
  scene.background = new THREE.Color(air);
  scene.fog = new THREE.Fog(air, 260, 900);
  const room = new THREE.PMREMGenerator(renderer);
  scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const cam = new THREE.PerspectiveCamera(36, 1, 1, 1600);
  cam.up.set(0, 0, 1);
  const orbit = new OrbitControls(cam, canvas);
  Object.assign(orbit, { enableDamping: !calm, maxPolarAngle: 1.56, minDistance: 6, maxDistance: 480, zoomToCursor: !small });
  const sun = new THREE.DirectionalLight(0xfff1de, 2.6),
    reach = Math.max(34, ...data.size) + 6;
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  Object.assign(sun.shadow, { bias: -0.0004, normalBias: 0.03 });
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 10, far: 260 });
  scene.add(sun, sun.target);

  // the room
  const paint = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, ...more });
  const add = (g, m, at, parent = scene) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(...at);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const wood = paint(0xd6c4a6, { roughness: 0.85 });
  const [hx, hy] = DESK.half,
    [dx, dy] = DESK.at;
  add(new THREE.BoxGeometry(hx * 2, hy * 2, 3.6), wood, [dx, dy, -1.8]).castShadow = false;
  for (const x of [-1, 1]) for (const y of [-1, 1]) add(new THREE.BoxGeometry(6, 6, -FLOOR - 3.6), wood, [dx + x * (hx - 6), dy + y * (hy - 6), (FLOOR - 3.6) / 2]);
  add(new THREE.CircleGeometry(900, 48), paint(0xcfcac0, { roughness: 1 }), [0, 0, FLOOR]);
  const shape = (p, m, parent) => {
    const o = add(geometry(p, 2), m, p.kind === 'rod' ? [0, 0, 0] : p.at, parent);
    if (p.rot) o.quaternion.copy(euler(...p.rot));
    return o;
  };
  const person = new THREE.Group();
  person.position.set(...PERSON.at, 0);
  scene.add(person);
  for (const p of PERSON.parts) shape(p, paint(p.color, { roughness: 0.9 }), person);

  // the print
  const start = materialFor(materials, options.material);
  const sim = new Sim(data, { ...start });
  sim.ground(DESK.half, DESK.at);
  sim.addThing(PERSON, PERSON.at, solid);
  delete sim.things.person;
  const big = Math.max(data.size[0], data.size[1]) > 30;
  const use = THINGS.filter((t) => !big || t.id === 'table');
  const things = {},
    loose = {};
  for (const t of [...(big ? [] : THINGS), ...LOOSE]) {
    if (!t.parts.length) continue;
    const g = ((t.grams ? loose : things)[t.id] = new THREE.Group()),
      m = paint(t.color, { side: THREE.DoubleSide, ...(t.metal && { metalness: 1, roughness: 0.25 }) }),
      at = t.spot || SPOTS[t.id];
    if (big && t.grams) at[0] = 74; // room for a large print
    scene.add(g);
    for (const p of t.parts) shape(p, m, g);
    sim.addThing(t, at, solid);
  }
  if (!big) {
    const { at, half, high, deep } = TANK,
      glass = { kind: 'box', r: 0.1 },
      walls = [-1, 1].flatMap((s) => [
        { ...glass, at: [s * (half[0] + 0.3), 0, high / 2], size: [0.6, half[1] * 2 + 1.2, high] },
        { ...glass, at: [0, s * (half[1] + 0.3), high / 2], size: [half[0] * 2, 0.6, high] },
      ]);
    sim.addThing({ id: 'water', parts: walls }, at, solid);
    delete sim.things.water;
    sim.tank = TANK;
    const clear = new THREE.MeshStandardMaterial({ color: 0xbfe0e6, transparent: true, opacity: 0.22, roughness: 0.05, depthWrite: false });
    for (const w of walls) add(new THREE.BoxGeometry(...w.size), clear, [at[0] + w.at[0], at[1] + w.at[1], w.at[2]]).castShadow = false;
    const water = new THREE.MeshStandardMaterial({ color: 0x3f9bb5, transparent: true, opacity: 0.42, roughness: 0.08, depthWrite: false });
    add(new THREE.BoxGeometry(half[0] * 2, half[1] * 2, deep), water, [...at, deep / 2]).castShadow = false;
    use.splice(-1, 0, { id: 'water', name: 'Water', top: high + 1, turn: 0 });
    SPOTS.water = at;
  }
  const skins = options.palettes.map((palette) => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.48, side: THREE.DoubleSide, vertexColors: palette.length > 1 });
    if (palette.length < 2) m.color.setRGB(...palette[0].map((c) => c / 255), THREE.SRGBColorSpace);
    return m;
  });
  const parts = data.parts.map(() => []);
  files.forEach((file, i) => triangles(file, i, options.model.areas ? i : 0, data).forEach((list, k) => list && parts[k].push(list)));
  const span = files.reduce(([lo, hi], f) => {
    for (let i = 1; i < f.positions.length; i += 3) (lo = Math.min(lo, f.positions[i])), (hi = Math.max(hi, f.positions[i]));
    return [lo, hi];
  }, [1, -1]);
  function dress(o, lists) {
    const g = new THREE.Group();
    g.userData.lists = lists;
    for (const list of lists) {
      const b = new THREE.BufferGeometry(),
        palette = options.palettes[list.area];
      b.setAttribute('position', new THREE.BufferAttribute(list.corners, 3));
      b.setAttribute('normal', new THREE.BufferAttribute(list.normals, 3));
      if (palette.length > 1) {
        const stops = palette.map((c) => new THREE.Color().setRGB(...c.map((x) => x / 255), THREE.SRGBColorSpace)),
          colors = new Float32Array(list.high.length * 3),
          c = new THREE.Color();
        list.high.forEach((h, i) => {
          const d = ((span[1] - h) / (span[1] - span[0])) * (stops.length - 1),
            k = Math.min(stops.length - 2, Math.max(0, Math.floor(d)));
          c.lerpColors(stops[k], stops[k + 1], d - k).toArray(colors, i * 3);
        });
        b.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      }
      const mesh = new THREE.Mesh(b, skins[list.area]);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
    }
    scene.add(g);
    o.look = g;
  }
  const undress = (g) => {
    scene.remove(g);
    for (const m of g.children) m.geometry.dispose();
  };
  const whole = new Map();
  function place(at, q, hang) {
    for (const o of sim.bodies) if (o.look && ![...whole.values()].includes(o.look)) undress(o.look);
    for (const g of whole.values()) g.visible = false;
    sim.place(at, q, hang);
    sim.bodies.forEach((o, i) => {
      if (whole.has(i)) (o.look = whole.get(i)).visible = true;
      else {
        dress(o, parts[i]);
        whole.set(i, o.look);
      }
    });
    wake();
  }
  sim.onbreak = ({ joint, o, pieces, axis, place: at }) => {
    if (pieces) {
      const halves = o.look.userData.lists.map((l) => cut(l, axis, at));
      if (![...whole.values()].includes(o.look)) undress(o.look);
      else o.look.visible = false;
      pieces.forEach((x, k) => dress(x, halves.map((h) => h[k]).filter(Boolean)));
    }
    tell(joint ? 'A joint came apart.' : 'It broke. Mend puts it back together.');
  };

  // the menu
  const state = { now: 'table', times: 0, slow: false, paused: false, fly: undefined };
  const tell = (text) => ($('.play-state').textContent = text || '\u00a0');
  const mark = (selector, on) => box.querySelectorAll(selector).forEach((b) => b.setAttribute('aria-pressed', String(on(b))));
  const middle = () => {
    const t = [0, 0, 0];
    let sum = 0;
    for (const o of sim.bodies) {
      const c = o.body.worldCom();
      [c.x, c.y, c.z].forEach((x, k) => (t[k] += x * o.grams));
      sum += o.grams;
    }
    return v3(...t.map((x) => x / sum));
  };
  const close = Math.max(26, Math.max(...data.size) * 2.3) * (small ? 1.75 : 1);
  function look(at, far = close, angle = -2.15, rise = 0.55) {
    const from = at.clone().add(v3(Math.cos(angle), Math.sin(angle), rise).setLength(far));
    if (calm) {
      orbit.target.copy(at);
      cam.position.copy(from);
    } else state.fly = { at, from, t: 0 };
    wake();
  }
  // In the calm version the print lies still when you see it.
  const settle = () => {
    if (calm) for (let i = 0; i < 480; i++) sim.step();
  };
  function lay(id, lift = 0.1, q) {
    const t = use.find((x) => x.id === id) || use.at(-1);
    state.times = state.now === t.id && !q ? state.times + 1 : 0;
    state.now = t.id;
    for (const x of LOOSE) put(x.id, [...x.spot, x.z]);
    const g = things[t.id]?.position,
      [x, y] = g ? [g.x, g.y] : SPOTS[t.id],
      [sx, sy] = t.shift || [0, 0];
    place([x + sx, y + sy, t.top + lift + data.size[2] / 2], q || about([0, 0, 1], t.turn + (state.times * Math.PI) / 2), state.times % 2 || q ? 0 : t.hang);
    settle();
    mark('[data-thing]', (b) => b.dataset.thing === t.id);
    look(v3(x + sx, y + sy, t.top * 0.6 + (calm ? 0 : lift * 0.3)), close + lift * 1.1);
    tell('');
  }
  $('[data-group="0"]').innerHTML = use.map((t) => `<button type="button" data-thing="${t.id}">${t.name}</button>`).join('');
  box.querySelectorAll('[data-thing]').forEach((b) => (b.onclick = () => lay(b.dataset.thing)));
  box.querySelectorAll('[data-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        box.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
        box.querySelectorAll('[data-group]').forEach((x) => x.toggleAttribute('data-off', x.dataset.group !== b.dataset.tab));
      }),
  );
  function put(id, [x, y, z]) {
    const b = sim.things[id],
      still = { x: 0, y: 0, z: 0 };
    b.setTranslation({ x, y, z }, true);
    b.setRotation({ ...still, w: 1 }, true);
    b.setLinvel(still, true);
    b.setAngvel(still, true);
  }
  // A curled or broken print has nothing in its middle. So aim at one of its pieces, more often at a heavy one.
  function above() {
    let pick = Math.random() * sim.mass();
    const o = sim.bodies.find((x) => (pick -= x.grams) <= 0) || sim.bodies[0],
      s = o.cells.map((i) => sim.solids[o.part][i]).sort((a, b) => b.grams - a.grams)[0];
    return v3(...sim.spot(o, s.at));
  }
  const throwOn = (id) => {
    const t = LOOSE.find((x) => x.id === id),
      at = above(),
      high = Math.max(...sim.bodies.map((o) => o.body.worldCom().z)) + data.size[2] + t.z + 30;
    put(id, [at.x, at.y, high]);
    look(at, close * 1.3);
  };
  let chooseEnd = false;
  const does = {
    drop: () => lay('table', 100, mul(about([0, 0, 1], Math.random() * 6), about([0.6, 0.8, 0], 0.5 + Math.random()))),
    flip: () => {
      const at = middle(),
        t = THINGS.find((x) => x.id === state.now);
      place([at.x, at.y, Math.max(at.z, t?.top || 0) + data.size[2] / 2 + 2], mul(about([0, 0, 1], t?.turn || 0), about([1, 0, 0], Math.PI)));
      settle();
    },
    hold: () => {
      if (sim.pin) {
        sim.unpin();
        chooseEnd = false;
      } else chooseEnd = !chooseEnd;
      tell(chooseEnd ? 'Tap the end that should stay. Then pull the other end.' : '');
    },
    steel: () => throwOn('steel'),
    brick: () => throwOn('brick'),
    mend: () => {
      state.times--;
      lay(state.now);
    },
    slow: () => (state.slow = !state.slow),
    pause: () => (state.paused = !state.paused),
    person: () => look(v3(8, 96, 14), small ? 480 : 330, -1.75, 0.24),
    look: () => look(middle()),
  };
  for (const [name, f] of Object.entries(does))
    $(`[data-do=${name}]`).onclick = () => {
      f();
      refresh();
      wake();
    };
  function refresh() {
    mark('[data-do=slow]', () => state.slow);
    mark('[data-do=pause]', () => state.paused);
    mark('[data-do=hold]', () => chooseEnd || !!sim.pin);
    mark('[data-material]', (b) => b.dataset.material === sim.material.id);
    mark('[data-break]', (b) => b.dataset.break === String(sim.breaks ? sim.brittle : 0));
  }
  box.querySelectorAll('[data-material]').forEach(
    (b) =>
      (b.onclick = () => {
        sim.material = materials.find((m) => m.id === b.dataset.material);
        state.times--;
        lay(state.now);
        refresh();
      }),
  );
  box.querySelectorAll('[data-break]').forEach(
    (b) =>
      (b.onclick = () => {
        sim.breaks = b.dataset.break !== '0';
        sim.brittle = Number(b.dataset.break) || 1;
        refresh();
      }),
  );
  refresh();
  const touch = matchMedia('(pointer: coarse)').matches;
  const help = touch
    ? 'Drag the print to lift it. A second finger turns it. Drag the desk to look around.'
    : 'Drag the print to lift it. Wheel: nearer or farther. A D W S Q E: turn it. Drag the desk to look around.';
  $('.play-keys').textContent = help;

  // hands
  const ray = new THREE.Raycaster(),
    spot = new THREE.Vector2(),
    plane = new THREE.Plane(),
    hit = v3(),
    keys = new Set();
  let drag, second;
  const aim = (e) => {
    const r = canvas.getBoundingClientRect();
    spot.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(spot, cam);
  };
  const facing = () => cam.getWorldDirection(v3());
  function down(e) {
    if (drag) {
      // A second finger turns what the first one holds.
      second ||= { id: e.pointerId, x: e.clientX, y: e.clientY };
      e.stopImmediatePropagation();
      return;
    }
    if (e.button) return;
    aim(e);
    const { origin: o, direction: d } = ray.ray;
    const found = sim.find(o.toArray(), d.toArray());
    if (!found) return;
    const point = o.clone().addScaledVector(d, found.far);
    e.stopImmediatePropagation();
    if (found.o && chooseEnd) {
      sim.hold(found.o, point.toArray());
      chooseEnd = false;
      tell('That end stays. Now pull the other one.');
      refresh();
      wake();
      return;
    }
    state.fly = undefined;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('holding');
    if (found.o || loose[found.thing]) {
      if (found.o) sim.grab(found.o, point.toArray());
      else sim.grabThing(found.thing, point.toArray());
      plane.setFromNormalAndCoplanarPoint(facing().negate(), point);
      drag = { id: e.pointerId };
    } else {
      const g = things[found.thing];
      plane.set(v3(0, 0, 1), -point.z);
      drag = { id: e.pointerId, thing: found.thing, off: point.clone().sub(g.position), goal: g.position.clone() };
    }
    wake();
  }
  function move(e) {
    if (!drag) return;
    e.stopImmediatePropagation();
    wake();
    if (e.pointerId === second?.id) {
      const side = v3().crossVectors(facing(), cam.up).normalize();
      sim.twist([0, 0, 1], (e.clientX - second.x) * 0.012);
      sim.twist(side.toArray(), (e.clientY - second.y) * 0.012);
      Object.assign(second, { x: e.clientX, y: e.clientY });
      return;
    }
    if (e.pointerId !== drag.id) return;
    aim(e);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    if (drag.thing) drag.goal.set(Math.max(dx - hx, Math.min(dx + hx, hit.x - drag.off.x)), Math.max(dy - hy, Math.min(dy + hy, hit.y - drag.off.y)), 0);
    else if (sim.hand) sim.hand.goal = [hit.x, hit.y, Math.max(hit.z, hit.x ** 2 + hit.y ** 2 < 200 ** 2 ? 0.3 : FLOOR)];
  }
  function up(e) {
    if (e?.pointerId !== undefined && e.pointerId === second?.id) return (second = undefined);
    if (!drag || (e?.pointerId !== undefined && e.pointerId !== drag.id)) return;
    sim.release();
    drag = second = undefined;
    canvas.classList.remove('holding');
    wake();
  }
  canvas.addEventListener('pointerdown', down, true);
  canvas.addEventListener('pointermove', move, true);
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, up, true);
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!drag || !sim.hand) return wake();
      e.preventDefault();
      e.stopImmediatePropagation();
      plane.translate(facing().multiplyScalar(-Math.sign(e.deltaY) * 1.4));
      if (ray.ray.intersectPlane(plane, hit)) sim.hand.goal = hit.toArray();
    },
    { capture: true, passive: false },
  );
  box.addEventListener('keydown', (e) => keys.add(e.code));
  box.addEventListener('keyup', (e) => keys.delete(e.code));
  function twist(dt) {
    if (!sim.hand || !keys.size) return;
    const f = facing(),
      side = v3().crossVectors(f, cam.up).normalize();
    for (const [key, axis, s] of [['KeyA', v3(0, 0, 1), -1], ['KeyD', v3(0, 0, 1), 1], ['KeyW', side, -1], ['KeyS', side, 1], ['KeyQ', f, -1], ['KeyE', f, 1]])
      if (keys.has(key)) sim.twist(axis.toArray(), s * 2.2 * dt);
  }
  function slide() {
    if (!drag?.thing) return;
    const b = sim.things[drag.thing],
      p = b.translation(),
      d = v3(drag.goal.x - p.x, drag.goal.y - p.y, 0).multiplyScalar(14 * DT).clampLength(0, 60 * DT);
    b.setNextKinematicTranslation({ x: p.x + d.x, y: p.y + d.y, z: 0 });
  }

  // the clock
  let raf,
    last = 0,
    rest = 0,
    quiet = 0,
    shown = 0;
  function wake() {
    quiet = 0;
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function size() {
    const w = box.clientWidth,
      h = box.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.75 : 2));
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    // Keep the print in the free middle, above the menu of a phone or beside that of a desktop.
    if (small) cam.setViewOffset(w, h, 0, h * 0.1, w, h);
    else cam.setViewOffset(w, h, -w * 0.08, 0, w, h);
    cam.updateProjectionMatrix();
    wake();
  }
  const pose = (g, b) => {
    g.position.copy(b.translation());
    g.quaternion.copy(b.rotation());
  };
  function frame(t) {
    const dt = Math.min((t - last) / 1000, 0.05);
    last = t;
    if (!state.paused) {
      twist(dt);
      rest += dt * (state.slow ? 0.15 : 1);
      // A slow phone gets slow motion, never a growing backlog.
      const end = performance.now() + 20;
      while (rest >= DT) {
        slide();
        sim.step();
        rest -= DT;
        if (performance.now() > end) rest = 0;
      }
    }
    for (const o of sim.bodies) pose(o.look, o.body);
    for (const list of [things, loose]) for (const [id, g] of Object.entries(list)) pose(g, sim.things[id]);
    if (state.fly) {
      const f = state.fly,
        k = 1 - Math.exp(-dt * 4.5);
      f.t += dt;
      orbit.target.lerp(f.at, k);
      cam.position.lerp(f.from, k);
      if (f.t > 1.6) state.fly = undefined;
    }
    const turned = orbit.update();
    const at = middle();
    sun.target.position.copy(at);
    sun.position.copy(at).add(v3(-48, -58, 98));
    renderer.render(scene, cam);
    if (t - shown > 250 && sim.load > 0.02 && !sim.broken) {
      shown = t;
      const share = `${Math.round(Math.min(sim.load * sim.brittle, 99) * 100)}% of what it holds`,
        pull = sim.pulling() && sim.pull();
      tell(pull ? `You pull with about ${Math.round(pull.newtons / 5) * 5} N, as if ${(pull.newtons / 9.81).toFixed(1)} kg hung on it. Highest load: about ${share}` : `Highest load so far: about ${share}`);
    }
    // Rest the processor of a phone when nothing moves.
    quiet = turned || state.fly || drag || !(state.paused || sim.asleep()) ? 0 : quiet + 1;
    raf = quiet < 30 ? requestAnimationFrame(frame) : undefined;
  }
  orbit.addEventListener('start', () => {
    state.fly = undefined;
    wake();
  });
  orbit.addEventListener('change', wake);
  const watch = new ResizeObserver(size);
  watch.observe(box);
  const hidden = () => {
    last = performance.now();
  };
  document.addEventListener('visibilitychange', hidden);
  canvas.addEventListener('webglcontextlost', () => tell('The graphics stopped. Close and press Play again.'));

  // Begin at the person, then come near. The size of things is clear before the play starts.
  cam.position.set(-150, -250, 120);
  orbit.target.set(6, 90, 10);
  size();
  lay('table');
  state.times = 0;
  if (small) tell(help);
  $('.play-wait').remove();
  $('.play-menu').hidden = false;
  box.playground = { sim, cam, orbit, lay, does, things, loose, middle, flying: () => !!state.fly, resting: () => raf === undefined };
  return () => {
    cancelAnimationFrame(raf);
    raf = -1; // nothing may start it again
    watch.disconnect();
    document.removeEventListener('visibilitychange', hidden);
    orbit.dispose();
    scene.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    room.dispose();
    scene.environment.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    sim.world.free();
  };
}
