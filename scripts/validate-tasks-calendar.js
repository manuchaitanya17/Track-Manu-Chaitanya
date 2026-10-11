#!/usr/bin/env node

'use strict';

// Dependency-free interaction regression test for tasks.html.
//
// Start a local static server and Chrome with remote debugging, then run:
//   CHROME_DEBUG_PORT=9222 TAHOE_BASE_URL=http://127.0.0.1:4173 \
//     node scripts/validate-tasks-calendar.js

const fs = require('fs');

const debugPort = process.env.CHROME_DEBUG_PORT || process.env.TAHOE_CHROME_DEBUG_PORT || '9222';
const baseUrl = (process.env.TAHOE_BASE_URL || process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const browserUrl = `http://127.0.0.1:${debugPort}`;
const screenshotDirectory = process.env.TAHOE_SCREENSHOT_DIR || '/tmp';
const failures = [];

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function assertEqual(actual, expected, message) {
  assert(actual === expected, `${message} (expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)})`);
}

function unique(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function clockMinuteDelta(first, second) {
  const parse = (value) => {
    const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''));
    if (!match) return null;
    return (Number(match[1]) * 60) + Number(match[2]);
  };
  const firstMinutes = parse(first);
  const secondMinutes = parse(second);
  if (firstMinutes === null || secondMinutes === null) return Infinity;
  const difference = Math.abs(firstMinutes - secondMinutes);
  return Math.min(difference, (24 * 60) - difference);
}

function followsSameLiveClock(first, second) {
  return Boolean(
    first && second &&
    first.source === 'currentTime' &&
    second.source === 'currentTime' &&
    clockMinuteDelta(first.time, second.time) <= 1
  );
}

