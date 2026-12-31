// The 3D stage: one renderer, one camera, one or two versions. It draws only when something changed.
import {
  ArrowHelper, BufferAttribute, BufferGeometry, Color, DoubleSide, GridHelper, Group, LineBasicMaterial, LineSegments, Matrix3, Matrix4, Mesh, MeshBasicMaterial,
  PerspectiveCamera, Plane, PlaneGeometry, Points, PointsMaterial, Ray, Raycaster, Scene, Sphere, Vector2, Vector3, Box3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MeshBVH } from 'three-mesh-bvh';
import { MODE, partMaterial } from './material.js';
import { clamp, free, reach, rest, solve, tree } from './motion.js';

export class NoGraphics extends Error {}


export class Stage {
  constructor(host, events = {}) {
    this.events = events; this.host = host; this.models = []; this.layout = 'one'; this.mix = 0.5; this.tool = 'look'; this.pose = {}; this.explode = 0; this.cut = null;
    this.canvas = document.createElement('canvas');
    this.canvas.tabIndex = 0; this.canvas.setAttribute('aria-label', '3D model. Arrow keys turn it, plus and minus zoom, question mark lists the keys.');
    const context = this.canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!context) throw new NoGraphics('This browser gives the page no 3D graphics.');
    this.renderer = new WebGLRenderer({ canvas: this.canvas, context, antialias: true });
    this.renderer.autoClear = false; this.renderer.localClippingEnabled = true; this.renderer.setClearColor('#e9e8e1');
    this.host.append(this.canvas);
    this.overlay = document.createElement('div'); this.overlay.className = 'pins'; this.host.append(this.overlay);
    this.camera = new PerspectiveCamera(28, 1, 1, 5000); this.camera.up.set(0, 0, 1); this.camera.position.set(-260, -340, 240);
    this.controls = new OrbitControls(this.camera, this.canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.14, zoomToCursor: true, screenSpacePanning: true, rotateSpeed: 0.9 });
    this.controls.addEventListener('change', () => this.draw());
    this.controls.addEventListener('start', () => { this.moving = true; }); this.controls.addEventListener('end', () => { this.moving = false; this.draw(); });
    this.plane = new Plane(new Vector3(-1, 0, 0), 0);
    this.frames = []; this.coarse = false; this.labels = new Map(); this.lost = false; this.closed = false;
    this.worker = new Worker('/solver.js', { type: 'module' }); this.asked = new Map(); this.count = 0;
    this.worker.onmessage = ({ data }) => { const q = this.asked.get(data.id); if (!q) return; this.asked.delete(data.id); data.error ? q.fail(Error(data.error)) : q.done(data.value); };
    this.worker.onerror = () => { for (const q of this.asked.values()) q.fail(Error('The geometry worker stopped.')); this.asked.clear(); };
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (this.closed) return; this.lost = true; this.events.lost?.(true); });
    this.canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.renderer.setClearColor('#e9e8e1'); this.resize(); this.events.lost?.(false); this.draw(); });
    this.resizer = new ResizeObserver(() => this.resize()); this.resizer.observe(host); this.resize();
    this.pointer();
  }
  ask(ask, body = {}, transfer = []) { const id = ++this.count; return new Promise((done, fail) => { this.asked.set(id, { done, fail }); this.worker.postMessage({ ask, id, ...body }, transfer); }); }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio)); this.renderer.setSize(w, h, false); this.draw();
  }
  close() {
    this.closed = true; this.resizer.disconnect(); this.controls.dispose(); this.worker.terminate(); this.abort?.abort();
    for (const m of this.models) this.drop(m);
    this.renderer.dispose(); this.renderer.forceContextLoss(); this.canvas.remove(); this.overlay.remove();
  }
  drop(model) { for (const p of model.parts) { p.mesh?.geometry.dispose(); p.mesh?.material.dispose(); } }

  // ---- Loading. Parts appear one by one; a broken file is reported and the rest still works.
  async add(version, side = 'a') {
    const model = { id: version.id, side, version, scene: new Scene(), parts: [], tree: tree(version.assembly), radius: 1, centre: new Vector3(), box: new Box3() };
    model.floor = new Group(); model.marks = new Group(); model.scene.add(model.floor, model.marks);
    model.parts = version.assembly.parts.map(p => ({ id: p.id, name: p.name, key: `${side}:${p.mesh?.id}:${p.id}`, spec: p, rest: new Matrix4().fromArray(p.transform), moved: new Matrix4(), world: new Matrix4(), visible: true, ghost: false, mesh: null, problem: p.mesh ? null : `The file ${p.file ?? ''} is not in the store.` }));
    this.models.push(model);
    let done = 0;
    await Promise.all(model.parts.map(async part => {
      if (part.problem) return;
      try {
        const g = await this.ask('load', { key: part.key, url: `/mesh/${part.spec.mesh.id}?v=${part.spec.mesh.sha.slice(0, 8)}` });
        if (this.closed) return;
        part.facts = g.facts;
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(g.positions, 3)); geometry.setAttribute('normal', new BufferAttribute(g.normals, 4, true));
       
        part.bvh = MeshBVH.deserialize(g.bvh, geometry); part.fine = geometry.index; part.rough = g.lod.length ? new BufferAttribute(g.lod, 1) : null; part.bad = g.bad;
        geometry.boundingBox = new Box3(new Vector3(...g.facts.min), new Vector3(...g.facts.max)); geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new Sphere());
        part.mesh = new Mesh(geometry, partMaterial(part.spec.color)); part.mesh.matrixAutoUpdate = false; part.mesh.userData.part = part;
        part.mesh.material.uniforms.open.value = g.facts.closed ? 0 : 1;
        model.scene.add(part.mesh);
      } catch (e) { part.problem = e.message; }
      done++; this.events.progress?.(model, done, model.parts.length); this.place();
    }));
    if (this.closed) return model;
    this.measureUp(model); this.place(); this.compile();
    return model;
  }
  compile() { try { for (const m of this.models) this.renderer.compile(m.scene, this.camera); } catch { /* the first frame compiles instead */ } }
  measureUp(model) {
    model.box.makeEmpty();
    for (const p of model.parts) if (p.mesh) model.box.union(p.mesh.geometry.boundingBox.clone().applyMatrix4(p.rest));
    if (model.box.isEmpty()) model.box.set(new Vector3(-50, -50, 0), new Vector3(50, 50, 50));
    model.box.getCenter(model.centre); model.radius = model.box.getSize(new Vector3()).length() / 2;
    model.floor.clear();
    const span = Math.max(100, Math.ceil((model.radius * 2.6) / 50) * 50), grid = new GridHelper(span, span / (span > 500 ? 50 : 10), '#b9b8ae', '#d3d2c9');
    grid.rotation.x = Math.PI / 2; grid.position.set(Math.round(model.centre.x / 10) * 10, Math.round(model.centre.y / 10) * 10, model.box.min.z - 0.05); grid.material.depthWrite = false; model.floor.add(grid);
  }

  // ---- Where each part stands: explode, then hand movement, then joints, then its place in the assembly.
  place() {
    for (const model of this.models) {
      const ids = model.parts.map(p => p.id), joints = solve(model.tree, ids, this.pose), away = new Vector3();
      // A part without its own direction moves away from the middle. The page names that as automatic.
      for (const p of model.parts) {
        const e = p.spec.explode, own = Array.isArray(e) && e.length === 3 && e.some(v => v);
        p.auto = !own;
        if (own) away.set(...e); else if (Array.isArray(e) && model.parts.some(q => q.spec.explode?.some?.(v => v))) away.set(0, 0, 0);
        else if (p.mesh) { p.mesh.geometry.boundingBox.getCenter(away).applyMatrix4(p.rest).sub(model.centre).multiplyScalar(0.9); if (away.length() < 1) away.set(0, 0, model.radius * 0.5); } else away.set(0, 0, 0);
        p.joint = joints.get(p.id);
        p.world.makeTranslation(away.multiplyScalar(this.explode)).multiply(p.moved).multiply(p.joint).multiply(p.rest);
        if (p.mesh) { p.mesh.matrix.copy(p.world); p.mesh.matrixWorldNeedsUpdate = true; p.mesh.visible = p.visible && !(this.layout === 'over' && model !== this.models[0] && this.models[0].parts.some(q => q.visible && this.same(p, q))); }
      }
      // The floor follows the lowest part, so a part that moves down stays in front of it.
      let low = Infinity; for (const p of model.parts) if (p.mesh && p.visible) low = Math.min(low, p.mesh.geometry.boundingBox.clone().applyMatrix4(p.world).min.z); model.floor.position.z = Number.isFinite(low) ? Math.min(0, low - model.box.min.z) : 0;
    }
    this.draw(); this.events.placed?.();
  }
  setPose(pose) { this.pose = pose; this.place(); }
  resetParts() { for (const m of this.models) for (const p of m.parts) p.moved.identity(); this.pose = {}; this.place(); }
  *parts(side) { for (const m of this.models) if (!side || m.side === side) yield* m.parts; }
  each(act) { for (const p of this.parts()) if (p.mesh) act(p.mesh.material.uniforms, p); this.draw(); }

  // ---- Looks
  setCut(cut) { // { normal:Vector3, at:number } in assembly coordinates; the side that the normal points to is removed
    this.cut = cut;
    if (cut) this.plane.set(cut.normal.clone().negate(), cut.at);
    for (const p of this.parts()) if (p.mesh) { const m = p.mesh.material, had = m.clippingPlanes?.length ?? 0; m.clippingPlanes = cut ? [this.plane] : null; m.uniforms.cutting.value = cut ? 1 : 0; if (had !== (cut ? 1 : 0)) m.needsUpdate = true; }
    this.draw();
  }
  setMode(mode, { limit, min, max, invert } = {}) {
    this.mode = mode;
    this.each(u => { u.mode.value = MODE[mode]; if (limit !== undefined) u.limit.value = limit; if (min !== undefined) u.scale.value.set(min, max); u.invert.value = invert ? 1 : 0; });
  }
  setUp(part, up) { // the direction that points away from the bed, in part coordinates
    const u = part.mesh.material.uniforms, p = part.mesh.geometry.attributes.position, d = up.clone().normalize();
    let low = Infinity;
    for (let i = 0, a = p.array; i < a.length; i += 3) low = Math.min(low, a[i] * d.x + a[i + 1] * d.y + a[i + 2] * d.z);
    u.up.value.copy(d); u.bed.value = low; part.up = d; this.draw();
  }
  amounts(part, values) { part.mesh.geometry.setAttribute('amount', new BufferAttribute(values, 1)); this.draw(); }
  ghost(part, on, strength = 0.5) {
    const m = part.mesh?.material; if (!m) return;
    part.ghost = on; m.transparent = on; m.depthWrite = !on; m.uniforms.xray.value = on ? 1 : 0; m.uniforms.opacity.value = on ? strength : 1; part.mesh.renderOrder = on ? 2 : 0; this.draw();
  }
  same(p, q) { return Boolean(p.spec.mesh && q.spec.mesh && p.spec.mesh.sha === q.spec.mesh.sha && p.rest.equals(q.rest)); }
  setLayout(layout, mix = this.mix) {
    this.layout = layout; this.mix = mix;
    for (const m of this.models) for (const p of m.parts) if (p.mesh) {
      const u = p.mesh.material.uniforms;
      p.own ??= u.color.value.clone();
      if (layout === 'over' && this.models.some(o => o !== m && o.parts.some(q => q.visible && this.same(p, q)))) { u.color.value.setRGB(0.68, 0.68, 0.65); this.ghost(p, false); if (m !== this.models[0]) { p.mesh.visible = false; continue; } }
      else if (layout === 'over') { u.color.value.setRGB(...(m.side === 'a' ? [0.36, 0.52, 0.72] : [0.9, 0.45, 0.25])); const share = m.side === 'a' ? 1 - mix : mix; this.ghost(p, share < 0.5, Math.max(0.04, share * 1.6)); p.mesh.renderOrder = share < 0.5 ? 2 : 0; }
      else { u.color.value.copy(p.own); this.ghost(p, false); }
      p.mesh.visible = p.visible;
    }
    this.draw();
  }

  // ---- Camera
  whole() { const b = new Box3(); for (const m of this.models) b.union(m.box); return b; }
  fit(direction, box = null) {
    const points = [];
    if (!box && this.layout === 'grid') { box = new Box3(); for (const m of this.models) { const s = m.box.getSize(new Vector3()); box.union(new Box3(new Vector3(-s.x / 2, -s.y / 2, 0), new Vector3(s.x / 2, s.y / 2, s.z))); } }
    else if (!box) { // the real outline from a sample of corners, so a slanted or thin model still fills the view
      box = new Box3(); const list = [...this.parts()].filter(p => p.mesh && p.visible);
      for (const p of list) { const a = p.mesh.geometry.attributes.position, step = Math.max(1, Math.floor((a.count * list.length) / 6000)); for (let i = 0; i < a.count; i += step) { const v = new Vector3().fromBufferAttribute(a, i).applyMatrix4(p.world); points.push(v); box.expandByPoint(v); } }
      if (box.isEmpty()) box = this.whole();
    }
    if (!points.length) for (let i = 0; i < 8; i++) points.push(new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    const ball = box.getBoundingSphere(new Sphere()), views = this.layout === 'side' ? 2 : 1, tall = this.stacked(), cell = this.layout === 'grid' ? this.views()[0] : null, w = cell?.w ?? this.host.clientWidth / (tall ? 1 : views), h = cell?.h ?? this.host.clientHeight / (tall ? views : 1);
    const d = direction?.clone().normalize() ?? this.camera.position.clone().sub(this.controls.target).normalize();
    if (Math.abs(d.z) > 0.999) { d.y -= 0.0012; d.normalize(); }
    // Fit the corners of the box, not a ball around it, or a flat part would look tiny.
    const right = new Vector3().crossVectors(this.camera.up, d).normalize(), over = new Vector3().crossVectors(d, right), half = Math.tan((this.camera.fov * Math.PI) / 360), aspect = w / h;
    let far = 1; const c = new Vector3();
    for (let round = 0; round < 5; round++) { // centre the outline on screen, then take the distance that holds it
      let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity]; far = 1;
      for (const p of points) { c.copy(p).sub(ball.center); far = Math.max(far, c.dot(d) + Math.max(Math.abs(c.dot(right)) / (half * aspect), Math.abs(c.dot(over)) / half) * (tall ? 1.45 : 1.2)); }
      for (const p of points) { c.copy(p).sub(ball.center); const z = far - c.dot(d), x = c.dot(right) / z, y = c.dot(over) / z; l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); t = Math.max(t, y); }
      ball.center.addScaledVector(right, ((l + r) / 2) * far).addScaledVector(over, ((b + t) / 2) * far);
    }
    this.controls.target.copy(ball.center); this.camera.position.copy(ball.center).addScaledVector(d, far); this.controls.minDistance = Math.max(1, ball.radius * 0.04); this.controls.maxDistance = ball.radius * 14;
    this.controls.update(); this.draw();
  }
  turnBy(x, y) { const o = this.camera.position.clone().sub(this.controls.target), up = this.camera.up; o.applyAxisAngle(up, x); const side = new Vector3().crossVectors(up, o).normalize(), angle = o.angleTo(up) - y; if (angle > 0.02 && angle < Math.PI - 0.02) o.applyAxisAngle(side, -y); this.camera.position.copy(this.controls.target).add(o); this.controls.update(); this.draw(); }
  zoomBy(f) { const o = this.camera.position.clone().sub(this.controls.target).multiplyScalar(f); if (o.length() > this.controls.minDistance && o.length() < this.controls.maxDistance) this.camera.position.copy(this.controls.target).add(o); this.controls.update(); this.draw(); }

  // ---- Drawing
  empty() { for (const m of this.models) this.drop(m); const keys = [...this.parts()].map(p => p.key); if (keys.length) this.worker.postMessage({ ask: 'forget', keys }); this.models = []; this.draw(); }
  // Many models under one camera. Each stands on the same floor with its middle in the same place.
  grid() {
    const n = this.models.length || 1, { clientWidth: w, clientHeight: h } = this.host; let cols = 1, best = 0;
    for (let c = 1; c <= n; c++) { const s = Math.min(w / c, (h / Math.ceil(n / c)) * 1.25); if (s > best + 1) { best = s; cols = c; } }
    return { cols, rows: Math.ceil(n / cols) };
  }
  line() { for (const m of this.models) m.scene.position.set(-m.centre.x, -m.centre.y, -m.box.min.z); this.draw(); }
  cutHalf(on) { this.setCut(on ? { normal: new Vector3(0, -1, 0), at: 0 } : null); }
  stacked() { return this.host.clientWidth < this.host.clientHeight * 1.05; }
  views() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (this.layout === 'grid') { const { cols, rows } = this.grid(); return this.models.map((m, i) => ({ x: ((i % cols) * w) / cols, y: (Math.floor(i / cols) * h) / rows, w: w / cols, h: h / rows, models: [m] })); }
    if (this.layout !== 'side' || this.models.length < 2) return [{ x: 0, y: 0, w, h, models: this.layout === 'over' ? this.models : this.models.slice(0, 1) }];
    return this.stacked() ? [{ x: 0, y: 0, w, h: h / 2, models: [this.models[0]] }, { x: 0, y: h / 2, w, h: h / 2, models: [this.models[1]] }] : [{ x: 0, y: 0, w: w / 2, h, models: [this.models[0]] }, { x: w / 2, y: 0, w: w / 2, h, models: [this.models[1]] }];
  }
  draw() { if (!this.wanted && !this.closed) { this.wanted = true; requestAnimationFrame(t => this.frame(t)); } }
  frame(time) {
    this.wanted = false;
    if (this.closed || this.lost) return;
    const busy = this.controls.update() || this.moving || this.playing;
    if (busy) { if (this.last) this.frames.push(time - this.last); this.last = time; if (this.frames.length > 40) this.frames.shift(); } else { this.last = 0; }
    // Half the frames too slow while moving: draw the light copy of big meshes until the view rests.
    const slow = this.frames.length > 8 && this.frames.toSorted((a, b) => a - b)[this.frames.length >> 1] > 30;
    if (slow) this.slowed = true;
    const coarse = Boolean(busy && this.slowed);
    if (coarse !== this.coarse) { this.coarse = coarse; for (const p of this.parts()) if (p.rough) p.mesh.geometry.setIndex(coarse ? p.rough : p.fine); }
    this.render();
    if (busy) this.draw(); else if (coarse) this.draw();
    this.events.drawn?.();
  }
  render() {
    const r = this.renderer; r.setScissorTest(true);
    for (const v of this.views()) {
      const y = this.host.clientHeight - v.y - v.h;
      r.setViewport(v.x, y, v.w, v.h); r.setScissor(v.x, y, v.w, v.h); this.lens(v); r.clear();
      v.models.forEach((m, i) => { m.floor.visible = i === 0 && !this.bare && this.camera.position.z > m.box.min.z + m.floor.position.z + m.scene.position.z; r.render(m.scene, this.camera); });
      if (this.extra) r.render(this.extra, this.camera);
    }
    this.pins();
  }
  lens(v) {
    const d = this.camera.position.distanceTo(this.controls.target), size = Math.max(100, ...this.models.map(m => m.radius)) * (1 + this.explode);
    this.camera.aspect = v.w / v.h; this.camera.near = Math.max(0.2, d - size * 6); this.camera.far = d + size * 8; this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }

  // ---- Pointing
  ray(x, y) {
    const v = this.views().find(v => x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h) ?? this.views()[0];
    this.lens(v);
    const caster = new Raycaster(); caster.setFromCamera(new Vector2(((x - v.x) / v.w) * 2 - 1, 1 - ((y - v.y) / v.h) * 2), this.camera);
    return { ray: caster.ray, view: v };
  }
  hit(x, y) {
    const { ray, view } = this.ray(x, y); let near = 0, far = Infinity;
    if (this.cut) { const side = this.plane.distanceToPoint(ray.origin), slope = this.plane.normal.dot(ray.direction), t = -side / slope; if (side < 0) { if (slope <= 0) return null; near = t; } else if (slope < 0) far = t; }
    let best = null; const local = new Ray(), back = new Matrix4();
    for (const m of view.models) for (const p of m.parts) {
      if (!p.mesh || !p.visible || p.ghost) continue;
      local.copy(ray).applyMatrix4(back.copy(p.world).invert());
      const h = p.bvh.raycastFirst(local, DoubleSide, near, far);
      if (!h) continue;
      const point = h.point.clone().applyMatrix4(p.world), d = point.distanceTo(ray.origin);
      if (!best || d < best.d) best = { d, part: p, model: m, point, local: h.point.clone(), normal: h.face.normal.clone().transformDirection(p.world), localNormal: h.face.normal.clone(), face: h.faceIndex, view };
    }
    // At a cut the first surface is the inner side. The point the person sees lies on the cut itself.
    if (best && this.cut && near > 0 && best.normal.dot(ray.direction) > 0) { best.point = ray.at(near, new Vector3()); best.local = best.point.clone().applyMatrix4(back.copy(best.part.world).invert()); best.normal = this.cut.normal.clone(); best.onCut = true; }
    return best;
  }
  snap(hit, x, y) { // to a corner of the mesh when one is within 12 px
    if (hit.onCut) return hit;
    const g = hit.part.mesh.geometry, i = hit.part.fine.array, p = g.attributes.position; let best = 12;
    for (let k = 0; k < 3; k++) { const l = new Vector3().fromBufferAttribute(p, i[hit.face * 3 + k]), w = l.clone().applyMatrix4(hit.part.world), s = this.screen(w, hit.view), d = Math.hypot(s.x - x, s.y - y); if (d < best) { best = d; hit = { ...hit, local: l, point: w, snapped: true }; } }
    return hit;
  }
  screen(point, v) { this.lens(v); const p = point.clone().project(this.camera); return { x: v.x + ((p.x + 1) / 2) * v.w, y: v.y + ((1 - p.y) / 2) * v.h, behind: p.z > 1 }; }
  pointer() {
    const c = this.canvas; let down = null, held = null;
    const at = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    this.abort = new AbortController(); const on = (type, act, o = {}) => c.addEventListener(type, act, { signal: this.abort.signal, ...o });
    on('pointerdown', e => {
      const [x, y] = at(e); down = { x, y, id: e.pointerId, t: e.timeStamp };
      if (held && e.pointerId !== held.id) { held = null; this.controls.enabled = true; return; } // a second finger zooms
      if (this.tool !== 'move' || e.button !== 0) return;
      const h = this.hit(x, y); if (!h) return;
      this.controls.enabled = false; e.stopImmediatePropagation(); c.setPointerCapture(e.pointerId);
      const jointed = h.model.tree.chain(h.part.id).some(free) && !this.pull;
      held = { id: e.pointerId, h, jointed, plane: new Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new Vector3()), h.point), start: h.point.clone(), moved: h.part.moved.clone(), pose: { ...this.pose }, grip: h.local.clone().applyMatrix4(h.part.rest) };
      this.events.grab?.(h.part, jointed);
    }, { capture: true });
    on('pointermove', e => {
      const [x, y] = at(e);
      if (!held || e.pointerId !== held.id) return;
      const p = this.ray(x, y).ray.intersectPlane(held.plane, new Vector3()); if (!p) return;
      if (held.jointed) { // the explode offset is not part of the joint space
        const offset = held.start.clone().sub(held.grip.clone().applyMatrix4(solve(held.h.model.tree, [held.h.part.id], held.pose).get(held.h.part.id)));
        this.pose = reach(held.h.model.tree, held.h.model.parts.map(q => q.id), this.pose, held.h.part.id, held.grip, p.sub(offset)); this.events.pose?.(this.pose);
      } else {
        const by = new Matrix4().makeTranslation(p.sub(held.start)), all = [held.h.part, ...held.h.model.parts.filter(q => !this.pull && held.h.model.tree.chain(q.id).some(j => j.parent === held.h.part.id))];
        held.group ??= all.map(q => [q, q.moved.clone()]); for (const [q, was] of held.group) q.moved.copy(by).multiply(was);
      }
      this.place();
    });
    const up = e => {
      const [x, y] = at(e);
      if (held && e.pointerId === held.id) { held = null; this.controls.enabled = true; this.events.released?.(); down = null; return; }
      if (down && e.type === 'pointerup' && e.button === 0 && Math.hypot(x - down.x, y - down.y) < 6 && e.timeStamp - down.t < 600) this.events.tap?.(this.hit(x, y), x, y, e);
      down = null;
    };
    on('pointerup', up); on('pointercancel', up);
  }

  // ---- Marks on the model: names, checks, loads, measures. HTML labels follow the points.
  label(id, { part, at, model, text, kind = '', title = '', press }) {
    this.unlabel(id);
    const el = document.createElement(press ? 'button' : 'span'); el.className = `pin ${kind}`; el.textContent = text; if (title) el.title = title; if (press) { el.type = 'button'; el.onclick = press; }
    this.overlay.append(el); this.labels.set(id, { el, part, at: at.clone(), model }); this.draw(); return el;
  }
  unlabel(match) { for (const [id, l] of this.labels) if (id === match || (match instanceof RegExp && match.test(id))) { l.el.remove(); this.labels.delete(id); } this.draw(); }
  point(l) { return l.part ? l.at.clone().applyMatrix4(l.part.world) : l.at; }
  pins() {
    if (!this.labels.size) return;
    const views = this.views(), busy = this.moving || this.playing;
    for (const l of this.labels.values()) {
      const v = views.find(v => v.models.includes(l.model)) ?? views[0], p = this.point(l), s = this.screen(p, v), out = s.behind || s.x < v.x || s.x > v.x + v.w || s.y < v.y || s.y > v.y + v.h || (l.part && !l.part.visible);
      l.el.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`; l.el.hidden = out;
      if (!busy && !out && l.part) { const h = this.hit(s.x, s.y); l.el.classList.toggle('hid', Boolean(h) && h.d < p.distanceTo(this.camera.position) - 0.6); }
    }
  }
  lines(model, name, points, color, { through = false, part = null } = {}) {
    this.unline(model, name);
    if (!points.length) return this.draw();
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(Float32Array.from(points), 3));
    const l = new LineSegments(g, new LineBasicMaterial({ color, depthTest: !through, transparent: through, clippingPlanes: this.cut && !through ? [this.plane] : null })); l.name = name; l.renderOrder = 5; l.frustumCulled = false;
    if (part) { l.matrixAutoUpdate = false; l.matrix = part.mesh.matrix; }
    model.marks.add(l); this.draw(); return l;
  }
  dots(model, name, points, values, [low, high]) { // blue is low, red is high
    this.unline(model, name); const g = new BufferGeometry(), colors = new Float32Array(points.length), c = new Color();
    for (let i = 0; i < values.length; i++) { c.setHSL(0.6 * (1 - clamp((values[i] - low) / (high - low || 1), 0, 1)), 0.85, 0.5); colors.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('position', new BufferAttribute(Float32Array.from(points), 3)); g.setAttribute('color', new BufferAttribute(colors, 3));
    const d = new Points(g, new PointsMaterial({ size: 6, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true, opacity: 0.85 })); d.name = name; d.renderOrder = 4; d.frustumCulled = false; model.marks.add(d); this.draw();
  }
  unline(model, match) { for (const o of [...model.marks.children]) if (o.name === match || (match instanceof RegExp && match.test(o.name))) { model.marks.remove(o); o.traverse(c => { c.geometry?.dispose(); c.material?.dispose?.(); }); } this.draw(); }
  arrow(model, name, from, direction, length, color) { const a = new ArrowHelper(direction.clone().normalize(), from, length, color, length * 0.28, length * 0.16); a.name = name; a.line.material.depthTest = a.cone.material.depthTest = false; a.renderOrder = 6; model.marks.add(a); this.draw(); return a; }
  // Time real frames: turn the view, wait for the graphics card each time, and report.
  async bench(count = 90) {
    const times = [], gl = this.renderer.getContext(), pixel = new Uint8Array(4), triangles = () => this.renderer.info.render.triangles;
    this.moving = true; let shown = 0;
    for (let i = 0; i < count; i++) { await new Promise(requestAnimationFrame); const t = performance.now(); this.turnBy(0.03, 0); this.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); times.push(performance.now() - t); shown = Math.max(shown, triangles()); }
    this.moving = false; this.draw(); times.sort((a, b) => a - b);
    return { median: times[count >> 1], p95: times[Math.floor(count * 0.95)], worst: times.at(-1), triangles: [...this.parts()].reduce((n, p) => n + (p.mesh && p.visible ? p.fine.count / 3 : 0), 0) };
  }
}
