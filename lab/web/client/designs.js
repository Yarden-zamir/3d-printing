import { $, api, badge, file, fill, html, icon, link, mark, picture, toast, when } from './ui.js';
import { choosePublic, viewer } from './prints.js';
import { thumbs } from './thumbs.js';

export async function list(main) {
  const all = await api('designs');
  fill(main, html`<div class="wrap page"><div class="heading"><h1>Designs</h1><p class="sub">${all.length} designs · ${all.reduce((n, d) => n + d.versions.length, 0)} versions</p></div>
    ${all.length ? html`<div class="designs">${all.map(d => { const chosen = d.versions.find(v => v.status === 'chosen'); return html`<article><a class="art" href="${link('design', d.id)}" ${chosen && !d.cover ? html`data-thumb="${chosen.id}"` : ''}>${picture(d.cover, d.title) ?? html`<span class="no-image">Drawing…</span>`}</a><h2><a href="${link('design', d.id)}">${d.title}</a></h2><p>${d.brief ?? ''}</p><p class="sub">${d.versions.length} versions${chosen ? html` · chosen: <b>${chosen.label}</b>` : ' · none chosen yet'}</p></article>`; })}</div>` : html`<div class="empty"><h3>No design is in the store</h3></div>`}</div>`);
  const stop = thumbs(main);
  return { close: stop };
}

// The versions as a tree: a child sits under its parent. An unknown parent starts a branch of its own.
function ordered(versions) {
  const kids = new Map(), ids = new Set(versions.map(v => v.id)), out = [], seen = new Set();
  for (const v of versions) { const p = ids.has(v.parent) ? v.parent : null; kids.set(p, [...(kids.get(p) ?? []), v]); }
  const walk = (v, depth, last) => { if (seen.has(v.id)) return; seen.add(v.id); out.push({ v, depth, last }); const k = kids.get(v.id) ?? []; k.forEach((c, i) => walk(c, depth + 1, i === k.length - 1)); };
  (kids.get(null) ?? []).forEach((v, i, a) => walk(v, 0, i === a.length - 1));
  for (const v of versions) walk(v, 0, true);
  return out;
}
const checks = v => { const c = v.checks, n = c.pass + c.warn + c.fail + c.unknown; return n ? html`<span class="checks">${c.fail ? html`<b class="bad">${c.fail} fail</b>` : ''}${c.warn ? html`<b class="warn">${c.warn} to look at</b>` : ''}${c.pass ? html`<b class="good">${c.pass} pass</b>` : ''}${c.unknown ? html`<b>${c.unknown} unknown</b>` : ''}</span>` : html`<span class="unknown">not checked</span>`; };

export function verdict(v) {
  const m = v.marks ?? {};
  return html`<div class="verdict" data-version="${v.id}"><button class="mark" data-kind="favourite" aria-pressed="${Boolean(m.favourite?.value)}">${icon('star', 17)} Favourite</button><button class="mark good" data-kind="chosen" aria-pressed="${v.status === 'chosen'}">${icon('check', 17)} ${v.status === 'chosen' ? 'Chosen' : 'Choose'}</button><button class="mark bad" data-kind="rejected" aria-pressed="${v.status === 'rejected'}">${icon('x', 16)} ${v.status === 'rejected' ? 'Rejected' : 'Reject'}</button></div>${m.verdict?.note || m.favourite?.note ? html`<p class="said">“${m.verdict?.note ?? m.favourite.note}” <small>${m.verdict?.by ?? m.favourite.by}, ${when(m.verdict?.at ?? m.favourite.at)}</small></p>` : ''}`;
}
// The buttons ask for a note first. It is optional, and agents read it with `node lab/cli.mjs mark list`.
export function judging(root, after) {
  const act = e => {
    const b = e.target.closest('.verdict .mark'); if (!b) return;
    const box = b.closest('.verdict'), subject = box.dataset.version, on = b.getAttribute('aria-pressed') === 'true', kind = b.dataset.kind;
    box.nextElementSibling?.matches('.why') && box.nextElementSibling.remove();
    if (on) return save(subject, kind === 'favourite' ? { kind, value: null } : { kind: 'verdict', value: null }, 'The mark is removed.');
    const form = document.createElement('form'); form.className = 'why';
    fill(form, html`<label>${{ favourite: 'Why is it a favourite?', chosen: 'Why this one? The version chosen before becomes “Replaced”.', rejected: 'What is wrong with it?' }[kind]}<textarea name="note" rows="2" maxlength="4000" placeholder="Optional. The next agent reads this."></textarea></label><div class="acts"><button class="btn">Save</button><button type="button" class="link">Cancel</button></div>`);
    box.after(form); form.note.focus(); $('.link', form).onclick = () => { form.remove(); b.focus(); };
    form.onsubmit = x => { x.preventDefault(); save(subject, kind === 'favourite' ? { kind, value: '1', note: form.note.value } : { kind: 'verdict', value: kind, note: form.note.value }, 'Saved. Agents see it from now on.'); };
  };
  const save = async (subject, body, text) => { try { await mark({ subject, ...body }); toast(text); await after(); } catch (x) { toast(x.message); } };
  root.addEventListener('click', act); return () => root.removeEventListener('click', act);
}

