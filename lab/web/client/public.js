import { api, fill, html, icon, link, picture, when } from './ui.js';

export async function open(main) {
  const list = await api('selection');
  fill(main, html`<div class="wrap page"><h1>For the public site</h1><p class="lead">Your choices and what each one still needs. Nothing leaves this PC from here.</p>
    <ol class="steps3"><li><b>Mark</b><span>Tick single files on the page of a print or a model. The choice holds for exactly those bytes.</span></li><li><b>Prepare</b><span>An agent makes cropped copies without metadata or sound and shows them to you.</span></li><li><b>Publish</b><span>You say go for those copies. The archive then builds and deploys as it does today.</span></li></ol>
    ${list.length ? list.map(s => html`<section class="card pub"><div class="heading"><h2><a href="${s.kind === 'job' ? link('job', s.subject) : link('bench', s.subject)}">${s.title}</a></h2><span class="tag ${s.ready ? 'good' : 'warn'}">${s.ready ? 'Ready to prepare' : 'Something is open'}</span></div><p class="sub">Marked ${when(s.at)}${s.note ? ` · “${s.note}”` : ''}</p>
      <div class="strip still">${s.files.map(f => html`<span class="${f.state}">${/^(png|jpe?g|webp)$/.test(f.ext) && f.id ? picture({ id: f.id, sha: f.sha }, f.caption ?? f.name) : html`<b>${f.ext || f.role}</b>`}<small>${f.state === 'same' ? f.role : f.state === 'changed' ? 'changed since' : 'gone'}</small></span>`)}</div>
      <ul class="todo">${s.todo.map(t => html`<li class="${t.level}">${icon(t.level === 'info' ? 'check' : 'warn', 16)} ${t.text}</li>`)}</ul>
      ${s.record ? html`<details><summary>The draft record for the archive</summary><pre>${JSON.stringify(s.record, null, 2)}</pre></details>` : ''}</section>`) : html`<div class="empty"><h3>Nothing is marked yet</h3><p>Open a <a class="link" href="#prints">print</a> and tick the pictures that may be public.</p></div>`}</div>`);
}
