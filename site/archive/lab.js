import { elapsed, fullDate } from './core.js';
import { digest, html } from './forms.js';
import { readRow } from './fields.js';

// Facts that the workshop PC writes: times, filament, waste, plans and predictions. The archive works without them.
// Somebody else may have changed a row, so readRow keeps only values of the listed forms, and html`…` escapes them.
async function labQuery(name, params) {
  const r = await fetch('/_kitshn/query/' + name, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kitshn-requested': '1' },
    body: JSON.stringify({ params: params || {} }),
  });
  if (!r.ok) throw Error('Print facts unavailable');
  return (await r.json()).rows;
}
const labRow = (r, more) => {
  const data = /^[\w-]{1,64}$/.test(r.id) && readRow(r.data);
  return data ? [{ ...data, id: r.id, ...more }] : [];
};
export async function labLoad() {
  const out = [];
  for (let after = ''; ; ) {
    const rows = await labQuery('lab', { after });
    out.push(...rows.flatMap((r) => labRow(r)));
    if (rows.length < 200) return out;
    after = rows.at(-1).id;
  }
}
export const labNow = () => labQuery('lab_now').then((rows) => rows.flatMap((r) => labRow({ ...r, id: 'now' }, { clock: Number(r.clock) })).find((r) => r.type === 'now' && r.at) || null);
export const labPictures = (print) => labQuery('lab_pictures', { print }).then((rows) => rows.flatMap((r) => labRow(r)).filter((r) => r.data));
// Yarden may hide a print that is still in the published files. The row holds only a hash of its ID.
export async function labGone(prints, rows) {
  const gone = new Set(rows.filter((r) => r.type === 'gone').map((r) => r.hash));
  if (!gone.size) return new Set();
  const hashes = await Promise.all(prints.map((p) => digest(p.id)));
  return new Set(prints.filter((_, i) => gone.has(hashes[i])).map((p) => p.id));
}

const labMaterial = (m) => (m === 'TPU-AMS' ? 'TPU for AMS' : m);
export const labTime = (s) => (s ? elapsed(Math.round(s / 60)) || 'under 1m' : '');
const labGrams = (g) => (g >= 100 ? Math.round(g) : Math.round(g * 10) / 10) + ' g';
const labMany = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const labPercent = (v) => (v > 0 && v < 0.01 ? 'under 1%' : Math.round(v * 100) + '%');
const labUnknown = (text = 'Not recorded') => html`<span class="unknown">${text}</span>`;
const labFormula = (r) => {
  const used = [...new Set((r.filaments || []).map((f) => labMaterial(f.material)).filter(Boolean))].join(' and ');
  const time = labTime(r.seconds?.real);
  const what = [time && 'in ' + time, r.grams && `with ${labGrams(r.grams)} of ${used || 'filament'}`].filter(Boolean).join(' ');
  const how = r.status === 'cancelled' ? 'Canceled' : r.result === 'failed' ? 'Failed' : 'Printed';
  return `${how}${what ? ' ' + what : ''}.${r.result === 'incident' ? ' Usable, with a problem.' : ''}`;
};

// One attempt is one record. A shared ID joins both sources; else the same day and the same weight do.
export function labMerge(prints, rows, gone = new Set()) {
  const jobs = rows.filter((r) => r.type === 'print');
  const day = (r) => (r.started || r.ended || '').slice(0, 10);
  const left = new Set(jobs);
  const out = prints
    .filter((p) => !gone.has(p.id))
    .map((p) => {
      const alike = jobs.filter((r) => !r.record && day(r) === p.date && Math.abs(r.grams - p.weight) < 0.02);
      const own =
        jobs.find((r) => r.record === p.id || r.id === p.job) ||
        (alike.length === 1 && prints.filter((x) => x.date === p.date && x.weight === p.weight).length === 1 ? alike[0] : null);
      left.delete(own);
      return own ? { ...p, lab: own } : p;
    });
  for (const r of left) {
    if (r.record && gone.has(r.record)) continue;
    const used = [...new Set((r.filaments || []).map((f) => labMaterial(f.material)).filter(Boolean))].join(' and ');
    out.push({
      id: r.id,
      title: r.title || 'Untitled print',
      date: day(r),
      summary: r.words?.summary || labFormula(r),
      story: r.words?.story || (r.words?.summary ? '' : labFormula(r)),
      outcomes: { [r.id]: r.status === 'cancelled' || r.result === 'failed' ? 'failed' : 'printed' },
      material: used,
      printer: 'Bambu Lab P2S',
      setup: r.plate,
      duration: labTime(r.seconds?.real),
      weight: r.grams,
      media: [],
      lab: r,
    });
  }
  // The archive keeps its own order within one day.
  return out.map((p, i) => [p, i]).sort(([a, i], [b, j]) => (b.date || '').localeCompare(a.date || '') || i - j).map(([p]) => p);
}
export const labDate = (date) => (date ? fullDate(date) : 'Date not recorded');

