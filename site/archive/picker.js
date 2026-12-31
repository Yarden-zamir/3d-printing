import { $, esc } from './forms.js';
import {
  areaSelection,
  basicTypes,
  customMaterial,
  findLines,
  genericColors,
  matchingShades,
  pickVariant,
  stepsTo,
  supplyFor,
  materialWarning,
  supplyMessage,
  selectionFor,
} from './filaments.js';

const optionLabel = (s) => (s.color ? s.color + (/^\d{5}$/.test(s.id) ? ' · ' + s.id : '') : s.name);
export function mark(paints, width = 24) {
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
// Only choices with a swatch can recolor a preview. Keep exact stock matches first.
export function previewFilaments(index) {
  const options = [
    {
      id: 'auto',
      name: 'Original colors',
      note: 'Reset all previews',
      preview: mark(
        index.stock.map((s) => s.paints[0]),
        22,
      ),
    },
  ];
  const shades = new Set([...index.stock, ...index.choices.values()]);
  for (const item of shades) {
    if (!item.paints.length) continue;
    const { tone, line } = stepsTo(index, item);
    const code = /^\d{5}$/.test(item.id) ? item.id : '';
    options.push({
      id: item.id,
      name: item.name + ' · ' + item.color,
      note: [item.stock ? 'On hand' : '', item.brand || 'Common', code].filter(Boolean).join(' · '),
      terms: item.group,
      tone,
      type: line?.name,
      onHand: Boolean(item.stock),
      preview: mark(item.paints, 22),
    });
  }
  return options;
}
// One picker for the public catalog, a model page and the signed-in request form.
// A free-text name is entered only inside the private request form.
export function filamentPicker(root, index, { initial, page = false, request = false, change, original = 'auto' }) {
  let picked = index.choices.get(initial) || index.automatic;
  let { tone, line: type } = stepsTo(index, picked);
  const familyOf = (item) => index.lines.find((f) => f.bucket === 'bambu' && f.id === item?.family);
  let line = familyOf(picked);
  let tab = picked === index.custom ? 'custom' : 'bambu';
  let allTypes = false;
  const types = index.lines.filter((f) => f.tones);
  root.innerHTML = `<div class="pick-head"><b>${page ? 'Choose a filament' : 'Filament'}</b></div>
  <div class="pick-step"><span class="step-name">1. Color</span>
    <div class="tones" role="group" aria-label="Color">${genericColors
      .map(
        ([id, name, ...paints]) =>
          `<button type="button" data-tone="${id}">${mark(paints, 26)}<span>${esc(name)}</span></button>`,
      )
      .join('')}</div></div>
  <div class="pick-step"><span class="step-name">2. Filament type</span>
    <div class="types" role="group" aria-label="Filament type"></div></div>
  <button type="button" class="link more-options" aria-expanded="false">Exact shade or product</button>
  <div class="options-panel" hidden>
    <div class="picker-tabs" role="group" aria-label="Filament options">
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
    more.textContent = open ? 'Close exact shades' : 'Exact shade or product';
    more.setAttribute('aria-expanded', String(open));
  }
  function drawSteps() {
    for (const b of root.querySelectorAll('[data-tone]'))
      b.setAttribute('aria-pressed', String(b.dataset.tone === tone));
    const shown = types.filter((f) => allTypes || f === type || basicTypes.has(f.name));
    $('.types', root).innerHTML =
      shown
        .map((f) => {
          const note = tone && f.tones.get(tone).stock ? 'On hand' : basicTypes.get(f.name) || '';
          return `<button type="button" data-type="${f.id}" aria-pressed="${f === type}" ${tone ? '' : 'disabled'}>
            <b>${esc(f.name)}</b>${note ? `<small class="${note === 'On hand' ? 'on-hand' : ''}">${esc(note)}</small>` : ''}</button>`;
        })
        .join('') +
      `<button type="button" class="link" data-all-types aria-expanded="${allTypes}">${allTypes ? 'Fewer types' : 'More types'}</button>`;
  }
  // Until both steps are done, the model already shows the color.
  const look = () => {
    const paints = genericColors.find(([id]) => id === tone)?.slice(2);
    return paints?.length ? { ...index.custom, paints } : null;
  };
  function summary() {
    drawSteps();
    const item = current() || picked;
    const byName = picked === index.custom;
    $('.custom-line', root).hidden = !byName;
    if (customInput) customInput.required = byName;
    for (const b of root.querySelectorAll('[data-spool]'))
      b.setAttribute('aria-pressed', String(b.dataset.spool === item?.id));
    search.setCustomValidity(item ? '' : 'Choose a filament.');
    if (!item) {
      $('.chosen', root).innerHTML =
        `<div class="choice-line"><b>${tone ? 'Now choose a filament type' : byName ? 'Enter a filament name' : 'Choose a color to continue'}</b><button type="button" class="link" data-clear-filament>Reset</button></div>`;
      change(null, look());
      return;
    }
    const hint = supplyFor(item) !== 'review' ? materialWarning(item) : '';
    $('.chosen', root).innerHTML = `<div class="choice-line">${mark(item.paints, 23)}
      <b>${esc(item.label)}</b>${item.stock ? '<span class="on-hand">On hand</span>' : ''}
      ${!page && picked.id !== original ? '<button type="button" class="link" data-clear-filament>Reset</button>' : ''}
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
    ({ tone, line: type } = stepsTo(index, v));
    for (const b of results.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.line === line.id));
    paintChoices();
    summary();
  }
  function chooseStock(id) {
    picked = index.choices.get(id) || index.automatic;
    ({ tone, line: type } = stepsTo(index, picked));
    line = familyOf(picked);
    tab = 'bambu';
    search.value = '';
    expand(false);
    drawList();
    summary();
  }
  root.onclick = (event) => {
    const b = event.target.closest('button');
    if (!b || b.matches(':disabled')) return;
    const key = b.dataset;
    if (b === more) {
      expand(panel.hidden);
      if (!panel.hidden && tab !== 'custom') search.focus({ preventScroll: true });
    } else if (key.tone || key.type) {
      if (key.tone) tone = key.tone;
      else type = types.find((f) => f.id === key.type);
      picked = type?.tones.get(tone) || null;
      line = familyOf(picked);
      tab = 'bambu';
      search.value = '';
      drawList();
      summary();
      if (key.type) $('[data-type="' + key.type + '"]', root).focus({ preventScroll: true });
    } else if (key.allTypes !== undefined) {
      allTypes = !allTypes;
      drawSteps();
      $('[data-all-types]', root).focus({ preventScroll: true });
    } else if (key.spool) chooseStock(key.spool);
    else if (key.clearFilament !== undefined) chooseStock(original);
    else if (key.choice) {
      tab = key.choice;
      search.value = '';
      if (tab === 'custom') {
        picked = index.custom;
        line = tone = type = undefined;
      } else if (!picked || picked === index.custom) {
        picked = index.choices.get(original);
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
  };
  if (customInput) customInput.oninput = summary;
  search.oninvalid = (event) => {
    if (!tone) return expand(true);
    event.preventDefault();
    $('[data-type]', root).focus();
  };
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

// The same controls, product search and private custom entry serve each area.
// Keep all the summaries visible while editing, including on a narrow screen.
export function modelPicker(root, index, model, options) {
  const areas = model?.areas;
  if (!areas) return filamentPicker(root, index, options);
  root.onclick = null;
  root.innerHTML = `<div class="pick-head"><b>Filament by area</b>
    <button type="button" class="link" data-original>Original colors</button></div>`;
  const selected = selectionFor(index, model, options.initial).items;
  const looks = [...selected];
  const pickers = areas.map((area, i) => {
    const details = document.createElement('details');
    details.className = 'area-choice';
    details.innerHTML = `<summary></summary><div class="area-picker"></div>`;
    root.append(details);
    details.addEventListener('invalid', () => { details.open = true; }, true);
    return filamentPicker($('.area-picker', details), index, {
      initial: selected[i].id,
      original: area.filament,
      request: options.request,
      change(item, look) {
        selected[i] = item;
        looks[i] = item || look;
        const note = !item ? 'Finish choosing a filament' : item.stock ? 'On hand' :
          supplyFor(item) === 'review' ? 'Check before buying' : 'Supply after confirmation';
        $('summary', details).innerHTML = `${mark(looks[i]?.paints || [], 28)}
          <span class="option-copy"><b>${esc(area.name)}</b>
          <small>${item ? esc(item.label) + ' · ' : ''}${note}</small></span>`;
        options.change(areaSelection(areas, [...selected]), { items: looks });
      },
    });
  });
  $('[data-original]', root).onclick = () => {
    pickers.forEach((picker, i) => picker.chooseStock(areas[i].filament));
    for (const details of root.querySelectorAll('details')) details.open = false;
  };
  return { current: () => areaSelection(areas, pickers.map((p) => p.current())) };
}
