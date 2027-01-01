// The playground: one print on a desk, in its own colors. Loaded only after somebody presses Play.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import table from 'play-materials';
import { decodePart } from '../codec.js';
import { piecesOf, splitPieces, turn, mul, about } from './pieces.js';
import { Sim, ready, DT, DEG, FLOOR } from './physics.js';
import { THINGS, SPOTS, DESK, LOOSE, TANK, PERSON, BOTTLE, CAP } from './world.js';
import { solid } from './shapes.js';
import { makeRoom, plastic } from './room.js';
import { makeMarks } from './marks.js';
import { icon, HELP, KEYS } from './controls.js';
import { materialsFrom, materialFor } from './materials.js';

const v3 = (...a) => new THREE.Vector3(...a);
const materials = materialsFrom(table);

async function unpack(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  await MeshoptDecoder.ready;
  return decodePart(new Uint8Array(await new Response(stream).arrayBuffer()), MeshoptDecoder);
}

// One list of triangles for each part and color: corners and normals in the frame of the part, in cm.
// Faces that meet at less than 40 degrees look round, all others keep their edge. `crease` sets another angle.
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
  const round = Math.cos((data.crease || 40) * DEG),
    faces = indices.length / 3,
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
        if (flat[g] * flat[f * 3] + flat[g + 1] * flat[f * 3 + 1] + flat[g + 2] * flat[f * 3 + 2] < round) continue;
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
function cut(list, axis, place, rough = 0.05) {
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
  const far = (c) => c[axis] - place - rough * Math.sin(c[(axis + 1) % 3] * 23) * Math.cos(c[(axis + 2) % 3] * 19);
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
  const tool = (name, text, key) => `<button type="button" data-do="${name}" title="${text}${key ? ` (${key})` : ''}">${icon(name)}<span>${text}</span></button>`;
  box.innerHTML = `<canvas tabindex="0" aria-label="A simulated desk with the print. Press Space to pick the print up, or the question mark for all keys."></canvas>
    <header><div><h2>${esc(model.name)}</h2><p>${source.standalone || !source.url ? '' : 'From a design by '}${source.url ? `<a href="${esc(source.url)}" target="_blank" rel="noreferrer">${esc(source.by)}</a>` : esc(source.by)} · ${esc(source.license)}</p></div>${options.choices?.length > 1 ? button('choose', 'Other model') : ''}${button('help', '?', 'Keys and gestures')}${button('close', 'Close', 'Close the playground')}</header>
    <section class="play-choose" aria-label="Choose a model" hidden></section>
    <p class="play-wait" role="status">Getting the desk ready…</p>
    <section class="play-menu" hidden>
      <nav role="tablist">${['Lay it on', 'Tools', 'Material'].map((t, i) => `<button type="button" role="tab" data-tab="${i}" aria-selected="${!i}">${t}</button>`).join('')}</nav>
      <div class="play-side">
        <div class="play-group" data-group="0"><h3>Lay it on</h3><div class="play-things"></div></div>
        <div class="play-group" data-group="2" data-off><h3>Material</h3>
          <div role="group" aria-label="Material">${materials.map((m) => `<button type="button" data-material="${m.id}">${m.name}</button>`).join('')}</div>
          <h3>Strength</h3>
          <div role="group" aria-label="Breaking">${[['1', 'Like the real one'], ['4', 'Fragile'], ['0', 'Never breaks']].map(([k, t]) => `<button type="button" data-break="${k}">${t}</button>`).join('')}</div>
          <div class="play-own" hidden></div></div>
      </div>
      <div class="play-dock">
        <div class="play-drop" hidden>
          <label><b>Drop from <output>50 cm</output></b><input type="range" min="0" max="100" value="62" aria-label="Height of the drop"></label>
          ${button('tilt', 'Tilt')}${button('fall', 'Let it fall')}${button('cancel', 'Back')}
        </div>
        <div class="play-group" data-group="1" data-off>
          ${tool('open', 'Open it', 'O')}${tool('pin', 'Pin', 'P')}${tool('drop', 'Drop', 'X')}${tool('steel', 'Steel 1 kg', 'B')}${tool('brick', 'Brick 2.5 kg', 'N')}${tool('flip', 'Turn over', 'F')}${tool('mend', 'Mend', 'M')}${tool('slow', 'Slow', 'L')}${tool('pause', 'Pause', 'K')}${tool('look', 'Find it', 'C')}${tool('person', 'Whole room', 'V')}</div>
        <div class="play-meter"><p class="play-state" role="status"></p><i aria-hidden="true"><b></b></i></div>
      </div>
    </section>
    <output class="play-force" hidden></output>
    <section class="play-help" aria-label="Keys and gestures" hidden>${HELP}</section>
    <footer>A simulation with rough numbers. It promises nothing about strength, fit or grip.</footer>`;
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
    // Escape steps back once: from the shelf, the help or what the hand does, and only then out.
    if (!$('.play-choose').hidden) $('[data-do=choose]').click();
    else if (!box.playground?.back()) close();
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
  // Keeps a filament the color that the visitor chose, also in bright light.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.92;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(36, 1, 1, 1600);
  cam.up.set(0, 0, 1);
  const orbit = new OrbitControls(cam, canvas);
  Object.assign(orbit, { enableDamping: !calm, maxPolarAngle: 1.56, minDistance: 6, maxDistance: 480, zoomToCursor: !small });
  const room = makeRoom(renderer, scene, { small, reach: Math.max(34, ...data.size) + 6 }),
    { paint, add, shape } = room,
    marks = makeMarks(scene),
    [hx, hy] = DESK.half,
    [dx, dy] = DESK.at;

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
  // Soft plastic is a little duller.
  const skins = options.palettes.map((palette) => plastic(palette, start.id.startsWith('tpu') ? 0.52 : 0.4));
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
    g.scale.z = sim.thick;
    scene.add(g);
    o.look = g;
  }
  const undress = (g) => {
    scene.remove(g);
    for (const m of g.children) m.geometry.dispose();
  };
  // A bending print is one skin over its slices. Each corner follows the two slices next to it.
  let skin;
  function wrap() {
    if (skin?.of === sim.data) return skin;
    if (skin) {
      for (const m of skin.meshes) {
        scene.remove(m);
        m.geometry.dispose();
        m.skeleton.dispose();
      }
      for (const b of skin.bones) scene.remove(b);
      skin = undefined;
    }
    if (!sim.data.flex) return;
    const { axis, edges } = sim.data.flex,
      home = data.parts[0].at,
      tall = axis === 2 ? sim.thick : 1,
      rest = sim.data.parts.map((p) => p.at);
    const bones = rest.map((p) => {
      const b = new THREE.Bone();
      b.position.set(...p);
      scene.add(b);
      b.updateMatrixWorld();
      return b;
    });
    const skeleton = () => new THREE.Skeleton(bones, rest.map((p) => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2])));
    const meshes = parts[0].map((list) => {
      // Large flat faces have corners only at their rim. They need some along the way to bend.
      const pieces = [];
      let left = list;
      edges.slice(1).forEach((to, i) => {
        const half = (edges[i] + to) / 2;
        for (const [at, rough] of [[half, 0], [to, 0.03]]) {
          if (!left) return;
          const last = i === rest.length - 1 && at === to;
          const [low, high] = last ? [left] : cut(left, axis, at / tall - home[axis], rough);
          if (low) pieces.push([i, low]);
          left = high;
        }
      });
      const count = pieces.reduce((s, [, l]) => s + l.high.length, 0),
        all = { area: list.area, corners: new Float32Array(count * 3), normals: new Float32Array(count * 3), high: new Float32Array(count) },
        slice = new Uint8Array(count);
      let n = 0;
      for (const [i, l] of pieces) {
        all.corners.set(l.corners, n * 3);
        all.normals.set(l.normals, n * 3);
        all.high.set(l.high, n);
        slice.fill(i, n, n + l.high.length);
        n += l.high.length;
      }
      for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) all.corners[i * 3 + k] = (all.corners[i * 3 + k] + home[k]) * (k === 2 ? sim.thick : 1);
      const o = {};
      dress(o, [all]);
      const flat = o.look.children[0];
      scene.remove(o.look);
      const g = flat.geometry;
      g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(count * 4), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
      const m = new THREE.SkinnedMesh(g, flat.material);
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      m.bindMode = THREE.DetachedBindMode;
      m.bind(skeleton(), new THREE.Matrix4());
      m.userData.slice = slice;
      scene.add(m);
      return m;
    });
    return (skin = { of: sim.data, bones, meshes, axis, rest: rest.map((p) => p[axis]) });
  }
  // Across a broken joint nothing blends any more.
  function weigh(broken = new Set()) {
    for (const m of skin.meshes) {
      const at = m.geometry.attributes.position,
        { skinIndex: index, skinWeight: weight } = m.geometry.attributes;
      m.userData.slice.forEach((s, i) => {
        const c = at.array[i * 3 + skin.axis],
          next = s + (c < skin.rest[s] ? -1 : 1),
          joined = next >= 0 && next < skin.rest.length && !broken.has(Math.min(s, next)),
          share = joined ? Math.min(0.5, Math.abs(c - skin.rest[s]) / Math.abs(skin.rest[next] - skin.rest[s])) : 0;
        index.setXYZW(i, s, joined ? next : s, 0, 0);
        weight.setXYZW(i, 1 - share, share, 0, 0);
      });
      index.needsUpdate = weight.needsUpdate = true;
    }
  }
  const snapped = new Set();
  const whole = new Map();
  function place(at, q, hang) {
    for (const o of sim.bodies) if (o.look && !o.look.isBone && ![...whole.values()].includes(o.look)) undress(o.look);
    for (const g of whole.values()) g.visible = false;
    sim.place(at, q, hang);
    if (wrap()) {
      snapped.clear();
      weigh();
      sim.bodies.forEach((o, i) => (o.look = skin.bones[i]));
      return wake();
    }
    sim.bodies.forEach((o, i) => {
      if (whole.has(i)) {
        (o.look = whole.get(i)).visible = true;
        o.look.scale.z = sim.thick;
      }
      else {
        dress(o, parts[i]);
        whole.set(i, o.look);
      }
    });
    wake();
  }
  sim.onbreak = ({ joint, slice, o, pieces, axis, place: at }) => {
    if (slice !== undefined && slice !== false) weigh(snapped.add(slice));
    if (pieces) {
      const halves = o.look.userData.lists.map((l) => cut(l, axis, axis === 2 ? at / sim.thick : at));
      if (![...whole.values()].includes(o.look)) undress(o.look);
      else o.look.visible = false;
      pieces.forEach((x, k) => dress(x, halves.map((h) => h[k]).filter(Boolean)));
    }
    const n = state.hooked && sim.pulling() && sim.pull()?.newtons;
    tell(joint ? 'A joint came apart.' : state.hooked ? `The card broke${n ? ` at ${n.toFixed(0)} N` : ''} before the cap opened. Try it thicker.` : 'It broke. Mend puts it back together.');
  };

  // ---- the bottle, for a print that can open one ----
  let cap, bottleCap;
  if (data.opener) {
    const g = new THREE.Group(),
      glass = new THREE.MeshPhysicalMaterial({ color: 0x5a2f0c, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide });
    for (const p of BOTTLE.parts) shape(p, glass, g);
    const label = add(new THREE.CylinderGeometry(3.08, 3.08, 6.4, 48, 1, true).rotateX(Math.PI / 2), paint(0xf1e7cf, { roughness: 0.8 }), [0, 0, 6.6], g);
    label.castShadow = false;
    g.position.set(...BOTTLE.at, 0);
    scene.add(g);
    sim.addThing({ id: 'bottle', parts: BOTTLE.parts }, BOTTLE.at, solid);
    delete sim.things.bottle;
    bottleCap = loose.cap = new THREE.Group();
    scene.add(bottleCap);
    for (const p of CAP.parts) shape(p, paint(CAP.color, { metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide }), bottleCap);
    cap = sim.addThing(CAP, BOTTLE.at, solid);
  }
  const closeBottle = () => {
    if (!cap) return;
    cap.setBodyType(1, true);
    put('cap', [...BOTTLE.at, CAP.z]);
  };

  // ---- where things are ----
  const touchy = matchMedia('(pointer: coarse)').matches;
  const state = { now: 'table', hooked: false, times: 0, slow: false, paused: false, fly: undefined, carry: false, piece: 0, choosing: false, aim: undefined, tilt: 0 };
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
  const spotOf = (t) => {
    const g = things[t.id]?.position,
      [x, y] = g ? [g.x, g.y] : SPOTS[t.id],
      [sx, sy] = t.shift || [0, 0];
    return [x + sx, y + sy];
  };
  const thing = (id) => use.find((x) => x.id === id) || use.at(-1);
  function lay(id, again = true) {
    const t = thing(id);
    state.times = state.now === t.id && again ? state.times + 1 : state.now === t.id ? state.times : 0;
    state.now = t.id;
    leave();
    for (const x of LOOSE) put(x.id, [...x.spot, x.z]);
    closeBottle();
    const [x, y] = spotOf(t);
    place([x, y, t.top + 0.1 + data.size[2] / 2], about([0, 0, 1], t.turn + (state.times * Math.PI) / 2), state.times % 2 ? 0 : t.hang);
    settle();
    look(v3(x, y, t.top * 0.6), close);
    tell('');
    refresh();
  }
  function put(id, [x, y, z]) {
    const b = sim.things[id],
      still = { x: 0, y: 0, z: 0 };
    b.setTranslation({ x, y, z }, true);
    b.setRotation({ ...still, w: 1 }, true);
    b.setLinvel(still, true);
    b.setAngvel(still, true);
  }

  // ---- the hand ----
  const heaviest = (o) => sim.spot(o, o.cells.map((i) => sim.solids[o.part][i]).sort((a, b) => b.grams - a.grams)[0].at);
  function letGo() {
    sim.release();
    state.carry = false;
    wake();
  }
  // End whatever goes on, before the print is laid down anew.
  function leave() {
    letGo();
    state.choosing = false;
    state.aim = undefined;
    marks.ruler();
    $('.play-drop').hidden = true;
  }
  function pick(next) {
    if (state.aim) return;
    if (state.carry && !next) {
      letGo();
      return tell('Let go.');
    }
    if (next) state.piece++;
    else {
      // The piece nearest to the middle of the view.
      const far = (o) => Math.hypot(...['x', 'y'].map((k) => v3(...heaviest(o)).project(cam)[k]));
      state.piece = sim.bodies.reduce((best, o, i) => (far(o) < far(sim.bodies[best]) ? i : best), 0);
    }
    const o = sim.bodies[state.piece % sim.bodies.length],
      at = heaviest(o);
    sim.grab(o, at).goal = [at[0], at[1], at[2] + (next ? 0 : 5)];
    state.carry = true;
    state.fly = undefined;
    tell('In your hand. Arrows carry it, R and Y lift and lower, P pins it, Space lets go.');
    wake();
  }
  const pinAt = (o, point, normal) => {
    marks.addPin(sim.hold(o, point), normal);
    tell(sim.pins.length > 1 ? `${sim.pins.length} pins. Pull between them, or tap a pin to take it out.` : 'Pinned. Pull another part to bend or tear it. Tap the pin to take it out.');
  };

  // ---- the drop ----
  const tilts = [[0, 0], [0, 1.35], [0.75, 0.6], [Math.PI, 0]];
  const height = () => Math.round(5 * 40 ** ($('.play-drop input').value / 100));
  function aim(what) {
    if (state.aim === what) return fall();
    if (!state.aim || what === 'print' || state.aim === 'print') lay(state.now, false);
    Object.assign(state, { aim: what, target: undefined });
    $('.play-drop').hidden = false;
    tell(matchMedia('(pointer: coarse)').matches ? 'Set the height, then let it fall.' : 'Arrows set the height, T ' + (what === 'print' ? 'tilts it' : 'moves it') + ', Enter lets it fall.');
    $('[data-do=tilt]').textContent = what === 'print' ? 'Tilt' : 'Other spot';
    hang();
    refresh();
  }
  // Show what would fall, at its height, with the ruler beside it.
  function hang(fly = true) {
    const h = height();
    $('.play-drop output').textContent = h < 100 ? `${h} cm` : `${(h / 100).toFixed(1)} m`;
    let from;
    if (state.aim === 'print') {
      const t = thing(state.now),
        [x, y] = spotOf(t),
        [a, b] = tilts[state.tilt % tilts.length],
        q = mul(about([0, 0, 1], t.turn), mul(about([0, 1, 0], b), about([1, 0, 0], a)));
      const half = [0, 1, 2].reduce((s, k) => s + Math.abs(turn(q, [0, 1, 2].map((i) => (i === k ? data.size[k] / 2 : 0)))[2]), 0);
      place([x, y, t.top + h + half], q);
      from = [x, y, t.top];
    } else {
      const t = LOOSE.find((x) => x.id === state.aim);
      if (!state.target) {
        // A curled print has nothing in its middle. So aim at one of its pieces, more often at a heavy one.
        let n = Math.random() * sim.mass();
        state.target = heaviest(sim.bodies.find((o) => (n -= o.grams) <= 0) || sim.bodies[0]);
      }
      from = state.target;
      put(t.id, [from[0], from[1], from[2] + data.size[2] / 2 + t.z + h]);
    }
    // Stand the ruler beside the fall, where it hides nothing.
    marks.ruler([from[0] + Math.min(14, data.size[0] / 2 + 3), from[1] + 3, from[2]], from[2] + h);
    if (fly) look(v3(from[0], from[1], from[2] + h * 0.45), close * 0.75 + h * 1.9);
    wake();
  }
  function fall() {
    if (!state.aim) return;
    state.aim = undefined;
    marks.ruler();
    $('.play-drop').hidden = true;
    tell('');
    for (const o of sim.bodies) o.body.wakeUp();
    const at = state.target || spotOf(thing(state.now));
    look(v3(at[0], at[1], 3), close * 1.2);
    refresh();
  }

  // Hook it on the cap, with the hand already at the end of the lever.
  state.cap = BOTTLE.caps[1][1];
  function openBottle(byKey) {
    leave();
    closeBottle();
    place([0, 0, 50]);
    const hand = sim.hang({
      at: BOTTLE.at,
      top: BOTTLE.top,
      release: state.cap,
      open: (newtons) => {
        cap.setBodyType(0, true);
        cap.setLinvel({ x: -28, y: -14, z: 190 }, true);
        cap.setAngvel({ x: 9, y: 22, z: 3 }, true);
        tell(`Open! ${newtons.toFixed(0)} N at the end of the card did it.`);
      },
    });
    for (const o of sim.bodies) pose(o.look, o.body);
    // The keys need a hand there. The mouse takes its own, and lets go with its button.
    if (byKey) {
      sim.grab(hand.o, hand.at);
      state.carry = true;
    }
    look(v3(BOTTLE.at[0] + 3, BOTTLE.at[1], BOTTLE.top - 0.5), 34 * (small ? 1.5 : 1), -1.35, 0.3);
    tell(`Lift the end of the card: ${touchy ? 'drag it up' : 'drag it up, or hold R'}. This cap needs about ${sim.needed().toFixed(0)} N.`);
  }

  // ---- the tools ----
  const does = {
    open: (byKey) => openBottle(byKey),
    pin: () => {
      if (sim.hand?.o.cells.length) {
        const g = sim.hand;
        // Put it in from where the eye is, so it does not hide inside the print.
        const at = v3(...sim.spot(g.o, g.local)),
          way = at.clone().sub(cam.position).normalize(),
          seen = sim.find(cam.position.toArray(), way.toArray());
        if (seen?.o === g.o) pinAt(g.o, cam.position.clone().addScaledVector(way, seen.far).toArray(), seen.normal);
        else pinAt(g.o, at.toArray());
        if (state.carry) letGo();
      } else {
        state.choosing = !state.choosing;
        tell(state.choosing ? 'Tap the print where the pin should go.' : '');
      }
    },
    unpin: () => {
      sim.unpin(sim.pins.at(-1));
      tell(sim.pins.length ? `${sim.pins.length} left.` : 'No pins left.');
    },
    drop: () => aim('print'),
    steel: () => aim('steel'),
    brick: () => aim('brick'),
    tilt: () => {
      if (!state.aim) return;
      state.tilt++;
      state.target = undefined;
      hang(false);
    },
    fall,
    cancel: () => lay(state.now, false),
    flip: () => {
      leave();
      const at = middle(),
        t = THINGS.find((x) => x.id === state.now);
      place([at.x, at.y, Math.max(at.z, t?.top || 0) + data.size[2] / 2 + 2], mul(about([0, 0, 1], t?.turn || 0), about([1, 0, 0], Math.PI)));
      settle();
    },
    mend: () => lay(state.now, false),
    slow: () => (state.slow = !state.slow),
    pause: () => (state.paused = !state.paused),
    person: () => look(v3(8, 96, 14), small ? 480 : 330, -1.75, 0.24),
    look: () => look(middle()),
  };
  const run = (name, byKey) => {
    does[name](byKey);
    refresh();
    wake();
  };
  // After a click the keys belong to the desk again. Someone who walks the buttons with Tab stays on them.
  const onPress = (b, f) =>
    (b.onclick = (e) => {
      f();
      if (e.detail) canvas.focus({ preventScroll: true });
    });
  $('[data-do=pin]').insertAdjacentHTML('afterend', `<button type="button" data-do="unpin" title="Take out the last pin (Backspace)" hidden>${icon('pin')}<span>Take out</span></button>`);
  for (const name of Object.keys(does)) onPress($(`[data-do=${name}]`), () => run(name));
  $('.play-drop input').oninput = () => hang();
  $('.play-things').innerHTML = use.map((t) => `<button type="button" data-thing="${t.id}">${t.name}</button>`).join('');
  box.querySelectorAll('[data-thing]').forEach((b) => onPress(b, () => lay(b.dataset.thing)));
  const tab = (n) => {
    box.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.tab === n)));
    box.querySelectorAll('[data-group]').forEach((x) => x.toggleAttribute('data-off', x.dataset.group !== n));
  };
  box.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
  const card = $('.play-help'),
    help = (open = card.hidden) => {
      card.hidden = !open;
      $('[data-do=help]').setAttribute('aria-expanded', String(open));
    };
  $('[data-do=help]').onclick = () => help();
  card.onclick = () => help(false);
  function refresh() {
    mark('[data-thing]', (b) => b.dataset.thing === state.now);
    mark('[data-do=slow]', () => state.slow);
    mark('[data-do=pause]', () => state.paused);
    mark('[data-do=pin]', () => state.choosing);
    for (const [name, what] of [['drop', 'print'], ['steel', 'steel'], ['brick', 'brick']]) mark(`[data-do=${name}]`, () => state.aim === what);
    $('[data-do=unpin]').hidden = !sim.pins.some((p) => !p.hook);
    canvas.classList.toggle('choosing', state.choosing);
    mark('[data-material]', (b) => b.dataset.material === sim.material.id);
    mark('[data-cap]', (b) => Number(b.dataset.cap) === state.cap);
    if ($('.play-weight')) $('.play-weight').textContent = `It weighs ${sim.data.grams.toFixed(1)} g.`;
    mark('[data-break]', (b) => b.dataset.break === String(sim.breaks ? sim.brittle : 0));
  }
  // Another material or thickness is another print. Where it was hooked on a bottle, it is so again.
  function reform(change) {
    const hooked = state.hooked;
    leave();
    sim.form(change);
    if (hooked) openBottle();
    else lay(state.now, false);
    refresh();
  }
  $('[data-do=open]').hidden = !data.opener;
  if (data.thickness) {
    const own = $('.play-own'),
      { made, from, to } = data.thickness;
    own.hidden = false;
    own.innerHTML = `<h3>Thickness <output>${made} mm</output></h3><input type="range" min="${from}" max="${to}" step="0.1" value="${made}" aria-label="Thickness in mm">
      ${data.opener ? `<h3>The cap holds</h3><div role="group" aria-label="The cap">${BOTTLE.caps.map(([t, n]) => `<button type="button" data-cap="${n}">${t}</button>`).join('')}</div>` : ''}<p class="play-weight"></p>`;
    const input = own.querySelector('input');
    input.oninput = () => (own.querySelector('output').textContent = `${Number(input.value).toFixed(1)} mm`);
    input.onchange = () => reform({ thick: input.value / made });
    own.querySelectorAll('[data-cap]').forEach((b) =>
      onPress(b, () => {
        state.cap = Number(b.dataset.cap);
        if (state.hooked) openBottle();
        refresh();
      }),
    );
  }
  box.querySelectorAll('[data-material]').forEach((b) =>
    onPress(b, () => {
      reform({ material: materials.find((m) => m.id === b.dataset.material) });
    }),
  );
  box.querySelectorAll('[data-break]').forEach((b) =>
    onPress(b, () => {
      sim.breaks = b.dataset.break !== '0';
      sim.brittle = Number(b.dataset.break) || 1;
      refresh();
    }),
  );

  // ---- pointer ----
  const ray = new THREE.Raycaster(),
    spot = new THREE.Vector2(),
    plane = new THREE.Plane(),
    hit = v3(),
    keys = new Set();
  let drag, second;
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    spot.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(spot, cam);
  };
  const facing = () => cam.getWorldDirection(v3());
  const onScreen = (at) => {
    const r = canvas.getBoundingClientRect(),
      v = at.clone().project(cam);
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  };
  function down(e) {
    canvas.focus({ preventScroll: true });
    help(false);
    // A release can get lost, outside the window for one. The same pointer going down again proves it.
    if (drag?.id === e.pointerId) up();
    // What the keys hold, a click lets go of.
    if (state.carry) letGo();
    if (drag) {
      // A second finger turns what the first one holds.
      second ||= { id: e.pointerId, x: e.clientX, y: e.clientY };
      e.stopImmediatePropagation();
      return;
    }
    if (e.button || state.aim) return;
    // A pin is small, so a finger may miss its head by a little.
    const old = sim.pins.find((p) => {
      if (p.hook) return false;
      const [x, y] = onScreen(v3(...sim.spot(p.o, p.local)).add(v3(0, 0, 1)));
      return Math.hypot(x - e.clientX, y - e.clientY) < (e.pointerType === 'touch' ? 26 : 15);
    });
    if (old) {
      sim.unpin(old);
      tell('Pin taken out.');
      refresh();
      wake();
      return e.stopImmediatePropagation();
    }
    point(e);
    const { origin: o, direction: d } = ray.ray;
    const found = sim.find(o.toArray(), d.toArray());
    if (!found) return;
    const at = o.clone().addScaledVector(d, found.far);
    e.stopImmediatePropagation();
    if (found.o && state.choosing) {
      state.choosing = false;
      pinAt(found.o, at.toArray(), found.normal);
      refresh();
      wake();
      return;
    }
    state.fly = undefined;
    state.carry = false;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('holding');
    if (found.o || loose[found.thing]) {
      if (found.o) sim.grab(found.o, at.toArray());
      else sim.grabThing(found.thing, at.toArray());
      plane.setFromNormalAndCoplanarPoint(facing().negate(), at);
      drag = { id: e.pointerId };
    } else {
      const g = things[found.thing];
      plane.set(v3(0, 0, 1), -at.z);
      drag = { id: e.pointerId, thing: found.thing, off: at.clone().sub(g.position), goal: g.position.clone() };
    }
    wake();
  }
  function move(e) {
    if (!drag) return;
    if (e.pointerType === 'mouse' && !e.buttons) return up();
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
    point(e);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    if (drag.thing) drag.goal.set(Math.max(dx - hx, Math.min(dx + hx, hit.x - drag.off.x)), Math.max(dy - hy, Math.min(dy + hy, hit.y - drag.off.y)), 0);
    else reachFor(hit);
  }
  const reachFor = (to) => {
    if (sim.hand) sim.hand.goal = [to.x, to.y, Math.max(to.z, Math.abs(to.x - dx) < hx && Math.abs(to.y - dy) < hy ? 0.3 : FLOOR + 1)];
  };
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
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, up, true);
  addEventListener('pointerup', up, true);
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!drag || !sim.hand) return wake();
      e.preventDefault();
      e.stopImmediatePropagation();
      plane.translate(facing().multiplyScalar(-Math.sign(e.deltaY) * 1.4));
      if (ray.ray.intersectPlane(plane, hit)) reachFor(hit);
    },
    { capture: true, passive: false },
  );

  // ---- keys ----
  const turns = { KeyA: [0, -1], KeyD: [0, 1], KeyW: [1, -1], KeyS: [1, 1], KeyQ: [2, -1], KeyE: [2, 1] };
  const held = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyR', 'KeyY', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'ShiftLeft', 'ShiftRight', ...Object.keys(turns)]);
  box.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !$('.play-choose').hidden) return;
    const button = e.target.closest('button'),
      slider = e.target.matches('input');
    if (button && (e.code === 'Space' || e.code === 'Enter')) return;
    if (slider && e.code.startsWith('Arrow')) return;
    if (e.key === '?') return help();
    if (held.has(e.code)) {
      if (e.code.startsWith('Arrow')) e.preventDefault();
      keys.add(e.code);
      return wake();
    }
    if (e.repeat) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (state.aim) run('fall');
      else pick();
    } else if (e.code === 'Enter' && state.aim) run('fall');
    else if (e.code === 'KeyG') pick(state.carry);
    else if (e.code === 'Backspace' && sim.pins.length) run('unpin');
    else if (e.key === '[' || e.key === ']') lay(use.at((use.indexOf(thing(state.now)) + (e.key === ']' ? 1 : -1)) % use.length).id);
    else if (KEYS[e.code]) run(KEYS[e.code], true);
  });
  box.addEventListener('keyup', (e) => keys.delete(e.code));
  const blur = () => {
    keys.clear();
    up();
  };
  addEventListener('blur', blur);
  const axis = (minus, plus) => Number(keys.has(plus)) - Number(keys.has(minus));
  function drive(dt) {
    if (!keys.size) return;
    const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.6 : 1,
      f = facing(),
      side = v3().crossVectors(f, cam.up).normalize(),
      ahead = v3(f.x, f.y, 0).normalize();
    const x = axis('ArrowLeft', 'ArrowRight'),
      y = axis('ArrowDown', 'ArrowUp');
    if (state.aim) {
      const input = $('.play-drop input'),
        v = Math.max(0, Math.min(100, Number(input.value) + (y + x) * 45 * fast * dt));
      // The slider keeps whole steps, so a slow key adds up here.
      state.fine = (state.fine ?? 0) + v - Number(input.value);
      if (Math.abs(state.fine) >= 1) {
        input.value = Number(input.value) + Math.trunc(state.fine);
        state.fine -= Math.trunc(state.fine);
        hang();
      }
      return;
    }
    if (sim.hand) {
      for (const [key, [n, s]] of Object.entries(turns)) if (keys.has(key)) sim.twist([v3(0, 0, 1), side, f][n].toArray(), s * 2.2 * fast * dt);
      const g = sim.hand.goal,
        speed = (sim.hook ? 2.2 : 22) * fast * dt;
      if (x || y || keys.has('KeyR') || keys.has('KeyY'))
        reachFor(v3(...g).addScaledVector(side, x * speed).addScaledVector(ahead, y * speed).add(v3(0, 0, axis('KeyY', 'KeyR') * speed)));
      if (state.carry) {
        // The view goes along, so the print never leaves it.
        const step = v3(...sim.hand.goal).sub(orbit.target);
        if (step.length() > close * 0.3) {
          step.multiplyScalar(Math.min(1, dt * 1.6));
          orbit.target.add(step);
          cam.position.add(step);
        }
      }
    } else {
      state.fly = undefined;
      const from = cam.position.clone().sub(orbit.target);
      from.applyAxisAngle(cam.up, -x * 1.5 * fast * dt);
      const flat = Math.acos(from.z / from.length()),
        rise = Math.max(0.15, Math.min(1.54, flat - y * 1.1 * fast * dt));
      from.applyAxisAngle(v3().crossVectors(cam.up, from).normalize(), rise - flat);
      const zoom = axis('Minus', 'Equal') + axis('NumpadSubtract', 'NumpadAdd');
      from.setLength(Math.max(orbit.minDistance, Math.min(orbit.maxDistance, from.length() * Math.exp(-zoom * 1.3 * fast * dt))));
      cam.position.copy(orbit.target).add(from);
    }
  }
  function slide() {
    if (!drag?.thing) return;
    const b = sim.things[drag.thing],
      p = b.translation(),
      d = v3(drag.goal.x - p.x, drag.goal.y - p.y, 0).multiplyScalar(14 * DT).clampLength(0, 60 * DT);
    b.setNextKinematicTranslation({ x: p.x + d.x, y: p.y + d.y, z: 0 });
  }

  // ---- the clock ----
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
    else cam.setViewOffset(w, h, -w * 0.06, h * 0.04, w, h);
    cam.updateProjectionMatrix();
    wake();
  }
  const pose = (g, b) => {
    g.position.copy(b.translation());
    g.quaternion.copy(b.rotation());
  };
  const force = $('.play-force'),
    bar = $('.play-meter b');
  function frame(t) {
    const dt = Math.min((t - last) / 1000, 0.05);
    last = t;
    drive(dt);
    // While somebody sets the height of a drop, time stands still.
    if (!state.paused && !state.aim) {
      rest += dt * (state.slow ? 0.15 : 1);
      // A slow phone gets slow motion, never a growing backlog.
      const end = performance.now() + 20;
      while (rest >= DT) {
        slide();
        sim.step();
        rest -= DT;
        if (performance.now() > end) rest = 0;
      }
      if (state.carry && !sim.hand) {
        state.carry = false;
        tell('It slipped out of the hand.');
      }
    }
    for (const o of sim.bodies) pose(o.look, o.body);
    state.hooked = !!sim.hook;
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
    room.follow(state.aim ? orbit.target : middle());
    const pull = marks.update(sim, cam);
    force.hidden = !pull;
    if (pull) {
      const [x, y] = onScreen(pull.at);
      force.style.transform = `translate(${x}px, ${y}px)`;
      force.textContent = sim.hook ? `${pull.newtons.toFixed(0)} of ${sim.needed().toFixed(0)} N` : `${Math.round(pull.newtons)} N · ${(pull.newtons / 9.81).toFixed(1)} kg`;
    }
    renderer.render(scene, cam);
    if (t - shown > 120) {
      shown = t;
      const share = Math.min(1, (pull ? pull.share : sim.load * sim.brittle) || 0);
      bar.style.width = `${share * 100}%`;
      bar.dataset.level = share > 0.8 ? 'high' : share > 0.45 ? 'middle' : 'low';
      $('.play-meter').title = `Highest load so far: about ${Math.round(Math.min(99, sim.load * sim.brittle) * 100)}% of what it holds`;
    }
    // Rest the processor of a phone when nothing moves.
    quiet = turned || state.fly || drag || keys.size || !(state.paused || state.aim || sim.asleep()) ? 0 : quiet + 1;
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

  // Begin far away, then come near. The size of things is clear before the play starts.
  cam.position.set(-150, -250, 120);
  orbit.target.set(6, 90, 10);
  size();
  lay('table', false);
  $('.play-wait').remove();
  $('.play-menu').hidden = false;
  tell(matchMedia('(pointer: coarse)').matches ? 'Drag the print. A second finger turns it. Drag the desk to look around.' : 'Drag the print, or press Space to pick it up. Press ? for all keys.');
  canvas.focus({ preventScroll: true });
  const back = () => {
    if (!card.hidden) help(false);
    else if (state.aim) run('cancel');
    else if (state.choosing) run('pin');
    else if (state.carry) letGo();
    else return false;
    refresh();
    return true;
  };
  box.playground = { sim, cam, orbit, state, lay, does, things, loose, middle, back, pinAt, flying: () => !!state.fly, resting: () => raf === undefined };
  return () => {
    cancelAnimationFrame(raf);
    raf = -1; // nothing may start it again
    watch.disconnect();
    removeEventListener('blur', blur);
    removeEventListener('pointerup', up, true);
    document.removeEventListener('visibilitychange', hidden);
    orbit.dispose();
    scene.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    room.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    sim.world.free();
  };
}
