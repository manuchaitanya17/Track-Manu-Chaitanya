#!/usr/bin/env node
'use strict';

// Node 22+, an isolated Chrome profile, and the local static server are required.
// CHROME_DEBUG_PORT=9234 node scripts/validate-epics-sidebar.js
const fs = require('fs');
const path = require('path');
const debugPort = process.env.CHROME_DEBUG_PORT || '9234';
const baseUrl = (process.env.EPICS_BASE_URL || 'http://127.0.0.1:4183').replace(/\/$/, '');
const browserUrl = `http://127.0.0.1:${debugPort}`;
const screenshotDirectory = process.env.EPICS_SCREENSHOT_DIR || '/tmp/manu-epics-sidebar-validation';
const workspaceKey = 'manu.epic-workspace.v1';
const widthKey = 'manu.epic-workspace.sidebar-width.v1';
const passes = [];
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
function assert(condition, message) { if (!condition) throw new Error(message); }
function near(actual, expected, message) { assert(Math.abs(actual - expected) <= 1, `${message}: expected ${expected}, got ${actual}`); }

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
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map(arg => arg.value || arg.description || '').join(' '));
    if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) errors.push(`Resource ${message.params.response.status}: ${message.params.response.url}`);
    (listeners.get(message.method) || []).splice(0).forEach(callback => callback(message.params));
  });
  function send(method, params = {}) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 10000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  }
  async function until(expression, message) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (await evaluate(expression)) return;
      await wait(50);
    }
    throw new Error(message);
  }
  async function navigate() {
    const loaded = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Workspace load event timed out')), 10000);
      listeners.set('Page.loadEventFired', [() => { clearTimeout(timer); resolve(); }]);
    });
    const result = await send('Page.navigate', { url: `${baseUrl}/epics.html#/epics` });
    if (!result.loaderId) await send('Page.reload');
    await loaded;
    await until("document.readyState === 'complete' && Boolean(window.EpicStore) && Boolean(document.getElementById('sidebar-resizer'))", 'Workspace/sidebar did not initialize');
    await wait(180);
  }
  async function viewport(width, height = 1000) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width <= 800 });
    await wait(380);
  }
  async function key(key, shift = false) {
    const codes = { ArrowLeft: 37, ArrowRight: 39, Escape: 27, Enter: 13, Home: 36, End: 35 };
    const params = { key, code: key, windowsVirtualKeyCode: codes[key], nativeVirtualKeyCode: codes[key], modifiers: shift ? 8 : 0 };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
    await wait(80);
  }
  async function point(selector) {
    return evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: Math.min(r.y + r.height / 2, 380) }; })()`);
  }
  async function pointer(type, point, options = {}) {
    await send('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, ...options });
  }
  async function dragStart() {
    const origin = await point('#sidebar-resizer');
    await pointer('mouseMoved', origin);
    await pointer('mousePressed', origin, { button: 'left', buttons: 1, clickCount: 1 });
    return origin;
  }
  async function dragTo(width, release = true) {
    const before = await geometry();
    const origin = await dragStart();
    const end = { x: origin.x + width - before.sidebar.width, y: origin.y };
    for (let step = 1; step <= 6; step += 1) await pointer('mouseMoved', { x: origin.x + (end.x - origin.x) * step / 6, y: end.y }, { buttons: 1 });
    if (release) await pointer('mouseReleased', end, { button: 'left', buttons: 0, clickCount: 1 });
    await wait(100);
    return end;
  }
  async function click(selector, count = 1) {
    const at = await point(selector);
    await pointer('mouseMoved', at);
    await pointer('mousePressed', at, { button: 'left', buttons: 1, clickCount: count });
    await pointer('mouseReleased', at, { button: 'left', buttons: 0, clickCount: count });
    await wait(380);
  }
  async function focusHandle() { await evaluate("document.getElementById('sidebar-resizer').focus()"); }
  async function geometry() {
    return evaluate(`(() => {
      const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { x:r.x, right:r.right, width:r.width, height:r.height }; };
      const handle = document.getElementById('sidebar-resizer');
      return { sidebar:rect('#sidebar'), main:rect('.main-shell'), handle:rect('#sidebar-resizer'), viewport:innerWidth,
        handleVisible:getComputedStyle(handle).display !== 'none' && getComputedStyle(handle).visibility !== 'hidden',
        minimum:Number(handle.getAttribute('aria-valuemin')), maximum:Number(handle.getAttribute('aria-valuemax')), current:Number(handle.getAttribute('aria-valuenow')),
        horizontalOverflow:Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) > innerWidth + 1,
        stored:localStorage.getItem(${JSON.stringify(widthKey)}), data:localStorage.getItem(${JSON.stringify(workspaceKey)}) };
    })()`);
  }
  async function screenshot(name) {
    const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(screenshotDirectory, name), Buffer.from(result.data, 'base64'));
  }
  await send('Page.enable');
  await send('Page.bringToFront');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  return { send, evaluate, navigate, viewport, key, dragStart, dragTo, pointer, click, focusHandle, geometry, screenshot, errors,
    async close() { socket.close(); await fetch(`${browserUrl}/json/close/${target.id}`, {signal:AbortSignal.timeout(2000)}).catch(() => {}); } };
}

async function run() {
  fs.mkdirSync(screenshotDirectory, { recursive: true });
  const client = await connect();
  try {
    await client.viewport(1440);
    await client.navigate();
    await client.evaluate(`localStorage.removeItem(${JSON.stringify(widthKey)}); window.EpicStore.reset(); window.EpicStore.create({type:'epic', title:'Software Engineering and Architecture Planning', description:'Sidebar validation fixture', startDate:'2026-10-12', targetDate:'2027-01-15'});`);
    await client.navigate();
    const baseline = await client.geometry();
    const preservedData = baseline.data;
    near(baseline.sidebar.width, 232, 'Default desktop sidebar width');
    assert(baseline.handleVisible && baseline.minimum === 200 && baseline.maximum === 480 && baseline.current === 232, 'Accessible resize separator has incorrect initial limits');
    assert(await client.evaluate("(() => { const handle=document.getElementById('sidebar-resizer'); return handle.getAttribute('role')==='separator' && handle.getAttribute('aria-orientation')==='vertical' && handle.tabIndex===0 && Boolean(handle.getAttribute('aria-label')); })()"), 'Sidebar handle is not an accessible keyboard control');
    passes.push('Desktop resize handle exposes its role, current width, and limits');

    await client.dragTo(410);
    let state = await client.geometry();
    near(state.sidebar.width, 410, 'Pointer drag expands sidebar');
    near(state.main.x, 410, 'Main area follows sidebar without overlap');
    assert(state.current === 410 && state.stored !== null && !state.horizontalOverflow, 'Dragged width is not exposed, saved, or fits poorly');
    await client.screenshot('sidebar-expanded-desktop.png');
    await client.navigate();
    near((await client.geometry()).sidebar.width, 410, 'Dragged preference survives reload');
    passes.push('Real pointer dragging resizes sidebar and main area, with reload persistence');

    await client.focusHandle();
    await client.key('ArrowRight'); near((await client.geometry()).sidebar.width, 420, 'ArrowRight step');
    await client.key('ArrowLeft', true); near((await client.geometry()).sidebar.width, 380, 'Shift+ArrowLeft step');
    await client.key('Home'); near((await client.geometry()).sidebar.width, 200, 'Home minimum');
    await client.key('End'); near((await client.geometry()).sidebar.width, 480, 'End maximum');
    await client.key('ArrowRight'); near((await client.geometry()).sidebar.width, 480, 'Keyboard maximum clamp');
    await client.key('Enter'); near((await client.geometry()).sidebar.width, 232, 'Enter resets desktop default');
    await client.navigate(); near((await client.geometry()).sidebar.width, 232, 'Reset survives reload');
    passes.push('Keyboard increments, Shift increments, bounds, and Enter reset work');

    await client.dragTo(310);
    const beforeCancel = await client.geometry();
    const end = await client.dragTo(420, false);
    near((await client.geometry()).sidebar.width, 420, 'Live drag preview');
    await client.key('Escape');
    await client.pointer('mouseReleased', end, { button:'left', buttons:0, clickCount:1 });
    state = await client.geometry();
    near(state.sidebar.width, 310, 'Escape restores pre-drag width');
    assert(state.stored === beforeCancel.stored, 'Canceled drag modified saved preference');
    await client.dragTo(430); near((await client.geometry()).sidebar.width, 430, 'Drag remains functional after cancellation');
    const beforeLostCapture = await client.geometry();
    await client.evaluate("document.getElementById('sidebar-resizer').addEventListener('pointerdown', event => { window.__sidebarTestPointerId=event.pointerId; }, {once:true})");
    const lostEnd = await client.dragTo(460, false);
    const captureBefore = await client.evaluate("document.getElementById('sidebar-resizer').hasPointerCapture(window.__sidebarTestPointerId)");
    if (captureBefore) {
      await client.evaluate("document.getElementById('sidebar-resizer').releasePointerCapture(window.__sidebarTestPointerId)");
      await client.pointer('mouseMoved', { x:lostEnd.x + 1, y:lostEnd.y }, { buttons:1 });
    } else {
      // Headless CDP mouse events may not establish native pointer capture.
      // Exercise the same browser event handler after a real active drag.
      await client.evaluate("document.getElementById('sidebar-resizer').dispatchEvent(new PointerEvent('lostpointercapture', {pointerId:window.__sidebarTestPointerId, bubbles:true}))");
    }
    await wait(80);
    await client.pointer('mouseReleased', lostEnd, { button:'left', buttons:0, clickCount:1 });
    state = await client.geometry();
    near(state.sidebar.width, 430, 'Lost pointer capture cancels drag');
    assert(state.stored === beforeLostCapture.stored, 'Lost pointer capture saved an unfinished drag');
    await client.click('#sidebar-resizer', 2); near((await client.geometry()).sidebar.width, 232, 'Double-click resets default');
    passes.push('Escape and lost capture cancel without saving; subsequent drag and double-click reset work');

    await client.dragTo(650); near((await client.geometry()).sidebar.width, 480, 'Pointer maximum clamp');
    await client.dragTo(90); near((await client.geometry()).sidebar.width, 200, 'Pointer minimum clamp');
    await client.dragTo(450);
    const widePreference = (await client.geometry()).stored;
    await client.viewport(900);
    state = await client.geometry();
    near(state.sidebar.width, 380, 'Narrow desktop clamps sidebar to retain main space');
    near(state.main.width, 520, 'Narrow desktop retains usable main width');
    assert(state.stored === widePreference && !state.horizontalOverflow && state.maximum === 380, 'Viewport clamping overwrote the preferred width, overflowed, or kept stale limits');
    await client.viewport(801);
    state = await client.geometry();
    near(state.sidebar.width, 281, 'Sidebar width at desktop breakpoint');
    assert(state.handleVisible && !state.horizontalOverflow && state.main.width >= 520 && state.maximum === 281, 'Small desktop sidebar overlap or overflow');
    await client.screenshot('sidebar-801.png');
    await client.viewport(1440);
    near((await client.geometry()).sidebar.width, 450, 'Preferred width is restored after enlarging viewport');
    passes.push('Pointer clamping and responsive bounds retain main space without losing preferred width');

    for (const width of [1440, 1001]) {
      await client.viewport(width);
      await client.dragTo(480);
      state = await client.geometry();
      near(state.sidebar.width, 480, `Maximum sidebar fits ${width}px overview`);
      assert(!state.horizontalOverflow && state.main.width >= 520, `Overview overflows at ${width}px with maximum sidebar`);
      await client.evaluate("location.hash='#/item/'+window.EpicStore.getState().items[0].id");
      await wait(220);
      state = await client.geometry();
      assert(!state.horizontalOverflow && state.main.x === 480 && state.data === preservedData, `Detail page overlaps, overflows, or changes data at ${width}px`);
      await client.screenshot(`sidebar-detail-${width}.png`);
      await client.evaluate("location.hash='#/epics'");
      await wait(180);
    }
    await client.viewport(1440);
    await client.dragTo(450);
    passes.push('Overview and Epic detail fit at 1440px and 1001px with sidebar at maximum width');

    for (const width of [800, 390, 320]) {
      await client.viewport(width, 900);
      state = await client.geometry();
      assert(!state.handleVisible, `Resize control remains available on mobile at ${width}`);
      near(state.main.x, 0, `Mobile main margin at ${width}`);
      assert(!state.horizontalOverflow && state.stored === widePreference, `Mobile transition changes preferred width or overflows at ${width}`);
      await client.click('.mobile-menu');
      state = await client.geometry();
      near(state.sidebar.x, 0, `Mobile sidebar opens at ${width}`);
      near(state.sidebar.width, 270, `Mobile drawer stays usable at ${width}`);
      assert(await client.evaluate("document.body.classList.contains('sidebar-open') && document.querySelector('.mobile-menu').getAttribute('aria-expanded')==='true'"), 'Mobile drawer did not open with matching accessible state');
      await client.screenshot(`sidebar-mobile-${width}.png`);
      await client.key('Escape');
      assert(await client.evaluate("!document.body.classList.contains('sidebar-open') && document.querySelector('.mobile-menu').getAttribute('aria-expanded')==='false'"), 'Escape did not close mobile drawer');
    }
    await client.viewport(1440);
    near((await client.geometry()).sidebar.width, 450, 'Preferred desktop width survives mobile drawer usage');
    passes.push('800px, 390px, and 320px mobile drawers work and preserve desktop preference');

    await client.viewport(1100);
    await client.focusHandle();
    await client.key('Enter'); near((await client.geometry()).sidebar.width, 215, 'Compact desktop default reset');
    await client.dragTo(350);
    for (const route of ['#/roadmap', '#/activity', '#/epics']) {
      await client.evaluate(`location.hash=${JSON.stringify(route)}`);
      await wait(200);
      state = await client.geometry();
      near(state.sidebar.width, 350, `Sidebar stays resized on ${route}`);
      assert(state.data === preservedData && !state.horizontalOverflow, `Layout adjustment affects workspace data or overflows on ${route}`);
    }
    assert(client.errors.length === 0, `Browser errors: ${[...new Set(client.errors)].join(' | ')}`);
    passes.push('Compact desktop reset and all workspace routes preserve item data without errors');
    passes.forEach(message => console.log(`PASS ${message}`));
    console.log(`Screenshots: ${screenshotDirectory}`);
  } catch (error) {
    await client.screenshot('failure.png').catch(() => {});
    passes.forEach(message => console.log(`PASS ${message}`));
    throw error;
  } finally { await client.close(); }
}

run().catch(error => { console.error(`FAIL ${error.stack || error}`); process.exitCode = 1; });
