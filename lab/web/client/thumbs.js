// Versions without a render get a small picture drawn from their real meshes, once, and kept by the browser.
import { $$, api, fill, html } from './ui.js';

const KEEP = 'thumbs-2';
export function thumbs(root) {
  let stopped = false, stage = null;
  const boxes = $$('[data-thumb]', root), queue = [];
  const look = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) { look.unobserve(e.target); queue.push(e.target); run(); } }, { rootMargin: '300px' });
  boxes.forEach(b => look.observe(b));
  let running = false;
  async function run() {
    if (running) return; running = true;
    while (queue.length && !stopped) { const el = queue.shift(); try { show(el, await draw(el.dataset.thumb)); } catch { if (!stopped) fill(el, html`<span class="no-image">no picture</span>`); } }
    running = false; stage?.close(); stage = null;
  }
  function show(el, blob) { if (stopped || !blob) return; const img = new Image(); img.alt = ''; img.src = URL.createObjectURL(blob); img.onload = () => URL.revokeObjectURL(img.src); el.replaceChildren(img); }
  async function draw(id) {
    const v = await api('version', { id }), key = '/thumb/' + v.assembly.parts.map(p => p.mesh?.sha.slice(0, 10) + p.transform.map(n => n.toFixed(2)).join()).join('|').split('').reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36) + '-' + encodeURIComponent(id);
    const box = globalThis.caches ? await caches.open(KEEP) : null, old = await box?.match(key);
    if (old) return old.blob();
    const { snapshot } = await import('./bench/index.js');
    const blob = await snapshot(v); if (blob) await box?.put(key, new Response(blob));
    return blob;
  }
  return () => { stopped = true; look.disconnect(); };
}
