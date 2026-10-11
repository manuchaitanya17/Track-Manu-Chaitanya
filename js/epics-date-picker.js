(function () {
  'use strict';

  // Keep ISO form values and the existing save events; only the calendar UI changes.
  const controls = new Map();
  const monthNames = Array.from({length: 12}, (_, month) => new Date(2026, month, 1).toLocaleDateString('en-GB', {month: 'long'}));
  const displayDate = new Intl.DateTimeFormat('en-GB', {day: '2-digit', month: 'short', year: 'numeric'});
  const fullDate = new Intl.DateTimeFormat('en-GB', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  const monthDate = new Intl.DateTimeFormat('en-GB', {month: 'long', year: 'numeric'});
  const supportsPopover = typeof HTMLElement.prototype.showPopover === 'function';
  let active = null;
  let anchor = null;
  let focusedDay = null;
  let sweepQueued = false;
  let focusRequest = 0;

  const paths = {
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18"/>',
    chevron: '<path d="m7 10 5 5 5-5"/>',
    prev: '<path d="m15 5-7 7 7 7"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>'
  };
  const svg = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
  const localDate = (year, month, day) => {
    const result = new Date(0);
    result.setFullYear(year, month, day);
    result.setHours(12, 0, 0, 0);
    return result;
  };
  const today = () => {const now = new Date(); return localDate(now.getFullYear(), now.getMonth(), now.getDate());};
  const key = date => `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth()+1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const parse = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
    const [year, month, day] = value.split('-').map(Number);
    const result = localDate(year, month-1, day);
    return year > 0 && key(result) === value ? result : null;
  };
  const moveDays = (date, days) => localDate(date.getFullYear(), date.getMonth(), date.getDate()+days);
  const bounds = control => ({min: parse(control.input.min) || localDate(1, 0, 1), max: parse(control.input.max) || localDate(9999, 11, 31)});
  const allowed = (date, control = active) => {const range = bounds(control); return date >= range.min && date <= range.max;};
  const clamp = (date, control = active) => {const range = bounds(control); return date < range.min ? range.min : date > range.max ? range.max : date;};

  const panel = document.createElement('div');
  panel.id = 'atlas-date-popover';
  panel.className = 'atlas-date-popover';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'atlas-calendar-label');
  if (supportsPopover) panel.setAttribute('popover', 'manual');
  panel.hidden = true;
  panel.innerHTML = `
    <div class="atlas-calendar-head">
      <div><span class="atlas-calendar-eyebrow">A Little Clarity In Time</span><h3 id="atlas-calendar-label" aria-live="polite"></h3></div>
      <button type="button" class="atlas-calendar-close" data-calendar-action="close" aria-label="Close Calendar">${svg('close')}</button>
    </div>
    <div class="atlas-calendar-summary"><span class="atlas-calendar-summary-icon">${svg('calendar')}</span><div><strong id="atlas-calendar-selected"></strong><small id="atlas-calendar-context"></small></div></div>
    <div class="atlas-calendar-toolbar">
      <div class="atlas-calendar-selects"><select id="atlas-calendar-month" aria-label="Choose Month">${monthNames.map((name, month) => `<option value="${month}">${name}</option>`).join('')}</select><select id="atlas-calendar-year" aria-label="Choose Year"></select></div>
      <div class="atlas-calendar-nav"><button type="button" class="atlas-calendar-nav-btn" data-calendar-action="prev" aria-label="Previous Month">${svg('prev')}</button><button type="button" class="atlas-calendar-nav-btn" data-calendar-action="next" aria-label="Next Month">${svg('next')}</button></div>
    </div>
    <div class="atlas-calendar-weekdays" aria-hidden="true">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => `<span>${day}</span>`).join('')}</div>
    <div class="atlas-calendar-grid" role="grid" aria-labelledby="atlas-calendar-label" aria-rowcount="6" aria-colcount="7"></div>
    <div class="atlas-calendar-footer"><button type="button" class="atlas-calendar-text-btn" data-calendar-action="today">Today</button><button type="button" class="atlas-calendar-text-btn" data-calendar-action="clear">Clear Date</button></div>
    <p class="atlas-calendar-hint">Arrow Keys To Browse · Enter To Choose</p>`;
  document.body.appendChild(panel);
  const find = selector => panel.querySelector(selector);

  function syncControl(control) {
    const date = parse(control.input.value);
    const value = date ? displayDate.format(date) : 'Choose A Date';
    if (control.value.textContent !== value) control.value.textContent = value;
    control.trigger.classList.toggle('is-empty', !date);
    control.trigger.disabled = control.input.disabled;
    control.trigger.setAttribute('aria-label', `${control.label}: ${date ? fullDate.format(date) : 'Not Set'}. Choose A Date`);
  }

  function enhance(input) {
    if (controls.has(input)) return;
    const label = document.querySelector(`label[for="${input.id}"]`);
    const control = {input, label: label?.textContent.trim() || 'Date', initialValue: input.defaultValue};
    const wrapper = document.createElement('div');
    wrapper.className = 'atlas-date-control';
    input.before(wrapper);
    wrapper.appendChild(input);
    // A hidden ISO field avoids the operating system calendar on every browser.
    input.type = 'hidden';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'atlas-date-trigger';
    trigger.id = `${input.id}-trigger`;
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', panel.id);
    trigger.innerHTML = `<span class="atlas-date-icon">${svg('calendar')}</span><span class="atlas-date-value"></span>${svg('chevron', 'atlas-date-chevron')}`;
    wrapper.appendChild(trigger);
    control.trigger = trigger;
    control.value = trigger.querySelector('.atlas-date-value');
    controls.set(input, control);
    if (label) label.htmlFor = trigger.id;
    syncControl(control);
    trigger.addEventListener('click', () => active === control ? close(true) : open(control));
    trigger.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') {event.preventDefault();open(control);}
    });
  }

  function enhanceAll() {
    for (const [input] of controls) if (!input.isConnected) controls.delete(input);
    document.querySelectorAll('#create-form input[type="date"], #main-content input[type="date"]').forEach(enhance);
    controls.forEach(syncControl);
    if (active && !active.input.isConnected) close(false);
  }

  function queueSweep() {
    if (sweepQueued) return;
    sweepQueued = true;
    queueMicrotask(() => {sweepQueued = false;enhanceAll();});
  }

  function restoreFocus(inputId) {
    const request = ++focusRequest;
    queueMicrotask(() => {
      enhanceAll();
      if (request !== focusRequest) return;
      document.getElementById(`${inputId}-trigger`)?.focus({preventScroll: true});
    });
  }

  function close(returnFocus = false) {
    if (!active) return;
    const previous = active;
    active = null;
    previous.trigger.setAttribute('aria-expanded', 'false');
    if (supportsPopover && panel.matches(':popover-open')) panel.hidePopover();
    panel.hidden = true;
    if (returnFocus) restoreFocus(previous.input.id);
  }

  function position() {
    if (!active) return;
    const owner = active.trigger.getBoundingClientRect();
    const margin = 12;
    const viewport = window.visualViewport;
    const width = viewport?.width || innerWidth;
    const height = viewport?.height || innerHeight;
    const offsetX = viewport?.offsetLeft || 0;
    const offsetY = viewport?.offsetTop || 0;
    panel.style.maxHeight = `${Math.max(150, height-margin*2)}px`;
    panel.style.overflowY = 'auto';
    const popup = panel.getBoundingClientRect();
    const left = Math.max(offsetX+margin, Math.min(owner.left, offsetX+width-popup.width-margin));
    let top = owner.bottom+9;
    if (top+popup.height > offsetY+height-margin && owner.top-popup.height-9 >= offsetY+margin) top = owner.top-popup.height-9;
    top = Math.max(offsetY+margin, Math.min(top, offsetY+height-popup.height-margin));
    const dialog = supportsPopover ? null : active.input.closest('dialog[open]');
    panel.style.position = dialog ? 'absolute' : 'fixed';
    const host = dialog?.getBoundingClientRect();
    panel.style.left = `${dialog ? left-host.left+dialog.scrollLeft : left}px`;
    panel.style.top = `${dialog ? top-host.top+dialog.scrollTop : top}px`;
  }

  function focusDay() {
    const cell = find(`[data-date="${key(focusedDay)}"]`);
    cell?.focus({preventScroll: true});
  }

  function yearOptions() {
    const range = bounds(active);
    const years = new Set();
    for (let year = 1900; year <= 2100; year++) if (year >= range.min.getFullYear() && year <= range.max.getFullYear()) years.add(year);
    [anchor.getFullYear(), range.min.getFullYear(), range.max.getFullYear()].forEach(year => years.add(year));
    const options = [...years].sort((a,b) => a-b).map(year => `<option value="${year}">${year}</option>`).join('');
    const select = find('#atlas-calendar-year');
    if (select.innerHTML !== options) select.innerHTML = options;
    select.value = String(anchor.getFullYear());
  }

  function renderCalendar(withFocus = false) {
    if (!active) return;
    const selected = parse(active.input.value);
    const now = key(today());
    find('#atlas-calendar-label').textContent = monthDate.format(anchor);
    find('#atlas-calendar-selected').textContent = selected ? displayDate.format(selected) : 'Choose A Date';
    find('#atlas-calendar-context').textContent = `${active.label} · ${active.input.required ? 'Required' : 'Optional'}`;
    find('#atlas-calendar-month').value = String(anchor.getMonth());
    yearOptions();
    const first = localDate(anchor.getFullYear(), anchor.getMonth(), 1);
    const start = moveDays(first, -first.getDay());
    const grid = find('.atlas-calendar-grid');
    const fragment = document.createDocumentFragment();
    for (let week = 0; week < 6; week++) {
      const row = document.createElement('div');
      row.className = 'atlas-calendar-week';
      row.setAttribute('role', 'row');
      for (let column = 0; column < 7; column++) {
        const day = moveDays(start, week*7+column);
        const value = key(day);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'atlas-calendar-day';
        button.setAttribute('role', 'gridcell');
        button.dataset.date = value;
        button.textContent = day.getDate();
        button.setAttribute('aria-label', fullDate.format(day));
        button.setAttribute('aria-selected', String(Boolean(selected && value === key(selected))));
        button.tabIndex = value === key(focusedDay) ? 0 : -1;
        if (day.getMonth() !== anchor.getMonth()) button.classList.add('is-outside');
        if (value === now) {button.classList.add('is-today');button.setAttribute('aria-current', 'date');}
        if (selected && value === key(selected)) button.classList.add('is-selected');
        button.disabled = !allowed(day);
        row.appendChild(button);
      }
      fragment.appendChild(row);
    }
    grid.replaceChildren(fragment);
    const range = bounds(active);
    find('[data-calendar-action="prev"]').disabled = localDate(anchor.getFullYear(), anchor.getMonth(), 0) < range.min;
    find('[data-calendar-action="next"]').disabled = localDate(anchor.getFullYear(), anchor.getMonth()+1, 1) > range.max;
    find('[data-calendar-action="today"]').disabled = !allowed(today());
    find('[data-calendar-action="clear"]').disabled = !active.input.value || active.input.required;
    position();
    if (withFocus) focusDay();
  }

  function open(control) {
    close(false);
    active = control;
    const selected = clamp(parse(control.input.value) || today());
    focusedDay = selected;
    anchor = localDate(selected.getFullYear(), selected.getMonth(), 1);
    const host = control.input.closest('dialog[open]') || document.body;
    if (panel.parentNode !== host) host.appendChild(panel);
    control.trigger.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    if (supportsPopover) panel.showPopover();
    renderCalendar(true);
  }

  function select(value) {
    if (!active || (value && !allowed(parse(value)))) return;
    const input = active.input;
    const id = input.id;
    close(false);
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    input.dispatchEvent(new Event('change', {bubbles: true}));
    // Saving an item replaces its detail panel. Restore to the new trigger.
    restoreFocus(id);
  }

  function browse(year, month, day = focusedDay.getDate(), withFocus = false) {
    const first = localDate(year, month, 1);
    if (first.getFullYear() < 1 || first.getFullYear() > 9999) return;
    const last = localDate(first.getFullYear(), first.getMonth()+1, 0);
    focusedDay = clamp(localDate(first.getFullYear(), first.getMonth(), Math.min(day, last.getDate())));
    anchor = localDate(focusedDay.getFullYear(), focusedDay.getMonth(), 1);
    renderCalendar(withFocus);
  }

  panel.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled || !active) return;
    if (button.dataset.date) {select(button.dataset.date);return;}
    const action = button.dataset.calendarAction;
    if (action === 'close') close(true);
    if (action === 'clear') select('');
    if (action === 'today') select(key(today()));
    if (action === 'prev' || action === 'next') browse(anchor.getFullYear(), anchor.getMonth()+(action === 'prev' ? -1 : 1));
  });

  panel.addEventListener('change', event => {
    if (!active) return;
    if (event.target.id === 'atlas-calendar-month') browse(anchor.getFullYear(), Number(event.target.value));
    if (event.target.id === 'atlas-calendar-year') browse(Number(event.target.value), anchor.getMonth());
  });

  panel.addEventListener('focusin', event => {
    if (!event.target.dataset.date) return;
    const date = parse(event.target.dataset.date);
    if (!date) return;
    focusedDay = date;
    panel.querySelectorAll('.atlas-calendar-day').forEach(button => button.tabIndex = button === event.target ? 0 : -1);
  });

  document.addEventListener('keydown', event => {
    if (!active) return;
    if (event.key === 'Escape') {event.preventDefault();event.stopImmediatePropagation();close(true);return;}
    const button = event.target.closest('.atlas-calendar-day');
    if (!button) return;
    const current = parse(button.dataset.date);
    const deltas = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7};
    let next = null;
    if (Object.hasOwn(deltas, event.key)) next = moveDays(current, deltas[event.key]);
    if (event.key === 'Home') next = moveDays(current, -current.getDay());
    if (event.key === 'End') next = moveDays(current, 6-current.getDay());
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      const direction = event.key === 'PageUp' ? -1 : 1;
      browse(current.getFullYear()+(event.shiftKey ? direction : 0), current.getMonth()+(event.shiftKey ? 0 : direction), current.getDate(), true);
      return;
    }
    if (next) {
      event.preventDefault();
      focusedDay = clamp(next);
      anchor = localDate(focusedDay.getFullYear(), focusedDay.getMonth(), 1);
      renderCalendar(true);
    }
    if (event.key === 'Enter' || event.key === ' ') {event.preventDefault();select(button.dataset.date);}
  }, true);

  document.addEventListener('pointerdown', event => {
    if (active && !panel.contains(event.target) && !active.trigger.contains(event.target)) close(false);
  }, true);
  document.addEventListener('focusin', event => {
    if (active && !panel.contains(event.target) && !active.trigger.contains(event.target)) close(false);
  });
  document.addEventListener('change', event => {
    const control = controls.get(event.target);
    if (control) syncControl(control);
  });
  document.addEventListener('reset', event => {
    const form = event.target;
    if (active?.input.form === form) close(false);
    queueMicrotask(() => {
      controls.forEach(control => {if (control.input.form === form) {control.input.value = control.initialValue;syncControl(control);}});
    });
  });
  document.addEventListener('close', () => {
    if (active && active.input.closest('dialog:not([open])')) close(false);
  }, true);
  window.addEventListener('resize', position);
  window.visualViewport?.addEventListener('resize', position);
  window.addEventListener('scroll', event => {
    if (active && !panel.contains(event.target)) close(false);
  }, true);
  window.addEventListener('hashchange', () => close(false));

  new MutationObserver(records => {
    const datesAdded = records.some(record => [...record.addedNodes].some(node => node.nodeType === 1 && (node.matches('input[type="date"]') || node.querySelector('input[type="date"]'))));
    if (datesAdded || (active && !active.input.isConnected) || [...controls.keys()].some(input => !input.isConnected)) queueSweep();
  }).observe(document.body, {childList: true, subtree: true});
  enhanceAll();
}());
