// Predictions next to what happened. A test on past prints, a prediction made in time and a missing answer never look alike.
import { $, api, badge, fill, html, icon, link, when } from './ui.js';

export const pct = v => (v > 0 && v < 0.01 ? 'under 1%' : `${Math.round(v * 100)}%`);
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s), many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const layers = ([a, b]) => (a === b ? `layer ${a}` : `layers ${a} to ${b}`);
const range = r => (r?.length === 2 && r.every(x => x !== null) ? `${pct(r[0])} to ${pct(r[1])}` : null);
const TEST = {
  before: ['Before the print', 'good', 'The answer existed before the print started. Only this kind can become a track record.'],
  blind: ['Blind, after the print', 'busy', 'The print was already over, but the method did not get to see how it ended.'],
  known: ['Outcome was known', 'warn', 'The tester or the maker knew how the prints ended. That can explain a failure, but it does not show that the method foresees one.'],
  baseline: ['Baseline', 'plain', 'A simple rule to compare with. Its limits below say what its maker knew.'],
};
// How much stands behind a chance belongs next to it.
const basis = b => (b ? `from ${many(b.failed, 'failure')} in ${many(b.prints, 'print')} with the same answer` : '');
// The words come from the report. The page adds no judgement of its own.
const noteBox = n => html`<div class="fix"><b>Read with this result</b><p>${n.text}</p></div>`;
const testName = (test, kind) => TEST[test]?.[0] ?? kind ?? 'Kind of test not recorded';
const testTag = (test, kind) => html`<span class="tag ${TEST[test]?.[1] ?? 'plain'}">${testName(test, kind)}</span>`;

const tally = c => [
  c.failed ? `Warned about ${c.caught} of ${many(c.failed, 'failed print')}.` : 'No answer on a failed print.', c.finished ? `${many(c.false_alarms, 'false alarm')} in ${many(c.finished, 'good print')}.` : '',
  c.other ? `${many(c.other, 'incident')} not counted.` : '', c.unclear ? `${many(c.unclear, 'print')} without a yes or no.` : '',
].filter(Boolean).join(' ');

function verdict(outcome, alarm) {
  if (alarm === null) return ['No yes or no', 'plain', 'The report gives no alarm and no all-clear.'];
  const words = alarm ? 'Alarm' : 'No alarm';
  if (outcome === 'failed') return alarm ? [words, 'good', 'Right: the print failed.'] : [words, 'bad', 'Missed: the print failed.'];
  if (outcome === 'finished') return alarm ? [words, 'bad', 'False alarm: the print finished.'] : [words, 'good', 'Right: the print finished.'];
  return [words, 'plain', 'Not counted: neither a failure nor a clean finish.'];
}
// One print is one scale, from its first layer to its last. Each method draws on it, and the damage crosses all of them.
function track(row, cell, name) {
  const top = Math.max(row.layers ?? 0, row.seen ?? 0, ...Object.values(row.cells).map(c => c?.layers?.[1] ?? 0)); if (!top || !row.layers) return '';
  const at = n => `${(Math.min(1, Math.max(0, n / top)) * 100).toFixed(2)}%`, f = cell.layers;
  return html`<div class="height" role="img" aria-label="${name}: ${f ? `points at ${layers(f)} of ${row.layers}` : 'points at no layer'}${row.seen ? `. ${row.seen_as} at layer ${row.seen}` : ''}">${f ? html`<i class="${cell.alarm === false ? 'weak' : ''}" style="left:${at(f[0] - 1)};width:${at(f[1] - f[0] + 1)}"></i>` : ''}${row.seen ? html`<u style="left:${at(row.seen - 0.5)}"></u>` : ''}</div>`;
}
function where(row, c) {
  if (!c.layers) return '';
  const gap = row.seen === null || c.alarm === false ? null : row.seen - c.layers[0], point = row.seen_as === 'Incident' ? 'the incident' : 'the first seen damage';
  return html`<p class="sub">${cap(c.place ?? layers(c.layers))}${gap === null ? '' : gap > 0 ? `. Starts ${many(gap, 'layer')} below ${point}` : gap < 0 ? `. Starts ${many(-gap, 'layer')} above ${point}, so too late` : `. Starts at ${point}`}</p>`;
}
function answer(row, m) {
  const c = row.cells[m.id];
  if (!c) return html`<div role="cell" class="none"><b class="who">${m.title}</b><p class="unknown">Not tested</p></div>`;
  const [words, tone, why] = verdict(row.outcome, c.alarm), notes = row.outcome === 'failed' && c.alarm ? m.notes : [];
  return html`<div role="cell"><b class="who">${m.title}</b><p><span class="tag ${c.alarm ? 'warn' : 'plain'}">${words}</span>${c.test !== m.test ? testTag(c.test) : ''}</p><p class="why ${tone}">${why}</p>${notes.map(noteBox)}
    <p class="chance">${c.p === null ? html`<span class="unknown">No chance given</span>` : html`<b>${pct(c.p)}</b> chance to fail${range(c.range) ? html` <small>(${range(c.range)})</small>` : ''}`}${c.basis ? html`<span class="basis">${basis(c.basis)}</span>` : ''}</p>${c.score === null ? '' : html`<p class="sub">Model score ${c.score}. It ranks files and is not a chance.</p>`}
    ${track(row, c, m.title)}${where(row, c)}${c.first ? html`<p class="sub">${c.alarm === false && c.layers ? 'Weakest point: ' : ''}${c.alarm === false && c.layers ? c.first : cap(c.first)}</p>` : ''}${c.place && !c.layers ? html`<p class="sub">${cap(c.place)}</p>` : ''}
    ${c.facts.length ? html`<dl>${c.facts.map(([k, v]) => html`<div><dt>${cap(k)}</dt><dd>${v}</dd></div>`)}</dl>` : ''}</div>`;
}
const grid = (methods, rows, head) => html`<div class="foresee" role="table" aria-label="Prints and methods" tabindex="0" style="--n:${methods.length}">${head}${rows}</div>`;

