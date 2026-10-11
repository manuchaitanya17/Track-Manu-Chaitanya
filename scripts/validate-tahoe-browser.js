#!/usr/bin/env node

'use strict';

// Dependency-free smoke test for the shared Tahoe interface layer. Start the
// site and Chrome with remote debugging first, then run this script with:
//   CHROME_DEBUG_PORT=9222 TAHOE_BASE_URL=http://127.0.0.1:4173 \
//     node scripts/validate-tahoe-browser.js

const fs = require('fs');

const debugPort = process.env.CHROME_DEBUG_PORT || process.env.TAHOE_CHROME_DEBUG_PORT || '9222';
const baseUrl = (process.env.TAHOE_BASE_URL || process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const browserUrl = `http://127.0.0.1:${debugPort}`;
const screenshotDirectory = process.env.TAHOE_SCREENSHOT_DIR || '/tmp';

const viewports = {
  desktop: { width: 1440, height: 1000, mobile: false },
  tablet: { width: 834, height: 1112, mobile: true },
  mobile: { width: 390, height: 844, mobile: true }
};

// Every breakpoint sees both themes. The extra theory and code-workspace runs
// sample page families whose dense layouts differ substantially from landing
// pages, without turning this into an exhaustive and slow crawl.
const scenarios = [
  { page: 'index.html', device: 'desktop', theme: 'light', screenshot: 'tahoe-desktop-light-home.png' },
  { page: 'experince.html', device: 'desktop', theme: 'dark', screenshot: 'tahoe-desktop-dark-crowe-expedition.png' },
  { page: 'experience-crwi-united-mining-code.html', device: 'desktop', theme: 'light' },
  { page: 'academic.html', device: 'desktop', theme: 'dark', screenshot: 'tahoe-desktop-dark-academic-journey.png' },
  { page: 'academic.html', device: 'tablet', theme: 'light', screenshot: 'tahoe-tablet-light-academic.png' },
  { page: 'tasks.html', device: 'tablet', theme: 'dark', screenshot: 'tahoe-tablet-dark-tasks.png' },
  { page: 'calendar.html', device: 'mobile', theme: 'light', screenshot: 'tahoe-mobile-light-calendar.png' },
  { page: 'trackmanu.html', device: 'mobile', theme: 'dark', screenshot: 'tahoe-mobile-dark-trackmanu.png' },
  { page: 'academic.html', device: 'mobile', theme: 'light', screenshot: 'tahoe-mobile-light-academic-journey.png' },
  { page: 'firstSemester-variables-theory.html', device: 'mobile', theme: 'light' },
  { page: 'index.html', device: 'desktop', theme: 'dark', reducedMotion: true }
];

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function unique(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

async function createTarget() {
  const response = await fetch(`${browserUrl}/json/new?about%3Ablank`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Unable to create Chrome target: ${response.status}`);
  return response.json();
}

async function closeTarget(targetId) {
  try {
    await fetch(`${browserUrl}/json/close/${targetId}`);
  } catch (error) {
    // The browser may have already closed a target after a navigation failure.
  }
}

async function connectTarget(target) {
  if (typeof WebSocket === 'undefined') {
    throw new Error('This validator needs a Node.js release with the global WebSocket API (Node 22+ recommended).');
  }

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Map();
  const exceptions = [];
  const consoleErrors = [];
  let requestId = 0;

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
      const description = details.exception && details.exception.description;
      exceptions.push(description || details.text || 'Uncaught browser exception');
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
    requestId += 1;
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  }

  function once(method, timeout = 7000) {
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
      throw new Error(response.exceptionDetails.text || 'Browser evaluation failed');
    }
    return response.result && response.result.value;
  }

  async function prepare(scenario) {
    const viewport = viewports[scenario.device];
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: viewport.mobile
    });
    await send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: scenario.theme },
        { name: 'prefers-reduced-motion', value: scenario.reducedMotion ? 'reduce' : 'no-preference' }
      ]
    });

    const theme = JSON.stringify(scenario.theme);
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        try {
          const theme = ${theme};
          localStorage.setItem('site-theme', theme);
          localStorage.setItem('site-theme-override', JSON.stringify({
            theme,
            expiresAt: Date.now() + 86400000
          }));
        } catch (error) {}
      })();`
    });
  }

  async function navigate(url) {
    const loaded = once('Page.loadEventFired');
    const result = await send('Page.navigate', { url });
    if (result.errorText) throw new Error(`Navigation failed: ${result.errorText}`);
    await loaded;
  }

  async function screenshot(outputPath) {
    const result = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false
    });
    fs.writeFileSync(outputPath, Buffer.from(result.data, 'base64'));
  }

  return { socket, prepare, navigate, evaluate, screenshot, exceptions, consoleErrors };
}

