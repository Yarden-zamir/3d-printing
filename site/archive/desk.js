import { digest, fingerprint, html, stamp, notice, sameWriter } from './forms.js';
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
const count = (v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
const capital = (v) => String(v).slice(0, 1).toUpperCase() + String(v).slice(1);
const clock = (at) => stamp(typeof at === 'number' ? at : Date.parse(at));
const kindName = (k) => { const w = String(k || 'event').replace(/[-_]/g, ' '); return w[0].toUpperCase() + w.slice(1); };

export function openDesk({ kit, me, main, router, title, find, archived, refresh, closed }) {
  const store = `orders.${me.leafId}.${me.principalId}`;
  let rows = new Map(), orders = [], requests = null, skew = 0, dead = false, busy = null, loaded = false, shown = '';
  const mine = new Map(); // id → what this page sent and the server has not listed yet
  const previews = new Map(); // id → the picture on screen and the hash of its bytes
  // What each button of the last repaint does. A button carries only a random key, so markup from elsewhere can never act.
  let acts = new Map();
  const act = (does) => { const key = crypto.randomUUID(); acts.set(key, does); return key; };
  const jobs = () => [...rows.values()].filter((r) => r.type === 'job');
  const SEEN = 'Only people with control of this site see this';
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
    acts = new Map();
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
  // Every public row names the prints and designs that it tells about, so plans and the failure test go too. The PC writes them again without this print.
  async function vanish(subject) {
    const owner = rows.get('pc')?.owner, tag = (await digest(subject)).slice(0, 20);
    // The PC undoes a hide by anybody else, so this page does not begin one.
    if (owner && owner !== (await digest(me.principalId)).slice(0, 20)) return;
    const gone = (e) => { if (e?.status !== 404 && e?.code !== 'exists') throw e; };
    for (const j of jobs()) {
      if (!j.record || !(j.job === subject || j.design === subject)) continue;
      const hash = await digest(j.record);
      await collection.prints.add({ type: 'gone', hash }, { id: 'gone-' + hash.slice(0, 20) }).catch(gone);
    }
    for (const name of ['pictures', 'prints'])
      for (const r of await all(name)) if (Array.isArray(r.data.needs) && r.data.needs.includes(tag)) await collection[name].delete(r.id).catch(gone);
    await refresh();
  }

  const pc = () => pcState(rows.get('pc'), Date.now() + skew);
  const every = () => [
    ...[...mine].map(([id, o]) => ({ id, data: o.data, sent: o.sent, why: o.why, lost: o.lost, at: Date.now() + skew })),
    ...orders.map((r) => ({ id: r.id, data: r.data, at: r.createdAt, by: r.createdBy })),
  ].map((o) => ({ ...o, ...orderState({ sent: o.sent, receipt: rows.get('order-' + o.id), pc: pc(), mine: !o.by || o.by === me.principalId }) }));
  const pendingFor = (subject, kind) => every().find((o) => o.data.subject === subject && o.data.kind === kind && !['done', 'refused', 'failed'].includes(o.state));
  const label = (o) => { const d = o.data; const v = d.kind === 'result' ? RESULTS[d.value] : String(d.value ?? '').startsWith('picture:') ? 'a picture' : d.value; return `${WORDS[d.kind] || d.kind}${v ? ': ' + v : ''}`; };
  const STATE = { sending: 'Sending', unsure: 'Not confirmed', failed: 'Not sent', offline: 'PC offline', waiting: 'Waiting', done: 'Done', refused: 'Refused' };
  function log(list, named) {
    if (!list.length) return '';
    return html`<ul class="desk-state">${list.map((o) => html`<li data-order="${o.id}"><span class="${o.state === 'done' ? 'done' : ['refused', 'failed', 'unsure'].includes(o.state) ? 'refused' : o.state === 'offline' ? 'off' : ''}">${STATE[o.state]}</span> · ${label(o)}${named ? ' · ' + (jobs().find((r) => r.job === o.data.subject)?.title || '') : ''}<br><span class="sub">${(o.why || o.text)}${o.state === 'offline' && o.since ? ` Offline since ${clock(o.since)}.` : ''} ${clock(o.at)}</span>${o.state === 'unsure' && !o.lost ? html` <button class="link" data-again="${o.id}">Send again</button>` : ''}</li>`)}</ul>`;
  }
  const button = (kind, subject, value, text, { on = false, base, saw, picture, main: big = false } = {}) =>
    html`<button type="button" data-do="${kind}" data-act="${act({ kind, subject, value, base, saw, picture })}"${on ? html` aria-pressed="true"` : ''}${big ? html` class="main"` : ''}${pendingFor(subject, kind)?.data.value === value && pendingFor(subject, kind) || (picture && !previews.has(picture)) ? ' disabled' : ''}>${text}</button>`;

  function pcLine() {
    const s = pc(), row = rows.get('pc');
    const held = s.held === 'unknown' ? 'The PC does not know your ID yet, so it applies nothing you send. Copy the ID below into its setup.' : s.held === 'same' ? 'The PC signs in with your own account. It cannot tell your orders from its own, so it applies none. Give it its own account.' : '';
    return html`<p><b>${s.online ? 'The PC is online.' : s.since ? `PC offline since ${clock(s.since)}.` : s.text}</b> ${s.online ? 'Last report ' + clock(s.since) + '.' : 'What you send waits until it is back.'}</p>${held ? html`<p class="desk-alert">${held}</p>` : ''}${row?.blocked ? html`<p class="desk-alert">${count(row.blocked)} public rows are not in the store of the PC. They stay online until somebody looks at the store.</p>` : ''}`;
  }
  function machineBox() {
    const m = rows.get('pc')?.machine;
    if (!m || m.link === 'never') return html`<p class="unknown">The printer has not reported yet.</p>`;
    const live = pc().online && m.link === 'live';
    const names = { printing: 'Printing', paused: 'Paused', preparing: 'Getting ready', finished: 'Finished', idle: 'Idle', failed: 'Failed' };
    const temps = Object.entries(m.temps || {}).map(([k, v]) => { const t = v && typeof v === 'object' ? v.now ?? v.actual ?? v.current : v; return count(t) !== undefined ? `${k} ${Math.round(t)} °C` : ''; }).filter(Boolean).join(' · ');
    return html`<p>${live ? '' : html`<b>Last known, ${m.at ? clock(m.at) : 'time unknown'}.</b> `}${(names[m.state] || 'State unknown')}${m.title ? ': ' + m.title : ''}${count(m.percent) !== undefined && ['printing', 'paused'].includes(m.state) ? ` · ${count(m.percent)}%` : ''}${count(m.layer) !== undefined && count(m.layers) ? ` · layer ${count(m.layer)} of ${count(m.layers)}` : ''}${live && count(m.remaining_s) ? ` · ${labTime(count(m.remaining_s))} left` : ''}</p>
      ${temps ? html`<p class="sub">${temps}</p>` : ''}
      ${(m.problems || []).map((p) => html`<div class="desk-alert"><b>${(p.text || 'The printer reports a problem.')}</b>${p.action ? html`<p>${p.action}</p>` : ''}</div>`)}
      ${m.look ? html`<p class="desk-alert">${m.look}</p>` : ''}
      ${['printing', 'paused', 'preparing'].includes(m.state) ? html`<p class="sub">To change this print, open Bambu Handy or use the printer panel. This site cannot do it.</p>` : ''}`;
  }

  function panel(row) {
    const id = row.job, over = ['finished', 'failed', 'cancelled', 'unknown'].includes(row.status);
    const choices = rows.get('choices') || { fits: [], defects: [] };
    const own = every().filter((o) => o.data.subject === id);
    const advice = row.advice;
    return html`<section class="desk" aria-label="${SEEN}"><p class="kicker">${SEEN}</p><h2>Your notes and decisions</h2>
      ${!pc().online || pc().held ? pcLine() : ''}
      ${advice ? html`<div class="desk-alert"><b>${advice.by}: ${advice.alarm === true ? 'alarm' : advice.alarm === false ? 'no alarm' : 'no yes or no'}</b><p>${count(advice.p) !== undefined ? `Chance to fail ${Math.round(count(advice.p) * 100)}%${advice.range?.length === 2 ? ` (${Math.round(count(advice.range[0]) * 100)}% to ${Math.round(count(advice.range[1]) * 100)}%)` : ''}${advice.basis ? `, from ${count(advice.basis.failed)} failures in ${count(advice.basis.prints)} prints` : ''}. ` : ''}${(advice.tests || []).map((t) => `${count(t.false_alarms) ?? '?'} false alarms in ${count(t.finished) ?? '?'} good prints of the test.`).join(' ')} A prediction, not a fact.</p>${(advice.look || []).length ? html`<ul>${advice.look.map((x) => html`<li>${x}</li>`)}</ul>` : ''}</div>` : ''}
      ${over ? html`<h3>How did it come out?</h3><div class="desk-row">${Object.entries(RESULTS).map(([v, t]) => button('result', id, v, t, { on: row.result === v, base: row.result }))}</div>
      <h3>Does it fit?</h3><div class="desk-row">${choices.fits.map((v) => button('fit', id, v, capital(v), { on: row.fit === v, base: row.fit }))}</div>
      <h3>Defects</h3><div class="desk-row">${choices.defects.map((v) => button('defect', id, v, capital(v), { on: (row.defects || []).includes(v) }))}</div>` : ''}
      <h3>Private note</h3><form data-send="${act({ kind: 'note', subject: id })}"><label class="sr" for="note-${id}">Note</label><textarea id="note-${id}" name="note" maxlength="2000" placeholder="Notes are never public."></textarea><div class="desk-row"><button type="submit">Save note</button></div></form>
      ${(row.events || []).length ? html`<details class="desk-more"><summary>History (${row.events.length})</summary><ul class="desk-state">${row.events.map((e) => html`<li><b>${(KIND[e.kind] || kindName(e.kind))}</b> · ${clock(e.at)}<br>${e.text}</li>`)}</ul></details>` : ''}
      <h3>What visitors see</h3>
      ${row.hidden || row.design_hidden ? html`<p><b>Hidden: ${row.hidden ? html`${row.title ?? ''}, ${row.at ? clock(row.at) : 'day unknown'}` : html`every print of ${row.design_title ?? ''}`}.</b> Visitors see nothing of this print.${row.unsure ? ' The PC could not check who hid it. It stays hidden until you decide.' : ''}${row.record && archived(row.record) ? ' Its story and pictures are still in the published files until the next release.' : ''}</p><div class="desk-row">${button('show', row.hidden ? id : row.design, undefined, row.hidden ? 'Show this print' : 'Show this design', { saw: row.hidden ? ['print', row.title ?? '', row.at ?? ''] : ['design', row.design_title ?? ''] })}${row.unsure ? button('hide', row.hidden ? id : row.design, undefined, 'Keep it hidden') : ''}</div>`
        : html`<p class="sub">Facts such as time, filament and result are public by themselves. Words and pictures wait for you.</p>
        ${row.words ? html`<div class="box"><p class="lab-tag">${row.words.public ? 'Public words' : row.words.changed ? 'Changed since you published them' : 'Private words'}</p>${row.words.summary ? html`<p><b>${row.words.summary}</b></p>` : ''}<p>${(row.words.story || '')}</p><div class="desk-row">${row.words.public ? button('unpublish', id, 'words', 'Take the words back') : button('publish', id, 'words', 'Publish these words', { saw: [row.words.summary ?? '', row.words.story ?? ''], main: true })}</div></div>` : ''}
        ${(row.pictures || []).length ? html`<div class="desk-pictures">${row.pictures.map((p) => html`<figure><img data-preview="${p.id}" alt="${p.public ? 'Public picture' : 'Private picture'}"${previews.has(p.id) ? html` src="${previews.get(p.id).src}"` : ''}><div class="desk-row">${p.public ? button('unpublish', id, 'picture:' + p.sha, 'Take back') : button('publish', id, 'picture:' + p.sha, 'Publish', { picture: p.id })}</div></figure>`)}</div>` : ''}
        ${row.film ? html`<div class="desk-row">${row.film === 'chosen' ? html`<p>Film chosen. It waits for a checked copy and a release.</p>` : button('publish', id, 'film', 'Choose the film for the next release')}</div>` : ''}
        <div class="desk-row">${button('hide', id, undefined, 'Hide this print')}${row.design ? button('hide', row.design, undefined, 'Hide every print of this design') : ''}</div>`}
      ${own.length ? html`<h3>What you sent</h3>${log(own)}` : ''}</section>`;
  }
  function page() {
    const [, raw] = location.hash.slice(1).split('/'), id = raw && decodeURIComponent(raw);
    title('Desk');
    if (!loaded) { main.innerHTML = html`<section class="page"><h1>Desk</h1><p role="status">Loading…</p></section>`; load().then(() => !dead && location.hash.startsWith('#desk') && page()).catch(() => { const s = main.querySelector('[role=status]'); if (s) s.textContent = 'Could not load. Check the connection.'; }); return; }
    if (id) {
      const row = jobs().find((r) => r.job === id);
      main.innerHTML = html`<section class="page"><a class="back" href="#desk">Desk</a><h1>${(row?.title || 'This print is not here')}</h1>${row ? whole(() => panel(row)) : html`<p>It may have a new name, or the PC has not reported it yet.</p>`}</section>`;
      return ready();
    }
    main.innerHTML = whole(overview);
    ready();
    if (requests === null) all('requests', { sort: 'createdAt', dir: 'desc' }).then((r) => { if (!dead) { requests = r; repaint(); } }).catch(() => {});
  }
  // A row of a wrong form must not take the whole Desk away. The PC writes it again with its next pass.
  function whole(draw) {
    try { return draw(); } catch { return html`<section class="desk"><p class="desk-alert">A row from the site has a wrong form. The PC repairs it with its next pass.</p></section>`; }
  }
  function overview() {
    const over = jobs().filter((r) => r.status === 'finished' && !r.result);
    const planned = jobs().filter((r) => ['planned', 'preparing'].includes(r.status)), hidden = jobs().filter((r) => r.hidden || r.design_hidden), words = jobs().filter((r) => !r.hidden && !r.design_hidden && ((r.words && !r.words.public) || (r.pictures || []).some((p) => !p.public)));
    const questions = [...rows.values()].filter((r) => r.type === 'question'), stock = rows.get('stock')?.spools || [], release = rows.get('release')?.waiting || [], done = rows.get('requests')?.done || {}, withheld = rows.get('withheld')?.places || [], notices = rows.get('notices')?.items || [];
    const link = (r, extra = '') => html`<li><a href="#desk/${encodeURIComponent(r.job)}"><b>${(r.title || r.job)}</b></a> <span class="sub">${r.at ? clock(r.at.length === 10 ? r.at + 'T12:00' : r.at).replace(/, 12:00$/, '') : ''}${extra}</span></li>`;
    const open = (requests || []).filter((r) => !done[r.id]);
    return html`<section class="page"><p class="kicker">${SEEN}</p><h1>Desk</h1>
      <div class="desk"><h3>PC and printer</h3>${pcLine()}${machineBox()}
        <div class="desk-row">${button('plate', 'plate', undefined, 'The plate is empty')}</div><p class="sub">Look at the plate first. This only records a fact. It starts nothing.</p>${log(every().filter((o) => o.data.kind === 'plate').slice(0, 2))}</div>
      ${notices.length ? html`<div class="desk"><h2>What the PC noticed</h2><ul class="desk-state">${notices.slice(0, 5).map((n) => html`<li>${n.text}<br><span class="sub">${clock(n.at)}</span></li>`)}</ul></div>` : ''}
      ${questions.length ? html`<div class="desk"><h2>Questions for you</h2>${questions.map((q) => html`<h3>${q.text}</h3>${(q.options || []).length ? html`<div class="desk-row">${q.options.map((v) => button('answer', q.question, v, v, { saw: [q.text, q.options ?? []] }))}</div>` : ''}<form data-send="${act({ kind: 'answer', subject: q.question, saw: [q.text, q.options ?? []] })}"><label class="sr" for="a-${q.question}">Your answer</label><textarea id="a-${q.question}" name="note" maxlength="2000" placeholder="Or answer in your own words"></textarea><div class="desk-row"><button type="submit">Send answer</button></div></form>${log(every().filter((o) => o.data.subject === q.question))}`)}</div>` : ''}
      ${over.length ? html`<div class="desk"><h2>Results to add</h2><ul class="desk-state">${over.map((r) => link(r))}</ul></div>` : ''}
      ${planned.length ? html`<div class="desk"><h2>Planned</h2><ul class="desk-state">${planned.map((r) => link(r, r.advice ? ` · ${r.advice.alarm ? 'a method gives an alarm' : 'has a prediction'}` : ''))}</ul></div>` : ''}
      <div class="desk"><h2>Visitor requests</h2><p class="sub">An idea is only an idea. It slices and prints nothing. Visitors see no answer from here.</p>${requests === null ? html`<p role="status">Loading…</p>` : open.length ? open.map((r) => html`<article class="box"><p class="sub">${clock(r.createdAt)}${r.data.contact ? ' · Contact: ' + r.data.contact : ''}</p><p>${(r.data.details || r.data.modelUrl || r.data.model || 'No words')}</p>${r.data.filament ? html`<p class="saved-filament">${r.data.filament}</p>` : ''}<div class="desk-row">${button('idea', r.id, undefined, 'Make it an idea')}${button('decline', r.id, undefined, 'Decline')}</div>${log(every().filter((o) => o.data.subject === r.id))}</article>`) : html`<p>No open requests.</p>`}<p><a class="text-link" href="#requests">All requests and files</a></p></div>
      ${words.length ? html`<div class="desk"><h2>Not public yet</h2><p class="sub">Words or pictures that you can publish.</p><ul class="desk-state">${words.map((r) => link(r))}</ul></div>` : ''}
      ${hidden.length ? html`<div class="desk"><h2>Hidden</h2><ul class="desk-state">${hidden.map((r) => link(r, (r.unsure ? ' · waits for your decision' : '') + (r.record && archived(r.record) ? ' · still in the published files until the next release' : '')))}</ul></div>` : ''}
      ${release.length ? html`<div class="desk"><h2>Waits for a release</h2><ul class="desk-state">${release.map((r) => html`<li><b>${r.title}</b>${(r.needs || []).map((n) => html`<br><span class="sub">${n}</span>`)}</li>`)}</ul></div>` : ''}
      ${withheld.length ? html`<div class="desk"><h2>Left out by the privacy check</h2><p class="sub">These words looked private, so visitors do not see them.</p><ul class="desk-state">${withheld.map((w) => html`<li>${(typeof w === 'string' ? w : JSON.stringify(w))}</li>`)}</ul></div>` : ''}
      ${stock.length ? html`<div class="desk"><h2>Filament</h2><ul class="desk-state">${stock.map((s) => html`<li>${s.hex ? html`<svg class="lab-dot" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4.5" fill="${s.hex}"/></svg>` : ''}<b>${([s.brand, s.material, s.color].filter(Boolean).join(' '))}</b> <span class="sub">${s.slot ? 'Slot ' + s.slot + ' · ' : ''}${s.remaining !== undefined ? Math.round(s.remaining) + ' g left' + (s.measured ? ', ' + clock(s.measured) : '') : 'amount unknown'}</span></li>`)}</ul></div>` : ''}
      <div class="desk"><h2>What you sent</h2>${log(every(), true) || html`<p>Nothing in the last 7 days.</p>`}</div>
      <div class="desk"><h2>Your ID</h2><p class="sub">The PC accepts decisions only from this account.</p><p class="desk-id">${me.principalId}</p><div class="desk-row"><button type="button" data-copy>Copy</button><button type="button" data-out>Sign out</button></div></div></section>`;
  }
  // Drafts and open sections survive a repaint.
  function repaint() {
    if (dead) return;
    const key = JSON.stringify([[...rows], every(), requests, Math.floor(Date.now() / 60e3)]);
    if (key === shown) return;
    const drafts = [...main.querySelectorAll('.desk textarea')].map((t) => [t.id, t.value]), focus = document.activeElement?.id, open = [...main.querySelectorAll('.desk-more')].map((d) => d.open), at = scrollY;
    acts = new Map();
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
      const needs = find(box.dataset.desk)?.lab?.needs || [];
      const row = jobs().find((r) => needs.includes(r.tags?.[0])) || jobs().find((r) => r.record && r.record === box.dataset.desk);
      box.innerHTML = row ? whole(() => panel(row)) : '';
    }
    ready();
  }
  function ready() {
    for (const b of main.querySelectorAll('[data-do]')) b.onclick = () => {
      const does = acts.get(b.dataset.act);
      if (!does) return;
      if (does.kind === 'hide' && !does.sure) { does.sure = true; b.textContent = 'Confirm: hide it from visitors'; return; }
      b.disabled = true;
      agree(does);
    };
    for (const b of main.querySelectorAll('[data-again]')) b.onclick = () => deliver(b.dataset.again);
    for (const f of main.querySelectorAll('form[data-send]')) f.onsubmit = (e) => {
      e.preventDefault();
      const does = acts.get(f.dataset.send), field = f.elements.note, text = field.value.trim();
      if (!does) return;
      if (!text) return field.focus();
      field.value = '';
      agree(does, text).then((ok) => {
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
  // Whoever agrees to words or a picture sends the hash of what was on the screen. The PC refuses it when its own copy differs.
  const agree = async ({ kind, subject, value, base, saw, picture }, note) =>
    send(kind, subject, { value: picture ? 'picture:' + previews.get(picture).sha : value, note, base: saw ? await fingerprint(saw) : base });
  async function pictures() {
    const missing = [...main.querySelectorAll('[data-preview]')].filter((i) => !previews.has(i.dataset.preview));
    for (const img of missing) {
      const row = await collection.previews.get(img.dataset.preview).catch(() => null);
      const src = row?.data.data;
      if (dead || !/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(src)) continue;
      previews.set(img.dataset.preview, { src, sha: await digest(Uint8Array.from(atob(src.slice(23)), (c) => c.charCodeAt(0))) });
      for (const i of main.querySelectorAll(`[data-preview="${CSS.escape(img.dataset.preview)}"]`)) i.src = src;
      for (const b of main.querySelectorAll('[data-act]')) if (acts.get(b.dataset.act)?.picture === img.dataset.preview) b.disabled = false;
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
