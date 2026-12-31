// The toolpath of one sliced plate. Every extruding move is a ribbon that faces the viewer and is as wide as the line.
import { BufferAttribute, Color, GridHelper, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Scene, ShaderMaterial, Vector3, Box3 } from 'three';
import { $, $$, api, fill, grams, html, icon, link, time } from '../ui.js';
import { NoGraphics, Stage } from './stage.js';

const PAINT = ['#d9542b', '#e8a33d', '#c2182b', '#c94f7c', '#8a5a9e', '#8e6bbf', '#4f9d69', '#3f7fbf', '#d8c13a', '#45a5a5', '#2d7f86', '#9b8b6c', '#888888'];
const vertexShader = `
attribute vec4 ends; attribute float high; attribute float tall; attribute float layer; attribute float kind; attribute float tool; attribute float width;
uniform float from; uniform float to; uniform float moves; uniform int by; uniform vec3 paints[16]; uniform float hidden[16]; uniform float faded;
varying vec3 vColor; varying float vAcross; varying float vFace; varying float vDim; varying float vFar;
void main(){
  bool out_=layer<from||layer>to||(layer==to&&float(gl_InstanceID)>=moves)||hidden[int(kind)]>.5;
  vec3 a=vec3(ends.xy*.01,high*.01-tall*.5), b=vec3(ends.zw*.01,high*.01-tall*.5), p=mix(a,b,position.x);
  vec3 along=normalize(b-a+vec3(1e-6,0.,0.)), eye=normalize(cameraPosition-p);
  vec3 side=normalize(cross(along,eye)+vec3(0.,0.,1e-6));
  float reach=mix(tall,width*.01,clamp(length(side.xy),0.,1.))*.5;
  p+=side*position.y*reach+along*(position.x*2.-1.)*reach*.8;
  vAcross=position.y; vFace=side.z; vDim=layer==to?0.:faded;
  vec3 out3=normalize(cross(along,vec3(0.,0.,1.))+vec3(1e-6)); if(dot(out3,eye)<0.) out3=-out3; vFar=layer>=to-1.?.98:.60+.30*max(0.,dot(out3,normalize(vec3(-.45,-.8,0.))))+.12*eye.z; // from afar one line is under a pixel, so the wall it belongs to gives the light
  vColor=paints[by==0?int(tool):int(kind)];
  gl_Position=out_?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const fragmentShader = `