export async function one(main, [id], { still }) {
  let d = await api('design', { id }), pair = [], stop = () => {};
  const paint = () => {
    stop();
    fill(main, html`<div class="wrap page"><a class="back" href="#designs">← All designs</a><h1>${d.title}</h1><p class="lead">${d.brief ?? ''}</p><p class="sub">${icon('note', 14)} Rights: ${d.rights ?? 'unknown'}</p>
      <ol class="tree">${ordered(d.versions).map(({ v, depth }) => html`<li class="${v.status}" style="--depth:${Math.min(depth, 6)}">
        <a class="thumb" href="${link('bench', v.id)}" ${v.cover ? '' : html`data-thumb="${v.id}"`} aria-label="Open ${v.label} in 3D">${picture(v.cover, '') ?? html`<span class="no-image">${v.meshes ? 'Drawing…' : 'no model'}</span>`}</a>
        <div><h2><a href="${link('bench', v.id)}">${v.label}</a> ${badge(v.status)}</h2><p class="sub">${when(v.created_at)}${v.parent ? html` · from ${d.versions.find(p => p.id === v.parent)?.label ?? v.parent}` : ' · start of a branch'} · ${v.parts || v.meshes} parts${v.joints ? ` · ${v.joints} joints` : ''} · ${checks(v)}</p>
        ${v.rationale ? html`<p><b>Why</b> ${v.rationale}</p>` : html`<p class="unknown">No reason is recorded.</p>`}${v.changes ? html`<p><b>Change</b> ${v.changes}</p>` : ''}${verdict(v)}</div>
        <div class="side"><a class="btn" href="${link('bench', v.id)}">${icon('cube')} Open in 3D</a><label class="pick"><input type="checkbox" data-pair="${v.id}" ${pair.includes(v.id) ? 'checked' : ''} /> Compare</label>${v.slices ? html`<small>${v.slices} sliced files</small>` : ''}${v.jobs ? html`<small>${v.jobs} prints</small>` : ''}</div></li>`)}</ol>
      <div class="tray" ${pair.length ? '' : 'hidden'}><span>${pair.map(p => d.versions.find(v => v.id === p)?.label).join('  and  ')}</span>${pair.length === 2 ? html`<a class="btn" href="${link('bench', ...pair)}">Compare in 3D</a>` : html`<span class="sub">Pick one more</span>`}</div></div>`);
    stop = thumbs(main);
  };
  paint();
  const reload = async () => { d = await api('design', { id }); if (still()) { const y = scrollY; paint(); scrollTo(0, y); } }, end = judging(main, reload);
  main.onchange = e => { const v = e.target.dataset.pair; if (!v) return; pair = e.target.checked ? [...pair, v].slice(-2) : pair.filter(p => p !== v); const y = scrollY; paint(); scrollTo(0, y); $(`[data-pair="${v}"]`)?.focus({ preventScroll: true }); };
  return { changed: () => $('.why', main) || reload(), close: () => { stop(); end(); main.onchange = null; } };
}
export { choosePublic, viewer, file };
