// What a hand does, made visible: pins, the pull between them, the grip and the ruler for a drop.
import * as THREE from 'three';
import { mul, back } from './pieces.js';

const UP = new THREE.Vector3(0, 0, 1);
export function makeMarks(scene) {
  const red = new THREE.MeshStandardMaterial({ color: 0xe0391b, roughness: 0.3 }),
    steel = new THREE.MeshStandardMaterial({ color: 0xc9ced2, metalness: 1, roughness: 0.25 }),
    dark = new THREE.MeshStandardMaterial({ color: 0x3a3d3b, roughness: 0.6 }),
    band = new THREE.MeshStandardMaterial({ color: 0x2f9e5b, roughness: 0.5 }),
    glow = new THREE.MeshBasicMaterial({ color: 0xe0391b, transparent: true, opacity: 0.55, depthTest: false });
  const mesh = (g, m, parent, z = 0) => {
    const o = new THREE.Mesh(g, m);
    o.position.z = z;
    o.castShadow = true;
    parent.add(o);
    return o;
  };
  const tube = (r1, r2, h) => new THREE.CylinderGeometry(r1, r2, h, 20).rotateX(Math.PI / 2);
  // A thumb pin, 2.4 cm: the point is at the origin, the head along z.
  function pin() {
    const g = new THREE.Group();
    mesh(tube(0.07, 0.03, 1), steel, g, 0.3);
    mesh(tube(0.3, 0.5, 0.22), red, g, 0.85);
    mesh(tube(0.3, 0.24, 0.75), red, g, 1.3);
    mesh(tube(0.52, 0.42, 0.25), red, g, 1.78);
    mesh(new THREE.SphereGeometry(0.52, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.35), red, g, 1.9);
    // In the air it needs something to hang on: a thin stand on the desk.
    const stand = new THREE.Group();
    mesh(tube(0.13, 0.13, 1), steel, stand).name = 'pole';
    mesh(tube(1.5, 1.7, 0.35), dark, stand, 0.17);
    scene.add(g, stand);
    return { g, stand };
  }
  const shown = new Map();
  const pull = mesh(tube(0.11, 0.11, 1), band, scene),
    goal = mesh(new THREE.SphereGeometry(0.34, 20, 14), band, scene),
    grip = mesh(new THREE.TorusGeometry(0.62, 0.07, 10, 36), glow, scene);
  for (const o of [pull, goal, grip]) (o.visible = o.castShadow = false);
  grip.renderOrder = 5;
  const green = new THREE.Color(0x2f9e5b),
    amber = new THREE.Color(0xe7a21b),
    hot = new THREE.Color(0xd6301a);
  const between = (o, a, b) => {
    const d = b.clone().sub(a),
      l = d.length() || 1e-3;
    o.position.copy(a).addScaledVector(d, 0.5);
    o.scale.set(1, 1, l);
    o.quaternion.setFromUnitVectors(UP, d.divideScalar(l));
  };
  // The ruler: a pole with a mark each 10 cm, from the place under the print up to it.
  const ruler = new THREE.Group(),
    pole = mesh(tube(0.2, 0.2, 1), dark, ruler),
    ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7, 0.34, 0.3), red, 24),
    foot = mesh(new THREE.RingGeometry(2.2, 2.6, 48), glow, ruler, 0.06);
  foot.castShadow = false;
  ruler.add(ticks);
  ruler.visible = false;
  scene.add(ruler);
  const place = new THREE.Matrix4();

  return {
    // `normal` is the surface where the pin goes in; without one it comes from above.
    addPin(p, normal) {
      const look = pin(),
        n = new THREE.Vector3(...(normal || [0, 0, 1])).addScaledVector(UP, 0.35).normalize(),
        q = new THREE.Quaternion().setFromUnitVectors(UP, n);
      look.q = mul(back(p.o.body.rotation()), q);
      shown.set(p, look);
    },
    update(sim, cam) {
      for (const [p, { g, stand }] of shown)
        if (!sim.pins.includes(p)) {
          scene.remove(g, stand);
          shown.delete(p);
        }
      for (const [p, { g, stand, q }] of shown) {
        const at = sim.spot(p.o, p.local);
        g.position.set(...at);
        g.quaternion.copy(mul(p.o.body.rotation(), q));
        stand.visible = at[2] > 3.5;
        stand.position.set(at[0], at[1], 0);
        const pole = stand.getObjectByName('pole');
        pole.scale.z = at[2];
        pole.position.z = at[2] / 2;
      }
      const h = sim.hand;
      grip.visible = !!h;
      const taut = h && sim.pulling() && sim.pull();
      pull.visible = goal.visible = !!taut;
      if (h) {
        const at = new THREE.Vector3(...sim.spot(h.o, h.local));
        grip.position.copy(at);
        grip.quaternion.copy(cam.quaternion);
        grip.scale.setScalar(Math.max(0.5, cam.position.distanceTo(at) / 42));
        if (taut) {
          const end = new THREE.Vector3(...h.goal);
          between(pull, at, end);
          goal.position.copy(end);
          const share = Math.min(1, sim.strainNow * sim.brittle);
          band.color.copy(share < 0.5 ? green.clone().lerp(amber, share * 2) : amber.clone().lerp(hot, share * 2 - 1));
          return { at: end, newtons: taut.newtons, share };
        }
      }
    },
    ruler(from, to) {
      ruler.visible = !!from;
      if (!from) return;
      const high = to - from[2];
      ruler.position.set(from[0], from[1], from[2]);
      pole.position.set(0, 0, high / 2);
      pole.scale.z = Math.max(0.01, high);
      for (let i = 0; i < 24; i++) {
        const on = (i + 1) * 10 <= high;
        place.makeScale(on ? ((i + 1) % 5 ? 1 : 1.9) : 0, on ? 1 : 0, on ? 1 : 0).setPosition(0, 0, (i + 1) * 10);
        ticks.setMatrixAt(i, place);
      }
      ticks.instanceMatrix.needsUpdate = true;
    },
  };
}
