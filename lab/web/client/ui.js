// Small helpers for every page. `html` escapes each value; only `raw` and nested `html` pass through.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const show = v => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(show).join('') : v === null || v === undefined || v === false ? '' : esc(v));
export const html = (parts, ...values) => new Safe(parts.reduce((s, p, i) => s + show(values[i - 1]) + p));
export const raw = s => new Safe(s);
export const fill = (el, content) => { el.innerHTML = show(content); return el; };
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export async function api(name, params) {
  const r = await fetch(`/api/${name}${params ? '?' + new URLSearchParams(params) : ''}`);
  const body = await r.json().catch(() => ({ error: 'The answer could not be read.' }));
  if (!r.ok) throw Error(body.error);
  return body;
}
export const mark = body => post('mark', body);
export async function post(name, body) {
  const r = await fetch(`/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), out = await r.json();
  if (!r.ok) throw Error(out.error);
  return out;
}
let timer;
export function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 4200); }

const ICONS = {
  star: '<path d="m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2l-5.6 3.1 1.2-6.3L3 9.6l6.3-.8z"/>', check: '<path d="m4 12.5 5 5L20 6.5"/>', x: '<path d="M5 5l14 14M19 5 5 19"/>', eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  off: '<path d="M4 4l16 16M9.5 5.4A10 10 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-3.2 4M6 7.500C3.4 9.3 2 12 2 12s3.6 7 10 7a10 10 0 0 0 4-.8"/>', solo: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>', ghost: '<path d="M12 3 4 7.500v9L12 21l8-4.500v-9z" stroke-dasharray="3 3"/>',
  turn: '<path d="M4 12a8 8 0 0 1 14-5.300M20 12a8 8 0 0 1-14 5.3"/><path d="M18 2.500v4.500h-4.500M6 21.500V17h4.5"/>', ruler: '<path d="m3 16 13-13 5 5L8 21z"/><path d="m7 12 2 2m1-5 2 2m1-5 2 2"/>', hand: '<path d="M12 3v18M3 12h18M12 3 9.5 5.500M12 3l2.5 2.500M12 21l-2.5-2.500M12 21l2.5-2.500M3 12l2.5-2.500M3 12l2.5 2.500M21 12l-2.5-2.500M21 12l-2.5 2.5"/>',
  note: '<path d="M21 11.500a8.8 8.8 0 0 1-9 8.500c-1.4 0-2.8-.3-4-.9L3 21l1.5-5A8.3 8.3 0 0 1 3 11.500a9 8.5 0 0 1 18 0Z"/>', fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', play: '<path d="M7 4.500v15l12-7.500z"/>', pause: '<path d="M8 5v14M16 5v14"/>', cube: '<path d="M12 3 4 7.500v9L12 21l8-4.500v-9zM4 7.500l8 4.5 8-4.500M12 12v9"/>',
  warn: '<path d="M12 4 2.5 20h19zM12 10v4.500M12 17.200v.1"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', full: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', key: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.1M12 10h.1M17 10h.1M8 14h8"/>',
};
export const icon = (name, size = 18) => raw(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`);

export const time = s => { if (s === null || s === undefined) return null; const m = Math.round(Math.abs(s) / 60), h = Math.floor(m / 60); return `${s < 0 ? '−' : ''}${h ? `${h} h ` : ''}${m % 60 || !h ? `${m % 60} min` : ''}`.trim(); };
export const grams = g => (g === null || g === undefined ? null : `${g >= 100 ? Math.round(g) : g >= 10 ? g.toFixed(1) : +g.toFixed(2)} g`);
export const when = (at, long = false) => {
  if (!at) return null;
  if (/^\d{4}-\d\d-\d\d$/.test(at)) return new Date(at + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(long ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...(long ? { year: 'numeric' } : {}) });
};
export const ago = s => (s < 60 ? `${s} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`);
export const mm = v => `${v < 1 ? v.toFixed(3) : v < 100 ? v.toFixed(2) : v.toFixed(1)} mm`;

// One value with its source. An unknown value says so, and an estimate always carries "about".
export function value(text, source, { unknown = 'not recorded' } = {}) {
  const none = text === null || text === undefined || text === '', guess = !none && /estimate|flush lengths/i.test(source ?? '');
  return html`<button type="button" class="val${none ? ' none' : ''}${guess ? ' guess' : ''}" data-source="${source ?? 'The source is not recorded.'}">${none ? unknown : guess ? html`<i title="estimate">≈</i> ${text}` : text}</button>`;
}
export const swatch = hex => html`<i class="swatch${hex ? '' : ' empty'}" ${hex ? raw(`style="background:${/^#[0-9a-f]{6}/i.exec(hex)?.[0] ?? '#ccc'}"`) : ''}></i>`;
export const STATUS = { planned: ['Planned', 'plain'], preparing: ['Preparing', 'busy'], printing: ['Printing', 'busy'], paused: ['Paused', 'warn'], finished: ['Finished', 'good'], failed: ['Failed', 'bad'], incident: ['Incident', 'warn'], cancelled: ['Cancelled', 'plain'], unknown: ['Unknown', 'plain'], draft: ['Draft', 'plain'], candidate: ['Candidate', 'plain'], chosen: ['Chosen', 'good'], rejected: ['Rejected', 'bad'], superseded: ['Replaced', 'plain'], pass: ['Pass', 'good'], warn: ['Look', 'warn'], fail: ['Fail', 'bad'] };
export const badge = s => html`<span class="tag ${STATUS[s]?.[1] ?? 'plain'}">${STATUS[s]?.[0] ?? s}</span>`;
export const file = (f, more = '') => `/file/${f.id}?v=${f.sha.slice(0, 8)}${more}`;
export const link = (page, ...ids) => `#${page}/${ids.map(encodeURIComponent).join('/')}`;
export const picture = (f, alt) => (f ? html`<img src="${file(f)}" alt="${alt}" loading="lazy" decoding="async" />` : null);

document.addEventListener('click', e => {
  const v = e.target.closest?.('.val');
  $$('.val.open').forEach(o => o !== v && o.classList.remove('open'));
  if (v) v.classList.toggle('open');
});
