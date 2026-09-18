#!/usr/bin/env node

'use strict';

const fs = require('fs');
const debugPort = process.env.CHROME_DEBUG_PORT || '9224';
const baseUrl = (process.env.TAHOE_BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const browserUrl = `http://127.0.0.1:${debugPort}`;
const outputDirectory = process.env.TAHOE_SCREENSHOT_DIR || '/tmp';
let requestId = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function createTarget() {
  const response = await fetch(`${browserUrl}/json/new?about%3Ablank`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Unable to create Chrome target: ${response.status}`);
  return response.json();
}

async function closeTarget(targetId) {
  try { await fetch(`${browserUrl}/json/close/${targetId}`); } catch (error) {}
}

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Map();
  const errors = [];

  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const callback = pending.get(message.id);
      if (!callback) return;
      pending.delete(message.id);
      if (message.error) callback.reject(new Error(message.error.message));
      else callback.resolve(message.result || {});
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails || {};
      errors.push((details.exception && details.exception.description) || details.text || 'Runtime exception');
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map((argument) => argument.value || argument.description || '').join(' '));
    }
    const callbacks = listeners.get(message.method) || [];
    callbacks.splice(0).forEach((callback) => callback(message.params));
  });

  function send(method, params = {}) {
    requestId += 1;
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  }

  function once(method) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), 8000);
      const callbacks = listeners.get(method) || [];
      callbacks.push((params) => {
        clearTimeout(timer);
        resolve(params);
      });
      listeners.set(method, callbacks);
    });
  }

  async function evaluate(expression) {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) {
      throw new Error((response.exceptionDetails.exception && response.exceptionDetails.exception.description) || response.exceptionDetails.text);
    }
    return response.result && response.result.value;
  }

  async function navigate(url) {
    const loaded = once('Page.loadEventFired');
    await send('Page.navigate', { url });
    await loaded;
  }

  async function screenshot(name) {
    const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(`${outputDirectory}/${name}`, Buffer.from(result.data, 'base64'));
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try {
      localStorage.removeItem('site-calendar-custom-pto-v1');
      localStorage.setItem('site-theme', 'dark');
      localStorage.setItem('site-theme-override', JSON.stringify({ theme: 'dark', expiresAt: Date.now() + 3600000 }));
    } catch (error) {}`
  });

  return { socket, errors, send, evaluate, navigate, screenshot };
}

async function selectView(client, view) {
  const result = await client.evaluate(`(() => {
    const tab = document.querySelector('[data-calendar-view="${view}"]');
    if (!tab) return false;
    tab.click();
    return true;
  })()`);
  assert(result, `Missing ${view} view tab`);
  await wait(430);
  return client.evaluate(`(() => ({
    active: document.querySelector('[data-calendar-view="${view}"]').classList.contains('is-active'),
    dayHidden: document.getElementById('calendarDayView').hidden,
    weekHidden: document.getElementById('calendarWeekView').hidden,
    monthHidden: document.getElementById('calendarMonthView').hidden,
    yearHidden: document.getElementById('calendarYearView').hidden,
    label: document.getElementById('calendarMonthLabel').textContent.trim()
  }))()`);
}