varying vec3 vColor; varying float vAcross; varying float vFace; varying float vDim; varying float vFar;
void main(){ float round_=sqrt(max(0.,1.-vAcross*vAcross)), near=1.-smoothstep(.35,1.1,fwidth(vAcross)), light=mix(vFar,.52+.42*round_+.16*vAcross*(vFace>0.?1.:-1.),near); vec3 c=vColor*light+vec3(.10*pow(round_,8.)*near); gl_FragColor=vec4(mix(c,vec3(.86,.855,.82),vDim),1.); }`;
const rgb = hex => { const n = parseInt(/^#([0-9a-f]{6})/i.exec(hex ?? '')?.[1] ?? '888888', 16), c = new Color(); c.r = (n >> 16) / 255; c.g = ((n >> 8) & 255) / 255; c.b = (n & 255) / 255; const top = Math.max(c.r, c.g, c.b); if (top < 0.34) { c.r += 0.34 - top; c.g += 0.34 - top; c.b += 0.34 - top; } return c; };

async function read(id, sha) {
  const r = await fetch(`/paths/${id}?v=${sha.slice(0, 8)}`); if (!r.ok) throw Error((await r.json().catch(() => ({}))).error ?? 'The toolpath did not load.');
  const data = await r.arrayBuffer(), size = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))), n = head.moves; let at = 4 + size;
  const take = (Type, count) => { const bytes = count * Type.BYTES_PER_ELEMENT, a = new Type(data.slice(at, at + bytes)); at += bytes; return a; };
  return { ...head, ends: take(Int16Array, n * 4), high: take(Uint16Array, n), layer: take(Uint16Array, n), kind: take(Uint8Array, n), tool: take(Uint8Array, n), width: take(Uint8Array, n) };
}
export async function paths(main, [id, want], { live } = {}) {
  const [s, t] = await Promise.all([api('slice', { id }), api('twin', { slice: id }).catch(() => null)]), guess = t?.prediction ?? null, state = { by: 0, only: false, playing: 0 };
  const hexOf = t => s.filaments.find(f => f.index === t + 1)?.hex;
  fill(main, html`<div class="bench paths"><div class="bench-bar"><a class="back" href="${s.version ? link('bench', s.version) : '#designs'}">← Model</a><h1>${s.label}</h1></div>
    <div class="bench-body"><div class="stage" id="stage"><div class="views" role="group" aria-label="Views">${[['iso', '3D'], ['front', 'Front'], ['left', 'Left'], ['top', 'Top'], ['fit', '']].map(([k, t]) => html`<button data-view="${k}" ${t ? '' : 'aria-label="Show everything"'}>${t || icon('fit', 16)}</button>`)}</div><div class="loading" id="loading"><i></i><span>Reading the toolpath…</span></div>
      <div class="layerbar"><output id="lz"></output><input type="range" id="layer" min="1" max="${s.layers ?? 1}" value="${s.layers ?? 1}" step="1" aria-label="Layer" />${guess?.layers ? html`<canvas id="strip" width="8" height="${guess.layers.length}" title="Predicted risk by layer"></canvas>` : ''}</div></div>
    <aside class="panel" aria-label="Controls"><div id="pane"></div></aside></div></div>`);
  let stage, closed = false, p, u;
  try { stage = new Stage($('#stage')); } catch (e) { if (!(e instanceof NoGraphics)) throw e; fill($('#loading'), html`<b>No 3D here</b><span>${e.message}</span>`); $('#loading').classList.add('stop'); }
  const close = () => { closed = true; live?.listeners.delete(heard); clearInterval(state.playing); main.oninput = main.onclick = null; stage?.close(); removeEventListener('keydown', keys); delete globalThis.labPaths; };
  const views = { iso: [-0.5, -0.75, 0.6], front: [0, -1, 0.02], left: [-1, 0, 0.02], top: [0, 0, 1] };
  const show = n => {
    const i = Math.min(p.layers.length, Math.max(1, n)) - 1, l = p.layers[i]; state.at = i; $('#layer').value = i + 1;
    u.to.value = i; u.from.value = state.only ? i : 0; const start = i ? p.layers[i - 1].end : 0, count = l.end - start; u.moves.value = start + Math.ceil(count * state.part); stage.draw(); pins();
    const tools = new Set(), kinds = new Set(); for (let k = start; k < l.end; k++) { tools.add(p.tool[k]); kinds.add(p.kind[k]); }
    fill($('#lz'), html`<b>${i + 1}</b><small>${l.z?.toFixed(2) ?? '?'} mm</small>`);
    fill($('#here'), html`<dl><div><dt>Layer</dt><dd>${i + 1} of ${p.layers.length}</dd></div><div><dt>Height</dt><dd>${l.z ?? '?'} mm <small>(${l.h ? +l.h.toFixed(2) : '?'} thick)</small></dd></div><div><dt>Printed after</dt><dd>${p.minutes != null && l.left != null ? html`≈ ${time((p.minutes - l.left) * 60)}` : 'unknown'}</dd></div><div><dt>Filament</dt><dd>${[...tools].map(t => html`<i class="swatch" style="background:${/^#[0-9a-f]{6}/i.exec(hexOf(t) ?? '')?.[0] ?? '#888'}"></i>`)}</dd></div><div><dt>Lines</dt><dd>${[...kinds].map(k => p.kinds[k].toLowerCase()).join(', ')}</dd></div></dl>`);
  };
  const pct = v => `${Math.round(v * 100)}%`;
  // A prediction reads as one: its range, what it cannot know, and how often it was right.
  const risks = () => { if (!guess) return ''; const r = t.record; return html`<h3>Where it may go wrong</h3><p class="sub"><b>A prediction, not a result.</b> ${guess.p === null ? '' : `${pct(guess.p)} chance that the print fails${guess.range.every(x => x !== null) && guess.range.length === 2 ? `, somewhere from ${pct(guess.range[0])} to ${pct(guess.range[1])}` : ''}.`} ${r.fair ? `Track record: ${r.fair} prints predicted before the start, ${r.expected.toFixed(1)} failures expected, ${r.failed} happened.` : 'It has no track record on real prints yet.'}</p>
    ${guess.risks.length ? html`<ol class="risks">${guess.risks.slice(0, 12).map((a, i) => html`<li class="${a.risk >= .25 ? 'high' : ''}"><button data-risk="${i}"><b>${((t) => t[0].toUpperCase() + t.slice(1))(`${a.on && a.on !== 'part' ? `${a.on} ` : ''}${a.what ?? 'unnamed risk'}`)}</b><small>${[a.p !== null && `${pct(a.p)} chance${a.low !== null && a.high !== null ? ` (${pct(a.low)} to ${pct(a.high)})` : ''}`, a.first !== null && (a.first === a.last ? `layer ${a.first}` : `layers ${a.first} to ${a.last}`), a.effect, a.count > 1 && `${a.count} places`].filter(Boolean).join(' · ')}</small></button>${state.risk === i ? html`<p>${a.evidence ?? ''}</p>${a.lower.length ? html`<p><b>Lowers it:</b> ${a.lower.join(' ')}</p>` : ''}` : ''}</li>`)}</ol>` : html`<p>No risk above the reporting limit.</p>`}${guess.cannot_tell.length ? html`<details><summary>What it cannot tell</summary><ul>${guess.cannot_tell.map(x => html`<li>${x}</li>`)}</ul></details>` : ''}`; };
  const pins = () => { if (!guess) return; stage.unlabel(/^r:/); guess.risks.forEach((a, i) => a.places.forEach((q, k) => { const [from, to] = q.layers ?? [a.first, a.last]; if (!(state.at + 1 >= from && state.at + 1 <= to) && state.risk !== i) return; stage.label(`r:${i}:${k}`, { at: new Vector3(q.x, q.y, Array.isArray(q.z) ? (state.risk === i ? q.z[1] : Math.min(q.z[1], p.layers[state.at].z ?? q.z[1])) : q.z ?? 0), text: String(i + 1), kind: a.risk >= .25 ? 'bad' : 'warn', title: `Predicted: ${a.what}`, press: () => { state.risk = i; paint(); } }); })); };
  // Follow the printer only while its report is fresh and the job uses exactly this file.
  const heard = l => { const box = $('#live'); if (!box || !p) return; const mine = s.jobs.some(j => j.id === l.job), on = mine && l.link === 'live' && ['printing', 'paused'].includes(l.state) && l.layer; if (!on) { box.hidden = !(mine && state.follow); if (state.follow) { state.follow = false; fill(box, html`<p class="note warn">The printer stopped reporting. This is no longer the live layer.</p>`); } return; }
    box.hidden = false; const key = `${l.layer}${state.follow}${l.state}${l.simulated}`; if (box.dataset.key !== key) { box.dataset.key = key; fill(box, html`<label class="switch"><input type="checkbox" id="follow" ${state.follow ? 'checked' : ''} /> Follow the ${l.simulated ? 'SIMULATED' : 'live'} print, now at layer ${l.layer}</label>`); } if (state.follow && state.at !== l.layer - 1) show(l.layer); };
  const paint = () => {
    const off = p.filament_mm.map(f => ({ ...f, part: f.slicer ? (f.slicer - f.read) / f.slicer : null }));
    fill($('#pane'), html`<div id="live" hidden></div><div class="seg wide" role="group" aria-label="Color by">${[['Filament', 0], ['Kind of line', 1]].map(([t, k]) => html`<button data-by="${k}" aria-pressed="${state.by === k}">${t}</button>`)}</div>
      <label class="switch"><input type="checkbox" id="only" ${state.only ? 'checked' : ''} /> Only this layer</label><label class="switch"><input type="checkbox" id="fade" ${u.faded.value ? 'checked' : ''} /> Pale lower layers</label>
      <div class="slider"><label for="part">Along the layer</label><input type="range" id="part" min="0" max="1" step="0.001" value="${state.part}" /></div><div class="acts"><button class="btn small" id="play">${icon(state.playing ? 'pause' : 'play', 15)} ${state.playing ? 'Stop' : 'Build it up'}</button></div><div id="here"></div>
      ${risks()}<h3>Lines</h3><ul class="legend tick">${p.used.map(k => html`<li><label><input type="checkbox" data-kind="${k}" ${u.hidden.value[k] ? '' : 'checked'} /><i style="background:${PAINT[k]}"></i>${p.kinds[k]}</label></li>`)}</ul>
      <h3>Whole plate</h3><dl><div><dt>Time</dt><dd>≈ ${time(s.seconds)}</dd></div><div><dt>Material</dt><dd>≈ ${grams(s.grams)}</dd></div><div><dt>Color changes</dt><dd>${s.changes ?? 'unknown'}</dd></div><div><dt>Purge</dt><dd>${s.purge_g === null ? 'unknown' : html`≈ ${grams(s.purge_g)}`}</dd></div></dl>
      <p class="sub">${p.moves.toLocaleString('en-GB')} lines. ${off.map(f => (f.slicer === null ? `Filament ${f.tool + 1}: the slicer gives no length to compare.` : Math.abs(f.part) < 0.002 ? `Filament ${f.tool + 1}: all ${(f.slicer / 1000).toFixed(2)} m of the slicer are drawn.` : `Filament ${f.tool + 1}: ${(f.read / 1000).toFixed(2)} of ${(f.slicer / 1000).toFixed(2)} m are drawn; the rest is purged and has no line.`)).join(' ')} Travel moves are not drawn.</p>${s.jobs.length ? html`<h3>Printed as</h3><ul class="rows">${s.jobs.map(j => html`<li><a href="${link('job', j.id)}">${j.title}</a></li>`)}</ul>` : ''}`);
    show(state.at + 1); if (live) { live.listeners.add(heard); if (live.state) heard(live.state); }
  };
  const stop = () => { clearInterval(state.playing); state.playing = 0; };
  function keys(e) { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || !p) return; if (e.key === 'ArrowUp' || e.key === 'PageUp') show(state.at + (e.key === 'PageUp' ? 11 : 2)); else if (e.key === 'ArrowDown' || e.key === 'PageDown') show(state.at - (e.key === 'PageDown' ? 9 : 0)); else if (e.key === 'ArrowLeft') stage.turnBy(-0.12, 0); else if (e.key === 'ArrowRight') stage.turnBy(0.12, 0); else return; e.preventDefault(); }
  if (!stage) return { close };
  main.oninput = e => { const t = e.target; if (t.id === 'follow') { state.follow = t.checked; $('#live').dataset.key = ''; heard(live.state); } if (t.id === 'layer') { stop(); if (state.follow) { state.follow = false; $('#live').dataset.key = ''; } show(+t.value); } if (t.id === 'only') { state.only = t.checked; show(state.at + 1); } if (t.id === 'fade') { u.faded.value = t.checked ? 0.72 : 0; stage.draw(); } if (t.id === 'part') { state.part = +t.value; show(state.at + 1); } if (t.dataset.kind) { u.hidden.value[t.dataset.kind] = t.checked ? 0 : 1; stage.draw(); } };
  main.onclick = e => { const t = e.target.closest('button'); if (!t) return; if (t.dataset.risk) { const i = +t.dataset.risk, a = guess.risks[i]; state.risk = state.risk === i ? null : i; paint(); if (state.risk === i && a.first) show(Math.round((a.first + a.last) / 2)); } if (t.dataset.view) stage.fit(views[t.dataset.view] && new Vector3(...views[t.dataset.view]), box); if (t.dataset.by) { state.by = +t.dataset.by; u.by.value = state.by; colors(); paint(); } if (t.id === 'play') { if (state.playing) stop(); else { if (state.at >= p.layers.length - 1) show(1); state.playing = setInterval(() => { if (state.at >= p.layers.length - 1) { stop(); return paint(); } show(state.at + 2); }, Math.max(30, 9000 / p.layers.length)); } paint(); } };
  addEventListener('keydown', keys);
  const colors = () => { u.paints.value.forEach((c, k) => c.copy(rgb(state.by ? PAINT[k] : hexOf(k)))); stage.draw(); };
  const strip = () => { const c = $('#strip'); if (!c) return; const g = c.getContext('2d'), n = guess.layers.length; guess.layers.forEach((v, i) => { g.fillStyle = v >= .5 ? '#c2281b' : v >= .25 ? '#e8772e' : v >= .1 ? '#eec15a' : '#dcdbd2'; g.fillRect(0, n - 1 - i, 8, 1); }); };
  const box = new Box3();
  (async () => {
    p = await read(id, s.file); if (closed) return;
    const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const tall = new Float32Array(p.moves); for (let i = 0; i < p.moves; i++) tall[i] = p.layers[p.layer[i]].h ?? 0.2;
    for (const [n, a, w] of [['ends', p.ends, 4], ['high', p.high, 1], ['tall', tall, 1], ['layer', p.layer, 1], ['kind', p.kind, 1], ['tool', p.tool, 1], ['width', p.width, 1]]) g.setAttribute(n, new InstancedBufferAttribute(a, w));
    g.instanceCount = p.moves; let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < p.ends.length; i += 2) { x0 = Math.min(x0, p.ends[i]); x1 = Math.max(x1, p.ends[i]); y0 = Math.min(y0, p.ends[i + 1]); y1 = Math.max(y1, p.ends[i + 1]); }
    box.set(new Vector3(x0 / 100, y0 / 100, 0), new Vector3(x1 / 100, y1 / 100, Math.max(...p.layers.map(l => l.z ?? 0))));
    const m = new ShaderMaterial({ vertexShader, fragmentShader, side: 2, uniforms: { from: { value: 0 }, to: { value: 0 }, moves: { value: 0 }, by: { value: 0 }, faded: { value: 0 }, paints: { value: Array.from({ length: 16 }, () => new Color()) }, hidden: { value: Array(16).fill(0) } } }); u = m.uniforms;
    const mesh = new Mesh(g, m), scene = new Scene(), grid = new GridHelper(256, 16, '#b9b8ae', '#cfcec5'); mesh.frustumCulled = false; grid.rotation.x = Math.PI / 2; grid.position.set(128, 128, -0.1); scene.add(mesh, grid); stage.extra = scene; stage.fit(new Vector3(...views.iso), box);
    $('#layer').max = p.layers.length; state.part = 1; state.at = Math.min(p.layers.length, Number(want) || p.layers.length) - 1; colors(); paint(); strip(); $('#loading').hidden = true; globalThis.labPaths = { stage, state, data: p, show };
  })().catch(e => { if (!closed) { fill($('#loading'), html`<b>No toolpath to show</b><span>${e.message}</span>`); $('#loading').classList.add('stop'); } });
  return { close };
}
