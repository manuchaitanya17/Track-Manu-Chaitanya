#!/usr/bin/env node
'use strict';

// Requires Node 22+ and an isolated Chrome profile; no npm packages are needed.
// python3 -m http.server 4183 --bind 127.0.0.1
// Chrome --headless=new --remote-debugging-port=9234 --user-data-dir=/tmp/epics-test-profile
// CHROME_DEBUG_PORT=9234 EPICS_BASE_URL=http://127.0.0.1:4183 node scripts/validate-epics-browser.js
// Set EPICS_CALENDAR_ONLY=1 to run only capitalization and custom-calendar checks.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const debugPort = process.env.CHROME_DEBUG_PORT || '9234';
const baseUrl = (process.env.EPICS_BASE_URL || 'http://127.0.0.1:4183').replace(/\/$/, '');
const browserUrl = `http://127.0.0.1:${debugPort}`;
const screenshotDirectory = process.env.EPICS_SCREENSHOT_DIR || '/tmp/manu-epics-validation';
const storageKey = 'manu.epic-workspace.v1';
const passes = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function connect() {
  const response = await fetch(`${browserUrl}/json/new?about%3Ablank`, { method: 'PUT' });
  assert(response.ok, `Unable to create isolated Chrome target (${response.status})`);
  const target = await response.json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();
  const errors = [];
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const callback = pending.get(message.id);
      if (!callback) return;
      pending.delete(message.id);
      clearTimeout(callback.timer);
      if (message.error) callback.reject(new Error(message.error.message));
      else callback.resolve(message.result || {});
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params.exceptionDetails || {};
      const frame = detail.stackTrace?.callFrames?.[0];
      errors.push((detail.exception?.description || detail.text || 'Runtime exception') + (frame?.url ? ` at ${frame.url}:${frame.lineNumber + 1}` : ''));
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map((argument) => argument.value || argument.description || '').join(' '));
    }
    if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
      errors.push(`Resource ${message.params.response.status}: ${message.params.response.url}`);
    }
    if (message.method === 'Network.loadingFailed' && !message.params.canceled) {
      errors.push(`Resource failed: ${message.params.errorText}`);
    }
    const callbacks = listeners.get(message.method) || [];
    callbacks.splice(0).forEach((callback) => callback(message.params));
  });

  function send(method, params = {}) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 10000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  function once(method) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), 10000);
      const callbacks = listeners.get(method) || [];
      callbacks.push((params) => { clearTimeout(timer); resolve(params); });
      listeners.set(method, callbacks);
    });
  }

  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result?.value;
  }

  async function navigate(url) {
    const loaded = once('Page.loadEventFired');
    const result = await send('Page.navigate', { url });
    assert(!result.errorText, `Navigation failed: ${result.errorText}`);
    // Chrome treats navigation to an existing hash as the same document.
    // Explicitly reload so persistence checks exercise a fresh script instance.
    if (!result.loaderId) await send('Page.reload');
    await loaded;
    await wait(180);
  }

  async function click(selector) {
    const clicked = await evaluate(`(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node || node.disabled || !node.getClientRects().length) return false;
      node.focus({ preventScroll: true }); node.click(); return true;
    })()`);
    assert(clicked, `Missing visible clickable ${selector}`);
    await wait(120);
  }

  async function setFields(form, fields) {
    await evaluate(`(() => {
      const form = document.querySelector(${JSON.stringify(form)});
      if (!form) throw new Error('Missing form');
      for (const [name, value] of Object.entries(${JSON.stringify(fields)})) {
        const field = form.elements.namedItem(name);
        if (!field) throw new Error('Missing field: ' + name);
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
  }

  async function change(selector, value) {
    await evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)});
      if (!field) throw new Error('Missing field: ' + ${JSON.stringify(selector)});
      field.focus();
      field.value = ${JSON.stringify(value)};
      field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await wait(140);
  }

  async function route(hash) {
    await evaluate(`location.hash = ${JSON.stringify(hash)}`);
    await wait(180);
  }

  async function screenshot(name) {
    const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(screenshotDirectory, name), Buffer.from(result.data, 'base64'));
  }

  async function viewport(width, height = 900) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await wait(200);
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: screenshotDirectory });
  await viewport(1440, 1000);
  return {
    errors, send, evaluate, navigate, click, setFields, change, route, screenshot, viewport,
    async close() { socket.close(); await fetch(`${browserUrl}/json/close/${target.id}`); }
  };
}

async function snapshot(client) {
  return client.evaluate(`(() => ({
    route: location.hash,
    heading: document.querySelector('#main-content h1')?.textContent.trim() || '',
    text: document.getElementById('main-content')?.textContent || '',
    stored: localStorage.getItem(${JSON.stringify(storageKey)}),
    cards: [...document.querySelectorAll('.item-card h3 a, .item-row .row-title a')].map((link) => ({ title: link.textContent.trim(), href: link.getAttribute('href') })),
    xss: Boolean(window.__epicXSS)
  }))()`);
}

async function createItem(client, title, root = false, useCalendar = false) {
  await client.click(root ? '#primary-create' : '[data-action="create-child"]');
  assert(await client.evaluate('document.getElementById("create-dialog").open'), 'Create dialog did not open');
  await client.setFields('#create-form', {
    title, description: `Browser validation description for ${title}`,
    ...(useCalendar ? {} : { startDate: '2026-10-11', targetDate: '2026-11-11' })
  });
  if (useCalendar) {
    await selectDate(client, 'create-start', '2026-10-11', 'October');
    await selectDate(client, 'create-target', '2026-11-11', 'November');
  }
  await client.click('#create-submit');
  const state = await snapshot(client);
  assert(/^#\/item\/.+/.test(state.route), `${title}: creation did not navigate to the new item page (${state.route})`);
  assert(state.text.includes(title), `${title}: new detail page is missing the title`);
  assert(!await client.evaluate('document.getElementById("create-dialog").open'), `${title}: create dialog remained open`);
  return state.route;
}

async function addComment(client, comment) {
  await client.setFields('#comment-form', { comment });
  await client.click('#comment-form [type="submit"]');
  const state = await snapshot(client);
  assert(state.text.includes(comment), 'Posted comment is missing from its item page');
  assert(!state.xss, 'A comment executed markup');
}

async function checkLayout(client, width) {
  await client.viewport(width, width < 700 ? 844 : 1000);
  await client.evaluate('window.scrollTo({top:0,left:0,behavior:"instant"})');
  await wait(50);
  const layout = await client.evaluate(`(() => ({
    width: innerWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    heading: Boolean(document.querySelector('#main-content h1')?.getClientRects().length),
    main: Boolean(document.getElementById('main-content')?.getClientRects().length),
    offenders: [...document.querySelectorAll('main *, header *, aside *')].filter((node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return rect.width && style.position !== 'fixed' && (rect.left < -2 || rect.right > innerWidth + 2);
    }).slice(0, 8).map((node) => node.tagName.toLowerCase() + (node.id ? '#' + node.id : '.' + String(node.className).split(' ').slice(0, 2).join('.')))
  }))()`);
  assert(layout.overflow <= 2, `Viewport ${width}: document overflows ${layout.overflow}px (${layout.offenders.join(', ')})`);
  assert(layout.heading && layout.main, `Viewport ${width}: main content is not visible`);
  await client.screenshot(`epics-${width}.png`);
}

async function eventually(client, expression, message, timeout = 8000) {
  const deadline = Date.now() + timeout;
  do {
    if (await client.evaluate(expression)) return;
    await wait(100);
  } while (Date.now() < deadline);
  throw new Error(message);
}

async function key(client, name, modifiers = 0) {
  const codes = { Escape: 27, Enter: 13, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34 };
  const code = name === ' ' ? 'Space' : name;
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code, windowsVirtualKeyCode: codes[name], modifiers });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: codes[name], modifiers });
  await wait(100);
}

async function pointerClick(client, selector) {
  const point = await client.evaluate(`(() => {
    const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  await wait(120);
}

async function pointerOutsideCalendar(client) {
  const point = await client.evaluate(`(() => {
    const dialog = document.getElementById('create-dialog');
    const bounds = dialog.getBoundingClientRect();
    const picker = document.getElementById('atlas-date-popover').getBoundingClientRect();
    const left = Math.max(0, bounds.left) + 8;
    const right = Math.min(innerWidth, bounds.right) - 8;
    const top = Math.max(0, bounds.top) + 8;
    const bottom = Math.min(innerHeight, bounds.bottom) - 8;
    const candidates = [{x:left,y:top},{x:right,y:top},{x:left,y:bottom},{x:right,y:bottom}];
    return candidates.find((point) => {
      const outside = point.x < picker.left || point.x > picker.right || point.y < picker.top || point.y > picker.bottom;
      return outside && dialog.contains(document.elementFromPoint(point.x,point.y));
    }) || null;
  })()`);
  assert(point, 'No visible area inside the create dialog and outside its calendar');
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  await wait(120);
}

async function openCalendar(client, id) {
  await eventually(client, `Boolean(document.getElementById(${JSON.stringify(id + '-trigger')}))`, `Date field ${id} was not enhanced`);
  await client.evaluate(`document.getElementById(${JSON.stringify(id + '-trigger')}).scrollIntoView({block:'center',behavior:'instant'})`);
  // Let the preceding scroll event finish before opening a picker that dismisses on scroll.
  await wait(100);
  await client.click(`#${id}-trigger`);
  await eventually(client, `document.getElementById(${JSON.stringify(id + '-trigger')})?.getAttribute('aria-expanded') === 'true' && Boolean(document.getElementById('atlas-date-popover')?.getClientRects().length)`, `Calendar did not open for ${id}`);
}

async function calendarView(client, year, month) {
  const options = await client.evaluate(`(() => {
    const year = [...document.getElementById('atlas-calendar-year').options].find((option) => option.value === ${JSON.stringify(String(year))} || option.textContent.trim() === ${JSON.stringify(String(year))});
    const month = [...document.getElementById('atlas-calendar-month').options].find((option) => option.textContent.toLowerCase().includes(${JSON.stringify(month.toLowerCase())}));
    return { year: year?.value, month: month?.value };
  })()`);
  assert(options.year !== undefined && options.month !== undefined, `Calendar dropdowns do not offer ${month} ${year}`);
  await client.change('#atlas-calendar-year', options.year);
  await client.change('#atlas-calendar-month', options.month);
  assert(await client.evaluate(`document.getElementById('atlas-calendar-label').textContent.includes(${JSON.stringify(String(year))})`), `Calendar caption did not update to ${year}`);
}

async function selectDate(client, id, date, month) {
  await openCalendar(client, id);
  await calendarView(client, Number(date.slice(0, 4)), month);
  await client.click(`.atlas-calendar-day[data-date="${date}"]`);
  assert(await client.evaluate(`document.getElementById(${JSON.stringify(id)}).value === ${JSON.stringify(date)}`), `${id}: calendar selection did not update its field`);
  assert(await client.evaluate(`document.getElementById(${JSON.stringify(id + '-trigger')}).getAttribute('aria-expanded') === 'false'`), `${id}: calendar remained open after selection`);
}

async function calendarBounds(client, width, screenshot) {
  const bounds = await client.evaluate(`(() => {
    const picker = document.getElementById('atlas-date-popover');
    const rect = picker.getBoundingClientRect();
    const day = picker.querySelector('.atlas-calendar-day:not(:disabled)');
    const cell = day.getBoundingClientRect();
    const top = document.elementFromPoint(cell.left + cell.width / 2, cell.top + cell.height / 2);
    const context = document.createElement('canvas').getContext('2d');
    const controls = [...picker.querySelectorAll('#atlas-calendar-month, #atlas-calendar-year, [data-calendar-action="prev"], [data-calendar-action="next"]')].map((control) => {
      const box = control.getBoundingClientRect();
      const style = getComputedStyle(control);
      context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      const label = control.selectedOptions?.[0]?.textContent || '';
      const available = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
      return { selector: control.id ? '#' + control.id : control.dataset.calendarAction, left:box.left, right:box.right, width:box.width, label, textWidth:context.measureText(label).width, available };
    });
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height, viewportHeight: innerHeight, covered: !day.contains(top), controls };
  })()`);
  assert(bounds.width > 200 && bounds.height > 200, `Calendar at ${width}px is not fully rendered`);
  assert(bounds.left >= -1 && bounds.right <= width + 1 && bounds.top >= -1 && bounds.bottom <= bounds.viewportHeight + 1, `Calendar at ${width}px is clipped: ${JSON.stringify(bounds)}`);
  assert(!bounds.covered, `Calendar at ${width}px is covered by another element or dialog`);
  for (const control of bounds.controls) {
    assert(control.left >= bounds.left && control.right <= bounds.right, `Calendar at ${width}px clips ${control.selector}: ${JSON.stringify(control)}`);
    assert(control.textWidth <= control.available + 1, `Calendar at ${width}px truncates ${control.selector}: ${JSON.stringify(control)}`);
  }
  await client.screenshot(screenshot);
}

async function assertDateCaptions(client, ids, width) {
  const fields = await client.evaluate(`(() => ${JSON.stringify(ids)}.map((id) => {
    const input = document.getElementById(id);
    const trigger = document.getElementById(id + '-trigger');
    const label = trigger.querySelector('.atlas-date-value');
    return { selector:'#' + trigger.id, value:input.value, width:trigger.getBoundingClientRect().width, label:label.textContent, available:label.clientWidth, needed:label.scrollWidth };
  }))()`);
  for (const field of fields) {
    assert(!field.value || field.needed <= field.available + 1, `Date caption at ${width}px is truncated: ${JSON.stringify(field)}`);
  }
}

async function validateCalendar(client, itemRoute) {
  await client.viewport(1440, 1000);
  await client.route(itemRoute);
  await eventually(client, 'document.getElementById("item-start")?.type === "hidden" && document.getElementById("item-target")?.type === "hidden"', 'Item date fields retain native date controls');
  assert(await client.evaluate('document.querySelectorAll("input[type=date]").length === 0'), 'A native date picker remains in the workspace');
  const baseline = await client.evaluate(`({start:document.getElementById('item-start').value,target:document.getElementById('item-target').value})`);
  assert(await client.evaluate(`(() => {
    const input = document.getElementById('item-start');
    const trigger = document.getElementById('item-start-trigger');
    const text = trigger.textContent;
    return input.dataset.field === 'startDate' && trigger.tagName === 'BUTTON' && trigger.getAttribute('aria-haspopup') === 'dialog' && /2026/.test(text) && /Oct|October/i.test(text) && /11/.test(text);
  })()`), 'Saved start date is missing from the styled, accessible trigger');
  const beforeBrowse = (await snapshot(client)).stored;
  await openCalendar(client, 'item-target');
  await client.click('[data-calendar-action="next"]');
  await client.click('[data-calendar-action="prev"]');
  await calendarView(client, 2028, 'January');
  assert((await snapshot(client)).stored === beforeBrowse, 'Browsing calendar months or years changed saved data');
  await client.screenshot('calendar-detail-desktop.png');
  await client.click('[data-calendar-action="close"]');
  assert(await client.evaluate('document.activeElement?.id === "item-target-trigger"'), 'Closing the calendar did not return focus to its trigger');
  await selectDate(client, 'item-target', '2028-01-25', 'January');
  assert(await client.evaluate('document.activeElement?.id === "item-target-trigger"'), 'Date selection lost trigger focus during item rerender');
  await selectDate(client, 'item-start', '2026-10-12', 'October');
  const saved = (await snapshot(client)).stored;
  await client.navigate(`${baseUrl}/epics.html${itemRoute}`);
  assert((await snapshot(client)).stored === saved && await client.evaluate('document.getElementById("item-start").value === "2026-10-12" && document.getElementById("item-target").value === "2028-01-25"'), 'Calendar dates did not persist after reload');
  await openCalendar(client, 'item-target');
  await calendarView(client, 2026, 'October');
  assert(await client.evaluate('document.querySelector(".atlas-calendar-day[data-date=\\"2026-10-11\\"]")?.disabled === true'), 'Target calendar permits a date before the start');
  await client.click('[data-calendar-action="close"]');
  await openCalendar(client, 'item-start');
  await calendarView(client, 2028, 'January');
  assert(await client.evaluate('document.querySelector(".atlas-calendar-day[data-date=\\"2028-01-26\\"]")?.disabled === true'), 'Start calendar permits a date after the target');
  await key(client, 'Escape');
  assert(await client.evaluate('document.getElementById("item-start-trigger").getAttribute("aria-expanded") === "false" && document.activeElement?.id === "item-start-trigger"'), 'Escape did not dismiss the item calendar and restore focus');

  // Keyboard movement previews dates; only an explicit commit may save data.
  await openCalendar(client, 'item-target');
  await calendarView(client, 2028, 'January');
  await client.evaluate('document.querySelector(".atlas-calendar-day[data-date=\\"2028-01-12\\"]").focus()');
  const beforeKeys = (await snapshot(client)).stored;
  for (const [name, expected, modifiers] of [
    ['ArrowRight', '2028-01-13', 0], ['ArrowLeft', '2028-01-12', 0],
    ['ArrowDown', '2028-01-19', 0], ['ArrowUp', '2028-01-12', 0],
    ['Home', '2028-01-09', 0], ['End', '2028-01-15', 0],
    ['PageDown', '2028-02-15', 0], ['PageUp', '2028-01-15', 0],
    ['PageDown', '2029-01-15', 8], ['PageUp', '2028-01-15', 8]
  ]) {
    await key(client, name, modifiers);
    const focus = await client.evaluate('({date:document.activeElement?.dataset.date,id:document.activeElement?.id,tag:document.activeElement?.tagName})');
    assert(focus.date === expected, `${name}${modifiers ? ' with Shift' : ''}: calendar focus did not move to ${expected} (${JSON.stringify(focus)})`);
  }
  assert((await snapshot(client)).stored === beforeKeys, 'Keyboard browsing dates changed saved data');
  await key(client, 'Enter');
  assert(await client.evaluate('document.getElementById("item-target").value === "2028-01-15" && document.activeElement?.id === "item-target-trigger"'), 'Enter did not commit the focused date and restore focus');
  await openCalendar(client, 'item-target');
  await client.evaluate('document.querySelector(".atlas-calendar-day[data-date=\\"2028-01-16\\"]").focus()');
  await key(client, ' ');
  assert(await client.evaluate('document.getElementById("item-target").value === "2028-01-16"'), 'Space did not commit the focused date');
  await openCalendar(client, 'item-target');
  await client.click('[data-calendar-action="clear"]');
  assert(await client.evaluate(`document.getElementById('item-target').value === '' && window.EpicStore.getItem(${JSON.stringify(itemRoute.split('/').pop())}).targetDate === '' && document.getElementById('item-start').max === ''`), 'Clearing a saved target did not persist or release its start-date constraint');
  await openCalendar(client, 'item-target');
  assert(await client.evaluate('document.getElementById("item-target").value === ""'), 'Opening a cleared target calendar filled its date');
  await client.click('[data-calendar-action="close"]');
  await selectDate(client, 'item-target', '2028-01-16', 'January');
  await openCalendar(client, 'item-target');
  await pointerClick(client, '#main-content h1');
  assert(await client.evaluate('document.getElementById("item-target-trigger").getAttribute("aria-expanded") === "false"'), 'Clicking outside the calendar did not close it');

  for (const width of [390, 320]) {
    await client.viewport(width, 844);
    await assertDateCaptions(client, ['item-start', 'item-target'], width);
    await openCalendar(client, 'item-target');
    await calendarView(client, 2028, 'September');
    await calendarBounds(client, width, `calendar-detail-${width}.png`);
    await key(client, 'Escape');
  }
  passes.push('Styled date controls, future dates, chronology, persistence, keyboard navigation, dismissals, focus, and mobile viewport bounds');

  // Create forms share the styled picker, without committing drafts to storage.
  for (const width of [390, 320]) {
    await client.viewport(width, 844);
    await client.click('[data-action="create-child"]');
    const beforeDraft = (await snapshot(client)).stored;
    assert(await client.evaluate('document.getElementById("create-start").type === "hidden" && document.getElementById("create-start").name === "startDate" && document.getElementById("create-start").value === "" && document.getElementById("create-target").value === ""'), 'Create dialog lost its hidden date values or form field names');
    await openCalendar(client, 'create-start');
    assert(await client.evaluate('document.getElementById("create-start").value === ""'), 'Opening an empty calendar filled the date field');
    await calendarView(client, 2026, 'September');
    await calendarBounds(client, width, `calendar-create-${width}.png`);
    await key(client, 'Escape');
    assert(await client.evaluate('document.getElementById("create-dialog").open && document.getElementById("create-start-trigger").getAttribute("aria-expanded") === "false" && document.activeElement?.id === "create-start-trigger"'), 'Escape dismissed the create dialog instead of only its calendar');
    await openCalendar(client, 'create-start');
    await client.click('[data-calendar-action="today"]');
    assert(await client.evaluate(`(() => {
      const now = new Date(); const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
      return document.getElementById('create-start').value === today;
    })()`), 'Today did not set the current local date');
    await openCalendar(client, 'create-start');
    await client.click('[data-calendar-action="clear"]');
    assert(await client.evaluate('document.getElementById("create-start").value === "" && document.getElementById("create-target").min === ""'), 'Clear did not reset the date and chronology constraint');
    await selectDate(client, 'create-start', '2026-10-12', 'October');
    await assertDateCaptions(client, ['create-start'], width);
    await openCalendar(client, 'create-target');
    await calendarView(client, 2026, 'October');
    assert(await client.evaluate('document.querySelector(".atlas-calendar-day[data-date=\\"2026-10-11\\"]")?.disabled === true'), 'Create target calendar does not enforce its selected start date');
    await pointerOutsideCalendar(client);
    assert(await client.evaluate('document.getElementById("create-dialog").open && document.getElementById("create-target-trigger").getAttribute("aria-expanded") === "false"'), 'Outside click did not close only the calendar inside the create dialog');
    assert((await snapshot(client)).stored === beforeDraft, 'Editing dates in an unsubmitted create dialog modified saved data');
    await key(client, 'Escape');
    assert(!await client.evaluate('document.getElementById("create-dialog").open'), 'A second Escape did not dismiss the create dialog');
  }
  await client.viewport(1440, 1000);
  await client.change('#item-start', baseline.start);
  await client.change('#item-target', baseline.target);
  passes.push('Create-dialog calendar layers, empty-date behavior, Today/Clear, constraints, Escape priority, and unsaved drafts at 390/320px');
}

async function validateCalendarOnly() {
  fs.mkdirSync(screenshotDirectory, { recursive: true });
  const client = await connect();
  try {
    await client.navigate(`${baseUrl}/epics.html#/epics`);
    await client.evaluate(`localStorage.removeItem(${JSON.stringify(storageKey)}); location.reload()`);
    await wait(350);
    assert((await snapshot(client)).heading.includes('My Epics'), 'Overview heading is missing the capitalized Epics label');
    assert(await client.evaluate('document.getElementById("primary-create").textContent.includes("New Epic")'), 'Primary creation label is missing the capitalized Epic');
    const epic = await createItem(client, 'Calendar validation Epic', true, true);
    await validateCalendar(client, epic);
    assert(client.errors.length === 0, `Calendar browser errors: ${[...new Set(client.errors)].join(' | ')}`);
    passes.forEach((message) => console.log(`PASS ${message}`));
    console.log(`Screenshots: ${screenshotDirectory}`);
  } catch (error) {
    await client.screenshot('calendar-failure.png').catch(() => {});
    if (client.errors.length) console.error([...new Set(client.errors)].join('\n'));
    throw error;
  } finally { await client.close(); }
}

async function validateNavigation() {
  const client = await connect();
  try {
    for (const width of [1440, 390]) {
      await client.viewport(width, width === 390 ? 844 : 1000);
      await client.navigate(`${baseUrl}/index.html`);
      await eventually(client, '!document.body.classList.contains("is-page-loading")', 'Home page loader did not finish');
      if (width === 390) {
        await client.click('.navbar-toggler');
        await wait(400);
        assert(await client.evaluate('document.querySelector(".navbar-toggler").getAttribute("aria-expanded") === "true"'), 'Mobile website navigation did not open');
      }
      const nav = await client.evaluate(`(() => {
        const link = document.querySelector('#pb-navbar .navbar-nav a[href="epics.html"]');
        if (!link) return null;
        const rect = link.getBoundingClientRect();
        return { label: link.textContent.trim(), left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      })()`);
      assert(nav && nav.label === 'Epics' && nav.width > 0 && nav.height > 0, `Website at ${width}px is missing its visible Epics navigation link`);
      assert(nav.left >= -2 && nav.right <= width + 2, `Website Epics navigation link is clipped at ${width}px`);
      if (width === 390) await client.screenshot('home-epics-mobile.png');
      await client.click('#pb-navbar .navbar-nav a[href="epics.html"]');
      await eventually(client, 'location.pathname.endsWith("/epics.html") && Boolean(document.querySelector("#main-content h1"))', `Website Epics link did not open the workspace at ${width}px`);
      // A cross-document animation must finish before changing viewport size.
      await wait(600);
    }
    const runtimeErrors = client.errors.filter((message) => !message.startsWith('Resource'));
    assert(runtimeErrors.length === 0, `Website navigation threw errors: ${runtimeErrors.join(' | ')}`);
    passes.push('Website Epics navigation is visible and functional at desktop/mobile sizes');
  } finally { await client.close(); }
}

async function run() {
  fs.mkdirSync(screenshotDirectory, { recursive: true });
  const client = await connect();
  try {
    await client.navigate(`${baseUrl}/epics.html#/epics`);
    await client.evaluate(`localStorage.removeItem(${JSON.stringify(storageKey)}); location.reload()`);
    await wait(350);
    const empty = await snapshot(client);
    assert(empty.route === '#/epics' && empty.cards.length === 0, 'Fresh workspace did not render an empty epics overview');
    assert(empty.heading.includes('My Epics'), 'Overview heading is missing the capitalized Epics label');
    assert(await client.evaluate('document.getElementById("primary-create").textContent.includes("New Epic")'), 'Primary creation label is missing the capitalized Epic');
    assert(await client.evaluate('Boolean(window.EpicStore)'), 'window.EpicStore is missing');
    passes.push('Empty workspace and local storage initialization');
    await checkLayout(client, 1440);

    const epic = await createItem(client, 'Validation epic', true, true);
    await addComment(client, 'Epic comment, preserved locally.');
    const sprint = await createItem(client, 'Validation sprint');
    await addComment(client, 'Sprint comment, preserved locally.');
    assert(await client.evaluate(`Boolean(document.querySelector('a[href=${JSON.stringify(epic)}]'))`), 'Sprint is missing its epic breadcrumb');
    const story = await createItem(client, 'Validation user story');
    await addComment(client, 'User story comment, preserved locally.');
    assert(await client.evaluate(`Boolean(document.querySelector('a[href=${JSON.stringify(sprint)}]'))`), 'User story is missing its sprint breadcrumb');
    const enhancement = await createItem(client, 'Validation enhancement');
    await addComment(client, 'Enhancement comment, preserved locally.');
    assert(await client.evaluate(`Boolean(document.querySelector('a[href=${JSON.stringify(story)}]'))`), 'Enhancement is missing its user story breadcrumb');
    passes.push('Epic → sprint → user story → enhancement pages, breadcrumbs, and comments');
    await validateCalendar(client, story);

    for (const [parent, child, title] of [[epic, sprint, 'Validation sprint'], [sprint, story, 'Validation user story'], [story, enhancement, 'Validation enhancement']]) {
      await client.route(parent);
      const state = await snapshot(client);
      assert(state.cards.some((card) => card.title === title && card.href === child), `${title}: parent is missing the child link`);
    }
    passes.push('Children remain linked to their own parent');

    await client.route(story);
    await client.change('[data-field="startDate"]', '2026-10-12');
    await client.change('[data-field="targetDate"]', '2026-11-12');
    const status = await client.evaluate(`(() => {
      const select = document.querySelector('[data-field="status"]');
      return [...select.options].find((option) => /done|completed/i.test(option.value + option.textContent))?.value;
    })()`);
    assert(Boolean(status), 'Status control has no completed option');
    await client.change('[data-field="status"]', status);
    const beforeReload = await snapshot(client);
    await client.navigate(`${baseUrl}/epics.html${story}`);
    const reloaded = await snapshot(client);
    assert(reloaded.stored === beforeReload.stored, 'Reload changed saved workspace contents');
    const fields = await client.evaluate(`(() => ({
      start: document.querySelector('[data-field="startDate"]').value,
      target: document.querySelector('[data-field="targetDate"]').value,
      status: document.querySelector('[data-field="status"]').value
    }))()`);
    assert(fields.start === '2026-10-12' && fields.target === '2026-11-12' && fields.status === status, 'Dates or status did not persist after reload');
    assert(reloaded.text.includes('User story comment, preserved locally.'), 'Comment did not persist after reload');
    passes.push('Dates, status, comments, hierarchy, and direct routes survive reload');
    await client.change('[data-field="targetDate"]', '2026-01-01');
    assert((await snapshot(client)).stored === reloaded.stored, 'An invalid inline date change modified saved data');
    assert(await client.evaluate('document.querySelector("[data-field=targetDate]").value === "2026-11-12"'), 'Rejected inline date did not restore the saved value');
    passes.push('Invalid inline date changes preserve saved data');

    await client.route(enhancement);
    await client.change('[data-field="status"]', status);
    for (const itemRoute of [epic, sprint, story]) {
      const id = itemRoute.split('/').pop();
      const progress = await client.evaluate(`window.EpicStore.getProgress(${JSON.stringify(id)})`);
      assert(progress.done === 1 && progress.total === 1 && progress.percent === 100, 'Completed enhancement did not roll up to its ancestors');
      await client.route(itemRoute);
      assert((await snapshot(client)).text.includes('100%'), 'Parent page does not show completed progress');
    }
    passes.push('Enhancement completion rolls up through every parent');

    await client.route(enhancement);
    await client.click('.detail-actions [data-action="edit"]');
    await client.setFields('#item-form', { title: 'Validation enhancement refined', description: 'A revised enhancement brief.', color: 'blue' });
    await client.click('#item-form [type="submit"]');
    const edited = await snapshot(client);
    assert(edited.heading === 'Validation enhancement refined' && edited.text.includes('A revised enhancement brief.'), 'Editing details did not update the item page');
    assert(!await client.evaluate('document.getElementById("item-dialog").open'), 'Edit dialog did not close after saving');
    assert(await client.evaluate('document.activeElement?.dataset.action === "edit" || document.activeElement?.id === "main-content"'), 'Saving an edit lost keyboard focus');
    await client.click('[data-action="complete"]');
    assert(await client.evaluate(`window.EpicStore.getItem(${JSON.stringify(enhancement.split('/').pop())}).status === 'active'`), 'Enhancement reopen action did not change status');
    await client.click('[data-action="complete"]');
    assert(await client.evaluate(`window.EpicStore.getItem(${JSON.stringify(enhancement.split('/').pop())}).status === 'done'`), 'Enhancement complete action did not change status');
    await client.route(story);
    await client.click('[data-action="detail-tab"][data-value="discussion"]');
    assert(await client.evaluate('Boolean(document.getElementById("comment-form")) && !document.querySelector(".detail-work-section")'), 'Discussion tab did not show its focused comment view');
    passes.push('Edit details, enhancement completion/reopen, and discussion view');

    await client.route('#/epics');
    const malicious = 'Long title ' + 'x'.repeat(90) + ' <img src=x onerror="window.__epicXSS=true">';
    const escapedRoute = await createItem(client, malicious, true);
    await addComment(client, '<svg onload="window.__epicXSS=true">Comment</svg>');
    const safe = await client.evaluate(`(() => ({
      triggered: Boolean(window.__epicXSS),
      images: document.querySelectorAll('#main-content img[src="x"]').length,
      injected: document.querySelectorAll('#main-content svg[onload]').length,
      text: document.getElementById('main-content').textContent
    }))()`);
    assert(!safe.triggered && !safe.images && !safe.injected && safe.text.includes(malicious), 'Titles or comments are interpreted as executable HTML');
    await checkLayout(client, 320);
    await client.screenshot('long-title-mobile.png');
    await client.viewport(1440, 1000);
    passes.push('Titles and comments display untrusted markup as plain text');

    await client.route(epic);
    await client.change('[data-field="status"]', 'active');
    await client.click('[data-action="detail-tab"][data-value="board"]');
    const sprintId = sprint.split('/').pop();
    await client.change(`[data-board-id="${sprintId}"]`, 'active');
    assert(await client.evaluate(`window.EpicStore.getItem(${JSON.stringify(sprintId)}).status === 'active'`), 'Board status menu did not update its sprint');
    assert(await client.evaluate(`Boolean(document.querySelector('[data-drop-status="active"] [data-drag-id="${sprintId}"]'))`), 'Updated sprint did not move to its board column');
    await client.route('#/epics');
    await client.click('[data-action="filter"][data-value="active"]');
    assert((await snapshot(client)).cards.length === 1, 'In progress filter did not select its one active epic');
    await client.click('[data-action="filter"][data-value="done"]');
    assert((await snapshot(client)).cards.length === 0, 'Completed filter included incomplete epics');
    await client.click('[data-action="filter"][data-value="all"]');
    assert((await snapshot(client)).cards.length === 2, 'All epics filter is missing an epic');
    await client.evaluate(`(() => { const field = document.getElementById('epic-search'); field.value = 'Validation epic'; field.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    assert((await snapshot(client)).cards.length === 1, 'Epic title search did not filter the list');
    await client.evaluate(`(() => { const field = document.getElementById('epic-search'); field.value = 'no matching title'; field.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    assert((await snapshot(client)).cards.length === 0, 'Unmatched search did not render an empty state');
    await client.click('[data-action="clear-filters"]');
    await client.click('[data-action="view"][data-value="list"]');
    assert(await client.evaluate('document.querySelectorAll(".item-row").length === 2'), 'List view is missing epics');
    await client.change('#sort-select', 'oldest');
    assert((await snapshot(client)).cards[0].title === 'Validation epic', 'Oldest first sorting is incorrect');
    await client.click('[data-action="view"][data-value="grid"]');
    assert(await client.evaluate('document.querySelectorAll(".item-card").length === 2'), 'Card view is missing epics');
    passes.push('Board status updates, epic filters, search, sorting, and list/card views');

    await client.route('#/roadmap');
    assert(await client.evaluate('document.querySelectorAll(".timeline-row").length === 5'), 'Roadmap did not include all dated work items');
    await checkLayout(client, 390);
    await client.screenshot('roadmap-mobile.png');
    await client.route('#/activity');
    const activity = await snapshot(client);
    assert(activity.text.includes('Validation epic') && activity.text.includes('commented'), 'Activity page did not show creation and comment history');
    await checkLayout(client, 320);
    await client.screenshot('activity-mobile.png');
    await client.viewport(1440, 1000);
    await client.route(escapedRoute);
    passes.push('Roadmap and activity show work history with responsive layouts');

    await client.click('.topbar [data-action="settings"]');
    assert(await client.evaluate('document.getElementById("settings-dialog").open'), 'Settings dialog did not open');
    await client.setFields('#settings-form', { displayName: 'Validation Manu' });
    await client.click('#settings-form [type="submit"]');
    assert(await client.evaluate('window.EpicStore.getState().settings.displayName === "Validation Manu"'), 'Profile name did not save');
    // Capture the exported blob while retaining the normal download action.
    await client.evaluate(`(() => {
      window.__originalObjectURL = URL.createObjectURL;
      URL.createObjectURL = function(blob) { window.__validationExport = blob; return window.__originalObjectURL.call(URL, blob); };
    })()`);
    await client.click('[data-action="export"]');
    const exported = await client.evaluate(`(async () => {
      URL.createObjectURL = window.__originalObjectURL;
      return window.__validationExport ? await window.__validationExport.text() : null;
    })()`);
    assert(Boolean(exported), 'Export did not create a downloadable backup');
    const backup = JSON.parse(exported);
    assert(Array.isArray(backup.items) && backup.items.length === 5, 'Backup is missing work items');
    assert(backup.items.reduce((total, item) => total + item.comments.length, 0) === 5, 'Backup is missing comments');
    await client.click('#settings-dialog [data-action="close-dialog"]');
    await addComment(client, 'Comment from the updated profile.');
    assert(await client.evaluate(`window.EpicStore.getState().items.find((item) => location.hash.endsWith(item.id)).comments.some((comment) => comment.text === 'Comment from the updated profile.' && comment.author === 'Validation Manu')`), 'New comments do not use the updated author');
    passes.push('Profile settings, comment attribution, and downloadable JSON backup');
    await client.click('[data-action="delete-comment"]');
    assert(await client.evaluate('document.getElementById("confirm-dialog").open'), 'Comment deletion did not request confirmation');
    await client.click('#confirm-submit');
    assert(await client.evaluate(`window.EpicStore.getItem(${JSON.stringify(escapedRoute.split('/').pop())}).comments.length === 1`), 'Confirmed comment deletion removed the wrong number of comments');
    await client.route('#/activity');
    assert((await snapshot(client)).text.includes('removed a comment from'), 'Comment deletion has an unreadable activity description');
    passes.push('Confirmed comment deletion and readable activity history');

    await client.route('#/epics');
    for (const width of [390, 320]) await checkLayout(client, width);
    await client.viewport(390, 844);
    await client.click('[data-action="menu"]');
    await eventually(client, 'document.getElementById("sidebar").getBoundingClientRect().left >= -2', 'Mobile navigation animation did not finish');
    const mobileMenu = await client.evaluate(`(() => {
      const menu = document.querySelector('[data-action="menu"]');
      const bounds = document.getElementById('sidebar').getBoundingClientRect();
      return { open: menu.getAttribute('aria-expanded'), left: bounds.left, right: bounds.right };
    })()`);
    assert(mobileMenu.open === 'true' && mobileMenu.left >= -2 && mobileMenu.right <= 392, 'Mobile navigation does not open inside the viewport');
    await client.click('[data-action="close-menu"]');
    assert(await client.evaluate('document.querySelector("[data-action=menu]").getAttribute("aria-expanded") === "false"'), 'Mobile navigation did not close');
    await client.click('#primary-create');
    await client.setFields('#create-form', { title: 'Invalid date item', startDate: '2026-12-25', targetDate: '2026-01-01' });
    await client.click('#create-submit');
    const invalid = await client.evaluate(`(() => ({
      open: document.getElementById('create-dialog').open,
      route: location.hash,
      validation: document.querySelector('#create-form [name="targetDate"]').validationMessage,
      error: document.getElementById('create-error').hidden ? '' : document.getElementById('create-error').textContent,
      bounds: (() => { const rect = document.getElementById('create-dialog').getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width }; })()
    }))()`);
    assert(invalid.open && invalid.route === '#/epics', 'An invalid date range created an item');
    assert(Boolean(invalid.validation) || /after|before|date|earlier/i.test(invalid.error), 'Invalid date range did not report a useful error');
    assert(invalid.bounds.left >= -2 && invalid.bounds.right <= 392, 'Mobile create dialog overflows the viewport');
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await wait(100);
    assert(!await client.evaluate('document.getElementById("create-dialog").open'), 'Escape does not close the create dialog');
    assert(await client.evaluate('document.activeElement?.id === "primary-create"'), 'Dialog dismissal did not return focus to its opener');
    passes.push('Mobile 390/320 layouts, invalid date rejection, and keyboard dialog dismissal');

    await client.viewport(1440, 1000);
    await client.route(epic);
    await client.screenshot('epic-detail-desktop.png');
    await client.route(story);
    await checkLayout(client, 320);
    await checkLayout(client, 390);
    await client.screenshot('story-detail-mobile.png');

    await client.viewport(1440, 1000);
    await client.route(epic);
    const beforeDelete = await snapshot(client);
    await client.click('[data-action="delete"]');
    assert(await client.evaluate('document.getElementById("confirm-dialog").open'), 'Delete did not request confirmation');
    assert(await client.evaluate('document.getElementById("confirm-message").textContent.includes("3 nested")'), 'Delete confirmation did not explain the three nested work items');
    await client.click('#confirm-dialog [data-action="close-dialog"]');
    assert((await snapshot(client)).stored === beforeDelete.stored, 'Canceling deletion changed saved data');
    await client.click('[data-action="delete"]');
    await client.click('#confirm-submit');
    assert((await snapshot(client)).route === '#/epics', 'Deleting an epic did not return to its overview');
    const afterDelete = await client.evaluate('window.EpicStore.getState()');
    assert(afterDelete.items.length === 1 && afterDelete.items[0].id === escapedRoute.split('/').pop(), 'Recursive deletion left orphaned descendants or deleted another epic');
    passes.push('Delete confirmation, cancel, and recursive descendant deletion');

    await client.click('.topbar [data-action="settings"]');
    const beforeInvalidImport = await snapshot(client);
    await client.evaluate(`(() => {
      const data = new DataTransfer();
      data.items.add(new File(['{invalid JSON'], 'invalid-backup.json', {type:'application/json'}));
      const input = document.getElementById('import-file'); input.files = data.files;
      input.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await wait(150);
    assert((await snapshot(client)).stored === beforeInvalidImport.stored, 'Invalid backup changed saved data');
    assert(await client.evaluate('!document.getElementById("settings-error").hidden && document.getElementById("settings-error").textContent.includes("JSON")'), 'Invalid backup did not report an import error');
    await client.evaluate(`(() => {
      const data = new DataTransfer();
      data.items.add(new File([${JSON.stringify(exported)}], 'valid-backup.json', {type:'application/json'}));
      const input = document.getElementById('import-file'); input.files = data.files;
      input.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await wait(150);
    assert(await client.evaluate('document.getElementById("confirm-dialog").open'), 'Import did not request replacement confirmation');
    await client.click('#confirm-submit');
    const restored = await client.evaluate('window.EpicStore.getState()');
    assert(JSON.stringify(restored) === JSON.stringify(backup), 'Restored workspace does not match its exported backup');
    passes.push('Invalid backup rejection and complete confirmed JSON restore');

    await client.evaluate(`localStorage.setItem(${JSON.stringify(storageKey)}, '{damaged data')`);
    await client.navigate(`${baseUrl}/epics.html#/epics`);
    const damaged = await client.evaluate(`(() => ({
      raw: localStorage.getItem(${JSON.stringify(storageKey)}),
      warning: !document.getElementById('storage-banner').hidden,
      available: window.EpicStore.storageStatus().available
    }))()`);
    assert(damaged.raw === '{damaged data' && damaged.warning && !damaged.available, 'Damaged browser data was overwritten or did not show a recovery warning');
    await client.click('.topbar [data-action="settings"]');
    await client.click('[data-action="reset"]');
    assert(await client.evaluate('document.getElementById("confirm-dialog").open'), 'Reset did not request confirmation');
    await client.click('#confirm-dialog [data-action="close-dialog"]');
    assert(await client.evaluate(`localStorage.getItem(${JSON.stringify(storageKey)}) === '{damaged data'`), 'Canceling reset removed damaged data');
    await client.click('.topbar [data-action="settings"]');
    await client.click('[data-action="reset"]');
    await client.click('#confirm-submit');
    assert(await client.evaluate('window.EpicStore.getState().items.length === 0 && window.EpicStore.storageStatus().available && document.getElementById("storage-banner").hidden'), 'Confirmed reset did not recover a usable empty workspace');
    passes.push('Damaged local data is preserved, and confirmed reset recovers the workspace');

    // Verify direct file access uses its own local browser storage.
    if (process.env.EPICS_SKIP_FILE_TEST !== '1') {
      const fileUrl = pathToFileURL(path.resolve(__dirname, '..', 'epics.html')).href;
      await client.navigate(`${fileUrl}#/epics`);
      await client.evaluate(`localStorage.removeItem(${JSON.stringify(storageKey)}); location.reload()`);
      await wait(250);
      const fileEpic = await createItem(client, 'File access validation epic', true);
      await client.navigate(`${fileUrl}${fileEpic}`);
      const fileState = await snapshot(client);
      assert(fileState.text.includes('File access validation epic') && fileState.stored, 'Opening epics.html directly does not preserve browser data');
      passes.push('Direct file:// launch and local persistence');
    }
    assert(client.errors.length === 0, `Browser errors: ${[...new Set(client.errors)].join(' | ')}`);
    passes.push('No browser runtime exceptions or console errors');
    await validateNavigation();
    passes.forEach((message) => console.log(`PASS ${message}`));
    console.log(`Screenshots: ${screenshotDirectory}`);
  } catch (error) {
    await client.screenshot('failure.png').catch(() => {});
    throw error;
  } finally {
    await client.close();
  }
}

(process.env.EPICS_CALENDAR_ONLY === '1' ? validateCalendarOnly() : run()).catch((error) => { passes.forEach((message) => console.log(`PASS ${message}`)); console.error(`FAIL ${error.stack || error}`); process.exitCode = 1; });
