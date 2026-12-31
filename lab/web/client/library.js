// Parts that work: joints, snaps, screw holes. The word "proven" stands only where a real print was judged.
import { api, fill, html, icon, link, picture, value, when } from './ui.js';
import { thumbs } from './thumbs.js';

const PROOF = { proven: ['Proven on a print', 'good'], printed: ['Printed, not judged', 'warn'], mixed: ['Worked and failed', 'warn'], failed: ['Failed on a print', 'bad'], computed: ['Only computed', 'plain'], none: ['No evidence', 'plain'] };
const KIND = { joint: 'Joints', snap: 'Snaps and clips', hole: 'Holes and screws', surface: 'Surfaces' };
export async function open(main) {
  const all = await api('library'), groups = Map.groupBy(all, p => KIND[p.kind] ?? `${p.kind[0].toUpperCase()}${p.kind.slice(1)}`);
  fill(main, html`<div class="wrap page"><h1>Parts that work</h1><p class="lead">Building blocks for new models, each with its sizes and what is known about it.</p>
    ${all.length ? [...groups].map(([kind, parts]) => html`<section class="block"><h2>${kind}</h2><div class="library">${parts.map(p => { const v = p.best; return html`<article><a class="art" href="${v ? link('bench', v.id) : '#library'}" ${v && !v.cover ? html`data-thumb="${v.id}"` : ''} aria-label="${p.title} in 3D">${(v && picture(v.cover, '')) ?? html`<span class="no-image">${v?.meshes ? 'Drawing…' : 'no model'}</span>`}</a>
      <div><h3>${p.title} ${v ? html`<span class="tag ${PROOF[v.proof][1]}">${PROOF[v.proof][0]}</span>` : ''}</h3><p>${p.use ?? p.brief ?? ''}</p>
      ${v?.parameters.length ? html`<dl class="sizes">${v.parameters.slice(0, 8).map(x => html`<div><dt>${x.label ?? x.name}</dt><dd>${typeof x.value === 'boolean' ? (x.value ? 'yes' : 'no') : x.value} ${x.unit ?? ''}</dd></div>`)}</dl>` : ''}
      ${v?.evidence.length ? html`<details><summary>${v.evidence.length} ${v.evidence.length === 1 ? 'result' : 'results'}</summary><ul class="rows">${v.evidence.map(c => html`<li><b class="res ${c.status}">${{ pass: 'Pass', fail: 'Fail', warn: 'Look', unknown: 'Unknown' }[c.status]}</b><span>${c.name}${c.value !== null ? html`: ${value(`${+c.value.toFixed(3)} ${c.unit ?? ''}`, c.method)}` : ''} <small>${c.physical ? `on a real print, ${when(c.at)}` : 'computed'}${c.limitations ? `. ${c.limitations}` : ''}</small></span></li>`)}</ul></details>` : ''}
      ${v?.jobs.length ? html`<p class="sub">Printed as ${v.jobs.map((j, i) => html`${i ? ', ' : ''}<a href="${link('job', j.id)}">${j.title}</a>`)}</p>` : ''}${p.versions.length > 1 ? html`<a class="text-link" href="${link('design', p.id)}">All ${p.versions.length} versions ${icon('arrow', 15)}</a>` : ''}</div></article>`; })}</div></section>`)
      : html`<div class="empty"><h3>The library is empty</h3><p>The modelling kit adds its joints, snaps and screw holes here. A part is called proven only after a real print was judged.</p></div>`}</div>`);
  return { close: thumbs(main) };
}
