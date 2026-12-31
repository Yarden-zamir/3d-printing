import { $, $$, api, badge, file, fill, grams, html, icon, link, mark, picture, swatch, time, toast, value, when } from './ui.js';
import { ofJob } from './foresight.js';

const filaments = list => (list?.length ? list.map(f => html`<span class="fil">${swatch(f.hex)}${f.material ?? 'unknown'}${f.grams != null ? html` <small>${grams(f.grams)}</small>` : ''}</span>`) : value(null, null, { unknown: 'unknown' }));
const plan = j => j.slice_facts?.seconds ?? j.estimated_s;
const waste = j => { const s = j.slice_facts; if (!s || (s.purge_g === null && s.support_g === null)) return null; return (s.purge_g ?? 0) + (s.support_g ?? 0); };
const wasteWhy = j => { const s = j.slice_facts; return s ? `slicer estimate: purge ${grams(s.purge_g) ?? 'unknown'}, supports ${s.support_g === null ? 'not measured' : grams(s.support_g)}, prime tower not counted` : 'No slice of this print is in the store.'; };
const real = j => value(time(j.actual_s), j.provenance.actual_s ?? 'Nobody recorded the real time.');
const words = j => [j.title, j.status, j.outcome, j.story, j.design, ...j.filaments.map(f => f.material)].join(' ').toLowerCase();
// Plan and reality on one scale. Without a real time there is only the outline of the plan.
export const bars = (j, max) => { const p = plan(j), r = j.actual_s, w = v => `${((v / max) * 100).toFixed(1)}%`; return html`<span class="bars" aria-hidden="true">${p ? html`<i class="plan" style="width:${w(p)}"></i>` : ''}${r ? html`<i class="real" style="width:${w(r)}">${j.paused_s ? html`<u style="width:${((j.paused_s / r) * 100).toFixed(1)}%"></u>` : ''}</i>` : ''}</span>`; };

export async function list(main) {
  let all = await api('jobs'), query = '', status = '', material = '', picked = [];
  const materials = [...new Set(all.flatMap(j => j.filaments.map(f => f.material)).filter(Boolean))], states = [...new Set(all.map(j => j.status))];
  fill(main, html`<div class="wrap page"><div class="heading"><h1>Prints</h1><p class="sub" id="sum"></p></div>
    <div class="filter"><label class="search"><span class="hide">Search prints</span><input type="search" placeholder="Search title, result or material" /></label>
      <select id="mat" aria-label="Material"><option value="">All materials</option>${materials.map(m => html`<option>${m}</option>`)}</select></div>
    <div class="pills" role="group" aria-label="Result"><button aria-pressed="true" data-s="">All</button>${states.map(s => html`<button aria-pressed="false" data-s="${s}">${badge(s)}</button>`)}</div>
    <div id="rows"></div><div id="pair" class="tray" hidden></div></div>`);
  const paint = () => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean), rows = all.filter(j => (!status || j.status === status) && (!material || j.filaments.some(f => f.material === material)) && terms.every(t => words(j).includes(t)));
    const max = Math.max(...all.flatMap(j => [plan(j) ?? 0, j.actual_s ?? 0]), 1), known = rows.filter(j => j.actual_s), weighed = rows.filter(j => j.grams);
    fill($('#sum'), html`${rows.length} of ${all.length} · ${time(known.reduce((n, j) => n + j.actual_s, 0)) ?? '0 min'} real time on ${known.length} of them · about ${grams(weighed.reduce((n, j) => n + j.grams, 0)) ?? '0 g'} of filament`);
    fill($('#rows'), rows.length ? html`<ul class="jobs">${rows.map(j => html`<li><a href="${link('job', j.id)}" class="thumb" tabindex="-1" aria-hidden="true">${picture(j.cover, '') ?? html`<span class="no-image">no picture</span>`}${j.cover?.render ? html`<em>render</em>` : ''}</a>
      <div class="what"><h2><a href="${link('job', j.id)}">${j.title}</a></h2><p class="sub">${badge(j.status)}${when(j.started_at ?? j.ended_at) ?? 'date unknown'}${j.problems ? html`<span class="tag warn">${j.problems} to look at</span>` : ''}</p><p>${filaments(j.filaments)}</p></div>
      <dl class="nums"><div><dt>Real</dt><dd>${real(j)}</dd></div><div><dt>Plan</dt><dd>${value(time(plan(j)), plan(j) ? 'slicer estimate' : 'No slice of this print is in the store.', { unknown: 'no plan' })}</dd></div><div><dt>Material</dt><dd>${value(grams(j.grams), j.provenance.grams)}</dd></div><div><dt>Waste</dt><dd>${value(grams(waste(j)), wasteWhy(j), { unknown: 'unknown' })}</dd></div>${bars(j, max)}</dl>
      <label class="pick"><input type="checkbox" data-pick="${j.id}" ${picked.includes(j.id) ? 'checked' : ''} /> Compare</label></li>`)}</ul>` : html`<div class="empty"><h3>No print matches</h3><button class="btn alt" id="clear">Clear the search</button></div>`);
    const tray = $('#pair'); tray.hidden = !picked.length;
    fill(tray, html`<span>${picked.map(id => all.find(j => j.id === id)?.title).join('  and  ')}</span>${picked.length === 2 ? html`<a class="btn" href="${link('compare', ...picked)}">Compare</a>` : html`<span class="sub">Pick one more</span>`}<button class="round" id="none" aria-label="Clear the choice">${icon('x', 16)}</button>`);
  };
  main.oninput = e => { if (e.target.type === 'search') { query = e.target.value; paint(); } };
  main.onchange = e => {
    if (e.target.id === 'mat') { material = e.target.value; paint(); }
    if (e.target.dataset.pick) { const id = e.target.dataset.pick; picked = e.target.checked ? [...picked, id].slice(-2) : picked.filter(p => p !== id); paint(); $(`[data-pick="${id}"]`)?.focus(); }
  };
  main.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s !== undefined) { status = b.dataset.s; $$('.pills button').forEach(x => x.setAttribute('aria-pressed', x === b)); paint(); }
    if (b.id === 'none') { picked = []; paint(); }
    if (b.id === 'clear') { query = status = material = ''; $('input[type=search]').value = ''; $('#mat').value = ''; $$('.pills button').forEach((x, i) => x.setAttribute('aria-pressed', i === 0)); paint(); }
  };
  paint();
  return { changed: async () => { all = await api('jobs'); paint(); }, close: () => { main.oninput = main.onchange = main.onclick = null; } };
}

