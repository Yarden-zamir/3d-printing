import { esc, stamp, notice, sameWriter } from './forms.js';
import { labTime } from './lab.js';
import { orderId, orderState, pcState } from './desk-state.js';

// The owner's part. app.js loads it only for a signed-in controller, and the server checks every read and write again.
// It never moves the printer.
const WORDS = {
  result: 'Result', defect: 'Defect', fit: 'Fit', note: 'Note', plate: 'Plate is empty', answer: 'Answer', hide: 'Hide',
  show: 'Show again', publish: 'Publish', unpublish: 'Take back', idea: 'Make an idea', decline: 'Decline',
};
const RESULTS = { finished: 'Good', incident: 'Usable, with a problem', failed: 'Failed' };
const KIND = { result: 'Result', defect: 'Defect', fit: 'Fit', note: 'Note' };
const clock = (at) => stamp(typeof at === 'number' ? at : Date.parse(at));
const kindName = (k) => { const w = String(k || 'event').replace(/[-_]/g, ' '); return w[0].toUpperCase() + w.slice(1); };

export function openDesk({ kit, me, main, router, title, facts, refresh, closed }) {
  const store = `orders.${me.leafId}.${me.principalId}`;
  let rows = new Map(), orders = [], requests = null, skew = 0, dead = false, busy = null, loaded = false, shown = '';
  const mine = new Map(); // id → what this page sent and the server has not listed yet
  const previews = new Map();
  const collection = Object.fromEntries(['desk', 'orders', 'requests', 'previews', 'prints', 'pictures'].map((n) => [n, kit.collection(n)]));
  const nav = document.createElement('a');
  nav.href = '#desk';
  nav.textContent = 'Desk';
  document.querySelector('nav').append(nav);

  async function all(name, options = {}) {
    const out = [];
    let cursor;
    do {
      const page = await collection[name].list({ limit: 200, ...options, ...(cursor && { cursor }) });
      out.push(...page.rows);
      cursor = page.cursor;
    } while (cursor);
    return out;
  }
  // Only the ID and the kind stay in this tab. The words of a note never do.
  const remember = () => sessionStorage.setItem(store, JSON.stringify([...mine].filter(([, o]) => o.sent !== 'failed').map(([id, o]) => ({ id, kind: o.data.kind, subject: o.data.subject }))));
  for (const o of JSON.parse(sessionStorage.getItem(store) || '[]')) mine.set(o.id, { data: { kind: o.kind, subject: o.subject }, sent: 'unsure', lost: true });

  function close() {
    if (dead) return;
    dead = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', wake);
    nav.remove();
    rows = new Map();
    orders = [];
    requests = null;
    previews.clear();
    for (const box of document.querySelectorAll('[data-desk]')) box.replaceChildren();
    closed();
    if (location.hash.startsWith('#desk')) router();
  }
  async function load() {
    if (dead) return;
    if (busy) return busy;
    busy = (async () => {
      const current = await kit.me();
      if (!sameWriter(current, me) || !current.canControl) return close();
      if (current.recovery?.serverTime) skew = current.recovery.serverTime - Date.now();
      const [desk, open] = await Promise.all([all('desk'), all('orders', { sort: 'createdAt', dir: 'desc' })]);
      if (dead) return;
      rows = new Map(desk.map((r) => [r.id, r.data]));
      orders = open;
      for (const o of open) mine.delete(o.id);
      for (const [id, o] of mine) if (rows.has('order-' + id)) mine.delete(id);
        // The list is the proof: a row that is not in it did not arrive.
        else if (o.sent === 'unsure' && o.lost) mine.set(id, { ...o, sent: 'failed' });
      remember();
      loaded = true;
      main.classList.remove('desk-away');
    })();
    try {
      await busy;
    } catch (e) {
      if ([401, 403].includes(e?.status)) close();
      else throw e;
    } finally {
      busy = null;
    }
  }
  async function send(kind, subject, more = {}) {
    const data = Object.fromEntries(Object.entries({ kind, subject, ...more }).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const id = orderId();
    mine.set(id, { data, sent: 'sending' });
    remember();
    repaint();
    return deliver(id);
  }
  // The same ID again is the same order, so a retry can never count twice.
  async function deliver(id) {
    const o = mine.get(id);
    o.sent = 'sending';
    repaint();
    try {
      await collection.orders.add(o.data, { id });
      o.sent = 'saved';
      if (o.data.kind === 'hide') await vanish(o.data.subject).catch(() => { o.why = 'Saved, but this page could not remove it yet. The PC will do it.'; });
      await load();
    } catch (e) {
      if (e?.code === 'exists') { o.sent = 'saved'; await load().catch(() => {}); }
      else if (e?.status >= 400 && e.status < 500) { o.sent = 'failed'; o.why = notice(e); }
      else o.sent = 'unsure';
    }
    if (!dead) { remember(); repaint(); }
    return o.sent === 'saved';
  }
  // Hiding must not wait for the PC. The order is saved first, so the PC does not bring the record back.
  // Rows are the same ones that the PC would leave, so its next pass agrees with them.
  async function vanish(subject) {
    const jobs = [...rows.values()].filter((r) => r.type === 'job' && (r.job === subject || r.design === subject));
    const gone = (e) => { if (e?.status !== 404 && e?.code !== 'exists') throw e; };
    for (const j of jobs) {
      if (j.record) await collection.prints.add({ type: 'gone', record: j.record }, { id: 'gone-' + j.record }).catch(gone);
      await collection.prints.delete(j.job).catch(gone);
      for (const p of await all('pictures', { where: { print: j.job } })) await collection.pictures.delete(p.id).catch(gone);
      const now = await collection.prints.get('now').catch(() => null);
      if (now?.data.print === j.job) await collection.prints.delete('now').catch(gone);
    }
    await refresh();
  }

  const pc = () => pcState(rows.get('pc'), Date.now() + skew);
  const every = () => [
    ...[...mine].map(([id, o]) => ({ id, data: o.data, sent: o.sent, why: o.why, lost: o.lost, at: Date.now() + skew })),
    ...orders.map((r) => ({ id: r.id, data: r.data, at: r.createdAt, by: r.createdBy })),
  ].map((o) => ({ ...o, ...orderState({ sent: o.sent, receipt: rows.get('order-' + o.id), pc: pc(), mine: !o.by || o.by === me.principalId }) }));
  const pendingFor = (subject, kind) => every().find((o) => o.data.subject === subject && o.data.kind === kind && !['done', 'refused', 'failed'].includes(o.state));
  const label = (o) => { const d = o.data; const v = d.kind === 'result' ? RESULTS[d.value] : d.value?.startsWith('picture:') ? 'a picture' : d.value; return `${WORDS[d.kind] || d.kind}${v ? ': ' + v : ''}`; };
  const STATE = { sending: 'Sending', unsure: 'Not confirmed', failed: 'Not sent', offline: 'PC offline', waiting: 'Waiting', done: 'Done', refused: 'Refused' };
  function log(list, named) {
    if (!list.length) return '';
    return `<ul class="desk-state">${list.map((o) => `<li data-order="${esc(o.id)}"><span class="${o.state === 'done' ? 'done' : ['refused', 'failed', 'unsure'].includes(o.state) ? 'refused' : o.state === 'offline' ? 'off' : ''}">${STATE[o.state]}</span> · ${esc(label(o))}${named ? ' · ' + esc(rows.get('job-' + o.data.subject)?.title || '') : ''}<br><span class="sub">${esc(o.why || o.text)}${o.state === 'offline' && o.since ? ` Offline since ${clock(o.since)}.` : ''} ${clock(o.at)}</span>${o.state === 'unsure' && !o.lost ? ` <button class="link" data-again="${esc(o.id)}">Send again</button>` : ''}</li>`).join('')}</ul>`;
  }
  const button = (kind, subject, value, text, { on = false, base, main: big = false } = {}) =>
    `<button type="button" data-do="${kind}" data-subject="${esc(subject)}"${value !== undefined ? ` data-value="${esc(value)}"` : ''}${base ? ` data-base="${esc(base)}"` : ''}${on ? ' aria-pressed="true"' : ''}${big ? ' class="main"' : ''}${pendingFor(subject, kind)?.data.value === value && pendingFor(subject, kind) ? ' disabled' : ''}>${esc(text)}</button>`;

  function pcLine() {
    const s = pc(), row = rows.get('pc');
    const held = s.held === 'unknown' ? 'The PC does not know your ID yet, so it applies nothing you send. Copy the ID below into its setup.' : s.held === 'same' ? 'The PC signs in with your own account. It cannot tell your orders from its own, so it applies none. Give it its own account.' : '';
    return `<p><b>${s.online ? 'The PC is online.' : s.since ? `PC offline since ${clock(s.since)}.` : esc(s.text)}</b> ${s.online ? 'Last report ' + clock(s.since) + '.' : 'What you send waits until it is back.'}</p>${held ? `<p class="desk-alert">${held}</p>` : ''}`;
  }
  function machineBox() {
    const m = rows.get('pc')?.machine;
    if (!m || m.link === 'never') return '<p class="unknown">The printer has not reported yet.</p>';
    const live = pc().online && m.link === 'live';
    const names = { printing: 'Printing', paused: 'Paused', preparing: 'Getting ready', finished: 'Finished', idle: 'Idle', failed: 'Failed' };
    const temps = Object.entries(m.temps || {}).map(([k, v]) => { const t = v && typeof v === 'object' ? v.now ?? v.actual ?? v.current : v; return Number.isFinite(t) ? `${esc(k)} ${Math.round(t)} °C` : ''; }).filter(Boolean).join(' · ');
    return `<p>${live ? '' : `<b>Last known, ${m.at ? clock(m.at) : 'time unknown'}.</b> `}${esc(names[m.state] || 'State unknown')}${m.title ? ': ' + esc(m.title) : ''}${m.percent !== undefined && ['printing', 'paused'].includes(m.state) ? ` · ${m.percent}%` : ''}${m.layer !== undefined && m.layers ? ` · layer ${m.layer} of ${m.layers}` : ''}${live && m.remaining_s ? ` · ${labTime(m.remaining_s)} left` : ''}</p>
      ${temps ? `<p class="sub">${temps}</p>` : ''}
      ${(m.problems || []).map((p) => `<div class="desk-alert"><b>${esc(p.text || 'The printer reports a problem.')}</b>${p.action ? `<p>${esc(p.action)}</p>` : ''}</div>`).join('')}
      ${m.look ? `<p class="desk-alert">${esc(m.look)}</p>` : ''}
      ${['printing', 'paused', 'preparing'].includes(m.state) ? '<p class="sub">To change this print, open Bambu Handy or use the printer panel. This site cannot do it.</p>' : ''}`;
  }

  function panel(row) {
    const id = row.job, over = ['finished', 'failed', 'cancelled', 'unknown'].includes(row.status);
    const choices = rows.get('choices') || { fits: [], defects: [] };
    const own = every().filter((o) => o.data.subject === id);
    const advice = row.advice;
    return `<section class="desk" aria-label="Only you see this"><p class="kicker">Only you see this</p><h2>Your notes and decisions</h2>
      ${!pc().online || pc().held ? pcLine() : ''}
      ${advice ? `<div class="desk-alert"><b>${esc(advice.by)}: ${advice.alarm === true ? 'alarm' : advice.alarm === false ? 'no alarm' : 'no yes or no'}</b><p>${advice.p !== undefined ? `Chance to fail ${Math.round(advice.p * 100)}%${advice.range?.length === 2 ? ` (${Math.round(advice.range[0] * 100)}% to ${Math.round(advice.range[1] * 100)}%)` : ''}${advice.basis ? `, from ${advice.basis.failed} failures in ${advice.basis.prints} prints` : ''}. ` : ''}${(advice.tests || []).map((t) => `${t.false_alarms ?? '?'} false alarms in ${t.finished ?? '?'} good prints of the test.`).join(' ')} A prediction, not a fact.</p>${(advice.look || []).length ? `<ul>${advice.look.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : ''}
      ${over ? `<h3>How did it come out?</h3><div class="desk-row">${Object.entries(RESULTS).map(([v, t]) => button('result', id, v, t, { on: row.result === v, base: row.result })).join('')}</div>
      <h3>Does it fit?</h3><div class="desk-row">${choices.fits.map((v) => button('fit', id, v, v[0].toUpperCase() + v.slice(1), { on: row.fit === v, base: row.fit })).join('')}</div>
      <h3>Defects</h3><div class="desk-row">${choices.defects.map((v) => button('defect', id, v, v[0].toUpperCase() + v.slice(1), { on: (row.defects || []).includes(v) })).join('')}</div>` : ''}
      <h3>Private note</h3><form data-note="${esc(id)}"><label class="sr" for="note-${esc(id)}">Note</label><textarea id="note-${esc(id)}" name="note" maxlength="2000" placeholder="Only you see notes."></textarea><div class="desk-row"><button type="submit">Save note</button></div></form>
      ${(row.events || []).length ? `<details class="desk-more"><summary>History (${row.events.length})</summary><ul class="desk-state">${row.events.map((e) => `<li><b>${esc(KIND[e.kind] || kindName(e.kind))}</b> · ${clock(e.at)}<br>${esc(e.text)}</li>`).join('')}</ul></details>` : ''}
      <h3>What visitors see</h3>
      ${row.hidden || row.design_hidden ? `<p><b>Hidden.</b> Visitors see nothing of this print.${row.record ? ' Its story and pictures are still in the published archive until the next release.' : ''}</p><div class="desk-row">${button('show', row.hidden ? id : row.design, undefined, row.hidden ? 'Show this print' : 'Show this design')}</div>`
        : `<p class="sub">Facts such as time, filament and result are public by themselves. Words and pictures wait for you.</p>
        ${row.words ? `<div class="box"><p class="lab-tag">${row.words.public ? 'Public words' : row.words.changed ? 'Changed since you published them' : 'Private words'}</p>${row.words.summary ? `<p><b>${esc(row.words.summary)}</b></p>` : ''}<p>${esc(row.words.story || '')}</p><div class="desk-row">${row.words.public ? button('unpublish', id, 'words', 'Take the words back') : button('publish', id, 'words', 'Publish these words', { base: row.words.sha, main: true })}</div></div>` : ''}
        ${(row.pictures || []).length ? `<div class="desk-pictures">${row.pictures.map((p) => `<figure><img data-preview="${esc(p.id)}" alt="${p.public ? 'Public picture' : 'Private picture'}"${previews.has(p.id) ? ` src="${esc(previews.get(p.id))}"` : ''}><div class="desk-row">${button(p.public ? 'unpublish' : 'publish', id, 'picture:' + p.sha, p.public ? 'Take back' : 'Publish')}</div></figure>`).join('')}</div>` : ''}
        ${row.film ? `<div class="desk-row">${row.film === 'chosen' ? '<p>Film chosen. It waits for a checked copy and a release.</p>' : button('publish', id, 'film', 'Choose the film for the next release')}</div>` : ''}
        <div class="desk-row">${button('hide', id, undefined, 'Hide this print')}${row.design ? button('hide', row.design, undefined, 'Hide every print of this design') : ''}</div>`}
      ${own.length ? '<h3>What you sent</h3>' + log(own) : ''}</section>`;
  }
  function page() {
    const [, id] = location.hash.slice(1).split('/');
    title('Desk');
    if (!loaded) { main.innerHTML = '<section class="page"><h1>Desk</h1><p role="status">Loading…</p></section>'; load().then(() => !dead && location.hash.startsWith('#desk') && page()).catch(() => { const s = main.querySelector('[role=status]'); if (s) s.textContent = 'Could not load. Check the connection.'; }); return; }
    if (id) {
      const row = rows.get('job-' + id);
      main.innerHTML = `<section class="page"><a class="back" href="#desk">Desk</a><h1>${esc(row?.title || 'This print is not here')}</h1>${row ? panel(row) : '<p>It may have a new name, or the PC has not reported it yet.</p>'}</section>`;
      return ready();
    }
    const jobs = [...rows.values()].filter((r) => r.type === 'job'), over = jobs.filter((r) => r.status === 'finished' && !r.result);
    const planned = jobs.filter((r) => ['planned', 'preparing'].includes(r.status)), hidden = jobs.filter((r) => r.hidden || r.design_hidden), words = jobs.filter((r) => !r.hidden && !r.design_hidden && ((r.words && !r.words.public) || (r.pictures || []).some((p) => !p.public)));
    const questions = [...rows.values()].filter((r) => r.type === 'question'), stock = rows.get('stock')?.spools || [], release = rows.get('release')?.waiting || [], done = rows.get('requests')?.done || {}, withheld = rows.get('withheld')?.places || [];
    const link = (r, extra = '') => `<li><a href="#desk/${esc(r.job)}"><b>${esc(r.title || r.job)}</b></a> <span class="sub">${r.at ? clock(r.at.length === 10 ? r.at + 'T12:00' : r.at).replace(/, 12:00$/, '') : ''}${extra}</span></li>`;
    const open = (requests || []).filter((r) => !done[r.id]);
    main.innerHTML = `<section class="page"><p class="kicker">Only you see this</p><h1>Desk</h1>
      <div class="desk"><h3>PC and printer</h3>${pcLine()}${machineBox()}
        <div class="desk-row">${button('plate', 'plate', undefined, 'The plate is empty')}</div><p class="sub">Look at the plate first. This only records a fact. It starts nothing.</p>${log(every().filter((o) => o.data.kind === 'plate').slice(0, 2))}</div>
      ${questions.length ? `<div class="desk"><h2>Questions for you</h2>${questions.map((q) => `<h3>${esc(q.text)}</h3>${(q.options || []).length ? `<div class="desk-row">${q.options.map((v) => button('answer', q.question, v, v)).join('')}</div>` : ''}<form data-answer="${esc(q.question)}"><label class="sr" for="a-${esc(q.question)}">Your answer</label><textarea id="a-${esc(q.question)}" name="note" maxlength="2000" placeholder="Or answer in your own words"></textarea><div class="desk-row"><button type="submit">Send answer</button></div></form>${log(every().filter((o) => o.data.subject === q.question))}`).join('')}</div>` : ''}
      ${over.length ? `<div class="desk"><h2>Results to add</h2><ul class="desk-state">${over.map((r) => link(r)).join('')}</ul></div>` : ''}
      ${planned.length ? `<div class="desk"><h2>Planned</h2><ul class="desk-state">${planned.map((r) => link(r, r.advice ? ` · ${r.advice.alarm ? 'a method gives an alarm' : 'has a prediction'}` : '')).join('')}</ul></div>` : ''}
      <div class="desk"><h2>Visitor requests</h2><p class="sub">An idea is only an idea. It slices and prints nothing. Visitors see no answer from here.</p>${requests === null ? '<p role="status">Loading…</p>' : open.length ? open.map((r) => `<article class="box"><p class="sub">${clock(r.createdAt)}${r.data.contact ? ' · Contact: ' + esc(r.data.contact) : ''}</p><p>${esc(r.data.details || r.data.modelUrl || r.data.model || 'No words')}</p><div class="desk-row">${button('idea', r.id, undefined, 'Make it an idea')}${button('decline', r.id, undefined, 'Decline')}</div>${log(every().filter((o) => o.data.subject === r.id))}</article>`).join('') : '<p>No open requests.</p>'}<p><a class="text-link" href="#requests">All requests and files</a></p></div>
      ${words.length ? `<div class="desk"><h2>Not public yet</h2><p class="sub">Words or pictures that you can publish.</p><ul class="desk-state">${words.map((r) => link(r)).join('')}</ul></div>` : ''}
      ${hidden.length ? `<div class="desk"><h2>Hidden</h2><ul class="desk-state">${hidden.map((r) => link(r)).join('')}</ul></div>` : ''}
      ${release.length ? `<div class="desk"><h2>Waits for a release</h2><ul class="desk-state">${release.map((r) => `<li><b>${esc(r.title)}</b>${(r.needs || []).map((n) => `<br><span class="sub">${esc(n)}</span>`).join('')}</li>`).join('')}</ul></div>` : ''}
      ${withheld.length ? `<div class="desk"><h2>Left out by the privacy check</h2><p class="sub">These words looked private, so visitors do not see them.</p><ul class="desk-state">${withheld.map((w) => `<li>${esc(typeof w === 'string' ? w : JSON.stringify(w))}</li>`).join('')}</ul></div>` : ''}
      ${stock.length ? `<div class="desk"><h2>Filament</h2><ul class="desk-state">${stock.map((s) => `<li>${s.hex ? `<svg class="lab-dot" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4.5" fill="${esc(s.hex)}"/></svg>` : ''}<b>${esc([s.brand, s.material, s.color].filter(Boolean).join(' '))}</b> <span class="sub">${s.slot ? 'Slot ' + esc(s.slot) + ' · ' : ''}${s.remaining !== undefined ? Math.round(s.remaining) + ' g left' + (s.measured ? ', ' + clock(s.measured) : '') : 'amount unknown'}</span></li>`).join('')}</ul></div>` : ''}
      <div class="desk"><h2>What you sent</h2>${log(every(), true) || '<p>Nothing in the last 7 days.</p>'}</div>
      <div class="desk"><h2>Your ID</h2><p class="sub">The PC accepts decisions only from this account.</p><p class="desk-id">${esc(me.principalId)}</p><div class="desk-row"><button type="button" data-copy>Copy</button><button type="button" data-out>Sign out</button></div></div></section>`;
    ready();
    if (requests === null) all('requests', { sort: 'createdAt', dir: 'desc' }).then((r) => { if (!dead) { requests = r; repaint(); } }).catch(() => {});
  }
  // Drafts and open sections survive a repaint.
  function repaint() {
    if (dead) return;
    const key = JSON.stringify([[...rows], every(), requests, Math.floor(Date.now() / 60e3)]);
    if (key === shown) return;
    const drafts = [...main.querySelectorAll('.desk textarea')].map((t) => [t.id, t.value]), focus = document.activeElement?.id, open = [...main.querySelectorAll('.desk-more')].map((d) => d.open), at = scrollY;
    if (location.hash.startsWith('#desk')) page(); else paint();
    for (const [id, value] of drafts) { const t = document.getElementById(id); if (t) t.value = value; }
    main.querySelectorAll('.desk-more').forEach((d, i) => (d.open = open[i]));
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    scrollTo(0, at);
    shown = key;
  }
  function paint() {
    if (dead || !loaded) return;
    for (const box of main.querySelectorAll('[data-desk]')) {
      const p = facts().rows.find((r) => r.type === 'print' && (r.record === box.dataset.desk || r.id === box.dataset.desk));
      const row = rows.get('job-' + (p?.id || box.dataset.desk)) || [...rows.values()].find((r) => r.type === 'job' && r.record === box.dataset.desk);
      box.innerHTML = row ? panel(row) : '';
    }
    ready();
  }
  function ready() {
    for (const b of main.querySelectorAll('[data-do]')) b.onclick = () => {
      const d = b.dataset;
      if (d.do === 'hide' && !d.sure) { d.sure = '1'; b.textContent = 'Confirm: hide it from visitors'; return; }
      b.disabled = true;
      send(d.do, d.subject, { value: d.value, base: d.base });
    };
    for (const b of main.querySelectorAll('[data-again]')) b.onclick = () => deliver(b.dataset.again);
    for (const f of main.querySelectorAll('form[data-note],form[data-answer]')) f.onsubmit = (e) => {
      e.preventDefault();
      const field = f.elements.note, text = field.value.trim();
      if (!text) return field.focus();
      field.value = '';
      send(f.dataset.note ? 'note' : 'answer', f.dataset.note || f.dataset.answer, { note: text }).then((ok) => {
        const now = document.getElementById(field.id);
        if (!ok && now && !now.value && ![...mine.values()].some((o) => o.data.note === text && o.sent === 'unsure')) now.value = text;
      });
    };
    const copy = main.querySelector('[data-copy]');
    if (copy) copy.onclick = () => navigator.clipboard.writeText(me.principalId).then(() => (copy.textContent = 'Copied'), () => (copy.textContent = 'Select the ID and copy it'));
    const out = main.querySelector('[data-out]');
    if (out) out.onclick = () => kit.logout();
    pictures();
  }
  async function pictures() {
    const missing = [...main.querySelectorAll('[data-preview]')].filter((i) => !previews.has(i.dataset.preview));
    for (const img of missing) {
      const row = await collection.previews.get(img.dataset.preview).catch(() => null);
      if (dead || !row) continue;
      previews.set(img.dataset.preview, row.data.data);
      for (const i of main.querySelectorAll(`[data-preview="${CSS.escape(img.dataset.preview)}"]`)) i.src = row.data.data;
    }
  }
  async function tick() {
    if (document.hidden || dead) return;
    await load().catch(() => {});
    repaint();
    if (!dead && [...orders].some((o) => !rows.has('order-' + o.id))) setTimeout(tick, 20000);
  }
  // Another account may be signed in after the tab was away. Nothing private stays on screen meanwhile.
  function wake() {
    if (document.hidden) main.classList.add('desk-away');
    else load().catch(() => {}).then(repaint);
  }
  const timer = setInterval(tick, 60000);
  document.addEventListener('visibilitychange', wake);
  return { ready: load(), page, paint };
}
