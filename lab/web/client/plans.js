// Ways to print one version, side by side. All numbers are estimates; the page says which ones are rules of thumb.
import { api, fill, grams, html, icon, link, time, value, when } from './ui.js';
import { advise, stability } from './foresight.js';

const ROWS = [ // key, label, how to read it, better, where it comes from
  ['seconds', 'Time', time, 'low', 'slicer estimate, corrected with earlier prints'], ['grams', 'Filament', grams, 'low', 'calculated from the slicer estimate'], ['waste_g', 'Waste', grams, 'low', 'calculated: purge, tower and support, from the slicer estimate'],
  ['changes', 'Color changes', String, 'low', 'read from the sliced files'], ['actions', 'Things you do by hand', String, 'low', 'calculated: start and clear each plate, remove support, join parts'],
  ['strength', 'Strength', v => `${Math.round(v)} of 100`, 'high', 'estimate by a rule of thumb from walls, infill and the direction of the layers; not a test'], ['finish', 'Surface', v => `${Math.round(v)} of 100`, 'high', 'estimate by a rule of thumb from layer height and support scars'], ['risk', 'Risk points', v => String(+v.toFixed(1)), 'low', 'estimate by a rule of thumb; lower is better, and it is not a chance in percent'],
];
const words = v => v?.replaceAll(/[-_]/g, ' ') ?? '';
export async function open(main, [id]) {
  const [p, v] = await Promise.all([api('plans', { id }), api('version', { id })]), peak = k => Math.max(1e-9, ...p.plans.map(q => q[k] ?? 0)), best = Object.fromEntries(ROWS.map(([k, , , b]) => { const n = p.plans.map(q => q[k]).filter(x => x !== null); return [k, n.length > 1 ? Math[b === 'low' ? 'min' : 'max'](...n) : null]; }));
  const named = text => text && p.plans.reduce((s, q, i) => (q.id ? s.replaceAll(q.id, `plan ${i + 1}`) : s), text);
  fill(main, html`<div class="wrap page plans"><a class="back" href="${link('bench', id)}">← ${v.label}</a><h1>Ways to print it</h1>
    ${p.plans.length ? html`<p class="lead">${named(p.explanation) ?? 'The planner gave no summary.'}</p><p class="sub">Planned ${when(p.at, true)}. Nothing here starts a print.</p>
      <div class="plan-row" tabindex="0" role="region" aria-label="Plans">${p.plans.map((q, i) => html`<article class="${q.id === p.recommended ? 'first' : ''}"><header><p class="kicker">Plan ${i + 1}${q.id === p.recommended ? ' · recommended' : q.pareto === false ? ' · another is better in every way' : ''}</p><h2>${words(q.mode) || `Plan ${i + 1}`}</h2><p class="sub">${[q.variant && words(q.variant), `${q.plates.length || '?'} ${q.plates.length === 1 ? 'plate' : 'plates'}`].filter(Boolean).join(' · ')}</p></header>
        <dl>${ROWS.map(([k, label, show, , source]) => html`<div class="${q[k] !== null && q[k] === best[k] ? 'best' : ''}"><dt>${label}</dt><dd>${value(q[k] === null ? null : show(q[k]), source, { unknown: 'unknown' })}</dd><i style="width:${q[k] === null ? 0 : Math.max(1.5, (q[k] / peak(k)) * 100).toFixed(1)}%"></i></div>`)}</dl>
        ${q.settings ? html`<p class="sub">${Object.entries(q.settings).filter(([, x]) => ['string', 'number', 'boolean'].includes(typeof x)).map(([k, x]) => `${words(k)} ${x}`).join(' · ')}</p>` : ''}
        ${q.plates.length ? html`<ul class="rows">${q.plates.map((x, n) => html`<li>${x.slice ? html`<a href="${link('paths', x.slice)}">${x.label ?? `Plate ${n + 1}`}</a>` : html`<span>${x.label ?? `Plate ${n + 1}`}</span>`}<small>${[time(x.seconds), grams(x.grams)].filter(Boolean).join(' · ')}</small>${x.slice ? html`${advise(p.advice_of?.[x.slice])}${stability(p.stability_of?.[x.slice])}` : ''}</li>`)}</ul>` : ''}
        ${q.warnings.length ? html`<ul class="todo">${q.warnings.map(w => html`<li class="warn">${icon('warn', 15)} ${w}</li>`)}</ul>` : ''}</article>`)}</div>`
      : html`<div class="empty"><h3>No comparison is stored for this version</h3><p>An agent makes one with <code>node lab/plan/plan.mjs ${id}</code>.</p></div>`}
    ${p.rejected.length ? html`<section class="block"><h2>Left out, and why</h2><ul class="rows wide">${p.rejected.map(r => html`<li><b>${words([r.mode, r.variant].filter(Boolean).join(', ')) || 'A plan'}</b><span>${r.reason}</span></li>`)}</ul></section>` : ''}
    ${p.advice?.length ? html`<section class="block"><h2>Would make it easier to print</h2><ul>${p.advice.map(a => html`<li>${named(a)}</li>`)}</ul></section>` : ''}
    ${p.method || p.limits ? html`<p class="sub">${p.method ?? ''} ${p.limits ?? ''}</p>` : ''}</div>`);
}