const moving = f => ['mp4', 'webm', 'mov'].includes(f.ext), looks = f => /^(png|jpe?g|webp|gif|avif)$/.test(f.ext);
export const viewer = f => (moving(f) ? html`<video src="${file(f)}" controls playsinline preload="metadata"></video>` : html`<a href="${file(f)}" target="_blank" rel="noopener"><img src="${file(f)}" alt="${f.caption ?? f.name}" /></a>`);
const ROLE = { photo: 'Photo', render: 'Render, not a photo', video: 'Video', timelapse: 'Timelapse', recording: 'Recording' };

export async function one(main, [id]) {
  let j = await api('job', { id });
  const media = [...j.files, ...j.renders].filter(f => looks(f) || moving(f)), order = ['photo', 'timelapse', 'video', 'recording', 'render']; media.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  const s = j.slice_full, p = plan(j), delta = j.actual_s != null && p != null ? j.actual_s - p : null;
  const span = j.started_at?.length > 10 && j.ended_at?.length > 10 ? (Date.parse(j.ended_at) - Date.parse(j.started_at)) / 1000 : null;
  const row = (name, v) => html`<div><dt>${name}</dt><dd>${v}</dd></div>`;
  const events = [...(j.started_at ? [{ at: j.started_at, kind: 'start', severity: 'info', message: 'Started', source: j.provenance.started_at }] : []), ...j.events, ...(j.ended_at && !j.events.some(e => e.kind === 'finish') ? [{ at: j.ended_at, kind: 'finish', severity: j.status === 'failed' ? 'error' : 'info', message: j.status === 'failed' ? 'Failed' : 'Ended', source: j.provenance.ended_at }] : [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  fill(main, html`<div class="wrap page job"><a class="back" href="#prints">← All prints</a>
    <div class="detail"><div><div class="feature${media[0] ? '' : ' blank'}" id="big">${media[0] ? viewer(media[0]) : html`<span class="no-image">No picture of this print is in the store.${j.version ? html` <a class="text-link" href="${link('bench', j.version)}">See the model in 3D</a>` : ''}</span>`}</div><p class="footnote" id="cap"></p>
      ${media.length > 1 ? html`<div class="strip">${media.map((f, i) => html`<button data-i="${i}" aria-label="${ROLE[f.role]}: ${f.caption ?? f.name}" ${i ? '' : html`aria-current="true"`}>${moving(f) ? html`<video src="${file(f)}#t=1" preload="metadata" muted tabindex="-1"></video><span>${icon('play', 18)}</span>` : picture(f, '')}</button>`)}</div>` : ''}</div>
    <div class="copy"><p class="sub">${badge(j.status)}${when(j.started_at ?? j.ended_at, true)} · ${j.printer}</p><h1>${j.title}</h1>${j.outcome ? html`<p class="lead">${j.outcome}</p>` : html`<p class="lead unknown">No result is written down.</p>`}${j.story ? html`<p>${j.story}</p>` : ''}
      <dl>
        ${row('Real time', real(j))}${row('Plan', value(time(p), p ? 'slicer estimate' : 'No slice of this print is in the store.', { unknown: 'no plan' }))}
        ${delta !== null ? row('Against plan', value(Math.abs(delta) < 30 ? 'as planned' : `${time(Math.abs(delta))} ${delta > 0 ? 'longer' : 'shorter'} (${delta > 0 ? '+' : '−'}${Math.abs(Math.round((delta / p) * 100))}%)`, 'calculated from the two values above')) : ''}
        ${span !== null && j.actual_s === null ? row('Start to end', value(time(span), `calculated. Start: ${j.provenance.started_at ?? 'source unknown'}. End: ${j.provenance.ended_at ?? 'source unknown'}. Any pause is inside.`)) : ''}
        ${row('Paused', value(time(j.paused_s), j.provenance.paused_s))}${row('Material', value(grams(j.grams), j.provenance.grams))}${row('Waste', value(grams(waste(j)), wasteWhy(j), { unknown: 'unknown' }))}
        ${row('Color changes', value(j.slice_facts?.changes ?? null, 'counted in the G-code', { unknown: 'unknown' }))}${row('Layers', value(j.layers === null ? null : j.layer != null && j.layer !== j.layers ? `${j.layer} of ${j.layers}` : j.layers, j.provenance.layers ?? 'from the slice'))}
        <div><dt>Filament</dt><dd>${filaments(s?.filaments?.length ? s.filaments : j.filaments)}</dd></div>
      </dl>
      ${p && j.actual_s ? html`<div class="versus">${bars(j, Math.max(p, j.actual_s))}<small>outline: plan · solid: real</small></div>` : ''}
      <p class="sub">Press a value to see where it comes from.</p>
    </div></div>
    <section class="block two"><div><h2>What was printed</h2>${j.version_facts ? html`<div class="card"><p class="sub">Model version</p><h3>${j.version_facts.label} ${badge(j.version_facts.status)}</h3><p class="mono">${j.version}</p><p class="acts"><a class="btn" href="${link('bench', j.version)}">${icon('cube')} Open in 3D</a><a class="link" href="${link('design', j.version_facts.design)}">All versions</a></p></div>` : html`<p class="unknown">The model version was not recorded.</p>`}
      ${s ? html`<div class="card"><p class="sub">Sliced file</p><h3>${s.label}</h3><p class="mono">sha256 ${s.file.slice(0, 16)}…</p><p class="sub">${[s.settings.slicer && `Bambu Studio ${s.settings.slicer}`, s.settings.layer_height && `${s.settings.layer_height} mm layers`, s.settings.wall_loops && `${s.settings.wall_loops} walls`, s.settings.sparse_infill_density && `${s.settings.sparse_infill_density} ${s.settings.sparse_infill_pattern ?? 'infill'}`, s.settings.curr_bed_type].filter(Boolean).join(' · ')}</p><p class="acts"><a class="btn" href="${link('paths', s.id)}">See the toolpath</a>${s.files.filter(f => f.role === 'gcode').map(f => html`<a class="link" href="${file(f, '&download')}">Download the file</a>`)}</p></div>` : html`<p class="unknown">The sliced file was not recorded.</p>`}</div>
    <div><h2>What happened</h2>${events.length ? html`<ol class="line">${events.map(e => html`<li class="${e.severity}"><time>${when(e.at)}</time><div><b>${{ start: 'Start', finish: 'End', pause: 'Pause', resume: 'Resume', defect: 'Defect', fit: 'Fit check', filament: 'Filament' }[e.kind] ?? e.kind}</b><p>${e.message}</p><small>${e.code ? `${e.code} · ` : ''}${e.source ? `Source: ${e.source}` : 'source unknown'}</small></div></li>`)}</ol>` : html`<p class="unknown">No event was recorded.</p>`}</div></section>
    ${ofJob(j.foresight)}
    <section class="block" id="pub"></section></div>`);
  const showCap = f => fill($('#cap'), f ? html`${ROLE[f.role]}${f.caption ? ` · ${f.caption}` : ''}` : '');
  showCap(media[0]);
  main.onclick = e => { const b = e.target.closest('.strip button'); if (!b) return; $$('.strip button').forEach(x => (x === b ? x.setAttribute('aria-current', 'true') : x.removeAttribute('aria-current'))); fill($('#big'), viewer(media[b.dataset.i])); showCap(media[b.dataset.i]); };
  choosePublic($('#pub'), j.id, j.files, j.marks.public);
  return { close: () => (main.onclick = null) };
}

// Which files of one item may later leave the store. Saving this publishes nothing.
export function choosePublic(el, subject, files, was) {
  const picked = was?.value ? JSON.parse(was.value) : [];
  fill(el, html`<h2>For the public site</h2><p>Tick what may appear there. This only marks a choice. Publishing is a separate step that you start.</p>
    ${files.length ? html`<form id="choice"><ul class="ticks">${files.map((f, i) => html`<li><label><input type="checkbox" value="${i}" ${picked.some(p => p.role === f.role && p.name === f.name && p.sha === f.sha) ? 'checked' : ''} />${looks(f) ? picture(f, '') : html`<span class="kind">${f.ext || f.role}</span>`}<span><b>${ROLE[f.role] ?? f.role}</b><small>${f.caption ?? f.name}</small></span></label></li>`)}</ul>
    <label>Note<input name="note" maxlength="500" value="${was?.note ?? ''}" placeholder="What to say or leave out" /></label><button class="btn">Save the choice</button></form>` : html`<p class="unknown">No file is stored here yet.</p>`}`);
  const form = $('#choice', el); if (!form) return;
  form.onsubmit = async e => {
    e.preventDefault();
    const list = $$('input[type=checkbox]:checked', form).map(i => files[i.value]).map(({ role, name, sha }) => ({ role, name, sha }));
    try { await mark({ subject, kind: 'public', value: list.length ? list : null, note: form.note.value }); toast(list.length ? `${list.length} files marked. Nothing is published.` : 'Nothing is marked for the public site.'); } catch (x) { toast(x.message); }
  };
}

export async function compare(main, [a, b]) {
  const [x, y] = await Promise.all([api('job', { id: a }), api('job', { id: b })]), max = Math.max(...[x, y].flatMap(j => [plan(j) ?? 0, j.actual_s ?? 0]), 1);
  const rows = [
    ['Result', j => badge(j.status), j => j.status], ['Real time', real, j => j.actual_s, time], ['Plan', j => value(time(plan(j)), 'slicer estimate', { unknown: 'no plan' }), plan, time], ['Paused', j => value(time(j.paused_s), j.provenance.paused_s), j => j.paused_s, time],
    ['Material', j => value(grams(j.grams), j.provenance.grams), j => j.grams, grams], ['Waste', j => value(grams(waste(j)), wasteWhy(j), { unknown: 'unknown' }), waste, grams], ['Color changes', j => value(j.slice_facts?.changes ?? null, 'counted in the G-code', { unknown: 'unknown' }), j => j.slice_facts?.changes],
    ['Layers', j => value(j.layers, 'from the slice'), j => j.layers], ['Filament', j => filaments(j.filaments), j => JSON.stringify(j.filaments.map(f => f.material))],
    ...[['Layer height', 'layer_height', ' mm'], ['Walls', 'wall_loops', ''], ['Infill', 'sparse_infill_density', ''], ['Plate', 'curr_bed_type', ''], ['Print order', 'print_sequence', '']].map(([n, k, u]) => [n, j => { const v = j.slice_full?.settings?.[k]; return value(v == null ? null : `${v}${u}`, 'settings in the sliced file', { unknown: 'unknown' }); }, j => j.slice_full?.settings?.[k]]),
    ['Problems', j => (j.events.filter(e => e.severity !== 'info').length ? j.events.filter(e => e.severity !== 'info').map(e => html`<p>${e.message}</p>`) : 'none recorded'), j => j.events.filter(e => e.severity !== 'info').length], ['Outcome', j => j.outcome ?? value(null, null), () => null],
  ];
  const step = (get, f) => { const p = get(x), q = get(y); return f && typeof p === 'number' && typeof q === 'number' && p !== q ? html`<small class="step">${q > p ? '+' : '−'}${f(Math.abs(q - p))}</small>` : ''; };
  fill(main, html`<div class="wrap page"><a class="back" href="#prints">← All prints</a><h1>Two prints</h1>
    <div class="versus-table" role="table" aria-label="Comparison"><div role="row" class="top-row"><span role="columnheader"></span>${[x, y].map(j => html`<div role="columnheader"><a class="thumb" href="${link('job', j.id)}">${picture(j.cover, '') ?? html`<span class="no-image">no picture</span>`}${j.cover?.render ? html`<em>render</em>` : ''}</a><h2><a href="${link('job', j.id)}">${j.title}</a></h2>${bars(j, max)}</div>`)}</div>
    ${rows.map(([name, cell, get, f]) => { const p = get(x), q = get(y), differ = p != null && q != null && p !== q; return html`<div role="row" class="${differ ? 'differ' : ''}"><span role="rowheader">${name}</span><div role="cell">${cell(x)}</div><div role="cell">${cell(y)} ${step(get, f)}</div></div>`; })}</div>
    ${x.version && y.version && x.version !== y.version ? html`<p><a class="btn" href="${link('bench', x.version, y.version)}">Compare both models in 3D</a></p>` : ''}</div>`);
}
