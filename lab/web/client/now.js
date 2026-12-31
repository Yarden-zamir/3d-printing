import { $, ago, api, badge, file, fill, grams, html, icon, link, picture, swatch, time, value, when } from './ui.js';

const HEAD = {
  never: ['No live printer yet', 'Nothing has reported to this store. The history below is from earlier prints.'],
  disconnected: ['Carl does not answer', 'The numbers below are the last ones we heard. They are not the present.'],
  stale: ['The last report is old', 'The numbers below are the last ones we heard. They are not the present.'],
  idle: ['Carl is free', 'No print is running.'],
};
const temp = (t, name) => { const [is, want] = Array.isArray(t) ? t : [t, null]; return html`<div><dt>${name}</dt><dd>${is === null || is === undefined ? value(null, 'The printer did not report it.', { unknown: 'unknown' }) : `${Math.round(is)} °C`}${want ? html` <small>of ${Math.round(want)}</small>` : ''}</dd></div>`; };

export async function open(main, _, { live }) {
  let info = await api('now');
  const page = document.createElement('div'); page.className = 'wrap page now'; fill(main, ''); main.append(page);
  const paint = state => {
    const s = state, running = ['printing', 'paused', 'preparing'].includes(s.state), old = s.link !== 'live', plan = info.job?.slice_facts?.seconds ?? info.job?.estimated_s ?? null;
    const [title, text] = s.gone ? ['Print Lab stopped', 'Start it again on the PC. This page then connects by itself.'] : old ? HEAD[s.link] : running ? [s.title ?? 'A print without a name', s.stage ?? null] : s.state === 'finished' ? [`${s.title ?? 'The print'} is finished`, 'Check that the plate is empty before the next print.'] : HEAD.idle;
    const spent = s.started_at ? Math.round((Date.parse(s.at) - Date.parse(s.started_at)) / 1000) : null, total = spent !== null && s.remaining_s != null ? spent + s.remaining_s : null;
    fill(page, html`
      <section class="now-head ${s.link} ${s.state ?? ''}">
        <div>
          <p class="kicker"><span class="dot"></span>${s.printer ?? 'Carl'} · ${s.simulated ? 'simulated' : s.link === 'live' ? 'live' : s.link === 'never' ? 'no report' : `last heard ${ago(s.age_s)}`}</p>
          <h1>${title}</h1>${text ? html`<p class="lead">${text}</p>` : ''}${s.reason && !s.gone ? html`<p class="reason">${s.reason}</p>` : ''}
          ${(s.problems ?? []).map(p => html`<div class="trouble ${p.severity}" role="alert">${icon('warn', 22)}<div><b>${p.message}</b>${p.look ? html`<p><strong>${p.look.split(': ')[0]}:</strong> ${p.look.split(': ').slice(1).join(': ')}</p>` : ''}${p.action ? html`<p>${p.action}</p>` : ''}<small>${[p.code, when(p.at)].filter(Boolean).join(' · ')}</small></div></div>`)}
        </div>
        ${s.link !== 'never' && (running || s.state === 'finished') ? html`<div class="${old ? 'past' : ''}">
          ${old ? html`<p class="past-note">Last heard ${when(s.at)}</p>` : ''}
          <div class="big">${s.percent ?? '?'}<small>%</small></div>
          <div class="track" role="progressbar" aria-valuenow="${s.percent ?? 0}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress"><i style="width:${Number(s.percent) || 0}%"></i></div>
          <dl class="pairs">
            <div><dt>Layer</dt><dd>${s.layer ?? value(null, null, { unknown: 'unknown' })} ${s.layers ? html`<small>of ${s.layers}</small>` : ''}</dd></div>
            <div><dt>${old ? 'Was left' : 'Left'}</dt><dd>${time(s.remaining_s) ?? value(null, null, { unknown: 'unknown' })}</dd></div>
            <div><dt>Runs since</dt><dd>${when(s.started_at) ?? value(null, null, { unknown: 'unknown' })}</dd></div>
            <div><dt>Against plan</dt><dd>${plan === null ? value(null, 'The slice of this print is not in the store.', { unknown: 'no plan' }) : total === null ? value(null, null, { unknown: 'unknown' }) : value(`${time(Math.abs(total - plan))} ${total > plan ? 'longer' : 'shorter'}`, `calculated: time so far plus time left, against the slicer estimate of ${time(plan)}`)}</dd></div>
          </dl>${info.job ? html`<a class="text-link" href="${link('job', info.job.id)}">Open this print ${icon('arrow', 16)}</a>` : ''}</div>` : ''}
      </section>
      ${s.link !== 'never' ? html`<section class="now-grid ${old ? 'past' : ''}">
        <figure class="camera">${s.camera_at && !s.simulated ? html`<img src="${s.camera_file ? file(s.camera_file) : `/camera?at=${encodeURIComponent(s.camera_at)}`}" alt="Camera of the printer" />` : html`<div class="no-image">${icon('eye', 26)}<span>${s.simulated ? 'The simulation has no camera.' : 'No camera picture has arrived.'}</span></div>`}${s.camera_at && !s.simulated ? html`<figcaption>${old ? 'Old picture' : 'Picture'} from ${when(s.camera_at)}</figcaption>` : ''}</figure>
        <div><h2>Temperatures</h2><dl>${temp(s.temps?.nozzle, 'Nozzle')}${temp(s.temps?.bed, 'Bed')}${temp(s.temps?.chamber, 'Chamber')}</dl></div>
        <div><h2>Filament</h2><ul class="trays">${(s.trays ?? []).map(t => html`<li class="${t.active ? 'on' : ''}"><b>${t.slot}</b>${swatch(t.hex)}<span>${t.material ? html`${t.color ?? ''} ${t.material}` : html`<em>empty or unknown</em>`}<small>${t.material ? (t.remaining === null || t.remaining === undefined ? 'amount unknown' : `${t.remaining}% left, as the printer reports`) : ''}${t.active ? ' · in use' : ''}</small></span></li>`)}</ul></div>
        <p class="footnote">Pause and stop stay on the printer and in Bambu Studio. This page only reads.</p>
      </section>` : ''}
      ${s.link === 'never' && info.spools.length ? html`<section class="block"><h2>Filament, as last written down</h2><ul class="trays wide">${info.spools.map(t => html`<li><b>${t.slot ?? '–'}</b>${swatch(t.hex)}<span>${t.color} ${t.material}<small>${t.brand} · ${t.remaining_g === null ? 'amount never measured' : `${grams(t.remaining_g)} left`} · ${t.provenance.slot ?? ''}</small></span></li>`)}</ul></section>` : ''}
      ${info.last ? html`<section class="block last"><h2>Last print</h2><a class="row-card" href="${link('job', info.last.id)}"><span class="thumb">${picture(info.last.cover, '') ?? html`<span class="no-image">no picture</span>`}${info.last.cover?.render ? html`<em>render</em>` : ''}</span><span><b>${info.last.title}</b><span class="sub">${badge(info.last.status)} ${when(info.last.ended_at ?? info.last.started_at)}</span><span class="sub">${info.last.outcome ?? ''}</span></span></a></section>` : ''}`);
  };
  let shape = '';
  const see = state => { const next = JSON.stringify([state.link, state.state, state.percent, state.layer, state.temps, state.trays, state.problems, state.camera_at, Math.floor((state.age_s ?? 0) / (state.age_s < 90 ? 5 : 60))]); if (next !== shape) { shape = next; paint(state); } };
  see(live.state ?? info.live); live.listeners.add(see);
  return { close: () => live.listeners.delete(see), changed: async () => { info = await api('now'); shape = ''; see(live.state ?? info.live); } };
}