async function main() {
  fs.mkdirSync(outputDirectory, { recursive: true });
  const target = await createTarget();
  const client = await connect(target);

  try {
    await client.navigate(`${baseUrl}/calendar.html`);
    await wait(700);

    const initial = await client.evaluate(`(() => ({
      tabs: Array.from(document.querySelectorAll('[data-calendar-view]')).map((tab) => tab.dataset.calendarView),
      monthCells: document.querySelectorAll('#calendarGrid .calendar-cell').length,
      holidays: document.querySelectorAll('#holidayList .holiday-list-item').length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    }))()`);
    assert(JSON.stringify(initial.tabs) === JSON.stringify(['day', 'week', 'month', 'year']), 'Calendar tabs are incomplete or out of order');
    assert(initial.monthCells === 42, `Month view rendered ${initial.monthCells} cells instead of 42`);
    assert(initial.holidays === 10, `Holiday ledger rendered ${initial.holidays} items instead of 10`);
    assert(initial.overflow <= 2, `Desktop calendar overflows by ${initial.overflow}px`);

    const cosmicInitial = await client.evaluate(`(() => ({
      canvasReady: document.getElementById('calendarCosmosCanvas').width > 0,
      heroOrbit: Boolean(document.querySelector('.calendar-command-orbit')),
      planets: document.querySelectorAll('[data-cosmic-month]').length,
      festivalSketches: document.querySelectorAll('#holidayList .festival-sketch svg').length,
      festivalTypes: new Set(Array.from(document.querySelectorAll('#holidayList .holiday-list-item')).map((item) => Array.from(item.classList).find((name) => name.startsWith('holiday-list-item--')))).size,
      canvasPointerEvents: getComputedStyle(document.getElementById('calendarCosmosCanvas')).pointerEvents
    }))()`);
    assert(cosmicInitial.canvasReady && cosmicInitial.canvasPointerEvents === 'none', 'Cosmic canvas did not initialize safely');
    assert(cosmicInitial.heroOrbit && cosmicInitial.planets === 12, 'Hero orbit or twelve-month map is missing');
    assert(cosmicInitial.festivalSketches === 10 && cosmicInitial.festivalTypes >= 8, `Festival visuals are incomplete (${JSON.stringify(cosmicInitial)})`);
    await client.screenshot('calendar-cosmic-hero.png');

    const day = await selectView(client, 'day');
    assert(day.active && !day.dayHidden && day.weekHidden && day.monthHidden && day.yearHidden, 'Day view visibility is incorrect');
    assert(await client.evaluate(`document.querySelectorAll('#calendarDayView .calendar-day-card').length === 1`), 'Day view did not render its agenda');

    const week = await selectView(client, 'week');
    assert(week.active && week.dayHidden && !week.weekHidden && week.monthHidden && week.yearHidden, 'Week view visibility is incorrect');
    assert(await client.evaluate(`document.querySelectorAll('#calendarWeekView .calendar-week-column').length === 7`), 'Week view does not contain seven days');
    const weekLabelBefore = week.label;
    await client.evaluate(`document.getElementById('nextMonthBtn').click()`);
    await wait(400);
    const weekLabelAfter = await client.evaluate(`document.getElementById('calendarMonthLabel').textContent.trim()`);
    assert(weekLabelAfter !== weekLabelBefore, 'Next-week control did not change the week');
    await client.evaluate(`document.getElementById('prevMonthBtn').click()`);
    await wait(400);
    assert(await client.evaluate(`document.getElementById('calendarMonthLabel').textContent.trim()`) === weekLabelBefore, 'Previous-week control did not return to the original week');

    const year = await selectView(client, 'year');
    assert(year.active && year.dayHidden && year.weekHidden && year.monthHidden && !year.yearHidden, 'Year view visibility is incorrect');
    assert(await client.evaluate(`document.querySelectorAll('#calendarYearView .calendar-year-month').length === 12`), 'Year view does not contain twelve months');
    await client.evaluate(`document.getElementById('section-calendar').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await wait(780);
    await client.screenshot('calendar-year-view.png');

    await selectView(client, 'month');
    await client.evaluate(`document.getElementById('nextMonthBtn').click()`);
    await wait(430);
    const october = await client.evaluate(`(() => ({
      label: document.getElementById('calendarMonthLabel').textContent.trim(),
      events: Array.from(document.querySelectorAll('#calendarGrid [data-event-date]')).map((node) => node.textContent.trim())
    }))()`);
    assert(/October 2026/.test(october.label) && october.events.includes('Gandhi Jayanti'), 'Month jump did not open October holiday data');
    await client.evaluate(`Array.from(document.querySelectorAll('#calendarGrid [data-event-date]')).find((node) => node.textContent.includes('Gandhi Jayanti')).click()`);
    await wait(430);
    assert(await client.evaluate(`!document.getElementById('calendarDayView').hidden && /Gandhi Jayanti/.test(document.getElementById('calendarDayView').textContent)`), 'Clicking a holiday did not open its Day view');

    const searchResult = await client.evaluate(`(() => {
      const search = document.getElementById('holidaySearch');
      search.value = 'Holi';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      return Array.from(document.querySelectorAll('#holidayList .holiday-list-item strong')).map((node) => node.textContent.trim());
    })()`);
    assert(searchResult.length === 1 && searchResult[0] === 'Holi', `Search returned unexpected holidays: ${searchResult.join(', ')}`);
    await client.evaluate(`(() => {
      const search = document.getElementById('holidaySearch');
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);

    await client.evaluate(`document.getElementById('ptoDatePicker').scrollIntoView({ behavior: 'instant', block: 'center' })`);
    await wait(820);
    const pickerOpen = await client.evaluate(`(() => {
      document.getElementById('ptoDateTrigger').click();
      const popover = document.getElementById('ptoDatePopover');
      const panel = document.getElementById('ptoDatePicker').closest('.calendar-panel');
      const panelRect = panel.getBoundingClientRect();
      return {
        visible: !popover.hidden,
        options: popover.querySelectorAll('[data-pto-picker-date]').length,
        width: popover.getBoundingClientRect().width,
        expanded: document.getElementById('ptoDateTrigger').getAttribute('aria-expanded'),
        notesRemoved: !document.body.textContent.includes('Office Notes') && !document.body.textContent.includes('PTO Notes'),
        removedPanels: !document.body.textContent.includes('Jump To Holiday Months') && !document.body.textContent.includes('Coverage'),
        nextHolidayMoved: Boolean(document.querySelector('.calendar-spotlight #nextHolidayTitle')),
        panelRevealed: panel.classList.contains('is-revealed'),
        panelOpacity: getComputedStyle(panel).opacity,
        panelTop: panelRect.top,
        panelBottom: panelRect.bottom
      };
    })()`);
    assert(pickerOpen.visible && pickerOpen.expanded === 'true', 'Custom PTO date picker did not open');
    assert(pickerOpen.options === 42 && pickerOpen.width <= 306, `Custom date picker is not compact (${JSON.stringify(pickerOpen)})`);
    assert(pickerOpen.notesRemoved, 'Removed notes panels are still present');
    assert(pickerOpen.removedPanels && pickerOpen.nextHolidayMoved, 'Hero holiday summary was not simplified correctly');
    assert(pickerOpen.panelRevealed && Number(pickerOpen.panelOpacity) > 0.9, `PTO panel did not reveal after navigation (${JSON.stringify(pickerOpen)})`);
    await wait(220);
    await client.screenshot('calendar-pto-date-picker.png');

    const pickerSelection = await client.evaluate(`(() => {
      document.querySelector('[data-pto-picker-date="2026-09-18"]').click();
      return {
        value: document.getElementById('ptoDate').value,
        display: document.getElementById('ptoDateDisplay').textContent.trim(),
        closed: document.getElementById('ptoDatePopover').hidden
      };
    })()`);
    assert(pickerSelection.value === '2026-09-18' && /18 September 2026/.test(pickerSelection.display) && pickerSelection.closed, 'Custom date selection did not update and close correctly');

    await client.evaluate(`(() => {
      document.getElementById('ptoType').value = 'earned';
      document.getElementById('ptoLabel').value = 'Planning Leave';
      document.getElementById('ptoForm').requestSubmit();
    })()`);
    await wait(550);
    const pto = await client.evaluate(`(() => ({
      saved: JSON.parse(localStorage.getItem('site-calendar-custom-pto-v1') || '[]'),
      summary: document.getElementById('summaryTotalPto').textContent.trim(),
      monthLabel: document.getElementById('calendarMonthLabel').textContent.trim(),
      eventVisible: Array.from(document.querySelectorAll('#calendarGrid [data-event-date]')).some((node) => node.textContent.includes('Planning Leave'))
    }))()`);
    assert(pto.saved.length === 1 && pto.saved[0].title === 'Planning Leave', 'PTO form did not persist the new leave entry');
    assert(pto.summary === '8' && /September 2026/.test(pto.monthLabel) && pto.eventVisible, 'Saved PTO did not populate the summary and Month view');

    await client.evaluate(`document.getElementById('section-cosmic').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await wait(820);
    const cosmicMap = await client.evaluate(`(() => ({
      planets: document.querySelectorAll('[data-cosmic-month]').length,
      holidayMarkers: document.querySelectorAll('.cosmic-event-marker--holiday').length,
      ptoMarkers: document.querySelectorAll('.cosmic-event-marker--pto').length,
      nextMarkers: document.querySelectorAll('.cosmic-event-marker.is-next').length,
      ptoMetric: document.getElementById('cosmicPtoCount').textContent.trim(),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    }))()`);
    assert(cosmicMap.planets === 12 && cosmicMap.holidayMarkers === 9 && cosmicMap.ptoMarkers === 8 && cosmicMap.nextMarkers === 1, `Cosmic map signals are incorrect (${JSON.stringify(cosmicMap)})`);
    assert(cosmicMap.ptoMetric === '8' && cosmicMap.overflow <= 2, 'Cosmic map did not refresh after PTO creation or caused overflow');
    await client.screenshot('calendar-cosmic-year-map.png');

    await client.evaluate(`document.querySelector('[data-cosmic-month="2026-10"]').click()`);
    await wait(520);
    assert(await client.evaluate(`/October 2026/.test(document.getElementById('calendarMonthLabel').textContent)`), 'Cosmic month planet did not open the related month');
    await client.evaluate(`document.querySelector('[data-cosmic-date="2026-10-02"]').click()`);
    await wait(520);
    assert(await client.evaluate(`!document.getElementById('calendarDayView').hidden && /Gandhi Jayanti/.test(document.getElementById('calendarDayView').textContent)`), 'Cosmic holiday marker did not open its Day view');

    const ledgerLayout = await client.evaluate(`(() => {
      document.getElementById('section-holidays').scrollIntoView({ behavior: 'instant', block: 'start' });
      const list = document.getElementById('holidayList');
      const item = list.querySelector('.holiday-list-item');
      return {
        columns: getComputedStyle(list).gridTemplateColumns.split(' ').length,
        itemHeight: item.getBoundingClientRect().height,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
      };
    })()`);
    assert(ledgerLayout.columns === 2 && ledgerLayout.itemHeight < 140, `Holiday cards are not compact (${JSON.stringify(ledgerLayout)})`);
    assert(ledgerLayout.overflow <= 2, `Ledger overflows by ${ledgerLayout.overflow}px`);
    await wait(780);
    await client.screenshot('calendar-compact-ledger.png');

    await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await wait(450);
    await client.evaluate(`document.getElementById('section-calendar').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await wait(780);
    const mobile = await client.evaluate(`(() => ({
      tabWidths: Array.from(document.querySelectorAll('[data-calendar-view]')).map((tab) => tab.getBoundingClientRect().width),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      viewportScrolls: document.getElementById('calendarViewViewport').scrollWidth > document.getElementById('calendarViewViewport').clientWidth,
      orbitGridColumns: getComputedStyle(document.getElementById('cosmicMonthOrbit')).gridTemplateColumns.split(' ').length,
      orbitEventsHidden: getComputedStyle(document.getElementById('cosmicEventOrbit')).display === 'none'
    }))()`);
    assert(mobile.tabWidths.every((width) => width >= 70), `Mobile view tabs are too small (${mobile.tabWidths.join(', ')})`);
    assert(mobile.overflow <= 2, `Mobile document overflows by ${mobile.overflow}px`);
    assert(mobile.orbitGridColumns >= 2 && mobile.orbitEventsHidden, `Mobile orbit fallback is not active (${JSON.stringify(mobile)})`);
    await client.screenshot('calendar-mobile-views.png');

    await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await client.evaluate(`(() => {
      document.documentElement.setAttribute('data-theme', 'light');
      localStorage.setItem('site-theme', 'light');
      localStorage.setItem('site-theme-override', JSON.stringify({ theme: 'light', expiresAt: Date.now() + 3600000 }));
      window.scrollTo({ top: 0, behavior: 'instant' });
    })()`);
    await wait(620);

    const lightTheme = await client.evaluate(`(() => {
      const canvas = getComputedStyle(document.getElementById('calendarCosmosCanvas'));
      const heroCore = getComputedStyle(document.querySelector('.calendar-command-core strong'));
      const yearCore = getComputedStyle(document.querySelector('.cosmic-year-core strong'));
      const sync = getComputedStyle(document.querySelector('.cosmic-sync-state'));
      const signals = getComputedStyle(document.querySelector('.cosmic-month-planet.has-signals .cosmic-month-signals'));
      const ring = getComputedStyle(document.querySelector('.cosmic-orbit-ring--outer'));
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        canvasOpacity: Number(canvas.opacity),
        heroCoreColor: heroCore.color,
        yearCoreColor: yearCore.color,
        syncColor: sync.color,
        syncBackground: sync.backgroundColor,
        signalColor: signals.color,
        ringColor: ring.borderTopColor,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
      };
    })()`);
    assert(lightTheme.theme === 'light', 'Calendar did not enter light mode');
    assert(lightTheme.canvasOpacity >= 0.4, `Light cosmic canvas is too faint (${lightTheme.canvasOpacity})`);
    assert(/255, 255, 255/.test(lightTheme.heroCoreColor) && /255, 255, 255/.test(lightTheme.yearCoreColor), `Light core labels lost contrast (${JSON.stringify(lightTheme)})`);
    assert(lightTheme.syncColor !== lightTheme.syncBackground && lightTheme.signalColor !== 'rgba(0, 0, 0, 0)', `Light orbital labels are not visible (${JSON.stringify(lightTheme)})`);
    assert(!/rgba\([^)]*,\s*0\)$/.test(lightTheme.ringColor) && lightTheme.overflow <= 2, `Light orbital geometry is hidden or overflows (${JSON.stringify(lightTheme)})`);
    await client.screenshot('calendar-light-hero.png');

    for (const view of ['day', 'week', 'month', 'year']) {
      const state = await selectView(client, view);
      assert(state.active, `Light ${view} view did not activate`);
    }
    await selectView(client, 'month');
    await client.evaluate(`document.getElementById('todayMonthBtn').click()`);
    await wait(520);
    await client.evaluate(`document.getElementById('section-calendar').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await wait(780);

    const finishDetails = await client.evaluate(`(() => {
      const sketch = document.querySelector('#holidayList .festival-sketch');
      const sketchSvg = sketch.querySelector('svg');
      const sketchRect = sketch.getBoundingClientRect();
      const svgRect = sketchSvg.getBoundingClientRect();
      const search = document.querySelector('.calendar-search');
      const searchIcon = document.querySelector('.calendar-search .icon-search2');
      const todayCell = document.querySelector('#calendarGrid .calendar-cell.is-today');
      const ptoCell = document.querySelector('#calendarGrid .calendar-cell.has-pto');
      const holidayCell = document.querySelector('#calendarGrid .calendar-cell.has-holiday');
      const event = document.querySelector('#calendarGrid .calendar-event');
      return {
        label: document.getElementById('calendarMonthLabel').textContent.trim(),
        sketchOffsetX: Math.abs((sketchRect.left + sketchRect.width / 2) - (svgRect.left + svgRect.width / 2)),
        sketchOffsetY: Math.abs((sketchRect.top + sketchRect.height / 2) - (svgRect.top + svgRect.height / 2)),
        searchBackground: getComputedStyle(search).backgroundColor,
        searchBorder: getComputedStyle(search).borderTopWidth,
        searchIconPosition: getComputedStyle(searchIcon).position,
        gridGap: getComputedStyle(document.getElementById('calendarGrid')).columnGap,
        cellBorder: getComputedStyle(todayCell).borderTopWidth,
        todayOrbit: getComputedStyle(todayCell.querySelector('.calendar-day-badge'), '::before').content,
        ptoOrbit: getComputedStyle(ptoCell.querySelector('.calendar-day-badge'), '::before').content,
        holidayOrbit: getComputedStyle(holidayCell.querySelector('.calendar-day-badge'), '::before').content,
        eventLabel: event && event.getAttribute('aria-label'),
        ledgerCopy: document.querySelector('#section-holidays .calendar-panel-copy').textContent.trim(),
        coreWidth: document.querySelector('.calendar-command-core').getBoundingClientRect().width,
        syncDotWidth: parseFloat(getComputedStyle(document.querySelector('.calendar-orbit-chip--sync'), '::before').width),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
      };
    })()`);
    assert(/September 2026/.test(finishDetails.label), `Today did not return the light Month view to September (${JSON.stringify(finishDetails)})`);
    assert(finishDetails.sketchOffsetX <= 1 && finishDetails.sketchOffsetY <= 1, `Festival sketch is not centered (${JSON.stringify(finishDetails)})`);
    assert(finishDetails.searchBackground === 'rgba(0, 0, 0, 0)' && finishDetails.searchBorder === '0px' && finishDetails.searchIconPosition === 'absolute', `Search surface still has broken wrapper edges (${JSON.stringify(finishDetails)})`);
    assert(finishDetails.gridGap === '1px' && finishDetails.cellBorder === '0px', `Calendar grid still has doubled borders (${JSON.stringify(finishDetails)})`);
    assert(finishDetails.todayOrbit !== 'none' && finishDetails.ptoOrbit !== 'none' && finishDetails.holidayOrbit !== 'none', `Creative date markers are missing (${JSON.stringify(finishDetails)})`);
    assert(/Plan ahead with every office holiday/.test(finishDetails.ledgerCopy) && !/hardcoded/i.test(finishDetails.ledgerCopy), `Holiday Ledger copy was not refreshed (${JSON.stringify(finishDetails)})`);
    assert(/^(Office holiday|Personal leave):/.test(finishDetails.eventLabel || '') && finishDetails.coreWidth >= 130 && finishDetails.syncDotWidth >= 10 && finishDetails.overflow <= 2, `Calendar marker accessibility or sync sizing regressed (${JSON.stringify(finishDetails)})`);
    await client.screenshot('calendar-light-month.png');
    await client.evaluate(`document.getElementById('section-cosmic').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await wait(780);
    await client.screenshot('calendar-light-cosmic-map.png');
    await client.evaluate(`document.getElementById('section-holidays').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await wait(780);
    await client.screenshot('calendar-light-ledger.png');

    await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await client.evaluate(`document.getElementById('section-cosmic').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await wait(720);
    const lightMobile = await client.evaluate(`(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      columns: getComputedStyle(document.getElementById('cosmicMonthOrbit')).gridTemplateColumns.split(' ').length,
      signalColor: getComputedStyle(document.querySelector('.cosmic-month-planet.has-signals .cosmic-month-signals')).color,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    }))()`);
    assert(lightMobile.theme === 'light' && lightMobile.columns >= 2 && lightMobile.overflow <= 2, `Light mobile fallback is incomplete (${JSON.stringify(lightMobile)})`);
    await client.screenshot('calendar-light-mobile-cosmic.png');

    await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

    await client.send('Emulation.setEmulatedMedia', {
      media: 'screen',
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
    await client.navigate(`${baseUrl}/calendar.html`);
    await wait(720);
    const reduced = await client.evaluate(`(() => ({
      ringAnimation: getComputedStyle(document.querySelector('.cosmic-orbit-ring')).animationName,
      todayAnimation: getComputedStyle(document.querySelector('.calendar-cell.is-today .calendar-day-badge')).animationName,
      revealOpacity: getComputedStyle(document.querySelector('.calendar-hero-panel')).opacity,
      scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    }))()`);
    assert(reduced.ringAnimation === 'none' && reduced.todayAnimation === 'none', `Reduced-motion animations remain active (${JSON.stringify(reduced)})`);
    assert(Number(reduced.revealOpacity) > 0.99 && reduced.scrollBehavior === 'auto' && reduced.overflow <= 2, `Reduced-motion fallback is incomplete (${JSON.stringify(reduced)})`);

    assert(client.errors.length === 0, `Browser errors: ${client.errors.join(' | ')}`);
    console.log('PASS Day, Week, Month, and Year calendar views');
    console.log('PASS period navigation, holiday selection, search, and PTO creation');
    console.log('PASS compact custom PTO date picker and removed notes panels');
    console.log('PASS cosmic canvas, orbital navigation, and festival sketches');
    console.log('PASS compact ledger cards and mobile calendar controls');
    console.log('PASS centered sketches, clean edges, and orbital date markers');
    console.log('PASS high-contrast light theme across desktop and mobile');
    console.log('PASS reduced-motion fallback');
    console.log(`Screenshots: ${outputDirectory}/calendar-cosmic-hero.png, ${outputDirectory}/calendar-year-view.png, ${outputDirectory}/calendar-cosmic-year-map.png, ${outputDirectory}/calendar-compact-ledger.png, ${outputDirectory}/calendar-pto-date-picker.png, ${outputDirectory}/calendar-mobile-views.png, ${outputDirectory}/calendar-light-hero.png, ${outputDirectory}/calendar-light-month.png, ${outputDirectory}/calendar-light-cosmic-map.png, ${outputDirectory}/calendar-light-ledger.png, ${outputDirectory}/calendar-light-mobile-cosmic.png`);
  } finally {
    client.socket.close();
    await closeTarget(target.id);
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