export async function open(main) {
  let b = (await api('benchmark')).benchmark; const hidden = new Set(innerWidth < 761 ? b?.methods.slice(3).map(m => m.id) : []);
  const paint = () => {
    if (!b) return fill(main, html`<div class="wrap page"><a class="back" href="#carl">← Carl</a><h1>Can software foresee a failed print?</h1><div class="empty"><h3>No test is stored yet</h3><p>It appears here when an agent attaches a <code>print-benchmark/1</code> report to <code>printer/carl</code>.</p></div></div>`);
    const o = b.outcomes, shown = b.methods.filter(m => !hidden.has(m.id)), kinds = [...new Map(b.methods.flatMap(m => (m.counts.length ? m.counts.map(c => c.test) : [m.test])).map(t => [t, 1])).keys()].filter(t => TEST[t]);
    const head = html`<div role="row" class="top-row"><span role="columnheader">Print</span>${shown.map(m => html`<div role="columnheader"><h2>${m.title}</h2><p>${testTag(m.test, m.kind)}</p></div>`)}</div>`;
    const part = (n, of, tone) => (of ? html`<b class="${tone}">${n}</b> of ${of}` : html`<span class="unknown">no answer</span>`);
    const glance = html`<div class="glance" role="table" aria-label="Methods at a glance"><div role="row" class="top-row">${['Method', 'Failures found', 'False alarms in good prints', 'Not counted'].map(x => html`<span role="columnheader">${x}</span>`)}</div>${b.methods.flatMap(m => (m.counts.length ? m.counts : [null]).map(c => html`<div role="row"><div role="rowheader"><b>${m.title}</b> ${testTag(c ? c.test : m.test, c && c.test !== m.test ? null : m.kind)}</div>${c ? html`<div role="cell" data-name="Failures found">${part(c.caught, c.failed, c.caught < c.failed ? 'bad' : '')}</div><div role="cell" data-name="False alarms">${part(c.false_alarms, c.finished, c.false_alarms ? 'bad' : '')}</div>` : html`<div role="cell" data-name="Failures found" class="unknown">not tested</div><div role="cell" data-name="False alarms" class="unknown">not tested</div>`}<div role="cell" class="sub">${[c?.other && many(c.other, 'incident'), c?.unclear && `${c.unclear} without a yes or no`, m.untested && `${m.untested} not tested`].filter(Boolean).join(', ')}</div>${c?.caught ? m.notes.map(n => noteBox(n)) : ''}</div>`))}</div>`;
    const rows = b.cases.map(c => html`<div role="row"><div role="rowheader"><h3>${c.job ? html`<a href="${link('job', c.job)}">${c.title}</a>` : c.title}</h3><p>${c.outcome ? badge(c.outcome) : html`<span class="unknown">Outcome not recorded</span>`}</p>${c.what ? html`<p>${c.what}</p>` : ''}
      <p class="sub">${c.layers ? `${many(c.layers, 'layer')}. ` : 'Number of layers not recorded. '}${c.seen ? html`<span class="seen">${c.seen_as} at layer ${c.seen}</span>` : c.outcome === 'finished' ? '' : 'The layer of the damage is not recorded.'}</p>${c.changed ? html`<p class="note warn">The stored file is no longer the tested one.</p>` : ''}
      ${c.more.length ? html`<details><summary>What is known</summary>${c.more.map(([k, v]) => html`<p><b>${cap(k)}:</b> ${Array.isArray(v) ? v.join('; ') : v}</p>`)}</details>` : ''}${c.slice ? html`<p><a class="link" href="${link('paths', c.slice)}">See the toolpath</a></p>` : ''}</div>${shown.map(m => answer(c, m))}</div>`);
    fill(main, html`<div class="wrap page"><a class="back" href="#carl">← Carl</a><h1>${b.title}</h1>
      <p class="lead">${many(b.cases.length, 'print')} so far: ${[o.failed && `${o.failed} failed`, o.finished && `${o.finished} finished`, o.other && `${o.other} had an incident or no clear outcome`].filter(Boolean).join(', ')}. ${many(b.methods.length, 'method')} compared.</p>
      ${b.not_proven.length ? html`<section class="note limits"><b>What this does not show</b><ul>${b.not_proven.map(x => html`<li>${x}</li>`)}</ul></section>` : ''}
      ${b.methods.length ? glance : ''}
      <h2 class="each">Print by print</h2>${b.methods.length > 1 ? html`<div class="pills" role="group" aria-label="Methods to show">${b.methods.map(m => html`<button data-m="${m.id}" aria-pressed="${!hidden.has(m.id)}">${m.title}</button>`)}</div>` : ''}
      <p class="key-line"><span class="height"><i></i></span> layers with an alarm <span class="height"><i class="weak"></i></span> weakest point, no alarm <span class="height"><u></u></span> damage first seen, or the incident. Every bar runs from the first layer to the last.</p>
      ${!b.cases.length || !b.methods.length ? html`<p class="unknown">The report holds no print or no method.</p>` : shown.length ? grid(shown, rows, head) : html`<p class="unknown">Choose a method above.</p>`}
      ${kinds.length ? html`<section class="block"><h2>How fair was the test?</h2><ul class="rows kinds">${kinds.map(t => html`<li>${testTag(t)}<span>${TEST[t][2]}</span></li>`)}</ul><p class="sub">The track record on <a href="#carl">Carl’s page</a> counts only predictions that were stored before a print started.</p></section>` : ''}
      <section class="block"><h2>The methods and their limits</h2><div class="methods">${b.methods.map(m => html`<article class="card"><h3>${m.title}</h3><p>${testTag(m.test, m.kind)}</p>${m.kind ? html`<p class="sub">In the report: ${m.kind}</p>` : ''}${m.evidence ? html`<p><b>Evidence:</b> ${m.evidence}</p>` : ''}${m.summary.length ? html`<ul>${m.summary.map(x => html`<li>${x}</li>`)}</ul>` : ''}${m.limits.length ? html`<p><b>Limits</b></p><ul>${m.limits.map(x => html`<li>${x}</li>`)}</ul>` : m.summary.length ? '' : html`<p class="unknown">No limits are written down.</p>`}${m.notes.map(n => noteBox(n))}${m.commit ? html`<p class="mono">Fixed at commit ${m.commit.slice(0, 10)}</p>` : ''}</article>`)}</div></section>
      <p class="sub">Report of ${when(b.at, true)}.</p></div>`);
  };
  paint();
  main.onclick = e => { const t = e.target.closest('[data-m]'); if (!t) return; const id = t.dataset.m; if (!hidden.delete(id)) hidden.add(id); const left = $('.foresee', main)?.scrollLeft ?? 0; paint(); if ($('.foresee', main)) $('.foresee', main).scrollLeft = left; [...main.querySelectorAll('[data-m]')].find(x => x.dataset.m === id)?.focus({ preventScroll: true }); };
  return { close: () => (main.onclick = null), changed: async () => { b = (await api('benchmark')).benchmark; paint(); } };
}