export function labNowStrip(now) {
  if (!now) return '';
  const age = now.clock - Date.parse(now.at);
  if (!(age < 864e5)) return '';
  const time = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const old = age > 5 * 60e3;
  const state = { printing: 'Printing now', paused: 'Paused', preparing: 'Getting ready' }[now.state] || 'On the printer';
  const layer = now.layer !== undefined && now.layers ? `Layer ${now.layer} of ${now.layers}` : '';
  return html`<section class="now-strip${old ? ' old' : ''}" aria-label="On the printer">
    <div><p class="kicker"><span class="dot"></span>${old ? 'Last heard at ' + time(now.at) : state}</p><h2>${(now.title || 'A new print')}</h2></div>
    <div class="now-facts">${now.percent !== undefined ? html`<progress max="100" value="${now.percent}" aria-label="Progress"></progress><p><b>${old ? 'was at ' : ''}${now.percent}%</b>${layer ? ' · ' + layer : ''}${!old && now.ends ? ' · ready about ' + time(now.ends) : ''}</p>` : html`<p>${layer}</p>`}
    ${old ? html`<p class="sub">No newer report. The print may be over.</p>` : ''}</div></section>`;
}

export function labTabs(active, lab) {
  const pages = [['prints', 'All prints'], ['compare', 'Compare'], ['waste', 'Waste'], ...(lab.foresight ? [['failures', 'Failure test']] : [])];
  if (!lab.rows.length) return '';
  return html`<div class="lab-tabs" role="navigation" aria-label="Views of the prints">${pages.map(([key, name]) => html`<a href="#${key}"${key === active ? html` aria-current="page"` : ''}>${name}</a>`)}</div>`;
}

