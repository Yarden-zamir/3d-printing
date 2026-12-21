import { $, esc } from './forms.js';
import {
  customMaterial,
  findLines,
  matchingShades,
  pickVariant,
  supplyFor,
  messages,
  supplyMessage,
} from './filaments.js';

const optionLabel = (s) => (s.color ? s.color + (/^\d{5}$/.test(s.id) ? ' · ' + s.id : '') : s.name);
function mark(paints, width = 24) {
  const n = paints.length || 1;
  return `<svg aria-hidden="true" width="${width}" height="${width}" viewBox="0 0 24 24" class="paint">${
    paints.length
      ? paints
          .map(
            (color, i) => `<rect x="${(i * 24) / n}" width="${24 / n + 0.15}" height="24" fill="${color}"/>`,
          )
          .join('')
      : '<path d="M6 12h12M12 6v12" stroke="currentColor" stroke-width="2"/>'
  }</svg>`;
}

// A small illustration of a wound spool. Color values come only from the checked catalog.
function reel(color) {
  return `<svg viewBox="0 0 104 92" width="94" height="84" aria-hidden="true" class="reel">
    <ellipse cx="53" cy="81" rx="39" ry="6" fill="#28251d" opacity=".1"/>
    <g transform="rotate(-18 52 45)">
    <ellipse cx="71" cy="46" rx="23" ry="37" fill="#20211e"/>
    <path fill="${color}" d="M29 15H69A19 31 0 0 1 69 77H29Z"/>
    ${Array.from(
      { length: 14 },
      (_, i) =>
        `<path d="M${29 + i * 3} 15a19 31 0 0 1 0 62" fill="none" stroke="#fff" stroke-width="1.1" opacity=".29"/>`,
    ).join('')}
    <path fill="#fff" opacity=".17" d="M43 23H82L87 35H44Z"/>
    <ellipse cx="33" cy="46" rx="23" ry="37" fill="#1c1f1d"/>
    <ellipse cx="29" cy="45" rx="23" ry="37" fill="#393e39"/>
    <ellipse cx="29" cy="45" rx="19" ry="32" fill="#212420"/>
    <ellipse cx="29" cy="45" rx="15" ry="26" fill="${color}"/>
    <ellipse cx="29" cy="45" rx="12" ry="21" fill="#434943"/>
    <ellipse cx="29" cy="45" rx="7" ry="13" fill="#131612"/>
    <path d="M20 31q7-14 16-3" fill="none" stroke="#f8f7f3" stroke-width="4"/>
    </g></svg>`;
}
function productLink(item) {
  return item.url && !item.stock && supplyFor(item) !== 'review'
    ? `<a class="material-link" href="${esc(item.url)}" target="_blank" rel="noreferrer">Bambu Lab product ↗</a>`
    : '';
}
function stockCard(s) {
  return `<button type="button" class="stock-card" data-spool="${s.id}" aria-label="${esc(s.label)}">
    ${reel(s.paints[0])}<span><small>${esc(s.brand)}</small><b>${esc(s.name)}</b>
    <span class="color-label">${mark(s.paints, 13)}${esc(s.color)}</span>
    <small class="stock-use">${esc(s.note)}</small></span></button>`;
}
export function shelfMarkup(index) {
  return `<div class="shelf">${index.stock.map(stockCard).join('')}</div>`;
}
// One picker for the public catalog, a model page and the signed-in request form.
// A free-text name is entered only inside the private request form.
export function filamentPicker(root, index, { initial, page = false, request = false, change }) {
  let picked = index.choices.get(initial) || index.automatic;
  let line = index.lines.find((f) => f.id === picked.family);
  let tab = picked === index.custom ? 'custom' : line?.bucket || 'common';
  root.innerHTML = `<div class="pick-head">
    <b>${page ? 'Choose a filament' : 'Filament'}</b>
    ${page ? '' : '<button type="button" class="link more-options" aria-expanded="false">All filaments</button>'}
  </div>
  ${
    page
      ? ''
      : `<div class="quick">${index.stock
          .map(
            (s) =>
              `<button type="button" data-spool="${s.id}" title="${esc(s.label)}">${mark(s.paints, 17)}${esc(s.color)} ${esc(s.group)}</button>`,
          )
          .join('')}</div>`
  }
  <div class="options-panel" ${page ? '' : 'hidden'}>
    <div class="picker-tabs" role="group" aria-label="Filament options">
      <button type="button" data-choice="common">Common</button>
      <button type="button" data-choice="bambu">Bambu Lab</button>
      <button type="button" data-choice="custom">By name</button>
    </div>
    <div class="library">
      <input class="filament-search" type="search" aria-label="Search filaments" autocomplete="off" placeholder="Search material, color or code">
      <div class="line-results" role="group" aria-label="Matching filaments"></div>
      <div class="palette"></div>
    </div>
  </div>
  <div class="custom-line" hidden>${
    request
      ? '<label>Filament name and color<input autocomplete="off" name="customFilament" maxlength="100" placeholder="Brand, material and color"></label>'
      : '<p>Enter a brand, filament name and color on your private print request.</p>'
  }</div>
  <div class="chosen" aria-live="polite"></div><p class="fit-note sub" hidden></p>`;
  const panel = $('.options-panel', root),
    more = $('.more-options', root);
  const search = $('.filament-search', root),
    results = $('.line-results', root);
  const customInput = $('[name=customFilament]', root);
  const current = () =>
    picked === index.custom && request ? customMaterial(index, customInput.value) : picked;
  function expand(open) {
    panel.hidden = !open;
    if (more) {
      more.textContent = open ? 'Close options' : 'All filaments';
      more.setAttribute('aria-expanded', String(open));
    }
  }
  function summary() {
    const item = current() || picked;
    const byName = picked === index.custom;
    $('.custom-line', root).hidden = !byName;
    if (customInput) customInput.required = byName;
    for (const b of root.querySelectorAll('[data-spool]'))
      b.setAttribute('aria-pressed', String(b.dataset.spool === item?.id));
    search.setCustomValidity(item ? '' : 'Choose a color for this filament.');
    if (!item) {
      $('.chosen', root).innerHTML =
        '<div class="choice-line"><b>Choose a color to continue</b><button type="button" class="link" data-clear-filament>Reset</button></div>';
      change(null);
      return;
    }
    const hint = item.issue && supplyFor(item) !== 'review' ? messages[item.issue] : '';
    $('.chosen', root).innerHTML = `<div class="choice-line">${mark(item.paints, 23)}
      <b>${esc(item.label)}</b>${item.stock ? '<span class="on-hand">On hand</span>' : ''}
      ${!page && picked !== index.automatic ? '<button type="button" class="link" data-clear-filament>Reset</button>' : ''}
      </div>
      <p class="supply-note ${supplyFor(item)}">${esc(supplyMessage(item))}${hint ? ' ' + esc(hint) : ''} ${productLink(item)}</p>`;
    change(item);
  }
  function paintChoices() {
    const palette = $('.palette', root);
    if (!line || picked === index.custom) {
      palette.replaceChildren();
      return;
    }
    const candidates = !picked && matchingShades(line, search.value);
    const shades = candidates?.length ? candidates : line.variants;
    palette.innerHTML = `<div class="swatch-title"><b>${esc(line.name)}</b>
      <span class="sub">${picked ? esc(optionLabel(picked)) : 'Choose a shade'}</span></div>
      <div class="swatches${picked ? '' : ' named'}" role="group" aria-label="Select a color">${shades
        .map(
          (v) =>
            `<button type="button" data-paint="${v.id}" title="${esc(optionLabel(v))}" aria-label="${esc(optionLabel(v))}" aria-pressed="${picked?.id === v.id}">${mark(v.paints, 25)}${picked ? '' : esc(optionLabel(v))}</button>`,
        )
        .join('')}</div>`;
  }
  function drawList() {
    for (const b of root.querySelectorAll('[data-choice]'))
      b.setAttribute('aria-pressed', String(b.dataset.choice === tab));
    $('.library', root).hidden = tab === 'custom';
    if (tab === 'custom') return;
    const found = findLines(index, tab, search.value);
    results.innerHTML =
      found
        .map((f) => {
          const tag =
            f.issue === 'hardware'
              ? 'Hardware'
              : f.issue === 'support'
                ? 'Support'
                : f.issue === 'legacy'
                  ? 'Legacy'
                  : f.bucket === 'bambu' && f.variants[0].paints.length
                    ? f.variants.length + (f.variants.length === 1 ? ' color' : ' colors')
                    : '';
          return `<button type="button" data-line="${f.id}" aria-pressed="${line === f}">
        <span>${esc(f.name)}</span><small>${esc(tag)}</small></button>`;
        })
        .join('') || '<p class="sub">No matches here. Try another tab or choose By name.</p>';
    results.scrollTop = 0;
    paintChoices();
  }
  function chooseFamily(f, v) {
    line = f;
    picked = v;
    for (const b of results.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.line === line.id));
    paintChoices();
    summary();
  }
  function chooseStock(id) {
    picked = index.choices.get(id) || index.automatic;
    line = index.lines.find((f) => f.id === picked.family);
    tab = line?.bucket || 'common';
    search.value = '';
    if (!page) expand(false);
    drawList();
    summary();
  }
  root.addEventListener('click', (event) => {
    const b = event.target.closest('button');
    if (!b || b.matches(':disabled')) return;
    const key = b.dataset;
    if (b === more) {
      expand(panel.hidden);
      if (!panel.hidden && tab !== 'custom') search.focus({ preventScroll: true });
    } else if (key.spool) chooseStock(key.spool);
    else if (key.clearFilament !== undefined) chooseStock('auto');
    else if (key.choice) {
      tab = key.choice;
      search.value = '';
      if (tab === 'custom') {
        picked = index.custom;
        line = undefined;
      } else if (!picked || picked === index.custom) {
        picked = index.automatic;
      }
      if (line?.bucket !== tab) line = undefined;
      drawList();
      summary();
      if (tab === 'custom') customInput?.focus();
    } else if (key.line) {
      const f = index.lines.find((x) => x.id === key.line);
      chooseFamily(f, pickVariant(f, search.value));
    } else if (key.paint) {
      chooseFamily(line, index.choices.get(key.paint));
      $('[data-paint="' + key.paint + '"]', root).focus({ preventScroll: true });
    }
  });
  if (customInput) customInput.oninput = summary;
  search.oninvalid = () => expand(true);
  search.oninput = drawList;
  search.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      $('button', results)?.click();
    }
  };
  drawList();
  summary();
  return { current, chooseStock };
}

