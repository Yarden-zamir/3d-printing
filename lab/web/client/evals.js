// One brief, many contestants: the real models under one camera, with what was measured. Names stay hidden until a favourite is picked.
import { $, $$, api, fill, grams, html, icon, link, mm, post, time, toast, value, when } from './ui.js';

const KNOWN = { // order, label and how to read each number; anything else shows under its own name
  seconds: ['Time to the model', time, 'low'], author_seconds: ['Time of the author', time, 'low'], build_seconds: ['One build', v => (v < 90 ? `${v.toFixed(1)} s` : time(v)), 'low'], cost_usd: ['Cost', v => `$${v.toFixed(2)}`, 'low'],
  tokens: ['Tokens', v => v.toLocaleString('en-GB'), 'low'], builds: ['Builds', String, 'low'], source_lines: ['Lines of source', String, 'low'], changed_lines: ['Lines changed', String, 'low'],
};
export async function list(main) {
  const all = await api('evaluations');
  fill(main, html`<div class="wrap page"><h1>Evaluations</h1><p class="lead">One brief, given to several ways of making a model. You judge the shape first and see the names after.</p>
    ${all.length ? html`<ul class="evals">${all.map(e => html`<li><h2><a href="${link('evaluation', e.id)}">${e.title}</a></h2><p>${e.brief ?? ''}</p><p class="sub">${e.contestants} contestants · ${e.objects.length} ${e.objects.length === 1 ? 'object' : 'objects'} · ${e.entries} entries · you judged ${e.judged} of ${e.objects.length}</p></li>`)}</ul>`
      : html`<div class="empty"><h3>No evaluation is in the store yet</h3><p>An agent adds one by giving a design an evaluation and each version its contestant. The format is in <code>lab/web/README.md</code>.</p></div>`}</div>`);
}

