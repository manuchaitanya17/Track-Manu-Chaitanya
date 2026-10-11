#!/usr/bin/env node

'use strict';

// Dependency-free contract and browser validation for trackmanu.html.
//
// Static checks always run. For the optional browser checks, serve the site
// and start Chrome with remote debugging, for example:
//   python3 -m http.server 4173
//   /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
//     --headless=new --remote-debugging-port=9222 \
//     --user-data-dir=/tmp/trackmanu-validator-chrome
//   CHROME_DEBUG_PORT=9222 TAHOE_BASE_URL=http://127.0.0.1:4173 \
//     node scripts/validate-trackmanu.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDirectory = path.resolve(__dirname, '..');
const trackVideoDirectory = path.join(rootDirectory, 'videos', 'track');
const trackVideoSources = fs.existsSync(trackVideoDirectory)
  ? fs.readdirSync(trackVideoDirectory)
    .filter((filename) => filename.toLowerCase().endsWith('.mp4'))
    .map((filename) => `videos/track/${filename}`)
    .sort()
  : [];
const debugPort = process.env.CHROME_DEBUG_PORT || process.env.TAHOE_CHROME_DEBUG_PORT || '9222';
const baseUrl = (process.env.TRACKMANU_BASE_URL || process.env.TAHOE_BASE_URL || process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const browserUrl = `http://127.0.0.1:${debugPort}`;
const failures = [];

const storageKeys = [
  'dailyWorkRatings.v1',
  'dailyWorkRatings.draft.v1',
  'smokingRecord.v1',
  'intensityFitness.v1',
  'identity-month-end-records-v1'
];

const trackerContracts = [
  {
    id: 'my-day',
    checkpoint: 'My Day',
    form: 'dailyRatingsForm'
  },
  {
    id: 'smoking',
    checkpoint: 'Smoking Record',
    form: 'tmSmokeForm'
  },
  {
    id: 'fitness',
    checkpoint: 'Fitness Record',
    form: 'tmFitnessForm'
  },
  {
    id: 'saving',
    checkpoint: 'Saving Record',
    form: 'tmSavingForm'
  }
];

const viewports = {
  desktop: { width: 1440, height: 1000, mobile: false },
  tablet: { width: 834, height: 1112, mobile: true },
  mobile: { width: 390, height: 844, mobile: true },
  compact: { width: 320, height: 800, mobile: true }
};

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function read(relativePath) {
  return fs.readFileSync(path.join(rootDirectory, relativePath), 'utf8');
}

function count(source, pattern) {
  return (source.match(pattern) || []).length;
}

function validateJavaScriptSyntax(filename) {
  try {
    new vm.Script(read(filename), { filename });
  } catch (error) {
    assert(false, `${filename} has invalid JavaScript syntax: ${error.message}`);
  }
}

function validateStaticContract() {
  const requiredFiles = [
    'trackmanu.html',
    'css/trackmanu.css',
    'js/trackmanu.js',
    'js/trackmanu-data.js',
    'js/ratings.js',
    'js/record-date-picker.js',
    'js/back-nav.js',
    'js/theme-init.js',
    'js/theme-toggle.js'
  ];

  requiredFiles.forEach((filename) => {
    assert(fs.existsSync(path.join(rootDirectory, filename)), `${filename} is missing`);
  });
  if (requiredFiles.some((filename) => !fs.existsSync(path.join(rootDirectory, filename)))) return;

  const html = read('trackmanu.html');
  const styles = read('css/trackmanu.css');
  const script = read('js/trackmanu.js');
  const dataScript = read('js/trackmanu-data.js');
  const navScript = read('js/back-nav.js');
  const source = `${html}\n${styles}\n${script}\n${dataScript}`;
  const navMarkup = (html.match(/<nav\b[^>]*id=["']pb-navbar["'][\s\S]*?<\/nav>/i) || [''])[0];
  const navLinks = Array.from(navMarkup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi))
    .filter((match) => /\bnav-link\b/i.test(match[1]))
    .map((match) => ({
      href: ((match[1].match(/\bhref=["']([^"']+)["']/i) || [])[1] || ''),
      label: match[2].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
    }));

  ['js/trackmanu.js', 'js/trackmanu-data.js', 'js/ratings.js', 'js/record-date-picker.js'].forEach(validateJavaScriptSyntax);

  assert(/<body\b[^>]*class=["'][^"']*trackmanu-page/.test(html), 'trackmanu.html is missing its scoped .trackmanu-page body class');
  assert(count(html, /<main\b/gi) === 1 && /<main\b[^>]*id=["']main-content["']/.test(html), 'The dashboard must have one #main-content landmark');
  assert(count(html, /<h1\b/gi) === 1 && /Race\s+Against[\s\S]{0,80}Yesterday/i.test(html), 'The dashboard must have one “Race Against Yesterday” h1');
  assert(/href=["']#main-content["']/.test(html), 'The dashboard is missing a skip link to #main-content');
  assert(/Rate the\s*<strong>Work Behind Today\.<\/strong>/.test(html), 'The My Day heading is not capitalized as “Rate the Work Behind Today.”');
  [
    'Ratings by Date',
    'Daily Counts',
    'Daily Logs',
    'Month-End Records',
    'See Today&rsquo;s Race'
  ].forEach((label) => assert(html.includes(label), `The capitalized interface label “${label}” is missing`));
  assert(count(html, /class=["'][^"']*tm-rating-card(?:\s|["'])/gi) === 4, 'The My Day section must contain four rating cards');
  assert(count(html, /class=["'][^"']*tm-rating-card-head(?:\s|["'])/gi) === 4 && count(html, />1-5 Scale</g) === 4, 'Each rating card must show its number and 1-5 Scale label');
  ['Consistency', 'Discipline', 'Determination', 'Interest'].forEach((label) => {
    assert(new RegExp(`<h4>${label}<\\/h4>`).test(html), `The ${label} rating-card heading is missing`);
  });
  assert(/\.tm-hero-actions\s+\.btn\s*\{[\s\S]*?align-items\s*:\s*center[\s\S]*?justify-content\s*:\s*center/i.test(styles), 'The hero action text is not explicitly centered');
  assert(/\.tm-history-panel\s*>\s*\.table-responsive\s*\{[\s\S]*?overflow-x\s*:\s*auto[\s\S]*?border-radius\s*:\s*20px/i.test(styles), 'History tables are missing their rounded, clipped surface');
  assert(/#section-ratings-history\s*>\s*\.ratings-history-summary\.tm-history-head[\s\S]*?background-image\s*:\s*none\s*!important/i.test(styles), 'The inherited blue My Day history header background was not removed');
  assert(/\.tm-rating-card\s*\{[\s\S]*?min-height\s*:\s*280px[\s\S]*?border-radius\s*:\s*36px/i.test(styles), 'The rating cards do not match the spacious rounded reference');
  assert(/\.rating-scale\s*\{[\s\S]*?grid-template-columns\s*:\s*repeat\(5/i.test(styles) && /\.rating-label\s*\{[\s\S]*?min-height\s*:\s*68px[\s\S]*?border-radius\s*:\s*22px/i.test(styles), 'The five point controls do not match the rounded button reference');
  assert(!/type=["']month["']/i.test(html) && /data-saving-month-picker/.test(html) && /data-saving-month-grid/.test(html), 'Saving must use the custom month picker instead of the native browser month popup');
  assert(/function\s+initSavingMonthPicker\s*\(/.test(script), 'The custom saving month picker is not initialized');
  assert(/body\.trackmanu-page\s+\.tm-money-input\s+input\.form-control\s*\{[\s\S]*?border\s*:\s*0\s*!important[\s\S]*?border-radius\s*:\s*0\s*!important[\s\S]*?background\s*:\s*transparent\s*!important/i.test(styles), 'Saving amount inputs still render a second inset control');
  assert(/\.tm-money-input\s+input\[type=["']number["']\]::\-webkit-inner-spin-button/i.test(styles), 'Saving amount controls do not suppress native number spinners');

  const ids = Array.from(html.matchAll(/\bid=["']([^"']+)["']/gi), (match) => match[1]);
  const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert(duplicateIds.length === 0, `trackmanu.html contains duplicate ids: ${Array.from(new Set(duplicateIds)).join(', ')}`);

  ['overview', 'my-day', 'smoking', 'fitness', 'saving'].forEach((id) => {
    assert(new RegExp(`id=["']${id}["']`).test(html), `The dashboard is missing #${id}`);
  });

  trackerContracts.forEach((tracker) => {
    assert(new RegExp(`id=["']${tracker.form}["']`).test(html), `${tracker.checkpoint} is missing its complete #${tracker.form} form`);
  });
  assert(!/(?:index\.html#section-ratings|intent\.html|intensity\.html|identity\.html)/i.test(html), 'Track Manu still links to a removed home tracker section or legacy tracker page');
  assert(!/data-checkpoint=|tm-checkpoint|tm-track-nav|id=["']history["']|tmHistoryList|tmHistoryFilter/.test(html), 'Removed checkpoint, sticky navigation, or unified-history UI returned');

  const heroMarkupMatch = html.match(/<header\b[^>]*id=["']tmHero["'][^>]*>[\s\S]*?<\/header>/i);
  const heroMarkup = heroMarkupMatch ? heroMarkupMatch[0] : '';
  const videoTags = Array.from(heroMarkup.matchAll(/<video\b[^>]*data-track-background-video[^>]*>/gi), (match) => match[0]);
  const videoTag = videoTags[0] || '';
  assert(videoTags.length === 1, `The hero must contain exactly one background video, found ${videoTags.length}`);
  [
    [/\bmuted(?:\s|=|>)/i, 'muted'],
    [/\bloop(?:\s|=|>)/i, 'loop'],
    [/\bplaysinline(?:\s|=|>)/i, 'playsinline'],
    [/\bpreload=["']none["']/i, 'preload="none"'],
    [/\baria-hidden=["']true["']/i, 'aria-hidden="true"'],
    [/\btabindex=["']-1["']/i, 'tabindex="-1"']
  ].forEach(([pattern, label]) => assert(pattern.test(videoTag), `The background video is missing ${label}`));
  assert(/\bposter=["'][^"']+["']/i.test(videoTag), 'The background video is missing its static poster fallback');

  const videoStyleMatch = styles.match(/\.tm-hero-background-video\s*\{([\s\S]*?)\}/i);
  const videoStyle = videoStyleMatch ? videoStyleMatch[1] : '';
  [
    [/position\s*:\s*absolute/i, 'absolute positioning'],
    [/inset\s*:\s*0/i, 'edge-to-edge inset'],
    [/width\s*:\s*100%/i, 'full width'],
    [/height\s*:\s*100%/i, 'full height'],
    [/object-fit\s*:\s*cover/i, 'object-fit: cover'],
    [/pointer-events\s*:\s*none/i, 'disabled pointer events']
  ].forEach(([pattern, label]) => assert(pattern.test(videoStyle), `The hero background video is missing ${label}`));
  assert(/\.tm-hero-background-video\.is-active\s*\{[\s\S]*?opacity\s*:\s*1[\s\S]*?visibility\s*:\s*visible/i.test(styles), 'The video has no home-style active reveal state');
  assert(/\.tm-hero\s*\{[\s\S]*?isolation\s*:\s*isolate[\s\S]*?overflow\s*:\s*hidden/i.test(styles), 'The hero is missing its isolated, clipped video layer');
  assert(/\.tm-hero::before[\s\S]*?background\s*:/i.test(styles), 'The hero is missing its text-legibility overlay');

  assert(trackVideoSources.length > 0, 'videos/track contains no MP4 background videos');
  const listedTrackVideos = Array.from(script.matchAll(/["'](videos\/track\/[^"']+\.mp4)["']/gi), (match) => match[1]).sort();
  assert(JSON.stringify(listedTrackVideos) === JSON.stringify(trackVideoSources), `The Track Manu video pool does not match videos/track (${listedTrackVideos.length}/${trackVideoSources.length})`);
  assert(/querySelector\(["']\[data-track-background-video\]["']\)/.test(script), 'The video controller does not target the Track Manu background video');
  assert(/\.play\s*\(\s*\)/.test(script) && /\.pause\s*\(\s*\)/.test(script), 'The video controller does not safely play and pause the background video');
  assert(/prefers-reduced-motion:\s*reduce/.test(script), 'The video controller does not respect reduced-motion preferences');
  assert(/visibilitychange/.test(script) && /document\.hidden/.test(script), 'The video controller does not pause while the browser tab is hidden');
  assert(/addEventListener\(["']canplay["']/.test(script) && /addEventListener\(["']error["']/.test(script), 'The video controller is missing load/error handling');
  assert(!/(?:tmStadium|tmRunner|tmScoreboard|tmRaceToggle|tmCountdown|tmAchievement|tmCrowdCanvas|tmParticleCanvas|RACE_DURATIONS|__tmRaceTest)/.test(source), 'The removed generated stadium/race implementation is still present');
  assert(!/scroll-snap-type\s*:\s*[^;]*(?:mandatory|proximity)/i.test(styles), 'The dashboard must not hijack native scrolling with mandatory/proximity scroll snapping');
  assert(!/addEventListener\(["'](?:wheel|scroll)["'][\s\S]{0,250}preventDefault/i.test(script), 'The dashboard must not prevent native wheel or scroll input');

  assert(/function\s+getRaceModel\s*\(/.test(script), 'The normalized race progress model is missing');
  assert(/pieces\s*=\s*\{[\s\S]{0,700}["']my-day["'][\s\S]{0,700}smoking[\s\S]{0,700}fitness[\s\S]{0,700}saving/.test(script), 'The race model does not derive all four tracker checkpoints');
  assert(/savingActual\s*\/\s*savingTarget/.test(script), 'Saving progress is not based on its real existing allocation target');
  assert(/complete\s*=\s*pieces\[["']my-day["']\]\s*===\s*1[\s\S]{0,260}pieces\.smoking\s*===\s*1[\s\S]{0,260}pieces\.fitness\s*===\s*1[\s\S]{0,260}pieces\.saving\s*===\s*1/.test(script), 'The overview no longer derives completion from all four valid tracker inputs');
  assert(!/ranked\s+(?:#?1|first)|against\s+other\s+people/i.test(source), 'The page makes an unsupported competitive ranking claim');

  [
    'ratingsDate', 'rating_consistency', 'rating_discipline', 'rating_determination', 'rating_interest',
    'tmSmokeDate', 'tm_smoke_count',
    'tmFitnessDate', 'tmCardioHours', 'tmWeightHours', 'tm_diet_status', 'tmWaterLiters',
    'tmSavingMonth', 'tmSavingB1', 'tmSavingB2', 'tmSavingH', 'tmSavingPM', 'tmSavingS', 'tmSavingNote'
  ].forEach((field) => assert(source.includes(field), `The consolidated forms are missing the existing ${field} field`));
  assert(!/\b(?:steps|calories|distance)\b/i.test(html), 'The dashboard exposes unsupported fitness fields (steps, calories, or distance)');

  [
    'ratingsTableBody', 'tmSmokeTableBody', 'tmFitnessTableBody', 'tmSavingHistoryList'
  ].forEach((id) => assert(new RegExp(`id=["']${id}["']`).test(html), `History support is missing #${id}`));
  assert(!/function\s+unifiedEvents\s*\(|unifiedLimit|tmHistoryLoadMore/.test(script), 'Removed unified-history rendering logic returned');
  assert(!/localStorage/.test(script), 'js/trackmanu.js must use the shared data adapter instead of creating presentation-owned storage');

  storageKeys.forEach((key) => assert(dataScript.includes(`"${key}"`) || dataScript.includes(`'${key}'`), `The shared adapter is missing the existing ${key} key`));
  assert(/Object\.defineProperty\(window,\s*["']TrackManuData["']/.test(dataScript), 'The shared window.TrackManuData adapter is not exposed');
  assert(/window\.dispatchEvent\(new CustomEvent\(["']trackmanu:datachange["']/.test(dataScript), 'The shared adapter does not notify every dashboard instance after a write');
  assert(/RATING_RANGES/.test(dataScript) && /SMOKING_RANGES/.test(dataScript) && /FITNESS_RANGES/.test(dataScript), 'The existing tracker seed history is not centralized');
  assert(/amount:\s*34832/.test(dataScript), 'The real Rs. 34,832 saving allocation is missing from the source of truth');
  assert(/"Rs\. "\s*\+/.test(dataScript), 'The existing Rs. currency formatter was not preserved');
  assert(!/(?:trackmanu|trackingHistory|unifiedHistory)[\w.-]*\.v\d+/i.test(`${script}\n${dataScript}`), 'A duplicate dashboard or unified-history storage key was introduced');

  const dataScriptIndex = html.indexOf('js/trackmanu-data.js');
  const ratingsScriptIndex = html.indexOf('js/ratings.js');
  const pageScriptIndex = html.indexOf('js/trackmanu.js');
  assert(dataScriptIndex >= 0 && dataScriptIndex < ratingsScriptIndex && ratingsScriptIndex < pageScriptIndex, 'Shared tracker data, My Day, and dashboard scripts are loaded in the wrong order');

  assert(/id=["']pb-navbar["']/.test(html), 'The shared #pb-navbar navigation is missing');
  assert(/label:\s*["']Track["']/.test(navScript) && /trackmanu\.html#overview/.test(navScript), 'Shared navigation does not link to Track');
  assert(JSON.stringify(navLinks.map((link) => link.label)) === JSON.stringify(['Back', 'Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Track', 'Calendar']), `The static navigation labels are incorrect (${navLinks.map((link) => link.label).join(', ')})`);
  assert(JSON.stringify(navLinks.slice(1).map((link) => link.href)) === JSON.stringify(['index.html#section-home', 'academic.html', 'experince.html', 'tasks.html', 'trackmanu.html#overview', 'calendar.html']), `The static navigation routes are incorrect (${navLinks.map((link) => link.href).join(', ')})`);
  ['index.html', 'academic.html', 'experince.html', 'tasks.html', 'trackmanu.html', 'calendar.html'].forEach((href) => {
    assert(html.includes(`href="${href}`) || html.includes(`href='${href}`), `The static navigation is missing ${href}`);
  });
  assert(/js\/theme-init\.js/.test(html) && /js\/theme-toggle\.js/.test(html), 'The shared theme initialization/toggle is not wired into trackmanu.html');
  assert(/class=["'][^"']*site-footer/.test(html), 'The shared site footer is missing');
  assert(count(html, /class=["'][^"']*row\s+mb-5/gi) >= 2, 'The footer does not preserve the shared two-row layout');
  [
    ['Facebook', 'https://www.facebook.com/m14chaitanya', 'icon-facebook2'],
    ['Twitter', '#', 'icon-twitter'],
    ['Instagram', 'https://www.instagram.com/m17chaitanya/', 'icon-instagram2'],
    ['LinkedIn', 'https://www.linkedin.com/in/manuchaitanya/', 'icon-linkedin2']
  ].forEach(([label, href, icon]) => {
    assert(html.includes(`href="${href}"`) && html.includes(`class="${icon}"`), `The footer is missing its ${label} link`);
  });

  assert(/:focus-visible/.test(styles), 'The dashboard stylesheet has no visible focus treatment');
  assert(/@media\s*\(max-width:\s*1199\.98px\)/.test(styles), 'The desktop/tablet transition is missing');
  assert(/@media\s*\(max-width:\s*991\.98px\)/.test(styles), 'The tablet layout is missing');
  assert(/@media\s*\(max-width:\s*767\.98px\)/.test(styles), 'The mobile layout is missing');
  assert(/@media\s*\(max-width:\s*479\.98px\)/.test(styles), 'The compact-mobile layout is missing');
  assert(/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(styles), 'The dashboard stylesheet has no reduced-motion mode');
  assert(/prefers-reduced-motion:\s*reduce[\s\S]{0,1600}\.tm-hero-background-video\s*\{[\s\S]{0,200}display:\s*none/.test(styles), 'Reduced motion does not disable the background video');
}

let commandId = 0;

async function chromeAvailable() {
  if (typeof WebSocket === 'undefined') return { available: false, reason: 'this Node.js release has no global WebSocket implementation' };
  try {
    const response = await fetch(`${browserUrl}/json/version`, { signal: AbortSignal.timeout(1400) });
    if (!response.ok) return { available: false, reason: `Chrome returned HTTP ${response.status}` };
    return { available: true };
  } catch (error) {
    return { available: false, reason: `no Chrome debugging endpoint at ${browserUrl}` };
  }
}

async function createTarget() {
  const response = await fetch(`${browserUrl}/json/new?about%3Ablank`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Unable to create Chrome target: HTTP ${response.status}`);
  return response.json();
}

async function closeTarget(targetId) {
  try {
    await fetch(`${browserUrl}/json/close/${targetId}`);
  } catch (error) {
    // Chrome may already have disposed the target.
  }
}

async function createClient(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Map();
  const exceptions = [];
  const consoleErrors = [];
  const resourceErrors = [];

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
    if (message.method === 'Network.responseReceived') {
      const response = message.params.response || {};
      if (response.url && response.url.startsWith(baseUrl) && Number(response.status) >= 400) {
        resourceErrors.push(`${response.status} ${response.url}`);
      }
    }
    if (message.method === 'Network.loadingFailed') {
      const failure = message.params || {};
      if (!failure.canceled && failure.type !== 'Font') resourceErrors.push(failure.errorText || 'Resource failed to load');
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
      const handlers = listeners.get(method) || [];
      const handler = (params) => {
        clearTimeout(timer);
        resolve(params);
      };
      const timer = setTimeout(() => {
        const index = handlers.indexOf(handler);
        if (index >= 0) handlers.splice(index, 1);
        reject(new Error(`Timed out waiting for ${method}`));
      }, timeout);
      handlers.push(handler);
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
      throw new Error((response.exceptionDetails.exception && response.exceptionDetails.exception.description) || response.exceptionDetails.text || 'Browser evaluation failed');
    }
    return response.result && response.result.value;
  }

  async function navigate(url) {
    const loaded = once('Page.loadEventFired');
    const result = await send('Page.navigate', { url });
    if (result.errorText) throw new Error(`Navigation failed: ${result.errorText}`);
    await loaded;
  }

  async function setViewport(viewport, reducedMotion = false) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: viewport.mobile
    });
    await send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: 'dark' },
        { name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }
      ]
    });
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.setWebLifecycleState', { state: 'active' });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try {
      localStorage.setItem('site-theme', 'dark');
      localStorage.setItem('site-theme-override', JSON.stringify({ theme: 'dark', expiresAt: Date.now() + 3600000 }));
    } catch (error) {}`
  });

  return { socket, send, evaluate, navigate, setViewport, exceptions, consoleErrors, resourceErrors };
}

async function waitForDashboard(client, timeout = 9000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ready = await client.evaluate(`(() => Boolean(
      document.readyState === 'complete' &&
      document.body &&
      document.body.dataset.trackmanuReady === 'true' &&
      window.TrackManuData &&
      document.querySelector('#tmHero') &&
      document.querySelector('[data-track-background-video]')
    ))()`);
    if (ready) return true;
    await wait(100);
  }
  return false;
}

async function reloadDashboard(client) {
  await client.navigate(`${baseUrl}/trackmanu.html`);
  assert(await waitForDashboard(client, 9000), 'Browser: trackmanu.html did not finish initializing');
  await wait(120);
}

async function validateInitialBrowserState(client) {
  const state = await client.evaluate(`(() => {
    const visible = (node) => Boolean(node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
    const normalize = (value) => String(value || '').replace(/\\s+/g, ' ').trim();
    const rect = (node) => {
      if (!node) return null;
      const value = node.getBoundingClientRect();
      return { left: value.left, right: value.right, top: value.top, bottom: value.bottom, width: value.width, height: value.height };
    };
    const hero = document.getElementById('tmHero');
    const videos = Array.from(document.querySelectorAll('[data-track-background-video]'));
    const video = videos[0] || null;
    const videoStyle = video ? getComputedStyle(video) : null;
    const heroAction = document.querySelector('.tm-hero-actions .btn');
    const heroActionStyle = heroAction ? getComputedStyle(heroAction) : null;
    const historyPanels = Array.from(document.querySelectorAll('.tm-history-panel'), (node) => {
      const style = getComputedStyle(node);
      return {
        id: node.id,
        radius: parseFloat(style.borderTopLeftRadius) || 0,
        overflow: style.overflow,
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage
      };
    });
    const historyTables = Array.from(document.querySelectorAll('.tm-history-panel > .table-responsive'), (node) => {
      const style = getComputedStyle(node);
      return { radius: parseFloat(style.borderTopLeftRadius) || 0, overflowX: style.overflowX, overflowY: style.overflowY };
    });
    const myDayHistoryHeader = document.querySelector('#section-ratings-history > .ratings-history-summary');
    const myDayHistoryHeaderStyle = myDayHistoryHeader ? getComputedStyle(myDayHistoryHeader) : null;
    const ratingCards = Array.from(document.querySelectorAll('.tm-rating-card'), (node) => {
      const style = getComputedStyle(node);
      return {
        radius: parseFloat(style.borderTopLeftRadius) || 0,
        heading: normalize(node.querySelector('h4')?.textContent),
        scale: normalize(node.querySelector('.tm-rating-card-head small')?.textContent)
      };
    });
    const ratingPoints = Array.from(document.querySelectorAll('.tm-rating-card .rating-label'), (node) => {
      const style = getComputedStyle(node);
      const bounds = node.getBoundingClientRect();
      return { width: bounds.width, height: bounds.height, radius: parseFloat(style.borderTopLeftRadius) || 0 };
    });
    const moneyFields = Array.from(document.querySelectorAll('.tm-money-input'), (node) => {
      const input = node.querySelector('input');
      const outerStyle = getComputedStyle(node);
      const inputStyle = getComputedStyle(input);
      const bounds = node.getBoundingClientRect();
      return {
        height: bounds.height,
        radius: parseFloat(outerStyle.borderTopLeftRadius) || 0,
        inputBorderWidth: parseFloat(inputStyle.borderTopWidth) || 0,
        inputRadius: parseFloat(inputStyle.borderTopLeftRadius) || 0,
        inputShadow: inputStyle.boxShadow,
        inputAppearance: inputStyle.appearance
      };
    });
    const monthInput = document.getElementById('tmSavingMonth');
    const monthPicker = document.querySelector('[data-saving-month-picker]');
    const footer = document.querySelector('.site-footer');
    const formControls = Array.from(document.querySelectorAll('#main-content form input:not([type="hidden"]),#main-content form select,#main-content form textarea'));
    const unlabeled = formControls.filter((control) => {
      if (control.type === 'radio') return !document.querySelector('label[for="' + CSS.escape(control.id) + '"]');
      return !(control.id && document.querySelector('label[for="' + CSS.escape(control.id) + '"]')) && !control.closest('label');
    }).map((control) => control.id || control.name || control.tagName);
    const visibleButtons = Array.from(document.querySelectorAll('button')).filter(visible);
    return {
      apiKeys: Object.values(window.TrackManuData.keys),
      sections: Array.from(document.querySelectorAll('[data-track-section]'), (node) => node.id),
      forms: ['dailyRatingsForm','tmSmokeForm','tmFitnessForm','tmSavingForm'].map((id) => Boolean(document.getElementById(id))),
      histories: ['ratingsTableBody','tmSmokeTableBody','tmFitnessTableBody','tmSavingHistoryList'].map((id) => Boolean(document.getElementById(id))),
      heroRect: rect(hero),
      videoRect: rect(video),
      videoCount: videos.length,
      videoSource: video ? video.getAttribute('src') || '' : '',
      videoPoster: video ? video.getAttribute('poster') || '' : '',
      videoAttributes: video ? {
        muted: video.muted,
        loop: video.loop,
        playsInline: video.playsInline,
        preload: video.preload,
        ariaHidden: video.getAttribute('aria-hidden'),
        tabIndex: video.getAttribute('tabindex')
      } : null,
      videoStyles: videoStyle ? {
        position: videoStyle.position,
        objectFit: videoStyle.objectFit,
        pointerEvents: videoStyle.pointerEvents
      } : null,
      heroActionAlignment: heroActionStyle ? {
        display: heroActionStyle.display,
        alignItems: heroActionStyle.alignItems,
        justifyContent: heroActionStyle.justifyContent,
        textAlign: heroActionStyle.textAlign
      } : null,
      myDayHeading: normalize(document.getElementById('tmMyDayTitle')?.textContent),
      historyPanels,
      historyTables,
      myDayHistoryHeader: myDayHistoryHeaderStyle ? {
        backgroundColor: myDayHistoryHeaderStyle.backgroundColor,
        backgroundImage: myDayHistoryHeaderStyle.backgroundImage,
        boxShadow: myDayHistoryHeaderStyle.boxShadow,
        borderWidth: parseFloat(myDayHistoryHeaderStyle.borderTopWidth) || 0
      } : null,
      ratingCards,
      ratingPoints,
      moneyFields,
      monthPicker: {
        nativeInputs: document.querySelectorAll('input[type="month"]').length,
        inputType: monthInput ? monthInput.type : '',
        trigger: Boolean(monthPicker && monthPicker.querySelector('.tm-month-trigger')),
        popover: Boolean(monthPicker && monthPicker.querySelector('.tm-month-popover')),
        options: monthPicker ? monthPicker.querySelectorAll('.tm-month-option').length : 0
      },
      removedChromeAbsent: !document.querySelector('.tm-track-nav,[data-checkpoint],#history,#tmHistoryList,#tmStadium,#tmRunner,#tmScoreboard,#tmRaceToggle,#tmCountdown,#tmAchievement') && !window.__tmRaceTest,
      unlabeled,
      unnamedButtons: visibleButtons.filter((button) => !normalize(button.getAttribute('aria-label') || button.textContent || button.title)).length,
      themeToggle: Boolean(document.querySelector('.theme-toggle-btn')),
      activeTrackNav: Boolean(document.querySelector('#pb-navbar a[href="trackmanu.html#overview"][aria-current="page"],#pb-navbar a[href="trackmanu.html#overview"].active,#pb-navbar a[href="#overview"][aria-current="page"]')),
      navLabels: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link'), (link) => normalize(link.textContent)),
      navHrefs: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link'), (link) => link.getAttribute('href')),
      footer: footer ? {
        rows: footer.querySelectorAll('.row.mb-5').length,
        socials: Array.from(footer.querySelectorAll('.social-item'), (node) => node.getAttribute('aria-label')),
        text: normalize(footer.textContent)
      } : null,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      mainCount: document.querySelectorAll('main').length,
      h1Count: document.querySelectorAll('h1').length,
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches
    };
  })()`);

  assert(JSON.stringify(state.apiKeys) === JSON.stringify(storageKeys), `Browser: shared storage keys changed (${JSON.stringify(state.apiKeys)})`);
  assert(JSON.stringify(state.sections) === JSON.stringify(['overview', 'my-day', 'smoking', 'fitness', 'saving']), `Browser: dashboard sections are missing or out of order (${JSON.stringify(state.sections)})`);
  assert(state.removedChromeAbsent, 'Browser: one or more explicitly removed dashboard components are still rendered');
  assert(state.forms.every(Boolean) && state.histories.every(Boolean), 'Browser: a complete tracker form or history did not render');
  assert(state.videoCount === 1, `Browser: expected one Track Manu background video, found ${state.videoCount}`);
  assert(trackVideoSources.includes(state.videoSource), `Browser: hero selected an unknown track video (${state.videoSource})`);
  assert(state.videoPoster && state.videoAttributes && state.videoAttributes.muted && state.videoAttributes.loop && state.videoAttributes.playsInline && state.videoAttributes.preload === 'none' && state.videoAttributes.ariaHidden === 'true' && state.videoAttributes.tabIndex === '-1', `Browser: video semantics changed (${JSON.stringify({ poster: state.videoPoster, attributes: state.videoAttributes })})`);
  assert(state.videoStyles && state.videoStyles.position === 'absolute' && state.videoStyles.objectFit === 'cover' && state.videoStyles.pointerEvents === 'none', `Browser: video is not an inert cover layer (${JSON.stringify(state.videoStyles)})`);
  assert(state.heroRect && state.videoRect && Math.abs(state.heroRect.left - state.videoRect.left) <= 2 && Math.abs(state.heroRect.right - state.videoRect.right) <= 2 && Math.abs(state.heroRect.top - state.videoRect.top) <= 2 && Math.abs(state.heroRect.bottom - state.videoRect.bottom) <= 2, `Browser: video does not fill the hero (${JSON.stringify({ hero: state.heroRect, video: state.videoRect })})`);
  assert(state.heroActionAlignment && state.heroActionAlignment.display === 'flex' && state.heroActionAlignment.alignItems === 'center' && state.heroActionAlignment.justifyContent === 'center' && state.heroActionAlignment.textAlign === 'center', `Browser: hero action text is not centered (${JSON.stringify(state.heroActionAlignment)})`);
  assert(state.myDayHeading === 'Rate the Work Behind Today.', `Browser: My Day heading capitalization is incorrect (${state.myDayHeading})`);
  assert(state.historyPanels.length === 4 && state.historyPanels.every((item) => item.radius >= 20 && item.overflow === 'hidden' && item.backgroundColor !== 'rgba(0, 0, 0, 0)') && state.historyPanels.find((item) => item.id === 'section-ratings-history')?.backgroundImage === 'none', `Browser: My Day history is not using the requested neutral, clipped surface (${JSON.stringify(state.historyPanels)})`);
  assert(state.historyTables.length === 3 && state.historyTables.every((item) => item.radius >= 16 && item.overflowX === 'auto' && item.overflowY === 'hidden'), `Browser: history table corners are not consistently rounded (${JSON.stringify(state.historyTables)})`);
  assert(state.myDayHistoryHeader && state.myDayHistoryHeader.backgroundColor === 'rgba(0, 0, 0, 0)' && state.myDayHistoryHeader.backgroundImage === 'none' && state.myDayHistoryHeader.boxShadow === 'none' && state.myDayHistoryHeader.borderWidth === 0, `Browser: inherited My Day history header background is still visible (${JSON.stringify(state.myDayHistoryHeader)})`);
  assert(state.ratingCards.length === 4 && state.ratingCards.every((item) => item.radius >= 28 && item.scale === '1-5 Scale') && state.ratingCards.map((item) => item.heading).join('|') === 'Consistency|Discipline|Determination|Interest', `Browser: rating-card structure does not match the reference (${JSON.stringify(state.ratingCards)})`);
  assert(state.ratingPoints.length === 20 && state.ratingPoints.every((item) => item.width >= 50 && item.height >= 60 && item.radius >= 18), `Browser: rating point buttons are not consistently sized and rounded (${JSON.stringify(state.ratingPoints)})`);
  assert(state.moneyFields.length === 5 && state.moneyFields.every((item) => item.height >= 60 && item.radius >= 16 && item.inputBorderWidth === 0 && item.inputRadius === 0 && item.inputShadow === 'none' && item.inputAppearance === 'textfield'), `Browser: saving amount fields are not rendered as unified controls (${JSON.stringify(state.moneyFields)})`);
  assert(state.monthPicker.nativeInputs === 0 && state.monthPicker.inputType === 'hidden' && state.monthPicker.trigger && state.monthPicker.popover, `Browser: custom saving month picker is incomplete (${JSON.stringify(state.monthPicker)})`);
  assert(state.unlabeled.length === 0, `Browser: form controls are missing labels (${state.unlabeled.join(', ')})`);
  assert(state.unnamedButtons === 0, `Browser: ${state.unnamedButtons} visible button(s) have no accessible name`);
  assert(state.themeToggle && state.activeTrackNav, 'Browser: shared theme toggle or active Track navigation is missing');
  assert(JSON.stringify(state.navLabels) === JSON.stringify(['Back', 'Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Epics', 'Track', 'Calendar']), `Browser: secondary navigation labels are incorrect (${state.navLabels.join(', ')})`);
  assert(JSON.stringify(state.navHrefs.slice(1)) === JSON.stringify(['index.html#section-home', 'academic.html', 'experince.html', 'tasks.html', 'epics.html', 'trackmanu.html#overview', 'calendar.html']), `Browser: secondary navigation routes are incorrect (${state.navHrefs.join(', ')})`);
  assert(state.footer && state.footer.rows === 2 && /copyright/i.test(state.footer.text), `Browser: shared footer structure is incomplete (${JSON.stringify(state.footer)})`);
  assert(state.footer && ['Facebook', 'Twitter', 'Instagram', 'LinkedIn'].every((label) => state.footer.socials.includes(label)), `Browser: footer social links are incomplete (${JSON.stringify(state.footer)})`);
  assert(state.mainCount === 1 && state.h1Count === 1, `Browser: expected one main and one h1, received ${state.mainCount}/${state.h1Count}`);
  assert(state.overflow <= 2, `Browser: desktop page overflows horizontally by ${state.overflow}px`);
}

async function validateSavingMonthPicker(client) {
  const selection = await client.evaluate(`(() => {
    const input = document.getElementById('tmSavingMonth');
    const trigger = document.querySelector('.tm-month-trigger');
    const popover = document.querySelector('.tm-month-popover');
    trigger.click();
    const options = Array.from(document.querySelectorAll('.tm-month-option'));
    const enabled = options.find((button) => !button.disabled);
    const chosen = enabled ? enabled.dataset.monthKey : '';
    if (enabled) enabled.click();
    return {
      optionCount: options.length,
      disabledCount: options.filter((button) => button.disabled).length,
      chosen,
      value: input.value,
      closedAfterSelection: popover.hidden,
      expandedAfterSelection: trigger.getAttribute('aria-expanded')
    };
  })()`);
  assert(selection.optionCount === 12 && selection.chosen && selection.value === selection.chosen && selection.closedAfterSelection && selection.expandedAfterSelection === 'false', `Browser: custom month selection failed (${JSON.stringify(selection)})`);

  await client.evaluate(`document.querySelector('.tm-month-trigger').click()`);
  await wait(30);
  await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  const escapeState = await client.evaluate(`(() => ({
    closed: document.querySelector('.tm-month-popover').hidden,
    expanded: document.querySelector('.tm-month-trigger').getAttribute('aria-expanded'),
    focusRestored: document.activeElement === document.querySelector('.tm-month-trigger')
  }))()`);
  assert(escapeState.closed && escapeState.expanded === 'false' && escapeState.focusRestored, `Browser: Escape did not close the custom month picker (${JSON.stringify(escapeState)})`);
}

async function validateNavigationThemeAndKeyboard(client) {
  const themeBefore = await client.evaluate(`document.documentElement.getAttribute('data-theme')`);
  const themeAfter = await client.evaluate(`(() => {
    const button = document.querySelector('.theme-toggle-btn');
    if (!button) return null;
    button.click();
    return document.documentElement.getAttribute('data-theme');
  })()`);
  assert(themeBefore && themeAfter && themeBefore !== themeAfter, `Browser: theme toggle did not change the applied theme (${themeBefore} → ${themeAfter})`);

  await client.evaluate(`(() => {
    document.documentElement.style.setProperty('scroll-behavior', 'auto', 'important');
    document.body.style.setProperty('scroll-behavior', 'auto', 'important');
    scrollTo({ top: 0, behavior: 'auto' });
    const overviewLink = document.querySelector('.tm-hero-actions a[href="#overview"]');
    overviewLink.focus({ preventScroll: true });
  })()`);
  await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await wait(1200);
  const keyboardState = await client.evaluate(`(() => {
    const target = document.getElementById('my-day');
    const overview = document.getElementById('overview');
    const overviewLink = document.querySelector('.tm-hero-actions a[href="#overview"]');
    const style = getComputedStyle(overviewLink);
    return {
      focused: document.activeElement === overviewLink,
      hash: location.hash,
      scrollY,
      targetTop: overview.getBoundingClientRect().top,
      focusVisible: style.outlineStyle !== 'none' || style.boxShadow !== 'none'
    };
  })()`);
  assert(keyboardState.hash === '#overview' && keyboardState.scrollY > 100 && Math.abs(keyboardState.targetTop) < 270, `Browser: Enter did not activate the focused overview link (${JSON.stringify(keyboardState)})`);
  assert(keyboardState.focusVisible, 'Browser: focused overview link has no visible focus treatment');
}

async function clearTrackerKeysAndReload(client) {
  await client.evaluate(`(() => {
    ${JSON.stringify(storageKeys)}.forEach((key) => localStorage.removeItem(key));
  })()`);
  await reloadDashboard(client);
}

async function validateHardcodedHistory(client) {
  const result = await client.evaluate(`(() => {
    const ratings = TrackManuData.ratings.load().entries;
    const smoking = TrackManuData.smoking.load();
    const fitness = TrackManuData.fitness.load();
    const keys = [];
    const cursor = new Date(2026, 0, 1);
    const end = new Date(2026, 8, 18);
    while (cursor <= end) {
      keys.push(TrackManuData.date.toKey(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return {
      expectedDays: keys.length,
      missingRatings: keys.filter((key) => !Object.prototype.hasOwnProperty.call(ratings, key)),
      missingSmoking: keys.filter((key) => !Object.prototype.hasOwnProperty.call(smoking, key)),
      missingFitness: keys.filter((key) => !Object.prototype.hasOwnProperty.call(fitness, key)),
      august30: { rating: ratings['2026-08-30'], smoking: smoking['2026-08-30'], fitness: fitness['2026-08-30'] },
      august31: { rating: ratings['2026-08-31'], smoking: smoking['2026-08-31'], fitness: fitness['2026-08-31'] },
      september18: { rating: ratings['2026-09-18'], smoking: smoking['2026-09-18'], fitness: fitness['2026-09-18'] },
      earlyFitness: { january1: fitness['2026-01-01'], march22: fitness['2026-03-22'] }
    };
  })()`);
  const ratingIsTwo = (entry) => entry && ['consistency', 'discipline', 'determination', 'interest'].every((key) => entry[key] === 2);
  const fitnessIsDefault = (entry) => entry && entry.cardioHours === 0 && entry.weightHours === 1 && entry.dietStatus === 'uncontrolled' && entry.waterLiters === 2;
  assert(result.expectedDays === 261, `Browser: hardcoded history date span is incorrect (${result.expectedDays})`);
  assert(result.missingRatings.length === 0 && result.missingSmoking.length === 0 && result.missingFitness.length === 0, `Browser: hardcoded history still has missing dates (${JSON.stringify(result)})`);
  assert(ratingIsTwo(result.august31.rating) && ratingIsTwo(result.september18.rating), `Browser: My Day defaults through 18 September are incorrect (${JSON.stringify(result)})`);
  assert(result.august31.smoking === 8 && result.september18.smoking === 8, `Browser: Smoking Record defaults through 18 September are incorrect (${JSON.stringify(result)})`);
  assert(fitnessIsDefault(result.august31.fitness) && fitnessIsDefault(result.september18.fitness) && fitnessIsDefault(result.earlyFitness.january1) && fitnessIsDefault(result.earlyFitness.march22), `Browser: Fitness defaults for missing dates are incorrect (${JSON.stringify(result)})`);
  assert(result.august30.rating && result.august30.rating.consistency === 3 && result.august30.smoking === 6 && result.august30.fitness && result.august30.fitness.waterLiters === 1.5, `Browser: existing hardcoded values were overwritten (${JSON.stringify(result.august30)})`);
}

async function validateMyDayCrud(client) {
  const create = await client.evaluate(`(() => {
    const DATA = TrackManuData;
    const date = DATA.date.toKey(new Date());
    const input = document.getElementById('ratingsDate');
    input.value = date;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    [['rating_consistency','2'],['rating_discipline','3'],['rating_determination','4'],['rating_interest','5']].forEach(([name, value]) => {
      const radio = document.querySelector('input[name="' + name + '"][value="' + value + '"]');
      radio.click();
    });
    document.getElementById('dailyRatingsForm').requestSubmit();
    const raw = JSON.parse(localStorage.getItem(DATA.keys.ratings));
    return { date, entry: raw && raw.entries && raw.entries[date], status: document.getElementById('ratingsStatus').textContent.trim() };
  })()`);
  assert(create.entry && create.entry.consistency === 2 && create.entry.interest === 5 && /saved ratings/i.test(create.status), `Browser: My Day create failed (${JSON.stringify(create)})`);

  // Reload immediately so the existing delayed mail-draft callback cannot leave
  // the test page. The save itself is synchronous and was verified above.
  await reloadDashboard(client);
  const update = await client.evaluate(`(() => {
    const DATA = TrackManuData;
    const date = DATA.date.toKey(new Date());
    const input = document.getElementById('ratingsDate');
    input.value = date;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    [['rating_consistency','5'],['rating_discipline','5'],['rating_determination','4'],['rating_interest','4']].forEach(([name, value]) => {
      document.querySelector('input[name="' + name + '"][value="' + value + '"]').click();
    });
    document.getElementById('dailyRatingsForm').requestSubmit();
    const raw = JSON.parse(localStorage.getItem(DATA.keys.ratings));
    return raw.entries[date];
  })()`);
  assert(update && update.consistency === 5 && update.discipline === 5, `Browser: My Day update failed (${JSON.stringify(update)})`);

  await reloadDashboard(client);
  const cleared = await client.evaluate(`(() => {
    window.confirm = () => true;
    document.getElementById('ratingsClearBtn').click();
    return {
      ratings: localStorage.getItem(TrackManuData.keys.ratings),
      draft: localStorage.getItem(TrackManuData.keys.ratingsDraft),
      seedHistoryStillVisible: document.querySelectorAll('#ratingsTableBody tr').length > 0
    };
  })()`);
  assert(cleared.ratings === null && cleared.draft === null && cleared.seedHistoryStillVisible, `Browser: My Day clear/history behavior failed (${JSON.stringify(cleared)})`);
}

async function validateSmokingCrud(client) {
  const result = await client.evaluate(`(() => {
    const DATA = TrackManuData;
    const date = DATA.date.toKey(new Date());
    const dateInput = document.getElementById('tmSmokeDate');
    dateInput.value = date;
    dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#tmSmokeForm input[name="tm_smoke_count"][value="3"]').click();
    document.getElementById('tmSmokeForm').requestSubmit();
    const created = JSON.parse(localStorage.getItem(DATA.keys.smoking))[date];
    document.querySelector('#tmSmokeForm input[name="tm_smoke_count"][value="1"]').click();
    document.getElementById('tmSmokeForm').requestSubmit();
    const updated = JSON.parse(localStorage.getItem(DATA.keys.smoking))[date];
    const status = document.getElementById('tmSmokeStatus').textContent.trim();
    window.confirm = () => true;
    document.getElementById('tmSmokeClear').click();
    return {
      created,
      updated,
      status,
      cleared: localStorage.getItem(DATA.keys.smoking) === null,
      seedHistoryStillVisible: document.querySelectorAll('#tmSmokeTableBody tr').length > 0
    };
  })()`);
  assert(result.created === 3 && result.updated === 1 && /saved 1/i.test(result.status), `Browser: Smoking Record create/update failed (${JSON.stringify(result)})`);
  assert(result.cleared && result.seedHistoryStillVisible, `Browser: Smoking Record clear/history behavior failed (${JSON.stringify(result)})`);
}

async function validateFitnessCrud(client) {
  const result = await client.evaluate(`(() => {
    const DATA = TrackManuData;
    const date = DATA.date.toKey(new Date());
    const dateInput = document.getElementById('tmFitnessDate');
    dateInput.value = date;
    dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('tmCardioHours').value = '1.5';
    document.getElementById('tmWeightHours').value = '0.75';
    document.getElementById('tmWaterLiters').value = '3.25';
    document.getElementById('tmDietControlled').click();
    document.getElementById('tmFitnessForm').requestSubmit();
    const created = JSON.parse(localStorage.getItem(DATA.keys.fitness))[date];
    document.getElementById('tmCardioHours').value = '2';
    document.getElementById('tmWeightHours').value = '1';
    document.getElementById('tmWaterLiters').value = '4';
    document.getElementById('tmDietUncontrolled').click();
    document.getElementById('tmFitnessForm').requestSubmit();
    const updated = JSON.parse(localStorage.getItem(DATA.keys.fitness))[date];
    const status = document.getElementById('tmFitnessStatus').textContent.trim();
    window.confirm = () => true;
    document.getElementById('tmFitnessClear').click();
    return {
      created,
      updated,
      status,
      cleared: localStorage.getItem(DATA.keys.fitness) === null,
      seedHistoryStillVisible: document.querySelectorAll('#tmFitnessTableBody tr').length > 0
    };
  })()`);
  assert(result.created && result.created.cardioHours === 1.5 && result.created.dietStatus === 'controlled', `Browser: Fitness Record create failed (${JSON.stringify(result)})`);
  assert(result.updated && result.updated.cardioHours === 2 && result.updated.weightHours === 1 && result.updated.waterLiters === 4 && result.updated.dietStatus === 'uncontrolled', `Browser: Fitness Record update failed (${JSON.stringify(result)})`);
  assert(/saved fitness record/i.test(result.status) && result.cleared && result.seedHistoryStillVisible, `Browser: Fitness Record clear/history behavior failed (${JSON.stringify(result)})`);
}

async function validateSavingCrud(client) {
  const result = await client.evaluate(`(() => {
    const DATA = TrackManuData;
    const month = DATA.date.currentMonthKey(new Date());
    document.getElementById('tmSavingMonth').value = month;
    document.getElementById('tmSavingMonth').dispatchEvent(new Event('change', { bubbles: true }));
    const first = { B1: 5100, B2: 4200, H: 9500, PM: 5700, S: 30000 };
    Object.entries(first).forEach(([code, value]) => { document.getElementById('tmSaving' + code).value = String(value); });
    document.getElementById('tmSavingNote').value = 'Validator month';
    document.getElementById('tmSavingForm').requestSubmit();
    const createdList = JSON.parse(localStorage.getItem(DATA.keys.saving));
    document.getElementById('tmSavingS').value = '34832';
    document.getElementById('tmSavingNote').value = 'Validator update';
    document.getElementById('tmSavingForm').requestSubmit();
    const updatedList = JSON.parse(localStorage.getItem(DATA.keys.saving));
    document.getElementById('tmSavingS').value = '1';
    document.querySelector('[data-saving-action="load"][data-saving-month="' + month + '"]').click();
    const loadedValue = document.getElementById('tmSavingS').value;
    document.getElementById('tmSavingReset').click();
    const resetValue = document.getElementById('tmSavingS').value;
    window.confirm = () => true;
    document.querySelector('[data-saving-action="delete"][data-saving-month="' + month + '"]').click();
    const deletedList = JSON.parse(localStorage.getItem(DATA.keys.saving));
    return {
      createdCount: createdList.length,
      created: createdList.find((item) => item.month === month),
      updatedCount: updatedList.length,
      updated: updatedList.find((item) => item.month === month),
      loadedValue,
      resetValue,
      deletedCount: deletedList.length,
      emptyVisible: !document.getElementById('tmSavingHistoryEmpty').hidden
    };
  })()`);
  assert(result.createdCount === 1 && result.created && result.created.entries.S === 30000 && result.created.note === 'Validator month', `Browser: Saving Record create failed (${JSON.stringify(result)})`);
  assert(result.updatedCount === 1 && result.updated && result.updated.entries.S === 34832 && result.updated.note === 'Validator update', `Browser: Saving Record update/upsert failed (${JSON.stringify(result)})`);
  assert(result.loadedValue === '34832' && result.resetValue === '34832', `Browser: Saving Record load/reset failed (${JSON.stringify(result)})`);
  assert(result.deletedCount === 0 && result.emptyVisible, `Browser: Saving Record delete failed (${JSON.stringify(result)})`);
}

async function validateResponsiveLayout(client, name, viewport) {
  await client.setViewport(viewport, false);
  await reloadDashboard(client);
  await wait(250);
  const state = await client.evaluate(`(() => {
    const rect = (node) => {
      if (!node) return null;
      const value = node.getBoundingClientRect();
      return { left: value.left, right: value.right, top: value.top, bottom: value.bottom, width: value.width, height: value.height };
    };
    const visible = (node) => Boolean(node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
    const forms = Array.from(document.querySelectorAll('#main-content form'), rect);
    const sections = Array.from(document.querySelectorAll('[data-track-section]'), rect);
    const smokeRow = document.querySelector('#tmSmokeTableBody tr');
    const fitnessRow = document.querySelector('#tmFitnessTableBody tr');
    const video = document.querySelector('[data-track-background-video]');
    const videoStyle = video ? getComputedStyle(video) : null;
    return {
      viewport: { width: innerWidth, height: innerHeight },
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      hero: rect(document.getElementById('tmHero')),
      video: rect(video),
      videoSource: video ? video.getAttribute('src') || '' : '',
      videoObjectFit: videoStyle ? videoStyle.objectFit : '',
      videoPointerEvents: videoStyle ? videoStyle.pointerEvents : '',
      forms,
      sections,
      legacyChromeAbsent: !document.querySelector('[data-checkpoint],.tm-track-nav,#history,#tmHistoryList,#tmStadium,#tmRunner,#tmScoreboard,#tmRaceToggle'),
      smokeRowDisplay: smokeRow ? getComputedStyle(smokeRow).display : '',
      fitnessRowDisplay: fitnessRow ? getComputedStyle(fitnessRow).display : '',
      footerVisible: visible(document.querySelector('.site-footer')),
      bodyMinWidth: getComputedStyle(document.body).minWidth
    };
  })()`);

  assert(state.viewport.width === viewport.width, `${name}: emulated width is ${state.viewport.width}, expected ${viewport.width}`);
  assert(state.overflow <= 2, `${name}: page overflows horizontally by ${state.overflow}px`);
  assert(state.hero && state.hero.width <= viewport.width + 2, `${name}: hero escapes the viewport (${JSON.stringify(state.hero)})`);
  assert(state.video && Math.abs(state.video.left - state.hero.left) <= 2 && Math.abs(state.video.right - state.hero.right) <= 2 && Math.abs(state.video.top - state.hero.top) <= 2 && Math.abs(state.video.bottom - state.hero.bottom) <= 2, `${name}: background video does not cover the hero (${JSON.stringify({ hero: state.hero, video: state.video })})`);
  assert(trackVideoSources.includes(state.videoSource) && state.videoObjectFit === 'cover' && state.videoPointerEvents === 'none', `${name}: background video source or cover behavior is invalid (${JSON.stringify({ source: state.videoSource, objectFit: state.videoObjectFit, pointerEvents: state.videoPointerEvents })})`);
  assert(state.forms.every((item) => item && item.width <= viewport.width + 2), `${name}: a tracker form is wider than the viewport (${JSON.stringify(state.forms)})`);
  assert(state.sections.every((item) => item && item.width <= viewport.width + 2), `${name}: a tracker section is wider than the viewport (${JSON.stringify(state.sections)})`);
  assert(state.legacyChromeAbsent, `${name}: removed dashboard components returned (${JSON.stringify(state)})`);
  assert(state.footerVisible, `${name}: footer is not rendered`);
  if (viewport.width <= 767) {
    assert(state.smokeRowDisplay === 'block' && state.fitnessRowDisplay === 'block', `${name}: wide Smoking/Fitness tables were not converted into mobile record cards (${JSON.stringify(state)})`);
  }
}

async function validateReducedMotion(client) {
  await client.setViewport(viewports.desktop, true);
  await reloadDashboard(client);
  const state = await client.evaluate(`(async () => {
    const visible = (node) => Boolean(node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
    const video = document.querySelector('[data-track-background-video]');
    const before = video.currentTime;
    await new Promise((resolve) => setTimeout(resolve, 220));
    return {
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      paused: video.paused,
      timeStatic: Math.abs(video.currentTime - before) < 0.01,
      inactive: !video.classList.contains('is-active'),
      display: getComputedStyle(video).display,
      poster: video.getAttribute('poster') || '',
      heroCopyVisible: visible(document.querySelector('.tm-hero-copy')),
      heroActionVisible: visible(document.querySelector('.tm-hero-actions a[href="#overview"]')),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    };
  })()`);
  assert(state.reduced && state.paused && state.timeStatic && state.inactive && state.display === 'none', `Reduced motion: the background video is not fully disabled (${JSON.stringify(state)})`);
  assert(state.poster && state.heroCopyVisible && state.heroActionVisible, `Reduced motion: the static hero fallback or content is unavailable (${JSON.stringify(state)})`);
  assert(state.overflow <= 2, `Reduced motion: desktop layout overflows by ${state.overflow}px`);
}

async function runBrowserValidation() {
  const target = await createTarget();
  const client = await createClient(target);
  let storageSnapshot = null;
  try {
    await client.setViewport(viewports.desktop, false);
    await reloadDashboard(client);

    storageSnapshot = await client.evaluate(`(() => Object.fromEntries(
      ${JSON.stringify(storageKeys)}.map((key) => [key, localStorage.getItem(key)])
    ))()`);
    await clearTrackerKeysAndReload(client);

    await validateHardcodedHistory(client);
    await validateInitialBrowserState(client);
    await validateSavingMonthPicker(client);

    await clearTrackerKeysAndReload(client);
    await validateNavigationThemeAndKeyboard(client);

    await clearTrackerKeysAndReload(client);
    await validateMyDayCrud(client);
    await validateSmokingCrud(client);
    await validateFitnessCrud(client);
    await validateSavingCrud(client);

    await clearTrackerKeysAndReload(client);
    await validateResponsiveLayout(client, 'desktop', viewports.desktop);
    await validateResponsiveLayout(client, 'tablet', viewports.tablet);
    await validateResponsiveLayout(client, 'mobile', viewports.mobile);
    await validateResponsiveLayout(client, 'compact mobile', viewports.compact);
    await validateReducedMotion(client);

    assert(client.exceptions.length === 0, `Browser: uncaught exceptions: ${client.exceptions.join(' | ')}`);
    assert(client.consoleErrors.length === 0, `Browser: console errors: ${client.consoleErrors.join(' | ')}`);
    assert(client.resourceErrors.length === 0, `Browser: local resource errors: ${client.resourceErrors.join(' | ')}`);
  } finally {
    if (storageSnapshot) {
      try {
        await client.navigate(`${baseUrl}/trackmanu.html`);
        await waitForDashboard(client);
        await client.evaluate(`(() => {
          const snapshot = ${JSON.stringify(storageSnapshot)};
          ${JSON.stringify(storageKeys)}.forEach((key) => {
            if (snapshot[key] === null) localStorage.removeItem(key);
            else localStorage.setItem(key, snapshot[key]);
          });
        })()`);
        const restored = await client.evaluate(`(() => Object.fromEntries(
          ${JSON.stringify(storageKeys)}.map((key) => [key, localStorage.getItem(key)])
        ))()`);
        assert(JSON.stringify(restored) === JSON.stringify(storageSnapshot), 'Browser: tracker localStorage snapshot was not restored exactly');
      } catch (error) {
        assert(false, `Browser: unable to restore tracker localStorage snapshot: ${error.message}`);
      }
    }
    client.socket.close();
    await closeTarget(target.id);
  }
}

async function main() {
  validateStaticContract();
  if (failures.length === 0) console.log('Track Manu static contract: passed');

  const availability = await chromeAvailable();
  if (!availability.available) {
    console.log(`Track Manu browser checks: skipped (${availability.reason}).`);
    console.log('Start a local server and Chrome remote debugging to run interaction, responsive, and storage-isolation checks.');
  } else if (fs.existsSync(path.join(rootDirectory, 'trackmanu.html'))) {
    try {
      await runBrowserValidation();
      if (failures.length === 0) console.log('Track Manu browser checks: passed');
    } catch (error) {
      failures.push(`Browser validation could not complete: ${error.stack || error.message}`);
    }
  }

  if (failures.length) {
    console.error(`\nTrack Manu validation failed with ${failures.length} issue${failures.length === 1 ? '' : 's'}:`);
    failures.forEach((failure, index) => console.error(`${index + 1}. ${failure}`));
    process.exitCode = 1;
    return;
  }

  console.log('Track Manu validation complete: all available checks passed.');
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
