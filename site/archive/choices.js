import { $, esc } from './forms.js';

const chevron =
  '<svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 8 5 5 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export function choiceMarkup(id, title, name = '') {
  return `<div class="choice-field" data-picker="${id}">${name ? `<span>${esc(title)}</span>` : ''}
    <input type="hidden" id="${id}" ${name ? 'name="' + name + '"' : ''}>
    <button type="button" class="choice-button" aria-expanded="false"><span></span>${chevron}</button></div>`;
}

let openChoice;
export function closeChoices(focus = true) {
  if (!openChoice) return;
  const { panel, trigger } = openChoice;
  openChoice = null;
  panel.remove();
  trigger.setAttribute('aria-expanded', 'false');
  if (focus && trigger.isConnected) trigger.focus({ preventScroll: true });
}
document.addEventListener('pointerdown', (e) => {
  if (
    openChoice &&
    !openChoice.panel.classList.contains('visual') &&
    !openChoice.trigger.parentElement?.contains(e.target)
  )
    closeChoices(false);
});
// A floating list must not stay open over the page once the keyboard has moved on.
document.addEventListener('focusin', (e) => {
  if (
    openChoice &&
    !openChoice.panel.classList.contains('visual') &&
    !openChoice.trigger.parentElement?.contains(e.target)
  )
    closeChoices(false);
});
export function setupChoice(id, title, items, selected, visual = false) {
  const field = document.getElementById(id);
  const filament = id === 'catalog-filament';
  const button = field.nextElementSibling;
  const label = (item, trigger = false) => `${item.preview || ''}<span class="option-copy">
    <b>${esc(trigger && filament && item.id === 'auto' ? 'Preview filament' : item.name)}</b>${item.note ? `<small>${esc(item.note)}</small>` : ''}</span>`;
  function choose(item) {
    field.value = item.id;
    $('span', button).innerHTML = label(item, true);
    button.setAttribute('aria-label', title + ' · ' + item.name + (item.note ? ' · ' + item.note : ''));
  }
  choose(items.find((item) => item.id === selected) || items[0]);
  button.onclick = () => {
    if (field.disabled) return;
    const wasOpen = openChoice?.trigger === button;
    closeChoices(false);
    if (wasOpen) return;
    const panel = document.createElement('section');
    openChoice = { panel, trigger: button };
    button.setAttribute('aria-expanded', 'true');
    panel.className = 'choice-panel' + (visual ? ' visual' : '');
    panel.setAttribute('aria-labelledby', 'pick-heading');
    panel.innerHTML = `<div class="pick-title"><h2 id="pick-heading">${visual ? 'Find a model' : esc(title)}</h2>
      ${filament && field.value !== 'auto' ? '<button type="button" class="link" data-original>Original colors</button>' : ''}<button type="button" class="round" aria-label="Close picker">×</button></div>
      <input type="search" class="choice-search" placeholder="${visual ? 'Search name, device or series' : filament ? 'Search material, color or code' : 'Filter options'}" aria-label="Search ${esc(title)}"
        role="combobox" aria-autocomplete="list" autocomplete="off" aria-expanded="true" aria-controls="pick-results">
      ${visual ? '<div class="pick-sections" aria-label="Model group" role="group"><button type="button" data-scope="">All</button><button type="button" data-scope="cases">Cases</button><button type="button" data-scope="parts">Parts</button><button type="button" data-scope="printed">Printed</button></div>' : ''}
      <div class="choice-results" id="pick-results" role="listbox" aria-label="${esc(title)}"></div>
      <div class="pick-footer"><span role="status"></span><span>↑ ↓ to browse · Enter to choose</span></div>`;
    button.after(panel);
    const search = $('input', panel),
      list = $('#pick-results', panel);
    let activeIndex = 0,
      results,
      scope = '';
    function focusAt(index, scroll) {
      for (const el of list.querySelectorAll('.highlight')) el.classList.remove('highlight');
      activeIndex = Math.max(0, Math.min(index, results.length - 1));
      const row = list.children[activeIndex];
      if (results.length && row) {
        row.classList.add('highlight');
        search.setAttribute('aria-activedescendant', row.id);
        if (scroll) row.scrollIntoView({ block: 'nearest' });
      } else search.removeAttribute('aria-activedescendant');
    }
    function draw(initial = false) {
      const query = search.value.toLowerCase().trim().split(/\s+/);
      results = items.filter(
        (item) =>
          (!scope || (scope === 'printed' ? item.status === 'printed' : item.group === scope)) &&
          query.every((q) => [item.name, item.note, item.terms].join(' ').toLowerCase().includes(q)),
      );
      list.innerHTML =
        results
          .map(
            (item, i) =>
              `<div id="pick-result-${i}" role="option" data-idx="${i}" aria-selected="${field.value === item.id}">
          ${label(item)}${item.badge || ''}<span class="chosen-check" aria-hidden="true">✓</span></div>`,
          )
          .join('') || '<p class="sub">No matches. Try a shorter name or another group.</p>';
      for (const b of panel.querySelectorAll('[data-scope]'))
        b.setAttribute('aria-pressed', String(scope === b.dataset.scope));
      $('[role=status]', panel).textContent = results.length + ' of ' + items.length;
      list.scrollTop = 0;
      focusAt(initial ? results.findIndex((item) => item.id === field.value) : 0, true);
      if (initial) {
        const row = list.children[activeIndex].getBoundingClientRect(),
          frame = list.getBoundingClientRect();
        list.scrollTop += row.top - frame.top - (frame.height - row.height) / 2;
      }
    }
    function commit(index) {
      if (!results[index] || !button.isConnected || field.disabled) return;
      choose(results[index]);
      closeChoices();
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    button.parentElement.onkeydown = (e) => {
      if (e.key === 'Escape' && openChoice?.panel === panel) {
        e.preventDefault();
        closeChoices();
      }
    };
    panel.onclick = (e) => {
      const group = e.target.closest('[data-scope]'),
        row = e.target.closest('[data-idx]');
      if (group) {
        scope = group.dataset.scope;
        draw();
      } else if (row) commit(Number(row.dataset.idx));
      else if (e.target.closest('[data-original]')) {
        results = items;
        commit(items.findIndex((item) => item.id === 'auto'));
      }
      else if (e.target.closest('.round')) closeChoices();
      else if (e.target === panel) {
        const r = panel.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          closeChoices();
      }
    };
    search.oninput = () => draw();
    search.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        commit(activeIndex);
        return;
      }
      const delta = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
      if (delta) {
        e.preventDefault();
        focusAt(activeIndex + delta, true);
      }
    };
    list.onpointermove = (event) => {
      const row = event.target.closest('[data-idx]');
      if (row && event.pointerType === 'mouse' && (event.movementX || event.movementY))
        focusAt(Number(row.dataset.idx), false);
    };
    if (!matchMedia('(pointer: coarse)').matches) search.focus({ preventScroll: true });
    draw(true);
    panel.scrollIntoView({ block: 'nearest' });
  };
  return field;
}
