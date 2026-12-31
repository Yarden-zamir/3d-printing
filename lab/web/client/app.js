import { $, $$, api, fill, html, link } from './ui.js';
import * as now from './now.js';
import * as prints from './prints.js';
import * as designs from './designs.js';
import * as pub from './public.js';
import * as evals from './evals.js';
import * as plans from './plans.js';
import * as library from './library.js';
import * as carl from './carl.js';
import * as benchmark from './foresight.js';

const lazy = name => ({ open: async (...a) => (await import('./bench/index.js'))[name](...a) });
const PAGES = {
  now: now, prints: { open: prints.list }, job: { open: prints.one }, compare: { open: prints.compare },
  designs: { open: designs.list }, design: { open: designs.one }, evaluations: { open: evals.list }, evaluation: { open: evals.one }, public: { open: pub.open }, plans, library, carl, benchmark,
  bench: lazy('bench'), paths: lazy('paths'),
};
const NAV = [['now', 'Now'], ['carl', 'Carl'], ['prints', 'Prints'], ['designs', 'Designs'], ['library', 'Library'], ['evaluations', 'Evaluations'], ['public', 'Public']];
const UNDER = { job: 'prints', compare: 'prints', design: 'designs', bench: 'designs', paths: 'designs', plans: 'designs', evaluation: 'evaluations', benchmark: 'carl' };
let current = null, turn = 0;
export const live = { state: null, listeners: new Set() };

async function route() {
  const [name = 'now', ...rest] = location.hash.slice(1).split('/').map(decodeURIComponent), page = PAGES[name] ? name : 'now', main = $('#content'), mine = ++turn;
  if (location.hash === '#content') return main.focus();
  current?.close?.(); current = null;
  document.body.className = `on-${page}`;
  fill($('nav'), NAV.map(([id, text]) => html`<a href="#${id}" ${(UNDER[page] ?? page) === id ? html`aria-current="page"` : ''}>${text}</a>`));
  $('nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  fill(main, html`<div class="wrap"><p class="loading">Opening…</p></div>`);
  try {
    const opened = await PAGES[page].open(main, rest, { live, still: () => mine === turn });
    if (mine !== turn) return opened?.close?.();
    current = opened;
    document.title = `${$('h1', main)?.textContent ?? 'Print Lab'} · Print Lab`;
  } catch (e) {
    if (mine !== turn) return;
    console.error(e);
    fill(main, html`<div class="wrap page"><h1>This page did not open</h1><p class="lead">${e.message}</p><p><a class="btn" href="${link('designs')}">See the designs</a></p></div>`);
  }
  scrollTo(0, 0);
}
function told(state) {
  live.state = state;
  $('#fake').hidden = !state.simulated;
  const words = { live: state.state === 'printing' ? `Printing ${state.percent ?? '?'}%` : state.state === 'paused' ? 'Paused' : 'Connected', stale: 'Old report', disconnected: 'Printer not reachable', never: 'No printer link' };
  const el = $('#link'); el.textContent = words[state.link] ?? ''; el.className = state.link === 'live' && state.state === 'paused' ? 'warn' : state.link;
  for (const l of live.listeners) l(state);
}
function listen() {
  const s = new EventSource('/api/stream');
  s.addEventListener('live', e => told(JSON.parse(e.data)));
  s.addEventListener('store', () => current?.changed?.());
  s.onerror = () => { told({ link: 'never', gone: true, reason: 'The Print Lab program on the PC does not answer.' }); $('#link').textContent = 'Print Lab stopped'; };
}
addEventListener('hashchange', route);
route(); listen();
api('now').then(n => live.state ?? told(n.live)).catch(() => {});