function validateStaticContract() {
  const html = fs.readFileSync('tasks.html', 'utf8');
  const script = fs.readFileSync('js/tasks-page.js', 'utf8');
  const styles = fs.readFileSync('css/tasks-lab.css', 'utf8');

  ['day', 'week', 'month'].forEach((view) => {
    assert(
      new RegExp(`class=["'][^"']*tasks-view-tab[^"']*["'][^>]*data-view=["']${view}["']|data-view=["']${view}["'][^>]*class=["'][^"']*tasks-view-tab`).test(html),
      `tasks.html is missing a stable ${view} view tab`
    );
  });

  ['none', 'weekdays', 'monthly', 'custom'].forEach((repeat) => {
    assert(
      new RegExp(`data-repeat=["']${repeat}["']`).test(html),
      `tasks.html is missing the ${repeat} repeat choice`
    );
  });

  assert(/id=["']tasksScheduleView["']/.test(html), 'tasks.html is missing #tasksScheduleView');
  assert(/id=["']tasksMonthView["']/.test(html), 'tasks.html is missing #tasksMonthView');
  assert(/id=["']tasksMonthGrid["']/.test(html), 'tasks.html is missing #tasksMonthGrid');
  [
    'tasksLabCanvas', 'heroCompletionStudio', 'heroCompletionDate',
    'heroCompletionCounter', 'heroCompletionCard', 'heroCompletionState',
    'heroCompletionEyebrow', 'heroCompletionTask', 'heroCompletionMeta',
    'heroCelestialIllustration', 'heroCelestialBody', 'section-task-forge',
    'taskForgeBlocks', 'forgeFocusValue', 'forgeFocusFill', 'forgeHeatValue',
    'forgeHeatSegments', 'celestialDayArc', 'celestialArcCanvas',
    'celestialArcMarkers', 'celestialArcSummary', 'celestialArcEmpty'
  ].forEach((id) => {
    const matches = html.match(new RegExp(`id=["']${id}["']`, 'g')) || [];
    assertEqual(matches.length, 1, `tasks.html must contain exactly one #${id}`);
  });
  assert(/<canvas[^>]+id=["']tasksLabCanvas["'][^>]+aria-hidden=["']true["']|<canvas[^>]+aria-hidden=["']true["'][^>]+id=["']tasksLabCanvas["']/.test(html), '#tasksLabCanvas must be an aria-hidden canvas');
  assert(/id=["']heroCelestialIllustration["'][^>]*aria-hidden=["']true["']|aria-hidden=["']true["'][^>]*id=["']heroCelestialIllustration["']/.test(html), '#heroCelestialIllustration must be decorative');
  assert(/<svg[^>]*class=["'][^"']*hero-celestial-path[^"']*["'][^>]*focusable=["']false["']/.test(html), 'The hero celestial path must not receive focus');
  assert(/class=["'][^"']*hero-celestial-streaks[^"']*["']/.test(html), 'The single completion card is missing its animated celestial streak layer');
  assert(/@keyframes\s+heroCelestialCardFloat\b/.test(styles) && /@keyframes\s+heroCelestialSkyShift\b/.test(styles) && /@keyframes\s+heroCelestialStreak\b/.test(styles), 'The integrated completion-card animations are incomplete');
  assert(!/class=["'][^"']*completion-card__topline[^"']*["']/.test(html), 'The removed task-note/status strip is still present in the celestial card');
  assert(!/class=["'][^"']*hero-celestial-caption[^"']*["']/.test(html), 'The removed celestial phase/time label is still present in the celestial card');
  assert(!/class=["'][^"']*completion-card__charge[^"']*["']/.test(html), 'The removed Today\u2019s Progress strip is still present in the celestial card');
  assert(!/class=["'][^"']*hero-celestial-body__check[^"']*["']/.test(html), 'The background sun/moon still contains a completion tick');
  assert(!/class=["'][^"']*completion-studio__(?:header|edge)[^"']*["']/.test(html), 'The removed completion-studio header/frame is still rendered');
  assert(!/class=["'][^"']*tasks-stat-(?:grid|card)[^"']*["']/.test(html), 'The removed hero summary cards are still rendered');
  assert(!/class=["'][^"']*forge-flow-stage__head[^"']*["']/.test(html), 'The removed Captured/Shaped/Ready workflow strip is still rendered');
  assert(!/task-sketch-(?:illustration|stack|paper|pencil|doodle)/.test(html), 'The retired checklist-stack hero artwork is still present in tasks.html');
  assert(!/data-forge-task-id=/.test(html), 'Generated Task Forge blocks must not be hardcoded in tasks.html');
  assert(!/Live Day Engine/i.test(html), 'The removed Live Day Engine text is still present in tasks.html');
  assert(!/id=["']forgeBatchLabel["']/.test(html), 'The removed #forgeBatchLabel is still present in tasks.html');
  assert(!/\bblocks?\s+loaded\b/i.test(html), 'The removed block-loaded copy is still present in tasks.html');
  assert(!/id=["']dailyMissionBrief["']/.test(html), 'The removed Daily Mission Brief section is still in tasks.html');
  assert(!/(?:Daily\s+)?Mission Brief/i.test(html), 'The removed Mission Brief text is still present in tasks.html');
  assert(!/id=["']upcomingTaskList["']/.test(html), 'The removed Upcoming/Next Tasks list is still in tasks.html');
  assert(!/>\s*(?:Next Tasks|Upcoming Queue)\s*</i.test(html), 'The removed Next Tasks section is still visible in tasks.html');
  assert(!/class=["'][^"']*tasks-hero-tags[^"']*["']/.test(html), 'The removed hero feature tabs are still rendered');
  assert(/taskOccursOnDate/.test(script), 'Repeat occurrence calculation is missing from tasks-page.js');
  ['daily', 'weekly'].forEach((repeat) => {
    assert(!new RegExp(`data-repeat=["']${repeat}["']|<option[^>]*value=["']${repeat}["']`).test(html), `The retired ${repeat} repeat choice is still available`);
  });
  ['taskRepeatCustom', 'taskRepeatInterval', 'taskRepeatUnit'].forEach((id) => {
    assert(new RegExp(`id=["']${id}["']`).test(html), `The Custom recurrence control #${id} is missing`);
  });
  assert(/repeat\s*===\s*["']weekdays["']/.test(script), 'Weekdays repeat calculation is missing');
  assert(/repeat\s*===\s*["']custom["']/.test(script), 'Custom repeat calculation is missing');
  assert(/repeat\s*===\s*["']monthly["']/.test(script), 'Monthly repeat calculation is missing');
  assert(/function\s+getCelestialTheme\s*\(/.test(script), 'The centralized celestial time mapper is missing');
  assert(/function\s+createCelestialBody\s*\(/.test(script), 'The reusable celestial body renderer is missing');
  assert(/function\s+createOrbitalPath\s*\(/.test(script), 'The reusable orbital path renderer is missing');
  assert(/function\s+createCelestialArcMarker\s*\(/.test(script), 'The reusable celestial arc marker renderer is missing');
  assert(/function\s+renderCelestialDayArc\s*\(/.test(script), 'The shared celestial trajectory renderer is missing');
  assert(/getCelestialTheme\(task\.startTime/.test(script), 'Task markers are not deriving their sky from scheduled startTime');
  assert(!/getCelestialTheme\(featuredTask\s*\?\s*featuredTask\.startTime/.test(script), 'The hero celestial scene still derives its background from the featured task instead of the local clock');
  assert(/id=["']taskForgeBlocks["'][^>]*\bhidden\b|\bhidden\b[^>]*id=["']taskForgeBlocks["']/.test(html), '#taskForgeBlocks must remain hidden in the marker-only workshop');
  assert(/id=["']celestialArcMarkers["'][^>]*aria-live=["']polite["']|aria-live=["']polite["'][^>]*id=["']celestialArcMarkers["']/.test(html), 'The shared marker layer must announce task changes politely');
  assert(!/(?:shutterstock|2072781578)/i.test(html + script + styles), 'A reference-image watermark or identifier entered the implementation');
}

async function validateCelestialUtility(client) {
  const result = await client.evaluate(`(() => {
    const api = window.TasksCelestial;
    if (!api) return { exists: false };
    const map = (time, options, timezone) => api.getCelestialTheme(time, timezone, options);
    const boundaries = [
      ['05:00', 'dawn'], ['07:59', 'dawn'], ['08:00', 'morning'], ['11:59', 'morning'],
      ['12:00', 'afternoon'], ['15:59', 'afternoon'], ['16:00', 'sunset'],
      ['18:59', 'sunset'], ['19:00', 'night'], ['21:00', 'night'], ['21:01', 'night'], ['04:59', 'night']
    ].map(([time, expected]) => ({ time, expected, actual: map(time).name }));
    const invalid = ['', '24:00', '12:60', 'nope'].map((time) => ({ time, theme: map(time) }));
    const samples = ['05:00', '06:00', '11:00', '11:30', '12:00', '17:30', '21:00', '21:01', '22:00', '23:59', '00:00', '00:30']
      .reduce((all, time) => { all[time] = map(time); return all; }, {});
    return {
      exists: true,
      frozenApi: Object.isFrozen(api),
      frozenRanges: Object.isFrozen(api.ranges) && api.ranges.every(Object.isFrozen),
      timezone: api.timezone,
      browserTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
      scheduleStart: api.scheduleStart,
      scheduleEnd: api.scheduleEnd,
      markerSizeForThree: api.getMarkerSize(3),
      boundaries,
      invalid,
      allDay: map('', { allDay: true }),
      explicitTimezone: map('06:00', {}, 'America/New_York'),
      samples
    };
  })()`);

  assert(result.exists, 'window.TasksCelestial is missing');
  if (!result.exists) return;
  assert(result.frozenApi && result.frozenRanges, 'Celestial mapping configuration is mutable');
  assertEqual(result.timezone, result.browserTimezone, 'Celestial mapping does not use the browser-local timezone context');
  assertEqual(result.scheduleStart, 5 * 60, 'The shared trajectory does not begin at 05:00');
  assertEqual(result.scheduleEnd, 21 * 60, 'The shared trajectory does not end at 21:00');
  assertEqual(result.markerSizeForThree, 92, 'Three-task celestial markers are not exactly 92px');
  result.boundaries.forEach((entry) => {
    assertEqual(entry.actual, entry.expected, `Celestial boundary ${entry.time} mapped incorrectly`);
  });
  assert(result.invalid.every(({ theme }) => theme.name === 'neutral' && theme.body === 'orb' && theme.minutes === null), `Invalid times did not map to the neutral state (${JSON.stringify(result.invalid)})`);
  assert(result.allDay.name === 'cycle' && result.allDay.body === 'cycle' && result.allDay.minutes === null, `All-day override did not map to the full-cycle state (${JSON.stringify(result.allDay)})`);
  assert(result.explicitTimezone.name === 'dawn' && result.explicitTimezone.timezone === 'America/New_York', `Explicit local-wall-time context was not retained (${JSON.stringify(result.explicitTimezone)})`);

  const ordered = ['06:00', '11:00', '11:30', '12:00', '17:30'].map((time) => result.samples[time]);
  assert(ordered.every((sample) => Number.isFinite(sample.x) && Number.isFinite(sample.y) && sample.x >= 0 && sample.x <= 100 && sample.y >= 0 && sample.y <= 100), `A sun-path coordinate is invalid (${JSON.stringify(ordered)})`);
  assert(ordered.every((sample, index) => index === 0 || sample.x > ordered[index - 1].x), `Sun positions are not chronological (${JSON.stringify(ordered.map((sample) => sample.x))})`);
  assert(result.samples['12:00'].y < result.samples['06:00'].y && result.samples['12:00'].y < result.samples['17:30'].y, 'Noon is not the visual apex of the sun path');
  assert(new Set(['11:00', '11:30', '12:00'].map((time) => `${result.samples[time].x}:${result.samples[time].y}`)).size === 3, '11:00, 11:30, and 12:00 share identical celestial coordinates');
  assert(result.samples['06:00'].body === 'sun' && result.samples['12:00'].body === 'sun' && result.samples['22:00'].body === 'moon', 'Sun/moon body selection does not follow scheduled time');
  assert(result.samples['05:00'].x < result.samples['21:00'].x && result.samples['05:00'].y === result.samples['21:00'].y, 'The 05:00–21:00 shared trajectory endpoints are inconsistent');
  assert(result.samples['21:01'].x < result.samples['21:00'].x, 'Times after 21:00 did not wrap into the overnight trajectory');
  assert(Math.abs(result.samples['23:59'].x - result.samples['00:00'].x) < 0.25 && Math.abs(result.samples['23:59'].y - result.samples['00:00'].y) < 0.25 && result.samples['00:30'].x > result.samples['00:00'].x, 'Night trajectory is not continuous across midnight');
}

async function validateHeroClockScene(client, title, screenshotName) {
  const state = await client.evaluate(`(() => {
    const input = document.getElementById('taskSearch');
    if (!input) return { exists: false };
    const studio = document.getElementById('heroCompletionStudio');
    const readScene = () => ({
      theme: studio ? studio.getAttribute('data-celestial-theme') || '' : '',
      body: studio ? studio.getAttribute('data-celestial-body') || '' : '',
      source: studio ? studio.getAttribute('data-celestial-source') || '' : '',
      time: studio ? studio.getAttribute('data-celestial-time') || '' : ''
    });
    const before = readScene();
    input.value = ${JSON.stringify(title)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const card = document.getElementById('heroCompletionCard');
    const art = document.getElementById('heroCelestialIllustration');
    const body = document.getElementById('heroCelestialBody');
    const copy = card && card.querySelector('.completion-card__copy');
    const after = readScene();
    const now = new Date();
    const nowMinutes = (now.getHours() * 60) + now.getMinutes();
    const renderedMinutes = window.TasksCelestial.parseTime(after.time);
    const rawDelta = renderedMinutes === null ? Infinity : Math.abs(renderedMinutes - nowMinutes);
    const clockDelta = Math.min(rawDelta, (24 * 60) - rawDelta);
    const expected = window.TasksCelestial.getCelestialTheme(after.time, window.TasksCelestial.timezone);
    const rect = (node) => {
      const box = node && node.getBoundingClientRect();
      return box ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height } : null;
    };
    return {
      exists: Boolean(studio && card && art && body && copy),
      task: (document.getElementById('heroCompletionTask') || {}).textContent || '',
      before,
      after,
      expected: { theme: expected.name, body: expected.body },
      clockDelta,
      overlayCount: card ? card.querySelectorAll('.completion-card__topline,.hero-celestial-caption,.completion-card__charge').length : -1,
      bodyCheckCount: body ? body.querySelectorAll('.hero-celestial-body__check').length : -1,
      sceneChildren: document.querySelectorAll('#heroCompletionStudio .completion-studio__scene > *').length,
      nestedArt: Boolean(art && art.parentElement === card),
      cardRect: rect(card),
      artRect: rect(art),
      bodyRect: rect(body),
      copyRect: rect(copy)
    };
  })()`);

  assert(state.exists && state.sceneChildren === 1 && state.nestedArt, `The current-time hero is not a single integrated card (${JSON.stringify(state)})`);
  assertEqual(state.task.trim(), title, 'The current-time hero did not display its matching task');
  assert(state.before.source === 'currentTime' && state.after.source === 'currentTime' && state.after.time && state.clockDelta <= 1, `The hero background is not driven by the current browser-local clock (${JSON.stringify(state)})`);
  assert(state.after.theme === state.expected.theme && state.after.body === state.expected.body, `The live clock did not map to the expected sun/moon scene (${JSON.stringify(state)})`);
  assert(followsSameLiveClock(state.before, state.after), `Filtering to ${title} changed the clock-driven celestial background (${JSON.stringify(state)})`);
  assert(state.overlayCount === 0 && state.bodyCheckCount === 0, `A removed overlay or completion tick is still visible in the celestial card (${JSON.stringify(state)})`);
  assert(state.cardRect && state.artRect && state.bodyRect && state.copyRect && state.artRect.left <= state.cardRect.left + 2 && state.artRect.right >= state.cardRect.right - 2 && state.artRect.top <= state.cardRect.top + 2 && state.artRect.bottom >= state.cardRect.bottom - 2 && state.bodyRect.left >= state.artRect.left - 2 && state.bodyRect.right <= state.artRect.right + 2 && state.bodyRect.top >= state.artRect.top - 2 && state.bodyRect.bottom <= state.artRect.bottom + 2 && state.copyRect.left >= state.cardRect.left - 2 && state.copyRect.right <= state.cardRect.right + 2, `The current-time open sky or task details are misaligned (${JSON.stringify(state)})`);

  await client.evaluate(`window.scrollTo({ top: 0, behavior: 'auto' })`);
  await wait(420);
  await client.screenshot(`${screenshotDirectory}/${screenshotName}`);
  await client.evaluate(`(() => {
    const input = document.getElementById('taskSearch');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('section-task-forge').scrollIntoView({ block: 'start', behavior: 'auto' });
  })()`);
  await wait(260);
}

async function validateProductivityLab(client, halfHourTask, titles) {
  await client.evaluate(`window.scrollTo({ top: 0, behavior: 'auto' })`);
  await wait(980);

  const lab = await client.evaluate(`(() => {
    const canvas = document.getElementById('tasksLabCanvas');
    const canvasRect = canvas && canvas.getBoundingClientRect();
    const selectedItems = document.querySelectorAll('#selectedDayList .tasks-list-item');
    const forgeBlocks = document.getElementById('taskForgeBlocks');
    const forgeBlocksRect = forgeBlocks && forgeBlocks.getBoundingClientRect();
    const forgeBlocksStyle = forgeBlocks && getComputedStyle(forgeBlocks);
    const selectedTitles = Array.from(selectedItems, (item) => (item.querySelector('.tasks-list-copy > strong') || {}).textContent || '');
    const selectedDateKey = selectedItems[0] ? selectedItems[0].getAttribute('data-occurrence-date') : '';
    const selectedDateParts = selectedDateKey.split('-').map(Number);
    const selectedDate = selectedDateParts.length === 3 ? new Date(selectedDateParts[0], selectedDateParts[1] - 1, selectedDateParts[2], 12) : null;
    const selectedDateShort = selectedDate ? selectedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
    const completionCounter = (document.getElementById('heroCompletionCounter') || {}).textContent || '';
    const completionParts = completionCounter.split('/').map((part) => Number(part.trim()));
    const completionCard = document.getElementById('heroCompletionCard');
    const completionStudio = document.getElementById('heroCompletionStudio');
    const completionScene = completionStudio && completionStudio.querySelector('.completion-studio__scene');
    const completionCopy = completionCard && completionCard.querySelector('.completion-card__copy');
    const heroCelestialIllustration = document.getElementById('heroCelestialIllustration');
    const heroCelestialBody = document.getElementById('heroCelestialBody');
    const heroCelestialPath = heroCelestialIllustration && heroCelestialIllustration.querySelector('.hero-celestial-path');
    const heroCelestialRect = heroCelestialIllustration && heroCelestialIllustration.getBoundingClientRect();
    const heroCelestialBodyRect = heroCelestialBody && heroCelestialBody.getBoundingClientRect();
    const completionStudioRect = completionStudio && completionStudio.getBoundingClientRect();
    const completionCardRect = completionCard && completionCard.getBoundingClientRect();
    const completionCopyRect = completionCopy && completionCopy.getBoundingClientRect();
    const heroCelestialStyle = heroCelestialIllustration && getComputedStyle(heroCelestialIllustration);
    const completionCardStyle = completionCard && getComputedStyle(completionCard);
    const commandVisual = document.querySelector('.tasks-command-visual');
    const heroPanelStyle = getComputedStyle(document.querySelector('.tasks-hero-panel'));
    const now = new Date();
    const nowMinutes = (now.getHours() * 60) + now.getMinutes();
    const renderedTime = completionStudio ? completionStudio.getAttribute('data-celestial-time') || '' : '';
    const renderedMinutes = window.TasksCelestial.parseTime(renderedTime);
    const rawClockDelta = renderedMinutes === null ? Infinity : Math.abs(renderedMinutes - nowMinutes);
    const expectedHeroTheme = window.TasksCelestial.getCelestialTheme(renderedTime, window.TasksCelestial.timezone);
    const rectContains = (outer, inner, tolerance = 3) => Boolean(
      outer && inner &&
      inner.left >= outer.left - tolerance && inner.right <= outer.right + tolerance &&
      inner.top >= outer.top - tolerance && inner.bottom <= outer.bottom + tolerance
    );
    const heroMotionNodes = [
      heroCelestialIllustration && heroCelestialIllustration.querySelector('.hero-celestial-aurora'),
      heroCelestialIllustration && heroCelestialIllustration.querySelector('.hero-celestial-cloud'),
      heroCelestialIllustration && heroCelestialIllustration.querySelector('.hero-celestial-stars i'),
      heroCelestialIllustration && heroCelestialIllustration.querySelector('.hero-celestial-streaks i'),
      heroCelestialBody,
      heroCelestialBody && heroCelestialBody.querySelector('.hero-celestial-body__rays'),
      heroCelestialBody && heroCelestialBody.querySelector('.hero-celestial-body__orb')
    ].filter(Boolean);
    const heatSegments = Array.from(document.querySelectorAll('#forgeHeatSegments [data-segment]')).map((segment) => {
      const style = getComputedStyle(segment);
      return {
        tone: segment.getAttribute('data-heat-tone') || '',
        active: segment.classList.contains('is-active'),
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        filter: style.filter,
        backdropFilter: style.backdropFilter || style.webkitBackdropFilter || 'none',
        boxShadow: style.boxShadow,
        textShadow: style.textShadow
      };
    });
    const sharedArc = document.getElementById('celestialDayArc');
    const sharedOrbit = sharedArc && sharedArc.querySelector('.celestial-day-arc__orbit');
    const arcMarkers = Array.from(document.querySelectorAll('#celestialArcMarkers .celestial-arc-marker')).map((marker) => {
      const body = marker.querySelector('.celestial-body');
      const numberLabel = marker.querySelector('.celestial-arc-marker__number');
      const timeLabel = marker.querySelector('.celestial-arc-marker__time');
      const detail = marker.querySelector('.celestial-arc-marker__detail');
      const rect = marker.getBoundingClientRect();
      return {
        tag: marker.tagName,
        type: marker.type,
        seriesId: marker.dataset.seriesId || '',
        occurrenceDate: marker.dataset.occurrenceDate || '',
        theme: marker.dataset.celestialTheme || '',
        body: marker.dataset.celestialBody || '',
        source: marker.dataset.celestialSource || '',
        time: marker.dataset.celestialTime || '',
        timezone: marker.dataset.celestialTimezone || '',
        state: marker.dataset.forgeState || '',
        label: marker.getAttribute('aria-label') || '',
        bodyHidden: Boolean(body && body.getAttribute('aria-hidden') === 'true'),
        bodyPointerEvents: body ? getComputedStyle(body).pointerEvents : '',
        numberHidden: Boolean(numberLabel && numberLabel.getAttribute('aria-hidden') === 'true'),
        timeHidden: Boolean(timeLabel && timeLabel.getAttribute('aria-hidden') === 'true'),
        detailHidden: Boolean(detail && detail.getAttribute('aria-hidden') === 'true'),
        x: Number.parseFloat(marker.style.getPropertyValue('--marker-x')),
        y: Number.parseFloat(marker.style.getPropertyValue('--marker-y')),
        width: rect.width,
        height: rect.height
      };
    });
    const arcRect = sharedArc && sharedArc.getBoundingClientRect();
    const celestialArc = {
      exists: Boolean(sharedArc),
      label: sharedArc ? sharedArc.getAttribute('aria-label') || '' : '',
      summary: (document.getElementById('celestialArcSummary') || {}).textContent || '',
      markerLive: (document.getElementById('celestialArcMarkers') || {}).getAttribute('aria-live') || '',
      orbitCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit').length,
      pathCount: sharedOrbit ? sharedOrbit.querySelectorAll('path').length : 0,
      orbitHidden: Boolean(sharedOrbit && sharedOrbit.getAttribute('aria-hidden') === 'true' && sharedOrbit.getAttribute('focusable') === 'false'),
      orbitPointerEvents: sharedOrbit ? getComputedStyle(sharedOrbit).pointerEvents : '',
      imageCount: sharedArc ? sharedArc.querySelectorAll('img,picture').length : -1,
      markerSize: sharedArc ? Number.parseFloat(sharedArc.style.getPropertyValue('--celestial-marker-size')) : NaN,
      expectedMarkerSize: window.TasksCelestial.getMarkerSize(arcMarkers.length),
      visibleSize: Boolean(arcRect && arcRect.width > 0 && arcRect.height > 0),
      markers: arcMarkers
    };
    return {
      canvasExists: Boolean(canvas),
      canvasPointerEvents: canvas ? getComputedStyle(canvas).pointerEvents : '',
      canvasRect: canvasRect ? { width: canvasRect.width, height: canvasRect.height } : null,
      canvasBacking: canvas ? { width: canvas.width, height: canvas.height } : null,
      canvasChecksum: canvas ? canvas.toDataURL().slice(-512) : '',
      dpr: devicePixelRatio,
      selectedCount: selectedItems.length,
      selectedTitles,
      completionDate: (document.getElementById('heroCompletionDate') || {}).textContent || '',
      selectedDateShort,
      completionCounter,
      completionDone: completionParts.length === 2 ? completionParts[0] : NaN,
      completionTotal: completionParts.length === 2 ? completionParts[1] : NaN,
      completionState: (document.getElementById('heroCompletionState') || {}).textContent || '',
      completionStateName: completionStudio ? completionStudio.getAttribute('data-completion-state') : '',
      completionEyebrow: (document.getElementById('heroCompletionEyebrow') || {}).textContent || '',
      completionTask: (document.getElementById('heroCompletionTask') || {}).textContent || '',
      completionMeta: (document.getElementById('heroCompletionMeta') || {}).textContent || '',
      completionCardLabel: completionCard ? completionCard.getAttribute('aria-label') || '' : '',
      heroCelestial: {
        exists: Boolean(heroCelestialIllustration && heroCelestialBody && heroCelestialPath),
        sceneChildCount: completionScene ? completionScene.children.length : -1,
        directCardCount: completionScene ? completionScene.querySelectorAll(':scope > #heroCompletionCard').length : -1,
        onlyDirectCard: Boolean(completionScene && completionScene.firstElementChild === completionCard && completionScene.lastElementChild === completionCard),
        nestedInCard: Boolean(heroCelestialIllustration && heroCelestialIllustration.parentElement === completionCard),
        illustrationHidden: Boolean(heroCelestialIllustration && heroCelestialIllustration.getAttribute('aria-hidden') === 'true'),
        pathFocusable: heroCelestialPath ? heroCelestialPath.getAttribute('focusable') || '' : '',
        pointerEvents: heroCelestialIllustration ? getComputedStyle(heroCelestialIllustration).pointerEvents : '',
        imageCount: heroCelestialIllustration ? heroCelestialIllustration.querySelectorAll('img,picture').length : -1,
        legacyArtworkCount: document.querySelectorAll('.task-sketch-illustration,.task-sketch-stack').length,
        pathCount: heroCelestialPath ? heroCelestialPath.querySelectorAll('path').length : 0,
        starCount: heroCelestialIllustration ? heroCelestialIllustration.querySelectorAll('.hero-celestial-stars i').length : 0,
        streakCount: heroCelestialIllustration ? heroCelestialIllustration.querySelectorAll('.hero-celestial-streaks i').length : 0,
        cloudCount: heroCelestialIllustration ? heroCelestialIllustration.querySelectorAll('.hero-celestial-cloud').length : 0,
        visibleSize: Boolean(heroCelestialRect && heroCelestialRect.width > 0 && heroCelestialRect.height > 0 && heroCelestialBodyRect && heroCelestialBodyRect.width > 0 && heroCelestialBodyRect.height > 0),
        bodyCssWidth: heroCelestialBody ? Number.parseFloat(getComputedStyle(heroCelestialBody).width) : NaN,
        illustrationOpacity: heroCelestialStyle ? Number.parseFloat(heroCelestialStyle.opacity) : NaN,
        illustrationBackground: heroCelestialStyle ? heroCelestialStyle.backgroundImage : '',
        illustrationMask: heroCelestialStyle ? (heroCelestialStyle.maskImage || heroCelestialStyle.webkitMaskImage || '') : '',
        studioWidth: completionStudioRect ? completionStudioRect.width : 0,
        studioHeight: completionStudioRect ? completionStudioRect.height : 0,
        cardWidth: completionCardRect ? completionCardRect.width : 0,
        cardHeight: completionCardRect ? completionCardRect.height : 0,
        illustrationContained: rectContains(completionCardRect, heroCelestialRect),
        illustrationCoversCard: Boolean(completionCardRect && heroCelestialRect && heroCelestialRect.left <= completionCardRect.left + 2 && heroCelestialRect.right >= completionCardRect.right - 2 && heroCelestialRect.top <= completionCardRect.top + 2 && heroCelestialRect.bottom >= completionCardRect.bottom - 2),
        bodyContained: rectContains(heroCelestialRect, heroCelestialBodyRect),
        copyContained: rectContains(completionCardRect, completionCopyRect),
        artCoverage: completionCardRect && heroCelestialRect ? {
          width: heroCelestialRect.width / completionCardRect.width,
          height: heroCelestialRect.height / completionCardRect.height
        } : null,
        cardBackground: completionCardStyle ? completionCardStyle.backgroundImage : '',
        cardShadow: completionCardStyle ? completionCardStyle.boxShadow : '',
        cardBorderWidth: completionCardStyle ? Number.parseFloat(completionCardStyle.borderTopWidth) : NaN,
        heroPanelBackdrop: heroPanelStyle.backdropFilter || heroPanelStyle.webkitBackdropFilter || 'none',
        backdropLayersHidden: Boolean(
          commandVisual && completionScene && heroCelestialIllustration &&
          getComputedStyle(commandVisual, '::before').display === 'none' &&
          getComputedStyle(completionScene, '::before').display === 'none' &&
          getComputedStyle(heroCelestialIllustration, '::before').display === 'none' &&
          getComputedStyle(heroCelestialIllustration, '::after').display === 'none'
        ),
        normalAnimations: heroMotionNodes.map((node) => getComputedStyle(node).animationName),
        overlayCount: completionCard ? completionCard.querySelectorAll('.completion-card__topline,.hero-celestial-caption,.completion-card__charge').length : -1,
        bodyCheckCount: heroCelestialBody ? heroCelestialBody.querySelectorAll('.hero-celestial-body__check').length : -1,
        theme: completionStudio ? completionStudio.getAttribute('data-celestial-theme') || '' : '',
        body: completionStudio ? completionStudio.getAttribute('data-celestial-body') || '' : '',
        source: completionStudio ? completionStudio.getAttribute('data-celestial-source') || '' : '',
        time: renderedTime,
        expectedTheme: expectedHeroTheme.name,
        expectedBody: expectedHeroTheme.body,
        clockDelta: Math.min(rawClockDelta, (24 * 60) - rawClockDelta),
        x: completionStudio ? Number.parseFloat(completionStudio.style.getPropertyValue('--hero-celestial-x')) : NaN,
        y: completionStudio ? Number.parseFloat(completionStudio.style.getPropertyValue('--hero-celestial-y')) : NaN
      },
      forgeBlocksHidden: Boolean(forgeBlocks && forgeBlocks.hidden && forgeBlocksStyle.display === 'none' && forgeBlocksRect.width === 0 && forgeBlocksRect.height === 0),
      heatSegments,
      viewportWidth: innerWidth,
      celestialArc,
      rootOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    };
  })()`);

  assert(lab.canvasExists && lab.canvasPointerEvents === 'none', 'Productivity Lab canvas is missing or blocks pointer interaction');
  assert(lab.canvasRect && lab.canvasRect.width > 0 && lab.canvasRect.height > 0, 'Productivity Lab canvas has no visible geometry');
  assert(lab.canvasBacking && Math.abs(lab.canvasBacking.width - lab.canvasRect.width * Math.min(lab.dpr, 1.5)) <= 2, 'Productivity Lab canvas backing width does not match its capped DPR');
  assert(lab.canvasChecksum.length > 100, 'Productivity Lab canvas appears blank');
  assert(lab.completionDate.trim() && !/(?:NaN|undefined|null)/i.test(lab.completionDate), `Completion Studio date is invalid (${lab.completionDate})`);
  assert(!lab.selectedDateShort || lab.completionDate.includes(lab.selectedDateShort), `Completion Studio date does not reflect the selected day (${lab.completionDate} / ${lab.selectedDateShort})`);
  assertEqual(lab.completionDone, 0, 'Fresh selected-day tasks should begin with zero completions');
  assertEqual(lab.completionTotal, lab.selectedCount, 'Completion Studio counter does not match Selected Tasks');
  assert(lab.selectedTitles.includes(lab.completionTask), `Completion Studio featured a task outside the selected day (${lab.completionTask})`);
  assert([lab.completionState, lab.completionEyebrow, lab.completionTask, lab.completionMeta, lab.completionCardLabel].every((value) => value.trim() && !/(?:NaN|undefined|null)/i.test(value)), `Completion Studio contains invalid featured-task copy (${JSON.stringify({ state: lab.completionState, eyebrow: lab.completionEyebrow, task: lab.completionTask, meta: lab.completionMeta, label: lab.completionCardLabel })})`);
  assert(/^(?:ready|active)$/.test(lab.completionStateName), `Completion Studio has an invalid initial state (${lab.completionStateName})`);
  assert(lab.heroCelestial.sceneChildCount === 1 && lab.heroCelestial.directCardCount === 1 && lab.heroCelestial.onlyDirectCard && lab.heroCelestial.nestedInCard, `The completion studio must display one card with its celestial artwork inside it (${JSON.stringify(lab.heroCelestial)})`);
  assert(lab.heroCelestial.exists && lab.heroCelestial.illustrationHidden && lab.heroCelestial.pathFocusable === 'false' && lab.heroCelestial.pointerEvents === 'none' && lab.heroCelestial.imageCount === 0 && lab.heroCelestial.legacyArtworkCount === 0 && lab.heroCelestial.pathCount >= 3 && lab.heroCelestial.starCount >= 6 && lab.heroCelestial.streakCount >= 3 && lab.heroCelestial.cloudCount >= 2 && lab.heroCelestial.visibleSize, `The integrated hero celestial artwork is missing, interactive, rasterized, or visually incomplete (${JSON.stringify(lab.heroCelestial)})`);
  assert(lab.heroCelestial.illustrationOpacity >= 0.9 && lab.heroCelestial.cardWidth >= 500 && lab.heroCelestial.cardHeight >= 740 && lab.heroCelestial.bodyCssWidth >= 177 && lab.heroCelestial.illustrationCoversCard && lab.heroCelestial.bodyContained && lab.heroCelestial.copyContained && lab.heroCelestial.artCoverage && lab.heroCelestial.artCoverage.width >= 1 && lab.heroCelestial.artCoverage.height >= 1, `The enlarged celestial composition does not cover its hero area or contain its task details (${JSON.stringify(lab.heroCelestial)})`);
  assert(lab.heroCelestial.cardBackground === 'none' && (lab.heroCelestial.cardShadow === 'none' || !lab.heroCelestial.cardShadow) && lab.heroCelestial.cardBorderWidth === 0 && lab.heroCelestial.heroPanelBackdrop === 'none' && lab.heroCelestial.illustrationBackground === 'none' && lab.heroCelestial.illustrationMask === 'none' && lab.heroCelestial.backdropLayersHidden && lab.heroCelestial.normalAnimations.length >= 7 && lab.heroCelestial.normalAnimations.every((name) => name && name !== 'none'), `The celestial drawing is not using the page background or lost its animated objects (${JSON.stringify(lab.heroCelestial)})`);
  assert(lab.heroCelestial.overlayCount === 0 && lab.heroCelestial.bodyCheckCount === 0, `The celestial card still renders a removed overlay or sun/moon completion tick (${JSON.stringify(lab.heroCelestial)})`);
  assert(['dawn', 'morning', 'afternoon', 'sunset', 'night'].includes(lab.heroCelestial.theme) && ['sun', 'moon'].includes(lab.heroCelestial.body) && lab.heroCelestial.source === 'currentTime' && lab.heroCelestial.time && lab.heroCelestial.clockDelta <= 1 && lab.heroCelestial.theme === lab.heroCelestial.expectedTheme && lab.heroCelestial.body === lab.heroCelestial.expectedBody && Number.isFinite(lab.heroCelestial.x) && Number.isFinite(lab.heroCelestial.y), `The populated hero celestial state does not follow the browser-local clock (${JSON.stringify(lab.heroCelestial)})`);
  assert(lab.forgeBlocksHidden, 'The retired Task Forge card grid is not fully hidden');
  assertEqual(lab.heatSegments.length, 10, 'Task Forge workload meter does not contain ten segments');
  assertEqual(JSON.stringify(lab.heatSegments.map((segment) => segment.tone)), JSON.stringify(['cool', 'cool', 'steady', 'steady', 'warm', 'warm', 'hot', 'hot', 'critical', 'critical']), 'Task Forge heat segments do not expose the expected tone progression');
  const activeHeat = lab.heatSegments.filter((segment) => segment.active);
  assert(activeHeat.length > 0, 'Task Forge workload meter has no active heat segments for a populated day');
  assert(activeHeat.every((segment) => {
    const channels = segment.backgroundColor.match(/[\d.]+/g) || [];
    const alpha = channels.length > 3 ? Number(channels[3]) : 1;
    return channels.length >= 3 && alpha >= 0.99 && segment.backgroundImage === 'none' && segment.filter === 'none' && segment.backdropFilter === 'none' && segment.boxShadow === 'none' && segment.textShadow === 'none';
  }), `Active heat segments are not solid, shadow-free, blur-free colors (${JSON.stringify(activeHeat)})`);
  assert(lab.viewportWidth >= 1200, `Desktop celestial trajectory was validated below its intended breakpoint (${lab.viewportWidth}px)`);
  assert(lab.celestialArc.exists && lab.celestialArc.visibleSize && /trajectory/i.test(lab.celestialArc.label) && lab.celestialArc.orbitCount === 1 && lab.celestialArc.pathCount === 1 && lab.celestialArc.orbitHidden && lab.celestialArc.orbitPointerEvents === 'none' && lab.celestialArc.imageCount === 0, `The workshop does not contain exactly one original, accessible shared arc (${JSON.stringify(lab.celestialArc)})`);
  assertEqual(lab.celestialArc.markerLive, 'polite', 'The shared trajectory marker layer is not an aria-live polite region');
  assertEqual(lab.celestialArc.markerSize, lab.celestialArc.expectedMarkerSize, 'The rendered celestial marker size does not match its task-count utility');
  assertEqual(lab.celestialArc.markers.length, lab.selectedCount, 'The shared arc does not contain one celestial marker per selected-day task');
  assertEqual(new Set(lab.celestialArc.markers.map((marker) => `${marker.seriesId}:${marker.occurrenceDate}`)).size, lab.celestialArc.markers.length, 'The shared arc contains duplicate task occurrences');
  assert(lab.celestialArc.markers.every((marker) => marker.tag === 'BUTTON' && marker.type === 'button' && marker.bodyHidden && marker.numberHidden && marker.timeHidden && marker.detailHidden && marker.bodyPointerEvents === 'none' && marker.timezone && marker.state && Number.isFinite(marker.x) && Number.isFinite(marker.y) && marker.width > 0 && marker.height > 0 && /open in day planner/i.test(marker.label)), `A shared-arc marker is inaccessible or misplaced (${JSON.stringify(lab.celestialArc.markers)})`);
  assert(lab.celestialArc.markers.filter((marker) => marker.source === 'allDay').every((marker) => marker.theme === 'cycle' && marker.body === 'cycle' && marker.time === 'all-day' && /all day/i.test(marker.label)), `An all-day arc marker lost its split sun/moon treatment or text alternative (${JSON.stringify(lab.celestialArc.markers)})`);
  assert(
    lab.celestialArc.markers.some((marker) => marker.time === '11:30' && marker.theme === 'morning' && marker.body === 'sun' && marker.source === 'startTime') &&
    lab.celestialArc.markers.some((marker) => marker.time === '13:00' && marker.theme === 'afternoon' && marker.body === 'sun' && marker.source === 'startTime') &&
    lab.celestialArc.markers.some((marker) => marker.time === '17:00' && marker.theme === 'sunset' && marker.body === 'sun' && marker.source === 'startTime') &&
    lab.celestialArc.markers.some((marker) => marker.time === '20:00' && marker.theme === 'night' && marker.body === 'moon' && marker.source === 'startTime'),
    `Timed tasks are missing from the shared trajectory (${JSON.stringify(lab.celestialArc.markers)})`
  );
  const timedMarkers = lab.celestialArc.markers.filter((marker) => marker.source === 'startTime').sort((left, right) => left.time.localeCompare(right.time));
  const allDayMarkerCount = lab.celestialArc.markers.filter((marker) => marker.source === 'allDay').length;
  assert(timedMarkers.every((marker, index) => index === 0 || marker.x > timedMarkers[index - 1].x), `Timed markers are not positioned chronologically (${JSON.stringify(timedMarkers.map((marker) => ({ time: marker.time, x: marker.x, y: marker.y })))})`);
  assertEqual(new Set(lab.celestialArc.markers.map((marker) => `${marker.x}:${marker.y}`)).size, lab.celestialArc.markers.length, 'Collision handling left two celestial markers at the same position');
  assert(lab.celestialArc.summary.includes(`${lab.selectedCount} tasks`) && lab.celestialArc.summary.includes(`${timedMarkers.length} timed`) && lab.celestialArc.summary.includes(`${allDayMarkerCount} all-day`), `The shared trajectory summary does not describe its task mix (${lab.celestialArc.summary})`);
  assert(lab.rootOverflow <= 2, `Productivity Lab causes ${lab.rootOverflow}px of document overflow`);
  await client.screenshot(`${screenshotDirectory}/tasks-productivity-light.png`);

  await client.evaluate(`(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    document.getElementById('section-task-forge').scrollIntoView({ block: 'start', behavior: 'auto' });
  })()`);
  await wait(1000);
  await client.screenshot(`${screenshotDirectory}/tasks-forge-light.png`);

  const visibleCelestial = await client.evaluate(`document.getElementById('celestialDayArc').classList.contains('is-celestial-visible')`);
  assert(visibleCelestial, 'IntersectionObserver did not activate the shared celestial trajectory');

  await client.evaluate(`window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' })`);
  await wait(280);
  const offscreen = await client.evaluate(`(() => {
    const arc = document.getElementById('celestialDayArc');
    const animated = arc ? arc.querySelectorAll('.celestial-arc-marker,.celestial-body__rays,.celestial-body__orb') : [];
    return {
      arcVisible: Boolean(arc && arc.classList.contains('is-celestial-visible')),
      paused: Array.from(animated).every((node) => getComputedStyle(node).animationPlayState === 'paused')
    };
  })()`);
  assert(!offscreen.arcVisible && offscreen.paused, `Off-screen celestial motion did not pause (${JSON.stringify(offscreen)})`);
  await client.evaluate(`document.getElementById('section-task-forge').scrollIntoView({ block: 'start', behavior: 'auto' })`);
  await wait(280);

  const searchState = await client.evaluate(`(() => {
    const input = document.getElementById('taskSearch');
    const readHeroScene = () => {
      const studio = document.getElementById('heroCompletionStudio');
      return {
        theme: studio ? studio.getAttribute('data-celestial-theme') || '' : '',
        body: studio ? studio.getAttribute('data-celestial-body') || '' : '',
        source: studio ? studio.getAttribute('data-celestial-source') || '' : '',
        time: studio ? studio.getAttribute('data-celestial-time') || '' : ''
      };
    };
    const completionBefore = (document.getElementById('heroCompletionCounter') || {}).textContent || '';
    const featuredBefore = (document.getElementById('heroCompletionTask') || {}).textContent || '';
    const heroBefore = readHeroScene();
    input.value = ${JSON.stringify(titles.halfHour)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const filteredMarkers = document.querySelectorAll('#celestialArcMarkers .celestial-arc-marker').length;
    const filteredArcSummary = (document.getElementById('celestialArcSummary') || {}).textContent || '';
    const filteredSelected = document.querySelectorAll('#selectedDayList .tasks-list-item').length;
    const filteredCompletionCounter = (document.getElementById('heroCompletionCounter') || {}).textContent || '';
    const filteredFeaturedTask = (document.getElementById('heroCompletionTask') || {}).textContent || '';
    const filteredCompletionState = (document.getElementById('heroCompletionStudio') || {}).getAttribute('data-completion-state') || '';
    const filteredCompletionEyebrow = (document.getElementById('heroCompletionEyebrow') || {}).textContent || '';
    const filteredCompletionMeta = (document.getElementById('heroCompletionMeta') || {}).textContent || '';
    const filteredHero = readHeroScene();
    const now = new Date();
    const nowMinutes = (now.getHours() * 60) + now.getMinutes();
    const renderedMinutes = window.TasksCelestial.parseTime(filteredHero.time);
    const rawClockDelta = renderedMinutes === null ? Infinity : Math.abs(renderedMinutes - nowMinutes);
    const expectedHero = window.TasksCelestial.getCelestialTheme(filteredHero.time, window.TasksCelestial.timezone);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const restoredMarkers = document.querySelectorAll('#celestialArcMarkers .celestial-arc-marker').length;
    const restoredCompletion = (document.getElementById('heroCompletionCounter') || {}).textContent || '';
    const restoredFeatured = (document.getElementById('heroCompletionTask') || {}).textContent || '';
    const restoredHero = readHeroScene();
    return {
      filteredMarkers,
      filteredArcSummary,
      filteredSelected,
      filteredCompletionCounter,
      filteredFeaturedTask,
      filteredCompletionState,
      filteredCompletionEyebrow,
      filteredCompletionMeta,
      heroBefore,
      filteredHero,
      restoredHero,
      expectedHero: { theme: expectedHero.name, body: expectedHero.body },
      clockDelta: Math.min(rawClockDelta, (24 * 60) - rawClockDelta),
      completionBefore,
      featuredBefore,
      restoredMarkers,
      restoredCompletion,
      restoredFeatured
    };
  })()`);
  assertEqual(searchState.filteredMarkers, 1, 'Celestial trajectory search did not isolate the matching occurrence');
  assert(/1 task\b/i.test(searchState.filteredArcSummary) && /1 timed/i.test(searchState.filteredArcSummary), `Celestial trajectory search did not update its summary (${searchState.filteredArcSummary})`);
  assertEqual(searchState.filteredSelected, 1, 'Selected Tasks search did not isolate the matching occurrence');
  assert(/^0\s*\/\s*1$/.test(searchState.filteredCompletionCounter.trim()), `Completion Studio search did not update its counter (${searchState.filteredCompletionCounter})`);
  assertEqual(searchState.filteredFeaturedTask.trim(), titles.halfHour, 'Completion Studio search did not feature the matching task');
  assert(/^(?:ready|active)$/.test(searchState.filteredCompletionState) && searchState.filteredCompletionEyebrow.trim() && searchState.filteredCompletionMeta.trim(), `Completion Studio search produced incomplete copy (${JSON.stringify(searchState)})`);
  assert(searchState.filteredHero.source === 'currentTime' && searchState.filteredHero.time && searchState.clockDelta <= 1 && searchState.filteredHero.theme === searchState.expectedHero.theme && searchState.filteredHero.body === searchState.expectedHero.body, `The filtered hero no longer follows the current browser-local clock (${JSON.stringify(searchState)})`);
  assert(followsSameLiveClock(searchState.heroBefore, searchState.filteredHero) && followsSameLiveClock(searchState.filteredHero, searchState.restoredHero), `Task filtering changed the clock-driven hero background (${JSON.stringify(searchState)})`);
  assertEqual(searchState.restoredMarkers, lab.selectedCount, 'Clearing search did not restore all shared-trajectory markers');
  assertEqual(searchState.restoredCompletion, searchState.completionBefore, 'Clearing search did not restore the Completion Studio counter');
  assertEqual(searchState.restoredFeatured, searchState.featuredBefore, 'Clearing search did not restore the Completion Studio featured task');

  await validateHeroClockScene(client, titles.sunset, 'tasks-celestial-current-time-sunset-task.png');
  await validateHeroClockScene(client, titles.night, 'tasks-celestial-current-time-night-task.png');

  const markerClicked = await client.evaluate(`(() => {
    const marker = document.querySelector(${JSON.stringify(`#celestialArcMarkers [data-series-id="${halfHourTask.id}"]`)});
    if (!marker) return false;
    marker.click();
    return true;
  })()`);
  const markerRouted = markerClicked && await waitFor(client, `Boolean(document.querySelector(${JSON.stringify(`#tasksCalendarViewport [data-series-id="${halfHourTask.id}"].is-forge-highlight`)}))`, 1800);
  assert(markerClicked && markerRouted, 'The shared celestial marker did not route its task into the Day planner');
  const routed = await client.evaluate(`(() => {
    const tab = document.getElementById('taskViewDay');
    const task = document.querySelector(${JSON.stringify(`#tasksCalendarViewport [data-series-id="${halfHourTask.id}"].is-forge-highlight`)});
    return Boolean(tab && tab.classList.contains('is-active') && tab.getAttribute('aria-selected') === 'true' && task);
  })()`);
  assert(routed, 'The shared celestial marker did not switch to Day view with a planner highlight');

  const completion = await client.evaluate(`(() => {
    const readCounter = () => {
      const text = (document.getElementById('heroCompletionCounter') || {}).textContent || '';
      const parts = text.split('/').map((part) => Number(part.trim()));
      return { text, done: parts.length === 2 ? parts[0] : NaN, total: parts.length === 2 ? parts[1] : NaN };
    };
    const readStudio = () => ({
      counter: readCounter(),
      task: (document.getElementById('heroCompletionTask') || {}).textContent || '',
      state: (document.getElementById('heroCompletionState') || {}).textContent || '',
      stateName: (document.getElementById('heroCompletionStudio') || {}).getAttribute('data-completion-state') || '',
      eyebrow: (document.getElementById('heroCompletionEyebrow') || {}).textContent || '',
      meta: (document.getElementById('heroCompletionMeta') || {}).textContent || '',
      heroTheme: (document.getElementById('heroCompletionStudio') || {}).getAttribute('data-celestial-theme') || '',
      heroBody: (document.getElementById('heroCompletionStudio') || {}).getAttribute('data-celestial-body') || '',
      heroSource: (document.getElementById('heroCompletionStudio') || {}).getAttribute('data-celestial-source') || '',
      heroTime: (document.getElementById('heroCompletionStudio') || {}).getAttribute('data-celestial-time') || '',
      heroCheckCount: document.querySelectorAll('#heroCelestialBody .hero-celestial-body__check').length
    });
    const before = readStudio();
    let item = document.querySelector(${JSON.stringify(`#selectedDayList [data-series-id="${halfHourTask.id}"]`)});
    const toggle = item && item.querySelector('[data-action="toggle"]');
    if (!toggle) return { before, after: before, final: before, restored: false };
    toggle.click();
    const after = readStudio();
    const completedMarker = document.querySelector(${JSON.stringify(`#celestialArcMarkers [data-series-id="${halfHourTask.id}"]`)});
    const markerBody = completedMarker && completedMarker.querySelector('.celestial-body');
    const feedback = {
      justCompleted: Boolean(completedMarker && completedMarker.classList.contains('just-completed')),
      isCompleted: Boolean(completedMarker && completedMarker.classList.contains('is-completed')),
      theme: completedMarker ? completedMarker.dataset.celestialTheme || '' : '',
      time: completedMarker ? completedMarker.dataset.celestialTime || '' : '',
      state: completedMarker ? completedMarker.dataset.forgeState || '' : '',
      markerAnimation: markerBody ? getComputedStyle(markerBody).animationName : 'none'
    };
    item = document.querySelector(${JSON.stringify(`#selectedDayList [data-series-id="${halfHourTask.id}"]`)});
    const restoreToggle = item && item.querySelector('[data-action="toggle"]');
    if (restoreToggle) restoreToggle.click();
    return { before, after, feedback, restored: Boolean(restoreToggle), final: readStudio() };
  })()`);
  assert(completion.restored, 'The completed task could not be restored for the remaining interaction checks');
  assertEqual(completion.after.counter.done, completion.before.counter.done + 1, 'Completion Studio counter did not increment after completing a task');
  assertEqual(completion.after.counter.total, completion.before.counter.total, 'Completion Studio total changed after completing a task');
  assertEqual(completion.after.task.trim(), titles.halfHour, 'Completion Studio did not feature the newly completed task');
  assert(completion.after.state.trim() === 'Checked off' && completion.after.stateName === 'complete' && /small win/i.test(completion.after.eyebrow) && completion.after.meta.trim(), `Celestial completion studio did not enter its completed state (${JSON.stringify(completion.after)})`);
  assert(completion.feedback.justCompleted && completion.feedback.isCompleted && completion.feedback.state === 'completed' && completion.feedback.markerAnimation !== 'none', `The shared-arc marker did not receive completion feedback (${JSON.stringify(completion.feedback)})`);
  assert(completion.feedback.theme === 'morning' && completion.feedback.time === '11:30', `Completing a task changed its scheduled celestial identity (${JSON.stringify(completion.feedback)})`);
  assert(completion.after.heroCheckCount === 0, `Completing a task placed a forbidden tick on the background sun/moon (${JSON.stringify(completion.after)})`);
  assert(completion.after.heroSource === 'currentTime' && clockMinuteDelta(completion.before.heroTime, completion.after.heroTime) <= 1, `Completing a task changed the live-clock celestial background (${JSON.stringify(completion)})`);
  assertEqual(completion.final.counter.text, completion.before.counter.text, 'Restoring the task did not restore the Completion Studio counter');
  assertEqual(completion.final.task, completion.before.task, 'Restoring the task did not restore the Completion Studio featured task');
  assertEqual(completion.final.stateName, completion.before.stateName, 'Restoring the task did not restore the Completion Studio state');

  const themeBefore = await client.evaluate(`(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    tasks: localStorage.getItem('site-tasks-v1'),
    canvas: document.getElementById('tasksLabCanvas').toDataURL().slice(-512),
    completionCounter: (document.getElementById('heroCompletionCounter') || {}).textContent || '',
    completionTask: (document.getElementById('heroCompletionTask') || {}).textContent || '',
    completionCardBackground: getComputedStyle(document.getElementById('heroCompletionCard')).backgroundImage,
    completionCardAnimation: getComputedStyle(document.getElementById('heroCompletionCard')).animationName,
    celestialBackground: getComputedStyle(document.getElementById('heroCelestialIllustration')).backgroundImage,
    celestialAnimation: getComputedStyle(document.getElementById('heroCelestialIllustration')).animationName,
    celestialMask: getComputedStyle(document.getElementById('heroCelestialIllustration')).maskImage || getComputedStyle(document.getElementById('heroCelestialIllustration')).webkitMaskImage,
    celestialDisplay: getComputedStyle(document.getElementById('heroCelestialIllustration')).display,
    celestialOpacity: Number.parseFloat(getComputedStyle(document.getElementById('heroCelestialIllustration')).opacity)
  }))()`);
  await client.evaluate(`document.querySelector('.theme-toggle-btn').click()`);
  const darkReady = await waitFor(client, `document.documentElement.getAttribute('data-theme') === 'dark'`);
  assert(darkReady, 'Theme toggle did not switch Tasks to dark mode');
  await wait(360);
  const themeDark = await client.evaluate(`(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    tasks: localStorage.getItem('site-tasks-v1'),
    canvas: document.getElementById('tasksLabCanvas').toDataURL().slice(-512),
    markerCount: document.querySelectorAll('#celestialArcMarkers .celestial-arc-marker').length,
    orbitCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit').length,
    pathCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit path').length,
    forgeHidden: (() => {
      const forge = document.getElementById('taskForgeBlocks');
      const rect = forge && forge.getBoundingClientRect();
      return Boolean(forge && forge.hidden && getComputedStyle(forge).display === 'none' && rect.width === 0 && rect.height === 0);
    })(),
    completionCounter: (document.getElementById('heroCompletionCounter') || {}).textContent || '',
    completionTask: (document.getElementById('heroCompletionTask') || {}).textContent || '',
    completionState: (document.getElementById('heroCompletionState') || {}).textContent || '',
    completionCardBackground: getComputedStyle(document.getElementById('heroCompletionCard')).backgroundImage,
    completionCardAnimation: getComputedStyle(document.getElementById('heroCompletionCard')).animationName,
    celestialBackground: getComputedStyle(document.getElementById('heroCelestialIllustration')).backgroundImage,
    celestialAnimation: getComputedStyle(document.getElementById('heroCelestialIllustration')).animationName,
    celestialMask: getComputedStyle(document.getElementById('heroCelestialIllustration')).maskImage || getComputedStyle(document.getElementById('heroCelestialIllustration')).webkitMaskImage,
    celestialDisplay: getComputedStyle(document.getElementById('heroCelestialIllustration')).display,
    celestialOpacity: Number.parseFloat(getComputedStyle(document.getElementById('heroCelestialIllustration')).opacity)
  }))()`);
  assertEqual(themeDark.tasks, themeBefore.tasks, 'Theme switch changed saved tasks');
  assert(themeDark.canvas !== themeBefore.canvas, 'Productivity Lab canvas did not redraw for dark mode');
  assert(themeDark.markerCount === lab.selectedCount && themeDark.orbitCount === 1 && themeDark.pathCount === 1 && themeDark.forgeHidden && themeDark.completionCounter.trim() && themeDark.completionTask.trim() && themeDark.completionState.trim(), 'The shared celestial trajectory or Completion Studio disappeared in dark mode');
  assertEqual(themeDark.completionCounter, themeBefore.completionCounter, 'Theme switch changed the Completion Studio counter');
  assertEqual(themeDark.completionTask, themeBefore.completionTask, 'Theme switch changed the Completion Studio featured task');
  assert(themeBefore.completionCardBackground === 'none' && themeDark.completionCardBackground === 'none' && themeBefore.completionCardAnimation === 'none' && themeDark.completionCardAnimation === 'none' && themeBefore.celestialBackground === 'none' && themeDark.celestialBackground === 'none' && themeBefore.celestialAnimation === 'none' && themeDark.celestialAnimation === 'none' && themeBefore.celestialMask === 'none' && themeDark.celestialMask === 'none' && themeBefore.celestialDisplay !== 'none' && themeDark.celestialDisplay !== 'none' && themeBefore.celestialOpacity >= 0.9 && themeDark.celestialOpacity >= 0.9, `The celestial drawing does not inherit the page background in both themes (${JSON.stringify({ light: themeBefore, dark: themeDark })})`);
  await client.evaluate(`window.scrollTo({ top: 0, behavior: 'auto' })`);
  await wait(520);
  await client.screenshot(`${screenshotDirectory}/tasks-productivity-dark.png`);
  await validateHeroClockScene(client, titles.sunset, 'tasks-celestial-current-time-sunset-task-dark.png');
  await validateHeroClockScene(client, titles.night, 'tasks-celestial-current-time-night-task-dark.png');
  await client.evaluate(`(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    document.getElementById('section-task-forge').scrollIntoView({ block: 'start', behavior: 'auto' });
  })()`);
  await wait(700);
  await client.screenshot(`${screenshotDirectory}/tasks-forge-dark.png`);
  await client.evaluate(`document.querySelector('.theme-toggle-btn').click()`);
  assert(await waitFor(client, `document.documentElement.getAttribute('data-theme') === 'light'`), 'Theme toggle did not return Tasks to light mode');

  await client.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: 'light' },
      { name: 'prefers-reduced-motion', value: 'reduce' }
    ]
  });
  await client.evaluate(`window.scrollTo({ top: window.scrollY, behavior: 'auto' })`);
  await wait(700);
  const reducedA = await client.evaluate(`document.getElementById('tasksLabCanvas').toDataURL()`);
  await wait(320);
  const reducedB = await client.evaluate(`document.getElementById('tasksLabCanvas').toDataURL()`);
  const reducedStyle = await client.evaluate(`(() => {
    const marker = document.querySelector('#celestialArcMarkers .celestial-arc-marker');
    const body = marker && marker.querySelector('.celestial-body');
    const reveal = document.querySelector('[data-lab-reveal]');
    const wasCompleting = document.body.classList.contains('is-task-completing');
    document.body.classList.add('is-task-completing');
    const heroMotionNodes = Array.from(document.querySelectorAll([
      '#heroCompletionCard',
      '#heroCelestialIllustration',
      '#heroCelestialIllustration .hero-celestial-aurora',
      '#heroCelestialIllustration .hero-celestial-cloud',
      '#heroCelestialIllustration .hero-celestial-stars i',
      '#heroCelestialIllustration .hero-celestial-streaks i',
      '#heroCelestialBody',
      '#heroCelestialBody .hero-celestial-body__rays',
      '#heroCelestialBody .hero-celestial-body__orb',
      '#heroCelestialIllustration .hero-celestial-path__main'
    ].join(',')));
    const result = {
      matches: matchMedia('(prefers-reduced-motion: reduce)').matches,
      revealAnimation: reveal ? getComputedStyle(reveal).animationName : '',
      revealTransition: reveal ? getComputedStyle(reveal).transitionDuration : '',
      scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
      markerAnimation: marker ? getComputedStyle(marker).animationName : '',
      markerTransition: marker ? getComputedStyle(marker).transitionDuration : '',
      bodyTransition: body ? getComputedStyle(body).transitionDuration : '',
      celestialAnimations: Array.from(document.querySelectorAll('#celestialDayArc .celestial-body__rays, #celestialDayArc .celestial-body__orb')).map((node) => getComputedStyle(node).animationName),
      heroMotionCount: heroMotionNodes.length,
      heroAnimations: heroMotionNodes.map((node) => getComputedStyle(node).animationName),
      heroTransitions: heroMotionNodes.map((node) => getComputedStyle(node).transitionDuration)
    };
    if (!wasCompleting) document.body.classList.remove('is-task-completing');
    return result;
  })()`);
  assert(reducedStyle.matches && reducedA === reducedB, 'Reduced-motion mode did not stop ambient canvas animation');
  assert(reducedStyle.scrollBehavior === 'auto' && reducedStyle.revealAnimation === 'none' && /^(?:0s|0\.0*1ms)/.test(reducedStyle.revealTransition), `Reduced-motion page transitions remain active (${JSON.stringify(reducedStyle)})`);
  assert(reducedStyle.markerAnimation === 'none' && /^(?:0s|0\.0*1ms)/.test(reducedStyle.markerTransition) && /^(?:0s|0\.0*1ms)/.test(reducedStyle.bodyTransition) && reducedStyle.celestialAnimations.every((name) => name === 'none'), `Reduced-motion mode did not stop celestial movement (${JSON.stringify(reducedStyle)})`);
  assert(reducedStyle.heroMotionCount >= 16 && reducedStyle.heroAnimations.every((name) => name === 'none') && reducedStyle.heroTransitions.every((durations) => durations.split(',').every((duration) => Number.parseFloat(duration) === 0)), `Reduced-motion mode did not stop the integrated celestial task-card animation (${JSON.stringify(reducedStyle)})`);
  await client.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: 'light' },
      { name: 'prefers-reduced-motion', value: 'no-preference' }
    ]
  });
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
    // Chrome may already have closed the target after a navigation failure.
  }
}

async function connectTarget(target) {
  if (typeof WebSocket === 'undefined') {
    throw new Error('This validator requires a Node.js release with the global WebSocket API (Node 22+ recommended).');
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

  function send(method, params = {}) {
    requestId += 1;
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  }

  function once(method, timeout = 8000) {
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
      const details = response.exceptionDetails;
      const description = details.exception && details.exception.description;
      throw new Error(description || details.text || 'Browser evaluation failed');
    }
    return response.result && response.result.value;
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

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false
  });
  await send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: 'light' },
      { name: 'prefers-reduced-motion', value: 'no-preference' }
    ]
  });
  const bootScript = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      try {
        localStorage.removeItem('site-tasks-v1');
        localStorage.removeItem('site-task-notified-v1');
        localStorage.removeItem('site-day-types-v1');
        localStorage.setItem('site-theme', 'light');
        localStorage.setItem('site-theme-override', JSON.stringify({
          theme: 'light',
          expiresAt: Date.now() + 3600000
        }));
      } catch (error) {}
    })();`
  });

  return { socket, send, evaluate, navigate, screenshot, exceptions, consoleErrors, bootScriptId: bootScript.identifier };
}

async function waitFor(client, expression, timeout = 7000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    if (await client.evaluate(expression)) return true;
    await wait(80);
  }
  return false;
}

async function selectView(client, view) {
  const clicked = await client.evaluate(`(() => {
    const tab = document.querySelector('.tasks-view-tab[data-view=${JSON.stringify(view)}]');
    if (!tab) return false;
    tab.click();
    return true;
  })()`);
  assert(clicked, `Could not click the ${view} view tab`);
  if (!clicked) return false;
  const ready = await waitFor(client, `(() => {
    const tab = document.querySelector('.tasks-view-tab[data-view=${JSON.stringify(view)}]');
    return Boolean(tab && (tab.classList.contains('is-active') || tab.getAttribute('aria-current') === 'true'));
  })()`);
  assert(ready, `${view} view did not become active after its tab was clicked`);
  await wait(260);
  return ready;
}

async function createTask(client, title, dateKey, repeat, custom = null) {
  const result = await client.evaluate(`(() => {
    function setCustomRecurrence(custom) {
      const interval = document.getElementById('taskRepeatInterval');
      const unit = document.getElementById('taskRepeatUnit');
      const panel = document.getElementById('taskRepeatCustom');
      if (!interval || !unit || !panel || panel.hidden || interval.disabled || unit.disabled) return false;
      interval.value = String(custom.interval);
      interval.dispatchEvent(new Event('input', { bubbles: true }));
      interval.dispatchEvent(new Event('change', { bubbles: true }));
      unit.value = custom.unit;
      unit.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    const form = document.getElementById('taskForm');
    const title = document.getElementById('taskTitle');
    const date = document.getElementById('taskDate');
    const allDay = document.getElementById('taskAllDay');
    const repeatInput = document.getElementById('taskRepeat');
    const repeatButton = document.querySelector('[data-repeat=${JSON.stringify(repeat)}]');
    if (!form || !title || !date || !allDay || !repeatInput || !repeatButton) {
      return { ok: false, reason: 'required form control missing' };
    }

    title.value = ${JSON.stringify(title)};
    title.dispatchEvent(new Event('input', { bubbles: true }));
    date.value = ${JSON.stringify(dateKey)};
    date.dispatchEvent(new Event('input', { bubbles: true }));
    date.dispatchEvent(new Event('change', { bubbles: true }));
    allDay.checked = true;
    allDay.dispatchEvent(new Event('change', { bubbles: true }));
    repeatButton.click();
    if (${JSON.stringify(custom)} && !setCustomRecurrence(${JSON.stringify(custom)})) return { ok: false, reason: 'Custom recurrence controls are missing or inactive' };
    if (repeatInput.value !== ${JSON.stringify(repeat)}) {
      return { ok: false, reason: 'repeat choice did not update hidden/select value', value: repeatInput.value };
    }
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return { ok: true };
  })()`);
  assert(result && result.ok, `Could not create ${repeat} task ${title}: ${result && result.reason ? result.reason : 'unknown error'}`);
  if (!result || !result.ok) return null;

  const saved = await waitFor(client, `(() => {
    try {
      return JSON.parse(localStorage.getItem('site-tasks-v1') || '[]').some((task) =>
        task.title === ${JSON.stringify(title)} && task.repeat === ${JSON.stringify(repeat)}
      );
    } catch (error) { return false; }
  })()`);
  assert(saved, `${repeat} task ${title} was not saved`);
  if (!saved) return null;

  return client.evaluate(`(() => {
    const task = JSON.parse(localStorage.getItem('site-tasks-v1') || '[]').find((entry) =>
      entry.title === ${JSON.stringify(title)}
    );
    return task || null;
  })()`);
}

async function createTimedTask(client, title, dateKey, repeat, startTime, endTime, laneValue = 'crw-ii', taskTypeValue = 'billable', custom = null) {
  const result = await client.evaluate(`(() => {
    const form = document.getElementById('taskForm');
    const title = document.getElementById('taskTitle');
    const date = document.getElementById('taskDate');
    const allDay = document.getElementById('taskAllDay');
    const start = document.getElementById('taskStartTime');
    const end = document.getElementById('taskEndTime');
    const lane = document.getElementById('taskLane');
    const taskType = document.getElementById('taskType');
    const repeatButton = document.querySelector('[data-repeat=${JSON.stringify(repeat)}]');
    if (!form || !title || !date || !allDay || !start || !end || !lane || !taskType || !repeatButton) {
      return { ok: false, reason: 'required timed form control missing' };
    }

    title.value = ${JSON.stringify(title)};
    date.value = ${JSON.stringify(dateKey)};
    allDay.checked = false;
    allDay.dispatchEvent(new Event('change', { bubbles: true }));
    start.value = ${JSON.stringify(startTime)};
    end.value = ${JSON.stringify(endTime)};
    lane.value = ${JSON.stringify(laneValue)};
    lane.dispatchEvent(new Event('change', { bubbles: true }));
    taskType.value = ${JSON.stringify(taskTypeValue)};
    repeatButton.click();
    const custom = ${JSON.stringify(custom)};
    if (custom) {
      const interval = document.getElementById('taskRepeatInterval');
      const unit = document.getElementById('taskRepeatUnit');
      if (!interval || !unit || interval.disabled || unit.disabled) return { ok: false, reason: 'Custom recurrence controls are inactive' };
      interval.value = String(custom.interval);
      interval.dispatchEvent(new Event('input', { bubbles: true }));
      interval.dispatchEvent(new Event('change', { bubbles: true }));
      unit.value = custom.unit;
      unit.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return { ok: true };
  })()`);
  assert(result && result.ok, `Could not create half-hour task ${title}: ${result && result.reason ? result.reason : 'unknown error'}`);
  if (!result || !result.ok) return null;

  const saved = await waitFor(client, `(() => {
    try {
      return JSON.parse(localStorage.getItem('site-tasks-v1') || '[]').some((task) =>
        task.title === ${JSON.stringify(title)} && task.startTime === ${JSON.stringify(startTime)} && task.endTime === ${JSON.stringify(endTime)}
      );
    } catch (error) { return false; }
  })()`);
  assert(saved, `Half-hour task ${title} was not saved`);
  if (!saved) return null;

  return client.evaluate(`JSON.parse(localStorage.getItem('site-tasks-v1') || '[]').find((task) => task.title === ${JSON.stringify(title)}) || null`);
}

async function inspectView(client, view) {
  return client.evaluate(`(() => {
    const visible = (node) => {
      if (!node || node.hidden) return false;
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const tab = document.querySelector('.tasks-view-tab[data-view=${JSON.stringify(view)}]');
    const schedule = document.getElementById('tasksScheduleView');
    const month = document.getElementById('tasksMonthView');
    return {
      active: Boolean(tab && (tab.classList.contains('is-active') || tab.getAttribute('aria-current') === 'true')),
      scheduleVisible: visible(schedule),
      monthVisible: visible(month),
      dayHeaders: document.querySelectorAll('#tasksScheduleView .tasks-day-head[data-date]').length,
      monthCells: document.querySelectorAll('#tasksMonthGrid .tasks-month-cell[data-date]').length,
      periodLabel: (document.getElementById('weekRangeLabel') || {}).textContent || '',
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    };
  })()`);
}

async function occurrenceCount(client, containerSelector, seriesId) {
  return client.evaluate(`document.querySelectorAll(${JSON.stringify(`${containerSelector} [data-series-id="${seriesId}"]`)}).length`);
}

async function navigatePeriodAndReturn(client, view, expectedSeries) {
  const clickedToday = await client.evaluate(`(() => {
    const button = document.getElementById('todayWeekBtn');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(clickedToday, `${view} view has no working Today control`);
  await wait(260);
  const before = await client.evaluate(`(document.getElementById('weekRangeLabel') || {}).textContent || ''`);
  const clickedNext = await client.evaluate(`(() => {
    const button = document.getElementById('nextWeekBtn');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(clickedNext, `${view} view has no working next-period control`);
  await wait(320);
  const after = await client.evaluate(`(document.getElementById('weekRangeLabel') || {}).textContent || ''`);
  assert(Boolean(before.trim()) && Boolean(after.trim()) && before !== after, `${view} next-period control did not change the period label`);

  if (expectedSeries) {
    const container = view === 'month' ? '#tasksMonthView' : '#tasksScheduleView';
    const count = await occurrenceCount(client, container, expectedSeries.id);
    assert(count >= expectedSeries.minimum, `${view} next period rendered ${count} ${expectedSeries.label} occurrences; expected at least ${expectedSeries.minimum}`);
  }

  const clickedPrevious = await client.evaluate(`(() => {
    const button = document.getElementById('prevWeekBtn');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(clickedPrevious, `${view} view has no working previous-period control`);
  await wait(320);
  const returned = await client.evaluate(`(document.getElementById('weekRangeLabel') || {}).textContent || ''`);
  assertEqual(returned, before, `${view} previous-period control did not return to the original period`);
}

async function validateAnchoredTimePicker(client, viewportLabel) {
  await client.evaluate(`document.getElementById('taskTimeGrid').scrollIntoView({ block: 'center', behavior: 'auto' })`);
  await wait(220);

  for (const field of ['start', 'end']) {
    await client.evaluate(`document.getElementById(${JSON.stringify(field === 'start' ? 'taskStartTimeTrigger' : 'taskEndTimeTrigger')}).click()`);
    await wait(420);
    const picker = await client.evaluate(`(() => {
      const field = ${JSON.stringify(field)};
      const trigger = document.getElementById(field === 'start' ? 'taskStartTimeTrigger' : 'taskEndTimeTrigger');
      const modal = document.getElementById('timePickerModal');
      const dialog = modal && modal.querySelector('.tasks-time-dialog');
      if (!trigger || !modal || !dialog) return { exists: false };
      const triggerRect = trigger.getBoundingClientRect();
      const modalRect = modal.getBoundingClientRect();
      const dialogRect = dialog.getBoundingClientRect();
      const placement = modal.getAttribute('data-time-placement') || '';
      const anchor = modal.getAttribute('data-time-anchor') || '';
      const distance = placement === 'right' ? Math.abs(dialogRect.left - triggerRect.right) :
        placement === 'left' ? Math.abs(dialogRect.right - triggerRect.left) :
        placement === 'above' ? Math.abs(dialogRect.bottom - triggerRect.top) :
        Math.abs(dialogRect.top - triggerRect.bottom);
      return {
        exists: true,
        anchor,
        placement,
        distance,
        modalPosition: getComputedStyle(modal).position,
        dialogPosition: getComputedStyle(dialog).position,
        expanded: trigger.getAttribute('aria-expanded'),
        title: (document.getElementById('timePickerTitle') || {}).textContent || '',
        viewport: { width: innerWidth, height: innerHeight },
        modalRect: { left: modalRect.left, top: modalRect.top, right: modalRect.right, bottom: modalRect.bottom },
        dialogRect: { left: dialogRect.left, top: dialogRect.top, right: dialogRect.right, bottom: dialogRect.bottom }
      };
    })()`);

    assert(picker.exists && picker.anchor === field && picker.expanded === 'true' && picker.title.toLowerCase().includes(field), `${viewportLabel} ${field}-time picker did not open for its trigger (${JSON.stringify(picker)})`);
    assert(picker.modalPosition === 'fixed' && picker.dialogPosition === 'fixed' && picker.distance <= 14, `${viewportLabel} ${field}-time picker is not anchored beside its field (${JSON.stringify(picker)})`);
    assert(picker.modalRect.left <= 0 && picker.modalRect.top <= 0 && picker.modalRect.right >= picker.viewport.width && picker.modalRect.bottom >= picker.viewport.height && picker.dialogRect.left >= 0 && picker.dialogRect.top >= 0 && picker.dialogRect.right <= picker.viewport.width + 1 && picker.dialogRect.bottom <= picker.viewport.height + 1, `${viewportLabel} ${field}-time picker is outside the current viewport (${JSON.stringify(picker)})`);
    if (field === 'start') await client.screenshot(`${screenshotDirectory}/tasks-time-picker-${viewportLabel.toLowerCase()}.png`);
    await client.evaluate(`document.getElementById('timePickerCancel').click()`);
    await wait(100);
  }
}

async function recurrenceDates(client, id) {
  return client.evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(`#tasksMonthView [data-series-id="${id}"][data-occurrence-date]`)})).map((node) => node.getAttribute('data-occurrence-date')).sort()`);
}

async function selectRecurrenceDate(client, dateKey) {
  const selected = await client.evaluate(`(() => {
    const day = document.querySelector(${JSON.stringify(`.tasks-month-date[data-date="${dateKey}"]`)});
    if (!day) return false;
    day.click();
    return true;
  })()`);
  assert(selected, `Could not select recurrence date ${dateKey} from the Month calendar`);
  return selected;
}

async function editRecurrence(client, id) {
  const clicked = await client.evaluate(`(() => {
    const button = document.querySelector(${JSON.stringify(`#selectedDayList [data-series-id="${id}"] [data-action="edit"]`)});
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(clicked, `Could not edit recurring series ${id}`);
  return clicked;
}

async function recurrenceForm(client) {
  return client.evaluate(`(() => ({
    repeat: document.getElementById('taskRepeat').value,
    interval: document.getElementById('taskRepeatInterval').value,
    unit: document.getElementById('taskRepeatUnit').value,
    customHidden: document.getElementById('taskRepeatCustom').hidden,
    intervalDisabled: document.getElementById('taskRepeatInterval').disabled,
    unitDisabled: document.getElementById('taskRepeatUnit').disabled,
    summary: document.getElementById('taskRepeatSummary').textContent,
    hint: document.getElementById('taskRepeatHint').textContent,
    date: document.getElementById('taskDate').value
  }))()`);
}

async function runRecurrenceValidation() {
  const target = await createTarget();
  const client = await connectTarget(target);
  const stamp = Date.now().toString(36);
  try {
    await client.navigate(`${baseUrl}/tasks.html`);
    assert(await waitFor(client, `Boolean(document.getElementById('taskRepeatCustom') && document.getElementById('tasksMonthGrid'))`), 'The new recurrence form did not initialize');
    const choices = await client.evaluate(`Array.from(document.querySelectorAll('#taskRepeatOptions [data-repeat]')).map((node) => node.getAttribute('data-repeat'))`);
    assertEqual(JSON.stringify(choices), JSON.stringify(['none', 'weekdays', 'monthly', 'custom']), 'Task recurrence choices should be One-Time, Weekdays, Monthly, and Custom');
    const initialForm = await recurrenceForm(client);
    assert(initialForm.customHidden && initialForm.intervalDisabled && initialForm.unitDisabled, 'Inactive Custom controls should be hidden and disabled');

    for (const invalidInterval of ['', '0', '31', '1.5']) {
      const invalid = await client.evaluate(`(() => {
        document.getElementById('taskTitle').value = 'Invalid Custom interval';
        document.getElementById('taskDate').value = '2026-10-11';
        document.getElementById('taskAllDay').checked = true;
        document.getElementById('taskAllDay').dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('#taskRepeatOptions [data-repeat="custom"]').click();
        const interval = document.getElementById('taskRepeatInterval');
        interval.value = ${JSON.stringify(invalidInterval)};
        interval.dispatchEvent(new Event('input', { bubbles: true }));
        interval.dispatchEvent(new Event('change', { bubbles: true }));
        const valid = document.getElementById('taskForm').checkValidity();
        document.getElementById('taskForm').requestSubmit();
        return { value: interval.value, valid, taskCount: JSON.parse(localStorage.getItem('site-tasks-v1') || '[]').length };
      })()`);
      assert(!invalid.valid && invalid.taskCount === 0 && invalid.value === invalidInterval, `Invalid Custom interval ${JSON.stringify(invalidInterval)} should remain editable and prevent a save (${JSON.stringify(invalid)})`);
    }
    const weekdays = await createTask(client, `Weekend-start weekdays ${stamp}`, '2026-10-11', 'weekdays');
    const everyTwoDays = await createTask(client, `Every two days ${stamp}`, '2026-10-11', 'custom', { interval: 2, unit: 'days' });
    const everyTwoWeeks = await createTask(client, `Every two weeks ${stamp}`, '2026-10-11', 'custom', { interval: 2, unit: 'weeks' });
    const oneTime = await createTask(client, `One-time recurrence baseline ${stamp}`, '2026-10-11', 'none');
    if (!weekdays || !everyTwoDays || !everyTwoWeeks || !oneTime) return;
    assertEqual(everyTwoDays.repeatInterval, 2, 'Custom day interval was not persisted');
    assertEqual(everyTwoDays.repeatUnit, 'days', 'Custom day unit was not persisted');
    assertEqual(everyTwoWeeks.repeatInterval, 2, 'Custom week interval was not persisted');
    assertEqual(everyTwoWeeks.repeatUnit, 'weeks', 'Custom week unit was not persisted');
    await selectView(client, 'month');

    const weekdayDates = await recurrenceDates(client, weekdays.id);
    assert(weekdayDates.includes('2026-10-12'), 'Weekdays starting on Sunday should first occur on Monday');
    assert(!weekdayDates.includes('2026-10-11'), 'Weekdays should exclude their Sunday start date');
    assert(weekdayDates.length >= 15 && weekdayDates.every((date) => {
      const day = new Date(`${date}T12:00:00`).getDay();
      return date >= '2026-10-11' && day >= 1 && day <= 5;
    }), `Weekdays rendered before the start date or on a weekend (${JSON.stringify(weekdayDates)})`);
    const dayDates = await recurrenceDates(client, everyTwoDays.id);
    assert(dayDates.includes('2026-10-11') && dayDates.includes('2026-10-13') && dayDates.includes('2026-10-15') && !dayDates.includes('2026-10-12') && !dayDates.includes('2026-10-09'), `Custom every two days is not anchored to its start date (${JSON.stringify(dayDates)})`);
    const weekDates = await recurrenceDates(client, everyTwoWeeks.id);
    assert(weekDates.includes('2026-10-11') && weekDates.includes('2026-10-25') && !weekDates.includes('2026-10-18') && !weekDates.includes('2026-09-27'), `Custom every two weeks is not anchored to its start date (${JSON.stringify(weekDates)})`);
    assertEqual(JSON.stringify(await recurrenceDates(client, oneTime.id)), JSON.stringify(['2026-10-11']), 'One-Time recurrence should render only its start date');

    await selectRecurrenceDate(client, '2026-10-11');
    const completed = await client.evaluate(`(() => {
      const button = document.querySelector(${JSON.stringify(`#selectedDayList [data-series-id="${everyTwoDays.id}"] [data-action="toggle"]`)});
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert(completed, 'The Custom occurrence completion control did not work');
    const completedTask = await client.evaluate(`JSON.parse(localStorage.getItem('site-tasks-v1')).find((task) => task.id === ${JSON.stringify(everyTwoDays.id)})`);
    assert(completedTask.completedDates.includes('2026-10-11') && !completedTask.completedDates.includes('2026-10-13'), 'Completing one Custom occurrence affected another date');
    await selectRecurrenceDate(client, '2026-10-13');
    assert(await client.evaluate(`Boolean(document.querySelector(${JSON.stringify(`#selectedDayList [data-series-id="${everyTwoDays.id}"]:not(.is-done)`)}))`), 'The next Custom occurrence should remain incomplete');
    await editRecurrence(client, everyTwoDays.id);
    const editedForm = await recurrenceForm(client);
    assert(editedForm.repeat === 'custom' && editedForm.interval === '2' && editedForm.unit === 'days' && !editedForm.customHidden && !editedForm.intervalDisabled && /2.*days/i.test(editedForm.hint), `Editing a Custom series lost its form settings (${JSON.stringify(editedForm)})`);
    await client.evaluate(`(() => {
      const interval = document.getElementById('taskRepeatInterval');
      interval.value = '3';
      interval.dispatchEvent(new Event('input', { bubbles: true }));
      interval.dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('taskForm').requestSubmit();
    })()`);
    const afterEdit = await client.evaluate(`JSON.parse(localStorage.getItem('site-tasks-v1')).find((task) => task.id === ${JSON.stringify(everyTwoDays.id)})`);
    assert(afterEdit.repeatInterval === 3 && afterEdit.repeatUnit === 'days' && afterEdit.completedDates.includes('2026-10-11'), 'Editing a recurrence should preserve its series and completed dates');
    const afterEditDates = await recurrenceDates(client, everyTwoDays.id);
    assert(afterEditDates.includes('2026-10-14') && !afterEditDates.includes('2026-10-13'), `Changing Custom interval did not update the rendered occurrences (${JSON.stringify(afterEditDates)})`);
    await editRecurrence(client, everyTwoDays.id);
    await client.evaluate(`document.getElementById('taskResetBtn').click()`);
    await wait(40);
    const resetForm = await recurrenceForm(client);
    assert(resetForm.repeat === 'none' && resetForm.interval === initialForm.interval && resetForm.unit === 'days' && resetForm.customHidden && resetForm.intervalDisabled && resetForm.unitDisabled, `Reset left stale Custom recurrence controls (${JSON.stringify(resetForm)})`);
    const resetTask = await client.evaluate(`JSON.parse(localStorage.getItem('site-tasks-v1')).find((task) => task.id === ${JSON.stringify(everyTwoDays.id)})`);
    assertEqual(resetTask.repeatInterval, 3, 'Resetting the form should preserve saved recurrence');

    const everyTwoMonths = await createTask(client, `Every two months ${stamp}`, '2027-12-31', 'custom', { interval: 2, unit: 'months' });
    const monthly = await createTask(client, `Monthly month-end ${stamp}`, '2027-12-31', 'monthly');
    if (!everyTwoMonths || !monthly) return;
    for (const [steps, expected, excluded] of [
      [2, '2028-02-29', '2028-02-28'],
      [2, '2028-04-30', '2028-04-29'],
      [2, '2028-06-30', '2028-06-29'],
      [8, '2029-02-28', '2029-02-27']
    ]) {
      await client.evaluate(`(() => { for (let index = 0; index < ${steps}; index += 1) document.getElementById('nextWeekBtn').click(); })()`);
      const dates = await recurrenceDates(client, everyTwoMonths.id);
      assert(dates.includes(expected) && !dates.includes(excluded), `Custom every two months should use the last available day while keeping the original anchor (${expected}; received ${JSON.stringify(dates)})`);
      const monthlyDates = await recurrenceDates(client, monthly.id);
      assert(monthlyDates.includes(expected), `Monthly month-end recurrence skipped ${expected} (${JSON.stringify(monthlyDates)})`);
    }
    await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.bootScriptId });
    await client.navigate(`${baseUrl}/tasks.html`);
    await waitFor(client, `Boolean(document.getElementById('taskForm'))`);
    const reloaded = await client.evaluate(`JSON.parse(localStorage.getItem('site-tasks-v1')).find((task) => task.id === ${JSON.stringify(everyTwoMonths.id)})`);
    assert(reloaded && reloaded.repeat === 'custom' && reloaded.repeatInterval === 2 && reloaded.repeatUnit === 'months', 'Custom interval and unit did not survive a reload');
    // Creating an anchor task uses the public form to show the saved future series after reload.
    await createTask(client, `Reload anchor ${stamp}`, '2027-12-31', 'none');
    await selectView(client, 'month');
    await editRecurrence(client, everyTwoMonths.id);
    const reloadedForm = await recurrenceForm(client);
    assert(reloadedForm.repeat === 'custom' && reloadedForm.interval === '2' && reloadedForm.unit === 'months', `Reloaded Custom series did not restore editable settings (${JSON.stringify(reloadedForm)})`);
    await client.evaluate(`document.getElementById('taskResetBtn').click()`);
    await wait(40);

    // Seed only legacy records into this isolated Chrome profile, then test migration through the page.
    const legacyRecords = [
      { id: `legacy-daily-${stamp}`, title: `Legacy Daily ${stamp}`, date: '2026-10-11', repeat: 'daily', allDay: true, reminder: false, completedDates: ['2026-10-11', '2026-10-13'], done: false },
      { id: `legacy-weekly-${stamp}`, title: `Legacy Weekly ${stamp}`, date: '2026-10-11', repeat: 'weekly', allDay: true, reminder: false, completedDates: ['2026-10-18'], done: false }
    ];
    await client.evaluate(`localStorage.setItem('site-tasks-v1', JSON.stringify(${JSON.stringify(legacyRecords)}))`);
    await client.navigate(`${baseUrl}/tasks.html`);
    await waitFor(client, `Boolean(document.getElementById('taskForm'))`);
    await createTask(client, `Legacy calendar anchor ${stamp}`, '2026-10-11', 'none');
    await selectView(client, 'month');
    const migrated = await client.evaluate(`JSON.parse(localStorage.getItem('site-tasks-v1'))`);
    for (const [legacy, unit, expectedDates] of [
      [legacyRecords[0], 'days', ['2026-10-11', '2026-10-12', '2026-10-13']],
      [legacyRecords[1], 'weeks', ['2026-10-11', '2026-10-18', '2026-10-25']]
    ]) {
      const saved = migrated.find((task) => task.id === legacy.id);
      assert(saved && saved.repeat === 'custom' && saved.repeatInterval === 1 && saved.repeatUnit === unit && saved.date === legacy.date && JSON.stringify(saved.completedDates) === JSON.stringify(legacy.completedDates), `Legacy ${legacy.repeat} recurrence did not preserve its schedule and completion dates (${JSON.stringify(saved)})`);
      const dates = await recurrenceDates(client, legacy.id);
      assert(expectedDates.every((date) => dates.includes(date)) && dates.every((date) => date >= legacy.date), `Legacy ${legacy.repeat} occurrences changed after migration (${JSON.stringify(dates)})`);
      await selectRecurrenceDate(client, '2026-10-11');
      await editRecurrence(client, legacy.id);
      const form = await recurrenceForm(client);
      assert(form.repeat === 'custom' && form.interval === '1' && form.unit === unit && !form.customHidden, `Legacy ${legacy.repeat} cannot be edited as Custom (${JSON.stringify(form)})`);
      await client.evaluate(`document.getElementById('taskForm').requestSubmit()`);
      const updated = await client.evaluate(`JSON.parse(localStorage.getItem('site-tasks-v1')).find((task) => task.id === ${JSON.stringify(legacy.id)})`);
      assert(updated.repeat === 'custom' && updated.repeatUnit === unit && JSON.stringify(updated.completedDates) === JSON.stringify(legacy.completedDates), `Saving a legacy ${legacy.repeat} edit lost its recurrence or completed dates`);
    }
    await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await editRecurrence(client, legacyRecords[1].id);
    await client.evaluate(`document.getElementById('taskRepeatCustom').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await wait(160);
    const mobile = await client.evaluate(`(() => {
      const controls = ['taskRepeatInterval', 'taskRepeatUnit'].map((id) => document.getElementById(id).getBoundingClientRect());
      return { width: innerWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, controls: controls.map((rect) => ({ left: rect.left, right: rect.right, width: rect.width, height: rect.height })) };
    })()`);
    assert(mobile.overflow <= 2 && mobile.controls.every((rect) => rect.width >= 44 && rect.height >= 40 && rect.left >= -1 && rect.right <= mobile.width + 1), `Custom recurrence controls are clipped or too small on mobile (${JSON.stringify(mobile)})`);
    await client.screenshot(`${screenshotDirectory}/tasks-recurrence-mobile.png`);
    const exceptions = unique(client.exceptions);
    if (exceptions.length) failures.push(`Recurrence runtime exceptions: ${exceptions.join(' | ')}`);
  } finally {
    client.socket.close();
    await closeTarget(target.id);
  }
}

async function runBrowserValidation() {
  const target = await createTarget();
  const client = await connectTarget(target);
  const stamp = Date.now().toString(36);
  const titles = {
    weekdays: `Weekdays recurrence ${stamp}`,
    customWeek: `Custom weekly interval ${stamp}`,
    monthly: `Monthly recurrence ${stamp}`,
    halfHour: `Pre-Office ${stamp}`,
    longDuration: `Introduction to Programming: Arrays DSA ${stamp}`,
    sunset: `Sunset review ${stamp}`,
    night: `Evening focus ${stamp}`
  };

  try {
    await client.navigate(`${baseUrl}/tasks.html`);
    const ready = await waitFor(client, `Boolean(
      document.readyState === 'complete' &&
      document.getElementById('taskForm') &&
      document.querySelectorAll('.tasks-view-tab[data-view]').length === 3 &&
      document.getElementById('tasksScheduleView') &&
      document.getElementById('tasksMonthView')
    )`);
    assert(ready, 'tasks.html did not initialize its three-view calendar');
    if (!ready) return;

    const initial = await client.evaluate(`(() => ({
      tabs: Array.from(document.querySelectorAll('.tasks-view-tab[data-view]')).map((tab) => tab.getAttribute('data-view')),
      upcomingList: Boolean(document.getElementById('upcomingTaskList')),
      forbiddenHeading: Array.from(document.querySelectorAll('h1,h2,h3,h4,.tasks-section-kicker')).some((node) =>
        /^(next tasks?|upcoming queue)$/i.test(node.textContent.trim())
      ),
      removedBriefNode: Boolean(document.getElementById('dailyMissionBrief') || document.querySelector('[id^="mission"]')),
      removedBriefText: Array.from(document.querySelectorAll('h1,h2,h3,h4,.tasks-section-kicker')).some((node) =>
        /^(?:daily\s+)?mission brief$/i.test(node.textContent.trim())
      ),
      legacyEngineText: /Live Day Engine/i.test(document.body.textContent || ''),
      legacyBatchLabel: Boolean(document.getElementById('forgeBatchLabel')),
      legacyBatchCopy: /\bblocks?\s+loaded\b/i.test(document.body.textContent || ''),
      heroFeatureTabs: document.querySelectorAll('.tasks-hero-tags').length,
      repeatChoices: Array.from(document.querySelectorAll('[data-repeat]')).map((button) => button.getAttribute('data-repeat')),
      taskCount: JSON.parse(localStorage.getItem('site-tasks-v1') || '[]').length,
      forgeHidden: (() => {
        const forge = document.getElementById('taskForgeBlocks');
        const rect = forge && forge.getBoundingClientRect();
        return Boolean(forge && forge.hidden && getComputedStyle(forge).display === 'none' && rect.width === 0 && rect.height === 0);
      })(),
      arcEmptyVisible: (() => {
        const empty = document.getElementById('celestialArcEmpty');
        return Boolean(empty && !empty.hidden && getComputedStyle(empty).display !== 'none');
      })(),
      arcSummary: (document.getElementById('celestialArcSummary') || {}).textContent || '',
      sharedArcCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit').length,
      sharedArcPathCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit path').length,
      sharedMarkerCount: document.querySelectorAll('#celestialArcMarkers .celestial-arc-marker').length,
      markerAriaLive: (document.getElementById('celestialArcMarkers') || {}).getAttribute('aria-live') || ''
    }))()`);
    assertEqual(JSON.stringify(initial.tabs), JSON.stringify(['day', 'week', 'month']), 'View tabs are not ordered Day, Week, Month');
    assert(!initial.upcomingList && !initial.forbiddenHeading, 'Next Tasks/Upcoming Queue is still rendered');
    assert(!initial.removedBriefNode && !initial.removedBriefText, 'The removed Mission Brief section or heading is still rendered');
    assert(!initial.legacyEngineText && !initial.legacyBatchLabel && !initial.legacyBatchCopy, 'Removed Live Day Engine or batch-loaded UI is still rendered');
    assertEqual(initial.heroFeatureTabs, 0, 'The removed All-day/Timed/Flexible hero tabs are still visible');
    assert(['none', 'weekdays', 'monthly', 'custom'].every((repeat) => initial.repeatChoices.includes(repeat)) && !initial.repeatChoices.some((repeat) => repeat === 'daily' || repeat === 'weekly'), 'Repeat choices are incomplete');
    assertEqual(initial.taskCount, 0, 'Test profile did not begin with an empty task store');
    assert(initial.forgeHidden && initial.arcEmptyVisible && /no scheduled moments/i.test(initial.arcSummary) && initial.sharedArcCount === 1 && initial.sharedArcPathCount === 1 && initial.sharedMarkerCount === 0 && initial.markerAriaLive === 'polite', `The empty shared celestial trajectory is incomplete (${JSON.stringify(initial)})`);
    await validateCelestialUtility(client);
    await validateAnchoredTimePicker(client, 'Desktop');

    const dayTypeSummary = await client.evaluate(`(() => {
      const choice = document.querySelector('[data-day-type="normal"]');
      if (choice) choice.click();
      return {
        selected: Boolean(choice && choice.classList.contains('is-active') && choice.getAttribute('aria-pressed') === 'true'),
        copy: (document.getElementById('dayTypeMessage') || {}).textContent || ''
      };
    })()`);
    assert(dayTypeSummary.selected, 'The Normal day-type choice did not become active');
    assert(/normal day/i.test(dayTypeSummary.copy), `Today\'s Day Type copy did not update (${dayTypeSummary.copy})`);

    const dateKeys = await client.evaluate(`(() => {
      const pad = (value) => String(value).padStart(2, '0');
      const key = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
      const today = new Date();
      today.setHours(12, 0, 0, 0);
      const monday = new Date(today);
      monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
      return { today: key(today), monday: key(monday) };
    })()`);

    const weekdaysTask = await createTask(client, titles.weekdays, dateKeys.monday, 'weekdays');
    const customWeekTask = await createTask(client, titles.customWeek, dateKeys.monday, 'custom', { interval: 1, unit: 'weeks' });
    const monthlyTask = await createTask(client, titles.monthly, dateKeys.today, 'monthly');
    const halfHourTask = await createTimedTask(client, titles.halfHour, dateKeys.today, 'custom', '11:30', '12:00', 'crw-ii', 'billable', { interval: 1, unit: 'weeks' });
    const longDurationTask = await createTimedTask(client, titles.longDuration, dateKeys.today, 'none', '13:00', '15:30', 'l1-capstone', 'course-revision');
    const sunsetTask = await createTimedTask(client, titles.sunset, dateKeys.today, 'none', '17:00', '18:00');
    const nightTask = await createTimedTask(client, titles.night, dateKeys.today, 'none', '20:00', '20:30');
    if (!weekdaysTask || !customWeekTask || !monthlyTask || !halfHourTask || !longDurationTask || !sunsetTask || !nightTask) return;

    const savedTasks = await client.evaluate(`JSON.parse(localStorage.getItem('site-tasks-v1') || '[]').map((task) => ({
      id: task.id,
      title: task.title,
      date: task.date,
      repeat: task.repeat,
      allDay: task.allDay
    }))`);
    assertEqual(savedTasks.length, 7, 'The seven test series were not all persisted');
    assert(savedTasks.filter((task) => ![halfHourTask.id, longDurationTask.id, sunsetTask.id, nightTask.id].includes(task.id)).every((task) => task.allDay), 'A task created through the all-day form lost its all-day state');
    assert(savedTasks.find((task) => task.id === halfHourTask.id).allDay === false, 'The half-hour task was incorrectly saved as all-day');
    assert(savedTasks.find((task) => task.id === longDurationTask.id).allDay === false, 'The long timed task was incorrectly saved as all-day');
    assert(savedTasks.find((task) => task.id === sunsetTask.id).allDay === false && savedTasks.find((task) => task.id === nightTask.id).allDay === false, 'The sunset or night task was incorrectly saved as all-day');

    await validateProductivityLab(client, halfHourTask, titles);

    await selectView(client, 'week');
    const weekState = await inspectView(client, 'week');
    assert(weekState.active && weekState.scheduleVisible && !weekState.monthVisible, 'Week view visibility state is incorrect');
    assertEqual(weekState.dayHeaders, 7, 'Week view does not render seven day columns');
    assert(weekState.documentOverflow <= 2, `Week view overflows the document by ${weekState.documentOverflow}px`);
    const weekdaysWeekCount = await occurrenceCount(client, '#tasksScheduleView', weekdaysTask.id);
    const customWeekCount = await occurrenceCount(client, '#tasksScheduleView', customWeekTask.id);
    assertEqual(weekdaysWeekCount, 5, 'Weekdays should render Monday through Friday in its starting week');
    assertEqual(customWeekCount, 1, 'Custom every 1 week should render once in its starting week');
    const halfHourLayout = await client.evaluate(`(() => {
      const card = document.querySelector(${JSON.stringify(`#tasksScheduleView [data-series-id="${halfHourTask.id}"]`)});
      const title = card && card.querySelector('strong');
      const label = card && card.querySelector('small');
      const time = card && card.querySelector(':scope > span');
      return {
        found: Boolean(card),
        shortClass: Boolean(card && card.classList.contains('is-short-duration')),
        titleWhiteSpace: title ? getComputedStyle(title).whiteSpace : '',
        titleLines: title ? Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)) : 0,
        labelVisible: Boolean(label && getComputedStyle(label).display !== 'none'),
        timeVisible: Boolean(time && getComputedStyle(time).display !== 'none'),
        hasRepeatBadge: Boolean(card && card.querySelector('.tasks-repeat-badge')),
        cardText: card ? card.textContent.replace(/\\s+/g, ' ').trim() : ''
      };
    })()`);
    assert(halfHourLayout.found && halfHourLayout.shortClass, 'The half-hour event did not receive its compact duration treatment');
    assert(halfHourLayout.titleWhiteSpace === 'nowrap' && halfHourLayout.titleLines <= 1, `The half-hour title wrapped instead of staying on one line (${JSON.stringify(halfHourLayout)})`);
    assert(halfHourLayout.labelVisible, 'The half-hour event hid its category detail');
    assert(halfHourLayout.timeVisible, 'The half-hour event hid its time range');
    assert(!halfHourLayout.hasRepeatBadge && !/every 1 week|custom/i.test(halfHourLayout.cardText), 'The half-hour calendar block still shows a repeat label');
    const longDurationLayout = await client.evaluate(`(() => {
      const card = document.querySelector(${JSON.stringify(`#tasksScheduleView [data-series-id="${longDurationTask.id}"]`)});
      const title = card && card.querySelector('strong');
      const label = card && card.querySelector('small');
      const time = card && card.querySelector(':scope > span');
      return {
        found: Boolean(card),
        titleWordBreak: title ? getComputedStyle(title).wordBreak : '',
        titleOverflowWrap: title ? getComputedStyle(title).overflowWrap : '',
        labelText: label ? label.textContent.trim() : '',
        labelOverflow: label ? label.scrollWidth - label.clientWidth : 0,
        timeText: time ? time.textContent.trim() : '',
        timeOverflow: time ? time.scrollWidth - time.clientWidth : 0,
        labelTextOverflow: label ? getComputedStyle(label).textOverflow : '',
        timeTextOverflow: time ? getComputedStyle(time).textOverflow : ''
      };
    })()`);
    assert(longDurationLayout.found, 'The longer timed event did not render');
    assert(longDurationLayout.titleWordBreak === 'normal' && longDurationLayout.titleOverflowWrap === 'normal', `Long event words can still split (${JSON.stringify(longDurationLayout)})`);
    assert(/L1 Capstone/i.test(longDurationLayout.labelText) && /Course Revision/i.test(longDurationLayout.labelText), `The full category detail is missing (${longDurationLayout.labelText})`);
    assert(/1:00 PM\s*-\s*3:30 PM/i.test(longDurationLayout.timeText), `The full time range is missing (${longDurationLayout.timeText})`);
    assert(longDurationLayout.labelTextOverflow !== 'ellipsis' && longDurationLayout.timeTextOverflow !== 'ellipsis', 'Timed event details still use ellipsis truncation');
    assert(longDurationLayout.labelOverflow <= 1 && longDurationLayout.timeOverflow <= 1, `Timed event details overflow their card (${JSON.stringify(longDurationLayout)})`);
    await client.evaluate(`(() => {
      const timeline = document.getElementById('tasksTimelineScroll');
      const toasts = document.getElementById('tasksToastStack');
      if (timeline) timeline.scrollTop = 11 * 92;
      if (toasts) toasts.innerHTML = '';
      const viewport = document.getElementById('tasksCalendarViewport');
      if (viewport) viewport.scrollIntoView({ block: 'center', behavior: 'auto' });
    })()`);
    await wait(700);
    await client.screenshot(`${screenshotDirectory}/tasks-calendar-half-hour.png`);
    await navigatePeriodAndReturn(client, 'week', { id: customWeekTask.id, label: 'Custom every 1 week', minimum: 1 });

    const selectedClicked = await client.evaluate(`(() => {
      const occurrence = document.querySelector(${JSON.stringify(`#tasksScheduleView [data-series-id="${weekdaysTask.id}"]`)});
      if (!occurrence) return false;
      occurrence.click();
      return true;
    })()`);
    const selectedReady = selectedClicked && await waitFor(client, `Boolean(document.querySelector(${JSON.stringify(`#selectedDayList [data-series-id="${weekdaysTask.id}"]`)}))`);
    const selected = await client.evaluate(`(() => {
      const list = document.getElementById('selectedDayList');
      const item = list && list.querySelector(${JSON.stringify(`[data-series-id="${weekdaysTask.id}"]`)});
      return {
        clicked: ${JSON.stringify(Boolean(selectedClicked))},
        selectedText: item ? item.textContent.replace(/\\s+/g, ' ').trim() : '',
        selectedTitle: (document.getElementById('selectedDayTitle') || {}).textContent || ''
      };
    })()`);
    assert(selectedReady && selected.clicked && /Weekdays recurrence/i.test(selected.selectedText), `Selecting a Week occurrence did not populate Selected Tasks (${JSON.stringify(selected)})`);
    assert(/weekdays/i.test(selected.selectedText), `Selected Weekdays task does not show its repeat status (${selected.selectedText})`);
    assert(Boolean(selected.selectedTitle.trim()), 'Selecting a task did not update the selected-day heading');

    await selectView(client, 'day');
    const dayState = await inspectView(client, 'day');
    assert(dayState.active && dayState.scheduleVisible && !dayState.monthVisible, 'Day view visibility state is incorrect');
    assertEqual(dayState.dayHeaders, 1, 'Day view does not render exactly one day column');
    assert(dayState.documentOverflow <= 2, `Day view overflows the document by ${dayState.documentOverflow}px`);
    const weekdaysDayCount = await occurrenceCount(client, '#tasksScheduleView', weekdaysTask.id);
    assertEqual(weekdaysDayCount, 1, 'Weekdays should render once on a selected weekday');
    await navigatePeriodAndReturn(client, 'day', { id: weekdaysTask.id, label: 'Weekdays', minimum: 1 });

    await selectView(client, 'month');
    const monthState = await inspectView(client, 'month');
    assert(monthState.active && !monthState.scheduleVisible && monthState.monthVisible, 'Month view visibility state is incorrect');
    assert(monthState.monthCells >= 35 && monthState.monthCells <= 42, `Month view rendered ${monthState.monthCells} date cells instead of a calendar grid`);
    assert(monthState.documentOverflow <= 2, `Month view overflows the document by ${monthState.documentOverflow}px`);
    const weekdaysMonthCount = await occurrenceCount(client, '#tasksMonthView', weekdaysTask.id);
    const monthlyMonthCount = await occurrenceCount(client, '#tasksMonthView', monthlyTask.id);
    assert(weekdaysMonthCount >= 5, `Weekdays rendered only ${weekdaysMonthCount} occurrences in Month view`);
    assertEqual(monthlyMonthCount, 1, 'Monthly repeat should render once in its starting month');
    await navigatePeriodAndReturn(client, 'month', { id: monthlyTask.id, label: 'monthly', minimum: 1 });

    const monthClicked = await client.evaluate(`(() => {
      const occurrence = document.querySelector(${JSON.stringify(`#tasksMonthView [data-series-id="${monthlyTask.id}"]`)});
      if (!occurrence) return false;
      occurrence.click();
      return true;
    })()`);
    const monthSelectedReady = monthClicked && await waitFor(client, `Boolean(document.querySelector(${JSON.stringify(`#selectedDayList [data-series-id="${monthlyTask.id}"]`)}))`);
    const monthSelection = await client.evaluate(`(() => {
      const item = document.querySelector(${JSON.stringify(`#selectedDayList [data-series-id="${monthlyTask.id}"]`)});
      return { clicked: ${JSON.stringify(Boolean(monthClicked))}, selectedText: item ? item.textContent.replace(/\\s+/g, ' ').trim() : '' };
    })()`);
    assert(monthSelectedReady && monthSelection.clicked && /Monthly recurrence/i.test(monthSelection.selectedText), `Selecting a Month occurrence did not populate Selected Tasks (${JSON.stringify(monthSelection)})`);
    assert(/monthly/i.test(monthSelection.selectedText), `Selected monthly task does not show its repeat status (${monthSelection.selectedText})`);

    await client.screenshot(`${screenshotDirectory}/tasks-calendar-desktop.png`);

    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 900,
      height: 1112,
      deviceScaleFactor: 1,
      mobile: false
    });
    await wait(420);
    await client.evaluate(`document.getElementById('celestialDayArc').scrollIntoView({ block: 'center', behavior: 'auto' })`);
    await wait(1250);
    const tabletLab = await client.evaluate(`(() => {
      const arc = document.getElementById('celestialDayArc');
      const arcRect = arc && arc.getBoundingClientRect();
      const forge = document.getElementById('taskForgeBlocks');
      const forgeRect = forge && forge.getBoundingClientRect();
      const viewport = document.documentElement.clientWidth;
      return {
        viewport,
        overflow: document.documentElement.scrollWidth - viewport,
        forgeHidden: Boolean(forge && forge.hidden && getComputedStyle(forge).display === 'none' && forgeRect.width === 0 && forgeRect.height === 0),
        arcBounds: arcRect ? { left: arcRect.left, right: arcRect.right, width: arcRect.width, height: arcRect.height } : null,
        markerBounds: Array.from(document.querySelectorAll('#celestialArcMarkers .celestial-arc-marker')).map((marker) => {
          const rect = marker.getBoundingClientRect();
          return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
        }),
        orbitCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit').length,
        pathCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit path').length
      };
    })()`);
    assert(tabletLab.overflow <= 2, `Tablet Tasks page overflows the document by ${tabletLab.overflow}px`);
    assert(tabletLab.forgeHidden && tabletLab.orbitCount === 1 && tabletLab.pathCount === 1, `Tablet mode did not preserve one shared trajectory and a hidden legacy grid (${JSON.stringify(tabletLab)})`);
    assert(tabletLab.arcBounds && tabletLab.arcBounds.width > 0 && tabletLab.arcBounds.height > 0 && tabletLab.arcBounds.left >= -2 && tabletLab.arcBounds.right <= tabletLab.viewport + 2, `Tablet celestial trajectory is clipped (${JSON.stringify(tabletLab.arcBounds)})`);
    assert(tabletLab.markerBounds.length > 0 && tabletLab.markerBounds.every((marker) => marker.width >= 44 && marker.height >= 44 && marker.left >= -2 && marker.right <= tabletLab.viewport + 2), `Tablet celestial markers are clipped or too small (${JSON.stringify(tabletLab.markerBounds)})`);

    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true
    });
    await wait(420);
    await validateAnchoredTimePicker(client, 'Mobile');
    for (const view of ['day', 'week', 'month']) {
      await selectView(client, view);
      const mobileState = await inspectView(client, view);
      assert(mobileState.documentOverflow <= 2, `Mobile ${view} view overflows the document by ${mobileState.documentOverflow}px`);
    }
    const mobile = await client.evaluate(`(() => {
      const tabs = Array.from(document.querySelectorAll('.tasks-view-tab[data-view]'));
      return {
        tabsVisible: tabs.every((tab) => {
          const rect = tab.getBoundingClientRect();
          return rect.width >= 44 && rect.height >= 40 && rect.left >= -1 && rect.right <= innerWidth + 1;
        }),
        selectedItemWidth: (() => {
          const item = document.querySelector('#selectedDayList .tasks-list-item');
          return item ? item.getBoundingClientRect().width : 0;
        })(),
        viewportWidth: document.documentElement.clientWidth
      };
    })()`);
    assert(mobile.tabsVisible, 'Mobile view tabs are clipped or smaller than a usable touch target');
    assert(mobile.selectedItemWidth === 0 || mobile.selectedItemWidth <= mobile.viewportWidth, 'A Selected Tasks card exceeds the mobile viewport');
    await client.screenshot(`${screenshotDirectory}/tasks-calendar-mobile.png`);

    await client.evaluate(`document.querySelector('.theme-toggle-btn').click()`);
    assert(await waitFor(client, `document.documentElement.getAttribute('data-theme') === 'dark'`), 'Mobile theme toggle did not switch to dark mode');
    await client.evaluate(`window.scrollTo({ top: 0, behavior: 'auto' })`);
    await wait(520);
    await client.screenshot(`${screenshotDirectory}/tasks-productivity-mobile-dark.png`);
    await client.evaluate(`document.querySelector('.tasks-hero-panel').scrollIntoView({ block: 'start', behavior: 'auto' })`);
    await wait(620);
    await client.screenshot(`${screenshotDirectory}/tasks-celestial-hero-mobile-dark.png`);
    await client.evaluate(`document.getElementById('section-task-forge').scrollIntoView({ block: 'start', behavior: 'auto' })`);
    await wait(1250);
    const mobileLab = await client.evaluate(`(() => {
      const selectors = ['.tasks-hero-grid', '.tasks-command-visual', '#heroCompletionStudio', '#heroCelestialIllustration', '#heroCelestialBody', '#heroCompletionCard', '#section-task-forge', '.task-forge-shell', '#celestialDayArc', '#section-selected'];
      const viewport = document.documentElement.clientWidth;
      const bounds = selectors.map((selector) => {
        const node = document.querySelector(selector);
        const rect = node && node.getBoundingClientRect();
        return { selector, exists: Boolean(node), left: rect ? rect.left : 0, right: rect ? rect.right : 0, width: rect ? rect.width : 0 };
      });
      const markerBounds = Array.from(document.querySelectorAll('#celestialArcMarkers .celestial-arc-marker')).map((marker) => {
        const rect = marker.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      });
      const forge = document.getElementById('taskForgeBlocks');
      const forgeRect = forge && forge.getBoundingClientRect();
      const heroStudio = document.getElementById('heroCompletionStudio');
      const heroIllustration = document.getElementById('heroCelestialIllustration');
      const heroBody = document.getElementById('heroCelestialBody');
      const heroCard = document.getElementById('heroCompletionCard');
      const heroScene = heroStudio && heroStudio.querySelector('.completion-studio__scene');
      const heroCopy = heroCard && heroCard.querySelector('.completion-card__copy');
      const heroStudioRect = heroStudio && heroStudio.getBoundingClientRect();
      const heroIllustrationRect = heroIllustration && heroIllustration.getBoundingClientRect();
      const heroBodyRect = heroBody && heroBody.getBoundingClientRect();
      const heroCardRect = heroCard && heroCard.getBoundingClientRect();
      const heroCopyRect = heroCopy && heroCopy.getBoundingClientRect();
      const contains = (outer, inner, tolerance = 4) => Boolean(
        outer && inner &&
        inner.left >= outer.left - tolerance && inner.right <= outer.right + tolerance &&
        inner.top >= outer.top - tolerance && inner.bottom <= outer.bottom + tolerance
      );
      const covers = (outer, inner, tolerance = 4) => Boolean(
        outer && inner &&
        inner.left <= outer.left + tolerance && inner.right >= outer.right - tolerance &&
        inner.top <= outer.top + tolerance && inner.bottom >= outer.bottom - tolerance
      );
      return {
        viewport,
        bounds,
        forgeHidden: Boolean(forge && forge.hidden && getComputedStyle(forge).display === 'none' && forgeRect.width === 0 && forgeRect.height === 0),
        markerBounds,
        sharedArcCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit').length,
        sharedArcPathCount: document.querySelectorAll('#celestialDayArc .celestial-day-arc__orbit path').length,
        heroSceneChildCount: heroScene ? heroScene.children.length : -1,
        heroDirectCardCount: heroScene ? heroScene.querySelectorAll(':scope > #heroCompletionCard').length : -1,
        heroArtNested: Boolean(heroIllustration && heroIllustration.parentElement === heroCard),
        heroContained: Boolean(
          contains(heroStudioRect, heroCardRect) &&
          covers(heroCardRect, heroIllustrationRect) &&
          contains(heroIllustrationRect, heroBodyRect) &&
          contains(heroCardRect, heroCopyRect)
        ),
        heroCardSize: heroCardRect ? { width: heroCardRect.width, height: heroCardRect.height } : null,
        heroCopySize: heroCopyRect ? { width: heroCopyRect.width, height: heroCopyRect.height } : null,
        heroBodyCssWidth: heroBody ? Number.parseFloat(getComputedStyle(heroBody).width) : NaN,
        overflow: document.documentElement.scrollWidth - viewport
      };
    })()`);
    assert(mobileLab.overflow <= 2, `Mobile Productivity Lab overflows the document by ${mobileLab.overflow}px`);
    assert(mobileLab.bounds.every((entry) => entry.exists && entry.width > 0 && entry.left >= -2 && entry.right <= mobileLab.viewport + 2), `A mobile Lab section is clipped (${JSON.stringify(mobileLab.bounds)})`);
    assert(mobileLab.heroSceneChildCount === 1 && mobileLab.heroDirectCardCount === 1 && mobileLab.heroArtNested, `Mobile rendered more than the single integrated celestial task card (${JSON.stringify(mobileLab)})`);
    assert(mobileLab.heroContained && mobileLab.heroCardSize && mobileLab.heroCardSize.width >= mobileLab.viewport * 0.74 && mobileLab.heroCardSize.height >= 600 && mobileLab.heroBodyCssWidth >= 122 && mobileLab.heroBodyCssWidth <= 124 && mobileLab.heroCopySize && mobileLab.heroCopySize.width >= 240 && mobileLab.heroCopySize.height > 0, `The enlarged mobile celestial composition, artwork, or details are clipped (${JSON.stringify(mobileLab)})`);
    assert(mobileLab.forgeHidden, 'The legacy task-card grid became visible on mobile');
    assert(mobileLab.sharedArcCount === 1 && mobileLab.sharedArcPathCount === 1 && mobileLab.markerBounds.length > 0 && mobileLab.markerBounds.every((marker) => marker.width >= 44 && marker.height >= 44 && marker.left >= -2 && marker.right <= mobileLab.viewport + 2), `The single mobile trajectory or its touch markers are clipped (${JSON.stringify(mobileLab)})`);
    await client.screenshot(`${screenshotDirectory}/tasks-forge-mobile-dark.png`);
    await client.evaluate(`document.getElementById('celestialDayArc').scrollIntoView({ block: 'center', behavior: 'auto' })`);
    await wait(500);
    await client.screenshot(`${screenshotDirectory}/tasks-shared-arc-mobile-dark.png`);

    const exceptions = unique(client.exceptions);
    const consoleErrors = unique(client.consoleErrors);
    if (exceptions.length) failures.push(`Browser runtime exceptions: ${exceptions.join(' | ')}`);
    if (consoleErrors.length) failures.push(`Browser console errors: ${consoleErrors.join(' | ')}`);
  } finally {
    client.socket.close();
    await closeTarget(target.id);
  }
}

async function main() {
  fs.mkdirSync(screenshotDirectory, { recursive: true });
  validateStaticContract();
  await runRecurrenceValidation();
  if (process.env.TASKS_RECURRENCE_ONLY !== '1') await runBrowserValidation();

  if (failures.length) {
    failures.forEach((failure) => console.error(`FAIL ${failure}`));
    console.error(`\n${failures.length} task calendar validation failure${failures.length === 1 ? '' : 's'}.`);
    process.exitCode = 1;
    return;
  }

  console.log('PASS Weekdays and Custom day/week/month intervals, month-end leap-year dates, edit/reset/reload, occurrence completion, and legacy migration');
  if (process.env.TASKS_RECURRENCE_ONLY === '1') return;
  console.log('PASS Day, Week, and Month view switching and period navigation');
  console.log('PASS Task creation, occurrence selection, and Selected Tasks rendering');
  console.log('PASS Weekdays, Custom intervals, and monthly recurrence across calendar views');
  console.log('PASS celestial completion studio, shared celestial trajectory routing, search, theme, and reduced-motion behavior');
  console.log('PASS Next Tasks removal and mobile calendar interaction smoke test');
  console.log(`Screenshots: ${screenshotDirectory}/tasks-productivity-light.png, ${screenshotDirectory}/tasks-productivity-dark.png, ${screenshotDirectory}/tasks-celestial-current-time-sunset-task.png, ${screenshotDirectory}/tasks-celestial-current-time-night-task.png, ${screenshotDirectory}/tasks-celestial-current-time-sunset-task-dark.png, ${screenshotDirectory}/tasks-celestial-current-time-night-task-dark.png, ${screenshotDirectory}/tasks-forge-light.png, ${screenshotDirectory}/tasks-forge-dark.png, ${screenshotDirectory}/tasks-productivity-mobile-dark.png, ${screenshotDirectory}/tasks-celestial-hero-mobile-dark.png, ${screenshotDirectory}/tasks-forge-mobile-dark.png, ${screenshotDirectory}/tasks-shared-arc-mobile-dark.png, ${screenshotDirectory}/tasks-calendar-half-hour.png, ${screenshotDirectory}/tasks-calendar-desktop.png, ${screenshotDirectory}/tasks-calendar-mobile.png`);
}

const overallTimeout = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Task calendar validation exceeded 120 seconds')), 120000);
  timer.unref();
});

Promise.race([main(), overallTimeout]).catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