const said = p => (p.alarm === true ? 'warns' : p.alarm === false ? 'sees no serious risk' : 'gives no clear answer');
// Advice before a print, always with the false alarms of the same predictor beside it. It has no button on purpose.
export function advise(p) {
  if (!p) return html`<p class="sub unknown">No prediction is stored for this file.</p>`;
  const s = p.standing, b = s?.before, name = s?.title ?? p.by ?? 'An unnamed predictor';
  const alarms = c => html`<b>${many(c.false_alarms, 'false alarm')}</b> in ${many(c.finished, 'good print')}${c.failed ? `; it warned about ${c.caught} of ${many(c.failed, 'failed print')}` : '; no failed print yet'}`;
  return html`<div class="advice ${p.alarm ? 'alarm' : ''}"><div><p class="kicker">Advice, a prediction</p><p><b>${name} ${said(p)}.</b> ${p.p === null ? 'It gives no chance.' : `${pct(p.p)} chance that the print fails${range(p.range) ? ` (${range(p.range)})` : ''}${p.basis ? `, ${basis(p.basis)}` : ''}.`}</p>${p.why.map(x => html`<p class="sub">${cap(x)}</p>`)}${p.look.length ? html`<p class="sub"><b>Worth a look:</b> ${p.look.join('; ')}</p>` : ''}${p.top?.what ? html`<p class="sub">${p.alarm === false ? 'Weakest point: ' : 'Mainly: '}${p.top.on && p.top.on !== 'part' ? `${p.top.on} ` : ''}${p.top.what}${p.top.first !== null && p.top.last !== null ? `, ${layers([p.top.first, p.top.last])}` : ''}</p>` : ''}</div>
    <div><p class="kicker">Its false alarms so far</p>${s?.tests.map(c => html`<p>${alarms(c)}. <small>${testName(c.test)}${c.test === 'known' ? ', so this proves little' : ''}.</small></p>`)}${s?.tests.some(c => c.caught) ? s.notes.map(n => noteBox(n)) : ''}${b ? html`<p>${alarms(b)}. <small>Predicted before the start.</small></p>` : html`<p class="sub">${s?.tests.length ? 'No track record yet: no print was predicted before its start.' : 'Not checked against any real print, so it has no track record yet.'}</p>`}</div>
    <p class="sub foot">It neither blocks nor approves this print.</p></div>`;
}
// topple beside the prediction. A quiet answer looks as neutral as a missing one, so it can never pass for a passed check.
const UNIT = { sway: ' mm', tip: '°', air: ' mm', tall: ' times its base' };
const found = f => html`<li><b>${cap(f.check)}${f.body ? ` of ${f.body}` : ''}: ${+f.value.toFixed(2)}${UNIT[f.check] ?? ''}</b> (limit ${+f.limit.toFixed(2)})${f.layer ? `, from layer ${f.layer}` : ''}. ${cap(f.say)}.</li>`;
export function stability(t) {
  if (!t) return '';
  const warned = t.answer === 'warn', id = t.version?.commit?.slice(0, 7) ?? (t.version ? `file ${t.version.sha256.slice(0, 7)}` : null);
  return html`<div class="advice topple ${warned ? 'alarm' : ''}"><div><p class="kicker">Advice from topple${id ? `, ${id}` : ''}</p><p><b>${warned ? `Look at ${many(t.findings.length, 'place')} that may sway, tip or start over air.` : t.answer === 'quiet' ? 'Nothing is over its limits. That is not a pass.' : 'Unknown.'}</b> ${t.reason ?? ''}</p>${warned ? html`<ul>${t.findings.slice(0, 4).map(found)}</ul>${t.findings.length > 4 ? html`<details><summary>${t.findings.length - 4} more</summary><ul>${t.findings.slice(4).map(found)}</ul></details>` : ''}` : ''}</div>
    <div><p class="sub">Its limits were set after the one known failure, and it missed the layer shift of the left stand. Judge a tall part alone too.</p><details><summary>How far to trust it</summary><ul>${t.read_with.map(x => html`<li>${x}</li>`)}</ul></details></div><p class="sub foot">It neither blocks nor approves this print.</p></div>`;
}
const line = p => html`<li><b>${p.by ?? 'Unnamed predictor'}</b><span>${cap(said(p))}${p.p === null ? '' : `, ${pct(p.p)} chance to fail${range(p.range) ? ` (${range(p.range)})` : ''}${p.basis ? `, ${basis(p.basis)}` : ''}`}</span><small>${when(p.at, true)}${p.blind ? ` · ${p.blind}` : ''}</small></li>`;
export function ofJob(f) {
  if (!f || (!f.planned && !f.predictions.length && !f.test)) return '';
  if (f.planned) return html`<section class="block"><h2>Before you print</h2>${advise(f.predictions[0])}${stability(f.stability)}${f.predictions.length > 1 ? html`<details><summary>Older answers (${f.predictions.length - 1})</summary>${f.predictions.slice(1).map(advise)}</details>` : ''}</section>`;
  const of = t => f.predictions.filter(p => p.timing === t), [before, after, unknown] = ['before', 'after', 'unknown'].map(of);
  return html`<section class="block predicted"><h2>What was predicted</h2><div class="two"><div class="in-time"><h3>Before the print</h3>${before.length ? html`<ul class="rows">${before.map(line)}</ul>` : html`<p class="unknown">Nothing was predicted before the start.</p>`}</div>
    <div class="too-late"><h3>After the print</h3>${after.length ? html`<p class="sub">Does not count as a track record.</p><ul class="rows">${after.map(line)}</ul>` : html`<p class="unknown">No later prediction is stored.</p>`}</div></div>
    ${unknown.length ? html`<h3>Time unclear</h3><p class="sub">The start is not known to the minute, or the time of the prediction could have been changed. These do not count.</p><ul class="rows">${unknown.map(line)}</ul>` : ''}
    ${f.test ? html`<h3 class="in-test">In the test “${f.test.title}”</h3>${grid(f.test.methods, html`<div role="row" class="alone">${f.test.methods.map(m => answer(f.test.row, m))}</div>`, '')}<p><a class="btn alt" href="#benchmark">Compare with the other prints</a></p>` : ''}</section>`;
}
// On Carl's page: the track record by predictor, and apart from it whatever came too late.
export function onCarl(r, bench) {
  const early = r.rows.filter(x => x.before), late = r.rows.filter(x => !x.before), row = x => html`<li><a href="${link('job', x.job)}">${x.title}</a><span>${x.by ?? 'Unnamed'} ${said(x)}${x.p === null ? '' : `, ${pct(x.p)} chance to fail${range(x.range) ? ` (${range(x.range)})` : ''}`}${x.failed && x.alarm ? (bench?.notes[x.by] ?? []).map(noteBox) : ''}</span>${badge(x.outcome)}<small>${x.before ? `predicted ${when(x.at)}` : x.timing === 'after' ? 'made after the print' : 'time not certain'}</small></li>`;
  return html`<section class="block"><h2>Track record of the predictions</h2><p class="sub">Only predictions stored before the start of a print.</p>${early.length ? html`${r.by.map(b => html`<p><b>${b.by ?? 'Unnamed predictor'}:</b> ${tally(b)}${b.with_chance ? ` Its chances add up to ${b.expected.toFixed(1)} failures in ${many(b.with_chance, 'print')}; ${b.happened} failed.` : ''}</p>`)}<ul class="rows wide">${early.map(row)}</ul>` : html`<p>No print was predicted before it started, so there is no track record yet.</p>`}
    ${bench ? html`<a class="card bench-link" href="#benchmark"><b>${bench.title} ${icon('arrow', 16)}</b><span>A test on ${many(Object.values(bench.outcomes).reduce((a, n) => a + n, 0), 'past print')}, ${bench.outcomes.failed} of them failed</span></a>` : ''}
    ${late.length ? html`<div class="too-late"><h3>Predicted too late to count</h3><p class="sub">Made after the print, or the order is not certain. These are checks of the method, not a track record.</p><ul class="rows wide">${late.map(row)}</ul></div>` : ''}</section>`;
}
