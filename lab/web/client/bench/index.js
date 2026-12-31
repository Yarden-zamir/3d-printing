// The bench: look at a version, take it apart, cut it, move its joints, measure it, and hold it against another one.
import { Matrix4, Vector3 } from 'three';
import { $, $$, api, badge, fill, html, icon, link, mark, mm, post, raw, toast, value, when } from '../ui.js';
import { judging, verdict } from '../designs.js';
import { choosePublic } from '../prints.js';
import { NoGraphics, Stage } from './stage.js';
import { free, limitsOf, rest } from './motion.js';
export { paths } from './paths.js';
export { NoGraphics, Stage, Vector3 };

const VIEWS = { iso: ['3D', [-0.55, -0.72, 0.5]], front: ['Front', [0, -1, 0]], back: ['Back', [0, 1, 0]], left: ['Left', [-1, 0, 0]], right: ['Right', [1, 0, 0]], top: ['Top', [0, 0, 1]], bottom: ['Below', [0, 0, -1]] };
const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, UPS = { '+z': [0, 0, 1], '-z': [0, 0, -1], '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0] };
const TOUCH = 0.02; // overlaps under this depth are parts that only touch
const KEYS = [['← → ↑ ↓', 'turn the view'], ['+ −', 'zoom'], ['0', 'show everything'], ['1 to 7', '3D, front, back, left, right, top, below'], ['L  M  V  C', 'look, measure, move, comment'], ['E', 'take apart and back'], ['X', 'cut on and off'], ['I', 'only the selected part'], ['H', 'hide the selected part'], ['A', 'show all parts'], ['P', 'play the joints'], ['Esc', 'clear']];

export async function bench(main, [id, otherId]) {
  const [a, b] = await Promise.all([api('version', { id }), otherId ? api('version', { id: otherId }) : null]), design = await api('design', { id: a.design });
  const state = { tab: 'parts', selected: null, tool: 'look', explode: 0, cut: { axis: 'x', at: 0.5, flip: false, on: false, normal: null }, look: 'plain', up: '+z', limit: 45, wall: 1.2, pose: {}, loads: true, clash: true, pull: false, pairs: [], measure: [], playing: null, diff: 0.5, sizes: {} };
  fill(main, html`<div class="bench"><div class="bench-bar"><a class="back" href="${link('design', a.design)}">← ${design.title}</a>
      <label><span class="hide">Version</span><select id="ver">${design.versions.map(v => html`<option value="${v.id}" ${v.id === a.id ? 'selected' : ''}>${v.label}</option>`)}</select></label><h1 class="hide">${a.label}</h1>${badge(a.status)}
      <label class="with"><span>with</span><select id="with"><option value="">nothing</option>${design.versions.filter(v => v.id !== a.id).map(v => html`<option value="${v.id}" ${v.id === b?.id ? 'selected' : ''}>${v.label}</option>`)}${b && b.design !== a.design ? html`<option selected value="${b.id}">${b.label}</option>` : ''}</select></label>
      ${b ? html`<div class="seg" role="group" aria-label="How to compare">${[['side', 'Side by side'], ['over', 'On top'], ['diff', 'Difference']].map(([k, t], i) => html`<button data-layout="${k}" aria-pressed="${i === 0}">${t}</button>`)}</div>` : ''}</div>
    <div class="bench-body"><div class="stage" id="stage"><div class="toolbox" role="toolbar" aria-label="Tools">${[['look', 'eye', 'Look and select (L)'], ['measure', 'ruler', 'Measure (M)'], ['move', 'hand', 'Move parts and joints (V)'], ['comment', 'note', 'Comment on a place (C)']].map(([k, i, t]) => html`<button data-tool="${k}" aria-pressed="${k === 'look'}" aria-label="${t}" title="${t}">${icon(i, 20)}</button>`)}</div>
      <div class="views" role="group" aria-label="Views">${Object.entries(VIEWS).map(([k, [t]]) => html`<button data-view="${k}">${t}</button>`)}<button data-view="fit" aria-label="Show everything" title="Show everything (0)">${icon('fit', 16)}</button><button data-view="full" aria-label="Full screen" title="Full screen">${icon('full', 16)}</button><button data-view="keys" aria-label="Keys" title="Keys (?)">${icon('key', 16)}</button></div>
      <div class="hint" id="hint" role="status"></div><button class="clash" id="clash" hidden></button><div class="names" ${b ? '' : 'hidden'}><b>${a.label}</b><b>${b?.label}</b></div><div class="loading" id="loading"><i></i><span>Reading the parts…</span></div><div class="keys" id="keys" hidden><h3>Keys</h3><dl>${KEYS.map(([k, t]) => html`<div><dt>${k}</dt><dd>${t}</dd></div>`)}</dl></div></div>
    <aside class="panel" aria-label="Controls"><div class="tabs" role="tablist">${[['parts', 'Parts'], ...(a.parameters.length ? [['sizes', 'Sizes']] : []), ['cut', 'Cut'], ['joints', 'Move'], ['print', 'Print'], ['checks', 'Checks'], ['notes', 'Notes']].map(([k, t]) => html`<button role="tab" data-tab="${k}" id="tab-${k}" aria-controls="pane" aria-selected="${k === 'parts'}">${t}</button>`)}</div><div id="pane" role="tabpanel" tabindex="-1"></div></aside></div></div>`);

  let stage;
  const models = [], hint = text => { $('#hint').textContent = text ?? ''; };
  const all = () => (stage ? [...stage.parts()] : []), mine = () => (stage ? [...stage.parts('a')] : []);
  const versions = [a, b].filter(Boolean), joints = [...new Map(versions.flatMap(v => v.assembly.joints).filter(free).map(j => [j.id, j])).values()], hasLoads = versions.some(v => v.assembly.loads.length);

  // ---- Panel
  const area = part => { // surface steeper than the limit, bed contact left out
    const g = part.mesh.geometry, p = g.attributes.position.array, i = part.fine.array, u = part.mesh.material.uniforms, d = u.up.value, bed = u.bed.value, steep = Math.sin((state.limit * Math.PI) / 180); let sum = 0;
    for (let k = 0; k < i.length; k += 3) {
      const [s, t, r] = [i[k] * 3, i[k + 1] * 3, i[k + 2] * 3], ux = p[t] - p[s], uy = p[t + 1] - p[s + 1], uz = p[t + 2] - p[s + 2], vx = p[r] - p[s], vy = p[r + 1] - p[s + 1], vz = p[r + 2] - p[s + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z), n = (x * d.x + y * d.y + z * d.z) / l;
      if (-n > steep && !(n < -0.95 && p[s] * d.x + p[s + 1] * d.y + p[s + 2] * d.z - bed < 0.06)) sum += l / 2;
    }
    return sum;
  };
  const size = f => [0, 1, 2].map(k => (f.max[k] - f.min[k]).toFixed(1)).join(' × ');
  const unit = p => (p.unit ? ` ${p.unit}` : ''), moved = () => a.parameters.filter(p => state.sizes[p.name] !== undefined && state.sizes[p.name] !== p.value);
  const PANES = {
    sizes: () => html`<p class="sub">Change a size and build a new draft. This version stays as it is.</p><form id="sizes">${a.parameters.map((p, i) => { const v = state.sizes[p.name] ?? p.value, id = `size-${i}`, why = p.why ? html`<small>${p.why}</small>` : ''; return Array.isArray(p.options) ? html`<label class="field" for="${id}">${p.label ?? p.name}<select id="${id}" data-size="${p.name}">${p.options.map(o => html`<option ${o === v ? 'selected' : ''}>${o}</option>`)}</select>${why}</label>` : typeof p.value === 'boolean' ? html`<label class="switch"><input type="checkbox" id="${id}" data-size="${p.name}" ${v ? 'checked' : ''} /> ${p.label ?? p.name}</label>` : html`<div class="slider"><label for="${id}">${p.label ?? p.name}<output>${v}${unit(p)}</output></label><input type="range" id="${id}" data-size="${p.name}" min="${p.min}" max="${p.max}" step="${p.step ?? 'any'}" value="${v}" ${p.min === undefined || p.max === undefined ? 'disabled' : ''} /><div class="ends"><small>${p.min}${unit(p)}</small>${why}<small>${p.max}${unit(p)}</small></div></div>`; })}
      <label class="field">Why? <input name="note" maxlength="4000" placeholder="Optional" /></label><div class="acts"><button class="btn" id="build" ${moved().length && !state.building ? '' : 'disabled'}>${state.building ? 'Building…' : 'Build a draft'}</button>${moved().length ? html`<button type="button" class="link" data-act="asbefore">As before</button>` : ''}</div>${state.failed ? html`<p class="note bad" role="alert">${state.failed}</p>` : ''}<p class="sub">A new draft has no checks and no sliced file yet.</p></form>`,
    parts() {
      const s = state.selected, trouble = all().filter(p => p.problem || (p.facts && (!p.facts.closed || p.facts.inside_out || p.facts.notes.length)));
      return html`${!a.recorded ? html`<p class="note warn">No assembly is recorded. Every file stands where its own coordinates put it.</p>` : ''}
        ${trouble.length ? html`<div class="note bad">${icon('warn', 18)}<div><b>${trouble.length} ${trouble.length === 1 ? 'mesh has' : 'meshes have'} a problem</b>${trouble.slice(0, 8).map(p => html`<p><button class="link" data-select="${p.key}">${p.name}</button>: ${p.problem ?? faults(p.facts)}</p>`)}</div></div>` : ''}
        ${s ? card(s) : html`<p class="sub">Press a part in the picture or in the list.</p>`}
        <div class="slider"><label for="explode">Take apart</label><input type="range" id="explode" min="0" max="1.5" step="0.01" value="${state.explode}" /></div>
        <div class="acts"><button class="btn small alt" data-act="all">Show all</button><button class="btn small alt" data-act="reset">Put everything back</button></div>
        ${versions.map((v, k) => html`${b ? html`<h3>${v.label}</h3>` : ''}<ul class="partlist">${groups(stage ? [...stage.parts(k ? 'b' : 'a')] : []).map(row)}</ul>`)}`;
    },
    cut: () => html`<label class="switch"><input type="checkbox" id="cut-on" ${state.cut.on ? 'checked' : ''} /> Cut the model open</label>
      <div class="seg wide" role="group" aria-label="Direction of the cut">${[['x', 'X'], ['y', 'Y'], ['z', 'Z'], ['view', 'As I look']].map(([k, t]) => html`<button data-axis="${k}" aria-pressed="${state.cut.axis === k}">${t}</button>`)}</div>
      <div class="slider"><label for="cut-at">Where <output id="cut-out"></output></label><input type="range" id="cut-at" min="0" max="1" step="0.001" value="${state.cut.at}" /></div>
      <label class="switch"><input type="checkbox" id="cut-flip" ${state.cut.flip ? 'checked' : ''} /> Show the other half</label>
      <p class="sub">Hatched faces are solid material. Measuring works on the cut too, for example to read a gap in a joint.</p>`,
    joints: () => html`${joints.length ? html`<div class="acts"><button class="btn small" data-act="play">${icon(state.playing ? 'pause' : 'play', 15)} ${state.playing ? 'Stop' : 'Move all joints'}</button><button class="btn small alt" data-act="rest">Rest position</button></div>
        ${joints.map(j => { const l = limitsOf(j), unit = j.type === 'prismatic' ? ' mm' : '°', v = state.pose[j.id] ?? rest(j), one = (val, k) => html`<input type="range" data-joint="${j.id}" data-k="${k}" min="${l.min}" max="${l.max}" step="0.1" value="${val}" aria-label="${j.id}${k === '' ? '' : ' ' + 'XYZ'[k]}" />`; return html`<div class="slider joint"><label>${j.id.replace(/-/g, ' ')} <output data-out="${j.id}">${[v].flat().map(x => x.toFixed(1)).join(' / ')}${unit}</output></label>${j.type === 'ball' ? v.map(one) : one(v, '')}<small><span>${l.min}${unit}</span><span>${l.known ? { measured: 'limits measured', designed: 'limits designed, not measured', assumed: 'limits assumed' }[j.status] ?? 'source of limits unknown' : 'limits unknown, this range is a guess'}</span><span>${l.max}${unit}</span></small></div>`; })}` : html`<p class="unknown">No joint is recorded for this version.</p>`}
      ${versions.some(v => v.assembly.lost_joints.length) ? html`<p class="note warn">Left out, because a part is missing: ${versions.flatMap(v => v.assembly.lost_joints).join(', ')}</p>` : ''}${models.some(m => m.tree.loops.length) ? html`<p class="note warn">These joints close a loop and do not move here: ${models.flatMap(m => m.tree.loops).join(', ')}</p>` : ''}
      <h3>Move by hand</h3><p class="sub">Choose the hand tool and drag a part. A part on a joint turns within its limits.</p><label class="switch"><input type="checkbox" id="pull" ${state.pull ? 'checked' : ''} /> Ignore joints, pull parts out</label>
      <h3>Overlaps</h3><label class="switch"><input type="checkbox" id="clash-on" ${state.clash ? 'checked' : ''} /> Check while I move</label><div id="pairs">${pairs()}</div>
      ${hasLoads ? html`<label class="switch"><input type="checkbox" id="loads" ${state.loads ? 'checked' : ''} /> Show the forces</label>` : ''}`,
    print: () => html`<div class="seg wide" role="group" aria-label="Color by">${[['plain', 'Filament'], ['overhang', 'Overhangs'], ['value', 'Wall']].map(([k, t]) => html`<button data-look="${k}" aria-pressed="${state.look === k}">${t}</button>`)}</div>
      ${state.look === 'overhang' ? html`<h3>Which way is up while printing?</h3><div class="seg wide" role="group" aria-label="Up while printing">${Object.keys(UPS).map(k => html`<button data-up="${k}" aria-pressed="${state.up === k}">${k.toUpperCase().replace('-', '−')}</button>`)}</div><button class="btn small alt" data-act="bed" aria-pressed="${state.tool === 'bed'}">Press the face that lies on the bed</button>
        <p class="sub">${state.selected ? html`Applies to <b>${state.selected.name}</b> only.` : 'Applies to all parts. Select one part first to set it alone.'}</p>
        <div class="slider"><label for="limit">Steeper than <output>${state.limit}°</output> from upright</label><input type="range" id="limit" min="20" max="80" value="${state.limit}" /></div>
        <ul class="legend"><li><i style="background:#db2115"></i>flat ceiling</li><li><i style="background:#f2a833"></i>just over the limit</li><li><i style="background:#5c8cc7"></i>on the bed</li></ul><p id="steep"></p><p class="sub">This is the angle of each surface only. It does not know bridges, supports or the slicer.</p>` : ''}
      ${state.look === 'value' ? html`<div class="slider"><label for="wall">Red below <output>${state.wall.toFixed(1)} mm</output></label><input type="range" id="wall" min="0.4" max="4" step="0.1" value="${state.wall}" /></div><p id="wall-said"></p><p class="sub">Measured straight inward from each corner of the mesh to the next surface. Next to a sharp edge it reads thin, on a slant too thick.</p>` : ''}
      ${a.slice_list.length ? html`<h3>Sliced files</h3><ul class="rows">${a.slice_list.map(s => html`<li><a href="${link('paths', s.id)}">${s.label}</a><small>${s.changes === null ? 'changes unknown' : `${s.changes} color ${s.changes === 1 ? 'change' : 'changes'}`}</small></li>`)}</ul>` : html`<p class="unknown">No sliced file is stored for this version.</p>`}<div id="plans"></div>`,
    checks: () => html`${found()}${a.check_list.length ? html`<ul class="checklist">${[...a.check_list].sort((x, y) => 'fail warn unknown pass'.split(' ').indexOf(x.status) - 'fail warn unknown pass'.split(' ').indexOf(y.status)).map(c => html`<li><details ${c.status === 'fail' ? 'open' : ''}><summary>${badge(c.status)} <b>${c.name}</b>${c.value !== null ? html`<span>${+c.value.toFixed(3)} ${c.unit ?? ''}${c.limit_value !== null ? ` / ${c.limit_value}` : ''}</span>` : ''}</summary><p><b>How</b> ${c.method}</p><p><b>Does not show</b> ${c.limitations ?? html`<span class="unknown">no limitation is written down</span>`}</p>${places(c).length ? html`<button class="link" data-check="${c.id}">Show the place</button>` : html`<p class="sub">No place on the model is recorded.</p>`}</details></li>`)}</ul>` : html`<p class="unknown">No check has run on this version.</p>`}
      <h3>Mesh files</h3><p class="sub">Counted from the stored files: ${all().filter(p => p.facts?.closed).length} of ${all().filter(p => p.facts || p.problem).length} are closed, ${(all().reduce((n, p) => n + (p.facts?.triangles ?? 0), 0)).toLocaleString('en-GB')} triangles in total.</p>`,
    notes: () => html`${verdict(a)}<h3>Why</h3><p>${a.rationale ?? html`<span class="unknown">no reason recorded</span>`}</p>${a.changes ? html`<h3>Change</h3><p>${a.changes}</p>` : ''}
      <h3>Comments</h3>${a.comments.length ? html`<ol class="comments">${a.comments.map((c, i) => html`<li><b>${c.place ? html`<button class="link" data-comment="${i}">${i + 1}</button>` : i + 1}</b><div><p>${c.note}</p><small>${c.by}, ${when(c.at)}</small></div></li>`)}</ol>` : html`<p class="sub">None yet. Choose the comment tool and press the place you mean.</p>`}
      <form id="say">${state.place ? html`<p class="sub">About <b>${state.place.part.name}</b>, the marked place.</p>` : ''}<label>New comment<textarea name="note" rows="2" maxlength="4000" required placeholder="What should change?"></textarea></label><button class="btn small">Save for the next draft</button></form>
      <h3>Files</h3><ul class="rows">${a.files.filter(f => f.role !== 'mesh').map(f => html`<li><a href="/file/${f.id}?v=${f.sha.slice(0, 8)}" target="_blank" rel="noopener">${f.name}</a><small>${f.role}</small></li>`)}</ul><section id="pub"></section>`,
  };
  const faults = f => [f.open_edges && `${f.open_edges} open edges`, f.crowded_edges && `${f.crowded_edges} edges with more than two faces`, f.flipped_edges && `${f.flipped_edges} edges with a turned face`, f.inside_out && 'the surface points inward', ...f.notes].filter(Boolean).join(', ');
  const card = s => html`<div class="card part"><h3>${raw(`<i class="swatch" style="background:${/^#[0-9a-f]{6}$/i.test(s.spec.color ?? '') ? s.spec.color : '#ccc'}"></i>`)}${s.name}</h3><p class="sub">${s.spec.material ?? 'material unknown'}${s.spec.context ? ' · an existing thing, not printed' : ''}</p>${s.facts ? html`<dl><div><dt>Size</dt><dd>${size(s.facts)} mm</dd></div><div><dt>Volume</dt><dd>${s.facts.volume_mm3 === null ? value(null, 'A mesh with open edges has no volume.', { unknown: 'unknown' }) : `${(s.facts.volume_mm3 / 1000).toFixed(2)} cm³`}</dd></div><div><dt>Triangles</dt><dd>${s.facts.triangles.toLocaleString('en-GB')}</dd></div><div><dt>Mesh</dt><dd>${s.facts.closed ? 'closed' : html`<b class="bad">${faults(s.facts)}</b>`}</dd></div></dl>` : html`<p class="bad">${s.problem ?? 'Reading…'}</p>`}
      <div class="acts"><button class="btn small" data-act="only">${icon('solo', 15)} Only this</button><button class="btn small alt" data-act="hide">${icon('off', 15)} Hide</button><button class="btn small alt" data-act="glass" aria-pressed="${s.ghost}">${icon('ghost', 15)} See through</button></div></div>`;
  // Sixty feet and pins would bury the list, so parts that share a name stem fold into one row.
  const groups = list => { const by = new Map(); for (const p of list) { const stem = p.name.replace(/[-_ ]?(L|R|left|right|\d+|-\d+)(?=([-_ ]|$))/gi, '').replace(/[-_ ]+$/, '') || p.name; by.set(stem, [...(by.get(stem) ?? []), p]); } return list.length > 24 ? [...by].map(([name, parts]) => ({ name, parts })) : list.map(p => ({ name: p.name, parts: [p] })); };
  const row = ({ name, parts }) => { const s = parts.includes(state.selected), on = parts.some(p => p.visible), hex = /^#[0-9a-f]{6}$/i.exec(parts[0].spec.color ?? '')?.[0] ?? '#ccc'; return html`<li class="${s ? 'on' : ''} ${on ? '' : 'gone'}"><button class="name" data-select="${parts[(parts.indexOf(state.selected) + 1) % parts.length].key}" aria-pressed="${s}"><i class="swatch" style="background:${hex}"></i><span>${name}${parts.length > 1 ? html` <small>×${parts.length}</small>` : ''}</span>${parts.some(p => p.problem) ? icon('warn', 15) : ''}</button><button class="round" data-eye="${parts.map(p => p.key).join('\n')}" aria-label="${on ? 'Hide' : 'Show'} ${name}">${icon(on ? 'eye' : 'off', 16)}</button></li>`; };
  const pairs = () => { if (!state.clash) return ''; if (state.explode > 0.001) return html`<p class="sub">Overlaps are checked while the model is together.</p>`; if (!state.checked) return html`<p class="sub">Checking…</p>`; const list = state.pairs.filter(p => p.kind !== 'touch').sort((x, y) => y.depth - x.depth), touch = state.pairs.length - list.length; return html`${list.length ? html`<ul class="rows pairs-list">${list.slice(0, 12).map(p => html`<li><button class="link" data-pair="${p.a}|${p.b}|${p.side}">${p.names.join(' and ')}</button><small class="${p.kind === 'fit' ? '' : 'bad'}">${p.kind === 'fit' ? `designed press fit, ${mm(p.depth)}` : p.contained && !p.segments.length ? 'one inside the other' : `at least ${mm(p.depth)} deep`}${p.open ? ' · uncertain, open mesh' : ''}</small></li>`)}</ul>${list.length > 12 ? html`<p class="sub">and ${list.length - 12} more</p>` : ''}` : html`<p><b class="good">No overlap in this position.</b></p>`}${touch ? html`<p class="sub">${touch} pairs touch without a measurable overlap.</p>` : ''}<p class="sub">Exact crossing of the stored surfaces, in this one position. The depth is the deepest of up to ${state.samples ?? 0} tested points, so the true depth can be larger. Bending, print tolerance and the path between positions are not included.</p>`; };
  const places = c => { const d = c.detail ?? {}, list = [d.places, d.points, d.at && [d.at]].find(Array.isArray) ?? []; return list.map(p => (Array.isArray(p) ? { at: p, part: d.part } : p)).filter(p => Array.isArray(p.at) && p.at.length === 3 && p.at.every(Number.isFinite)); };

  // What the test bench would change first, and its measured points. The points belong to the position at rest.
  const found = () => { const v = state.report; if (!v) return ''; return html`${v.problems.length ? html`<h3>Change first</h3><ol class="todo-list">${v.problems.slice(0, 6).map((p, i) => html`<li>${Array.isArray(p.at) ? html`<button class="link" data-problem="${i}">${p.part ? `${p.part}: ` : ''}${p.what}</button>` : html`<b>${p.part ? `${p.part}: ` : ''}${p.what}</b>`}<p>${p.change ?? ''}</p></li>`)}</ol>` : ''}${v.layers.length ? html`<h3>Show on the model</h3><div class="acts">${v.layers.map((l, i) => html`<button class="btn small alt" data-dots="${i}" aria-pressed="${state.dots === i}">${l.title}${l.part ? html` <small>${l.part}</small>` : ''}</button>`)}</div>${v.layers[state.dots] ? html`<p class="ramp"><small>${v.layers[state.dots].range?.[0]} ${v.layers[state.dots].unit ?? ''}</small><i></i><small>${v.layers[state.dots].range?.[1]} ${v.layers[state.dots].unit ?? ''}</small></p>` : ''}` : ''}${v.only_print.length || v.assumptions.length ? html`<details class="assumed"><summary>What it assumed and cannot tell</summary><ul>${[...v.assumptions, ...v.only_print].map(x => html`<li>${typeof x === 'string' ? x : JSON.stringify(x)}</li>`)}</ul></details>` : ''}${a.check_list.length ? html`<h3>All checks</h3>` : ''}`; };
  const paint = (focus = false) => {
    const pane = $('#pane'); if (!pane) return;
    const was = document.activeElement, keep = pane.contains(was) ? (was.id ? `#${was.id}` : ['select', 'eye', 'act', 'joint', 'axis', 'look', 'up'].map(k => was.dataset[k] && `[data-${k}="${CSS.escape(was.dataset[k])}"]`).find(Boolean)) : null, top = pane.scrollTop;
    fill(pane, PANES[state.tab]()); pane.setAttribute('aria-labelledby', `tab-${state.tab}`); pane.scrollTop = top;
    $$('[data-tab]').forEach(t => { t.setAttribute('aria-selected', t.dataset.tab === state.tab); t.tabIndex = t.dataset.tab === state.tab ? 0 : -1; });
    if (keep) $(keep, pane)?.focus({ preventScroll: true });
    if (state.tab === 'cut') cutText();
    if (state.tab === 'print') { said(); plans(); }
    if (state.tab === 'notes') choosePublic($('#pub'), a.id, a.files.filter(f => f.role !== 'source'), a.marks.public);
    if (focus) pane.focus();
  };
  const said = () => {
    if (state.look === 'overhang' && $('#steep')) { const list = (state.selected ? [state.selected] : all().filter(p => p.visible && !p.spec.context)).filter(p => p.mesh); $('#steep').textContent = `${(list.reduce((n, p) => n + area(p), 0) / 100).toFixed(1)} cm² is steeper than ${state.limit}°.`; }
    if (state.look === 'value' && $('#wall-said')) $('#wall-said').textContent = state.wallText ?? '';
  };
  async function plans() {
    const el = $('#plans'); if (!el || a.no_plans) return;
    const p = a.plans ??= await api('plans', { id: a.id }).catch(() => null);
    if (!p?.plans?.length || !el.isConnected) { a.no_plans = !p?.plans?.length; return; }
    fill(el, html`<h3>Ways to print it</h3><p><a class="btn small" href="${link('plans', a.id)}">Compare ${p.plans.length} plans</a></p>`);
  }

  // ---- What the stage shows
  const select = part => { if (state.selected?.mesh) state.selected.mesh.material.uniforms.chosen.value = 0; state.selected = part; if (part?.mesh) part.mesh.material.uniforms.chosen.value = 1; stage.draw(); if (['parts', 'print'].includes(state.tab)) paint(); };
  const cutText = () => { const o = $('#cut-out'); if (o && state.cut.on && stage?.cut) o.textContent = `${state.cut.axis === 'view' ? '' : state.cut.axis.toUpperCase() + ' '}${(+state.cut.where.toFixed(1) || 0).toFixed(1)} mm`; };
  // An axis cut opens the side that faces you. The checkbox turns that around.
  const face = () => { const c = state.cut; c.back = c.axis !== 'view' && stage.camera.position.clone().sub(stage.controls.target).dot(new Vector3(...AXES[c.axis])) < 0; };
  function cut() {
    const c = state.cut; if (!c.on) { stage.setCut(null); return cutText(); }
    const normal = c.axis === 'view' ? (c.normal ??= stage.camera.position.clone().sub(stage.controls.target).normalize()) : new Vector3(...AXES[c.axis]), box = stage.whole(); let low = Infinity, high = -Infinity;
    for (let i = 0; i < 8; i++) { const d = new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).dot(normal); low = Math.min(low, d); high = Math.max(high, d); }
    const at = low + (high - low) * c.at, turned = c.axis === 'view' ? !c.flip : c.flip !== c.back; // looking along the cut, the near half goes away
    c.where = at; stage.setCut(turned !== (c.axis === 'view') ? { normal: normal.clone().negate(), at: -at } : { normal: normal.clone(), at }); cutText();
  }
  async function look() {
    stage.worker.postMessage({ ask: 'cancel' });
    if (state.look === 'overhang') { for (const p of all()) if (p.mesh && !p.up) stage.setUp(p, new Vector3(...UPS[state.up]).transformDirection(p.rest.clone().invert())); stage.setMode('overhang', { limit: state.limit }); }
    else if (state.look === 'value') {
      stage.setMode('plain'); const list = all().filter(p => p.mesh && p.visible && !p.spec.context); let least = Infinity, where = '';
      for (const [i, p] of list.entries()) {
        state.wallText = `Measuring ${i + 1} of ${list.length}…`; said();
        p.walls ??= await stage.ask('thickness', { key: p.key }).catch(() => null);
        if (state.look !== 'value' || !p.walls) { if (state.look !== 'value') return; continue; }
        stage.amounts(p, p.walls); p.mesh.material.uniforms.mode.value = 2; p.mesh.material.uniforms.invert.value = 0; p.mesh.material.uniforms.scale.value.set(0, state.wall * 3);
        const sorted = p.walls.toSorted(), low = sorted[Math.floor(sorted.length * 0.01)]; if (low < least) { least = low; where = p.name; }
      }
      state.wallText = list.length ? `Thinnest percent: under ${mm(least)}, in ${where}.` : ''; said(); stage.draw();
    } else stage.setMode('plain');
  }
  function arrows() {
    for (const m of models) { stage.unline(m, /^load/); stage.unlabel(new RegExp(`^load:${m.side}`)); if (!state.loads) continue;
      const most = Math.max(...m.version.assembly.loads.map(l => Math.hypot(...(l.force_n ?? [0]))), 1);
      m.version.assembly.loads.forEach((l, i) => { if (!Array.isArray(l.at) || !Array.isArray(l.force_n)) return; const p = m.parts.find(p => p.id === l.part), f = new Vector3(...l.force_n), n = f.length(); if (!n) return; const length = m.radius * (0.16 + 0.24 * (n / most)), tip = new Vector3(...l.at), d = f.clone().normalize(), joint = p ? p.world.clone().multiply(p.rest.clone().invert()) : new Matrix4(); tip.applyMatrix4(joint); d.transformDirection(joint); stage.arrow(m, `load-${i}`, tip.clone().addScaledVector(d, -length), d, length, '#1369b7'); stage.label(`load:${m.side}:${i}`, { model: m, at: tip.clone().addScaledVector(d, -length), text: `${+n.toFixed(1)} N`, kind: 'load', title: l.why ?? '' }); }); }
  }
  // Overlaps follow the hand with few test points, and once more with many when it rests.
  let busy = false, again = false, calm;
  async function overlaps(limit = 200) {
    const chip = $('#clash'); if (!stage || !chip) return;
    if (!state.clash || state.explode > 0.001 || !models.length) { for (const m of models) { stage.unline(m, 'clash'); } stage.each(u => (u.clash.value = 0)); chip.hidden = true; return; }
    if (busy) { again = true; return; } busy = true; again = false;
    try {
      const found = [];
      for (const m of models) {
        const items = m.parts.filter(p => p.mesh && p.visible).map(p => ({ key: p.key, id: p.id, matrix: p.world.toArray(), context: Boolean(p.spec.context) })), r = await stage.ask('collide', { model: m.id + m.side, items, limit });
        if (!r) return;
        for (const p of r.pairs) { const named = [p.a, p.b].map(i => m.parts.find(q => q.id === i)), mate = m.version.assembly.mates.find(q => (q.a === p.a && q.b === p.b) || (q.a === p.b && q.b === p.a)); found.push({ ...p, side: m.side, model: m, parts: named, names: named.map(q => q.name), kind: p.depth < TOUCH && !p.contained ? 'touch' : mate && p.depth <= (mate.allowed_overlap_mm ?? 0) + 0.005 ? 'fit' : 'overlap' }); }
        state.ms = r.ms;
      }
      state.pairs = found; state.checked = true; state.samples = limit * 2;
      const bad = found.filter(p => p.kind === 'overlap'), hot = new Set(bad.flatMap(p => p.parts));
      stage.each((u, p) => (u.clash.value = hot.has(p) ? 0.55 : 0));
      for (const m of models) { const points = []; for (const p of bad) if (p.model === m) { const w = p.parts[0].world, v = new Vector3(); for (let i = 0; i < p.segments.length; i += 3) { v.fromArray(p.segments, i).applyMatrix4(w); points.push(v.x, v.y, v.z); } } stage.lines(m, 'clash', points, '#ff2a00', { through: true }); }
      chip.hidden = false; chip.className = `clash ${bad.length ? 'bad' : 'good'}`; chip.textContent = bad.length ? `${bad.length} ${bad.length === 1 ? 'overlap' : 'overlaps'}${bad.some(p => p.depth >= TOUCH) ? `, over ${mm(Math.max(...bad.map(p => p.depth)))}` : ''}` : 'No overlap here';
      if ($('#pairs')) fill($('#pairs'), pairs());
    } catch (e) { chip.hidden = false; chip.className = 'clash'; chip.textContent = 'Overlaps unknown'; chip.title = e.message; }
    finally { busy = false; if (again) overlaps(); }
  }
  const placed = () => { overlaps(); clearTimeout(calm); calm = setTimeout(() => { if (!state.playing) overlaps(1500); }, 350); if (hasLoads) arrows(); };

  // ---- Marks: measures, checks, comments
  function measure(h, x, y) {
    if (!h) return; h = stage.snap(h, x, y);
    if (state.measure.length === 2) { state.measure = []; stage.unlabel(/^m:/); }
    state.measure.push({ part: h.part, local: h.local, model: h.model });
    stage.label(`m:${state.measure.length}`, { part: h.part, at: h.local, model: h.model, text: '', kind: 'dot' }); ruler();
    hint(state.measure.length === 1 ? `First point${h.snapped ? ', on a corner' : ''}. Press the second one.` : '');
  }
  function ruler() {
    for (const m of models) stage?.unline(m, 'ruler'); if (state.measure.length < 2) return stage?.unlabel('m:sum');
    const [p, q] = state.measure, P = p.local.clone().applyMatrix4(p.part.world), Q = q.local.clone().applyMatrix4(q.part.world), d = Q.clone().sub(P);
    if (p.model !== q.model && stage.layout === 'side') { hint('Both points must lie on the same version.'); return; }
    stage.lines(p.model, 'ruler', [...P, ...Q], '#1369b7', { through: true });
    if (!stage.labels.has('m:sum')) stage.label('m:sum', { at: P.clone().lerp(Q, 0.5), model: p.model, text: '', kind: 'sum' });
    const l = stage.labels.get('m:sum'); l.at.copy(P).lerp(Q, 0.5); fill(l.el, html`<b>${mm(d.length())}</b><small>X ${Math.abs(d.x).toFixed(2)} · Y ${Math.abs(d.y).toFixed(2)} · Z ${Math.abs(d.z).toFixed(2)}</small>${p.part !== q.part && p.model === q.model ? html`<button type="button" id="gap">Smallest gap of these parts</button>` : ''}`);
    const g = $('#gap'); if (g) g.onclick = async () => { const r = await stage.ask('gap', { one: p.part.key, two: q.part.key, relative: p.part.world.clone().invert().multiply(q.part.world).toArray() }).catch(() => null); if (!r) return hint('The gap could not be measured.'); const F = new Vector3(...r.from), T = new Vector3(...r.to), w = p.part.world.clone().invert().multiply(q.part.world).invert(); state.measure = [{ part: p.part, local: F, model: p.model }, { part: q.part, local: T.applyMatrix4(w), model: p.model }]; stage.unlabel(/^m:/); state.measure.forEach((m, i) => stage.label(`m:${i + 1}`, { part: m.part, at: m.local, model: m.model, text: '', kind: 'dot' })); ruler(); hint(r.distance < 0.001 ? 'These parts touch or overlap.' : `Smallest gap here: ${mm(r.distance)}.`); };
  }
  function pinned() {
    const m = models[0]; if (!m) return; stage.unlabel(/^(c|n):/);
    if (state.tab === 'checks') for (const c of a.check_list) for (const [i, p] of places(c).entries()) { const part = m.parts.find(q => q.id === p.part), at = new Vector3(...p.at); if (part && !p.local) at.applyMatrix4(part.rest.clone().invert()); stage.label(`c:${c.id}:${i}`, { part, at, model: m, text: `${c.status === 'pass' ? '✓' : c.status === 'unknown' ? '?' : '!'} ${p.text ?? (c.value !== null ? `${+c.value.toFixed(2)} ${c.unit ?? ''}` : c.name)}`, kind: `check ${c.status}`, title: c.name }); }
    if (state.tab === 'notes' || state.tool === 'comment') { a.comments.forEach((c, i) => { const part = m.parts.find(q => q.id === c.place?.part); if (part) stage.label(`n:${i}`, { part, at: new Vector3(...c.place.at), model: m, text: String(i + 1), kind: 'say', title: c.note }); }); if (state.place) stage.label('n:new', { part: state.place.part, at: state.place.at, model: m, text: '+', kind: 'say new' }); }
  }
  const HINT = { look: '', measure: 'Press two points. Near a corner it snaps to the corner.', move: 'Drag a part. Empty space still turns the view.', comment: 'Press the place you want to talk about.', bed: 'Press the face that lies on the bed.' };
  const tool = t => { state.tool = t; stage.tool = t === 'move' ? 'move' : 'look'; $$('[data-tool]').forEach(x => x.setAttribute('aria-pressed', x.dataset.tool === t)); $('#stage').dataset.tool = t; if (t !== 'measure') { state.measure = []; stage.unlabel(/^m:/); ruler(); } hint(HINT[t]); if (t === 'comment') { open('notes'); } if (t === 'move' && joints.length && state.tab === 'parts') open('joints'); };
  const open = tab => { state.tab = tab; paint(); pinned(); };
  const outs = () => { for (const j of joints) { const o = $(`[data-out="${CSS.escape(j.id)}"]`); if (!o) return; const v = [state.pose[j.id] ?? rest(j)].flat(); o.textContent = v.map(x => x.toFixed(1)).join(' / ') + (j.type === 'prismatic' ? ' mm' : '°'); $$(`[data-joint="${CSS.escape(j.id)}"]`).forEach((r, i) => { if (r !== document.activeElement || state.playing) r.value = v[i]; }); } };
  function play() {
    if (state.playing) { cancelAnimationFrame(state.playing); state.playing = null; stage.playing = false; paint(); return placed(); }
    if (!joints.length) return; stage.playing = true; const begun = performance.now();
    const step = t => { const s = Math.max(0, t - begun) / 1000, rise = Math.min(1, s / 1.2); joints.forEach((j, i) => { const l = limitsOf(j), wave = Math.sin(s * 1.7 - i * 0.75) * rise, mid = (l.max + l.min) / 2, half = (l.max - l.min) / 2; state.pose[j.id] = j.type === 'ball' ? [half * wave * 0.7, half * Math.cos(s * 1.1 - i) * rise * 0.7, 0] : mid * rise + half * wave; }); stage.setPose(state.pose); outs(); state.playing = requestAnimationFrame(step); };
    state.playing = requestAnimationFrame(step); paint();
  }
  async function layout(k) {
    $$('[data-layout]').forEach(x => x.setAttribute('aria-pressed', x.dataset.layout === k)); $('.names').className = `names ${k}`; $('#mix')?.remove(); stage.worker.postMessage({ ask: 'cancel' });
    if (k !== 'diff') { stage.setLayout(k); look(); if (k === 'over') { const el = document.createElement('div'); el.id = 'mix'; fill(el, html`<span>${a.label}</span><input type="range" min="0" max="1" step="0.01" value="${stage.mix}" aria-label="Fade between both versions" /><span>${b.label}</span><small>grey is the same in both</small>`); $('input', el).oninput = e => stage.setLayout('over', +e.target.value); $('#stage').append(el); } return stage.fit(); }
    stage.setLayout('side'); stage.fit(); const [ma, mb] = models, el = document.createElement('div'); el.id = 'mix'; fill(el, html`<span id="far">Measuring…</span><label>red from <input type="range" min="0.05" max="3" step="0.05" value="${state.diff}" aria-label="Difference shown as red" /></label>`); $('#stage').append(el);
    const scale = () => { for (const p of all()) if (p.far && p.mesh) { stage.amounts(p, p.far); const u = p.mesh.material.uniforms; u.mode.value = 2; u.invert.value = 1; u.scale.value.set(0, state.diff); } stage.draw(); }; $('input', el).oninput = e => { state.diff = +e.target.value; scale(); };
    let most = 0;
    for (const [one, two] of [[ma, mb], [mb, ma]]) for (const p of one.parts) { if (!p.mesh) continue; const twin = two.parts.find(q => stage.same(p, q)); if (twin) p.far ??= new Float32Array(p.mesh.geometry.attributes.position.count); p.far ??= await stage.ask('difference', { key: p.key, matrix: p.rest.toArray(), others: two.parts.filter(q => q.mesh).sort((x, y) => (y.id === p.id) - (x.id === p.id)).map(q => ({ key: q.key, matrix: q.rest.toArray() })) }).catch(() => null); if (!el.isConnected) return; if (p.far) { for (const v of p.far) if (v > most) most = v; scale(); } }
    $('#far').textContent = `Distance to the nearest surface of the other version, at rest. Largest: ${mm(most)}.`;
  }

  // ---- Events
  const act = {
    asbefore: () => { state.sizes = {}; paint(); },
    all: () => { for (const p of all()) { p.visible = true; stage.ghost(p, false); } stage.place(); paint(); }, reset: () => { state.pose = {}; state.explode = 0; stage.explode = 0; stage.resetParts(); for (const p of all()) p.visible = true; stage.place(); outs(); paint(); stage.fit(); },
    only: () => { const s = state.selected; if (!s) return; const alone = all().every(p => p === s || !p.visible); for (const p of all()) p.visible = alone || p === s || (p.id === s.id && Boolean(b)); stage.place(); paint(); stage.fit(); }, hide: () => { const s = state.selected; if (!s) return; s.visible = false; select(null); stage.place(); paint(); }, glass: () => { const s = state.selected; if (s) { stage.ghost(s, !s.ghost, 0.55); paint(); } },
    play, rest: () => { if (state.playing) play(); state.pose = {}; for (const p of all()) p.moved.identity(); stage.setPose({}); outs(); }, bed: () => tool('bed'),
  };
  const click = async e => {
    const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
    if (!stage) { if (d.tab) open(d.tab); return; } // without 3D the panel still tells the facts
    if (d.dots) { const l = state.report.layers[+d.dots]; state.dots = state.dots === +d.dots ? null : +d.dots; stage.unline(models[0], 'dots'); if (state.dots !== null) { if (Object.keys(state.pose).length || state.explode) act.reset(); stage.dots(models[0], 'dots', l.points, l.values, l.range ?? [0, 1]); } return paint(); }
    if (d.problem) { const p = state.report.problems[+d.problem], at = new Vector3(...p.at); stage.unlabel('problem'); stage.label('problem', { at, model: models[0], text: '!', kind: 'bad flash', title: p.what }); stage.controls.target.copy(at); stage.controls.update(); return stage.draw(); }
    if (d.tab) open(d.tab); else if (d.tool) tool(d.tool); else if (d.act) act[d.act]?.(); else if (d.layout) layout(d.layout);
    else if (d.view) { if (d.view === 'fit') stage.fit(); else if (d.view === 'keys') $('#keys').hidden = !$('#keys').hidden; else if (d.view === 'full') document.fullscreenElement ? document.exitFullscreen() : $('.bench').requestFullscreen?.(); else stage.fit(new Vector3(...VIEWS[d.view][1])); }
    else if (d.select) { const p = all().find(p => p.key === d.select); select(p === state.selected ? null : p); }
    else if (d.eye) { const keys = d.eye.split('\n'), list = all().filter(p => keys.includes(p.key)), on = !list.some(p => p.visible); for (const p of list) p.visible = on; stage.place(); paint(); }
    else if (d.axis) { state.cut.axis = d.axis; state.cut.normal = null; state.cut.on = true; state.cut.at = 0.5; face(); cut(); paint(); cutText(); }
    else if (d.look) { state.look = d.look; paint(); look(); }
    else if (d.up) { state.up = d.up; for (const p of state.selected ? [state.selected] : all()) if (p.mesh) stage.setUp(p, new Vector3(...UPS[d.up]).transformDirection(p.rest.clone().invert())); paint(); }
    else if (d.pair) { const [x, y, side] = d.pair.split('|'); const p = state.pairs.find(q => q.a === x && q.b === y && q.side === side); if (p) { for (const q of all()) stage.ghost(q, !p.parts.includes(q), 0.25); const at = new Vector3(...p.at).applyMatrix4(p.parts[0].world), away = stage.camera.position.clone().sub(stage.controls.target).normalize(); stage.controls.target.copy(at); stage.camera.position.copy(at).addScaledVector(away, Math.max(40, p.model.radius * 0.9)); stage.controls.update(); stage.draw(); hint('The other parts are see-through. “Show all” brings them back.'); } }
    else if (d.check) { const l = [...stage.labels].find(([k]) => k.startsWith(`c:${d.check}:`))?.[1]; if (l) { stage.controls.target.copy(stage.point(l)); stage.controls.update(); stage.draw(); l.el.classList.add('flash'); } }
    else if (d.comment) { const l = stage.labels.get(`n:${d.comment}`); if (l) { stage.controls.target.copy(stage.point(l)); stage.controls.update(); stage.draw(); } }
    else if (t.id === 'clash') open('joints'); else if (t.id === 'again') location.reload();
  };
  const input = e => {
    const t = e.target, d = t.dataset;
    if (d.size) { const p = a.parameters.find(p => p.name === d.size); state.sizes[p.name] = t.type === 'checkbox' ? t.checked : Array.isArray(p.options) ? p.options[t.selectedIndex] : +t.value; const o = t.closest('.slider')?.querySelector('output'); if (o) o.textContent = `${+t.value}${unit(p)}`; $('#build').disabled = !moved().length || state.building; }
    if (t.id === 'explode') { state.explode = stage.explode = +t.value; stage.place(); }
    if (d.joint) { if (state.playing) play(); const j = joints.find(j => j.id === d.joint); if (j.type === 'ball') { const v = [...(state.pose[j.id] ?? [0, 0, 0])]; v[+d.k] = +t.value; state.pose[j.id] = v; } else state.pose[j.id] = +t.value; stage.setPose(state.pose); outs(); }
    if (t.id === 'cut-at') { state.cut.at = +t.value; if (!state.cut.on) { state.cut.on = true; face(); $('#cut-on').checked = true; } cut(); }
    if (t.id === 'cut-on') { state.cut.on = t.checked; face(); cut(); } if (t.id === 'cut-flip') { state.cut.flip = t.checked; cut(); }
    if (t.id === 'limit') { state.limit = +t.value; $('output', t.closest('.slider')).textContent = `${t.value}°`; stage.setMode('overhang', { limit: state.limit }); clearTimeout(input.t); input.t = setTimeout(said, 120); }
    if (t.id === 'wall') { state.wall = +t.value; $('output', t.closest('.slider')).textContent = `${state.wall.toFixed(1)} mm`; stage.each(u => u.scale.value.set(0, state.wall * 3)); }
    if (t.id === 'pull') state.pull = stage.pull = t.checked; if (t.id === 'clash-on') { state.clash = t.checked; paint(); overlaps(1500); } if (t.id === 'loads') { state.loads = t.checked; arrows(); }
    if (t.id === 'ver') location.hash = link('bench', t.value, ...(b && b.id !== t.value ? [b.id] : [])); if (t.id === 'with') location.hash = link('bench', a.id, ...(t.value ? [t.value] : []));
  };
  const keys = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !stage || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.target.getAttribute('role') === 'tab' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { const t = $$('[data-tab]'), n = t[(t.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : t.length - 1)) % t.length]; open(n.dataset.tab); n.focus(); return e.preventDefault(); }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, turns = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }[k];
    if (turns) stage.turnBy(...turns); else if (k === '+' || k === '=') stage.zoomBy(0.87); else if (k === '-') stage.zoomBy(1.15); else if (k === '0') stage.fit(); else if (/^[1-7]$/.test(k)) stage.fit(new Vector3(...Object.values(VIEWS)[k - 1][1]));
    else if ({ l: 1, m: 1, v: 1, c: 1 }[k]) tool({ l: 'look', m: 'measure', v: 'move', c: 'comment' }[k]); else if (k === 'e') { state.explode = stage.explode = state.explode > 0 ? 0 : 1; stage.place(); if ($('#explode')) $('#explode').value = state.explode; stage.fit(); } else if (k === 'x') { state.cut.on = !state.cut.on; face(); cut(); paint(); }
    else if (k === 'i') act.only(); else if (k === 'h') act.hide(); else if (k === 'a') act.all(); else if (k === 'p') play(); else if (k === '?') $('#keys').hidden = !$('#keys').hidden;
    else if (k === 'Escape') { $('#keys').hidden = true; tool('look'); select(null); state.place = null; pinned(); } else return;
    e.preventDefault();
  };
  const construct = async note => { state.building = true; state.failed = null; paint(); try { const r = await post('rebuild', { version: a.id, values: Object.fromEntries(moved().map(p => [p.name, state.sizes[p.name]])), note }); toast(r.existed ? 'These sizes were built before. Here they are.' : 'A new draft is ready.'); if (!closed) location.hash = link('bench', r.version, a.id); } catch (x) { state.building = false; state.failed = x.message; if (!closed) paint(); } };
  const submit = async e => { if (e.target.id === 'sizes') { e.preventDefault(); return state.building ? null : construct(e.target.note.value); } if (e.target.id !== 'say') return; e.preventDefault(); try { await mark({ subject: a.id, kind: 'comment', note: e.target.note.value, value: state.place ? { part: state.place.part.id, at: state.place.at.toArray() } : null }); a.comments = (await api('version', { id: a.id })).comments; state.place = null; tool('look'); open('notes'); toast('Saved. The next agent sees it with this version.'); } catch (x) { toast(x.message); } };
  main.addEventListener('click', click); main.addEventListener('input', input); main.addEventListener('submit', submit); addEventListener('keydown', keys);
  const unjudge = judging(main, async () => { const v = await api('version', { id: a.id }); Object.assign(a, { status: v.status, marks: v.marks }); paint(); $('.bench-bar .tag').outerHTML = String(badge(a.status)); });
  const close = () => { closed = true; cancelAnimationFrame(state.playing); clearTimeout(calm); unjudge(); main.removeEventListener('click', click); main.removeEventListener('input', input); main.removeEventListener('submit', submit); removeEventListener('keydown', keys); stage?.close(); delete globalThis.labBench; };
  let closed = false;
  paint();

  try {
    stage = new Stage($('#stage'), {
      placed, pose: p => { state.pose = p; outs(); }, drawn: () => { if (state.measure.length === 2 && (state.playing || stage.labels.has('m:sum'))) { const l = stage.labels.get('m:sum'); if (l && state.playing) ruler(); } }, grab: part => select(part), released: () => ruler(),
      progress: (m, n, of) => { const el = $('#loading'); if (el) { $('i', el).style.width = `${(models.length ? 50 : 0) + (n / of) * (b ? 50 : 100)}%`; $('span', el).textContent = `Part ${n} of ${of}`; } if (n === 1 && !models.length) { stage.measureUp(m); stage.fit(new Vector3(...VIEWS.iso[1])); } },
      lost: gone => { const el = $('#loading'); el.hidden = !gone; if (gone) { fill(el, html`<b>The graphics card dropped this picture.</b><span>It usually comes back by itself in a moment.</span><button class="btn small" id="again">Load again</button>`); el.classList.add('stop'); } else { el.classList.remove('stop'); stage.compile(); hint('The picture is back.'); } },
      tap: (h, x, y) => { if (state.tool === 'measure') return measure(h, x, y); if (state.tool === 'comment') { if (h && h.model.side === 'a') { state.place = { part: h.part, at: h.local }; open('notes'); $('#say textarea').focus({ preventScroll: true }); } return; } if (state.tool === 'bed') { if (h) { const down = h.localNormal.clone(); for (const p of state.selected ? [state.selected] : all()) if (p.mesh) stage.setUp(p, down.clone().transformDirection(h.part.world).negate().transformDirection(p.world.clone().invert())); state.up = null; tool('look'); paint(); } return; } select(h?.part === state.selected ? null : (h?.part ?? null)); },
    });
  } catch (e) {
    if (!(e instanceof NoGraphics)) throw e;
    const shots = a.files.filter(f => f.role === 'render'); $('#loading').remove(); $('.toolbox').remove(); $('.views').remove();
    fill($('#hint'), ''); const el = document.createElement('div'); el.className = 'flat'; fill(el, html`<h2>No 3D here</h2><p>${e.message} The facts beside this still work.</p>${shots.map(f => html`<img src="/file/${f.id}?v=${f.sha.slice(0, 8)}" alt="${f.name}" />`)}`); $('#stage').append(el); return { close };
  }
  globalThis.labBench = { stage, state }; // for tests and the console
  (async () => {
    for (const [i, v] of versions.entries()) { const m = await stage.add(v, i ? 'b' : 'a'); if (closed) return; models.push(m); if (i) { stage.setLayout('side'); } stage.fit(new Vector3(...VIEWS.iso[1])); paint(); }
    for (const p of all()) if (p.bad?.length) stage.lines(models.find(m => m.parts.includes(p)), `bad-${p.key}`, p.bad, '#d1003f', { through: true, part: p });
    const el = $('#loading'), none = !all().some(p => p.mesh); if (none) { fill(el, html`<b>There is nothing to show in 3D.</b><span>${all().length ? 'No mesh of this version could be read. The list names each reason.' : 'This version has no mesh files.'}</span>`); el.classList.add('stop'); } else el.hidden = true;
    placed(); pinned(); state.ready = true; paint();
    api('verified', { id: a.id }).then(r => { state.report = r.report; if (!closed && state.tab === 'checks') paint(); }).catch(() => {});
  })().catch(e => { if (!closed) { fill($('#loading'), html`<b>The model did not load.</b><span>${e.message}</span>`); console.error(e); } });
  return { close, changed: async () => { const v = await api('version', { id: a.id }); a.comments = v.comments; a.check_list = v.check_list; a.marks = v.marks; if (!$('#pane form :focus') && !$('.why')) { if (['notes', 'checks'].includes(state.tab)) paint(); pinned(); } } };
}

export async function snapshot(version) {
  const host = document.createElement('div'); host.className = 'offstage'; document.body.append(host); let s;
  try {
    s = new Stage(host); s.bare = true; await s.add(version); if (![...s.parts()].some(p => p.mesh)) return null;
    s.renderer.setPixelRatio(1); s.renderer.setSize(640, 480, false); s.fit(new Vector3(...VIEWS.iso[1])); s.render();
    return await new Promise(r => s.canvas.toBlob(r, 'image/webp', 0.85));
  } finally { s?.close(); host.remove(); }
}
