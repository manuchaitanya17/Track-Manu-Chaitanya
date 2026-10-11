#!/usr/bin/env node

'use strict';

// Dependency-free contract and browser validation for experince.html.
//
// Start the static site and Chrome with remote debugging first:
//   python3 -m http.server 4173
//   /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
//     --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/crowe-chrome
//   CHROME_DEBUG_PORT=9222 TAHOE_BASE_URL=http://127.0.0.1:4173 \
//     node scripts/validate-crowe-expedition.js

const fs = require('fs');
const path = require('path');

const debugPort = process.env.CHROME_DEBUG_PORT || process.env.TAHOE_CHROME_DEBUG_PORT || '9222';
const baseUrl = (process.env.TAHOE_BASE_URL || process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const browserUrl = `http://127.0.0.1:${debugPort}`;
const screenshotDirectory = process.env.TAHOE_SCREENSHOT_DIR || '/tmp';
const rootDirectory = path.resolve(__dirname, '..');
const failures = [];

const STAGE_SELECTOR = '[data-expedition-stage]';
const TRIGGER_SELECTOR = '[data-semester-trigger]';
const POPUP_SELECTOR = '[data-semester-popup]';
const TOGGLE_SELECTOR = '[data-course-toggle]';
const MANIFEST_SELECTOR = '[data-course-manifest]';
const COURSE_ROW_SELECTOR = '[data-course-row]';

const expectedStages = [
  { id: 'day-1', nav: 'Day 1', elevation: 0 },
  { id: 'semester-7', nav: 'S7', elevation: 0 },
  { id: 'semester-8', nav: 'S8', elevation: 300 },
  { id: 'semester-9', nav: 'S9', elevation: 1000 },
  { id: 'semester-10', nav: 'S10', elevation: 2000 },
  { id: 'journey-so-far', nav: 'Now', elevation: null }
];

const semesterContracts = [
  {
    id: 'semester-7',
    label: 'SEMESTER 07',
    status: 'In progress',
    phase: 'INDUSTRY TRANSITION',
    title: 'Seventh Semester',
    summary: 'Internship Program-I + L2 Capstone',
    description: 'Academic work moved into industry delivery through Internship Program-I while L2 Capstone extended the semester’s applied project work.',
    count: '2 SUBJECTS',
    rows: [
      { code: '7.1', title: 'Internship Program-I', status: 'Completed', action: 'Open', href: 'experience-capstone-i.html' },
      { code: '7.2', title: 'L2 Capstone', status: 'In progress', action: 'Listed' }
    ]
  },
  {
    id: 'semester-8',
    label: 'SEMESTER 08',
    status: 'In progress',
    phase: 'LAUNCH',
    title: 'Eighth Semester',
    summary: 'Internship Program-II',
    description: 'The Final Semester combined Internship Program-II with L3 Capstone to complete the transition into industry immersion.',
    count: '2 SUBJECTS',
    rows: [
      { code: '8.1', title: 'Internship Program-II', status: 'Completed', action: 'Open', href: 'experience-internship-program-ii.html' },
      { code: '8.2', title: 'L3 Capstone', status: 'In progress', action: 'Listed' }
    ]
  },
  {
    id: 'semester-9',
    label: 'SEMESTER 09',
    title: 'Ninth Semester',
    summary: 'CRW-I',
    count: '1 SUBJECT',
    rows: [
      { code: '9.1', title: 'CRW-I', action: 'Open', href: 'experience-crw-i.html' }
    ]
  },
  {
    id: 'semester-10',
    label: 'SEMESTER 10',
    title: 'Tenth Semester',
    summary: 'CRW-II + L1 Capstone',
    count: '2 SUBJECTS',
    rows: [
      { code: '10.1', title: 'CRW-II' },
      { code: '10.2', title: 'L1 Capstone' }
    ]
  }
];

const viewports = {
  desktop: { width: 1440, height: 1000, mobile: false, theme: 'dark' },
  tablet: { width: 834, height: 1112, mobile: true, theme: 'light' },
  mobile: { width: 390, height: 844, mobile: true, theme: 'dark' },
  compact: { width: 320, height: 800, mobile: true, theme: 'light' },
  reduced: { width: 1440, height: 1000, mobile: false, theme: 'dark', reducedMotion: true }
};

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function unique(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function normalizeText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function read(relativePath) {
  return fs.readFileSync(path.join(rootDirectory, relativePath), 'utf8');
}

function validateStaticContract() {
  const requiredFiles = ['experince.html', 'css/crowe-expedition.css', 'js/crowe-expedition.js'];
  requiredFiles.forEach((filename) => assert(
    fs.existsSync(path.join(rootDirectory, filename)),
    `${filename} is missing`
  ));
  if (requiredFiles.some((filename) => !fs.existsSync(path.join(rootDirectory, filename)))) return;
  assert(!fs.existsSync(path.join(rootDirectory, 'experience.html')), 'The retired experience.html page is still present');

  const html = read('experince.html');
  const script = read('js/crowe-expedition.js');
  const styles = read('css/crowe-expedition.css');
  const source = `${html}\n${script}\n${styles}`;
  const heroMarkup = (html.match(/<header\b[^>]*class=["'][^"']*expedition-hero[^"']*["'][\s\S]*?<\/header>/i) || [''])[0];
  const navMarkup = (html.match(/<nav\b[^>]*id=["']pb-navbar["'][\s\S]*?<\/nav>/i) || [''])[0];
  const navLinks = Array.from(navMarkup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi))
    .filter((match) => /\bnav-link\b/i.test(match[1]))
    .map((match) => ({
      href: ((match[1].match(/\bhref=["']([^"']+)["']/i) || [])[1] || ''),
      label: normalizeText(match[2].replace(/<[^>]*>/g, ''))
    }));

  [
    'expedition-ascent', 'expeditionRoute', 'expeditionRouteProgress',
    'expeditionClimber', 'expeditionNavigator', 'atmosphereCanvas'
  ].forEach((id) => {
    assert(new RegExp(`id=["']${id}["']`).test(source), `The expedition is missing #${id}`);
  });

  assert(/window\.CroweExpedition\s*=|Object\.defineProperty\(window\s*,\s*["']CroweExpedition/.test(script), 'window.CroweExpedition is not exposed for maintenance and validation');
  assert(/data-expedition-stage/.test(source), 'The page has no stable [data-expedition-stage] milestone hook');
  assert(/data-semester-trigger/.test(source), 'The page has no stable [data-semester-trigger] interaction hook');
  assert(/data-semester-popup/.test(source), 'The reusable semester card has no [data-semester-popup] hook');
  assert(/data-course-toggle/.test(source) && /data-course-manifest/.test(source), 'The course manifest lacks stable toggle/region hooks');
  assert(/data-trailhead-label/.test(source), 'The non-interactive Day 1 trailhead label is missing');
  assert(!/class=["'][^"']*expedition-control-note/i.test(html), 'The removed expedition instruction note remains in the page');
  assert(!/class=["'][^"']*expedition-compass/i.test(html), 'The removed expedition compass remains in the page');
  assert(!/data-climber-trigger/i.test(source), 'The removed secondary climber popup target remains in the expedition');
  assert(!/data-expedition-conclusion/i.test(`${html}\n${script}`), 'The removed expedition conclusion card remains in the rendered page logic');
  assert(!/class=["'][^"']*expedition-eyebrow/i.test(`${html}\n${script}`), 'The removed hero expedition eyebrow remains in the page');
  assert(/class=["'][^"']*site-footer/i.test(html), 'The shared .site-footer is missing');
  assert(/class=["'][^"']*hero-summit/i.test(heroMarkup), 'The redesigned hero is missing .hero-summit');
  assert(!/hero-mountain/i.test(source), 'The retired .hero-mountain implementation remains in the expedition');
  assert(!/(?:hero-(?:route|climber|camp)|id=["']expedition(?:Route|Climber)|data-camp-marker)/i.test(heroMarkup), 'The redesigned hero still contains the old route, climber, or camp graphics');
  assert((html.match(/class=["'][^"']*climb-mantra(?:\s|["'])/gi) || []).length >= 1, 'The hero-to-ascent .climb-mantra transition is missing');
  assert(/@keyframes\s+climbWordCycle/i.test(styles), 'The normal-motion mantra has no word-cycle animation');
  [
    'data-semester-card', 'data-semester-label', 'data-semester-status',
    'data-semester-phase', 'data-semester-title', 'data-semester-summary',
    'data-semester-description', 'data-course-manifest-heading',
    'data-course-count', 'data-course-row', 'data-course-status', 'data-course-action'
  ].forEach((hook) => assert(source.includes(hook), `The complete semester card is missing [${hook}]`));
  assert(/prefers-reduced-motion\s*:\s*reduce/.test(styles), 'The expedition stylesheet has no reduced-motion treatment');
  assert(/\.semester-popup\.is-open\s*\{[\s\S]{0,400}opacity\s*:\s*1[\s\S]{0,400}visibility\s*:\s*visible/i.test(styles), 'The open semester card has no visible CSS state');
  assert(/(?:semester-milestone|semester-hit-target)[\s\S]{0,220}focus-visible[\s\S]{0,360}(?:outline|box-shadow|border-color)/i.test(styles), 'The transparent camp hit targets have no visible keyboard-focus treatment');
  assert(/IntersectionObserver/.test(script), 'Off-screen expedition activity is not controlled with IntersectionObserver');
  assert(/requestAnimationFrame/.test(script), 'The button-driven expedition has no requestAnimationFrame motion coordinator');
  assert(/target(?:Route)?Progress/i.test(script) && /rendered(?:Route)?Progress/i.test(script), 'The climber motion does not keep separate target and rendered path progress');
  assert(/getPointAtLength/.test(script) && /getTotalLength/.test(script), 'The climber is not derived continuously from the SVG route');
  assert(/orientationchange|ResizeObserver|addEventListener\(["']resize/.test(script), 'Route measurements are not recalculated after viewport changes');
  assert(!/scroll-snap-type\s*:\s*[^;]*(?:mandatory|proximity)/i.test(styles), 'The expedition must not force scroll snapping');
  assert(/data-expedition-nav/.test(source), 'The button-driven expedition has no stable navigator control hook');

  expectedStages.forEach((stage) => {
    assert(source.includes(stage.id), `The centralized expedition data is missing ${stage.id}`);
  });
  semesterContracts.forEach((contract) => {
    [contract.label, contract.title, contract.summary].forEach((value) => {
      assert(source.toLowerCase().includes(value.toLowerCase()), `${contract.id} is missing ${value}`);
    });
    contract.rows.forEach((row) => {
      assert(source.includes(row.code) && source.toLowerCase().includes(row.title.toLowerCase()), `${contract.id} is missing the distinct ${row.code} ${row.title} course row`);
    });
  });
  assert(source.includes(semesterContracts[0].description), 'Semester 7 does not reuse the verified academic.html description verbatim');
  assert(source.includes(semesterContracts[1].description), 'Semester 8 does not reuse the verified academic.html description verbatim');
  assert(/8[\s,]*848\.86\s*(?:m\b|meters?\b)/i.test(source), 'The page does not state Everest’s actual 8,848.86 meter height');

  assert(!/Open\s+Expedition\s+Log/i.test(source), 'The removed simplified “Open Expedition Log” control remains in the expedition');
  assert(!/data-semester-popup=["']day-1["']|data-semester-popup=["']trailhead["']/i.test(source), 'Day 1 still has a semester popup');
  assert(/experience-capstone-i\.html/.test(source), 'Semester 7 lost its valid Internship Program-I destination');
  assert(/experience-internship-program-ii\.html/.test(source), 'Semester 8 lost its valid Internship Program-II destination');
  assert(/experience-crw-i\.html/.test(source), 'Semester 9 lost its valid CRW-I destination');
  assert(/CRW-II[\s\S]{0,900}L1\s+Capstone|L1\s+Capstone[\s\S]{0,900}CRW-II/i.test(script), 'Semester 10 does not keep CRW-II and L1 Capstone as separate manifest data');

  assert(/<canvas[^>]+id=["']atmosphereCanvas["'][^>]+aria-hidden=["']true["']|<canvas[^>]+aria-hidden=["']true["'][^>]+id=["']atmosphereCanvas["']/.test(html), '#atmosphereCanvas must be decorative');
  assert(/<svg[^>]+aria-hidden=["']true["']/.test(html), 'The decorative mountain SVG must be hidden from assistive technology');
  assert(!/<(?:img|picture|video|source)\b/i.test(html), 'The expedition must not use raster images, picture/video media, or stock assets');
  assert(!/(?:shutterstock|istock|alamy|gettyimages|watermark)/i.test(source), 'A stock asset or watermark reference entered the expedition');

  assert(/id=["']pb-navbar["']/.test(html), 'The shared #pb-navbar navigation is missing');
  assert(JSON.stringify(navLinks.map((link) => link.label)) === JSON.stringify(['Back', 'Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Track', 'Calendar']), `The expedition navigation labels are incorrect (${navLinks.map((link) => link.label).join(', ')})`);
  assert(JSON.stringify(navLinks.slice(1).map((link) => link.href)) === JSON.stringify(['index.html#section-home', 'academic.html', 'experince.html', 'tasks.html', 'trackmanu.html#overview', 'calendar.html']), `The expedition navigation routes are incorrect (${navLinks.map((link) => link.href).join(', ')})`);
  ['index.html', 'academic.html', 'experince.html', 'tasks.html', 'trackmanu.html', 'calendar.html'].forEach((href) => {
    assert(html.includes(`href="${href}`) || html.includes(`href='${href}`), `The global navigation is missing ${href}`);
  });
  assert(/href=["']experince\.html["'][^>]*(?:aria-current=["']page["']|class=["'][^"']*active)|(?:aria-current=["']page["']|class=["'][^"']*active)[^>]*href=["']experince\.html["']/.test(html), 'Crowe Horwath is not marked active in the expedition navigation');
  assert(/js\/theme-init\.js/.test(html) && /js\/theme-toggle\.js/.test(html), 'The shared theme initialization/toggle is not wired into experince.html');
  assert(/<main\b/i.test(html) && /<h1\b/i.test(html), 'The page is missing a semantic main landmark or h1');
}

let commandId = 0;

async function createTarget() {
  const response = await fetch(`${browserUrl}/json/new?about%3Ablank`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Unable to create Chrome target: ${response.status}`);
  return response.json();
}

async function closeTarget(targetId) {
  try {
    await fetch(`${browserUrl}/json/close/${targetId}`);
  } catch (error) {
    // Chrome may have already disposed the target after a navigation failure.
  }
}

async function createClient(scenario) {
  if (typeof WebSocket === 'undefined') {
    throw new Error('This validator needs a Node.js release with the global WebSocket API (Node 22+ recommended).');
  }

  const target = await createTarget();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Map();
  const exceptions = [];
  const consoleErrors = [];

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
      exceptions.push((details.exception && details.exception.description) || details.text || 'Uncaught browser exception');
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      consoleErrors.push(message.params.args.map((argument) => {
        if (Object.prototype.hasOwnProperty.call(argument, 'value')) return String(argument.value);
        return argument.description || argument.type || '';
      }).join(' '));
    }

    const handlers = listeners.get(message.method) || [];
    handlers.splice(0).forEach((handler) => handler(message.params));
  });

  socket.addEventListener('close', () => {
    pending.forEach(({ reject }) => reject(new Error('Chrome DevTools connection closed unexpectedly')));
    pending.clear();
  });

  function send(method, params = {}) {
    commandId += 1;
    return new Promise((resolve, reject) => {
      pending.set(commandId, { resolve, reject });
      socket.send(JSON.stringify({ id: commandId, method, params }));
    });
  }

  function once(method, timeout = 9000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), timeout);
      const handlers = listeners.get(method) || [];
      handlers.push((params) => {
        clearTimeout(timer);
        resolve(params);
      });
      listeners.set(method, handlers);
    });
  }

  async function evaluate(expression) {
    const response = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text || 'Browser evaluation failed');
    }
    return response.result && response.result.value;
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', {
    width: scenario.width,
    height: scenario.height,
    deviceScaleFactor: 1,
    mobile: scenario.mobile
  });
  await send('Emulation.setTouchEmulationEnabled', {
    enabled: Boolean(scenario.mobile),
    maxTouchPoints: scenario.mobile ? 5 : 1
  });
  await send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: scenario.theme },
      { name: 'prefers-reduced-motion', value: scenario.reducedMotion ? 'reduce' : 'no-preference' }
    ]
  });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      try {
        const theme = ${JSON.stringify(scenario.theme)};
        localStorage.setItem('site-theme', theme);
        localStorage.setItem('site-theme-override', JSON.stringify({ theme, expiresAt: Date.now() + 3600000 }));
      } catch (error) {}
    })();`
  });

  async function navigate(fragment = '') {
    const loaded = once('Page.loadEventFired');
    const result = await send('Page.navigate', { url: `${baseUrl}/experince.html${fragment}` });
    if (result.errorText) throw new Error(`Navigation failed: ${result.errorText}`);
    await loaded;

    const startedAt = Date.now();
    while (Date.now() - startedAt < 8000) {
      const ready = await evaluate(`Boolean(
        document.readyState === 'complete' &&
        document.body &&
        window.CroweExpedition &&
        document.querySelectorAll('${STAGE_SELECTOR}').length === 6 &&
        document.querySelectorAll('${POPUP_SELECTOR}').length === 4 &&
        !document.body.classList.contains('is-page-loading')
      )`);
      if (ready) break;
      await wait(100);
    }
    await wait(scenario.reducedMotion ? 160 : 480);
  }

  async function key(key, code, windowsVirtualKeyCode) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode });
  }

  async function screenshot(filename) {
    const result = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false
    });
    fs.writeFileSync(path.join(screenshotDirectory, filename), Buffer.from(result.data, 'base64'));
  }

  async function close() {
    socket.close();
    await closeTarget(target.id);
  }

  return { send, evaluate, navigate, key, screenshot, close, exceptions, consoleErrors };
}

const browserHelpers = `
  const normalize = (value) => String(value || '').replace(/\\s+/g, ' ').trim();
  const isVisible = (node) => {
    if (!node || node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0.02 && rect.width > 1 && rect.height > 1;
  };
  const isOpenPopup = (node) => Boolean(
    node &&
    !node.hidden &&
    node.classList.contains('is-open') &&
    node.getAttribute('aria-hidden') === 'false' &&
    node.inert !== true
  );
  const semesterKey = (node) => node && (
    node.getAttribute('data-semester-trigger') ||
    node.getAttribute('data-semester-popup') ||
    node.getAttribute('data-semester-id') ||
    ''
  );
  const triggerFor = (id) => Array.from(document.querySelectorAll('${TRIGGER_SELECTOR}')).find((node) => {
    const key = normalize(semesterKey(node)).toLowerCase();
    const number = id.split('-').pop();
    return key === id || key === number || key === 's' + number || normalize(node.textContent).toLowerCase() === 's' + number;
  });
  const popupFor = (id) => Array.from(document.querySelectorAll('${POPUP_SELECTOR}')).find((node) => {
    const key = normalize(semesterKey(node)).toLowerCase();
    return key === id || key === id.split('-').pop();
  });
  const visiblePopups = () => Array.from(document.querySelectorAll('${POPUP_SELECTOR}')).filter(isOpenPopup);
  const rectObject = (node) => {
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
  };
  const intersects = (first, second) => Boolean(first && second && Math.min(first.right, second.right) - Math.max(first.left, second.left) > 3 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 3);
  const waitForStageSettle = async (expectedIndex, timeout = 3200) => {
    const startedAt = performance.now();
    let stableFrames = 0;
    while (performance.now() - startedAt < timeout) {
      await new Promise((resolve) => setTimeout(resolve, 32));
      const expeditionState = window.CroweExpedition && typeof window.CroweExpedition.getState === 'function'
        ? window.CroweExpedition.getState()
        : null;
      const stageCount = document.querySelectorAll('${STAGE_SELECTOR}').length;
      const expectedProgress = stageCount > 1 && Number.isInteger(expectedIndex)
        ? expectedIndex / (stageCount - 1)
        : null;
      const targetIndex = expeditionState && Number.isInteger(expeditionState.targetIndex)
        ? expeditionState.targetIndex
        : expeditionState && Number.isInteger(expeditionState.selectedIndex)
          ? expeditionState.selectedIndex
          : expeditionState && Number.isFinite(expeditionState.progress) && stageCount > 1
            ? Math.max(0, Math.min(stageCount - 1, Math.round(expeditionState.progress * (stageCount - 1))))
            : expeditionState && expeditionState.activeIndex;
      const targetReady = expectedIndex == null || targetIndex === expectedIndex;
      const activeReady = expectedIndex == null || !expeditionState || !Number.isInteger(expeditionState.activeIndex) || expeditionState.activeIndex === expectedIndex;
      const progressReady = expectedProgress == null || !expeditionState || (
        (!Number.isFinite(expeditionState.progress) || Math.abs(expeditionState.progress - expectedProgress) < 0.004) &&
        (!Number.isFinite(expeditionState.renderedProgress) || Math.abs(expeditionState.renderedProgress - expectedProgress) < 0.006) &&
        (!Number.isFinite(expeditionState.routeVelocity) || Math.abs(expeditionState.routeVelocity) < 0.01)
      );
      if (targetReady && activeReady && progressReady) stableFrames += 1;
      else stableFrames = 0;
      if (stableFrames >= 3) return true;
    }
    return false;
  };
  const activateStage = async (id, expectedIndex) => {
    const control = document.querySelector('[data-expedition-nav="' + id + '"]');
    if (control) control.click();
    else if (window.CroweExpedition && typeof window.CroweExpedition.navigateTo === 'function') window.CroweExpedition.navigateTo(id);
    else return false;
    return waitForStageSettle(expectedIndex);
  };
  const jumpToStage = activateStage;
  const waitForScrollSettle = waitForStageSettle;
`;

const stateExpression = `(() => {
  ${browserHelpers}
  const api = window.CroweExpedition || {};
  const stages = api.stages || api.data || api.milestones || [];
  const semesters = api.semesters || [];
  const route = document.getElementById('expeditionRoute');
  const routeProgress = document.getElementById('expeditionRouteProgress');
  const climber = document.getElementById('expeditionClimber');
  const ascent = document.getElementById('expedition-ascent');
  const navigator = document.getElementById('expeditionNavigator');
  const canvas = document.getElementById('atmosphereCanvas');
  const stageNodes = Array.from(document.querySelectorAll('${STAGE_SELECTOR}'));
  const navigatorControls = navigator ? Array.from(navigator.querySelectorAll('[data-expedition-nav]')) : [];
  const triggers = Array.from(document.querySelectorAll('${TRIGGER_SELECTOR}'));
  const popups = Array.from(document.querySelectorAll('${POPUP_SELECTOR}'));
  const toggles = Array.from(document.querySelectorAll('${TOGGLE_SELECTOR}'));
  const manifests = Array.from(document.querySelectorAll('${MANIFEST_SELECTOR}'));
  const dayStage = stageNodes.find((node) => (node.getAttribute('data-expedition-stage') || node.id) === 'day-1');
  const dayLabel = document.querySelector('[data-trailhead-label]');
  const siteFooter = document.querySelector('footer.site-footer');
  const decorativeGraphics = Array.from(document.querySelectorAll('#expedition-ascent svg,#expedition-ascent canvas'));
  const pathLength = (node) => {
    try { return node && typeof node.getTotalLength === 'function' ? node.getTotalLength() : 0; }
    catch (error) { return 0; }
  };
  const normalizeStage = (stage) => ({
    id: String(stage.id || stage.slug || stage.key || ''),
    nav: String(stage.nav || stage.shortLabel || stage.label || ''),
    elevation: Number(stage.elevation ?? stage.altitude ?? 0),
    routeT: Number(stage.routeT)
  });
  const climberRect = climber && climber.getBoundingClientRect();
  const canvasRect = canvas && canvas.getBoundingClientRect();
  const visibleControls = navigatorControls.concat(triggers).concat(toggles).filter(isVisible);
  return {
    apiExists: Boolean(window.CroweExpedition),
    everestSummitMeters: Number(api.everestSummitMeters),
    stages: Array.from(stages, normalizeStage),
    semesterDataCount: semesters.length,
    semesterDataIds: Array.from(semesters, (semester) => String(semester.id || semester.key || '')),
    stageCount: stageNodes.length,
    ascentHeight: ascent ? ascent.getBoundingClientRect().height : 0,
    routeLength: pathLength(route),
    progressLength: pathLength(routeProgress),
    sameRouteShape: Boolean(route && routeProgress && route.getAttribute('d') === routeProgress.getAttribute('d')),
    climberVisible: Boolean(climberRect && climberRect.width > 0 && climberRect.height > 0 && getComputedStyle(climber).visibility !== 'hidden'),
    navigatorCount: navigatorControls.length,
    navigatorLabel: navigator ? navigator.getAttribute('aria-label') || '' : '',
    navigatorTags: navigatorControls.map((control) => control.tagName),
    navigatorTexts: navigatorControls.map((control) => normalize(control.textContent).replace(/, stage \\d+ of \\d+$/i, '')),
    triggerCount: triggers.length,
    triggerKeys: triggers.map(semesterKey),
    triggerLabels: triggers.map((trigger) => trigger.getAttribute('aria-label') || ''),
    popupCount: popups.length,
    popupKeys: popups.map(semesterKey),
    openPopupCount: visiblePopups().length,
    toggleCount: toggles.length,
    manifestCount: manifests.length,
    initialManifestState: toggles.map((toggle) => ({
      expanded: toggle.getAttribute('aria-expanded'),
      text: normalize((toggle.querySelector('span') || toggle).textContent),
      controls: toggle.getAttribute('aria-controls') || '',
      controlsRealRegion: Boolean(toggle.getAttribute('aria-controls') && document.getElementById(toggle.getAttribute('aria-controls')))
    })),
    dayLabel: dayLabel ? normalize(dayLabel.textContent) : '',
    dayLabelVisible: isVisible(dayLabel),
    dayLabelInteractive: Boolean(dayLabel && (dayLabel.matches('a,button,[role="button"]') || dayLabel.tabIndex >= 0)),
    dayHasCard: Boolean(dayStage && dayStage.querySelector('${POPUP_SELECTOR},.expedition-log,[role="dialog"]')),
    dayPopupExists: popups.some((popup) => /day|trail/i.test(semesterKey(popup))),
    removedExpeditionUiCount: document.querySelectorAll('.expedition-control-note,.expedition-compass,[data-climber-trigger]').length,
    conclusionCardCount: document.querySelectorAll('[data-expedition-conclusion]').length,
    heroEyebrowCount: document.querySelectorAll('.expedition-hero .expedition-eyebrow').length,
    siteFooterExists: Boolean(siteFooter),
    siteFooterStructure: siteFooter ? {
      hasContainer: Boolean(siteFooter.querySelector(':scope > .container')),
      rowCount: siteFooter.querySelectorAll('.row.mb-5').length,
      copyright: normalize(siteFooter.querySelector('.row.mb-5 p') && siteFooter.querySelector('.row.mb-5 p').textContent),
      author: normalize(siteFooter.querySelector('a.text-primary') && siteFooter.querySelector('a.text-primary').textContent),
      socialLabels: Array.from(siteFooter.querySelectorAll('a.social-item'), (link) => link.getAttribute('aria-label') || normalize(link.textContent)),
      socialIcons: Array.from(siteFooter.querySelectorAll('a.social-item span'), (icon) => icon.className)
    } : null,
    controlSizes: visibleControls.map((node) => ({ ...rectObject(node), text: normalize(node.textContent) })),
    canvas: {
      exists: Boolean(canvas),
      hidden: Boolean(canvas && canvas.getAttribute('aria-hidden') === 'true'),
      pointerEvents: canvas ? getComputedStyle(canvas).pointerEvents : '',
      width: canvasRect ? canvasRect.width : 0,
      height: canvasRect ? canvasRect.height : 0,
      backingWidth: canvas ? canvas.width : 0,
      backingHeight: canvas ? canvas.height : 0
    },
    decorativeHidden: decorativeGraphics.every((node) => node.getAttribute('aria-hidden') === 'true'),
    imageCount: document.querySelectorAll('img,picture,video').length,
    bodyText: normalize(document.body.innerText),
    themeToggle: Boolean(document.querySelector('.theme-toggle-btn,[data-theme-toggle]')),
    croweCurrent: Boolean(document.querySelector('#pb-navbar a[href="experince.html"][aria-current="page"],#pb-navbar a[href="experince.html"].active')),
    navLabels: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link'), (link) => normalize(link.textContent)),
    navHrefs: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link'), (link) => link.getAttribute('href')),
    mainCount: document.querySelectorAll('main').length,
    h1Count: document.querySelectorAll('h1').length,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    viewport: { width: innerWidth, height: innerHeight },
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches
  };
})()`;

function validateState(state, name) {
  assert(state.apiExists, `${name}: window.CroweExpedition is missing`);
  assert(state.everestSummitMeters === 8848.86, `${name}: the public expedition model does not preserve Everest’s actual 8,848.86 m height`);
  assert(state.stageCount === 6, `${name}: expected six scroll stages, found ${state.stageCount}`);
  assert(state.semesterDataCount === 4, `${name}: the public centralized semester model contains ${state.semesterDataCount} records instead of four`);
  assert(state.ascentHeight > 0, `${name}: the ascent scene has no visible geometry`);
  assert(state.routeLength > 100 && state.progressLength > 100 && state.sameRouteShape, `${name}: the base and illuminated climbing routes are missing or disagree`);
  assert(state.climberVisible, `${name}: the climber is not visible`);
  assert(state.navigatorCount === 6 && /expedition|stage|camp/i.test(state.navigatorLabel), `${name}: the six-stage navigator is incomplete or unlabeled`);
  assert(state.navigatorTags.every((tag) => tag === 'BUTTON'), `${name}: the climber navigator must use six semantic buttons (${JSON.stringify(state.navigatorTags)})`);
  assert(expectedStages.every((stage, index) => state.navigatorTexts[index] === stage.nav), `${name}: the climber buttons are not ordered Day 1, S7, S8, S9, S10, Now (${JSON.stringify(state.navigatorTexts)})`);
  assert(state.triggerCount === 4, `${name}: expected exactly four semester milestone triggers, found ${state.triggerCount}`);
  assert(state.triggerLabels.every((label) => label.trim().length > 5), `${name}: a transparent semester hit target has no useful accessible label (${JSON.stringify(state.triggerLabels)})`);
  assert(state.popupCount === 4, `${name}: expected exactly four reusable semester popups, found ${state.popupCount}`);
  assert(state.toggleCount === 4 && state.manifestCount === 4, `${name}: each semester popup must own one course toggle and manifest region`);
  assert(state.openPopupCount === 0, `${name}: ${state.openPopupCount} semester popup(s) opened without intentional interaction`);
  assert(state.initialManifestState.every((item) => item.expanded === 'true' && /^hide courses$/i.test(item.text) && item.controlsRealRegion), `${name}: manifests are not expanded by default with “Hide courses” and valid aria-controls (${JSON.stringify(state.initialManifestState)})`);
  assert(state.dayLabel === 'Day 1 at Crowe' && state.dayLabelVisible, `${name}: the mountain base does not visibly contain only the “Day 1 at Crowe” trailhead label`);
  assert(!state.dayLabelInteractive && !state.dayHasCard && !state.dayPopupExists, `${name}: Day 1 is still interactive or owns a popup/card`);
  assert(state.removedExpeditionUiCount === 0, `${name}: a removed instruction note, compass, or secondary climber trigger remains`);
  assert(state.conclusionCardCount === 0, `${name}: a removed expedition conclusion card is still rendered`);
  assert(state.heroEyebrowCount === 0, `${name}: the removed hero expedition eyebrow is still rendered`);
  assert(state.siteFooterExists, `${name}: the shared .site-footer is missing`);
  assert(state.siteFooterStructure && state.siteFooterStructure.hasContainer && state.siteFooterStructure.rowCount === 2, `${name}: .site-footer does not match the shared Tahoe container/two-row structure (${JSON.stringify(state.siteFooterStructure)})`);
  assert(state.siteFooterStructure && /copyright|all rights reserved/i.test(state.siteFooterStructure.copyright) && state.siteFooterStructure.author === 'Manu Chaitanya', `${name}: shared footer copyright/author content is incomplete (${JSON.stringify(state.siteFooterStructure)})`);
  assert(state.siteFooterStructure && ['Facebook', 'Twitter', 'Instagram', 'LinkedIn'].every((label) => state.siteFooterStructure.socialLabels.includes(label)), `${name}: shared footer social structure is incomplete (${JSON.stringify(state.siteFooterStructure)})`);
  assert(state.siteFooterStructure && ['icon-facebook2', 'icon-twitter', 'icon-instagram2', 'icon-linkedin2'].every((icon) => state.siteFooterStructure.socialIcons.some((classes) => String(classes).split(/\s+/).includes(icon))), `${name}: shared footer social icon structure is incomplete (${JSON.stringify(state.siteFooterStructure)})`);
  assert(/8\s*,\s*848\.86\s*(?:m\b|meters?\b)/i.test(state.bodyText), `${name}: Everest’s actual 8,848.86 meter height is not visible`);
  assert(state.canvas.exists && state.canvas.hidden && state.canvas.pointerEvents === 'none' && state.canvas.width > 0 && state.canvas.height > 0, `${name}: the atmosphere canvas is missing, interactive, or has no geometry`);
  assert(state.decorativeHidden, `${name}: decorative expedition graphics are exposed to assistive technology`);
  assert(state.imageCount === 0, `${name}: raster image or video elements entered the code-driven expedition`);
  assert(state.themeToggle && state.croweCurrent, `${name}: the shared theme control or active Crowe Horwath navigation state is missing`);
  assert(JSON.stringify(state.navLabels) === JSON.stringify(['Back', 'Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Epics', 'Track', 'Calendar']), `${name}: secondary navigation labels are incorrect (${state.navLabels.join(', ')})`);
  assert(JSON.stringify(state.navHrefs.slice(1)) === JSON.stringify(['index.html#section-home', 'academic.html', 'experince.html', 'tasks.html', 'epics.html', 'trackmanu.html#overview', 'calendar.html']), `${name}: secondary navigation routes are incorrect (${state.navHrefs.join(', ')})`);
  assert(state.mainCount === 1 && state.h1Count === 1, `${name}: expected one main landmark and one h1`);
  assert(state.overflow <= 2, `${name}: the page overflows horizontally by ${state.overflow}px`);

  const normalizedTriggerKeys = state.triggerKeys.map((value) => String(value).toLowerCase());
  const normalizedPopupKeys = state.popupKeys.map((value) => String(value).toLowerCase());
  semesterContracts.forEach((contract) => {
    const number = contract.id.split('-').pop();
    assert(normalizedTriggerKeys.some((key) => key === contract.id || key === number || key === `s${number}`), `${name}: ${contract.id} has no unique milestone trigger`);
    assert(normalizedPopupKeys.some((key) => key === contract.id || key === number), `${name}: ${contract.id} has no matching popup`);
  });

  if (state.stages.length) {
    assert(state.stages.length === 6, `${name}: the public API exposes ${state.stages.length} stages instead of six`);
    expectedStages.forEach((expected, index) => {
      const actual = state.stages[index] || {};
      assert(actual.id === expected.id, `${name}: stage ${index + 1} id is ${JSON.stringify(actual.id)}, expected ${expected.id}`);
      if (expected.elevation === null) {
        assert(actual.elevation >= 2000, `${name}: the continuing journey should remain at or beyond the 2,000 m checkpoint, received ${actual.elevation}`);
      } else {
        assert(actual.elevation === expected.elevation, `${name}: ${expected.id} elevation is ${actual.elevation}, expected ${expected.elevation}`);
      }
    });
    assert(Math.abs(state.stages[state.stages.length - 1].routeT - 1) < 0.0001, `${name}: the Now stage does not reach the endpoint of the climbing route (${state.stages[state.stages.length - 1].routeT})`);
  }
}

async function validateHero(client, name, scenario) {
  await client.evaluate(`scrollTo({ top: 0, behavior: 'auto' })`);
  await wait(scenario.reducedMotion ? 140 : 1200);
  const result = await client.evaluate(`(() => {
    ${browserHelpers}
    const hero = document.querySelector('.expedition-hero');
    const art = hero && hero.querySelector('.expedition-hero__art');
    const summit = hero && hero.querySelector('.hero-summit');
    const heroRect = rectObject(hero);
    const artRect = rectObject(art);
    const summitRect = rectObject(summit);
    const summitStyle = summit && getComputedStyle(summit);
    const heroStyle = hero && getComputedStyle(hero);
    const layerState = (selector) => {
      const node = summit && summit.querySelector(selector);
      const style = node && getComputedStyle(node);
      return {
        exists: Boolean(node),
        visible: Boolean(node && style && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0.02)
      };
    };
    const overlapArea = (first, second) => {
      if (!first || !second) return 0;
      return Math.max(0, Math.min(first.right, second.right) - Math.max(first.left, second.left)) * Math.max(0, Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top));
    };
    return {
      exists: Boolean(hero && art && summit),
      heroRect,
      artRect,
      summitRect,
      summitTag: summit && summit.tagName,
      summitDecorative: Boolean(summit && summit.getAttribute('aria-hidden') === 'true' && summit.getAttribute('focusable') === 'false'),
      summitVisible: Boolean(summitRect && summitStyle && summitRect.width > 80 && summitRect.height > 80 && summitStyle.display !== 'none' && summitStyle.visibility !== 'hidden' && Number(summitStyle.opacity || 1) > 0.02),
      summitHeroOverlap: overlapArea(summitRect, heroRect),
      heroOverflow: heroStyle && heroStyle.overflow,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      viewport: { width: innerWidth, height: innerHeight },
      oldHeroGraphicCount: hero ? hero.querySelectorAll('.hero-mountain,.hero-route,.hero-climber,.hero-camp,[data-camp-marker],#expeditionRoute,#expeditionClimber').length : -1,
      dawn: layerState('.hero-summit__dawn'),
      sun: layerState('.hero-summit__sun'),
      massif: layerState('.hero-summit__massif'),
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches
    };
  })()`);

  assert(result.exists && result.summitTag === 'svg', `${name}: the asymmetric dawn hero is missing its SVG .hero-summit (${JSON.stringify(result)})`);
  if (!result.exists) return;
  assert(result.oldHeroGraphicCount === 0, `${name}: the hero still contains the retired route, climber, camp, or .hero-mountain graphics`);
  assert(result.summitDecorative, `${name}: decorative .hero-summit is exposed to assistive technology`);
  assert(result.summitVisible && result.summitHeroOverlap > 10000, `${name}: .hero-summit is hidden or outside the hero canvas (${JSON.stringify(result)})`);
  assert(result.heroRect.left >= -1 && result.heroRect.right <= result.viewport.width + 1 && result.artRect.left >= -1 && result.artRect.right <= result.viewport.width + 1, `${name}: hero layout escapes the viewport bounds (${JSON.stringify(result)})`);
  assert(/hidden|clip/.test(result.heroOverflow) && result.pageOverflow <= 2, `${name}: hero creates ${result.pageOverflow}px of horizontal overflow (${JSON.stringify(result)})`);
  assert(result.dawn.exists && result.sun.exists && result.massif.exists, `${name}: the dawn crown panorama is missing a primary visual layer (${JSON.stringify(result)})`);
  if (scenario.reducedMotion) {
    assert(result.reduced && result.dawn.visible && result.sun.visible && result.massif.visible, `Reduced-motion: hero summit layers are not statically visible (${JSON.stringify(result)})`);
  }

  await client.screenshot(`crowe-expedition-hero-${name}.png`);
}

async function validateClimbMantra(client, name, scenario) {
  await client.evaluate(`(() => {
    document.documentElement.style.setProperty('scroll-behavior', 'auto', 'important');
    document.body.style.setProperty('scroll-behavior', 'auto', 'important');
    const mantra = document.querySelector('.climb-mantra');
    if (mantra) scrollTo({ top: mantra.getBoundingClientRect().top + scrollY, behavior: 'auto' });
  })()`);
  await wait(scenario.reducedMotion ? 180 : 520);
  const result = await client.evaluate(`(() => {
    ${browserHelpers}
    const mantras = Array.from(document.querySelectorAll('.climb-mantra'));
    const mantra = mantras[0] || null;
    const header = document.querySelector('header.expedition-hero');
    const main = document.querySelector('main#main-content');
    const ascent = document.querySelector('#expedition-ascent');
    const sticky = ascent && ascent.querySelector(':scope > .expedition-sticky');
    const canvas = sticky && sticky.querySelector(':scope > #atmosphereCanvas');
    const vignette = sticky && sticky.querySelector(':scope > .expedition-vignette');
    const scene = sticky && sticky.querySelector(':scope > #expeditionMountainScene');
    const hud = sticky && sticky.querySelector('.expedition-hud');
    const stageNavigator = sticky && sticky.querySelector('#expeditionNavigator');
    const globalNavigator = document.querySelector('#pb-navbar');
    const fixed = mantra && mantra.querySelector('.climb-mantra__fixed');
    const wordsHost = mantra && mantra.querySelector('.climb-mantra__words');
    const words = mantra ? Array.from(mantra.querySelectorAll('.climb-mantra__word')) : [];
    const accessibleLabel = mantra && mantra.querySelector('#climbMantraLabel');
    const visualLine = mantra && mantra.querySelector('.climb-mantra__line');
    const mantraRect = rectObject(mantra);
    const mainRect = rectObject(main);
    const ascentRect = rectObject(ascent);
    const stickyRect = rectObject(sticky);
    const canvasRect = rectObject(canvas);
    const sceneRect = rectObject(scene);
    const fixedRect = rectObject(fixed);
    const hostRect = rectObject(wordsHost);
    const style = mantra && getComputedStyle(mantra);
    const mainStyle = main && getComputedStyle(main);
    const ascentStyle = ascent && getComputedStyle(ascent);
    const sceneStyle = scene && getComputedStyle(scene);
    const fixedStyle = fixed && getComputedStyle(fixed);
    const overlapArea = (first, second) => first && second
      ? Math.max(0, Math.min(first.right, second.right) - Math.max(first.left, second.left)) * Math.max(0, Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top))
      : 0;
    // DOM text ranges include the font's full line box, which can extend well
    // above/below the painted glyphs. Inset only the vertical axis to approximate
    // the visible ink while retaining exact horizontal clipping coverage.
    const inkRect = (rect) => rect ? {
      left: rect.left,
      right: rect.right,
      top: rect.top + rect.height * 0.18,
      bottom: rect.bottom - rect.height * 0.1,
      width: rect.width,
      height: rect.height * 0.72
    } : null;
    const normalizeWord = (word) => {
      const wordStyle = getComputedStyle(word);
      const animations = typeof word.getAnimations === 'function' ? word.getAnimations() : [];
      const range = document.createRange();
      range.selectNodeContents(word);
      const textRect = rectObject(range);
      return {
        text: normalize(word.textContent),
        className: word.className,
        rect: rectObject(word),
        textRect,
        inkRect: inkRect(textRect),
        textFitsHost: Boolean(
          textRect && hostRect && mantraRect &&
          textRect.left >= hostRect.left - 1 &&
          textRect.right <= hostRect.right + 1 &&
          textRect.left >= mantraRect.left - 1 &&
          textRect.right <= mantraRect.right + 1
        ),
        opacity: Number(wordStyle.opacity || 0),
        visibility: wordStyle.visibility,
        animationName: wordStyle.animationName,
        animationDuration: wordStyle.animationDuration,
        animationIterationCount: wordStyle.animationIterationCount,
        animationPlayState: wordStyle.animationPlayState,
        liveAnimationCount: animations.filter((animation) => animation.playState === 'running').length
      };
    };
    const wordData = words.map(normalizeWord);
    const widgetRects = [
      { name: 'altitude HUD', node: hud },
      { name: 'global navigation', node: globalNavigator },
      { name: 'expedition navigator', node: stageNavigator }
    ].filter((widget) => isVisible(widget.node)).map((widget) => ({ name: widget.name, rect: rectObject(widget.node) }));
    const visibleTextRects = [{ name: 'Climb The', rect: inkRect(fixedRect) }].concat(wordData
      .filter((word) => word.visibility !== 'hidden' && word.opacity > 0.05)
      .map((word) => ({ name: word.text, rect: word.inkRect })));
    const textWidgetCollisions = [];
    visibleTextRects.forEach((textItem) => {
      widgetRects.forEach((widget) => {
        if (overlapArea(textItem.rect, widget.rect) > 1) textWidgetCollisions.push(textItem.name + ' overlaps ' + widget.name);
      });
    });
    return {
      count: mantras.length,
      exactStructure: Boolean(
        header && mantra && main && ascent && sticky && canvas && vignette && scene &&
        header.nextElementSibling === main &&
        main.firstElementChild === mantra &&
        mantra.nextElementSibling === ascent &&
        ascent.children[1] === sticky &&
        sticky.children[0] === canvas &&
        sticky.children[1] === vignette &&
        sticky.children[2] === scene
      ),
      mantraTag: mantra && mantra.tagName,
      labelTag: accessibleLabel && accessibleLabel.tagName,
      label: normalize(accessibleLabel && accessibleLabel.textContent),
      labelledBy: mantra && mantra.getAttribute('aria-labelledby'),
      visualHidden: Boolean(visualLine && visualLine.getAttribute('aria-hidden') === 'true'),
      fixedText: normalize(fixed && fixed.textContent),
      fixedVisible: Boolean(fixedRect && fixedStyle && fixedRect.width > 1 && fixedRect.height > 1 && fixedStyle.visibility !== 'hidden' && Number(fixedStyle.opacity || 1) > 0.1),
      wordHostExists: Boolean(wordsHost && hostRect && hostRect.width > 1 && hostRect.height > 1),
      words: wordData,
      widgetRects,
      textWidgetCollisions,
      mantraRect,
      mainRect,
      ascentRect,
      stickyRect,
      canvasRect,
      sceneRect,
      heightRatio: mantraRect ? mantraRect.height / innerHeight : 0,
      widthError: mantraRect ? Math.max(Math.abs(mantraRect.left), Math.abs(mantraRect.right - innerWidth), Math.abs(mantraRect.width - innerWidth)) : Infinity,
      bounds: Boolean(mantraRect && fixedRect && hostRect && fixedRect.left >= mantraRect.left - 1 && hostRect.right <= mantraRect.right + 1 && mantraRect.top >= -1 && mantraRect.bottom <= innerHeight + 1),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      overflowStyle: style && style.overflow,
      position: style && style.position,
      pointerEvents: style && style.pointerEvents,
      zIndex: style ? Number(style.zIndex) : NaN,
      backgroundImage: style && style.backgroundImage,
      backgroundColor: style && style.backgroundColor,
      mainBackgroundImage: mainStyle && mainStyle.backgroundImage,
      mainBackgroundColor: mainStyle && mainStyle.backgroundColor,
      ascentBackgroundImage: ascentStyle && ascentStyle.backgroundImage,
      ascentBackgroundColor: ascentStyle && ascentStyle.backgroundColor,
      betweenGeometry: Boolean(
        mantraRect && mainRect && ascentRect && stickyRect && canvasRect && sceneRect &&
        Math.abs(mainRect.top - mantraRect.top) <= 1 &&
        Math.abs(mantraRect.bottom - ascentRect.top) <= 1 &&
        Math.abs(ascentRect.top - stickyRect.top) <= 1 &&
        Math.abs(sceneRect.top - stickyRect.top) <= Math.max(32, innerHeight * 0.05) &&
        overlapArea(mantraRect, canvasRect) <= 1 &&
        overlapArea(mantraRect, sceneRect) <= 1
      ),
      sceneBehindVisible: Boolean(
        sceneStyle && sceneRect && sceneRect.width > 1 && sceneRect.height > 1 &&
        sceneStyle.display !== 'none' && sceneStyle.visibility !== 'hidden' && Number(sceneStyle.opacity || 1) > 0.02
      ),
      color: fixedStyle && fixedStyle.color,
      theme: document.documentElement.getAttribute('data-theme'),
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches
    };
  })()`);

  assert(result.count === 1 && result.exactStructure && result.mantraTag === 'DIV', `${name}: expected exactly one .climb-mantra between the landing header and mountain ascent (${JSON.stringify(result)})`);
  assert(result.labelTag === 'H2' && result.labelledBy === 'climbMantraLabel' && /Climb The Best.*Climb The Everest.*Climb The Crowe Horwath/i.test(result.label) && result.visualHidden, `${name}: mantra does not expose one stable hidden H2 phrase (${JSON.stringify(result)})`);
  assert(result.fixedText === 'Climb The' && result.fixedVisible, `${name}: fixed “Climb The” text is missing or hidden (${JSON.stringify(result)})`);
  assert(result.wordHostExists && result.words.length === 3, `${name}: mantra does not contain exactly three layered words (${JSON.stringify(result)})`);
  const expectedWords = [
    { text: 'Best', token: 'climb-mantra__word--best' },
    { text: 'Everest', token: 'climb-mantra__word--everest' },
    { text: 'Crowe Horwath', token: 'climb-mantra__word--crowe' }
  ];
  expectedWords.forEach((expected, index) => {
    const actual = result.words[index] || {};
    assert(actual.text === expected.text && String(actual.className || '').split(/\s+/).includes(expected.token), `${name}: mantra word layer ${index + 1} is not ${expected.text} (${JSON.stringify(actual)})`);
    assert(actual.textFitsHost, `${name}: mantra word “${expected.text}” is horizontally clipped by its slot or viewport (${JSON.stringify(actual)})`);
  });
  assert(result.heightRatio >= 0.225 && result.heightRatio <= 0.275, `${name}: mantra height is ${(result.heightRatio * 100).toFixed(1)}% rather than approximately 25% of the viewport`);
  assert(result.widthError <= 2 && result.bounds && result.overflow <= 2 && /hidden|clip/.test(result.overflowStyle), `${name}: mantra is not full-width/in-bounds or causes horizontal overflow (${JSON.stringify(result)})`);
  assert(result.theme === scenario.theme, `${name}: mantra rendered in ${result.theme} instead of the requested ${scenario.theme} theme`);
  assert(result.backgroundImage === 'none' && /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(result.backgroundColor), `${name}: mantra still paints a distinct section surface instead of merging with MAIN (${JSON.stringify(result)})`);
  assert(result.position === 'relative' && result.zIndex >= 1, `${name}: mantra is not a stable in-flow transition (${JSON.stringify(result)})`);
  assert(result.betweenGeometry && result.sceneBehindVisible, `${name}: mantra is not positioned cleanly between the landing header and mountain scene (${JSON.stringify(result)})`);
  assert(result.textWidgetCollisions.length === 0, `${name}: mantra text overlaps page controls or expedition instruments (${JSON.stringify({ collisions: result.textWidgetCollisions, widgets: result.widgetRects, mantra: result.mantraRect })})`);
  assert(result.mainBackgroundImage === 'none' && result.ascentBackgroundImage === 'none' && result.mainBackgroundColor === result.ascentBackgroundColor, `${name}: MAIN and ascent do not share one continuous flat page background (${JSON.stringify(result)})`);
  assert(result.color && !/rgba\([^)]*,\s*0\s*\)$/.test(result.color), `${name}: mantra text is not legible in the ${scenario.theme} theme (${JSON.stringify(result)})`);

  if (scenario.reducedMotion) {
    assert(result.reduced, 'Reduced-motion: mantra scenario did not apply reduced-motion media');
    assert(result.words.every((word) => word.animationName === 'none' && word.liveAnimationCount === 0), `Reduced-motion: mantra word animation remains active (${JSON.stringify(result.words)})`);
    assert(result.words[0].opacity <= 0.02 && result.words[1].opacity <= 0.02 && result.words[2].opacity >= 0.95 && result.words[2].visibility !== 'hidden', `Reduced-motion: static “Climb The Crowe Horwath” state is not legible (${JSON.stringify(result.words)})`);
  } else {
    assert(result.words.every((word) => /climbWordCycle/i.test(word.animationName) && /infinite/i.test(word.animationIterationCount) && word.liveAnimationCount >= 1), `${name}: normal-motion mantra is not actively cycling all three word layers (${JSON.stringify(result.words)})`);
  }

  await client.screenshot(`crowe-expedition-mantra-${name}.png`);
  if (!scenario.reducedMotion) {
    await client.evaluate(`(() => {
      const existing = document.getElementById('validator-static-crowe-word');
      if (existing) existing.remove();
      const style = document.createElement('style');
      style.id = 'validator-static-crowe-word';
      style.textContent = [
        '.climb-mantra__word { animation: none !important; opacity: 0 !important; transform: none !important; filter: none !important; }',
        '.climb-mantra__word--crowe { opacity: 1 !important; }'
      ].join('');
      document.head.appendChild(style);
    })()`);
    await wait(80);
    await client.screenshot(`crowe-expedition-mantra-crowe-${name}.png`);
    await client.evaluate(`document.getElementById('validator-static-crowe-word')?.remove()`);
  }
}

async function validateSemesterContents(client, name) {
  const results = await client.evaluate(`(() => {
    ${browserHelpers}
    const contracts = ${JSON.stringify(semesterContracts)};
    const smallestMatch = (root, wanted) => {
      const needle = normalize(wanted).toLowerCase();
      return Array.from(root.querySelectorAll('*'))
        .filter((node) => normalize(node.textContent).toLowerCase() === needle)
        .sort((first, second) => first.children.length - second.children.length)[0] || null;
    };
    return contracts.map((contract) => {
      const popup = popupFor(contract.id);
      const toggle = popup && popup.querySelector('${TOGGLE_SELECTOR}');
      const manifest = popup && popup.querySelector('${MANIFEST_SELECTOR}');
      const rows = manifest ? Array.from(manifest.querySelectorAll('${COURSE_ROW_SELECTOR}')) : [];
      const popupText = normalize(popup && popup.textContent);
      const label = popup && smallestMatch(popup, contract.label);
      const status = contract.status ? popup && smallestMatch(popup, contract.status) : null;
      const labelRect = rectObject(label);
      const statusRect = rectObject(status);
      const rowData = rows.map((row) => {
        const anchor = row.querySelector('a[href]');
        return {
          text: normalize(row.textContent),
          href: anchor ? anchor.getAttribute('href') : '',
          linkText: anchor ? normalize(anchor.textContent) : ''
        };
      });
      const transitionMs = manifest ? Math.max(...getComputedStyle(manifest).transitionDuration.split(',').map((value) => {
        const amount = Number.parseFloat(value) || 0;
        return value.trim().endsWith('ms') ? amount : amount * 1000;
      })) : 0;
      return {
        id: contract.id,
        exists: Boolean(popup),
        text: popupText,
        labelExists: Boolean(label),
        statusExists: contract.status ? Boolean(status) : /(?:completed|in progress|documented|status not published)/i.test(popupText),
        topRowOrder: Boolean(labelRect && statusRect && labelRect.left < statusRect.left && Math.abs(labelRect.top - statusRect.top) < 80),
        toggleTag: toggle && toggle.tagName,
        toggleText: toggle ? normalize((toggle.querySelector('span') || toggle).textContent) : '',
        toggleExpanded: toggle && toggle.getAttribute('aria-expanded'),
        toggleControls: toggle && toggle.getAttribute('aria-controls'),
        manifestId: manifest && manifest.id,
        manifestAriaHidden: manifest && manifest.getAttribute('aria-hidden'),
        manifestInert: manifest && manifest.inert,
        transitionMs,
        rowData,
        paragraphCount: popup ? popup.querySelectorAll('p').length : 0,
        headingCount: popup ? popup.querySelectorAll('h2,h3,h4').length : 0
      };
    });
  })()`);

  results.forEach((result, index) => {
    const contract = semesterContracts[index];
    assert(result.exists, `${name}: ${contract.id} popup is missing`);
    if (!result.exists) return;
    [contract.label, contract.title, contract.summary, contract.count].forEach((value) => {
      assert(result.text.toLowerCase().includes(value.toLowerCase()), `${name}: ${contract.id} popup is missing ${value}`);
    });
    if (contract.status) assert(result.text.includes(contract.status), `${name}: ${contract.id} popup is missing status ${contract.status}`);
    if (contract.phase) assert(result.text.toUpperCase().includes(contract.phase), `${name}: ${contract.id} popup is missing phase ${contract.phase}`);
    if (contract.description) assert(result.text.includes(contract.description), `${name}: ${contract.id} popup does not reuse its verified academic description`);
    assert(result.labelExists && result.statusExists, `${name}: ${contract.id} lacks the semester label or individual status hierarchy`);
    assert(result.toggleTag === 'BUTTON' && result.toggleText === 'Hide courses' && result.toggleExpanded === 'true', `${name}: ${contract.id} does not begin with an expanded “Hide courses” button`);
    assert(result.toggleControls && result.toggleControls === result.manifestId, `${name}: ${contract.id} course toggle does not control its own manifest region`);
    assert(result.manifestAriaHidden !== 'true' && result.manifestInert !== true, `${name}: ${contract.id} manifest claims to be collapsed initially`);
    if (name === 'reduced') assert(result.transitionMs <= 50, `${name}: ${contract.id} manifest retains a long transition in reduced-motion mode`);
    else assert(result.transitionMs >= 180, `${name}: ${contract.id} manifest has no polished height/opacity transition`);
    assert(result.paragraphCount >= 2 && result.headingCount >= 1, `${name}: ${contract.id} lacks its title/summary/description hierarchy`);
    assert(result.rowData.length === contract.rows.length, `${name}: ${contract.id} has ${result.rowData.length} course rows instead of ${contract.rows.length}`);
    contract.rows.forEach((row, rowIndex) => {
      const actual = result.rowData[rowIndex] || { text: '', href: '', linkText: '' };
      assert(actual.text.includes(row.code) && actual.text.includes(row.title), `${name}: ${contract.id} row ${rowIndex + 1} is not the distinct ${row.code} ${row.title} entry`);
      assert(/Completed|In progress|Documented|Status not published/i.test(actual.text), `${name}: ${contract.id} ${row.title} lacks an individual course status`);
      if (row.status) assert(actual.text.includes(row.status), `${name}: ${contract.id} ${row.title} status is not ${row.status}`);
      if (row.action === 'Open') {
        assert(actual.href === row.href && /Open/i.test(actual.linkText), `${name}: ${contract.id} ${row.title} lost its verified Open action (${JSON.stringify(actual)})`);
        assert(fs.existsSync(path.join(rootDirectory, row.href)), `${name}: ${contract.id} links to missing local destination ${row.href}`);
      }
      if (row.action === 'Listed') assert(/Listed/i.test(actual.text) && !actual.href, `${name}: ${contract.id} ${row.title} should retain a non-link Listed state`);
      if (actual.href) assert(fs.existsSync(path.join(rootDirectory, actual.href.split('#')[0])), `${name}: ${contract.id} ${row.title} links to missing local destination ${actual.href}`);
    });
    if (contract.id === 'semester-10') {
      assert(result.rowData[0]?.text.includes('CRW-II') && !result.rowData[0]?.text.includes('L1 Capstone'), `${name}: Semester 10 combines CRW-II and L1 Capstone in its first row`);
      assert(result.rowData[1]?.text.includes('L1 Capstone') && !result.rowData[1]?.text.includes('CRW-II'), `${name}: Semester 10 combines CRW-II and L1 Capstone in its second row`);
    }
  });
}

async function validateNoAutomaticPopup(client) {
  const result = await client.evaluate(`(async () => {
    ${browserHelpers}
    const navigator = document.getElementById('expeditionNavigator');
    const navControls = navigator ? Array.from(navigator.querySelectorAll('[data-expedition-nav]')) : [];
    const samples = [];
    for (let index = 0; index < navControls.length; index += 1) {
      const control = navControls[index];
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
      const id = control.getAttribute('data-expedition-nav');
      const settled = await activateStage(id, index);
      const state = window.CroweExpedition && typeof window.CroweExpedition.getState === 'function'
        ? window.CroweExpedition.getState()
        : null;
      samples.push({
        index,
        id,
        tag: control.tagName,
        open: visiblePopups().length,
        settled,
        activeIndex: state && state.activeIndex,
        progress: state && state.progress,
        renderedProgress: state && state.renderedProgress
      });
    }
    return samples;
  })()`);
  assert(result.length === expectedStages.length, `Desktop: the navigator exposes ${result.length} controls instead of six`);
  assert(result.every((sample) => sample.open === 0), `Desktop: using the stage buttons opened a semester popup automatically (${JSON.stringify(result)})`);
  assert(result.every((sample) => sample.settled && sample.activeIndex === sample.index), `Desktop: stage-button movement did not settle exactly at each requested stage (${JSON.stringify(result)})`);
  assert(result.every((sample) => sample.tag === 'BUTTON'), `Desktop: stage navigation must use real buttons rather than scroll links (${JSON.stringify(result)})`);
}

async function validateCampHitTargets(client, name) {
  const results = await client.evaluate(`(async () => {
    ${browserHelpers}
    const ids = ${JSON.stringify(semesterContracts.map((contract) => contract.id))};
    const colorIsTransparent = (value) => {
      const normalized = String(value || '').split(' ').join('').toLowerCase();
      if (!normalized || normalized === 'transparent') return true;
      if (!normalized.startsWith('rgba(') || !normalized.endsWith(')')) return false;
      const alpha = Number(normalized.slice(5, -1).split(',')[3]);
      return Number.isFinite(alpha) && alpha <= 0.02;
    };
    const sticky = document.querySelector('.expedition-sticky') || document.getElementById('expedition-ascent');
    const stickyRect = rectObject(sticky);
    return ids.map((id) => {
      const trigger = triggerFor(id);
      const marker = document.querySelector('[data-camp-marker="' + id + '"]');
      const tents = trigger ? Array.from(trigger.querySelectorAll('.semester-milestone__tent')) : [];
      const tent = tents[0] || null;
      const anchors = marker ? Array.from(marker.querySelectorAll(':scope > .camp-marker__anchor')) : [];
      const anchor = anchors[0] || null;
      const rect = rectObject(trigger);
      const tentRect = rectObject(tent);
      const style = trigger ? getComputedStyle(trigger) : null;
      const anchorStyle = anchor ? getComputedStyle(anchor) : null;
      let markerPoint = null;
      if (marker && typeof marker.getScreenCTM === 'function') {
        const matrix = marker.getScreenCTM();
        if (matrix) {
          const point = new DOMPoint(0, 0).matrixTransform(matrix);
          markerPoint = { x: point.x, y: point.y };
        }
      }
      const center = rect ? { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 } : null;
      const tentCenter = tentRect ? { x: (tentRect.left + tentRect.right) / 2, y: (tentRect.top + tentRect.bottom) / 2 } : null;
      return {
        id,
        exists: Boolean(trigger && marker && rect && markerPoint && tentRect),
        tag: trigger && trigger.tagName,
        label: trigger && trigger.getAttribute('aria-label'),
        rect,
        tentRect,
        markerPoint,
        tentCount: tents.length,
        tentInsideButton: Boolean(trigger && tent && trigger.contains(tent)),
        tentDecorative: Boolean(tent && tent.getAttribute('aria-hidden') === 'true'),
        anchorCount: anchors.length,
        anchorOnly: Boolean(marker && marker.children.length === 1 && marker.firstElementChild === anchor),
        anchorTransparent: Boolean(anchorStyle && colorIsTransparent(anchorStyle.fill) && (anchorStyle.stroke === 'none' || colorIsTransparent(anchorStyle.stroke))),
        obsoleteWheelCount: marker ? marker.querySelectorAll('.camp-marker__ring,.camp-marker__core,circle:not(.camp-marker__anchor),.camp-tent--marker').length : -1,
        anchorAlignmentError: center && markerPoint ? Math.hypot(center.x - markerPoint.x, center.y - markerPoint.y) : Infinity,
        centerError: center && tentCenter ? Math.hypot(center.x - tentCenter.x, center.y - tentCenter.y) : Infinity,
        onScreen: Boolean(rect && stickyRect && rect.left >= stickyRect.left - 1 && rect.right <= stickyRect.right + 1 && rect.top >= stickyRect.top - 1 && rect.bottom <= stickyRect.bottom + 1),
        transparent: Boolean(style && (Number(style.opacity) <= 0.02 || (colorIsTransparent(style.backgroundColor) && (style.backgroundImage === 'none' || style.backgroundImage === 'initial') && colorIsTransparent(style.borderTopColor)))),
        pointerEvents: style && style.pointerEvents,
        popupOpen: visiblePopups().length,
        viewportWidth: innerWidth
      };
    });
  })()`);
  results.forEach((result) => {
    assert(result.exists, `${name}: ${result.id} lacks a hit target or matching SVG camp node (${JSON.stringify(result)})`);
    if (!result.exists) return;
    assert(result.tentCount === 1 && result.tentInsideButton && result.tentDecorative, `${name}: ${result.id} button must contain exactly one decorative .semester-milestone__tent (${JSON.stringify(result)})`);
    assert(result.anchorCount === 1 && result.anchorOnly && result.anchorTransparent && result.obsoleteWheelCount === 0, `${name}: ${result.id} mountain marker must contain only one transparent route anchor and no circular wheel/tent graphic (${JSON.stringify(result)})`);
    assert(result.tag === 'BUTTON' && result.label && result.label.length > 5 && result.pointerEvents !== 'none', `${name}: ${result.id} hit target is not an accessible interactive button (${JSON.stringify(result)})`);
    assert(result.rect.width >= 42 && result.rect.height >= 42, `${name}: ${result.id} tent hit target is smaller than a practical pointer/touch target (${JSON.stringify(result)})`);
    assert(result.transparent, `${name}: ${result.id} still renders as a visible semester pill (${JSON.stringify(result)})`);
    assert(result.centerError <= 3, `${name}: ${result.id} button and its visible tent do not share one center (${JSON.stringify(result)})`);
    assert(result.onScreen, `${name}: ${result.id} tent button is not fully on-screen when the mountain scene is active (${JSON.stringify(result)})`);
    if (result.viewportWidth > 900) assert(result.anchorAlignmentError <= 8, `${name}: ${result.id} desktop tent button is detached from its mountain route anchor (${JSON.stringify(result)})`);
    assert(result.popupOpen === 0, `${name}: geometry inspection opened a popup without activation`);
  });
}

async function validatePopupInteraction(client) {
  const passive = await client.evaluate(`(async () => {
    ${browserHelpers}
    const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
    const first = triggerFor('semester-7');
    const second = triggerFor('semester-8');
    const popup = popupFor('semester-7');
    if (!first || !second || !popup) return { exists: false };

    const stageSettled = await jumpToStage('semester-7', 1);
    first.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    await pause(180);
    const hoverSilent = visiblePopups().length === 0;
    first.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    const alternate = document.querySelector('[data-expedition-nav="day-1"]');
    if (alternate) alternate.focus({ preventScroll: true });
    await pause(30);
    first.focus({ preventScroll: true });
    await pause(160);
    return {
      exists: true,
      stageSettled,
      hoverSilent,
      focusSilent: visiblePopups().length === 0,
      focused: document.activeElement === first
    };
  })()`);

  assert(passive.exists && passive.stageSettled, `Desktop: semester camp hit targets or popups are missing (${JSON.stringify(passive)})`);
  if (!passive.exists) return;
  assert(passive.hoverSilent, `Desktop: hovering a camp opened a popup without activation (${JSON.stringify(passive)})`);
  assert(passive.focused && passive.focusSilent, `Desktop: keyboard focus opened a popup before Enter or Space (${JSON.stringify(passive)})`);

  await client.key('Enter', 'Enter', 13);
  await wait(180);
  const enter = await client.evaluate(`(() => {
    ${browserHelpers}
    return { open: visiblePopups().map(semesterKey), focused: semesterKey(document.activeElement) };
  })()`);
  assert(enter.open.length === 1 && /semester-7|^7$/i.test(enter.open[0]), `Desktop: Enter did not open only Semester 7 (${JSON.stringify(enter)})`);

  await client.key('Escape', 'Escape', 27);
  await wait(180);
  const escape = await client.evaluate(`(() => {
    ${browserHelpers}
    return { open: visiblePopups().length, focusKey: semesterKey(document.activeElement) };
  })()`);
  assert(escape.open === 0, `Desktop: Escape did not close the focused semester popup (${JSON.stringify(escape)})`);

  const clicks = await client.evaluate(`(async () => {
    ${browserHelpers}
    const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
    const first = triggerFor('semester-7');
    const second = triggerFor('semester-8');
    first.click();
    await pause(100);
    const firstOpen = visiblePopups().map(semesterKey);
    second.click();
    await pause(100);
    const switched = visiblePopups().map(semesterKey);
    second.click();
    await pause(100);
    const sameTriggerCloses = visiblePopups().length;
    first.click();
    await pause(80);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    await pause(100);
    return {
      firstOpen,
      switched,
      sameTriggerCloses,
      outsideCloses: visiblePopups().length === 0
    };
  })()`);
  assert(clicks.firstOpen.length === 1 && /semester-7|^7$/i.test(clicks.firstOpen[0]), `Desktop: clicking the S7 camp did not open only Semester 7 (${JSON.stringify(clicks)})`);
  assert(clicks.switched.length === 1 && /semester-8|^8$/i.test(clicks.switched[0]), `Desktop: clicking another camp did not switch to only Semester 8 (${JSON.stringify(clicks)})`);
  assert(clicks.sameTriggerCloses === 0 && clicks.outsideCloses, `Desktop: repeated click or outside click did not close the popup (${JSON.stringify(clicks)})`);

  await client.evaluate(`(() => { ${browserHelpers} const trigger = triggerFor('semester-8'); if (trigger) trigger.focus({ preventScroll: true }); })()`);
  await wait(80);
  await client.key(' ', 'Space', 32);
  await wait(180);
  const space = await client.evaluate(`(() => { ${browserHelpers} return visiblePopups().map(semesterKey); })()`);
  assert(space.length === 1 && /semester-8|^8$/i.test(space[0]), `Desktop: Space did not open only Semester 8 (${JSON.stringify(space)})`);
  await client.key('Escape', 'Escape', 27);
  await wait(120);
}

async function validateManifestToggle(client) {
  const before = await client.evaluate(`(async () => {
    ${browserHelpers}
    const trigger = triggerFor('semester-7');
    if (!trigger) return { exists: false };
    if (!isOpenPopup(popupFor('semester-7'))) trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 160));
    const popup = popupFor('semester-7');
    const toggle = popup && popup.querySelector('${TOGGLE_SELECTOR}');
    const manifest = popup && popup.querySelector('${MANIFEST_SELECTOR}');
    const header = popup && popup.querySelector('h2,h3,h4');
    if (!popup || !toggle || !manifest || !header) return { exists: false };
    const expanded = toggle.getAttribute('aria-expanded');
    toggle.focus();
    toggle.click();
    await new Promise((resolve) => setTimeout(resolve, 620));
    return {
      exists: true,
      initialExpanded: expanded,
      popupVisible: isOpenPopup(popup),
      openCount: visiblePopups().length,
      collapsedExpanded: toggle.getAttribute('aria-expanded'),
      collapsedText: normalize((toggle.querySelector('span') || toggle).textContent),
      manifestAriaHidden: manifest.getAttribute('aria-hidden'),
      manifestInert: manifest.inert,
      manifestHeight: manifest.getBoundingClientRect().height,
      manifestOpacity: Number(getComputedStyle(manifest).opacity || 1),
      headerVisible: Boolean(header && normalize(header.textContent)),
      focusStayed: document.activeElement === toggle,
      toggleId: toggle.id || '',
      popupKey: semesterKey(popup)
    };
  })()`);
  assert(before.exists, 'Desktop: Semester 7 course manifest toggle is missing');
  if (!before.exists) return;
  assert(before.initialExpanded === 'true', `Desktop: Semester 7 manifest was not initially expanded (${JSON.stringify(before)})`);
  assert(before.popupVisible && before.openCount === 1 && before.headerVisible, `Desktop: collapsing courses closed or damaged the complete semester popup (${JSON.stringify(before)})`);
  assert(before.collapsedExpanded === 'false' && before.collapsedText === 'Show courses', `Desktop: collapsed control does not read “Show courses” with aria-expanded=false (${JSON.stringify(before)})`);
  assert(before.manifestAriaHidden === 'true' && (before.manifestInert || before.manifestHeight < 4 || before.manifestOpacity < 0.05), `Desktop: only the manifest content did not collapse accessibly (${JSON.stringify(before)})`);
  assert(before.focusStayed, 'Desktop: the course toggle lost focus during collapse');

  await client.evaluate(`(() => {
    const popup = document.querySelector('[data-semester-popup="semester-7"]');
    const toggle = popup && popup.querySelector('${TOGGLE_SELECTOR}');
    if (toggle) toggle.focus({ preventScroll: true });
  })()`);
  await client.key(' ', 'Space', 32);
  await wait(620);
  const reopened = await client.evaluate(`(() => {
    ${browserHelpers}
    const popup = popupFor('semester-7');
    const toggle = popup && popup.querySelector('${TOGGLE_SELECTOR}');
    const manifest = popup && popup.querySelector('${MANIFEST_SELECTOR}');
    return {
      popupVisible: isOpenPopup(popup),
      expanded: toggle && toggle.getAttribute('aria-expanded'),
      text: toggle ? normalize((toggle.querySelector('span') || toggle).textContent) : '',
      ariaHidden: manifest && manifest.getAttribute('aria-hidden'),
      openCount: visiblePopups().length
    };
  })()`);
  assert(reopened.popupVisible && reopened.openCount === 1 && reopened.expanded === 'true' && reopened.text === 'Hide courses' && reopened.ariaHidden !== 'true', `Desktop: keyboard activation did not restore only the manifest (${JSON.stringify(reopened)})`);
}

async function validateTouchPopupInteraction(client, name) {
  const result = await client.evaluate(`(async () => {
    ${browserHelpers}
    if (window.CroweExpedition && typeof window.CroweExpedition.closeSemester === 'function') window.CroweExpedition.closeSemester();
    const settled = await jumpToStage('semester-7', 1);
    const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
    const touchActivate = (node) => {
      if (!node) return false;
      node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
      node.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', isPrimary: true }));
      node.click();
      return true;
    };
    const firstTrigger = triggerFor('semester-7');
    const secondTrigger = triggerFor('semester-8');
    if (!firstTrigger || !secondTrigger) return { exists: false, settled };
    touchActivate(firstTrigger);
    await pause(80);
    const first = visiblePopups().map(semesterKey);
    touchActivate(secondTrigger);
    await pause(80);
    const second = visiblePopups().map(semesterKey);
    touchActivate(secondTrigger);
    await pause(80);
    const closed = visiblePopups().length;
    touchActivate(firstTrigger);
    await pause(80);
    const popup = popupFor('semester-7');
    const toggle = popup && popup.querySelector('${TOGGLE_SELECTOR}');
    const toggleActivated = touchActivate(toggle);
    await pause(80);
    const toggleState = {
      open: isOpenPopup(popup),
      openCount: visiblePopups().length,
      expanded: toggle && toggle.getAttribute('aria-expanded')
    };
    const outside = document.querySelector('.expedition-scene') || document.body;
    outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
    await pause(80);
    return {
      exists: true,
      settled,
      first,
      second,
      closed,
      toggleActivated,
      toggleState,
      outsideClosed: visiblePopups().length === 0
    };
  })()`);
  assert(result.exists && result.settled, `${name}: touch audit could not settle at the Semester 7 camp (${JSON.stringify(result)})`);
  if (!result.exists) return;
  assert(result.first.length === 1 && /semester-7|^7$/i.test(result.first[0]), `${name}: first touch did not open only Semester 7 (${JSON.stringify(result)})`);
  assert(result.second.length === 1 && /semester-8|^8$/i.test(result.second[0]), `${name}: touching another milestone did not switch to only Semester 8 (${JSON.stringify(result)})`);
  assert(result.closed === 0, `${name}: touching the active milestone again did not close it`);
  assert(result.toggleActivated && result.toggleState.open && result.toggleState.openCount === 1 && result.toggleState.expanded === 'false', `${name}: touch activation of Show/Hide Courses closed the popup or failed (${JSON.stringify(result)})`);
  assert(result.outsideClosed, `${name}: touching outside did not close the active popup`);
}

async function validatePopupPlacement(client, name) {
  const results = await client.evaluate(`(async () => {
    ${browserHelpers}
    const ids = ${JSON.stringify(semesterContracts.map((contract) => contract.id))};
    const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
    const stageNavigator = document.getElementById('expeditionNavigator');
    const waitForNavigatorState = async (suppressed, timeout = 1200) => {
      if (innerWidth > 900 || !stageNavigator) return true;
      const startedAt = performance.now();
      while (performance.now() - startedAt < timeout) {
        const style = getComputedStyle(stageNavigator);
        const hidden = style.visibility === 'hidden' || Number(style.opacity || 1) < 0.03;
        if (hidden === suppressed) return true;
        await pause(40);
      }
      return false;
    };
    const ascent = document.getElementById('expedition-ascent');
    if (ascent) {
      scrollTo({ top: ascent.getBoundingClientRect().top + scrollY, behavior: 'auto' });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    if (window.CroweExpedition && typeof window.CroweExpedition.closeSemester === 'function') window.CroweExpedition.closeSemester();
    await waitForNavigatorState(false);
    const output = [];
    for (let index = 0; index < ids.length; index += 1) {
      const id = ids[index];
      const stageIndex = index + 1;
      const settled = await jumpToStage(id, stageIndex);
      const trigger = triggerFor(id);
      const popup = popupFor(id);
      if (!trigger || !popup) {
        output.push({ id, exists: false });
        continue;
      }
      if (!isOpenPopup(popup) && window.CroweExpedition && typeof window.CroweExpedition.openSemester === 'function') window.CroweExpedition.openSemester(id);
      else if (!isOpenPopup(popup)) trigger.click();
      const navigatorStateSettled = await waitForNavigatorState(true);
      await pause(140);
      const rect = rectObject(popup);
      const siteNav = Array.from(document.querySelectorAll('#pb-navbar,[data-expedition-nav]')).find(isVisible);
      const hud = Array.from(document.querySelectorAll('#altitudeInstrument,[data-altitude-widget],.expedition-hud')).find(isVisible);
      const climber = document.getElementById('expeditionClimber');
      const style = getComputedStyle(popup);
      const labelRect = rectObject(popup.querySelector('[data-semester-label]'));
      const statusRect = rectObject(popup.querySelector('[data-semester-status]'));
      const phaseRect = rectObject(popup.querySelector('[data-semester-phase]'));
      const titleRect = rectObject(popup.querySelector('[data-semester-title]'));
      const summaryRect = rectObject(popup.querySelector('[data-semester-summary]'));
      const descriptionRect = rectObject(popup.querySelector('[data-semester-description]'));
      const manifestRect = rectObject(popup.querySelector('${MANIFEST_SELECTOR}'));
      const manifestHeading = popup.querySelector('[data-course-manifest-heading]');
      output.push({
        id,
        exists: true,
        settled,
        navigatorStateSettled,
        openCount: visiblePopups().length,
        rect,
        navRect: rectObject(siteNav),
        stageNavigatorRect: rectObject(stageNavigator),
        hudRect: rectObject(hud),
        climberRect: rectObject(climber),
        overlapsNav: intersects(rect, rectObject(siteNav)),
        overlapsStageNavigator: isVisible(stageNavigator) && intersects(rect, rectObject(stageNavigator)),
        overlapsHud: intersects(rect, rectObject(hud)),
        borderRadius: Number.parseFloat(style.borderTopLeftRadius) || 0,
        overflowY: style.overflowY,
        maxHeight: style.maxHeight,
        scrollHeight: popup.scrollHeight,
        clientHeight: popup.clientHeight,
        topRowOrder: Boolean(labelRect && statusRect && labelRect.left < statusRect.left && Math.abs(labelRect.top - statusRect.top) < 64),
        verticalHierarchy: Boolean(phaseRect && titleRect && summaryRect && descriptionRect && manifestRect && phaseRect.top <= titleRect.top && titleRect.top < summaryRect.top && summaryRect.top <= descriptionRect.top && descriptionRect.bottom <= manifestRect.top + 3),
        manifestDivider: manifestHeading ? Number.parseFloat(getComputedStyle(manifestHeading.parentElement || manifestHeading).borderTopWidth) || 0 : 0
      });
      if (window.CroweExpedition && typeof window.CroweExpedition.closeSemester === 'function') window.CroweExpedition.closeSemester();
      else trigger.click();
      await waitForNavigatorState(false);
    }
    if (window.CroweExpedition && typeof window.CroweExpedition.openSemester === 'function') window.CroweExpedition.openSemester(ids[ids.length - 1]);
    else {
      const last = triggerFor(ids[ids.length - 1]);
      if (last) last.click();
    }
    await waitForNavigatorState(true);
    await pause(100);
    return output;
  })()`);

  results.forEach((result) => {
    assert(result.exists, `${name}: ${result.id} trigger or popup is missing`);
    if (!result.exists) return;
    const rect = result.rect || {};
    assert(result.navigatorStateSettled && result.openCount === 1, `${name}: opening ${result.id} did not maintain exactly one stable popup (${JSON.stringify(result)})`);
    assert(rect.left >= -8 && rect.right <= viewports[name].width + 8 && rect.top >= -8 && rect.bottom <= viewports[name].height + 8, `${name}: ${result.id} popup escapes the viewport (${JSON.stringify(rect)})`);
    assert(!result.overlapsNav, `${name}: ${result.id} popup overlaps the global navigation`);
    assert(!result.overlapsStageNavigator, `${name}: ${result.id} popup overlaps the expedition navigator`);
    assert(!result.overlapsHud, `${name}: ${result.id} popup overlaps the altitude instrument`);
    assert(result.borderRadius >= 18, `${name}: ${result.id} lost the curved academic-card border treatment`);
    assert(result.topRowOrder && result.verticalHierarchy, `${name}: ${result.id} no longer follows the academic semester-card hierarchy (${JSON.stringify(result)})`);
    assert(result.scrollHeight <= result.clientHeight + 2 || /auto|scroll/.test(result.overflowY), `${name}: ${result.id} clips content without an internal scrolling path`);
    assert(result.manifestDivider >= 1, `${name}: ${result.id} is missing the divider before Course Manifest`);
  });
}

async function validateButtonDrivenClimber(client) {
  const setup = await client.evaluate(`(async () => {
    ${browserHelpers}
    if (!window.CroweExpedition || typeof window.CroweExpedition.getState !== 'function') return { exists: false };
    if (typeof window.CroweExpedition.closeSemester === 'function') window.CroweExpedition.closeSemester();
    const ascent = document.getElementById('expedition-ascent');
    if (ascent) scrollTo({ top: ascent.getBoundingClientRect().top + scrollY, behavior: 'auto' });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const settled = await activateStage('day-1', 0);
    const climber = document.getElementById('expeditionClimber');
    const state = window.CroweExpedition.getState();
    const exactDayOne = state.activeIndex === 0 && Math.abs(state.progress) < 0.004 && Math.abs(state.renderedProgress) < 0.006 && (!Number.isFinite(state.routeVelocity) || Math.abs(state.routeVelocity) < 0.01);
    return {
      exists: Boolean(climber),
      settled: settled || exactDayOne,
      scrollY,
      transform: climber && (climber.style.transform || climber.getAttribute('transform') || getComputedStyle(climber).transform),
      state
    };
  })()`);
  assert(setup.exists && setup.settled, `Desktop: button-motion audit could not initialize at Day 1 (${JSON.stringify(setup)})`);
  if (!setup.exists || !setup.settled) return;

  const wheelPoint = await client.evaluate(`(() => {
    const scene = document.querySelector('.expedition-sticky,#expedition-ascent') || document.body;
    const rect = scene.getBoundingClientRect();
    return {
      x: Math.max(4, Math.min(innerWidth - 4, rect.left + Math.min(rect.width / 2, innerWidth / 2))),
      y: Math.max(4, Math.min(innerHeight - 4, rect.top + Math.min(rect.height / 2, innerHeight / 2)))
    };
  })()`);
  for (let index = 0; index < 3; index += 1) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: wheelPoint.x,
      y: wheelPoint.y,
      deltaX: 0,
      deltaY: 360
    });
    await wait(45);
  }
  await wait(240);
  const heldWheel = await client.evaluate(`(() => {
    const climber = document.getElementById('expeditionClimber');
    const state = window.CroweExpedition.getState();
    return {
      scrollY,
      transform: climber && (climber.style.transform || climber.getAttribute('transform') || getComputedStyle(climber).transform),
      state
    };
  })()`);
  assert(Math.abs(heldWheel.scrollY - setup.scrollY) <= 2, `Desktop: wheel scrolling escaped before the Now stage (${JSON.stringify({ before: setup.scrollY, after: heldWheel.scrollY })})`);
  assert(heldWheel.state.activeIndex === 0 && Math.abs(heldWheel.state.progress) < 0.0001 && Math.abs(heldWheel.state.renderedRouteProgress) < 0.001, `Desktop: the mouse wheel moved the climber instead of leaving it at Day 1 (${JSON.stringify({ before: setup, after: heldWheel })})`);

  const motion = await client.evaluate(`(async () => {
    ${browserHelpers}
    const climber = document.getElementById('expeditionClimber');
    const route = document.getElementById('expeditionRoute');
    const api = window.CroweExpedition;
    if (!climber || !route || !api || typeof api.getState !== 'function') return { exists: false };
    const pose = () => {
      const transform = climber.style.transform || climber.getAttribute('transform') || getComputedStyle(climber).transform || '';
      const translateMatch = transform.match(/translate3d\\(\\s*(-?[\\d.]+)px\\s*,\\s*(-?[\\d.]+)px/i) || transform.match(/translate\\(\\s*(-?[\\d.]+)(?:px)?[ ,]+(-?[\\d.]+)(?:px)?/i);
      const angleMatch = transform.match(/rotate\\(\\s*(-?[\\d.]+)/);
      const state = api.getState();
      const x = translateMatch ? Number(translateMatch[1]) : NaN;
      const y = translateMatch ? Number(translateMatch[2]) : NaN;
      const expected = route.getPointAtLength(route.getTotalLength() * state.renderedRouteProgress);
      return {
        x,
        y,
        angle: angleMatch ? Number(angleMatch[1]) : null,
        progress: state.progress,
        renderedProgress: state.renderedProgress,
        targetRoute: state.targetRouteProgress,
        renderedRoute: state.renderedRouteProgress,
        velocity: state.routeVelocity,
        activeIndex: state.activeIndex,
        attachmentError: Number.isFinite(x) && Number.isFinite(y) ? Math.hypot(x - expected.x, y - expected.y) : Infinity,
        transform
      };
    };
    const travel = async (id, expectedIndex) => {
      const start = pose();
      const control = document.querySelector('[data-expedition-nav="' + id + '"]');
      if (!control) return { exists: false, id };
      control.click();
      const samples = [];
      let stable = 0;
      const expectedProgress = expectedIndex / (${expectedStages.length} - 1);
      for (let frame = 0; frame < 180; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const sample = pose();
        samples.push(sample);
        const settled = sample.activeIndex === expectedIndex &&
          Math.abs(sample.progress - expectedProgress) < 0.004 &&
          Math.abs(sample.renderedProgress - expectedProgress) < 0.006 &&
          (!Number.isFinite(sample.velocity) || Math.abs(sample.velocity) < 0.01);
        stable = settled ? stable + 1 : 0;
        if (stable >= 3) break;
      }
      const end = pose();
      const values = samples.map((sample) => sample.renderedProgress).filter(Number.isFinite);
      const steps = values.slice(1).map((value, index) => Math.abs(value - values[index]));
      const angles = samples.map((sample) => sample.angle).filter(Number.isFinite);
      const angleSteps = angles.slice(1).map((angle, index) => {
        const difference = Math.abs(angle - angles[index]) % 360;
        return Math.min(difference, 360 - difference);
      });
      return {
        exists: true,
        id,
        expectedIndex,
        expectedProgress,
        start,
        end,
        sampleCount: samples.length,
        distinct: new Set(values.map((value) => value.toFixed(5))).size,
        movingSteps: steps.filter((step) => step > 0.00005).length,
        maxProgressStep: steps.length ? Math.max(...steps) : 0,
        maxAngleStep: angleSteps.length ? Math.max(...angleSteps) : 0,
        monotonicUp: values.slice(1).every((value, index) => value + 0.00002 >= values[index]),
        monotonicDown: values.slice(1).every((value, index) => value <= values[index] + 0.00002),
        maxAttachmentError: samples.length ? Math.max(...samples.map((sample) => sample.attachmentError)) : Infinity
      };
    };
    const forward = await travel('semester-9', 3);
    const reverse = await travel('semester-7', 1);
    const now = await travel('journey-so-far', 5);
    return { exists: true, forward, reverse, now, scrollY };
  })()`);
  assert(motion.exists, `Desktop: button-driven climber motion hooks are missing (${JSON.stringify(motion)})`);
  if (!motion.exists) return;
  [motion.forward, motion.reverse].forEach((travel, index) => {
    const direction = index === 0 ? 'forward' : 'reverse';
    assert(travel.exists && travel.end.activeIndex === travel.expectedIndex && Math.abs(travel.end.renderedProgress - travel.expectedProgress) < 0.006, `Desktop: ${direction} button movement did not finish on its exact stage (${JSON.stringify(travel)})`);
    assert(travel.distinct >= 5 && travel.movingSteps >= 4, `Desktop: ${direction} button movement jumped rather than travelling continuously (${JSON.stringify(travel)})`);
    assert(travel.maxProgressStep > 0 && travel.maxProgressStep < 0.22, `Desktop: ${direction} button movement contains a discontinuous progress jump (${JSON.stringify(travel)})`);
    assert(index === 0 ? travel.monotonicUp : travel.monotonicDown, `Desktop: ${direction} button movement overshot or reversed direction (${JSON.stringify(travel)})`);
    assert(travel.maxAngleStep < 24, `Desktop: ${direction} button movement snaps the climber rotation (${JSON.stringify(travel)})`);
    assert(travel.maxAttachmentError <= 2, `Desktop: ${direction} button movement detached the climber from its SVG route by ${travel.maxAttachmentError} units`);
  });
  assert(motion.now.exists && motion.now.end.activeIndex === 5 && Math.abs(motion.now.end.renderedProgress - 1) < 0.006 && Math.abs(motion.now.end.renderedRoute - 1) < 0.006, `Desktop: the Now button did not reach the endpoint of the button-controlled expedition (${JSON.stringify(motion.now)})`);

  const beforeReleasedWheel = await client.evaluate('scrollY');
  for (let index = 0; index < 3; index += 1) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: wheelPoint.x,
      y: wheelPoint.y,
      deltaX: 0,
      deltaY: 420
    });
    await wait(45);
  }
  await wait(300);
  const releasedWheel = await client.evaluate(`(() => {
    const climber = document.getElementById('expeditionClimber');
    const state = window.CroweExpedition.getState();
    return {
      scrollY,
      maxScroll: Math.max(0, document.documentElement.scrollHeight - innerHeight),
      transform: climber && (climber.style.transform || climber.getAttribute('transform') || getComputedStyle(climber).transform),
      state
    };
  })()`);
  assert(releasedWheel.maxScroll > 100 && releasedWheel.scrollY > beforeReleasedWheel + 40, `Desktop: native downward scrolling did not release after reaching Now (${JSON.stringify({ before: beforeReleasedWheel, after: releasedWheel })})`);
  assert(releasedWheel.state.activeIndex === 5 && Math.abs(releasedWheel.state.renderedProgress - 1) < 0.006 && Math.abs(releasedWheel.state.renderedRouteProgress - 1) < 0.006, `Desktop: released page scrolling moved the climber away from Now (${JSON.stringify(releasedWheel)})`);

  for (let index = 0; index < 2; index += 1) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: wheelPoint.x,
      y: wheelPoint.y,
      deltaX: 0,
      deltaY: -260
    });
    await wait(45);
  }
  await wait(240);
  const releasedReverseWheel = await client.evaluate(`(() => {
    const climber = document.getElementById('expeditionClimber');
    const state = window.CroweExpedition.getState();
    return {
      scrollY,
      transform: climber && (climber.style.transform || climber.getAttribute('transform') || getComputedStyle(climber).transform),
      state
    };
  })()`);
  assert(releasedReverseWheel.scrollY < releasedWheel.scrollY - 20, `Desktop: native reverse page scrolling remains trapped after Now (${JSON.stringify({ before: releasedWheel.scrollY, after: releasedReverseWheel.scrollY })})`);
  assert(releasedReverseWheel.state.activeIndex === 5 && Math.abs(releasedReverseWheel.state.renderedProgress - 1) < 0.006 && Math.abs(releasedReverseWheel.state.renderedRouteProgress - 1) < 0.006, `Desktop: reverse page scrolling moved the button-controlled climber away from Now (${JSON.stringify(releasedReverseWheel)})`);

  let footerReach = null;
  for (let index = 0; index < 18; index += 1) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: wheelPoint.x,
      y: wheelPoint.y,
      deltaX: 0,
      deltaY: 720
    });
    await wait(55);
    footerReach = await client.evaluate(`(() => {
      const footer = document.querySelector('footer.site-footer');
      const rect = footer && footer.getBoundingClientRect();
      const style = footer && getComputedStyle(footer);
      const state = window.CroweExpedition && window.CroweExpedition.getState();
      return {
        exists: Boolean(footer),
        visible: Boolean(rect && style && style.display !== 'none' && style.visibility !== 'hidden' && rect.top < innerHeight && rect.bottom > 0),
        rect: rect ? { top: rect.top, bottom: rect.bottom, height: rect.height } : null,
        scrollY,
        maxScroll: Math.max(0, document.documentElement.scrollHeight - innerHeight),
        activeIndex: state && state.activeIndex,
        renderedProgress: state && state.renderedProgress
      };
    })()`);
    if (footerReach.visible) break;
  }
  assert(footerReach && footerReach.exists && footerReach.visible, `Desktop: the shared .site-footer is not reachable through downward wheel scrolling after Now (${JSON.stringify(footerReach)})`);
  assert(footerReach && footerReach.activeIndex === 5 && Math.abs(footerReach.renderedProgress - 1) < 0.006, `Desktop: reaching the shared footer moved the climber away from Now (${JSON.stringify(footerReach)})`);
}

async function validateThemeToggle(client) {
  const result = await client.evaluate(`(async () => {
    const toggle = document.querySelector('.theme-toggle-btn,[data-theme-toggle]');
    if (!toggle) return { exists: false };
    const before = document.documentElement.getAttribute('data-theme');
    toggle.click();
    await new Promise((resolve) => setTimeout(resolve, 220));
    return { exists: true, before, after: document.documentElement.getAttribute('data-theme') };
  })()`);
  assert(result.exists && result.before && result.after && result.before !== result.after, `Desktop: theme toggle did not switch themes (${JSON.stringify(result)})`);
}

async function validateReducedMotion(client) {
  const result = await client.evaluate(`(async () => {
    ${browserHelpers}
    const climber = document.getElementById('expeditionClimber');
    const animated = Array.from(document.querySelectorAll('#expedition-ascent *')).filter((node) => {
      const style = getComputedStyle(node);
      const durations = style.animationDuration.split(',').map((value) => {
        const amount = Number.parseFloat(value) || 0;
        return value.trim().endsWith('ms') ? amount : amount * 1000;
      });
      return style.animationName !== 'none' && (style.animationIterationCount.split(',').some((value) => value.trim() === 'infinite') || durations.some((duration) => duration > 50));
    });
    const canvas = document.getElementById('atmosphereCanvas');
    const before = climber ? (climber.style.transform || climber.getAttribute('transform') || getComputedStyle(climber).transform) : '';
    const beforeState = window.CroweExpedition && window.CroweExpedition.getState();
    const control = document.querySelector('[data-expedition-nav="semester-8"]');
    if (control) control.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const after = climber ? (climber.style.transform || climber.getAttribute('transform') || getComputedStyle(climber).transform) : '';
    const afterState = window.CroweExpedition && window.CroweExpedition.getState();
    const trigger = triggerFor('semester-8');
    if (trigger) trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 80));
    const popup = popupFor('semester-8');
    const toggle = popup && popup.querySelector('${TOGGLE_SELECTOR}');
    if (toggle) toggle.click();
    await new Promise((resolve) => setTimeout(resolve, 40));
    return {
      media: matchMedia('(prefers-reduced-motion: reduce)').matches,
      before,
      after,
      beforeState,
      afterState,
      climberVisible: Boolean(climber && climber.getBoundingClientRect().width > 0 && climber.getBoundingClientRect().height > 0),
      runningAnimations: animated.filter((node) => getComputedStyle(node).animationPlayState !== 'paused').length,
      canvasHidden: Boolean(canvas && (getComputedStyle(canvas).display === 'none' || Number(getComputedStyle(canvas).opacity) === 0)),
      popupVisible: isOpenPopup(popup),
      manifestCollapsed: Boolean(toggle && toggle.getAttribute('aria-expanded') === 'false')
    };
  })()`);
  assert(result.media, 'Reduced-motion: emulation was not applied');
  assert(result.climberVisible && result.before !== result.after, `Reduced-motion: the stage button did not update the static climber (${JSON.stringify(result)})`);
  assert(result.afterState && result.afterState.activeIndex === 2 && Math.abs(result.afterState.progress - 0.4) < 0.004 && Math.abs(result.afterState.renderedProgress - 0.4) < 0.004, `Reduced-motion: the S8 button did not snap directly to its exact milestone (${JSON.stringify(result)})`);
  assert(!Number.isFinite(result.afterState.routeVelocity) || Math.abs(result.afterState.routeVelocity) < 0.001, `Reduced-motion: the snapped climber retains route velocity (${JSON.stringify(result.afterState)})`);
  assert(result.runningAnimations === 0 && result.canvasHidden, `Reduced-motion: continuous mountain animation remains active (${JSON.stringify(result)})`);
  assert(result.popupVisible && result.manifestCollapsed, `Reduced-motion: semester popup or manifest control is unusable (${JSON.stringify(result)})`);
}

async function runScenario(name, scenario) {
  const client = await createClient(scenario);
  try {
    await client.navigate('#day-1');
    await validateHero(client, name, scenario);
    await validateClimbMantra(client, name, scenario);
    const state = await client.evaluate(stateExpression);
    validateState(state, name);
    await validateSemesterContents(client, name);
    await validateCampHitTargets(client, name);

    if (scenario.mobile) {
      assert(state.controlSizes.every((control) => control.width >= 40 && control.height >= 40), `${name}: a visible expedition control is smaller than a practical touch target (${JSON.stringify(state.controlSizes)})`);
    }

    if (name === 'desktop') {
      // Run the one-way scroll-gate audit before any coverage deliberately visits
      // Now, because reaching that stage permanently releases native page scroll.
      await validateButtonDrivenClimber(client);
      await validateNoAutomaticPopup(client);
      await validatePopupInteraction(client);
      await validateManifestToggle(client);
      await validateThemeToggle(client);
    }

    if (scenario.mobile) await validateTouchPopupInteraction(client, name);

    await validatePopupPlacement(client, name);
    if (scenario.reducedMotion) await validateReducedMotion(client);

    await client.screenshot(`crowe-expedition-${name}.png`);
    const exceptions = unique(client.exceptions);
    const consoleErrors = unique(client.consoleErrors);
    if (exceptions.length) failures.push(`${name}: browser runtime exceptions: ${exceptions.join(' | ')}`);
    if (consoleErrors.length) failures.push(`${name}: browser console errors: ${consoleErrors.join(' | ')}`);
  } finally {
    await client.close();
  }
}

async function main() {
  fs.mkdirSync(screenshotDirectory, { recursive: true });
  validateStaticContract();

  if (['experince.html', 'css/crowe-expedition.css', 'js/crowe-expedition.js'].every((filename) => fs.existsSync(path.join(rootDirectory, filename)))) {
    const requestedScenario = process.env.TAHOE_SCENARIO;
    const selectedScenarios = Object.entries(viewports).filter(([name]) => !requestedScenario || name === requestedScenario);
    assert(selectedScenarios.length > 0, `Unknown TAHOE_SCENARIO ${JSON.stringify(requestedScenario)}`);
    for (const [name, scenario] of selectedScenarios) {
      await runScenario(name, scenario);
    }
  }

  if (failures.length) {
    failures.forEach((failure) => console.error(`FAIL ${failure}`));
    console.error(`\n${failures.length} Crowe Expedition validation failure${failures.length === 1 ? '' : 's'}.`);
    process.exitCode = 1;
    return;
  }

  console.log('PASS six-stage expedition with non-interactive Day 1 trailhead and actual Everest height');
  console.log('PASS exact Semester 7–10 academic cards, expanded manifests, distinct courses, and verified links');
  console.log('PASS asymmetric hero summit, retired hero graphics, responsive bounds, and reduced-motion visibility');
  console.log('PASS full-width 25svh in-between mantra, collision-free controls, three-word animation, and reduced-motion Crowe Horwath state');
  console.log('PASS one embedded tent per semester button, transparent route anchors, activation-only popups, and viewport-safe placement');
  console.log('PASS button-only climber travel, wheel hold before Now, native scroll release to the shared footer, and reduced-motion snapping');
  console.log(`Screenshots: ${Object.keys(viewports).map((name) => `${screenshotDirectory}/crowe-expedition-${name}.png`).join(', ')}`);
  console.log(`Hero screenshots: ${Object.keys(viewports).map((name) => `${screenshotDirectory}/crowe-expedition-hero-${name}.png`).join(', ')}`);
  console.log(`Mantra screenshots: ${Object.keys(viewports).map((name) => `${screenshotDirectory}/crowe-expedition-mantra-${name}.png`).join(', ')}`);
  console.log(`Crowe Horwath mantra screenshots: ${Object.entries(viewports).filter(([, scenario]) => !scenario.reducedMotion).map(([name]) => `${screenshotDirectory}/crowe-expedition-mantra-crowe-${name}.png`).join(', ')}`);
}

const overallTimeout = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Crowe Expedition validation exceeded 180 seconds')), 180000);
  timer.unref();
});

Promise.race([main(), overallTimeout]).catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