async function waitForTahoe(client, timeout = 6500) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    const ready = await client.evaluate(`(() => Boolean(
      document.readyState === 'complete' &&
      document.body &&
      document.documentElement.classList.contains('tahoe-ui') &&
      document.querySelector('link[data-tahoe-styles]') &&
      !document.body.classList.contains('is-page-loading') &&
      document.body.getAttribute('aria-busy') !== 'true'
    ))()`);
    if (ready) return true;
    await wait(100);
  }
  return false;
}

const browserStateExpression = `(() => {
  function resolveColor(value) {
    const probe = document.createElement('span');
    probe.style.color = value;
    document.body.appendChild(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    const channels = resolved.match(/[\\d.]+/g);
    if (!channels || channels.length < 3) return null;
    return {
      r: Number(channels[0]),
      g: Number(channels[1]),
      b: Number(channels[2]),
      a: channels.length > 3 ? Number(channels[3]) : 1
    };
  }

  function luminance(color) {
    const channels = [color.r, color.g, color.b].map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.04045
        ? normalized / 12.92
        : Math.pow((normalized + 0.055) / 1.055, 2.4);
    });
    return (0.2126 * channels[0]) + (0.7152 * channels[1]) + (0.0722 * channels[2]);
  }

  function contrast(foreground, background) {
    if (!foreground || !background) return null;
    const foregroundLuminance = luminance(foreground);
    const backgroundLuminance = luminance(background);
    const lighter = Math.max(foregroundLuminance, backgroundLuminance);
    const darker = Math.min(foregroundLuminance, backgroundLuminance);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function maximumCssTime(value) {
    return Math.max.apply(null, value.split(',').map((part) => {
      const trimmed = part.trim();
      const amount = Number.parseFloat(trimmed) || 0;
      return trimmed.endsWith('ms') ? amount : amount * 1000;
    }));
  }

  const root = document.documentElement;
  const rootStyle = getComputedStyle(root);
  const bodyStyle = getComputedStyle(document.body);
  const nav = document.querySelector('#pb-navbar');
  const main = document.querySelector('main');
  const skipLink = document.querySelector('.tahoe-skip-link');
  const skipTarget = skipLink ? document.querySelector(skipLink.getAttribute('href')) : null;
  const toggle = document.querySelector('.theme-toggle-btn');
  const tahoeLink = Array.from(document.querySelectorAll('link[rel~="stylesheet"]')).find((link) =>
    link.hasAttribute('data-tahoe-styles') || /\\/css\\/tahoe-system\\.css(?:[?#]|$)/.test(link.href)
  );
  const textColorValue = rootStyle.getPropertyValue('--tahoe-text').trim();
  const canvasColorValue = rootStyle.getPropertyValue('--tahoe-canvas').trim();
  const textColor = resolveColor(textColorValue);
  const canvasColor = resolveColor(canvasColorValue);
  const motionSamples = Array.from(document.querySelectorAll([
    '.theme-toggle-btn', '.navbar-toggler', '.tahoe-surface', '.hs-reveal',
    '.reveal', '.reveal-up', '.will-reveal', '.home-reveal',
    '.single-portfolio', '.tahoe-ambient i'
  ].join(',')));
  motionSamples.push(document.body);
  const motionStyles = motionSamples.map((node) => getComputedStyle(node));
  const viewTransitionAnimations = [
    getComputedStyle(root, '::view-transition-old(root)').animationName,
    getComputedStyle(root, '::view-transition-new(root)').animationName
  ];
  const viewportWidth = document.documentElement.clientWidth;
  const overflowingElements = Array.from(document.body.querySelectorAll('*')).map((node) => {
    const rect = node.getBoundingClientRect();
    return { node, rect };
  }).filter(({ node, rect }) => {
    const style = getComputedStyle(node);
    if (style.position === 'fixed' || style.display === 'none' || style.visibility === 'hidden') return false;
    return rect.right > viewportWidth + 2 || rect.left < -2;
  }).slice(0, 6).map(({ node, rect }) => ({
    selector: node.id
      ? '#' + node.id
      : node.tagName.toLowerCase() + (typeof node.className === 'string' && node.className.trim()
        ? '.' + node.className.trim().split(/\\s+/).slice(0, 3).join('.')
        : ''),
    left: Math.round(rect.left),
    right: Math.round(rect.right),
    width: Math.round(rect.width)
  }));
  let override = null;
  try { override = JSON.parse(localStorage.getItem('site-theme-override')); } catch (error) {}

  return {
    title: document.title,
    readyState: document.readyState,
    theme: root.getAttribute('data-theme'),
    themeOverride: override && override.theme,
    themeOverrideActive: Boolean(override && override.expiresAt > Date.now()),
    tahoeUi: root.classList.contains('tahoe-ui'),
    tahoeReady: document.body.classList.contains('tahoe-ready'),
    stylesheetPresent: Boolean(tahoeLink),
    stylesheetLoaded: Boolean(tahoeLink && tahoeLink.sheet),
    mainLandmarks: document.querySelectorAll('main').length,
    mainHasId: Boolean(main && main.id),
    navPresent: Boolean(nav),
    navLabel: nav && (nav.getAttribute('aria-label') || nav.getAttribute('aria-labelledby')),
    navLabels: nav ? Array.from(nav.querySelectorAll('.navbar-nav .nav-link'), (link) => link.textContent.trim()) : [],
    navHrefs: nav ? Array.from(nav.querySelectorAll('.navbar-nav .nav-link'), (link) => link.getAttribute('href')) : [],
    skipLinkPresent: Boolean(skipLink),
    skipLinkText: skipLink && skipLink.textContent.trim(),
    skipTargetPresent: Boolean(skipTarget),
    themeTogglePresent: Boolean(toggle),
    themeToggleLabel: toggle && (toggle.getAttribute('aria-label') || toggle.textContent.trim()),
    themeToggleIsButton: Boolean(toggle && toggle.tagName === 'BUTTON'),
    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth,
    overflowingElements,
    internalScrollRegions: Array.from(document.querySelectorAll('*')).filter((node) => {
      const style = getComputedStyle(node);
      return /(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 2;
    }).length,
    bodyColor: bodyStyle.color,
    bodyOpacity: Number.parseFloat(bodyStyle.opacity),
    canvasColor: canvasColorValue,
    textColor: textColorValue,
    textCanvasContrast: contrast(textColor, canvasColor),
    colorScheme: rootStyle.colorScheme,
    tahoeSurfaces: document.querySelectorAll('.tahoe-surface').length,
    reducedMotionMatches: matchMedia('(prefers-reduced-motion: reduce)').matches,
    sampledAnimationMs: Math.max.apply(null, motionStyles.map((style) => maximumCssTime(style.animationDuration))),
    sampledTransitionMs: Math.max.apply(null, motionStyles.map((style) => maximumCssTime(style.transitionDuration))),
    viewTransitionMotion: viewTransitionAnimations.some((name) => name && name !== 'none'),
    sampledScrollBehavior: rootStyle.scrollBehavior
  };
})()`;

