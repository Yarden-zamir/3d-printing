export const session = () => import('/_kitshn/sdk.js').then((x) => x.default);
export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
// Page text from data. html`…` escapes every value that is not html`…` itself, so nothing from a row can become a tag. Lists are joined, empty values vanish.
class Markup {
  constructor(text) {
    this.text = text;
  }
  toString() {
    return this.text;
  }
}
const placed = (v) =>
  v instanceof Markup ? v.text : Array.isArray(v) ? v.map(placed).join('') : v === undefined || v === null || v === false ? '' : esc(v);
export const html = (parts, ...values) => new Markup(parts.reduce((out, part, i) => out + placed(values[i - 1]) + part));
export const stamp = (at) =>
  new Date(Number(at)).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
export function notice(e) {
  return (
    {
      401: 'Sign in again to continue.',
      403: 'Your account does not have access.',
      409: 'This changed. Refresh to see the latest version.',
      413: 'Please shorten the message.',
      429: 'Too many submissions. Please try again in a few minutes.',
      503: 'Kitshn has paused changes.',
    }[e?.status] || 'Could not confirm the change. Check the list or retry here.'
  );
}
export const sameWriter = (a, b) =>
  a.signedIn && a.canUse && a.leafId === b.leafId && a.principalId === b.principalId;
export async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes);
  return [...new Uint8Array(hash)].map((n) => n.toString(16).padStart(2, '0')).join('');
}
export const fingerprint = (data) => digest(JSON.stringify(data));

// Private drafts stay in memory. Persist only the recoverable handle and an exact-input check.
export function wireForm(form, kit, me, name, topic, fields, reload, files, hasSelection) {
  const store = `receipt.${name}.${topic}.${me.leafId}.${me.principalId}`;
  const rows = kit.collection(name);
  const button = $('[type=submit]', form);
  const hint = $('[role=status]', form);
  const editors = [...form.querySelectorAll('input,textarea,fieldset,.choice-button')];
  let busy = false;
  let edited = false;
  // A draft can have useful input before it is valid enough to serialize.
  for (const event of ['input', 'change', 'drop'])
    form.addEventListener(
      event,
      () => {
        edited = true;
      },
      true,
    );
  form.addEventListener('click', (event) => {
    if (event.target.closest('fieldset button')) edited = true;
  });
  const actions = document.createElement('div');
  actions.className = 'recovery';
  hint.after(actions);
  const saved = () => sessionStorage.getItem(store);
  function clear(receipt) {
    if (saved() === receipt) sessionStorage.removeItem(store);
  }
  function lock(state) {
    busy = state;
    for (const e of editors) e.disabled = state;
    for (const b of actions.querySelectorAll('button')) b.disabled = state;
    button.disabled = state || !!saved();
    files?.holdCleanup(!!saved());
  }
  function pending(text) {
    hint.textContent = text;
    actions.innerHTML = `<button type="button" class="link" data-check>Check status</button>
      <button type="button" class="link" data-retry>Retry unchanged message</button>
      <button type="button" class="link" data-clear>I verified the result</button>`;
    $('[data-check]', actions).onclick = () => send('check');
    $('[data-retry]', actions).onclick = () => send('retry');
    const discard = $('[data-clear]', actions);
    const receipt = saved();
    discard.onclick = () => {
      if (!discard.dataset.confirm) {
        discard.dataset.confirm = 'yes';
        discard.textContent = 'Confirm clearing receipt';
        hint.textContent =
          'Check the saved messages or confirm with the recipient first. Clearing the receipt allows a new submission.';
        return;
      }
      clear(receipt);
      actions.replaceChildren();
      hint.textContent = 'Receipt cleared.';
      lock(false);
    };
  }
  async function send(mode) {
    if (busy) return;
    const data = new FormData(form);
    let payload = fields(data);
    const empty =
      !edited &&
      !hasSelection?.() &&
      ![...data.values()].some((v) => (typeof v === 'string' ? v : v.size)) &&
      !files?.refs().file1;
    if (!payload && mode !== 'check') {
      hint.textContent =
        name === 'requests'
          ? 'Describe your idea, choose a model, add a link or attach a file.'
          : 'Please fill in the required fields.';
      return;
    }
    lock(true);
    const previous = saved();
    let receipt = previous;
    try {
      hint.textContent = mode === 'check' ? 'Checking…' : 'Saving…';
      const current = await kit.me();
      if (!sameWriter(current, me)) throw { status: 403 };
      let record;
      if (previous) {
        record = JSON.parse(previous);
        const proof = await rows.addStatus(record.action.id);
        if (proof.status === 'committed') {
          clear(previous);
          actions.replaceChildren();
          if (empty || (payload && record.hash === (await fingerprint(payload)))) {
            form.reset();
            reload('Your previous submission was saved.');
          } else hint.textContent = 'Your earlier message was saved. Your new draft is still here.';
          return;
        }
        if (current.recovery?.serverTime >= record.action.expires) {
          pending('This receipt expired. Check the saved messages or confirm the result before clearing it.');
          $('[data-retry]', actions).remove();
          return;
        }
        if (mode !== 'retry' || record.hash !== (await fingerprint(payload))) {
          pending('The previous result is unknown. Check it or retry with the original message.');
          return;
        }
        if (files) payload = await files.stage(payload, hint, true);
      } else {
        if (mode !== 'new') return;
        if (files) payload = await files.stage(payload, hint);
        if (!form.isConnected || saved() !== previous) return;
        hint.textContent = 'Saving…';
        record = { action: await rows.prepareAdd(), hash: await fingerprint(payload) };
        // Another form may have replaced this one during preparation.
        if (!form.isConnected || saved() !== previous) return;
        if (!sameWriter(await kit.me(), me)) throw { status: 403 };
        if (!form.isConnected || saved() !== previous) return;
        receipt = JSON.stringify(record);
        sessionStorage.setItem(store, receipt);
      }
      if (!form.isConnected || saved() !== receipt) return;
      const proof = await rows.submit(payload, record.action);
      if (proof.status !== 'committed') throw Error('Missing receipt');
      clear(receipt);
      form.reset();
      actions.replaceChildren();
      reload('Saved.');
    } catch (e) {
      // A refused retry does not disprove the earlier commit.
      if (
        !previous &&
        e instanceof kit.KitshnError &&
        ((e.status >= 400 && e.status < 500) || e.code === 'paused')
      )
        clear(receipt);
      if (saved())
        pending(e.uploadMessage || 'The result is still unknown. Check it or retry the original message.');
      else hint.textContent = e.uploadMessage || notice(e);
    } finally {
      lock(false);
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!button.disabled) send('new');
  };
  if (saved()) send('check');
}
export function removeButton(btn, rows, id, reload) {
  btn.onclick = async () => {
    if (!btn.dataset.confirm) {
      btn.dataset.confirm = 'yes';
      btn.textContent = 'Confirm removal';
      return;
    }
    btn.disabled = true;
    try {
      const current = await rows.get(id);
      await rows.delete(id, { ifRevision: current.revision });
      reload('Removed.');
    } catch (e) {
      btn.textContent = notice(e);
      delete btn.dataset.confirm;
      btn.disabled = false;
    }
  };
}
