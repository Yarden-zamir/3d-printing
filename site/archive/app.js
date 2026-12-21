import { result, statusFor, fullDate, elapsed, matches, topicsFor } from './core.js';
import { session, $, esc, stamp, wireForm, removeButton, notice, sameWriter } from './forms.js';
import { archive, comments } from './origins.js';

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
let catalog, prints, models, sources, byId, topics, requestChoices;
let active = 'home',
  label = 'Overview',
  revision = 0,
  movie = null,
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
  `<button class="btn alt comments" data-topic="${topic}">${icon('chat')}${caption}</button>`;
const permalink = '<button class="text-link" data-copy>Copy link</button>';
const findPrint = (id) => prints.find((p) => p.id === id);
const back = (url, copy) => `<a href="#${url}" class="back">${icon('back', 17)}${copy}</a>`;
function art(m, loading = 'lazy') {
  if (!m) return '<span class="no-image">No image yet</span>';
  return `<img src="/${m.image}" alt="${esc(m.name)} · ${esc(m.variant)} render" loading="${loading}" decoding="async">`;
}
function tile(m, i) {
  return `<a class="model" href="#model/${m.id}">
    <div class="art ${m.mm[0] > m.mm[1] ? 'landscape' : ''}">${art(m, i < 6 ? 'eager' : 'lazy')}<span class="corner">${icon('link')}</span></div>
    <div class="caption"><h3>${esc(m.name)}${badge(m.status, true)}</h3>
    <p>${esc(m.device)} <i>·</i> ${esc(['Inset', 'Raised', 'Fit tests', 'Study'].includes(m.series) ? m.variant : m.series)}</p></div>
  </a>`;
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
    </div>
    <a class="stage" aria-label="Inspect the Daybreak model" href="#model/daybreak">
      <span class="disc"></span><span class="orbit"></span>
      <img src="/models/daybreak.webp" fetchpriority="high" alt="Red Daybreak Pixel 9a case with a raised, wavy sunburst">
      <span class="annotation">PIXEL 9A &nbsp; / &nbsp; 01</span>
    </a>
  </section>`;
}
function logCard(p) {
  const m = p.media[0],
    photo = m?.poster || m?.file;
  return `<article class="log">
    <a href="#print/${p.id}" class="photo${m?.id === 'illustration' ? ' illustration' : ''}" aria-label="View ${esc(p.title)}">${photo ? `<img loading="lazy" src="/${photo}" alt="${esc(m.caption)}">` : art(byId.get(Object.keys(p.outcomes)[0]))}</a>
    <div><div class="meta">${printResult(p)} ${fullDate(p.date)}</div>
    <h3><a href="#print/${p.id}">${esc(p.title)}</a></h3><p>${esc(p.summary)}</p>
    <a class="text-link" href="#print/${p.id}">View print ${icon('arrow')}</a></div>
  </article>`;
}
function overview() {
  title('Overview');
  active = 'home';
  const picks = [
    'daybreak',
    'superbloom',
    'assembly-line',
    'candlelight',
    'switchback',
    'two-to-one-d2',
    'picker',
    'fern',
    'belt-drive',
    'daisy-chain',
    'stardust',
    'hearth',
  ];
  const selection = picks
    .map((k) => byId.get(k))
    .filter(Boolean)
    .slice(0, 10);
  main.innerHTML =
    hero() +
    `<section class="block home-catalog">
    <div class="heading"><h2>Model catalog <sup>${models.length}</sup></h2><a class="text-link" href="#models">All models ${icon('arrow')}</a></div>
    <div class="grid">${selection.map(tile).join('')}</div></section>
    <section class="block"><div class="heading"><h2>Print history <sup>${prints.length}</sup></h2><a href="#prints" class="text-link">All prints ${icon('arrow')}</a></div>
    <div class="logs">${prints.slice(0, 2).map(logCard).join('')}</div></section>${discussion()}`;
}
function options(values, value = '') {
  return values
    .map((v) => `<option ${v === value ? 'selected' : ''} value="${esc(v)}">${esc(v)}</option>`)
    .join('');
}
function list() {
  title('Model catalog');
  active = 'models';
  const f = filterState;
  main.innerHTML = `<section class="block page"><div class="heading"><h1>Model catalog <sup>${models.length}</sup></h1>${discussion()}</div>
    <div class="filter">
      <label class="search">${icon('find', 20)}<input type="search" aria-label="Search models" placeholder="Search designs, devices, themes…" value="${esc(f.query)}"></label>
      <select id="device" aria-label="Object type"><option value="">All types</option>${options([...new Set(models.map((m) => m.device))], f.device)}</select>
      <select id="series" aria-label="Series"><option value="">All series</option>${options([...new Set(models.map((m) => m.series))].sort(), f.series)}</select>
    </div>
    <div class="states"><div class="pills">${['', 'printed', 'failed', 'unprinted'].map((v) => `<button data-state="${v}" aria-pressed="${v === f.state}">${v ? badge(v) : 'All'}</button>`).join('')}</div><small id="counter" aria-live="polite"></small></div>
    <div class="grid" id="results"></div></section>`;
  function update() {
    const found = models.filter(
      (m) => matches(m, f.query, f.device, f.state) && (!f.series || m.series === f.series),
    );
    $('#counter').textContent = found.length + ' of ' + models.length;
    $('#results').innerHTML =
      found.map(tile).join('') ||
      `<div class="empty"><h3>No matching models</h3><button class="link" id="reset">Clear filters</button></div>`;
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
  for (const key of ['device', 'series'])
    $('#' + key).onchange = (e) => {
      f[key] = e.target.value;
      update();
    };
  for (const btn of document.querySelectorAll('[data-state]'))
    btn.onclick = () => {
      $('.pills [aria-pressed=true]').setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-pressed', 'true');
      f.state = btn.dataset.state;
      update();
    };
  update();
}
function historyPage() {
  title('Print history');
  active = 'prints';
  main.innerHTML = `<section class="block page"><div class="heading"><h1>Print history <sup>${prints.length}</sup></h1>${discussion()}</div>
  <p class="lead">Every recorded attempt, including the ones that taught us what to change.</p>
  <div class="logs">${prints.map(logCard).join('')}</div></section>`;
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
  const note = [source.change && esc(source.change), source.creditUrl && external(source.creditUrl, source.creditTitle)]
    .filter(Boolean).join(' ');
  return `<div class="source"><h3>${heading}</h3><strong>${external(source.url, source.title)}</strong>
    <p>${esc(source.by)} · ${external(source.licenseUrl, source.license)}</p>${note ? `<p>${note}</p>` : ''}</div>`;
}
function modelPage(m) {
  if (!m) return missing();
  title(m.name + ' · ' + m.variant);
  active = 'model-' + m.id;
  const source = sources[m.source],
    records = prints.filter((p) => m.id in p.outcomes);
  const related = models
    .filter((x) => x !== m && (x.name === m.name || x.series === m.series))
    .sort((a, b) => Number(b.name === m.name) - Number(a.name === m.name))
    .slice(0, 5);
  main.innerHTML =
    back('models', 'Model catalog') +
    `<section class="detail">
  <div><button class="model-full" id="zoom" aria-label="Enlarge the render">${art(m, 'eager')}<span>${icon('expand', 21)}</span></button>
  <div class="caption-line"><p class="footnote">Render · Preview colors are illustrative</p>${permalink}</div></div>
  <div class="copy"><div class="meta">${badge(m.status)} <span>${esc(m.series)}</span></div>
  <h1>${esc(m.name)}</h1><p class="lead">${esc(m.description)}</p>
  ${terms([
    ['Object', m.device],
    ['Variant', m.variant],
    ['Dimensions', m.mm.join(' × ') + ' mm'],
    ['Slice estimate', m.estimate ? elapsed(m.estimate.minutes) + ' · ' + m.estimate.grams + ' g' : null],
  ])}
  <div class="actions"><a class="btn" href="#requests/${m.id}">${icon('plus')}Request this model</a>${discussion()}</div>
  ${credits(source)}</div></section>
  ${records.length ? `<section class="block"><div class="heading"><h2>Print history</h2></div><div class="logs">${records.map(logCard).join('')}</div></section>` : ''}
  ${related.length ? `<section class="block"><div class="heading"><h2>Related models</h2></div><div class="grid">${related.map(tile).join('')}</div></section>` : ''}`;
  $('#zoom').onclick = () => zoom(m.image, m.name + ' render');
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
  active = explicit ? 'media-' + p.id + '-' + id : 'print-' + p.id;
  title(p.title + (explicit ? ' · ' + media.id : ''));
  const entries = Object.entries(p.outcomes);
  const local = entries.filter(([key]) => byId.has(key));
  const published = entries.filter(([key]) => sources[key]?.standalone);
  main.innerHTML =
    back('prints', 'Print history') +
    `<section class="detail print-detail">
    <div><figure class="feature${media?.id === 'illustration' ? ' illustration' : ''}">${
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
    <div class="copy"><div class="meta">${printResult(p)}<span>${fullDate(p.date)}</span></div>
    <h1>${esc(p.title)}</h1><p class="lead">${esc(p.story)}</p>
    ${terms([
      ['Printer', p.printer],
      ['Material', p.material],
      ['Setup', p.setup],
      ['Elapsed', p.duration],
      ['Studio estimate', p.weight ? p.weight + ' g of filament' : ''],
    ])}
    ${local.length ? `<h3>On this plate</h3><div class="plate-list">${local
      .map(([key, outcome]) => {
        const m = byId.get(key);
        return `<a href="#model/${m.id}">${art(m)}<b>${esc(m.name)}</b>${badge(outcome)} ${icon('arrow')}</a>`;
      })
      .join('')}</div>` : ''}
    ${published.map(([key, outcome]) => `
      ${credits(sources[key], 'Published design' + (entries.length > 1 ? ' ' + badge(outcome) : ''))}
      <a class="text-link repeat" href="#requests/${key}">${icon('plus')}Request this model</a>`).join('')}
    <div class="actions">${discussion('print-' + p.id, 'Discuss this print')}${permalink}</div>
    </div></section>`;
  if ($('.image-open')) $('.image-open').onclick = () => zoom(media.file, media.caption);
  if ($('video')) loadFilm(media.file, explicit);
}
let recheckAccess;
async function requests(id, status = '') {
  recheckAccess = null;
  title('Print requests');
  active = null;
  if (offline) {
    const path = requestChoices.has(id) ? 'requests/' + id : 'requests';
    main.innerHTML = `<section class="page request-page"><h1>Print requests</h1>
      <p class="lead">This offline copy is read-only. Sign in with Kitshn on the live site to request a print.</p>
      <div class="actions">${external(archive + '/#' + path, 'Open Print Lab online')}
      <a href="#models">Browse offline</a></div></section>`;
    return;
  }
  const ticket = ++revision;
  main.innerHTML = `<section class="page request-page"><p class="kicker">Family and friends</p><h1>Print requests</h1>
   <p class="lead">Suggest a model or describe something new. Yarden reviews each request before printing.</p>
   <div id="access"><p role="status">Checking access…</p></div></section>`;
  const box = $('#access');
  // Invalidate an unfinished history request before a hidden tab can change identity.
  recheckAccess = () => {
    if (!box.isConnected) return;
    if (document.hidden) {
      revision++;
      box.hidden = true;
    } else requests(id);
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
    if (!me.signedIn || !me.canUse) {
      box.innerHTML = `<div class="box"><h2>${me.signedIn ? 'Access needed' : 'Sign in to request a print'}</h2>
       <p>This space is for family and friends with Kitshn use access. Everyone can explore the catalog.</p>
       <div class="actions"><button class="btn" id="sign">${me.signedIn ? 'Sign out' : 'Sign in with Kitshn'} ${icon('arrow')}</button>
       <a class="text-link" href="#models">Explore models ${icon('arrow')}</a></div></div>`;
      $('#sign').onclick = () => (me.signedIn ? kit.logout() : kit.login());
      return;
    }
    const rows = kit.collection('requests');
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
    box.innerHTML = `<form class="box">
      <label>Model<select name="model"><option value="">A new idea</option>${[...requestChoices].map(([key, choice]) => `<option value="${key}" ${key === id ? 'selected' : ''}>${esc(choice.label)}</option>`).join('')}</select></label>
      <label>What do you have in mind?<textarea name="details" required maxlength="1000" placeholder="Tell me about the size, color or use. A model link helps, too."></textarea></label>
      <div class="sub">Only you and the archive’s managers can read your request.</div><p role="status">${esc(status)}</p>
      <div class="actions"><button class="btn" type="submit">Send request ${icon('arrow')}</button><button class="link" id="out" type="button">Sign out</button></div></form>
      <h2>${me.canControl ? 'Recent requests' : 'Your requests'}</h2><section id="requests"></section>`;
    $('#out').onclick = () => kit.logout();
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
        if (details && (!model || requestChoices.has(model))) return { model, details };
      },
      refresh,
    );
    for (const row of entries) {
      const article = document.createElement('article'),
        choice = requestChoices.get(row.model);
      article.className = 'post';
      article.innerHTML = `<b>${choice ? `<a href="#${choice.path}">${esc(choice.label)}</a>` : row.model ? 'Unknown model' : 'New idea'}</b>
      <time>${stamp(row.at)}${me.canControl ? ' · Member ' + esc(row.by) : ''}</time><p>${esc(row.details)}</p>`;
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
  const topic = e.target.closest('[data-topic]');
  if (topic) openTopic(topic.dataset.topic);
  if (e.target.id === 'retry') router();
});
function router() {
  revision++;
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
    case 'model':
      modelPage(byId.get(id));
      break;
    case 'print':
      printPage(findPrint(id), media);
      break;
    case 'requests':
      requests(id);
      break;
    default:
      missing();
  }
  for (const link of document.querySelectorAll('nav a,.request')) {
    const key = link.hash.slice(1);
    if ([key, key.slice(0, -1)].includes(view)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#discuss').hidden = !active;
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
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
  catalog = await fetch('/catalog.json').then((r) => r.json());
  ({ prints, sources, models } = catalog);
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
  requestChoices = new Map(models.map((m) => [
    m.id,
    { path: 'model/' + m.id, label: [m.name, m.device, m.variant].join(' · ') },
  ]));
  for (const p of prints) {
    for (const key of Object.keys(p.outcomes)) {
      if (!requestChoices.has(key) && sources[key]?.standalone)
        requestChoices.set(key, { path: 'print/' + p.id, label: sources[key].title + ' · ' + sources[key].by });
    }
  }
  const key = new URLSearchParams(location.search).get('discuss');
  if (topics.includes(key)) resume(key);
  router();
  if (topics.includes(key)) openTopic(key);
  window.addEventListener('hashchange', router);
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      if (recheckAccess) recheckAccess();
      else router();
    }
  });
  document.addEventListener('visibilitychange', () => recheckAccess?.());
  $('.skip').onclick = (e) => {
    e.preventDefault();
    main.focus();
  };
} catch (e) {
  main.innerHTML = '<div class="empty"><h1>Archive unavailable</h1><a href="/">Reload</a></div>';
  console.error(e);
}
