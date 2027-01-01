// The desk, the person and the light. Everything here is for the eye only.
import * as THREE from 'three';
import { euler, FLOOR } from './physics.js';
import { DESK, PERSON } from './world.js';
import { geometry } from './shapes.js';

// A photo studio for the reflections: a large soft window on the left, a dim one on the right, a light ceiling.
function studio(renderer) {
  const scene = new THREE.Scene(),
    box = new THREE.BoxGeometry(1, 1, 1),
    made = [];
  const panel = (color, power, at, size) => {
    const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    m.color.multiplyScalar(power);
    const o = new THREE.Mesh(box, m);
    o.position.set(...at);
    o.scale.set(...size);
    scene.add(o);
    made.push(m);
  };
  panel(0xb4b5b4, 0.55, [0, 0, 0], [40, 40, 40]);
  panel(0xfffaf2, 9, [-17, -6, 9], [0.5, 15, 11]);
  panel(0xdfeaff, 3.2, [17, 4, 7], [0.5, 9, 12]);
  panel(0xffffff, 4.5, [0, 0, 18], [16, 16, 0.5]);
  panel(0x9c9184, 0.5, [0, 0, -17], [38, 38, 0.5]);
  const maker = new THREE.PMREMGenerator(renderer),
    texture = maker.fromScene(scene, 0.03).texture;
  maker.dispose();
  box.dispose();
  for (const m of made) m.dispose();
  return texture;
}

// Boards of oak, drawn once. No picture to download.
function oak(calmEdge = 1024) {
  const c = document.createElement('canvas');
  c.width = c.height = calmEdge;
  const g = c.getContext('2d');
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const boards = 6,
    high = calmEdge / boards;
  for (let b = 0; b < boards; b++) {
    const tone = 0.93 + random() * 0.1;
    g.fillStyle = `rgb(${207 * tone},${188 * tone},${160 * tone})`;
    g.fillRect(0, b * high, calmEdge, high);
    for (let i = 0; i < 70; i++) {
      const y = b * high + random() * high,
        bend = (random() - 0.5) * 12;
      g.strokeStyle = `rgba(${120 + random() * 30},${96 + random() * 20},66,${0.03 + random() * 0.06})`;
      g.lineWidth = 0.6 + random() * 2.2;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(calmEdge * 0.3, y + bend, calmEdge * 0.7, y - bend, calmEdge, y);
      g.stroke();
    }
    g.fillStyle = 'rgba(70,46,24,.35)';
    g.fillRect(0, b * high, calmEdge, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function makeRoom(renderer, scene, { small, reach }) {
  const air = 0xe3e2de;
  scene.background = new THREE.Color(air);
  scene.fog = new THREE.Fog(air, 320, 1000);
  scene.environment = studio(renderer);
  scene.environmentIntensity = 0.62;

  // Three lights as in a photo: the sun from the window, a cool one from behind for the edges, and a soft fill.
  const sun = new THREE.DirectionalLight(0xfff6ea, 2.3),
    edge = new THREE.DirectionalLight(0xd5e4ff, 0.9),
    fill = new THREE.HemisphereLight(0xf3f4f5, 0xb5aa98, 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  Object.assign(sun.shadow, { bias: -0.0005, normalBias: 0.04, radius: small ? 3 : 5 });
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 10, far: 320 });
  scene.add(sun, sun.target, edge, edge.target, fill);

  const paint = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, ...more });
  const add = (g, m, at, parent = scene) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(...at);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const shape = (p, m, parent) => {
    const o = add(geometry(p, 2), m, p.kind === 'rod' ? [0, 0, 0] : p.at, parent);
    if (p.rot) o.quaternion.copy(euler(...p.rot));
    return o;
  };
  const grain = oak(small ? 512 : 1024),
    wood = paint(0xffffff, { map: grain, roughness: 0.58 }),
    legs = paint(0xb89466, { roughness: 0.7 });
  const [hx, hy] = DESK.half,
    [dx, dy] = DESK.at;
  const top = add(new THREE.BoxGeometry(hx * 2, hy * 2, 3.6), wood, [dx, dy, -1.8]);
  top.castShadow = false;
  for (const x of [-1, 1]) for (const y of [-1, 1]) add(new THREE.BoxGeometry(6, 6, -FLOOR - 3.6), legs, [dx + x * (hx - 6), dy + y * (hy - 6), (FLOOR - 3.6) / 2]);
  add(new THREE.CircleGeometry(1100, 48), paint(0xc9c3b8, { roughness: 1 }), [0, 0, FLOOR]);
  const person = new THREE.Group();
  person.position.set(...PERSON.at, 0);
  scene.add(person);
  for (const p of PERSON.parts) shape(p, paint(p.color, { roughness: 0.95, envMapIntensity: 0.7 }), person);

  return {
    paint,
    add,
    shape,
    follow(at) {
      sun.target.position.copy(at);
      sun.position.copy(at).add(new THREE.Vector3(-70, -46, 104));
      edge.target.position.copy(at);
      edge.position.copy(at).add(new THREE.Vector3(60, 90, 50));
    },
    dispose() {
      scene.environment.dispose();
      grain.dispose();
    },
  };
}

// Printed plastic: a little gloss, and the layers as fine lines that fade before they could flicker.
export function plastic(palette, rough) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: rough, clearcoat: 0.18, clearcoatRoughness: 0.45, side: THREE.DoubleSide, vertexColors: palette.length > 1 });
  if (palette.length < 2) m.color.setRGB(...palette[0].map((c) => c / 255), THREE.SRGBColorSpace);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLayer; varying vec3 vUpward;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLayer = position.z * 50.0; vUpward = normalize(normalMatrix * vec3(0., 0., 1.));');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLayer; varying vec3 vUpward;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vUpward * sin(6.2832 * vLayer) * .16 * (1. - smoothstep(.15, .5, fwidth(vLayer))));');
  };
  return m;
}