// Estimate light from the original transparent render. Never tint photos or alter source geometry.
const previewSources = new WeakMap();
export async function previewColor(img, item) {
  if (!img) return;
  let source = previewSources.get(img);
  if (!source) {
    source = { url: img.src, version: 0 };
    previewSources.set(img, source);
  }
  const ticket = ++source.version;
  if (!item.paints.length) {
    img.src = source.url;
    return;
  }
  if (!source.light) {
    const original = new Image();
    original.src = source.url;
    await original.decode();
    if (!img.isConnected || ticket !== source.version) return;
    const canvas = document.createElement('canvas');
    const w = (canvas.width = original.naturalWidth),
      h = (canvas.height = original.naturalHeight);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(original, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, h);
    const p = pixels.data,
      light = new Float32Array(w * h);
    const distribution = new Uint32Array(256);
    let count = 0;
    for (let k = 0; k < light.length; k++) {
      const i = k * 4;
      if (!p[i + 3]) continue;
      const value = Math.round((p[i] + p[i + 1] + p[i + 2] + 2 * Math.max(p[i], p[i + 1], p[i + 2])) / 5);
      light[k] = value;
      if (p[i + 3] > 180) {
        distribution[value]++;
        count++;
      }
    }
    let mid = 0,
      n = 0;
    while (mid < 255 && (n += distribution[mid]) < count / 2) mid++;
    Object.assign(source, { light, mid, canvas, ctx, pixels });
  }
  const { canvas, ctx, pixels, light, mid } = source,
    p = pixels.data;
  const palette = item.paints.map((v) => [1, 3, 5].map((j) => parseInt(v.slice(j, j + 2), 16)));
  for (let y = 0; y < canvas.height; y++) {
    const ratio = (y / canvas.height) * (palette.length - 1);
    const a = palette[Math.floor(ratio)],
      b = palette[Math.ceil(ratio)];
    const rgb = a.map((v, c) => v + (b[c] - v) * (ratio % 1));
    for (let k = y * canvas.width; k < (y + 1) * canvas.width; k++) {
      if (!p[4 * k + 3]) continue;
      const factor = light[k] / Math.max(mid, 1);
      for (let c = 0; c < 3; c++) p[4 * k + c] = rgb[c] * factor * 0.94 + 125 * Math.max(0, factor - 1);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  img.src = canvas.toDataURL('image/webp', 0.93);
}
