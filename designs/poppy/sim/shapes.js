// three.js geometry of one part of a thing; also the collision mesh for round shapes
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export function geometry(p, fine = 1) {
  let g;
  if (p.kind === 'box') g = new RoundedBoxGeometry(...p.size, 4, p.r);
  else if (p.kind === 'rod') { const a = new THREE.Vector3(...p.a), b = new THREE.Vector3(...p.b), d = b.clone().sub(a); g = new THREE.CapsuleGeometry(p.r, d.length(), 10, 28); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(...a.add(b).multiplyScalar(.5)); return g; }
  else if (p.kind === 'ball') { g = new THREE.SphereGeometry(p.r, 36 * fine, 24 * fine); g.scale(...p.s); }
  else if (p.kind === 'turned') { g = new THREE.LatheGeometry(p.profile.map(q => new THREE.Vector2(...q)), 48 * fine); g.rotateX(Math.PI / 2); }
  else if (p.kind === 'ring') g = new THREE.TorusGeometry(p.R, p.r, 14 * fine, 44 * fine);
  return g;
}
export const solid = p => { const g = geometry(p); return { vertices: new Float32Array(g.attributes.position.array), indices: new Uint32Array(g.index.array) }; };
