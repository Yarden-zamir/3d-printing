import { isDrawing, result, statusFor, fullDate, elapsed, matches, topicsFor, physicalSize } from './core.js';
import { session, $, esc, stamp, wireForm, removeButton, notice, sameWriter } from './forms.js';
import { archive, comments } from './origins.js';
import { indexFilaments, filamentFields, materialWarning, selectionFor } from './filaments.js';
import { filamentPicker, modelPicker, shelfMarkup, previewFilaments } from './picker.js';
import { bindSpins, modelInspector, shapeBytes, spinColor } from './orbit.js';
import { choiceMarkup, setupChoice, closeChoices } from './choices.js';
import { parseModelLink, renderModelLink } from './request-input.js';
import { attachFiles, attachmentMarkup, attachedList } from './files.js';
import { labLoad, labNow, labPictures, labMerge, labGone, labDate, labNowStrip, labTabs, labDetails, labCompare, labWaste, labFailures } from './lab.js';

const offline = location.protocol === 'file:';

const shapes = {
  check: '<path d="m5 12 4.4 4.4L19 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  link: '<path d="M6 18 18 6m-10 0h10v10"/>',
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  film: '<path stroke="none" fill="currentColor" d="M6 4a1 1 0 0 1 1.6-.83l12.2 8a1 1 0 0 1 0 1.66l-12.2 8A1 1 0 0 1 6 20z"/>',
  find: '<circle cx="10.5" cy="10.5" r="6.7"/><path d="m16 16 5 5"/>',
  chat: '<path d="M21 11.5a8.8 8.8 0 0 1-9 8.5c-1.4 0-2.8-.3-4-.9L3 21l1.5-5A8.3 8.3 0 0 1 3 11.5a9 8.5 0 0 1 18 0Z"/><path d="M8 10h8M8 14h5"/>',
  reel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3h9M12 21h9"/>',
  box: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7 5l9 5"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  expand: '<path d="M5 10V5h5m4 0h5v5M5 14v5h5m4 0h5v-5"/>',
  filter:
    '<path d="M3 7h8m4 0h6M3 17h3m5 0h10"/><circle cx="13" cy="7" r="2"/><circle cx="8.5" cy="17" r="2"/>',
};
const icon = (name, n = 18) =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${name === 'check' || name === 'x' ? 3 : 1.9}">${shapes[name]}</svg>`;
const main = $('main'),
  drawer = $('#discussion'),
  light = $('#lightbox');
let catalog, prints, models, cards, sources, byId, topics, requestChoices, materials;
let activeViewer;
// Back to the catalog keeps a design's own choices until the next global preview.
const areaLooks = new Map();
// Facts from the workshop PC, and the owner's part of the pages once a controller is signed in.
let lab = { rows: [], foresight: null };
let now = null;
let desk = null;
let active = 'home',
  label = 'Overview',
  revision = 0,
  movie = null,
  catalogPaint = 'auto',
  filterState = { query: '', device: '', state: '', series: '' };
const title = (text) => {
  label = text;
  document.title = text + ' · Print Lab';
};
const names = { printed: 'Printed', failed: 'Failed', unprinted: 'Unprinted' };
function badge(state, small = false) {
  const symbol = state === 'unprinted' ? '' : icon(state === 'printed' ? 'check' : 'x', small ? 14 : 15);
  if (small && state === 'unprinted') return '';
  return `<span class="badge ${state} ${small ? 'compact' : ''}" aria-label="${names[state]}" title="${names[state]}">${symbol ? '<span>' + symbol + '</span>' : ''}${small ? '' : names[state]}</span>`;
}
const printResult = (p) =>
  new Set(Object.values(p.outcomes)).size > 1
    ? '<span class="badge">Mixed plate</span>'
    : badge(result(Object.values(p.outcomes)));
const discussion = (topic = active, caption = 'Comments') =>
  !topics.includes(topic) ? '' : `<button class="btn alt comments" data-topic="${topic}">${icon('chat')}${caption}</button>`;