function inspectState(state, scenario, tahoeBecameReady) {
  const failures = [];
  if (!state || state.readyState !== 'complete') failures.push('page did not finish rendering');
  if (!tahoeBecameReady || !state.tahoeUi || !state.tahoeReady) failures.push('Tahoe interface did not initialize');
  if (!state.stylesheetPresent || !state.stylesheetLoaded) failures.push('Tahoe stylesheet is missing or not loaded');
  if (state.mainLandmarks !== 1 || !state.mainHasId) failures.push(`expected one identified main landmark, found ${state.mainLandmarks}`);
  if (!state.navPresent || !state.navLabel) failures.push('primary navigation or its accessible label is missing');
  const expectedNavLabels = scenario.page === 'index.html'
    ? ['Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Epics', 'Track', 'Calendar']
    : ['Back', 'Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Epics', 'Track', 'Calendar'];
  const expectedNavHrefs = ['index.html#section-home', 'academic.html', 'experince.html', 'tasks.html', 'epics.html', 'trackmanu.html#overview', 'calendar.html'];
  const actualNavHrefs = scenario.page === 'index.html' ? state.navHrefs : state.navHrefs.slice(1);
  if (JSON.stringify(state.navLabels) !== JSON.stringify(expectedNavLabels)) failures.push(`navigation labels are incorrect (${state.navLabels.join(', ')})`);
  if (JSON.stringify(actualNavHrefs) !== JSON.stringify(expectedNavHrefs)) failures.push(`navigation routes are incorrect (${state.navHrefs.join(', ')})`);
  if (!state.skipLinkPresent || !state.skipLinkText || !state.skipTargetPresent) failures.push('working skip link is missing');
  if (!state.themeTogglePresent || !state.themeToggleIsButton || !state.themeToggleLabel) failures.push('accessible theme toggle is missing');
  if (state.theme !== scenario.theme || state.themeOverride !== scenario.theme || !state.themeOverrideActive) {
    failures.push(`theme override mismatch (expected ${scenario.theme}, applied ${state.theme || 'none'})`);
  }
  if (state.horizontalOverflow) {
    const culprits = state.overflowingElements.length
      ? `; candidates: ${state.overflowingElements.map((item) => `${item.selector}[${item.left}..${item.right}]`).join(', ')}`
      : '';
    failures.push(`horizontal document overflow (${state.documentWidth}px > ${state.viewportWidth}px${culprits})`);
  }
  if (!Number.isFinite(state.textCanvasContrast) || state.textCanvasContrast < 4.5 || state.bodyOpacity < 0.95) {
    const ratio = Number.isFinite(state.textCanvasContrast) ? state.textCanvasContrast.toFixed(2) : 'unavailable';
    failures.push(`contrast-friendly base state missing (text/canvas ${ratio}:1)`);
  }
  if (!state.textColor || !state.canvasColor || !state.bodyColor) failures.push('computed Tahoe color tokens are missing');
  if (scenario.reducedMotion) {
    if (!state.reducedMotionMatches) failures.push('reduced-motion emulation did not apply');
    if (state.sampledAnimationMs > 1 || state.sampledTransitionMs > 1 || state.viewTransitionMotion) {
      failures.push(`motion was not reduced (${state.sampledAnimationMs}ms animation, ${state.sampledTransitionMs}ms transition, view transition ${state.viewTransitionMotion ? 'on' : 'off'})`);
    }
  }
  return failures;
}