const labRows = (pairs) =>
  html`<dl>${pairs.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
function labBar(parts, total, label) {
  if (!total) return '';
  return html`<svg class="lab-bar" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="${label}">${parts.map(([v, fill], i) => html`<rect x="${(parts.slice(0, i).reduce((n, [w]) => n + w, 0) / total) * 100}" width="${(v / total) * 100}" height="6" fill="${fill}"/>`)}</svg>`;
}
// Only what the sliced file states. A missing part of the waste is named, never counted as zero.
const labWasted = (r) => {
  const w = r.waste || {}, total = (w.purge || 0) + (w.tower || 0) + (w.support || 0), gap = ['purge', 'tower', 'support'].some((k) => w[k] === undefined);
  // Zero from one part while another part is unknown says nothing about the whole.
  return { text: gap ? (total ? 'at least ' + labGrams(total) : '') : labGrams(total), gap, sum: (w.purge || 0) + (w.tower || 0) + (w.support || 0), known: ['purge', 'tower', 'support'].filter((k) => w[k] !== undefined), missing: ['purge', 'tower', 'support'].filter((k) => w[k] === undefined) };
};
const LAB_WASTE = { purge: ['Color changes', '#e94722'], tower: ['Prime tower', '#d99a2b'], support: ['Supports', '#6c7f9c'] };
const LAB_PATTERN = (v) => (v || '').replace(/[-_]/g, ' ');

function labSettings(s) {
  if (!s) return '';
  return html`<h3>Slicer settings</h3>${labRows([
    ['Layer height', s.layer && s.layer + ' mm'],
    ['Walls', s.walls],
    ['Infill', s.infill !== undefined && `${s.infill}%${s.pattern ? ' ' + LAB_PATTERN(s.pattern) : ''}`],
    ['Supports', s.support === undefined ? '' : s.support ? 'Yes' + (s.support_type ? ', ' + LAB_PATTERN(s.support_type.replace(/\(.*\)/, '')) : '') : 'None'],
    ['Order', s.sequence === 'by object' ? 'One object after another' : s.sequence === 'by layer' ? 'All objects layer by layer' : ''],
    ['Plate', (s.bed || '')],
    ['Nozzle', s.nozzle && s.nozzle + ' mm'],
  ].filter(([, v]) => v !== false))}`;
}
const labSaid = (a) => (a.alarm === true ? 'Alarm' : a.alarm === false ? 'No alarm' : 'No yes or no');
const labChance = (a) =>
  a.p === undefined ? '' : html`<b>${labPercent(a.p)}</b> chance to fail${a.range?.length === 2 ? ` (${labPercent(a.range[0])} to ${labPercent(a.range[1])})` : ''}${a.basis?.prints !== undefined ? `, from ${labMany(a.basis.failed, 'failure')} in ${labMany(a.basis.prints, 'print')} with the same answer` : ''}`;
function labPredicted(r, lab) {
  const all = r.predictions || [];
  if (!all.length) return '';
  const name = (by) => (lab.foresight?.methods?.find((m) => m.id === by)?.title || by || 'Unnamed');
  const alarms = (by) => {
    const m = lab.foresight?.methods?.find((x) => x.id === by), early = lab.foresight?.record?.find((x) => x.by === by), c = early || m?.counts?.find((x) => x.finished);
    return c ? html`<small>${labMany(c.false_alarms, 'false alarm')} in ${labMany(c.finished, 'good print')} ${early ? 'so far' : 'of the test'}</small>` : html`<small>False alarms not known</small>`;
  };
  const list = (of) => html`<ul class="lab-list">${of.map((a) => html`<li><div><b>${name(a.by)}</b> ${labSaid(a)}</div><p>${labChance(a) || 'No chance given'}</p>${alarms(a.by)}</li>`)}</ul>`;
  const [early, late, open] = ['before', 'after', 'unknown'].map((t) => all.filter((a) => a.timing === t));
  return html`<section class="lab-card wide"><h3>What software predicted</h3><div class="lab-two">
    <div><h4>Before the print</h4>${early.length ? list(early) : html`<p class="unknown">Nothing was predicted before the start.</p>`}</div>
    <div><h4>After the print</h4>${late.length ? html`<p class="sub">Too late to count as a prediction.</p>${list(late)}` : html`<p class="unknown">Nothing.</p>`}</div></div>
    ${open.length ? html`<h4>Time unclear, so not counted</h4>${list(open)}` : ''}
    ${lab.foresight ? html`<a class="text-link" href="#failures">How good are these predictions?</a>` : ''}</section>`;
}
function labPlans(r, lab) {
  const p = lab.rows.find((x) => x.id === r.plans);
  if (!p?.plans?.length) return '';
  const cell = (v, show = (x) => x) => (v === undefined ? labUnknown('?') : show(v));
  const names = { separate: 'Separate plates', 'by object': 'One after another', 'by layer': 'All at once' };
  return html`<section class="lab-card wide"><h3>Ways we could have printed it</h3><p class="sub">Calculated by the slicer for ${(p.version || 'this version')}. Not all of them were printed.</p>
    <div class="lab-scroll" tabindex="0" role="region" aria-label="Plans"><table><thead><tr><th>Plan</th><th>Time</th><th>Filament</th><th>Waste</th><th>Changes</th><th>Layer</th><th>Walls</th></tr></thead><tbody>
    ${p.plans.map((x) => html`<tr${x.id === p.recommended ? html` class="chosen"` : ''}><th scope="row">${(names[x.mode] || x.mode || 'Plan')}${x.id === p.recommended ? html` <small>recommended</small>` : ''}</th><td>${cell(x.seconds, labTime)}</td><td>${cell(x.grams, labGrams)}</td><td>${cell(x.waste, labGrams)}</td><td>${cell(x.changes)}</td><td>${cell(x.settings?.layer, (v) => v + ' mm')}</td><td>${cell(x.settings?.walls)}</td></tr>`)}
    </tbody></table></div>${p.rejected ? html`<p class="sub">${labMany(p.rejected, 'other plan')} could not be sliced or failed a check.</p>` : ''}</section>`;
}
export function labDetails(p, lab) {
  const r = p.lab;
  if (!r) return '';
  const s = r.seconds || {}, w = labWasted(r), used = (r.filaments || []).filter((f) => f.grams), most = Math.max(s.planned || 0, s.real || 0);
  const kept = r.grams - w.sum;
  const time = most
    ? html`<section class="lab-card"><h3>Time</h3>${[['Slicer plan', s.planned, '#a9aca2'], ['Real', s.real, '#1d201e']].map(([n, v, c]) => html`<div class="lab-line"><span>${n}</span><b>${v ? labTime(v) : labUnknown()}</b>${v ? labBar([[v, c]], most, n + ' ' + labTime(v)) : ''}</div>`)}
      ${s.paused !== undefined ? html`<p class="sub">Paused for ${s.paused ? labTime(s.paused) : 'no time that we saw'}.</p>` : ''}${s.real && s.planned ? html`<p class="sub">${Math.abs(s.real / s.planned - 1) < 0.005 ? 'As planned.' : `${labPercent(Math.abs(s.real / s.planned - 1))} ${s.real > s.planned ? 'longer' : 'shorter'} than planned.`}</p>` : ''}</section>`
    : '';
  const filament = r.grams
    ? html`<section class="lab-card"><h3>Filament</h3><p class="lab-big">${labGrams(r.grams)}</p>${used.length && used.every((f) => f.hex) ? labBar(used.map((f) => [f.grams, f.hex]), used.reduce((n, f) => n + f.grams, 0), 'Filament by color') : ''}
      ${labRows(used.map((f) => [html`${f.hex ? html`<svg class="lab-dot" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4.5" fill="${f.hex}"/></svg>` : ''}${(labMaterial(f.material) || 'Filament')}`, labGrams(f.grams)]))}<p class="sub">${r.grams_from === 'measured' ? 'Weighed.' : r.grams_from === 'estimate' ? 'Slicer estimate, not weighed.' : 'Source of the weight not recorded.'}</p></section>`
    : '';
  const waste = r.waste && w.known.length
    ? html`<section class="lab-card"><h3>Waste</h3><p class="lab-big">${w.text ? w.text[0].toUpperCase() + w.text.slice(1) : 'Not known'}${r.grams && !w.gap ? html` <small>${labPercent(w.sum / r.grams)} of the filament</small>` : ''}</p>${r.grams && !w.gap ? labBar([[Math.max(0, kept), '#167442'], ...w.known.map((k) => [r.waste[k], LAB_WASTE[k][1]])], r.grams, 'Kept and wasted filament') : ''}
      ${labRows([...w.known.map((k) => [LAB_WASTE[k][0], labGrams(r.waste[k])]), ['Filament changes', r.waste.changes]])}${w.missing.length ? html`<p class="sub">Not recorded: ${w.missing.map((k) => LAB_WASTE[k][0].toLowerCase()).join(', ')}.</p>` : ''}</section>`
    : '';
  const checks = (r.checks || []).filter((c) => c.name);
  const verdict = r.fit || r.defects?.length || checks.length || r.result === 'incident'
    ? html`<section class="lab-card"><h3>Fit and quality</h3>${labRows([['Fit', r.fit ? (r.fit[0].toUpperCase() + r.fit.slice(1)) : ''], ['Defects', (r.defects || []).join(', ')], ...checks.map((c) => [c.name.replace(/[-_.]/g, ' '), html`${{ pass: 'Pass', warn: 'Warning', fail: 'Fail', unknown: 'Unknown' }[c.status] || ''}${c.value !== undefined ? ` · ${c.value}${c.unit ? ' ' + c.unit : ''}${c.limit !== undefined ? ` (limit ${c.limit})` : ''}` : ''}<small>${c.physical ? 'tested on the part' : 'calculated'}</small>`])])}${r.result === 'incident' ? html`<p class="sub">Finished and usable, with a problem on the way.</p>` : ''}</section>`
    : '';
  const settings = r.settings ? html`<section class="lab-card">${labSettings(r.settings)}</section>` : '';
  const source = p.media.length || Object.keys(p.outcomes)[0] !== r.id ? '' : r.source?.url ? html`<p class="sub">Design: <a href="${r.source.url}" target="_blank" rel="noreferrer">${(r.source.title || 'Original')}</a>${r.source.by ? ' by ' + r.source.by : ''}${r.source.license ? ' · ' + r.source.license : ''}</p>` : r.source?.title ? html`<p class="sub">${r.source.title}</p>` : html`<p class="sub">Source and license are not recorded yet.</p>`;
  return html`<section class="block lab"><div class="heading"><h2>How it printed</h2><a class="text-link" href="#compare/${p.id}">Compare</a></div>${source}<div class="lab-grid">${time}${filament}${waste}${verdict}${settings}${labPredicted(r, lab)}${labPlans(r, lab)}</div></section>`;
}

const labState = (p) => (p.lab.status === 'cancelled' ? 'Canceled' : p.lab.result === 'failed' ? 'Failed' : p.lab.result === 'incident' ? 'Usable, with a problem' : 'Printed');
export function labCompare(prints, lab, chosen) {
  const all = prints.filter((p) => p.lab), shown = chosen.map((id) => all.find((p) => p.id === id)).filter(Boolean).slice(0, 4);
  const link = (id) => '#compare/' + (chosen.includes(id) ? chosen.filter((x) => x !== id) : [...shown.map((p) => p.id), id].slice(-4)).join('+');
  const lines = [
    ['Result', labState], ['Date', (p) => labDate(p.date)], ['Planned time', (p) => labTime(p.lab.seconds?.planned)], ['Real time', (p) => labTime(p.lab.seconds?.real)],
    ['Filament', (p) => p.lab.grams && labGrams(p.lab.grams)], ['Material', (p) => p.material], ['Waste', (p) => (p.lab.waste && labWasted(p.lab).known.length ? labWasted(p.lab).text : '')], ['Filament changes', (p) => p.lab.waste?.changes],
    ['Layers', (p) => p.lab.layers], ['Layer height', (p) => p.lab.settings?.layer && p.lab.settings.layer + ' mm'], ['Walls', (p) => p.lab.settings?.walls], ['Infill', (p) => p.lab.settings?.infill !== undefined && `${p.lab.settings.infill}% ${LAB_PATTERN(p.lab.settings.pattern)}`],
    ['Supports', (p) => (p.lab.settings?.support === undefined ? '' : p.lab.settings.support ? 'Yes' : 'None')], ['Fit', (p) => p.lab.fit],
  ];
  return html`<section class="block page"><div class="heading"><h1>Compare prints</h1></div>${labTabs('compare', lab)}<p class="lead">Choose up to four prints.</p>
    <div class="lab-pick">${all.map((p) => html`<a href="${link(p.id)}" aria-label="${p.title}, ${labDate(p.date)}"${chosen.includes(p.id) ? html` aria-current="true"` : ''}>${p.title}</a>`)}</div>
    ${shown.length ? html`<div class="lab-scroll" tabindex="0" role="region" aria-label="Comparison"><table class="lab-compare"><thead><tr><td></td>${shown.map((p) => html`<th scope="col"><a href="#print/${p.id}">${p.title}</a></th>`)}</tr></thead><tbody>${lines.map(([name, show]) => html`<tr><th scope="row">${name}</th>${shown.map((p) => { const v = show(p); return html`<td>${v === undefined || v === '' || v === false || v === null ? labUnknown('unknown') : v}</td>`; })}</tr>`)}</tbody></table></div>` : ''}</section>`;
}
export function labWaste(prints, lab) {
  const all = prints.filter((p) => p.lab?.waste && labWasted(p.lab).known.length && p.lab.grams), rest = prints.length - all.length;
  const sum = all.reduce((n, p) => n + labWasted(p.lab).sum, 0), grams = all.reduce((n, p) => n + p.lab.grams, 0), most = Math.max(...all.map((p) => p.lab.grams), 1);
  return html`<section class="block page"><div class="heading"><h1>Where filament goes</h1></div>${labTabs('waste', lab)}
    <p class="lead">${all.length ? `At least ${labGrams(sum)} of ${labGrams(grams)} was wasted in ${labMany(all.length, 'print')} with a sliced file.` : 'No print has a sliced file yet.'}</p>
    <p class="lab-key"><span><svg class="lab-dot" viewBox="0 0 10 10"><rect width="10" height="10" fill="#167442"/></svg>In the part</span><span><svg class="lab-dot" viewBox="0 0 10 10"><rect width="10" height="10" fill="#a9aca2"/></svg>Part and unrecorded waste</span>${Object.values(LAB_WASTE).map(([n, c]) => html`<span><svg class="lab-dot" viewBox="0 0 10 10"><rect width="10" height="10" fill="${c}"/></svg>${n}</span>`)}</p>
    <ul class="lab-waste">${all.map((p) => { const w = labWasted(p.lab); return html`<li><a href="#print/${p.id}">${p.title}</a><b>${w.text || 'Not known'} <small>of ${labGrams(p.lab.grams)}</small></b>${labBar([[p.lab.grams - w.sum, w.gap ? '#a9aca2' : '#167442'], ...w.known.map((k) => [p.lab.waste[k], LAB_WASTE[k][1]])], most, `${w.text || 'Unknown amount'} wasted of ${labGrams(p.lab.grams)}`)}<small>${labMany(p.lab.waste.changes ?? 0, 'filament change')}${w.missing.length ? '. Not recorded: ' + w.missing.map((k) => LAB_WASTE[k][0].toLowerCase()).join(', ') : ''}</small></li>`; })}</ul>
    ${rest ? html`<p class="sub">${labMany(rest, 'other print')} left no sliced file, so the waste is unknown.</p>` : ''}<p class="sub">Slicer estimates. Nothing was weighed.</p></section>`;
}
const LAB_TEST = { before: 'Before the print', blind: 'Blind, after the print', known: 'Outcome was known', baseline: 'Simple rule to compare with' };
export function labFailures(prints, lab) {
  const f = lab.foresight, methods = f.methods || [], name = (id) => methods.find((m) => m.id === id), note = (m) => (m?.notes || []).map((n) => html`<div class="lab-note"><b>Read with this result</b><p>${n}</p></div>`);
  const part = (n, of, bad) => (of ? html`<b class="${bad ? 'bad' : ''}">${n}</b> of ${of}` : labUnknown('no answer'));
  const glance = methods.map((m) => (m.counts?.length ? m.counts : [null]).map((c) => html`<article class="lab-card"><h3>${(m.title || m.id)}</h3><p class="lab-tag">${(LAB_TEST[c?.test || m.test] || m.kind || 'Kind of test not recorded')}</p>${c ? labRows([['Failures found', part(c.caught, c.failed, c.caught < c.failed)], ['False alarms in good prints', part(c.false_alarms, c.finished, c.false_alarms > 0)], ['Without a yes or no', c.unclear || '']]) : html`<p class="unknown">Not tested</p>`}${c?.caught ? note(m) : ''}${m.limits?.length ? html`<details><summary>Limits</summary><ul>${m.limits.map((x) => html`<li>${x}</li>`)}</ul></details>` : ''}</article>`));
  const judge = (o, a) => (a.alarm === undefined ? ['', ''] : o === 'failed' ? (a.alarm ? ['good', 'Right, it failed'] : ['bad', 'Missed the failure']) : o === 'finished' ? (a.alarm ? ['bad', 'False alarm'] : ['good', 'Right, it finished']) : ['', 'Not counted']);
  const cases = (f.cases || []).map((c) => {
    const p = prints.find((x) => x.lab?.id === c.print), top = c.layers, untested = methods.filter((m) => !(c.answers || []).some((a) => a.method === m.id));
    const track = (a) => (top && (a.layers?.length === 2 || c.seen) ? html`<svg class="lab-track" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="${a.layers?.length === 2 ? `Points at layers ${a.layers[0]} to ${a.layers[1]} of ${top}` : 'Points at no layer'}${c.seen ? `. ${c.seen_as} at layer ${c.seen}` : ''}">${a.layers?.length === 2 ? html`<rect x="${((a.layers[0] - 1) / top) * 100}" width="${Math.max(0.8, ((a.layers[1] - a.layers[0] + 1) / top) * 100)}" height="6" fill="${a.alarm ? '#e94722' : '#a9aca2'}"/>` : ''}${c.seen ? html`<rect x="${(c.seen / top) * 100 - 0.3}" width="0.6" height="6" fill="#1d201e"/>` : ''}</svg>` : '');
    return html`<section class="lab-case"><h3>${p ? html`<a href="#print/${p.id}">${p.title}</a>` : 'A print'}</h3><p class="sub">${{ failed: 'Failed', finished: 'Finished', incident: 'Usable, with a problem. Not counted' }[c.outcome] || 'Outcome not recorded'}.${top ? ` ${labMany(top, 'layer')}.` : ''}${c.seen ? ` ${c.seen_as} at layer ${c.seen}.` : ''}</p>
      <ul class="lab-list">${(c.answers || []).map((a) => { const [tone, words] = judge(c.outcome, a); return html`<li><div><b>${(name(a.method)?.title || a.method)}</b> ${labSaid(a)}${words ? html` <span class="${tone}">${words}</span>` : ''}</div><p>${labChance(a)}${a.layers?.length === 2 ? `${a.p !== undefined ? '. ' : ''}Layers ${a.layers[0]} to ${a.layers[1]}` : ''}</p>${track(a)}${c.outcome === 'failed' && a.alarm ? note(name(a.method)) : ''}</li>`; })}</ul>${untested.length ? html`<p class="sub">Not tested: ${untested.map((m) => (m.title || m.id)).join(', ')}.</p>` : ''}</section>`;
  });
  return html`<section class="block page"><div class="heading"><h1>${(f.title || 'Can software foresee a failed print?')}</h1></div>${labTabs('failures', lab)}
    <p class="lead">${labMany((f.cases || []).length, 'print')} and ${labMany(methods.length, 'method')} so far. This is far too little to trust any of them.</p>
    ${f.not_proven?.length ? html`<section class="lab-note"><b>What this does not show</b><ul>${f.not_proven.map((x) => html`<li>${x}</li>`)}</ul></section>` : ''}
    <div class="lab-grid">${glance}</div><h2 class="lab-each">Print by print</h2>
    <p class="lab-key"><span><svg class="lab-dot" viewBox="0 0 10 10"><rect width="10" height="10" fill="#e94722"/></svg>Layers with an alarm</span><span><svg class="lab-dot" viewBox="0 0 10 10"><rect width="10" height="10" fill="#a9aca2"/></svg>Weakest place, no alarm</span><span><svg class="lab-dot" viewBox="0 0 10 10"><rect x="4" width="2" height="10" fill="#1d201e"/></svg>Damage first seen, or the incident</span></p>
    <div class="lab-cases">${cases}</div>
    <p class="sub">${f.record?.length ? f.record.map((r) => `${(name(r.by)?.title || r.by)} answered before ${labMany(r.prints, 'print')} started: ${labMany(r.false_alarms, 'false alarm')} in ${labMany(r.finished, 'good print')}.`).join(' ') : 'No prediction was stored before a print started yet, so no method has a track record.'}</p></section>`;
}