const permalink = '<button class="text-link" data-copy>Copy link</button>';
const findPrint = (id) => prints.find((p) => p.id === id);
const back = (url, copy) => `<a href="#${url}" class="back">${icon('back', 17)}${copy}</a>`;
function art(m, loading = 'lazy') {
  if (!m) return '<span class="no-image">No image yet</span>';
  return `<img src="/${m.image}" alt="${esc(m.name)} · ${esc(m.variant)} render" loading="${loading}" decoding="async">`;
}
function interactiveArt(m) {
  return `<span class="model-pose${sources[m.source].standalone ? ' upright' : ''}" data-tone="${m.tone}" role="img" aria-label="${esc(m.name)} · ${esc(m.variant)} render"></span>`;
}
function licenseLabel(source) {
  return source.license.replace('MakerWorld Standard Digital File License', 'MakerWorld Standard');
}
function previewCredits(m) {
  const source = sources[m.source];
  return `<details class="preview-credits"><summary>${esc(licenseLabel(source))} · ${esc(source.by)}</summary>
    ${credits(source, 'Design & license')}
    <p>This preview uses simplified geometry for display. Use the original files for printing. ${source.url ? 'The source license applies to the original design.' : 'Ask Yarden before reusing this model.'}</p>
    </details>`;
}
function originalLink(source) {
  const label = source.standalone ? 'Original model' : 'Base model';
  return `<a class="text-link original" href="${esc(source.url)}" target="_blank" rel="noreferrer" aria-label="${label} · ${esc(source.title)}">${label} ${icon('link', 15)}</a>`;
}
function linkedPicture(m) {
  return m.image
    ? `<img src="/${m.image}" alt="${esc(m.drawingAlt || m.name + ' ' + (m.makerPhoto ? 'photo by ' + sources[m.id].by : m.illustrated ? 'illustration' : 'print'))}" loading="lazy" decoding="async">`
    : icon('box', 30);
}
function pictureLabel(m) {
  const label = m.makerPhoto ? 'Photo by ' + sources[m.id].by : m.illustrated ? 'Illustration' : m.image ? 'Our print' : '';
  return label && `<span class="picture-label">${esc(label)}</span>`;
}
function linkedCard(m) {
  const source = sources[m.id];
  return `<article class="model published-card">
    <a class="record-link" href="#print/${m.printId}" aria-label="View print · ${esc(m.name)}">
      <div class="art">${linkedPicture(m)}${pictureLabel(m)}</div>
      <div class="caption"><h3>${esc(m.name)}${badge(m.status, true)}</h3>
        <p>By ${esc(source.by)}</p>
        <small class="license-tag" title="${esc(source.license)}">${esc(licenseLabel(source))}</small>
      </div>
    </a>
    ${originalLink(source)}
  </article>`;
}
// The photo covers the live model until someone turns the card or picks a filament.
function coverPhoto(m) {
  if (!m.photo) return '';
  const item = prints.flatMap((p) => p.media).find((x) => x.file === m.photo);
  const label = item.by ? 'Photo by ' + item.by : 'Our print';
  return `<img class="cover-photo" src="/${m.photo}" alt="${esc(item.caption)}" loading="lazy" decoding="async"><span class="picture-label">${esc(label)}</span>`;
}
function tile(m) {
  if (m.printId) return linkedCard(m);
  const source = sources[m.source];
  const surface = `<div class="art ${m.mm[0] > m.mm[1] ? 'landscape' : ''}" data-spin="${m.id}" title="Drag, swipe or scroll sideways to turn">${interactiveArt(m)}${coverPhoto(m)}${canPlay() ? `<span class="play-mark" title="Play with it">${icon('film', 13)}</span>` : ''}<span class="corner">${icon('link')}</span></div>`;
  if (source.standalone)
    return `<article class="model published-card">
    <a class="record-link" href="#model/${m.id}">${surface}
      <div class="caption"><h3>${esc(m.name)}${badge(m.status, true)}</h3>
      <p>By ${esc(source.by)}</p>
      <small class="license-tag" title="${esc(source.license)}">${esc(licenseLabel(source))}</small></div>
    </a>
    ${originalLink(source)}
  </article>`;
  return `<a class="model" href="#model/${m.id}">
    ${surface}
    <div class="caption"><h3>${esc(m.name)}${badge(m.status, true)}</h3>
    <p>${esc(m.device)} <i>·</i> ${esc(['Inset', 'Raised', 'Fit tests', 'Study'].includes(m.series) ? m.variant : m.series)}</p>
    <small class="license-tag" title="${esc(sources[m.source].license)}">${esc(licenseLabel(sources[m.source]))}</small></div>
  </a>`;
}
// Paint every card in a grid. A chosen filament always shows the model, never a photo.
function paintCards(root, ref) {
  for (const surface of root.querySelectorAll('.model [data-spin]')) {
    const key = surface.dataset.spin;
    const id = root.id === 'results' ? areaLooks.get(key) ?? ref : ref;
    if (surface.dataset.paint === id) continue;
    surface.dataset.paint = id;
    surface.closest('a').href = '#model/' + key + (id === 'auto' ? '' : '/' + id);
    surface.classList.toggle('show-model', id !== 'auto');
    spinColor(surface, selectionFor(materials, byId.get(key), id));
  }
}
function hero() {
  const p = findPrint('daybreak-solo');
  if (!p) return '';
  return `<section class="hero" aria-label="Featured print">
    <div class="hero-copy">
      <div class="kicker"><span class="dot"></span>Featured print <span class="dash"></span> ${fullDate(p.date)}</div>
      <h1>Daybreak${badge(byId.get('daybreak').status, true)}</h1>
      <p>Our first finished Pixel 9a case. A low sun sends raised rays around the camera and flash.</p>
      <div class="specs"><span>${icon('clock', 17)} ${esc(p.duration)}</span><span>${icon('reel', 17)} ${esc(p.weight)} g est.</span><span>${icon('box', 17)} TPU for AMS</span></div>
      <div class="actions"><a class="btn film" href="#print/${p.id}/film">${icon('film', 16)}Watch timelapse</a>
      <a class="text-link" href="#print/${p.id}">Print details ${icon('arrow', 17)}</a></div>
      <a class="hero-credit" href="#model/daybreak">${esc(sources[byId.get('daybreak').source].by)} · ${esc(licenseLabel(sources[byId.get('daybreak').source]))}</a>
    </div>
    <a class="stage" data-spin="daybreak" aria-label="Inspect the Daybreak model" href="#model/daybreak">
      <span class="disc"></span><span class="orbit"></span>
      ${interactiveArt(byId.get('daybreak'))}
      <span class="annotation">PIXEL 9A &nbsp; / &nbsp; 01</span>
    </a>
  </section>`;
}
// Daybreak’s timelapse kept its first media ID, so old links and comments still work.
const timelapse = (p) => p.media.find((x) => x.id === 'timelapse') || p.media.find((x) => x.poster);
function logCard(p) {
  const originals = Object.keys(p.outcomes).filter((key) => sources[key]?.standalone);
  // Prefer a still, so the caption describes the picture on the card.
  const m = p.media.find((x) => !x.poster) || p.media[0],
    photo = m?.poster || m?.file,
    film = timelapse(p);
  return `<article class="log">
    <a href="#print/${p.id}" class="photo${!m ? ' render' : isDrawing(m) ? ' illustration' : ''}" ${p.lab?.pictures?.length && !photo ? ` data-lab-picture="${esc(p.lab.id)}"` : ''} aria-label="View ${esc(p.title)}">${photo ? `<img loading="lazy" src="/${photo}" alt="${esc(m.caption)}">` : art(byId.get(Object.keys(p.outcomes)[0]))}${isDrawing(m) ? '<span class="picture-label">Drawing</span>' : m?.by ? `<span class="picture-label">Photo by ${esc(m.by)}</span>` : ''}</a>
    <div><div class="meta">${printResult(p)} ${labDate(p.date)}</div>
    <h3><a href="#print/${p.id}">${esc(p.title)}</a></h3><p>${esc(p.summary)}</p>
    <div class="record-links"><a class="text-link" href="#print/${p.id}">View print ${icon('arrow')}</a>
      ${film ? `<a class="text-link" href="#print/${p.id}/${film.id}">${icon('film', 14)}Timelapse</a>` : ''}
      ${originals.map((key) => originalLink(sources[key])).join('')}</div></div>
  </article>`;
}
function overview() {
  title('Overview');
  active = 'home';
  const selection = cards.slice(0, 10);
  main.innerHTML =
    nowBox() + hero() + playTeaser() +
    `<section class="block home-prints"><div class="heading"><h2>Latest prints</h2><a href="#prints" class="text-link">All ${prints.length} prints ${icon('arrow')}</a></div>
    <div class="logs">${prints.slice(0, 4).map(logCard).join('')}</div></section>
    <section class="block home-catalog">
    <div class="heading"><h2>Model catalog <sup>${cards.length}</sup></h2><a class="text-link" href="#models">All models ${icon('arrow')}</a></div>
    <div class="grid">${selection.map(tile).join('')}</div></section>
    <section class="block"><div class="heading"><h2>In the workshop</h2><a class="text-link" href="#filaments">All filaments ${icon('arrow')}</a></div>
    ${shelfMarkup(materials)}</section>${discussion()}`;
  for (const card of main.querySelectorAll('.stock-card'))
    card.onclick = () => (location.hash = 'filaments/' + card.dataset.spool);
}
function requestLink(id, choice) {
  return '#requests/' + (id || 'idea') + (choice.id === 'auto' ? '' : '/' + choice.id);
}
function updateRequestLink(link, id, choice) {
  link.setAttribute('aria-disabled', String(!choice));
  if (!choice) link.removeAttribute('href');
  else link.href = requestLink(id, choice);
}
function showFitNote(model, item) {
  const note = $('#picker .fit-note');
  const isCase = ['wave', 'pixel', 'oneplus'].includes(model?.source);
  note.hidden = !isCase || !item?.group || ['TPU', 'Support'].includes(item.group);
  note.textContent =
    'This case was designed for flexible TPU. Another material may change the fit or make it hard to install.';
}
function filamentPage(ref) {
  title('Filaments');
  active = 'filaments';
  const snapshot = catalog.filaments;
  main.innerHTML = `<section class="block page filament-page">
    <div class="heading"><h1>Filaments</h1>${discussion()}</div>
    <p class="lead">Try a color on any model. These are the spools in Yarden’s workshop.</p>
    ${shelfMarkup(materials)}
    <div class="bench">
      <section class="try-on"><div class="sample"></div>
      ${choiceMarkup('sample-model', 'Preview model', 'sample')}
      <div id="sample-credit"></div>
      <p class="sub preview-note">A color study. The finish, transparency and color changes will vary.</p>
      </section>
      <section class="chooser"><div id="picker"></div>
      <div class="actions"><a class="btn" id="sample-request" href="#requests">${icon('plus')}Request this model</a>
      <a class="text-link" id="other-request" href="#requests">A new idea ${icon('arrow')}</a></div>
      </section>
    </div>
    <p class="sub material-source">${snapshot.families.length} Bambu Lab families · ${Object.values(snapshot.shades).flat().length} color codes · Studio ${esc(snapshot.studio)} · ${fullDate(snapshot.checked)}.
    Some grades are regional or discontinued. Check the ${external('https://wiki.bambulab.com/en/general/filament-guide-material-table', 'material guide')} before buying.</p>
    </section>`;
  const select = setupChoice('sample-model', 'Preview model', modelOptions(false), models[0].id, true);
  let selected;
  let look;
  const render = (item, partial) => {
    selected = item;
    look = partial;
    const model = byId.get(select.value);
    if ($('.sample').dataset.model !== model.id) {
      $('.sample').dataset.model = model.id;
      $('.sample').innerHTML =
        `<div class="swipe-sample" data-spin="${model.id}" tabindex="0" aria-label="Turn model with arrow keys">${interactiveArt(model)}</div>`;
      $('#sample-credit').innerHTML = previewCredits(model);
      bindSpins($('.sample'), byId);
    }
    spinColor($('.swipe-sample'), item || look || materials.automatic);
    showFitNote(model, item);
    for (const button of main.querySelectorAll('.stock-card'))
      button.setAttribute('aria-pressed', String(item?.id === button.dataset.spool));
    updateRequestLink($('#sample-request'), model.id, item);
    updateRequestLink($('#other-request'), '', item);
  };
  select.onchange = () => render(selected, look);
  const picker = filamentPicker($('#picker'), materials, {
    page: true,
    initial: materials.choices.has(ref) ? ref : materials.stock[0]?.id,
    change: render,
  });
  for (const button of main.querySelectorAll('.stock-card'))
    button.onclick = () => picker.chooseStock(button.dataset.spool);
}
function modelOptions(request) {
  const all = models.map((m) => ({
    id: m.id,
    name: m.name,
    note: [m.device, physicalSize(m), m.variant, licenseLabel(sources[m.source])].filter(Boolean).join(' · '),
    terms: m.series + ' ' + m.description,
    group: ['wave', 'oneplus', 'pixel'].includes(m.source) ? 'cases' : 'parts',
    status: m.status,
    badge: badge(m.status, true),
    preview: art(m),
  }));
  if (!request) return all;
  all.unshift({
    id: '',
    name: 'A new idea',
    note: 'Describe it, link a design or attach a model',
    preview: icon('plus', 25),
  });
  for (const design of catalog.linked) {
    const key = design.id;
    all.push({
      id: key,
      name: design.name,
      note: sources[key].by + ' · ' + licenseLabel(sources[key]),
      terms: design.description,
      status: design.status,
      badge: badge(design.status, true),
      group: 'parts',
      preview: linkedPicture(design),
    });
  }
  return all;
}
function list() {
  title('Model catalog');
  active = 'models';
  const f = filterState;
  main.innerHTML = `<section class="block page"><div class="heading"><h1>Model catalog <sup>${cards.length}</sup></h1>${discussion()}</div>
    <div class="filter">
      <label class="search">${icon('find', 20)}<input type="search" aria-label="Search models" placeholder="Search designs, devices, themes…" value="${esc(f.query)}"></label>
      ${choiceMarkup('device', 'Object type')}${choiceMarkup('series', 'Series')}
      ${choiceMarkup('catalog-filament', 'Preview filament')}
    </div>
    <div class="states"><div class="pills">${['', 'printed', 'failed', 'unprinted'].map((v) => `<button data-state="${v}" aria-pressed="${v === f.state}">${v ? badge(v) : 'All'}</button>`).join('')}</div><small id="counter" aria-live="polite"></small></div>
    <div class="grid" id="results"></div></section>`;
  const paint = setupChoice(
    'catalog-filament',
    'Preview filament',
    previewFilaments(materials),
    catalogPaint,
  );
  if (areaLooks.size) paint.dataset.overrides = 'true';
  paint.onchange = () => {
    areaLooks.clear();
    delete paint.dataset.overrides;
    catalogPaint = paint.value;
    paintCards($('#results'), catalogPaint);
  };
  function update() {
    const found = cards.filter(
      (m) => matches(m, f.query, f.device, f.state) && (!f.series || m.series === f.series),
    );
    $('#counter').textContent = found.length + ' of ' + cards.length;
    const results = $('#results');
    if (found.length) {
      // Keep the canvas and current turn of cards that survive a search or filter change.
      const existing = new Map(
        [...results.querySelectorAll('[data-spin]')].map((s) => [s.dataset.spin, s.closest('.model')]),
      );
      const template = document.createElement('template');
      results.replaceChildren(
        ...found.map((m) => {
          if (existing.has(m.id)) return existing.get(m.id);
          template.innerHTML = tile(m);
          return template.content.firstElementChild;
        }),
      );
    } else {
      results.innerHTML = `<div class="empty"><h3>No matching models</h3><button class="link" id="reset">Clear filters</button></div>`;
    }
    bindSpins(results, byId);
    paintCards(results, catalogPaint);
    if ($('#reset'))
      $('#reset').onclick = () => {
        filterState = { query: '', device: '', state: '', series: '' };
        list();
      };
  }
  $('.search input').oninput = (e) => {
    f.query = e.target.value;
    update();
  };
  for (const key of ['device', 'series']) {
    const options = [...new Set(cards.map((m) => m[key]))].sort().map((name) => ({ id: name, name }));
    options.unshift({ id: '', name: key === 'device' ? 'All types' : 'All series' });
    setupChoice(key, key === 'device' ? 'Object type' : 'Series', options, f[key]).onchange = (e) => {
      f[key] = e.target.value;
      update();
    };
  }
  for (const btn of document.querySelectorAll('[data-state]'))
    btn.onclick = () => {
      $('.pills [aria-pressed=true]').setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-pressed', 'true');
      f.state = btn.dataset.state;
      update();
    };
  update();
}
const nowBox = () => `<div data-now>${labNowStrip(now)}</div>`;
function factsPage(name, markup) {
  if (!lab.rows.length || (name === 'Failure test' && !lab.foresight)) return missing();
  title(name);
  active = null;
  main.innerHTML = markup;
}
// Pictures that Yarden published from the workshop. They load when their print is on the page.
async function fillPictures() {
  for (const spot of main.querySelectorAll('[data-lab-picture]')) {
    const id = spot.dataset.labPicture;
    const list = await labPictures(id).catch(() => []);
    if (!spot.isConnected || !list.length) continue;
    const alt = 'Our print, ' + prints.find((p) => p.lab?.id === id)?.title;
    const image = (x) => {
      const img = new Image(x.width, x.height);
      img.src = x.data;
      img.alt = alt;
      return img;
    };
    if (spot.matches('figure')) {
      spot.classList.remove('render');
      const show = (x) => spot.replaceChildren(image(x));
      show(list[0]);
      if (list.length > 1)
        $('.gallery').replaceChildren(
          ...list.map((x, i) => {
            const b = document.createElement('button');
            b.setAttribute('aria-label', 'Picture ' + (i + 1));
            b.append(image(x));
            b.onclick = () => show(x);
            return b;
          }),
        );
    } else {
      spot.classList.remove('render');
      spot.replaceChildren(image(list[0]));
    }
  }
}
function historyPage() {
  title('Print history');
  active = 'prints';
  main.innerHTML = `<section class="block page"><div class="heading"><h1>Print history <sup>${prints.length}</sup></h1>${discussion()}</div>
  ${labTabs('prints', lab)}${nowBox()}
  <p class="lead">Every recorded attempt, including the ones that taught us what to change.</p>
  ${totals()}
  <div class="logs">${prints.map(logCard).join('')}</div></section>`;
}
// Only what the records state. A print without a time or weight adds nothing.
function totals() {
  const minutes = prints.reduce((sum, p) => {
    const [, h = 0, m = 0] = /^(?:(\d+)h)? ?(?:(\d+)m)?$/.exec(p.duration || '') || [];
    return sum + h * 60 + +m;
  }, 0);
  const grams = prints.reduce((sum, p) => sum + (p.weight || 0), 0);
  const finished = prints.filter((p) => Object.values(p.outcomes).every((x) => x === 'printed')).length;
  return `<ul class="totals"><li><b>${finished} of ${prints.length}</b> finished</li>
    <li><b>${Math.round(minutes / 60)} h</b> recorded</li><li><b>${(grams / 1000).toFixed(1)} kg</b> of filament</li></ul>`;
}
const terms = (pairs) =>
  `<dl>${pairs
    .filter((x) => x[1])
    .map(([name, val]) => `<div><dt>${esc(name)}</dt><dd>${esc(val)}</dd></div>`)
    .join('')}</dl>`;
