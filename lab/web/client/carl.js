// The printer itself: what is loaded, what it reports, how plans and predictions compared with real prints.
import { ago, api, badge, fill, grams, html, icon, link, swatch, time, value, when } from './ui.js';
import { onCarl } from './foresight.js';

export async function open(main, _, { live }) {
  let c = await api('carl');
  const paint = () => {
    const s = c.live, now = s.link === 'live', heard = s.link !== 'never', busy = ['printing', 'paused', 'preparing'].includes(s.state), units = s.units ?? [], r = c.record;
    const say = (v, source, unknown) => value(v, `${source}${heard && !now ? `, ${ago(s.age_s)}` : ''}`, { unknown }), plate = now && busy ? ['In use', s.title ?? 'A print is running.'] : c.last ? ['Look before the next print', `“${c.last.title}” was the last print${c.last.at ? `, ${when(c.last.at)}` : ''}. Nobody confirmed that the plate is empty.`] : ['Unknown', 'No print is recorded.'];
    const both = c.results.filter(x => x.plan_s && x.real_s), peak = Math.max(1, ...both.flatMap(x => [x.plan_s, x.real_s])), off = both.map(x => (x.real_s - (x.paused_s ?? 0)) / x.plan_s).sort((a, b) => a - b), mid = off.length ? off[off.length >> 1] : null;
    fill(main, html`<div class="wrap page carl"><div class="heading"><h1>Carl</h1><p class="sub">Bambu Lab P2S · ${s.simulated ? 'simulated' : now ? 'live' : heard ? `last heard ${ago(s.age_s)}` : 'no live link'}</p></div>
      ${heard && !now ? html`<p class="note warn">${icon('warn', 18)} The values from the printer below are old. They are not the present.</p>` : ''}
      <section class="facts4"><div><h2>Plate</h2><p class="fact">${plate[0]}</p><p class="sub">${plate[1]}</p></div>
        <div><h2>Nozzle</h2><p class="fact">${say(s.nozzle ? `${s.nozzle} mm` : null, 'printer', 'not reported')}</p><p class="sub">${c.planned_nozzle ? `The newest sliced file expects ${c.planned_nozzle} mm.` : ''} Wear is not recorded.</p></div>
        <div><h2>Drying</h2>${units.length ? units.map(u => html`<p class="fact">${u.drying_min ? `${time(u.drying_min * 60)} left` : 'Not drying'}</p><p class="sub">Box ${u.id + 1}: ${u.humidity !== null ? `${u.humidity}% humidity` : u.humidity_index !== null ? `humidity level ${u.humidity_index} of 5` : 'humidity not reported'}${u.temperature !== null ? `, ${Math.round(u.temperature)} °C` : ''}</p>`) : html`<p class="fact">${value(null, null, { unknown: 'not reported' })}</p><p class="sub">The filament box has not reported.</p>`}</div></section>
      <section class="block"><h2>Spools</h2><ul class="trays wide">${(heard && s.trays?.length ? s.trays.map(t => ({ slot: t.slot, hex: t.hex, name: t.material, note: t.material ? (t.remaining === null ? 'amount unknown' : `${t.remaining}% left, as the printer reports`) : 'empty or unknown' })) : c.spools.map(t => ({ slot: t.slot, hex: t.hex, name: `${t.color ?? ''} ${t.material}`, note: `${t.brand ?? ''} · ${t.remaining_g === null ? 'amount never measured' : `${grams(t.remaining_g)} left`}` }))).map(t => html`<li><b>${t.slot ?? '–'}</b>${swatch(t.hex)}<span>${t.name ?? '–'}<small>${t.note}</small></span></li>`)}</ul></section>
      <section class="block"><h2>Plan and result</h2>${both.length ? html`<p>${mid === null ? '' : `The middle print took ${mid >= 1 ? '' : 'only '}${Math.round(mid * 100)}% of its planned time, pauses left out where they are known.`}</p><ol class="versus">${both.slice(0, 12).map(x => html`<li><a href="${link('job', x.id)}">${x.title}</a><div aria-label="Planned ${time(x.plan_s)}, real ${time(x.real_s)}" role="img"><i class="plan" style="width:${((x.plan_s / peak) * 100).toFixed(1)}%"></i><i class="real ${x.status}" style="width:${((x.real_s / peak) * 100).toFixed(1)}%"></i></div><small>≈ ${time(x.plan_s)} → <b>${time(x.real_s)}</b></small></li>`)}</ol><p class="sub"><i class="key plan"></i> planned <i class="key real"></i> real, pauses included</p>` : html`<p class="unknown">No print has both a plan and a real time.</p>`}</section>
      ${onCarl(r, c.benchmark)}
      <section class="block"><h2>Recent problems</h2>${c.problems.length ? html`<ul class="rows wide">${c.problems.map(p => html`<li><span>${p.message}${p.code ? html` <small>${p.code}</small>` : ''}</span><small>${when(p.at)}${p.title ? html` · <a href="${link('job', p.job)}">${p.title}</a>` : ''}</small></li>`)}</ul>` : html`<p class="sub">None is recorded.</p>`}</section></div>`);
  };
  paint();
  let was = ''; const see = s => { const next = JSON.stringify([s.link, s.state, s.layer, s.trays, s.units, Math.floor((s.age_s ?? 0) / 60)]); if (next !== was) { const first = !was; was = next; if (!first) { c = { ...c, live: s }; paint(); } } };
  live.listeners.add(see);
  return { close: () => live.listeners.delete(see), changed: async () => { c = await api('carl'); paint(); } };
}
