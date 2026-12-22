import { archive } from './origins.js';
import { session, $, esc, stamp, wireForm, removeButton, notice } from './forms.js';
const params = new URLSearchParams(location.search);
const allow = await fetch('/topics.json')
  .then((r) => r.json())
  .catch(() => []);
const message = $('#message');
const ready = params.get('back');
const topic = params.get('topic');
let generation = 0,
  connected = false;
const framed = parent !== window;
const trustedParent =
  framed && parent === top && (!location.ancestorOrigins?.length || location.ancestorOrigins[0] === archive);
const send = (type) => parent.postMessage({ type, topic }, archive);
function login() {
  const back = '/?back=' + encodeURIComponent(topic);
  const a = document.createElement('a');
  a.target = '_top';
  a.href = '/_kitshn/login?next=' + encodeURIComponent(back);
  a.className = 'btn';
  a.textContent = 'Sign in';
  return a;
}
function showError(e) {
  message.textContent = notice(e);
}
function displayLabel(name) {
  const clean = String(name || '').trim();
  return clean.length && clean.length <= 32 && !/[@\p{Cc}\p{Cf}]/u.test(clean) ? clean : 'Maker';
}
async function render(status = '') {
  const ticket = ++generation;
  const compose = $('#compose'),
    container = $('#posts'),
    more = $('#more');
  compose.replaceChildren();
  container.replaceChildren();
  more.hidden = true;
  message.textContent = status;
  const kit = await session();
  const me = await kit.me();
  if (ticket !== generation) return;
  const rows = kit.collection('comments');
  if (!me.signedIn || !me.canUse) {
    compose.innerHTML = '<p>Sign in with any email address or GitHub to share a public comment.</p>';
    compose.append(login());
  } else {
    compose.innerHTML = `<form>
      <label>Public nickname<input name="alias" maxlength="32" placeholder="Maker" autocomplete="off"></label>
      <label>Comment<textarea name="body" maxlength="800" placeholder="What did you notice?" required></textarea></label>
      <small>Anyone can read this. Choose a nickname and leave personal details out.</small>
      <p role="status"></p>
      <div class="actions"><button class="btn" type="submit">Post comment</button><a href="/_kitshn/logout" target="_top" class="sub link">Sign out</a></div>
    </form>`;
    wireForm(
      $('form', compose),
      kit,
      me,
      'comments',
      topic,
      (data) => {
        const body = data.get('body').trim();
        if (!body) return;
        return { topic, body, alias: displayLabel(data.get('alias')) };
      },
      (msg) => render(msg).catch(showError),
    );
  }

  let before = Number.MAX_SAFE_INTEGER,
    tie = 'z';
  async function page() {
    more.disabled = true;
    try {
      const items = (await kit.query('conversation', { topic, before, tie })).rows;
      if (ticket !== generation) return;
      for (const item of items.slice(0, 30)) {
        const post = document.createElement('article');
        post.className = 'post';
        post.innerHTML = `<b>${esc(displayLabel(item.alias))}</b> ${item.mine ? '<small class="you">You</small>' : ''}
          <time>${esc(stamp(item.at))}</time><p>${esc(item.body)}</p>`;
        if (me.canControl || item.mine) {
          const btn = document.createElement('button');
          btn.className = 'remove';
          btn.textContent = 'Remove';
          post.append(btn);
          removeButton(btn, rows, item.id, (msg) => render(msg).catch(showError));
        }
        container.append(post);
        before = item.at;
        tie = item.id;
      }
      more.hidden = items.length <= 30;
    } finally {
      more.disabled = false;
    }
  }
  more.onclick = () => page().catch(showError);
  await page();
}
if (!framed) {
  // The login service takes a local next path. Never follow an arbitrary return URL.
  if (allow.includes(ready)) location.replace(archive + '/?discuss=' + encodeURIComponent(ready));
  else message.innerHTML = `<a href="${archive}">Open Print Lab to read and leave comments</a>`;
} else if (trustedParent && allow.includes(topic)) {
  window.addEventListener('message', (event) => {
    if (
      event.origin !== archive ||
      event.source !== parent ||
      event.data?.type !== 'open-topic' ||
      event.data.topic !== topic ||
      connected
    )
      return;
    connected = true;
    render().catch(showError);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') send('close-topic');
  });
  send('comments-ready');
} else message.textContent = 'Open this discussion from Print Lab.';