function external(url, copy) {
  return url
    ? `<a href="${esc(url)}" rel="noreferrer" target="_blank">${esc(copy)} ${icon('link', 15)}</a>`
    : esc(copy);
}
function credits(source, heading = 'Design source') {
  const note = [
    source.change && esc(source.change),
    source.creditUrl && external(source.creditUrl, source.creditTitle),
  ]
    .filter(Boolean)
    .join(' ');
  return `<div class="source"><h3>${heading}</h3><strong>${external(source.url, source.title)}</strong>
    <p>${esc(source.by)} · ${external(source.licenseUrl || source.url, source.license)}</p>${note ? `<p>${note}</p>` : ''}</div>`;
}
const pictureRank = (x) => (isDrawing(x) ? 2 : x.by ? 1 : 0);
const pictureLink = ({ p, x }) => `<figure><a href="#print/${p.id}/${x.id}" aria-label="${esc(x.caption)}">
    <img src="/${x.poster || x.file}" alt="" loading="lazy" decoding="async">${x.poster ? icon('film', 26) : ''}</a>
    <figcaption>${esc(x.caption)}<small>${esc(p.title)} · ${fullDate(p.date)}</small></figcaption></figure>`;
function modelPage(m, filament) {
  if (!m) return missing();
  title(m.name + ' · ' + m.variant);
  active = 'model-' + m.id;
  const records = prints.filter((p) => m.id in p.outcomes);
  // Every picture of its prints, ours first. A picture of another object on the same plate stays out.
  const pictures = records
    .flatMap((p) => p.media.filter((x) => !x.of || x.of === m.id).map((x) => ({ p, x })))
    .sort((a, b) => pictureRank(a.x) - pictureRank(b.x));
  const related = models
    .filter((x) => x !== m && (x.name === m.name || x.series === m.series))
    .sort((a, b) => Number(b.name === m.name) - Number(a.name === m.name))
    .slice(0, 5);
  main.innerHTML =
    back('models', 'Model catalog') +
    `<section class="detail">
  <div class="model-panel">
    <div class="viewer-box">
      <div class="model-full orbit-surface" tabindex="0" id="zoom" role="group" aria-label="Interactive model. Arrow keys to rotate, plus or minus to zoom, zero to reset.">${interactiveArt(m)}</div>
      <button type="button" data-wide aria-pressed="false" aria-label="Expand on page" title="Expand on page">${icon('expand', 19)}</button>
    </div>
    ${canPlay() ? `<button type="button" class="btn play-button" id="play">${icon('film')}Play with it</button>` : ''}
    <div class="camera-tools"></div>
    <div class="caption-line"><p class="footnote preview-note">Preview colors are approximate</p><div class="record-links">${sources[m.source].url ? originalLink(sources[m.source]) : ''}${permalink}</div></div>
    ${previewCredits(m)}
  </div>
  <div class="copy"><div class="meta">${badge(m.status)} <span>${esc(m.series)}</span></div>
  <h1>${esc(m.name)}</h1><p class="lead">${esc(m.description)}</p>
  ${terms([
    ['Object', m.device],
    [sources[m.source].standalone ? 'Designer' : 'Variant', m.variant],
    ['Dimensions', physicalSize(m) || m.mm.join(' × ') + ' mm'],
    ['Original slice', m.estimate ? elapsed(m.estimate.minutes) + ' · ' + m.estimate.grams + ' g' : null],
  ])}
  <div class="model-picker" id="picker"></div>
  <div class="actions"><a class="btn" id="request-model" href="#requests/${m.id}">${icon('plus')}Request this model</a>${discussion()}</div>
  </div></section>
  ${pictures.length ? `<section class="block"><div class="heading"><h2>${pictures.some(({ x }) => x.poster) ? 'Pictures and videos' : 'Pictures'} <sup>${pictures.length}</sup></h2></div><div class="pictures${pictures.length > 6 ? ' short' : ''}">${pictures.map(pictureLink).join('')}</div>${pictures.length > 6 ? `<button type="button" class="link all-pictures">Show all ${pictures.length}</button>` : ''}</section>` : ''}
  ${records.length ? `<section class="block"><div class="heading"><h2>Print history</h2></div><div class="logs">${records.map(logCard).join('')}</div></section>` : ''}
  ${related.length ? `<section class="block"><div class="heading"><h2>Related models</h2></div><div class="grid related">${related.map(tile).join('')}</div></section>` : ''}`;
  if ($('.all-pictures'))
    $('.all-pictures').onclick = (e) => {
      $('.pictures').classList.remove('short');
      e.target.remove();
      $('.pictures figure:nth-child(7) a').focus({ preventScroll: true });
    };
  activeViewer = modelInspector($('#zoom'), m);
  let chosen;
  if ($('#play')) $('#play').onclick = (e) => startPlay(e.currentTarget, m, chosen);
  bindSpins(main, byId);
  modelPicker($('#picker'), materials, m, {
    initial: filament === 'custom' ? undefined : filament,
    change: (item, look) => {
      activeViewer.paint(item || look || materials.automatic);
      chosen = item;
      if (!m.areas) showFitNote(m, item);
      updateRequestLink($('#request-model'), m.id, item);
      // Keep the address in step, so a copied link, a reload and Back all show this filament.
      if (!item) return;
      const choice = ['auto', 'custom'].includes(item.id) ? '' : '/' + item.id;
      history.replaceState(null, '', '#model/' + m.id + choice);
      if (m.areas) {
        if (item.id === 'auto' && catalogPaint === 'auto') areaLooks.delete(m.id);
        else areaLooks.set(m.id, item.id);
      } else if ($('.related')) paintCards($('.related'), item.paints.length ? item.id : 'auto');
    },
  });
}
// The playground needs a desk in WebGL2 and its own files. The offline copy has neither the engine nor its data.
const canPlay = () => window.WebGL2RenderingContext && window.DecompressionStream && !window.PrintLab3D;
// The plastic: the visitor's choice, else what we printed it in, else that of the series.
function plasticOf(m, item) {
  const first = item?.items?.[0] || item;
  if (first?.group || first?.family) return [first.group, first.name].join(' ');
  if (m.areas) return materials.choices.get(m.areas[0].filament).name;
  const made = prints.find((p) => p.outcomes[m.id] === 'printed');
  return made?.material || /PLA|PETG|TPU for AMS|TPU/.exec(m.variant)?.[0] || (m.series === 'Published designs' ? 'PLA' : 'TPU for AMS');
}
// Good first ones: they bend, so there is something to do at once. A hidden one is simply not there.
const playful = ['makerworld-2207601', 'makerworld-1090887', 'poppy-flame', 'poppy-axolotl', 'makerworld-2825204', 'makerworld-545133'];
function playable() {
  const first = playful.map((id) => byId.get(id)).filter(Boolean);
  const own = cards.map((m) => byId.get(m.id)).filter((m) => m && !first.includes(m));
  return [...first, ...own];
}
const makerOf = (m) => (sources[m.source].standalone ? 'By ' + sources[m.source].by : m.device);
const deskPicture = '/play.webp';
function playTeaser() {
  const m = playable()[0];
  if (!canPlay() || !playful.includes(m?.id)) return '';
  return `<section class="play-teaser" aria-label="Playground">
    <a href="#play" tabindex="-1" aria-hidden="true"><img src="${deskPicture}" alt="" width="1200" height="560" loading="lazy" decoding="async"></a>
    <div><h2>Play with the prints</h2><p>Lay the dragon over an arm, float it, or drop a brick on it. Every model falls and can break on a simulated desk, and the toys bend.</p>
    <div class="actions"><a class="btn" href="#play">${icon('film', 16)}Open the playground</a></div></div>
  </section>`;
}
// The address of the desk. The part after # stays in the browser, so a login in front of the site loses it. The query comes back.
const playAddress = (path) => `/?play=${encodeURIComponent(path)}#play/${path}`;
// The page behind the open desk. Coming back to its address needs no new page.
let behind;
function playPage(id, ref) {
  title('Play');
  active = 'play';
  const all = playable();
  const chosen = id ? byId.get(id) : all[0];
  const choice = ref && materials.choices.get(ref.split('+')[0]) ? ref : '';
  if (!canPlay()) {
    main.innerHTML = '<div class="empty"><h1>Play</h1><p>The playground needs the live site and a browser with WebGL 2.</p><a href="#models">See the models</a></div>';
    return;
  }
  main.innerHTML = `<section class="block page"><div class="heading"><h1>Play</h1></div>
    <p class="lead">Pick a model and it lands on the desk. Lay it on things, pull it, drop it. It is a simulation.</p>
    ${id && !chosen ? '<p class="play-missing">This model is not here anymore. Pick another one.</p>' : ''}
    <div class="play-picks">${all.map((m) => `<a href="#play/${m.id}"><span>${art(m)}</span><b>${esc(m.name)}</b><small>${esc(makerOf(m))}</small></a>`).join('')}</div></section>`;
  history.replaceState(null, '', '/#play');
  if (chosen) openPlay(chosen, { item: choice ? selectionFor(materials, chosen, choice) : undefined }).catch(() => {
    $('.play-picks')?.insertAdjacentHTML('beforebegin', '<p class="play-missing" role="alert">The playground could not load. Check your connection and pick a model again.</p>');
  });
}
const paletteOf = (m, item) => {
  const choices = item?.items || [item];
  return (m.areas || [{ paints: [m.tone] }]).map(({ paints }, i) =>
    (choices[i]?.paints.length ? choices[i].paints : paints).map((hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))));
};
async function openPlay(m, { item, again, closed } = {}) {
  const ticket = revision;
  if (!$('link[href="/play.css"]')) {
    const sheet = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/play.css' });
    const styled = new Promise((done, failed) => Object.assign(sheet, { onload: done, onerror: failed }));
    document.head.append(sheet);
    await styled.catch((error) => {
      sheet.remove();
      throw error;
    });
  }
  const { play } = await import('./play.js');
  if (ticket !== revision) return;
  if (!again) behind = location.hash;
  const path = m.id + (item?.id && !['auto', 'custom'].includes(item.id) ? '/' + item.id : '');
  await play({
    model: m,
    source: sources[m.source],
    palettes: paletteOf(m, item),
    material: plasticOf(m, item),
    shapes: m.parts.map(shapeBytes),
    address: playAddress(path),
    again,
    choices: playable().map((x) => ({ id: x.id, name: x.name, by: makerOf(x), image: x.image })),
    choose: (id) => openPlay(byId.get(id), { again: true, closed }),
    closed,
  });
}
// Who is signed in, at the foot of every page. Only the visitor's own browser shows it. Playing never asks for it.
async function account() {
  const box = $('#account');
  if (offline || !box) return;
  const me = await fetch('/_kitshn/me').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const kit = (name) => session().then((k) => k[name]()).catch(() => (box.querySelector('button').textContent = 'Not available now. Try again'));
  // Without an answer, or when everybody may do everything, the site has no login to offer.
  if (!me || (!me.signedIn && me.canUse)) return;
  if (!me.signedIn) {
    box.innerHTML = '<button type="button" class="link">Sign in</button>';
    $('button', box).onclick = () => kit('login');
    return;
  }
  box.innerHTML = `<span>${me.name ? 'Signed in as ' + esc(me.name) : 'Signed in'}</span>${me.canControl ? '<a href="#desk">Desk</a>' : ''}<button type="button" class="link">Sign out</button>`;
  $('button', box).onclick = () => kit('logout');
}
async function startPlay(button, m, item) {
  button.disabled = true;
  activeViewer.pause();
  const label = button.lastChild;
  const before = label.data;
  label.data = 'Loading…';
  try {
    await openPlay(m, { item, closed: () => button.focus({ preventScroll: true }) });
  } catch {
    label.data = 'Play could not load. Try again';
    return;
  } finally {
    button.disabled = false;
  }
  label.data = before;
}
function zoom(url, alt) {
  $('div', light).innerHTML = `<img src="/${url}" alt="${esc(alt)}">`;
  light.showModal();
}
async function loadFilm(file, play) {
  const video = $('video');
  const ticket = revision;
  try {
    // Edge static files may not support ranges. Blob playback keeps short clips seekable on iOS.
    const response = await fetch('/' + file);
    if (!response.ok) throw Error('Film unavailable');
    const blob = await response.blob();
    if (ticket !== revision || !video.isConnected) return;
    movie = URL.createObjectURL(blob);
    video.src = movie;
    if (play) video.play().catch(() => {});
  } catch {
    if (video.isConnected) video.src = '/' + file;
  }
}
function printPage(p, id) {
  if (!p) return missing();
  const media = p.media.find((x) => x.id === id) || p.media[0];
  const explicit = media && media.id === id;
  if (id && !explicit) history.replaceState(null, '', '#print/' + p.id);
  active = explicit ? 'media-' + p.id + '-' + id : 'print-' + p.id;
  title(p.title + (explicit ? ' · ' + media.id : ''));
  const entries = Object.entries(p.outcomes);
  const local = entries.filter(([key]) => byId.has(key));
  const published = entries.filter(([key]) => sources[key]?.standalone);
  const place = prints.indexOf(p);
  const step = (x, label) =>
    x ? `<a href="#print/${x.id}"><small>${label}</small><b>${esc(x.title)}</b></a>` : '<span></span>';
  const again = prints.filter((x) => x !== p && Object.keys(x.outcomes).some((key) => key in p.outcomes));
  main.innerHTML =
    back('prints', 'Print history') +
    `<section class="detail print-detail">
    <div><figure${!media && p.lab?.pictures?.length ? ` data-lab-picture="${esc(p.lab.id)}"` : ''} class="feature${!media ? ' render' : isDrawing(media) ? ' illustration' : ''}">${
      !media
        ? art(byId.get(entries[0][0]))
        : media.file.endsWith('.mp4')
          ? `<video aria-label="${esc(media.caption)}" poster="/${media.poster}" muted playsinline controls preload="metadata"></video>`
          : `<button class="image-open" aria-label="Enlarge image"><img src="/${media.file}" alt="${esc(media.caption)}"></button>`
    }</figure>
    <div class="gallery">${p.media
      .map(
        (
          x,
        ) => `<a href="#print/${p.id}/${x.id}" aria-label="${esc(x.caption)}" ${media === x ? 'aria-current="true"' : ''}>
    <img src="/${x.poster || x.file}" alt="">${x.poster ? icon('film', 18) : ''}</a>`,
      )
      .join('')}</div>
    ${media ? `<p class="sub caption-note">${esc(media.caption)}</p><button class="text-link" data-topic="media-${p.id}-${media.id}">${icon('chat', 16)}Discuss this ${media.poster ? 'video' : 'image'}</button>` : ''}</div>
    <div class="copy"><div class="meta">${printResult(p)}<span>${labDate(p.date)}</span></div>
    <h1>${esc(p.title)}</h1><p class="lead">${esc(p.story || p.summary)}</p>
    ${terms([
      ['Printer', p.printer],
      ['Material', p.material],
      ['Setup', p.setup],
      ['Elapsed', p.duration],
      ['Studio estimate', p.weight ? p.weight + ' g of filament' : ''],
    ])}
    ${
      local.length
        ? `<h3>On this plate</h3><div class="plate-list">${local
            .map(([key, outcome]) => {
              const m = byId.get(key);
              return `<a href="#model/${m.id}">${art(m)}<b>${esc(m.name)}</b>${badge(outcome)} ${icon('arrow')}</a>`;
            })
            .join('')}</div>`
        : ''
    }
    ${published
      .map(
        ([key, outcome]) => `
      ${credits(sources[key], 'Published design' + (entries.length > 1 ? ' ' + badge(outcome) : ''))}
      <div class="published-actions">${originalLink(sources[key])}<a class="text-link repeat" href="#requests/${key}">${icon('plus')}Request this model</a></div>`,
      )
      .join('')}
    <div class="actions">${discussion('print-' + p.id, 'Discuss this print')}${permalink}</div>
    </div></section>
    ${labDetails(p, lab)}<div data-desk="${esc(p.id)}"></div>
    ${again.length ? `<section class="block"><div class="heading"><h2>More prints of this design</h2></div><div class="logs">${again.map(logCard).join('')}</div></section>` : ''}
    <div class="steps" role="navigation" aria-label="More prints">${step(prints[place - 1], 'Newer print')}${step(prints[place + 1], 'Older print')}</div>`;
  if ($('.image-open')) $('.image-open').onclick = () => zoom(media.file, media.caption);
  if ($('video')) loadFilm(media.file, explicit);
}
let recheckAccess;
async function canUpgrade(kit, me) {
  if (!me.signedIn || me.canControl || me.passkey) return false;
  try {
    await kit.query(me.canUse ? 'inbox_access' : 'request_access', {});
    return false;
  } catch (e) {
    if (e.status === 403) return false;
    if (e.status === 401 && e.code === 'passkey') return true;
    throw e;
  }
}
function passkeyLogin() {
  location.assign('/_kitshn/login/passkey?next=' + encodeURIComponent('/' + location.hash));
}
function unknownModel(id) {
  if (!id || id === 'idea' || requestChoices.has(id)) return '';
  return '<p class="supply-note review unknown-model">The model in this link is not in the catalog. <a href="#models">Choose another model</a> or describe what you want.</p>';
}
async function requests(id, status = '', filament) {
  recheckAccess = null;
  title('Print requests');
  active = null;
  const model = byId.get(id);
  const spool = selectionFor(materials, model, filament);
  if (offline) {
    const path = spool
      ? requestLink(requestChoices.has(id) ? id : '', spool).slice(1)
      : requestChoices.has(id)
        ? 'requests/' + id
        : 'requests';
    main.innerHTML = `<section class="page request-page"><h1>Print requests</h1>
      <p class="lead">This offline copy is read-only. Sign in on the live site to request a print.</p>
      <div class="actions">${external(archive + '/#' + path, 'Open Print Lab online')}
      <a href="#models">Browse offline</a></div></section>`;
    return;
  }
  const ticket = ++revision;
  main.innerHTML = `<section class="page request-page"><p class="kicker">Open to everyone</p><h1>Print requests</h1>
   <p class="lead">Choose a model, share a link or describe your idea. Yarden reviews each request before printing. Sign in with any account to send one.</p>
   <div id="access"><p role="status">Checking access…</p></div></section>`;
  const box = $('#access');
  // Invalidate an unfinished history request before a hidden tab can change identity.
  recheckAccess = () => {
    if (!box.isConnected) return;
    if (document.hidden) {
      revision++;
      box.hidden = true;
    } else requests(id, '', filament);
  };
  if (document.hidden) {
    box.hidden = true;
    return;
  }
  if (top !== window) {
    box.textContent = 'Open Print Lab in its own tab to make a request.';
    return;
  }
  try {
    const kit = await session();
    const me = await kit.me();
    if (ticket !== revision) return;
    const challenge = await canUpgrade(kit, me);
    if (ticket !== revision || document.hidden) return;
    if (!me.signedIn || !me.canUse) {
      // When everyone holds use, Kitshn has no sign-in app and /login returns here unsigned.
      const unavailable = !me.signedIn && me.canUse;
      const chosen = requestChoices.get(id);
      const thumb = model
        ? `<span class="art" data-spin="${model.id}">${interactiveArt(model)}</span>`
        : chosen?.design
          ? linkedPicture(chosen.design)
          : icon('box', 28);
      const warning = materialWarning(spool);
      const selection =
        chosen || spool
          ? `<div class="request-selection">
        ${thumb}
        <div><b>${esc(chosen?.label || 'A new idea')}</b>${spool ? '<p>' + esc(spool.label) + '</p>' : ''}</div>
      </div>`
          : '';
      box.innerHTML = `<div class="box request-login">${unknownModel(id)}${selection}${warning ? `<p class="supply-note review">${esc(warning)}</p>` : ''}<h2>${unavailable ? 'Sign-in unavailable' : challenge ? 'Finish signing in' : me.signedIn ? 'Access needed' : 'Sign in to continue'}</h2>
       <p>${
         unavailable
           ? 'Print Lab cannot sign you in right now. Check again later to send a private request.'
           : challenge
             ? 'Kitshn needs your passkey to open print requests. Your selection will be here when you return.'
             : me.signedIn
               ? 'You are signed in, but Kitshn has not enabled requests for this account. Check again or sign out to use another account.'
               : 'Use any email address or your GitHub account. You’ll return here to finish your request.'
       }</p>
       <div class="actions"><button class="btn" id="sign">${challenge ? 'Continue with passkey' : me.signedIn || unavailable ? 'Check access again' : 'Sign in'} ${icon('arrow')}</button>
       ${me.signedIn ? '<button class="link" id="out">Sign out</button>' : `<a class="text-link" href="#models">Explore models ${icon('arrow')}</a>`}</div></div>`;
      if (model) {
        bindSpins(box, byId);
        spinColor($('[data-spin]', box), spool);
      }
      $('#sign').onclick = () => {
        if (challenge) passkeyLogin();
        else if (me.signedIn || unavailable) router();
        else kit.login();
      };
      if (me.signedIn) $('#out').onclick = () => kit.logout();
      return;
    }
    const rows = kit.collection('requests');
    const [personalFiles, attachments] = await Promise.all([
      kit.query('my_uploads', {}),
      kit.query(me.canControl ? 'inbox_files' : 'my_files', {}),
    ]);
    if (ticket !== revision || document.hidden) return;
    const entries = me.canControl
      ? (await rows.list({ limit: 100 })).rows.map((r) => ({
          ...r.data,
          id: r.id,
          at: r.createdAt,
          by: r.createdBy,
        }))
      : (await kit.query('mine', {})).rows;
    if (ticket !== revision || !box.isConnected || document.hidden) return;
    const afterRead = await kit.me();
    if (ticket !== revision || !box.isConnected || document.hidden) return;
    if (!sameWriter(afterRead, me) || afterRead.canControl !== me.canControl) {
      box.innerHTML =
        '<p>Access changed. Reload to continue.</p><button class="link" id="retry">Reload</button>';
      return;
    }
    box.innerHTML = `${unknownModel(id)}${challenge ? '<button class="text-link" id="inbox-login">Open the owner inbox with a passkey</button>' : ''}<form class="box">
      ${choiceMarkup('requested-model', 'Model', 'model')}
      <div class="request-source"><label>Model link <span><small>Optional</small></span>
        <input type="url" name="modelUrl" maxlength="1200" autocomplete="off" spellcheck="false" inputmode="url" placeholder="https://makerworld.com/…">
      </label><div id="url-preview"></div></div>
      ${attachmentMarkup(catalog.fileLimits)}
      <div id="request-preview" hidden></div>
      <fieldset id="picker" aria-label="Choose filament"></fieldset>
      <label>What do you have in mind?<textarea name="details" maxlength="1000" placeholder="Describe your idea or add notes about size, fit or use."></textarea></label>
      ${me.kind === 'visitor' ? '<label>How can Yarden reach you?<input name="contact" maxlength="200" autocomplete="email" placeholder="Name and email or phone" required></label>' : ''}
      <div class="sub">Only you and the archive’s managers can read your request.</div><p role="status">${esc(status)}</p>
      <div class="actions"><button class="btn" type="submit">Send request ${icon('arrow')}</button><button class="link" id="out" type="button">Sign out</button></div></form>
      <h2>${me.canControl ? 'Recent requests' : 'Your requests'}</h2><section id="requests"></section>`;
    $('#out').onclick = () => kit.logout();
    if (challenge) $('#inbox-login').onclick = passkeyLogin;
    const modelField = setupChoice('requested-model', 'Model', modelOptions(true), id, true);
    const filePicker = attachFiles($('form', box), catalog.fileLimits, kit, me, personalFiles.rows);
    const urlField = $('input[name=modelUrl]', box);
    urlField.oninput = () => {
      const link = parseModelLink(urlField.value);
      urlField.setCustomValidity(
        urlField.value && !link ? 'Enter a public HTTPS link without login details.' : '',
      );
      renderModelLink($('#url-preview', box), link);
    };
    const preview = $('#request-preview');
    function chooseMaterials(m, initial) {
      preview.hidden = !m?.areas;
      preview.innerHTML = m?.areas
        ? `<div class="art" data-spin="${m.id}" tabindex="0" aria-label="Turn model with arrow keys">${interactiveArt(m)}</div>`
        : '';
      bindSpins(preview, byId);
      return modelPicker($('#picker'), materials, m, {
        initial,
        request: true,
        change(item, look) {
          if (!m?.areas) return showFitNote(byId.get(modelField.value), item);
          spinColor($('[data-spin]', preview), item || look);
          // A custom choice gets only a placeholder in a link, never its private text.
          if (item) history.replaceState(null, '', requestLink(m.id, item));
        },
      });
    }
    let picker = chooseMaterials(model, filament);
    modelField.onchange = () => {
      const next = byId.get(modelField.value);
      if (next?.areas && $('[data-spin]', preview)?.dataset.spin === next.id) return;
      if (next?.areas || !preview.hidden) {
        picker = chooseMaterials(next);
        if (!next?.areas) history.replaceState(null, '', requestLink(modelField.value, materials.automatic));
      } else showFitNote(next, picker.current());
    };
    const refresh = (msg) => {
      if (revision === ticket && box.isConnected) requests('', msg);
    };
    const gate = document.createElement('div');
    gate.setAttribute('role', 'status');
    box.before(gate);
    let lastCheck = 0;
    recheckAccess = async () => {
      const check = ++lastCheck;
      if (!box.isConnected) return;
      box.hidden = true;
      if (document.hidden) return;
      gate.textContent = 'Checking access…';
      const current = await kit.me().catch(() => null);
      if (check !== lastCheck || ticket !== revision || !box.isConnected || document.hidden) return;
      if (!current) {
        gate.innerHTML = 'Could not check access. <button type="button" class="link">Try again</button>';
        $('button', gate).onclick = recheckAccess;
        return;
      }
      if (!sameWriter(current, me) || current.canControl !== me.canControl) {
        router();
        return;
      }
      gate.textContent = '';
      box.hidden = false;
    };
    wireForm(
      $('form', box),
      kit,
      me,
      'requests',
      'all',
      (data) => {
        const details = data.get('details').trim(),
          model = data.get('model');
        const material = filamentFields(picker.current());
        const url = data.get('modelUrl')?.trim();
        const source = parseModelLink(url);
        if (url && !source) return;
        const files = filePicker.refs();
        const contact = data.get('contact')?.trim();
        if (me.kind === 'visitor' && !contact) return;
        if ((details || model || source || files.file1) && material && (!model || requestChoices.has(model)))
          return { model, details, ...(contact ? { contact } : {}), ...material, ...(source ? { modelUrl: source.href } : {}), ...files };
      },
      refresh,
      filePicker,
      () => picker.current() !== materials.automatic,
    );
    for (const row of entries) {
      const article = document.createElement('article'),
        choice = requestChoices.get(row.model);
      article.className = 'post';
      article.innerHTML = `<b>${choice ? `<a href="#${choice.path}">${esc(choice.label)}</a>` : row.model ? 'Unknown model' : 'New idea'}</b>
      <time>${stamp(row.at)}${me.canControl ? ' · ' + (row.contact ? 'Contact: ' + esc(row.contact) : 'Member ' + esc(row.by)) : ''}</time>
      ${
        row.filament
          ? `<div class="saved-filament">${icon('reel', 16)} ${esc(row.filament)}${
              row.supply === 'supply'
                ? ' · Requester to supply after confirmation'
                : row.supply === 'review'
                  ? ' · Check before buying'
                  : ''
            }</div>`
          : ''
      }
      ${row.details ? `<p>${esc(row.details)}</p>` : ''}`;
      const link = parseModelLink(row.modelUrl);
      if (link) {
        const card = document.createElement('div');
        renderModelLink(card, link);
        article.append(card);
      }
      article.insertAdjacentHTML(
        'beforeend',
        attachedList(
          attachments.rows.filter((a) => a.requestId === row.id),
          me.canControl,
        ),
      );
      if (me.canControl) {
        const btn = document.createElement('button');
        btn.className = 'remove';
        btn.textContent = 'Remove';
        article.append(btn);
        removeButton(btn, rows, row.id, refresh);
      }
      $('#requests').append(article);
    }
    if (!entries.length) $('#requests').textContent = 'No requests yet.';
  } catch (e) {
    if (ticket === revision)
      box.innerHTML = `<p>${esc(notice(e))}</p><button class="link" id="retry">Retry</button>`;
  }
}
function missing() {
  title('Page not found');
  active = null;
  main.innerHTML = '<div class="empty"><h1>Page not found</h1><a href="#home">Return to Print Lab</a></div>';
}