async function validateScenario(scenario) {
  const target = await createTarget();
  const client = await connectTarget(target);
  const screenshotPath = scenario.screenshot ? `${screenshotDirectory}/${scenario.screenshot}` : null;
  try {
    await client.prepare(scenario);
    await client.navigate(`${baseUrl}/${scenario.page}`);
    const tahoeBecameReady = await waitForTahoe(client);
    await wait(scenario.reducedMotion ? 100 : 520);
    const state = await client.evaluate(browserStateExpression);
    if (screenshotPath) await client.screenshot(screenshotPath);

    const failures = inspectState(state, scenario, tahoeBecameReady);
    const exceptions = unique(client.exceptions);
    const consoleErrors = unique(client.consoleErrors);
    if (exceptions.length) failures.push(`runtime exceptions: ${exceptions.join(' | ')}`);
    if (consoleErrors.length) failures.push(`console errors: ${consoleErrors.join(' | ')}`);
    return { scenario, screenshotPath, state, failures };
  } catch (error) {
    return { scenario, screenshotPath, state: null, failures: [error.stack || error.message] };
  } finally {
    client.socket.close();
    await closeTarget(target.id);
  }
}

function printReports(reports) {
  let failureCount = 0;
  const screenshots = [];
  reports.forEach((report) => {
    const { scenario, state, failures, screenshotPath } = report;
    const label = `${scenario.device}/${scenario.theme}${scenario.reducedMotion ? '/reduced-motion' : ''} ${scenario.page}`;
    if (screenshotPath) screenshots.push(screenshotPath);
    if (failures.length) {
      failureCount += 1;
      console.log(`FAIL ${label}: ${failures.join('; ')}`);
      if (state) console.log(`  state=${JSON.stringify(state)}`);
      return;
    }
    console.log(
      `PASS ${label} (contrast=${state.textCanvasContrast.toFixed(2)}:1, surfaces=${state.tahoeSurfaces}, internal-scroll=${state.internalScrollRegions})`
    );
  });

  console.log(`Screenshots: ${screenshots.join(', ')}`);
  console.log(`${reports.length - failureCount}/${reports.length} Tahoe browser scenarios passed.`);
  if (failureCount) process.exitCode = 1;
}

async function main() {
  fs.mkdirSync(screenshotDirectory, { recursive: true });
  const reports = [];
  for (const scenario of scenarios) reports.push(await validateScenario(scenario));
  printReports(reports);
}

const overallTimeout = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Tahoe browser validation exceeded 85 seconds')), 85000);
  timer.unref();
});

Promise.race([main(), overallTimeout]).catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
