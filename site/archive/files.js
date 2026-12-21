import { fileProblem, storedFilename } from './request-input.js';
import { $, esc, sameWriter } from './forms.js';

const mb = 1024 * 1024;
export const readableSize = (n) => (n >= mb ? (n / mb).toFixed(1) + ' MiB' : Math.ceil(n / 1024) + ' KiB');
export function attachedList(files, control) {
  return files
    .map((f) => {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(f.id)) return '';
      const row = `<b>${esc(f.filename)}</b> <small>${readableSize(f.bytes)}</small>`;
      return control
        ? `<a class="file-summary" href="/_kitshn/uploads/${f.id}" download="${esc(f.filename)}">↓ ${row}</a>`
        : `<span class="file-summary">${row}</span>`;
    })
    .join('');
}
export function attachmentMarkup(limits) {
  return `<fieldset class="attachments"><legend>Model files <small>Optional</small></legend>
    <label class="drop-file"><input type="file" multiple accept="${limits.formats.map((ext) => '.' + ext).join(',')}">
      <span><b>＋ Attach files</b> or drop them here</span>
      <small>${limits.formats.join(' · ').toUpperCase()}</small></label>
    <div class="chosen-files"></div>
    <small class="file-count"></small>
    <p class="file-error" aria-live="polite"></p>
    <div class="loose-files"></div>
    <small>Files upload when you send the request. Only Print Lab managers can download them. Print Lab stores up to ${limits.siteBytes / mb} MiB across all requests.</small>
  </fieldset>`;
}

async function digestInput(file) {
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const value = new TextEncoder().encode(file.name + ':' + Array.from(new Uint8Array(bytes)).join(','));
  const hash = await crypto.subtle.digest('SHA-256', value);
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
}