function openTopic(key) {
  if (offline || top !== window || !topics.includes(key)) return;
  const frame = document.createElement('iframe');
  drawer.dataset.topic = key;
  frame.title = 'Discussion on ' + label;
  frame.src = comments + '/?topic=' + encodeURIComponent(key);
  $('#context').textContent = key.startsWith('media-')
    ? prints
        .flatMap((p) => p.media.map((m) => ['media-' + p.id + '-' + m.id, m.caption]))
        .find((row) => row[0] === key)?.[1]
    : key.startsWith('print-')
      ? findPrint(key.slice(6)).title
      : label;
  $('#frame').replaceChildren(frame);
  drawer.showModal();
}
window.addEventListener('message', (e) => {
  const frame = $('#frame iframe');
  if (
    !frame ||
    e.origin !== comments ||
    e.source !== frame.contentWindow ||
    e.data?.topic !== drawer.dataset.topic
  )
    return;
  if (e.data.type === 'comments-ready')
    frame.contentWindow.postMessage({ type: 'open-topic', topic: drawer.dataset.topic }, comments);
  if (e.data.type === 'close-topic') drawer.close();
});
for (const modal of [drawer, light]) {
  $('button', modal).onclick = () => modal.close();
  modal.addEventListener('click', (e) => {
    if (
      e.target === modal &&
      (e.clientX < modal.getBoundingClientRect().left || e.clientX > modal.getBoundingClientRect().right)
    )
      modal.close();
  });
}
drawer.addEventListener('close', () => $('#frame').replaceChildren());
$('#discuss').onclick = () => openTopic(active);
main.addEventListener('click', async (e) => {
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    const href = location.origin + '/' + location.hash;
    try {
      await navigator.clipboard.writeText(href);
      copy.textContent = 'Link copied';
      setTimeout(() => {
        copy.textContent = 'Copy link';
      }, 1800);
    } catch {
      const url = document.createElement('input');
      url.readOnly = true;
      url.setAttribute('aria-label', 'Link to this page');
      url.value = href;
      copy.replaceWith(url);
      url.select();
    }
    return;
  }
  // Remember where a list was, so its back link returns to the same row.
  const [list] = location.hash.slice(1).split('/');
  if (e.target.closest('#results a, .logs a') && list in listScroll) listScroll[list] = scrollY;
  returning = Boolean(e.target.closest('a.back'));
  const topic = e.target.closest('[data-topic]');
  if (topic) openTopic(topic.dataset.topic);
  if (e.target.id === 'retry') router();
});
const listScroll = { models: 0, prints: 0 };
let returning = false;
function router() {
  revision++;
  closeChoices(false);
  activeViewer?.dispose();
  activeViewer = null;
  recheckAccess = null;
  if (movie) {
    URL.revokeObjectURL(movie);
    movie = null;
  }
  if (drawer.open) drawer.close();
  if (light.open) light.close();
  const [view = 'home', id, media] = location.hash.slice(1).split('/').filter(Boolean);
  switch (view) {
    case 'home':
      overview();
      break;
    case 'models':
      list();
      break;
    case 'prints':
      historyPage();
      break;
    case 'filaments':
      filamentPage(id);
      break;
    case 'play':
      playPage(id, media);
      break;
    case 'model':
      modelPage(byId.get(id), media);
      break;
    case 'print':
      printPage(findPrint(id), media);
      break;
    case 'compare':
      factsPage('Compare prints', lab.rows.length && labCompare(prints, lab, (id || '').split('+').filter(Boolean)));
      break;
    case 'waste':
      factsPage('Waste', lab.rows.length && labWaste(prints, lab));
      break;
    case 'failures':
      factsPage('Failure test', lab.foresight && labFailures(prints, lab));
      break;
    case 'desk':
      if (desk) desk.page();
      else if (offline) missing();
      else deskLogin();
      break;
    case 'requests':
      requests(id, '', media);
      break;
    default:
      missing();
  }
  bindSpins(main, byId);
  if (!offline) fillPictures();
  desk?.paint();
  for (const link of document.querySelectorAll('nav a,.request')) {
    const key = link.hash.slice(1);
    if ([key, key.slice(0, -1)].includes(view)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#discuss').hidden = !topics.includes(active);
  window.scrollTo(0, (returning && listScroll[view]) || 0);
  returning = false;
  main.focus({ preventScroll: true });
}
// No page links here for a visitor. Whoever opens the address by hand gets a way to sign in instead of a dead end.
async function deskLogin() {
  title('Sign in');
  active = null;
  main.innerHTML = '<div class="empty" id="desk-login"><p>Checking your access…</p></div>';
  const box = $('#desk-login');
  const show = (head, text, buttons) => {
    if (!box.isConnected || desk) return;
    box.innerHTML = `<h1>${head}</h1><p>${text}</p><div class="actions">${buttons.map(([label], i) => `<button class="${i ? 'link' : 'btn'}" data-login="${i}">${label}</button>`).join('')}</div><a href="#home">Return to Print Lab</a>`;
    for (const button of box.querySelectorAll('[data-login]')) button.onclick = buttons[button.dataset.login][1];
  };
  try {
    const kit = await session(), me = await fetch('/_kitshn/me').then((r) => r.json());
    if (me.canControl) {
      await findDesk();
      if (!desk) throw Error('The desk did not open');
    } else if (!me.signedIn) show('Sign in to continue', 'This page is for the owner of Print Lab.', [['Sign in', () => kit.login()]]);
    else if (await canUpgrade(kit, me)) show('Finish signing in', 'Kitshn needs your passkey to open this page.', [['Continue with passkey', passkeyLogin], ['Sign out', () => kit.logout()]]);
    else show('No access', 'You are signed in, but this page is only for the owner of Print Lab.', [['Sign out', () => kit.logout()]]);
  } catch {
    show('Could not check your access', 'Check your connection and try again.', [['Try again', router]]);
  }
}
// A visitor's page never mentions the owner's part. It loads only for a signed-in controller.
let finding = null;
const findDesk = () => (finding ||= loadDesk().finally(() => (finding = null)));
async function loadDesk() {
  const me = await fetch('/_kitshn/me').then((r) => r.json());
  if (!me.canControl || desk) return;
  const { openDesk } = await import('./desk.js');
  desk = openDesk({ kit: await session(), me, main, router, title, find: findPrint, archived: (id) => catalog.prints.some((p) => p.id === id), refresh: refreshFacts, closed: () => (desk = null) });
  await desk.ready;
  if (location.hash.startsWith('#desk')) router();
  else desk?.paint();
}
async function useFacts(rows) {
  const gone = await labGone(catalog.prints, rows);
  lab = { rows, foresight: rows.find((r) => r.type === 'foresight') || null };
  prints = labMerge(catalog.prints, rows, gone);
}
async function refreshFacts() {
  const rows = await labLoad().catch(() => null);
  if (!rows || JSON.stringify(rows) === JSON.stringify(lab.rows)) return;
  await useFacts(rows);
  if (/^#(prints?|compare|waste|failures|home)?(\/|$)/.test(location.hash || '#home')) {
    const at = scrollY;
    router();
    scrollTo(0, at);
  }
}
async function pollNow() {
  if (document.hidden) return;
  now = await labNow().catch(() => now);
  for (const box of main.querySelectorAll('[data-now]')) box.innerHTML = labNowStrip(now);
}
function resume(key) {
  let hash = key;
  if (key.startsWith('model-')) hash = 'model/' + key.slice(6);
  if (key.startsWith('print-')) hash = 'print/' + key.slice(6);
  for (const p of prints)
    for (const m of p.media) if ('media-' + p.id + '-' + m.id === key) hash = 'print/' + p.id + '/' + m.id;
  history.replaceState(null, '', (offline ? '' : '/') + '#' + hash);
}
try {
  // The archive never waits long for the facts. If they are late, the page adds them when they arrive.
  const facts = offline ? Promise.resolve([]) : Promise.all([labLoad(), labNow().then((x) => (now = x))]).then(([rows]) => rows).catch(() => []);
  catalog = await fetch('/catalog.json').then((r) => r.json());
  ({ prints, sources, models } = catalog);
  materials = indexFilaments(catalog.filaments);
  for (const m of models)
    for (const area of m.areas || []) area.paints = materials.choices.get(area.filament).paints;
  topics = topicsFor(models, prints);
  const rank = [
    'daybreak',
    'superbloom',
    'assembly-line',
    'candlelight',
    'switchback',
    'gear-train',
    'picker',
    'daisy-chain',
  ];
  const order = (x) => (rank.includes(x.id) ? rank.indexOf(x.id) : rank.length);
  models = models.map((m) => ({ ...m, status: statusFor(m.id, prints) })).sort((a, b) => order(a) - order(b));
  byId = new Map(models.map((m) => [m.id, m]));
  const published = models.filter((m) => sources[m.source].standalone);
  const workshop = models.filter((m) => !published.includes(m));
  // What came off the printer last leads the catalog. The records are newest first.
  const latest = (x) => prints.findIndex((p) => x.id in p.outcomes);
  const designs = [...published, ...catalog.linked].sort((a, b) => latest(a) - latest(b));
  cards = [...designs, ...workshop];
  requestChoices = new Map(
    models.map((m) => [m.id, { path: 'model/' + m.id, label: [m.name, m.device, physicalSize(m), m.variant].filter(Boolean).join(' · ') }]),
  );
  for (const design of catalog.linked) {
    requestChoices.set(design.id, {
      path: 'print/' + design.printId,
      label: design.name + ' · ' + design.variant,
      design,
    });
  }
  const early = await Promise.race([facts, new Promise((r) => setTimeout(r, 350, null))]);
  if (early) await useFacts(early);
  const query = new URLSearchParams(location.search);
  const key = query.get('discuss');
  if (query.has('play')) history.replaceState(null, '', '/#play' + (query.get('play') && '/' + query.get('play')));
  if (topics.includes(key)) resume(key);
  router();
  if (topics.includes(key)) openTopic(key);
  window.addEventListener('hashchange', () => {
    const stay = behind === location.hash;
    behind = undefined;
    if (!stay) router();
  });
  // Forward to a desk that was closed. Its address differs before the #, and then there is no hashchange.
  window.addEventListener('popstate', () => {
    if (history.state?.play && !$('dialog.play')) router();
  });
  // The mark on a card goes straight to the desk, in the color that the card shows.
  // The card would take the press for the start of a turn.
  main.addEventListener('pointerdown', (e) => e.target.closest('.play-mark') && e.stopPropagation(), true);
  main.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || !e.target.closest('.play-mark')) return;
    e.preventDefault();
    location.hash = e.target.closest('a').hash.replace('#model/', '#play/');
  });
  account();
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      if (recheckAccess) recheckAccess();
      else router();
    }
  });
  document.addEventListener('visibilitychange', () => {
    recheckAccess?.();
    if (!offline) pollNow();
  });
  if (!offline) {
    if (!early) facts.then(() => refreshFacts());
    setInterval(pollNow, 60000);
    setInterval(() => document.hidden || refreshFacts(), 300000);
    findDesk().catch(() => {});
  }
  $('.skip').onclick = (e) => {
    e.preventDefault();
    main.focus();
  };
} catch (e) {
  main.innerHTML = '<div class="empty"><h1>Archive unavailable</h1><a href="/">Reload</a></div>';
  console.error(e);
}