export async function one(main, [id, object], { still }) {
  let sizes, e = await api('evaluation', { id, ...(object ? { object } : {}) }), stage, closed = false, names = false;
  const small = matchMedia('(max-width: 760px)').matches, state = { step: e.stages.length - 1, shown: null, cut: false };
  const at = (c, step = state.step) => c.entries.find(x => x.stage === step), title = c => c.name ?? c.letter;
  const seen = () => e.contestants.filter(c => state.shown.has(c.letter));
  const load = () => api('evaluation', { id, object: e.object, ...(names ? { names: '1' } : {}) });
  state.shown = new Set(e.contestants.filter(c => at(c)?.assembly.parts.some(p => p.mesh)).slice(0, small ? 4 : 12).map(c => c.letter));

  const best = (row, better) => { const v = row.filter(x => typeof x === 'number'); return v.length > 1 && better ? Math[better === 'low' ? 'min' : 'max'](...v) : null; };
  const rows = () => {
    const now = e.contestants.map(c => at(c)), keys = [...new Set([...Object.keys(KNOWN), ...now.flatMap(x => Object.keys(x?.numbers ?? {}))])].filter(k => now.some(x => x?.numbers[k] !== undefined));
    const line = (label, get, show, better, source, unit) => { const v = now.map(x => (x ? (get(x) ?? null) : undefined)), top = best(v, better); return html`<tr><th scope="row">${label}${unit ? html` <small>${unit}</small>` : ''}</th>${v.map(x => html`<td class="${x !== null && x === top ? 'best' : ''}">${x === undefined ? html`<span class="unknown">no entry</span>` : typeof x === 'number' ? value(show(x), source) : value(null, 'Nobody recorded it.')}</td>`)}</tr>`; };
    const checks = [...new Set(now.flatMap(x => x?.checks.map(c => c.name) ?? []))];
    return html`<tbody><tr class="sum"><th scope="row">Checks passed</th>${now.map(x => { const c = x?.checks ?? [], bad = c.filter(k => k.status === 'fail').length, pass = c.filter(k => k.status === 'pass').length; return html`<td>${!x ? html`<span class="unknown">no entry</span>` : !c.length ? html`<span class="unknown">not checked</span>` : html`<b class="${bad ? 'bad' : 'good'}">${pass} of ${c.length}</b>`}</td>`; })}</tr>
        ${checks.map(name => html`<tr class="check"><th scope="row">${name}</th>${now.map(x => { const c = x?.checks.find(k => k.name === name); return html`<td>${!c ? html`<span class="unknown">–</span>` : html`<span class="res ${c.status}">${{ pass: 'Pass', fail: 'Fail', warn: 'Look', unknown: 'Unknown' }[c.status]}</span>${c.value !== null ? html` <small>${+c.value.toFixed(3)} ${c.unit ?? ''}${c.limit_value !== null ? ` / ${+c.limit_value.toFixed(3)}` : ''}</small>` : ''}`}</td>`; })}</tr>`)}</tbody>
      <tbody>${keys.map(k => line(KNOWN[k]?.[0] ?? k.replaceAll('_', ' '), x => x.numbers[k], KNOWN[k]?.[1] ?? (v => String(+v.toFixed(3))), KNOWN[k]?.[2], 'recorded by the evaluation'))}</tbody>
      <tbody>${line('Print time', x => x.print?.seconds, time, 'low', 'slicer estimate')}${line('Filament', x => x.print?.grams, grams, 'low', 'slicer estimate')}${line('Waste', x => x.print?.waste_g, grams, 'low', 'slicer estimate of purge and support')}</tbody>`;
  };
  function paint() {
    fill($('#eval-side'), html`<table class="score"><thead><tr><td></td>${e.contestants.map(c => { const x = at(c); return html`<th scope="col"><label class="who"><input type="checkbox" data-show="${c.letter}" ${state.shown.has(c.letter) ? 'checked' : ''} ${x?.assembly.parts.some(p => p.mesh) ? '' : 'disabled'} /> ${c.name ? html`<b>${c.name}</b><small>was ${c.letter}</small>` : html`<b class="letter">${c.letter}</b>`}</label>${x ? html`<button class="mark" data-pick="${c.letter}" aria-pressed="${Boolean(x.favourite?.value)}">${icon('star', 15)} ${x.favourite?.value ? 'Favourite' : 'Pick'}</button>` : ''}${x?.version ? html`<a class="text-link" href="${link('bench', x.version)}">Open</a>` : ''}</th>`; })}</tr></thead>${rows()}</table>`);
    const pick = e.contestants.flatMap(c => c.entries).find(x => x.favourite?.value);
    fill($('#eval-note'), html`${e.open ? html`<p class="sub">${e.picked ? 'You picked a favourite, so the names are visible.' : 'The names are visible.'} ${pick?.favourite.note ? html`“${pick.favourite.note}”` : ''}</p>` : html`<p class="sub">Names are hidden until you pick a favourite. <button class="link" id="names">Show them now</button></p>`}`);
    $$('[data-step]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.step === state.step));
    fill($('#request'), e.stages[state.step]?.request ? html`<p><b>Asked:</b> ${e.stages[state.step].request}</p>` : '');
  }
  const tags = () => { const g = stage?.grid(); if (g) { const el = $('#eval-tags'); el.style.gridTemplate = `repeat(${g.rows}, 1fr) / repeat(${g.cols}, 1fr)`; fill(el, seen().map(c => html`<b>${title(c)}</b>`)); } };
  async function models() {
    const mine = ++models.turn; $('#loading').hidden = false; const direction = stage.models.length ? stage.camera.position.clone().sub(stage.controls.target) : null;
    stage.empty(); stage.layout = 'grid'; tags();
    for (const c of seen()) { await stage.add({ id: `${c.letter}-${state.step}`, assembly: at(c)?.assembly ?? { parts: [], joints: [] } }, `${c.letter}${state.step}-${mine}`); if (closed || mine !== models.turn) return; stage.line(); tags(); stage.fit(direction ?? stage.start); }
    $('#loading').hidden = true; cut();
  }
  models.turn = 0;
  const cut = () => stage.cutHalf(state.cut);

  fill(main, html`<div class="wrap page eval"><a class="back" href="#evaluations">← All evaluations</a><h1>${e.title}</h1><p class="lead">${e.brief ?? ''}</p>
    ${e.objects.length > 1 ? html`<nav class="chips" aria-label="Objects">${e.objects.map(o => html`<a href="${link('evaluation', id, o.design)}" ${o.design === e.object ? html`aria-current="page"` : ''}>${o.title}${o.picked ? icon('check', 14) : ''}</a>`)}</nav>` : ''}
    <div class="eval-bar">${e.stages.length > 1 ? html`<div class="seg" role="group" aria-label="Step">${e.stages.map((s, i) => html`<button data-step="${i}">${s.label ?? `Step ${i + 1}`}</button>`)}</div>` : ''}<label class="switch"><input type="checkbox" id="half" /> Cut in half</label><button class="btn small alt" id="again">${icon('fit', 15)} Show everything</button></div><div id="request"></div>
    <div class="stage eval-stage" id="stage"><div class="names grid" id="eval-tags"></div><div class="loading" id="loading"><i></i><span>Reading the models…</span></div></div><div id="eval-note"></div>
    <div class="score-box" id="eval-side" tabindex="0" role="region" aria-label="Results"></div></div>`);
  paint();
  const save = async (letter, note) => { try { await post('pick', { object: e.object, letter, stage: state.step, note, blind: !e.open }); e = await load(); if (!still()) return; paint(); tags(); toast('Saved. The names are visible now.'); } catch (x) { toast(x.message); } };
  main.onclick = async x => {
    const t = x.target.closest('button'); if (!t) return;
    if (t.dataset.step) { state.step = +t.dataset.step; paint(); if (stage) models(); }
    if (t.id === 'names') { names = true; e = await load(); paint(); tags(); } if (t.id === 'again') stage?.fit(stage.start);
    if (t.dataset.pick) { $('.why', main)?.remove(); const f = document.createElement('form'); f.className = 'why'; fill(f, html`<label>Why is ${title(e.contestants.find(c => c.letter === t.dataset.pick))} the best?<textarea name="note" rows="2" maxlength="4000" placeholder="Optional. The next agent reads this."></textarea></label><div class="acts"><button class="btn">Save</button><button type="button" class="link" data-cancel>Cancel</button></div>`); $('#eval-note').after(f); f.note.focus(); f.onsubmit = y => { y.preventDefault(); f.remove(); save(t.dataset.pick, f.note.value); }; }
    if ('cancel' in t.dataset) t.closest('form').remove();
  };
  main.onchange = x => { const l = x.target.dataset.show; if (l) { x.target.checked ? state.shown.add(l) : state.shown.delete(l); if (stage) models(); } if (x.target.id === 'half') { state.cut = x.target.checked; if (stage) cut(); } };
  (async () => {
    const { Stage, NoGraphics, Vector3 } = await import('./bench/index.js'); if (closed) return;
    try { stage = new Stage($('#stage'), { lost: gone => { $('#loading').hidden = !gone; if (gone) fill($('#loading'), html`<b>The graphics card dropped this picture.</b><span>It usually comes back by itself.</span>`); else stage.compile(); } }); }
    catch (x) { if (!(x instanceof NoGraphics)) throw x; $('#loading').classList.add('stop'); fill($('#loading'), html`<b>No 3D here</b><span>The table still works.</span>`); return; }
    stage.start = new Vector3(-0.55, -0.72, 0.5); globalThis.labEval = { stage, state }; sizes = new ResizeObserver(tags); sizes.observe($('#stage')); await models(); globalThis.labEval.ready = true;
  })().catch(x => { if (!closed) toast(x.message); });
  return { close: () => { closed = true; sizes?.disconnect(); main.onclick = main.onchange = null; stage?.close(); delete globalThis.labEval; }, changed: async () => { if ($('.why', main)) return; e = await load(); if (still()) paint(); } };
}