export function attachFiles(form, limits, kit, me, initial) {
  const box = $('.attachments', form),
    input = $('input[type=file]', box);
  const alert = $('.file-error', box),
    drop = $('.drop-file', box);
  let rows = initial,
    selected = [],
    unresolved = false,
    cleaning = false;
  const namespace = 'models.' + me.leafId + '.' + me.principalId + '.';
  const issue = (message) => {
    throw new Error(message);
  };
  function draw() {
    const newCount = selected.filter((f) => !f.id).length;
    const free = Math.max(0, limits.perPerson - rows.length - newCount);
    $('.file-count', box).textContent =
      `Up to ${limits.perRequest} files per request · ${limits.perFileBytes / mb} MiB each · ${free} of ${limits.perPerson} account slots free`;
    $('.chosen-files', box).innerHTML = selected
      .map(
        (f, i) =>
          `<div class="file-row"><span>${esc(f.filename)} <small>${readableSize(f.bytes)}${f.id ? ' · Saved' : ''}</small></span>
        ${f.expired ? `<button type="button" class="link" data-resolve="${i}">I checked my files</button>` : ''}
        <button type="button" class="link" data-unpick="${i}" aria-label="Detach ${esc(f.filename)}">Detach</button></div>`,
      )
      .join('');
    const unused = rows.filter((f) => !f.linked && !selected.some((s) => s.id === f.id));
    $('.loose-files', box).innerHTML = unused.length
      ? `<p class="sub">Stored files without a request</p>${unresolved ? '<small>Check your previous request before deleting files.</small>' : ''}${unused
          .map(
            (r) =>
              `<div class="file-row"><span>${esc(r.filename)} <small>${readableSize(r.bytes)}</small></span>
          <button class="link" type="button" data-reuse="${esc(r.id)}">Attach</button>
          <button class="remove" type="button" data-clean="${esc(r.id)}" ${unresolved ? 'disabled' : ''}>Delete</button></div>`,
          )
          .join('')}`
      : '';
  }
  function add(files) {
    if (box.disabled || cleaning) return;
    alert.textContent = '';
    const pending = Array.from(files);
    for (const f of pending) {
      const error = fileProblem(f, limits);
      if (error) {
        alert.textContent = error;
        return;
      }
    }
    if (selected.length + pending.length > limits.perRequest) {
      alert.textContent = `Choose up to ${limits.perRequest} files per request.`;
      return;
    }
    if (rows.length + selected.filter((f) => !f.id).length + pending.length > limits.perPerson) {
      alert.textContent = `Your account holds up to ${limits.perPerson} files. Send a link instead, delete an unused file or ask Yarden to close an earlier request.`;
      return;
    }
    selected.push(
      ...pending.map((file) => ({ file, filename: storedFilename(file.name), bytes: file.size })),
    );
    draw();
  }
  input.onchange = () => {
    add(input.files);
    input.value = '';
  };
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('over');
  };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    add(e.dataTransfer.files);
  };
  const ensure = async () => {
    const current = await kit.me();
    if (!sameWriter(current, me) || !form.isConnected || document.hidden)
      issue('Access changed. Reopen requests before continuing.');
    return current;
  };
  async function refresh() {
    const result = await kit.query('my_uploads', {});
    await ensure();
    rows = result.rows;
    draw();
  }
  box.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b || box.disabled || cleaning) return;
    alert.textContent = '';
    if (b.dataset.unpick !== undefined) selected.splice(Number(b.dataset.unpick), 1);
    if (b.dataset.resolve !== undefined) {
      const entry = selected[Number(b.dataset.resolve)];
      if (!entry?.expired) return;
      if (!b.dataset.confirm) {
        b.dataset.confirm = 'yes';
        b.textContent = 'Confirm file was not saved';
        alert.textContent =
          'If you found the file below, detach this copy and attach the stored one instead.';
        return;
      }
      const { key, receipt } = entry.expired;
      if (sessionStorage.getItem(key) === receipt) sessionStorage.removeItem(key);
      delete entry.expired;
      alert.textContent = 'Ready to upload again when you send your request.';
    }
    if (b.dataset.reuse) {
      const row = rows.find((f) => f.id === b.dataset.reuse && !f.linked);
      if (!row || selected.length >= limits.perRequest) {
        alert.textContent = 'Detach a file first.';
        return;
      }
      const problem = fileProblem({ name: row.filename, size: row.bytes }, limits);
      if (problem) {
        alert.textContent = problem;
        return;
      }
      selected.push({ ...row });
    }
    if (b.dataset.clean) {
      if (unresolved) return;
      if (!b.dataset.confirm) {
        b.dataset.confirm = 'yes';
        b.textContent = 'Confirm deletion';
        return;
      }
      cleaning = true;
      try {
        await ensure();
        await kit.cleanupUpload(b.dataset.clean);
        await refresh();
      } catch {
        alert.textContent = 'Could not remove this file. Check whether a request now uses it.';
      } finally {
        cleaning = false;
      }
    }
    draw();
  };
  // Persist a receipt and an input fingerprint only. On a lost reply, confirm the same transfer
  // before deciding whether to send bytes again. Never delete an upload on an unknown outcome.
  async function upload(entry) {
    const key = namespace + (await digestInput(entry.file));
    const receipt = sessionStorage.getItem(key);
    let handle = JSON.parse(receipt || 'null');
    if (handle) {
      const previous = await kit.status(handle);
      if (previous.status === 'committed' && previous.upload) return previous.upload;
      if (previous.status === 'removed') handle = null;
      else {
        const now = (await ensure()).recovery?.serverTime;
        if (previous.status === 'expired' || (previous.status === 'unknown' && now >= handle.expires)) {
          entry.expired = { key, receipt };
          await refresh();
          issue(
            'This upload receipt expired. Check your stored files and previous requests before starting another upload.',
          );
        }
        if (previous.status !== 'unknown' || !Number.isFinite(now) || !Number.isFinite(handle.expires))
          issue('Could not check this upload. Review your stored files before continuing.');
      }
    }
    if (rows.length >= limits.perPerson) issue('Your account is full. Detach a file or use a link instead.');
    if (!handle) {
      await ensure();
      handle = await kit.prepare('upload');
      sessionStorage.setItem(key, JSON.stringify(handle));
    }
    await ensure();
    try {
      return await kit.submitUpload(
        entry.file.slice(0, entry.file.size, 'application/octet-stream'),
        handle,
        { filename: entry.filename },
      );
    } catch (e) {
      const previous = await kit.status(handle);
      if (previous.status === 'committed' && previous.upload) return previous.upload;
      if (e.status === 413 || e.code === 'quota' || e.code === 'full')
        issue('The workshop has no space for this upload right now. Try again later or send a link.');
      if (e.code === 'busy') issue('Other uploads are in progress. Try again once they finish.');
      throw e;
    }
  }
  const refs = () => Object.fromEntries(selected.map((f, i) => ['file' + (i + 1), f.id || 'pending']));
  async function send(payload, progress, retry) {
    if (cleaning) issue('Finish removing the previous file first.');
    if (!selected.length) return payload;
    await refresh();
    for (const [i, entry] of selected.entries()) {
      if (entry.id) continue;
      if (retry) issue('This request needs its original stored files. Check your earlier request first.');
      progress.textContent = `Uploading ${i + 1} of ${selected.length}…`;
      const saved = await upload(entry);
      if (!saved.id) issue('Upload status unknown. Try again with the same file.');
      if (saved.filename !== entry.filename || saved.sizeBytes !== entry.bytes) {
        await refresh();
        issue('The stored filename or size changed. Check your stored files and attach a verified copy.');
      }
      entry.id = saved.id;
      await refresh();
    }
    const admitted = rows.slice(0, limits.perPerson);
    for (const [i, f] of selected.entries()) {
      if (
        (retry && payload['file' + (i + 1)] !== f.id) ||
        !admitted.some((r) => r.id === f.id && r.filename === f.filename && r.bytes === f.bytes)
      )
        issue(
          'This file is no longer available or your account is full. Detach it, then review stored files.',
        );
    }
    if (new Set(selected.map((f) => f.id)).size !== selected.length)
      issue('You chose the same file twice. Detach one copy.');
    await ensure();
    return retry ? payload : { ...payload, ...refs() };
  }
  draw();
  return {
    refs,
    holdCleanup(pending) {
      if (pending === unresolved) return;
      unresolved = pending;
      draw();
    },
    stage: async (payload, hint, retry = false) => {
      try {
        if (cleaning) issue('Finish removing the previous file first.');
        if (!selected.length) return payload;
        return await (navigator.locks
          ? navigator.locks.request('print-lab-uploads', () => send(payload, hint, retry))
          : send(payload, hint, retry));
      } catch (e) {
        const message =
          e.constructor === Error
            ? e.message
            : 'Could not confirm the upload. Keep the same file selected and try again.';
        throw { uploadMessage: message };
      }
    },
  };
}
