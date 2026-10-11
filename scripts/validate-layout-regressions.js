#!/usr/bin/env node

'use strict';

// Targeted visual/geometry checks for the homepage and academic layouts that
// previously regressed at desktop and compact widths. Start the local site and
// a Chrome instance with remote debugging before running this file.

const fs = require('fs');

const debugPort = process.env.CHROME_DEBUG_PORT || '9222';
const baseUrl = (process.env.TAHOE_BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const browserUrl = `http://127.0.0.1:${debugPort}`;
let requestId = 0;

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function createClient(width, height, theme, mobile, reducedMotion = false) {
  const response = await fetch(`${browserUrl}/json/new?about%3Ablank`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Unable to create Chrome target: ${response.status}`);
  const target = await response.json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Map();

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
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text || 'Evaluation failed');
    return response.result && response.result.value;
  }

  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: Boolean(mobile)
  });
  await send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: theme },
      { name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }
    ]
  });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try {
      localStorage.setItem('site-theme', ${JSON.stringify(theme)});
      localStorage.setItem('site-theme-override', JSON.stringify({
        theme: ${JSON.stringify(theme)},
        expiresAt: Date.now() + 3600000
      }));
    } catch (error) {}`
  });

  async function navigate(page) {
    const loaded = once('Page.loadEventFired');
    await send('Page.navigate', { url: `${baseUrl}/${page}` });
    await loaded;
    const startedAt = Date.now();
    while (Date.now() - startedAt < 7000) {
      const ready = await evaluate(`Boolean(
        document.readyState === 'complete' &&
        document.documentElement.classList.contains('tahoe-ui') &&
        document.body && !document.body.classList.contains('is-page-loading')
      )`);
      if (ready) break;
      await wait(100);
    }
    await wait(350);
  }

  async function screenshot(filename) {
    const result = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false
    });
    fs.writeFileSync(`/tmp/${filename}`, Buffer.from(result.data, 'base64'));
  }

  async function close() {
    socket.close();
    await fetch(`${browserUrl}/json/close/${target.id}`).catch(() => {});
  }

  return { navigate, evaluate, screenshot, close };
}

function assert(condition, message, failures) {
  if (!condition) failures.push(message);
}

function validateHeroVideoManifest(failures) {
  const source = fs.readFileSync('js/hero-main.js', 'utf8');
  ['light', 'dark'].forEach((theme) => {
    const directory = `videos/home/${theme}`;
    const actual = fs.readdirSync(directory)
      .filter((name) => name.toLowerCase().endsWith('.mp4'))
      .map((name) => `${directory}/${name}`)
      .sort();
    const listed = Array.from(source.matchAll(new RegExp(`"(videos/home/${theme}/[^"]+\\.mp4)"`, 'g')))
      .map((match) => match[1])
      .sort();
    assert(JSON.stringify(listed) === JSON.stringify(actual), `${theme} homepage video pool does not match its folder (${listed.length}/${actual.length})`, failures);
  });
}

function validateRemovedHomeContent(failures) {
  const homeSource = fs.readFileSync('index.html', 'utf8');
  const removedSectionIds = ['section-services', 'section-ratings', 'section-ratings-history'];
  removedSectionIds.forEach((id) => {
    assert(!new RegExp(`\\bid=["']${id}["']`, 'i').test(homeSource), `Removed homepage section #${id} is still present`, failures);
  });
  ['intent.html', 'intensity.html', 'identity.html'].forEach((page) => {
    assert(!fs.existsSync(page), `Deleted legacy tracker page ${page} is still present`, failures);
  });
  assert(!/(?:intent|intensity|identity)\.html/i.test(homeSource), 'Homepage still links to a deleted legacy tracker page', failures);
}

async function validateHomeDesktop(failures) {
  const client = await createClient(1440, 1000, 'light', false);
  await client.navigate('index.html');
  await wait(1300);

  const hero = await client.evaluate(`(() => {
    const copy = document.querySelector('#section-home .hero-copy-panel').getBoundingClientRect();
    const title = document.querySelector('#section-home .hero-title strong').getBoundingClientRect();
    const action = document.querySelector('#section-home .hero-actions').getBoundingClientRect();
    const buttons = Array.from(document.querySelectorAll('#section-home .hero-actions .hero-btn'));
    const video = document.querySelector('[data-hero-background-video]');
    return {
      titleRight: title.right,
      copyRight: copy.right,
      titleFont: parseFloat(getComputedStyle(document.querySelector('#section-home .hero-title strong')).fontSize),
      actionRight: action.right,
      actionWidth: action.width,
      copyWidth: copy.width,
      buttonHeights: buttons.map((button) => button.getBoundingClientRect().height),
      buttonRadii: buttons.map((button) => parseFloat(getComputedStyle(button).borderTopLeftRadius)),
      actionBackground: getComputedStyle(document.querySelector('#section-home .hero-actions')).backgroundColor,
      videoSource: video.getAttribute('src') || '',
      videoTheme: video.getAttribute('data-video-theme') || '',
      navLabels: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link')).map((link) => link.textContent.trim()),
      navHrefs: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link')).map((link) => link.getAttribute('href')),
      removedSections: ['section-services', 'section-ratings', 'section-ratings-history'].filter((id) => document.getElementById(id)),
      overflow: document.documentElement.scrollWidth - innerWidth
    };
  })()`);

  assert(hero.titleRight <= hero.copyRight + 1, 'Desktop hero name exceeds its copy panel', failures);
  assert(hero.titleFont <= 120.5, `Desktop hero name is oversized (${hero.titleFont}px)`, failures);
  assert(hero.actionWidth <= hero.copyWidth + 1 && hero.actionRight <= hero.copyRight + 1, 'Hero action group exceeds its copy panel', failures);
  assert(hero.buttonHeights.every((height) => height >= 50 && height <= 56), `Hero controls are not broad 50–56px targets (${hero.buttonHeights.join(', ')})`, failures);
  assert(hero.buttonRadii.every((radius, index) => radius >= (hero.buttonHeights[index] / 2) - 1), `Hero controls are not full capsules (${hero.buttonRadii.join(', ')})`, failures);
  assert(hero.actionBackground === 'rgba(0, 0, 0, 0)', `Hero controls still sit inside a segmented slab (${hero.actionBackground})`, failures);
  assert(hero.videoTheme === 'light' && hero.videoSource.startsWith('videos/home/light/'), `Light homepage selected the wrong video pool (${hero.videoTheme}: ${hero.videoSource})`, failures);
  assert(JSON.stringify(hero.navLabels) === JSON.stringify(['Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Epics', 'Track', 'Calendar']), `Homepage navigation is incorrect (${hero.navLabels.join(', ')})`, failures);
  assert(JSON.stringify(hero.navHrefs) === JSON.stringify(['index.html#section-home', 'academic.html', 'experince.html', 'tasks.html', 'epics.html', 'trackmanu.html#overview', 'calendar.html']), `Homepage navigation routes are incorrect (${hero.navHrefs.join(', ')})`, failures);
  assert(hero.removedSections.length === 0, `Removed home sections are still rendered (${hero.removedSections.join(', ')})`, failures);
  assert(hero.overflow <= 1, `Homepage overflows horizontally by ${hero.overflow}px`, failures);
  await client.screenshot('layout-home-hero-desktop.png');

  const routine = await client.evaluate(`(() => {
    const cards = Array.from(document.querySelectorAll('#section-routine .routine-entry'));
    const stages = Array.from(document.querySelectorAll('#section-routine .routine-entry-stage'));
    const timeline = document.querySelector('#section-routine .routine-timeline');
    return {
      count: cards.length,
      positions: cards.map((card) => getComputedStyle(card).position),
      tops: cards.map((card) => parseFloat(getComputedStyle(card).top)),
      stackIndexes: cards.map((card) => Number(getComputedStyle(card).getPropertyValue('--routine-stack-index'))),
      zIndexes: cards.map((card) => Number(getComputedStyle(card).zIndex)),
      obsoleteStages: stages.length,
      deckSpacerDisplay: getComputedStyle(timeline, '::after').display,
      deckSpacerBasis: parseFloat(getComputedStyle(timeline, '::after').flexBasis),
      backgrounds: cards.map((card) => getComputedStyle(card).backgroundImage),
      borders: cards.map((card) => parseFloat(getComputedStyle(card).borderTopWidth)),
      metricWrapperBorder: parseFloat(getComputedStyle(document.querySelector('#section-routine .routine-hero-metrics')).borderTopWidth),
      metricWrapperShadow: getComputedStyle(document.querySelector('#section-routine .routine-hero-metrics')).boxShadow,
    };
  })()`);

  assert(routine.count === 11, `Expected 11 routine cards, found ${routine.count}`, failures);
  assert(routine.positions.every((position) => position === 'sticky'), `Desktop routine cards did not restore sticky scrolling (${routine.positions.join(', ')})`, failures);
  assert(routine.tops[0] >= 90 && routine.tops.slice(1).every((top, index) => Math.abs((top - routine.tops[index]) - 5) <= 0.1), `Routine cards do not use progressive deck offsets (${routine.tops.join(', ')})`, failures);
  assert(routine.stackIndexes.every((index, position) => index === position) && routine.zIndexes.slice(1).every((zIndex, index) => zIndex > routine.zIndexes[index]), `Routine deck order is incorrect (${routine.stackIndexes.join(', ')} / ${routine.zIndexes.join(', ')})`, failures);
  assert(routine.obsoleteStages === 0, `Routine still contains ${routine.obsoleteStages} isolated release stages`, failures);
  assert(routine.deckSpacerDisplay === 'block' && routine.deckSpacerBasis >= 250, `Routine deck has no final scroll runway (${routine.deckSpacerDisplay}/${routine.deckSpacerBasis})`, failures);
  assert(routine.backgrounds.every((background) => !/79, 224, 142|22, 135, 91/.test(background)), 'Routine cards still use a green background wash', failures);
  assert(routine.backgrounds.every((background) => /57, 145, 239|25, 42, 64|245, 250, 255|221, 235, 249/.test(background)), 'Routine cards are not using the new cool-blue material', failures);
  assert(routine.borders.every((border) => border === 0), `Routine cards retain a visible hard border (${routine.borders.join(', ')})`, failures);
  assert(routine.metricWrapperBorder === 0 && routine.metricWrapperShadow === 'none', `Routine metrics retain a doubled outer frame (${routine.metricWrapperBorder}px / ${routine.metricWrapperShadow})`, failures);

  const routineMotion = await client.evaluate(`(async () => {
    document.documentElement.style.scrollBehavior = 'auto';
    const cards = Array.from(document.querySelectorAll('#section-routine .routine-entry')).slice(0, 3);
    const stickyTops = cards.map((card) => parseFloat(getComputedStyle(card).top));
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const thirdAbsoluteTop = cards[2].getBoundingClientRect().top + scrollY;
    scrollTo(0, Math.max(0, thirdAbsoluteTop - stickyTops[2] + 24));
    await settle();
    const rects = cards.map((card) => {
      const rect = card.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    });
    return { stickyTops, rects };
  })()`);
  assert(routineMotion.rects.every((rect, index) => Math.abs(rect.top - routineMotion.stickyTops[index]) <= 2), `Routine cards do not settle into the stacked deck (${JSON.stringify(routineMotion)})`, failures);
  assert(routineMotion.rects[1].top < routineMotion.rects[0].bottom && routineMotion.rects[2].top < routineMotion.rects[1].bottom, `Routine cards do not layer over one another (${JSON.stringify(routineMotion)})`, failures);
  await wait(250);
  await client.screenshot('layout-home-routine-desktop.png');

  const edgeTreatments = await client.evaluate(`(() => {
    const portfolioViewport = document.querySelector('#section-portfolio .portfolio-carousel-viewport');
    const bravoViewport = document.querySelector('#section-bravo .bravo-carousel-viewport');
    const workingMarquee = document.querySelector('#section-contact .working-with-marquee');
    const workingShell = document.querySelector('#section-contact .working-with-shell');
    const workingHeading = document.querySelector('#section-contact .section-heading h2 strong');
    return {
      portfolioEndcap: getComputedStyle(document.querySelector('#section-portfolio .portfolio-carousel-shell'), '::before').display,
      bravoEndcap: getComputedStyle(document.querySelector('#section-bravo .bravo-carousel-shell'), '::before').display,
      workingEndcap: getComputedStyle(workingMarquee, '::before').display,
      portfolioMask: getComputedStyle(portfolioViewport).maskImage,
      bravoMask: getComputedStyle(bravoViewport).maskImage,
      workingMask: getComputedStyle(workingMarquee).maskImage,
      workingBorder: parseFloat(getComputedStyle(workingShell).borderTopWidth),
      workingRadius: parseFloat(getComputedStyle(workingShell).borderTopLeftRadius),
      workingHeadingFont: getComputedStyle(workingHeading).fontFamily,
      workingHeadingStyle: getComputedStyle(workingHeading).fontStyle,
      workingHeadingBackground: getComputedStyle(workingHeading).backgroundImage,
      workingLogoBorders: Array.from(workingMarquee.querySelectorAll('.working-with-logo:not([aria-hidden="true"])')).map((logo) => parseFloat(getComputedStyle(logo).borderTopWidth)),
      workingLogoPadding: Array.from(workingMarquee.querySelectorAll('.working-with-logo:not([aria-hidden="true"])')).map((logo) => parseFloat(getComputedStyle(logo).paddingTop)),
      logoAlts: Array.from(workingMarquee.querySelectorAll('.working-with-logo:not([aria-hidden="true"]) img')).map((image) => image.alt)
    };
  })()`);

  assert(edgeTreatments.portfolioEndcap === 'none' && edgeTreatments.bravoEndcap === 'none' && edgeTreatments.workingEndcap === 'none', 'A carousel still uses opaque rectangular edge overlays', failures);
  assert([edgeTreatments.portfolioMask, edgeTreatments.bravoMask, edgeTreatments.workingMask].every((mask) => mask !== 'none'), 'A carousel is missing its transparent content mask', failures);
  assert(edgeTreatments.workingBorder === 0 && edgeTreatments.workingRadius >= 40, `Working With outer surface still has a sharp rim (${edgeTreatments.workingBorder}px/${edgeTreatments.workingRadius}px)`, failures);
  assert(edgeTreatments.workingHeadingStyle === 'normal' && edgeTreatments.workingHeadingBackground !== 'none', `Working With title does not match the main gradient heading system (${edgeTreatments.workingHeadingFont}/${edgeTreatments.workingHeadingStyle})`, failures);
  assert(edgeTreatments.workingLogoBorders.every((border) => border === 0) && edgeTreatments.workingLogoPadding.every((padding) => padding <= 9), `Working With logo cards retain a thick frame (${edgeTreatments.workingLogoBorders.join(', ')} / ${edgeTreatments.workingLogoPadding.join(', ')})`, failures);
  assert(edgeTreatments.logoAlts.every(Boolean), 'Working With contains unnamed visible logos', failures);

  for (const [selector, filename] of [
    ['#section-portfolio', 'layout-home-portfolio-light.png'],
    ['#section-bravo', 'layout-home-bravo-light.png'],
    ['#section-contact .working-with-shell', 'layout-home-working-with-light.png']
  ]) {
    await client.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
    await wait(250);
    await client.screenshot(filename);
  }

  const firstVideoSource = hero.videoSource;
  await client.navigate('index.html');
  await wait(300);
  const nextVideoSource = await client.evaluate(`document.querySelector('[data-hero-background-video]').getAttribute('src') || ''`);
  assert(nextVideoSource.startsWith('videos/home/light/') && nextVideoSource !== firstVideoSource, `Light homepage video did not randomize without an immediate repeat (${firstVideoSource} -> ${nextVideoSource})`, failures);

  await client.evaluate(`document.querySelector('[data-site-nav="tasks"] .nav-link').click()`);
  let clickedPath = '';
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await wait(100);
    clickedPath = await client.evaluate(`window.location.pathname`);
    if (clickedPath.endsWith('/tasks.html')) break;
  }
  assert(clickedPath.endsWith('/tasks.html'), `Tasks navbar control did not open tasks.html (${clickedPath})`, failures);
  await client.close();
}

async function validateAcademicDesktop(failures) {
  const client = await createClient(1440, 1000, 'dark', false);
  await client.navigate('academic.html');
  await wait(900);
  await client.screenshot('layout-academic-journey-hero-dark.png');
  await client.evaluate(`document.querySelector('#section-timeline').scrollIntoView({ block: 'start' })`);
  await wait(900);

  const interaction = await client.evaluate(`(async () => {
    const leftStop = document.querySelector('#semester-1');
    const leftTrigger = leftStop.querySelector('.journey-stop-toggle');
    const leftCard = leftStop.querySelector('.journey-stop-panel');
    leftStop.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise((resolve) => setTimeout(resolve, 700));
    const leftButtonRect = leftTrigger.getBoundingClientRect();
    const leftCardRect = leftCard.getBoundingClientRect();
    const leftHit = document.elementFromPoint(leftButtonRect.left + leftButtonRect.width / 2, leftButtonRect.top + leftButtonRect.height / 2);
    const leftExpandedHeight = leftCardRect.height;
    const leftButtonReachable = leftHit === leftTrigger || leftTrigger.contains(leftHit);
    const leftButtonContained = leftButtonRect.left >= leftCardRect.left && leftButtonRect.right <= leftCardRect.right && leftButtonRect.top >= leftCardRect.top && leftButtonRect.bottom <= leftCardRect.bottom;
    leftTrigger.click();
    await new Promise((resolve) => setTimeout(resolve, 520));
    const leftCollapsed = leftTrigger.getAttribute('aria-expanded');
    const leftCollapsedHeight = leftCard.getBoundingClientRect().height;
    leftTrigger.click();
    await new Promise((resolve) => setTimeout(resolve, 520));

    const stop = document.querySelector('#semester-3');
    const trigger = stop.querySelector('.journey-stop-toggle');
    const panel = document.getElementById(trigger.getAttribute('aria-controls'));
    const before = trigger.getAttribute('aria-expanded');
    trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 520));
    const expanded = trigger.getAttribute('aria-expanded');
    const panelExpanded = panel.getAttribute('aria-hidden');
    const courseCount = panel.querySelectorAll('.journey-course').length;
    trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 520));
    return {
      leftButtonReachable,
      leftButtonContained,
      leftCollapsed,
      leftExpandedAgain: leftTrigger.getAttribute('aria-expanded'),
      leftExpandedHeight,
      leftCollapsedHeight,
      before,
      expanded,
      panelExpanded,
      collapsed: trigger.getAttribute('aria-expanded'),
      panelCollapsed: panel.getAttribute('aria-hidden'),
      courseCount
    };
  })()`);

  assert(interaction.leftButtonReachable && interaction.leftButtonContained, 'Left-side semester toggle is obstructed or outside its card', failures);
  assert(interaction.leftCollapsed === 'false' && interaction.leftExpandedAgain === 'true' && interaction.leftCollapsedHeight < interaction.leftExpandedHeight - 80, `Left-side semester toggle does not resize reliably (${interaction.leftExpandedHeight}px -> ${interaction.leftCollapsedHeight}px)`, failures);
  assert(interaction.before === 'false' && interaction.expanded === 'true' && interaction.panelExpanded === 'false', 'Semester course manifest does not expand accessibly', failures);
  assert(interaction.collapsed === 'false' && interaction.panelCollapsed === 'true' && interaction.courseCount === 3, 'Semester course manifest does not collapse or retain its courses', failures);

  await client.evaluate(`document.querySelector('#semester-5').scrollIntoView({ block: 'center' })`);
  await wait(1250);

  const timeline = await client.evaluate(`(() => {
    const track = document.querySelector('#timelineTrack');
    const map = document.querySelector('#journeyMap');
    const road = document.querySelector('#journeyRoadBase');
    const progressPath = document.querySelector('#journeyRoadProgress');
    const cards = Array.from(document.querySelectorAll('.journey-stop'));
    const panels = Array.from(document.querySelectorAll('.journey-stop-panel'));
    const pins = Array.from(document.querySelectorAll('.journey-pin'));
    const courses = Array.from(document.querySelectorAll('.journey-course'));
    const courseRoutes = Array.from(document.querySelectorAll('a.journey-course-route'));
    const semesterRoutes = Array.from(document.querySelectorAll('a.academic-semester-action'));
    const jumpRoutes = Array.from(document.querySelectorAll('.semester-jumpbar-links a'));
    const incompleteCourses = courses.filter((course) => course.classList.contains('incomplete'));
    const degreeKicker = document.querySelector('.journey-campus-toolbar .panel-kicker');
    const heroAction = document.querySelector('.academic-actions .btn');
    const heroActionStyle = getComputedStyle(heroAction);
    const routeNav = document.querySelector('.journey-route-nav');
    const campusPanel = document.querySelector('.journey-campus-panel');
    const activePanel = document.querySelector('.journey-stop-panel');
    const surfaceStyles = [routeNav, campusPanel, activePanel].map((element) => {
      const style = getComputedStyle(element);
      return {
        backdrop: style.backdropFilter || style.webkitBackdropFilter || 'none',
        filter: style.filter,
        transform: style.transform
      };
    });
    const topPositions = cards.map((card) => card.offsetTop);
    const pinCenters = pins.map((pin) => {
      const rect = pin.getBoundingClientRect();
      return rect.left + rect.width / 2;
    });
    const courseLabels = courses.map((course) => course.querySelector('.journey-course-code').textContent.trim() + ' ' + course.querySelector('.journey-course-title').textContent.trim());
    const statValues = ['statSemesters', 'statSubjects', 'statMilestones', 'statCgpa'].map((id) => document.getElementById(id).textContent.trim());
    const mapCenter = map.getBoundingClientRect().left + map.getBoundingClientRect().width / 2;
    const cardPlacement = cards.map((card) => {
      const panelRect = card.querySelector('.journey-stop-panel').getBoundingClientRect();
      const panelCenter = panelRect.left + panelRect.width / 2;
      return card.classList.contains('is-left') ? panelCenter < mapCenter : panelCenter > mapCenter;
    });
    return {
      display: getComputedStyle(track).display,
      transform: getComputedStyle(track).transform,
      roadPath: road.getAttribute('d') || '',
      roadVisible: getComputedStyle(road).stroke !== 'none',
      progressOffset: parseFloat(getComputedStyle(progressPath).strokeDashoffset),
      activeSemester: document.querySelector('#academicJourney').getAttribute('data-active-semester'),
      activeNav: document.querySelector('.semester-jumpbar-links a[aria-current="step"]')?.getAttribute('data-semester-index'),
      progressValue: document.querySelector('#journeyProgress').getAttribute('aria-valuenow'),
      mapHeight: map.getBoundingClientRect().height,
      ordered: topPositions.every((top, index) => index === 0 || top > topPositions[index - 1]),
      stopDisplays: cards.map((card) => getComputedStyle(card).display),
      cardPlacement,
      pinSpread: Math.max(...pinCenters) - Math.min(...pinCenters),
      writingModes: panels.map((panel) => getComputedStyle(panel.querySelector('.journey-stop-title')).writingMode),
      docOverflow: document.documentElement.scrollWidth - innerWidth,
      cardCount: cards.length,
      courseCount: courses.length,
      courseRouteCount: courseRoutes.length,
      semesterRouteCount: semesterRoutes.length,
      jumpRouteCount: jumpRoutes.length,
      routeHrefs: courseRoutes.map((link) => link.getAttribute('href')),
      courseLabels,
      incompleteLabels: incompleteCourses.map((course) => course.querySelector('.journey-course-code').textContent.trim() + ' ' + course.querySelector('.journey-course-title').textContent.trim()),
      incompleteDots: incompleteCourses.map((course) => getComputedStyle(course.querySelector('.journey-course-status')).backgroundColor),
      snapshotDots: Array.from(document.querySelectorAll('#heroStrip .hero-strip-dot')).map((dot) => getComputedStyle(dot).backgroundColor),
      eighthSnapshotDot: getComputedStyle(document.querySelector('#heroStrip .hero-strip-node:last-child .hero-strip-dot')).backgroundColor,
      degreeKickerBackground: getComputedStyle(degreeKicker).backgroundColor,
      degreeKickerRadius: parseFloat(getComputedStyle(degreeKicker).borderTopLeftRadius),
      degreeKickerHeight: degreeKicker.getBoundingClientRect().height,
      heroActionAlignment: [heroActionStyle.alignItems, heroActionStyle.justifyContent, heroActionStyle.textAlign],
      surfaceStyles,
      roadFilter: getComputedStyle(road).filter,
      revealNodeCount: document.querySelectorAll('.will-reveal, .is-revealing, .hs-reveal').length,
      duplicateRevealScript: Array.from(document.scripts).some((script) => script.src.includes('home-page-system.js')),
      ambientBlobsHidden: Array.from(document.querySelectorAll('.tahoe-ambient i')).every((blob) => getComputedStyle(blob).display === 'none'),
      statValues,
      removedDestinationMeta: !document.querySelector('.journey-destination-meta'),
      removedScrollNote: !document.querySelector('.academic-scroll-note'),
      hasOldDetail: Boolean(document.querySelector('#timelineDetail')),
      hasOldCarousel: Boolean(document.querySelector('#section-semesters')),
      hasBrokenControls: Boolean(document.querySelector('[aria-controls="timelineDetail"]')),
      navLabels: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link')).map((link) => link.textContent.trim()),
      navHrefs: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link')).map((link) => link.getAttribute('href')),
      jumpbarPosition: getComputedStyle(document.querySelector('.semester-jumpbar')).position
    };
  })()`);

  assert(timeline.display === 'block' && timeline.transform === 'none', `Academic journey track is not in natural document flow (${timeline.display}, ${timeline.transform})`, failures);
  assert(timeline.stopDisplays.every((display) => display === 'grid') && timeline.cardPlacement.every(Boolean), `Academic milestone columns are unstable (${timeline.stopDisplays.join(', ')} / ${timeline.cardPlacement.join(', ')})`, failures);
  assert(timeline.roadPath.length > 80 && timeline.roadVisible, 'Academic journey road was not drawn', failures);
  assert(timeline.mapHeight >= 4 * 1000 && timeline.ordered && timeline.pinSpread >= 100, `Academic journey lacks cinematic depth/order (${timeline.mapHeight}px, spread ${timeline.pinSpread}px)`, failures);
  assert(timeline.writingModes.every((mode) => mode === 'horizontal-tb'), 'Semester journey titles are not horizontal', failures);
  assert(timeline.cardCount === 8 && timeline.courseCount === 17, `Academic journey is incomplete (${timeline.cardCount} stops, ${timeline.courseCount} courses)`, failures);
  assert(timeline.courseRouteCount === 8 && timeline.semesterRouteCount === 0 && timeline.jumpRouteCount === 8, `Academic routes are incorrect (${timeline.courseRouteCount} course, ${timeline.semesterRouteCount} semester, ${timeline.jumpRouteCount} jump)`, failures);
  assert(timeline.routeHrefs.includes('firstSemester-introduction-to-programming.html') && timeline.routeHrefs.includes('secondSemester.html#subject-24') && timeline.routeHrefs.includes('sixthSemester-l1-capstone.html') && timeline.routeHrefs.includes('experience-capstone-i.html') && timeline.routeHrefs.includes('experience-internship-program-ii.html'), `Published course routes are missing (${timeline.routeHrefs.join(', ')})`, failures);
  assert(timeline.courseLabels.length === 17 && timeline.courseLabels[0] === '1.1 Introduction To Programming' && timeline.courseLabels[16] === '8.2 L3 Capstone', 'Academic course order changed during the journey redesign', failures);
  assert(timeline.incompleteLabels.includes('7.2 L2 Capstone') && timeline.incompleteLabels.includes('8.2 L3 Capstone'), `Semester 7/8 capstones are missing (${timeline.incompleteLabels.join(', ')})`, failures);
  assert(timeline.incompleteLabels.length === 4 && timeline.incompleteDots.every((color) => /rgb\((255,\s*(43|119),\s*(22|112)|214,\s*75,\s*73)\)/.test(color)), `In-progress courses are not marked with the warm status (${timeline.incompleteDots.join(', ')})`, failures);
  assert(timeline.snapshotDots.slice(0, 4).every((color) => /rgb\((99,\s*223,\s*161|22,\s*135,\s*91)\)/.test(color)) && timeline.snapshotDots.slice(4).every((color) => /rgb\((255,\s*(43|119),\s*(22|112)|214,\s*75,\s*73)\)/.test(color)), `Semester snapshot grouping is incorrect (${timeline.snapshotDots.join(', ')})`, failures);
  assert(/rgb\((255,\s*(43|119),\s*(22|112)|214,\s*75,\s*73)\)/.test(timeline.eighthSnapshotDot), `Semester 08 snapshot dot is not red (${timeline.eighthSnapshotDot})`, failures);
  assert(timeline.activeSemester === '5' && timeline.activeNav === '5' && timeline.progressValue === '5' && timeline.progressOffset < 0.8, `Scroll progress did not activate semester 5 (${timeline.activeSemester}, ${timeline.activeNav}, ${timeline.progressValue}, ${timeline.progressOffset})`, failures);
  assert(timeline.degreeKickerBackground !== 'rgba(0, 0, 0, 0)' && timeline.degreeKickerRadius >= 16 && timeline.degreeKickerHeight >= 32, `Degree Snapshot surface is malformed (${timeline.degreeKickerBackground}, ${timeline.degreeKickerRadius}px, ${timeline.degreeKickerHeight}px)`, failures);
  assert(timeline.heroActionAlignment.every((value) => value === 'center'), `Academic button text is not centered (${JSON.stringify(timeline.heroActionAlignment)})`, failures);
  assert(timeline.surfaceStyles.every((style) => style.backdrop === 'none' && style.filter === 'none' && style.transform === 'none'), `Academic scrolling surfaces reintroduced compositor effects (${JSON.stringify(timeline.surfaceStyles)})`, failures);
  assert(timeline.roadFilter === 'none' && timeline.revealNodeCount === 0 && !timeline.duplicateRevealScript && timeline.ambientBlobsHidden, `Academic scroll-performance guard regressed (road=${timeline.roadFilter}, reveals=${timeline.revealNodeCount}, duplicate=${timeline.duplicateRevealScript}, ambient=${timeline.ambientBlobsHidden})`, failures);
  assert(JSON.stringify(timeline.statValues) === JSON.stringify(['8', '17', '4', '9.12']), `Academic hero statistics are incorrect (${timeline.statValues.join(', ')})`, failures);
  assert(timeline.removedDestinationMeta && timeline.removedScrollNote, 'Removed academic summary pills or hero scroll note returned', failures);
  assert(!timeline.hasOldDetail && !timeline.hasOldCarousel && !timeline.hasBrokenControls, 'Removed academic detail/carousel UI is still present or referenced', failures);
  assert(JSON.stringify(timeline.navLabels) === JSON.stringify(['Back', 'Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Epics', 'Track', 'Calendar']), `Secondary-page navigation is incorrect (${timeline.navLabels.join(', ')})`, failures);
  assert(JSON.stringify(timeline.navHrefs.slice(1)) === JSON.stringify(['index.html#section-home', 'academic.html', 'experince.html', 'tasks.html', 'epics.html', 'trackmanu.html#overview', 'calendar.html']), `Secondary-page navigation routes are incorrect (${timeline.navHrefs.join(', ')})`, failures);
  assert(timeline.jumpbarPosition === 'sticky', `Semester jump bar is not sticky (${timeline.jumpbarPosition})`, failures);
  assert(timeline.docOverflow <= 1, `Academic page overflows horizontally by ${timeline.docOverflow}px`, failures);
  await client.screenshot('layout-academic-journey-midpoint-dark.png');
  await client.evaluate(`document.querySelector('#journeyDestination').scrollIntoView({ block: 'center' })`);
  await wait(1250);
  await client.screenshot('layout-academic-journey-destination-dark.png');
  await client.close();
}

async function validateAcademicLightJourney(failures) {
  const client = await createClient(1200, 900, 'light', false);
  await client.navigate('academic.html');
  await client.evaluate(`(() => {
    const stop = document.querySelector('#semester-2');
    const trigger = stop.querySelector('.journey-stop-toggle');
    if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
    stop.scrollIntoView({ block: 'center' });
  })()`);
  await wait(1250);

  const state = await client.evaluate(`(() => {
    const stop = document.querySelector('#semester-2');
    const panel = stop.querySelector('.journey-stop-panel');
    const details = stop.querySelector('.journey-stop-details');
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      activeSemester: document.querySelector('#academicJourney').getAttribute('data-active-semester'),
      expanded: stop.querySelector('.journey-stop-toggle').getAttribute('aria-expanded'),
      detailsHidden: details.getAttribute('aria-hidden'),
      panelBackground: getComputedStyle(panel).backgroundImage,
      panelColor: getComputedStyle(panel).color,
      roadPath: document.querySelector('#journeyRoadBase').getAttribute('d') || '',
      overflow: document.documentElement.scrollWidth - innerWidth
    };
  })()`);

  assert(state.theme === 'light' && state.activeSemester === '2', `Light academic journey did not activate semester 2 (${state.theme}, ${state.activeSemester})`, failures);
  assert(state.expanded === 'true' && state.detailsHidden === 'false', 'Light academic course manifest is not readable when expanded', failures);
  assert(state.panelBackground !== 'none' && state.panelColor !== 'rgba(0, 0, 0, 0)' && state.roadPath.length > 80, 'Light academic journey lost its adaptive surface or road', failures);
  assert(state.overflow <= 1, `Light academic journey overflows horizontally by ${state.overflow}px`, failures);
  await client.screenshot('layout-academic-journey-midpoint-light.png');
  await client.close();
}

async function validateShortDarkHome(failures) {
  const client = await createClient(1254, 469, 'dark', false);
  await client.navigate('index.html');
  await wait(1700);
  const state = await client.evaluate(`(() => {
    const name = document.querySelector('#section-home #heroName');
    const nameRect = name.getBoundingClientRect();
    const copyRect = document.querySelector('#section-home .hero-copy-panel').getBoundingClientRect();
    const actionRect = document.querySelector('#section-home .hero-actions').getBoundingClientRect();
    const letters = Array.from(name.querySelectorAll('.hero-name-letter'));
    const lastWord = name.querySelector('.hero-name-word:last-child');
    const video = document.querySelector('[data-hero-background-video]');
    return {
      nameRight: nameRect.right,
      copyRight: copyRect.right,
      nameTop: nameRect.top,
      nameBottom: nameRect.bottom,
      actionBottom: actionRect.bottom,
      fontSize: parseFloat(getComputedStyle(name).fontSize),
      fill: getComputedStyle(name).webkitTextFillColor,
      lastWordFill: lastWord ? getComputedStyle(lastWord).webkitTextFillColor : '',
      letterOpacity: letters.map((letter) => parseFloat(getComputedStyle(letter).opacity)),
      videoSource: video.getAttribute('src') || '',
      videoTheme: video.getAttribute('data-video-theme') || '',
      overflow: document.documentElement.scrollWidth - innerWidth
    };
  })()`);

  assert(state.nameRight <= state.copyRight + 1 && state.overflow <= 1, `Dark hero name clips horizontally (${JSON.stringify(state)})`, failures);
  assert(state.fontSize <= 76.5 && state.nameTop >= 0 && state.nameBottom <= 469, `Dark hero name is oversized for a short desktop (${JSON.stringify(state)})`, failures);
  assert(state.actionBottom <= 469, `Dark hero actions fall below the short viewport (${JSON.stringify(state)})`, failures);
  assert(state.fill === 'rgb(247, 251, 255)' && state.lastWordFill === 'rgb(201, 227, 255)', `Dark hero name colors do not render reliably (${state.fill}/${state.lastWordFill})`, failures);
  assert(state.letterOpacity.every((opacity) => opacity >= 0.99), `Dark hero name animation leaves letters incomplete (${state.letterOpacity.join(', ')})`, failures);
  assert(state.videoTheme === 'dark' && state.videoSource.startsWith('videos/home/dark/'), `Dark homepage selected the wrong video pool (${state.videoTheme}: ${state.videoSource})`, failures);
  await client.screenshot('layout-home-short-dark.png');

  const accents = await client.evaluate(`(() => {
    const sample = (selector, pseudo, properties) => {
      const element = document.querySelector(selector);
      if (!element) return [selector + ':missing'];
      const style = getComputedStyle(element, pseudo || null);
      return properties.map((property) => selector + ':' + property + '=' + (property.startsWith('--') ? style.getPropertyValue(property) : style[property]));
    };
    return [
      ...sample('#section-resume', null, ['--career-accent']),
      ...sample('#section-resume .career-column-icon', null, ['color']),
      ...sample('#section-resume .career-role', '::before', ['backgroundImage']),
      ...sample('#section-presence', null, ['--presence-accent-rgb']),
      ...sample('#section-presence .presence-kicker', null, ['color']),
      ...sample('#section-presence', '::before', ['backgroundImage']),
      ...sample('#section-bravo', '::before', ['backgroundImage']),
      ...sample('#section-bravo .bravo-card', '::before', ['backgroundImage']),
      ...sample('#section-blog', '::before', ['backgroundImage']),
      ...sample('#section-blog .blog-preview-orbit', null, ['boxShadow']),
      ...sample('#section-contact', '::before', ['backgroundImage']),
      ...sample('#section-portfolio', '::before', ['backgroundImage']),
      ...sample('#section-portfolio .single-portfolio.packaging', null, ['--portfolio-accent', '--portfolio-accent-soft']),
      ...sample('#section-routine .routine-kicker', null, ['color', 'backgroundColor', 'borderColor']),
      ...sample('#section-routine .routine-badge--focus', null, ['color', 'backgroundColor']),
      ...sample('#section-routine .routine-badge--health', null, ['color', 'backgroundColor']),
      ...sample('.site-footer .text-primary', null, ['color'])
    ];
  })()`);
  const forbiddenDecorativeGreen = /(?:186,\s*201,\s*100|223,\s*255,\s*121|215,\s*244,\s*95|79,\s*224,\s*142|99,\s*223,\s*161|22,\s*135,\s*91)/;
  const greenAccents = accents.filter((value) => forbiddenDecorativeGreen.test(value));
  assert(greenAccents.length === 0, `Dark mode retains decorative green accents (${greenAccents.join('; ')})`, failures);

  await client.evaluate(`document.querySelector('#section-resume').scrollIntoView({ block: 'center' })`);
  await wait(2250);
  await client.screenshot('layout-home-career-dark.png');
  await client.close();
}

async function validateCroweExpeditionControls(failures) {
  const desktop = await createClient(768, 900, 'dark', false);
  await desktop.navigate('experince.html');
  await wait(900);
  const desktopState = await desktop.evaluate(`(() => {
    const button = document.querySelector('.expedition-hero__actions .expedition-button');
    const style = getComputedStyle(button);
    return {
      alignment: [style.alignItems, style.justifyContent, style.textAlign],
      buttonClip: button.scrollWidth - button.clientWidth,
      courseHrefs: Array.from(document.querySelectorAll('[data-course-action][href]'), (link) => link.getAttribute('href')),
      navLabels: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link'), (link) => link.textContent.trim()),
      navHrefs: Array.from(document.querySelectorAll('#pb-navbar .navbar-nav .nav-link'), (link) => link.getAttribute('href')),
      overflow: document.documentElement.scrollWidth - innerWidth
    };
  })()`);
  assert(desktopState.alignment.every((value) => value === 'center') && desktopState.buttonClip <= 0, `Crowe Horwath action text is not centered at tablet width (${JSON.stringify(desktopState)})`, failures);
  assert(['experience-capstone-i.html', 'experience-internship-program-ii.html', 'experience-crw-i.html'].every((href) => desktopState.courseHrefs.includes(href)), `Crowe Horwath expedition routes are incomplete (${desktopState.courseHrefs.join(', ')})`, failures);
  assert(JSON.stringify(desktopState.navLabels) === JSON.stringify(['Back', 'Home', 'Bennett University', 'Crowe Horwath', 'Task', 'Epics', 'Track', 'Calendar']), `Crowe Horwath navigation is incorrect (${desktopState.navLabels.join(', ')})`, failures);
  assert(JSON.stringify(desktopState.navHrefs.slice(1)) === JSON.stringify(['index.html#section-home', 'academic.html', 'experince.html', 'tasks.html', 'epics.html', 'trackmanu.html#overview', 'calendar.html']), `Crowe Horwath navigation routes are incorrect (${desktopState.navHrefs.join(', ')})`, failures);
  assert(desktopState.overflow <= 1, `Crowe Horwath expedition overflows at tablet width by ${desktopState.overflow}px`, failures);
  await desktop.screenshot('layout-crowe-expedition-tablet-dark.png');
  await desktop.close();

  const compact = await createClient(320, 800, 'dark', true);
  await compact.navigate('experince.html');
  await wait(900);
  const compactState = await compact.evaluate(`(() => {
    const button = document.querySelector('.expedition-hero__actions .expedition-button');
    const style = getComputedStyle(button);
    return {
      alignment: [style.alignItems, style.justifyContent, style.textAlign],
      clip: button.scrollWidth - button.clientWidth,
      overflow: document.documentElement.scrollWidth - innerWidth
    };
  })()`);
  assert(compactState.alignment.every((value) => value === 'center') && compactState.clip <= 0 && compactState.overflow <= 1, `Compact Crowe Horwath action layout clips or loses centered text (${JSON.stringify(compactState)})`, failures);
  await compact.screenshot('layout-crowe-expedition-compact-dark.png');
  await compact.close();
}

async function validateLegacyLightSurfaces(failures) {
  const legacyGreen = /(?:158,\s*175,\s*87|162,\s*180,\s*90|186,\s*201,\s*100)/;
  const whiteInk = /rgba?\(255,\s*255,\s*255/;

  const semester = await createClient(1440, 1000, 'light', false);
  await semester.navigate('secondSemester.html');
  await wait(900);
  const semesterState = await semester.evaluate(`(() => {
    const ready = document.querySelector('.subject-nav-status.ready');
    const kicker = document.querySelector('.panel-kicker');
    const downloadCopy = document.querySelector('.download-card > div:not(.download-card-icon) > span');
    const downloadIcon = document.querySelector('.download-card-icon span');
    return {
      readyColor: getComputedStyle(ready).color,
      readyBackground: getComputedStyle(ready).backgroundColor,
      kickerBackground: getComputedStyle(kicker).backgroundColor,
      downloadColor: getComputedStyle(downloadCopy).color,
      downloadIconColor: getComputedStyle(downloadIcon).color
    };
  })()`);
  assert(semesterState.readyColor === 'rgb(11, 59, 36)' && semesterState.readyBackground === 'rgb(18, 203, 99)', `Light Ready status is unreadable (${semesterState.readyColor} on ${semesterState.readyBackground})`, failures);
  assert(!legacyGreen.test(semesterState.kickerBackground), `Light semester kicker retains decorative lime (${semesterState.kickerBackground})`, failures);
  assert(!whiteInk.test(semesterState.downloadColor), `Light semester download copy retains white ink (${semesterState.downloadColor})`, failures);
  assert(semesterState.downloadIconColor === 'rgb(8, 104, 215)', `Light semester download icon lost its blue accent (${semesterState.downloadIconColor})`, failures);
  await semester.screenshot('layout-semester-light-contrast.png');
  await semester.close();

  const capstone = await createClient(1440, 1000, 'light', false);
  await capstone.navigate('sixthSemester-l1-capstone.html');
  await capstone.evaluate(`(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    document.querySelector('.opportunities-layout').scrollIntoView({ block: 'center', behavior: 'auto' });
  })()`);
  await wait(650);
  const opportunityState = await capstone.evaluate(`(() => {
    const surfaces = Array.from(document.querySelectorAll('.official-opportunity-card, .opportunity-stat, .opportunity-form-panel, .opportunity-board, .opportunity-lane'));
    const labels = Array.from(document.querySelectorAll('.official-opportunity-window, .opportunity-stat-label, .opportunity-stat-value, .opportunity-stat-sub, .opportunity-field > span, .opportunity-board-chip, .opportunity-route, .opportunity-route-copy, .opportunity-empty'));
    return {
      backgrounds: surfaces.map((surface) => getComputedStyle(surface).backgroundImage),
      borders: surfaces.map((surface) => parseFloat(getComputedStyle(surface).borderTopWidth)),
      colors: labels.map((label) => getComputedStyle(label).color)
    };
  })()`);
  assert(opportunityState.backgrounds.every((background) => /248,\s*252,\s*255|226,\s*238,\s*250|207,\s*228,\s*248/.test(background)), `Light capstone opportunities retain dark card materials (${opportunityState.backgrounds.join('; ')})`, failures);
  assert(opportunityState.borders.every((border) => border === 0), `Light capstone opportunities retain hard card borders (${opportunityState.borders.join(', ')})`, failures);
  assert(opportunityState.colors.every((color) => !whiteInk.test(color)), `Light capstone opportunities retain white text (${opportunityState.colors.join(', ')})`, failures);
  await capstone.screenshot('layout-capstone-opportunities-light.png');

  await capstone.evaluate(`document.querySelector('.skills-shell').scrollIntoView({ block: 'center', behavior: 'auto' })`);
  await wait(650);
  const skillState = await capstone.evaluate(`(() => {
    const cards = Array.from(document.querySelectorAll('.skill-card'));
    return {
      backgrounds: cards.map((card) => getComputedStyle(card).backgroundImage),
      borders: cards.map((card) => parseFloat(getComputedStyle(card).borderTopWidth)),
      chipColors: Array.from(document.querySelectorAll('.skill-chip')).map((chip) => getComputedStyle(chip).color),
      weekColors: Array.from(document.querySelectorAll('.skill-weeks')).map((week) => getComputedStyle(week).color)
    };
  })()`);
  assert(skillState.backgrounds.every((background) => /248,\s*252,\s*255|226,\s*238,\s*250/.test(background)) && skillState.borders.every((border) => border === 0), 'Light capstone skills retain dark card materials or hard borders', failures);
  assert(skillState.chipColors.every((color) => color === 'rgb(8, 104, 215)') && skillState.weekColors.every((color) => !whiteInk.test(color)), `Light capstone skill labels are unreadable (${skillState.chipColors.join(', ')} / ${skillState.weekColors.join(', ')})`, failures);
  await capstone.screenshot('layout-capstone-skills-light.png');
  await capstone.close();
}

async function validateCompactHome(failures) {
  const client = await createClient(390, 844, 'dark', true);
  await client.navigate('index.html');
  await wait(1300);
  const state = await client.evaluate(`(() => {
    const copy = document.querySelector('#section-home .hero-copy-panel').getBoundingClientRect();
    const title = document.querySelector('#section-home .hero-title strong').getBoundingClientRect();
    const actions = document.querySelector('#section-home .hero-actions');
    return {
      titleRight: title.right,
      copyRight: copy.right,
      columns: getComputedStyle(actions).gridTemplateColumns.split(' ').length,
      actionWidth: actions.getBoundingClientRect().width,
      copyWidth: copy.width,
      buttonHeights: Array.from(actions.querySelectorAll('.hero-btn')).map((button) => button.getBoundingClientRect().height),
      overflow: document.documentElement.scrollWidth - innerWidth
    };
  })()`);

  assert(state.titleRight <= state.copyRight + 1, 'Compact hero name exceeds its copy panel', failures);
  assert(state.columns === 1, `Compact hero controls do not form a dialog-style vertical stack (${state.columns})`, failures);
  assert(state.actionWidth <= state.copyWidth + 1, 'Compact hero action group exceeds its panel', failures);
  assert(state.buttonHeights.every((height) => height >= 50), `Compact hero controls are below 50px (${state.buttonHeights.join(', ')})`, failures);
  assert(state.overflow <= 1, `Compact homepage overflows horizontally by ${state.overflow}px`, failures);
  await client.screenshot('layout-home-compact.png');

  await client.evaluate(`document.documentElement.setAttribute('data-theme', 'light')`);
  await wait(120);
  const lightRoutine = await client.evaluate(`(() => {
    const rootText = getComputedStyle(document.body).color;
    const kicker = document.querySelector('#section-routine .routine-kicker');
    const nodeLabels = Array.from(document.querySelectorAll('#section-routine .routine-flow-node > span'));
    const microLabel = document.querySelector('#section-routine .routine-time-block small');
    const cards = Array.from(document.querySelectorAll('#section-routine .routine-entry'));
    const timeline = document.querySelector('#section-routine .routine-timeline');
    return {
      kickerColor: getComputedStyle(kicker).color,
      nodeColors: nodeLabels.map((label) => getComputedStyle(label).color),
      nodeOverflowX: Math.max(0, ...nodeLabels.map((label) => label.scrollWidth - label.clientWidth)),
      nodeOverflowY: Math.max(0, ...nodeLabels.map((label) => label.scrollHeight - label.clientHeight)),
      microColor: getComputedStyle(microLabel).color,
      cardPositions: cards.map((card) => getComputedStyle(card).position),
      cardBackgrounds: cards.map((card) => getComputedStyle(card).backgroundImage),
      cardBorders: cards.map((card) => parseFloat(getComputedStyle(card).borderTopWidth)),
      obsoleteStages: document.querySelectorAll('#section-routine .routine-entry-stage').length,
      deckSpacerDisplay: getComputedStyle(timeline, '::after').display,
      rootText
    };
  })()`);

  assert(lightRoutine.kickerColor === 'rgb(8, 104, 215)', `Light routine kicker is not using the intended readable blue (${lightRoutine.kickerColor})`, failures);
  assert(lightRoutine.nodeColors.every((color) => color === lightRoutine.rootText), `Light routine nodes do not use adaptive dark text (${lightRoutine.nodeColors.join(', ')})`, failures);
  assert(lightRoutine.nodeOverflowX <= 0 && lightRoutine.nodeOverflowY <= 0, `Compact routine node text clips by ${lightRoutine.nodeOverflowX}px × ${lightRoutine.nodeOverflowY}px`, failures);
  assert(lightRoutine.microColor !== 'rgba(34, 51, 75, 0.48)', 'Light routine micro-labels still use the low-contrast soft token', failures);
  assert(lightRoutine.cardPositions.every((position) => position !== 'sticky'), `Compact routine retained desktop sticky cards (${lightRoutine.cardPositions.join(', ')})`, failures);
  assert(lightRoutine.obsoleteStages === 0 && lightRoutine.deckSpacerDisplay === 'none', `Compact routine retained desktop deck scaffolding (${lightRoutine.obsoleteStages}/${lightRoutine.deckSpacerDisplay})`, failures);
  assert(lightRoutine.cardBackgrounds.every((background) => !/79, 224, 142|22, 135, 91/.test(background)), 'Compact routine cards still use a green background wash', failures);
  assert(lightRoutine.cardBackgrounds.every((background) => /68, 151, 238|245, 250, 255|221, 235, 249/.test(background)) && lightRoutine.cardBorders.every((border) => border === 0), 'Compact routine cards are not clean cool-blue surfaces', failures);
  await client.evaluate(`(() => {
    const first = document.querySelector('#section-routine .routine-entry');
    first.scrollIntoView({ block: 'start' });
    scrollBy(0, -70);
  })()`);
  await wait(180);
  await client.screenshot('layout-home-routine-compact-light.png');
  await client.close();
}

async function validateAcademicReducedMotion(failures) {
  const client = await createClient(834, 1112, 'light', false, true);
  await client.navigate('academic.html');
  await wait(700);

  const state = await client.evaluate(`(async () => {
    const route = document.querySelector('.semester-jumpbar-links a[href="#semester-3"]');
    const card = document.querySelector('#semester-3 .journey-stop-panel');
    const stop = document.querySelector('#semester-3');
    const traveler = document.querySelector('#journeyTraveler');
    route.click();
    await new Promise((resolve) => setTimeout(resolve, 120));
    const animations = document.getAnimations({ subtree: true }).filter((animation) => {
      const timing = animation.effect && animation.effect.getComputedTiming();
      return timing && Number(timing.duration) > 1 && animation.playState === 'running';
    });
    return {
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
      cardTransition: getComputedStyle(card).transitionDuration,
      cardOpacity: getComputedStyle(card).opacity,
      cardTranslate: getComputedStyle(card).translate,
      cardScale: getComputedStyle(card).scale,
      cardClip: getComputedStyle(card).clipPath,
      cardFilter: getComputedStyle(card).filter,
      stopOpacity: getComputedStyle(stop).opacity,
      travelerDisplay: getComputedStyle(traveler).display,
      runningAnimations: animations.length,
      activeSemester: document.querySelector('#academicJourney').getAttribute('data-active-semester'),
      hash: location.hash
    };
  })()`);

  assert(state.reducedMotion, 'Reduced-motion emulation did not apply to academic page', failures);
  assert(state.scrollBehavior === 'auto', `Academic directory retains smooth scrolling under reduced motion (${state.scrollBehavior})`, failures);
  assert(state.cardTransition.split(',').every((duration) => parseFloat(duration) <= 0.001), `Academic journey retains animated transitions under reduced motion (${state.cardTransition})`, failures);
  assert(state.cardOpacity === '1' && /^(none|0px( 0px)?)$/.test(state.cardTranslate) && /^(none|1)$/.test(state.cardScale) && state.cardClip === 'none' && state.cardFilter === 'none', `Academic panel reveal is not neutralized under reduced motion (${state.cardOpacity}, ${state.cardTranslate}, ${state.cardScale}, ${state.cardClip}, ${state.cardFilter})`, failures);
  assert(state.stopOpacity === '1' && state.travelerDisplay === 'none' && state.runningAnimations === 0, `Reduced-motion journey still animates (${state.stopOpacity}, ${state.travelerDisplay}, ${state.runningAnimations})`, failures);
  assert(state.hash === '#semester-3', `Academic jump navigation did not reach semester 3 (${state.hash})`, failures);
  assert(state.activeSemester === '3', `Reduced-motion journey did not activate semester 3 (${state.activeSemester})`, failures);
  await client.close();
}

async function validateAcademicCompact(failures) {
  const client = await createClient(390, 844, 'dark', true);
  await client.navigate('academic.html');
  await client.evaluate(`document.querySelector('#section-timeline').scrollIntoView({ block: 'start' })`);
  await wait(850);

  await client.evaluate(`(() => {
    const trigger = document.querySelector('#semester-8 .journey-stop-toggle');
    if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
    document.querySelector('#semester-8').scrollIntoView({ block: 'center' });
  })()`);
  await wait(1250);

  const state = await client.evaluate(`(() => {
    const track = document.querySelector('#timelineTrack');
    const jumpLinks = document.querySelector('.semester-jumpbar-links');
    const finalJump = jumpLinks.querySelector('a:last-child').getBoundingClientRect();
    const jumpBounds = jumpLinks.getBoundingClientRect();
    const stops = Array.from(document.querySelectorAll('.journey-stop'));
    const cards = stops.map((stop) => stop.querySelector('.journey-stop-panel').getBoundingClientRect());
    const triggers = stops.map((stop) => stop.querySelector('.journey-stop-toggle').getBoundingClientRect());
    const finalPanel = document.querySelector('#semester-8 .journey-stop-details');
    const finalCourses = Array.from(finalPanel.querySelectorAll('.journey-course'));
    const road = document.querySelector('#journeyRoadBase');
    const traveler = document.querySelector('#journeyTraveler');
    const tops = stops.map((stop) => stop.offsetTop);
    return {
      display: getComputedStyle(track).display,
      finalJumpVisible: finalJump.left >= jumpBounds.left - 1 && finalJump.right <= jumpBounds.right + 1,
      jumpOverflow: jumpLinks.scrollWidth - jumpLinks.clientWidth,
      cardsInside: cards.every((card) => card.left >= -1 && card.right <= innerWidth + 1),
      triggerHeights: triggers.map((trigger) => trigger.height),
      finalExpanded: document.querySelector('#semester-8 .journey-stop-toggle').getAttribute('aria-expanded'),
      finalPanelHidden: finalPanel.getAttribute('aria-hidden'),
      finalCourseLabels: finalCourses.map((course) => course.querySelector('.journey-course-code').textContent.trim() + ' ' + course.querySelector('.journey-course-title').textContent.trim()),
      ordered: tops.every((top, index) => index === 0 || top > tops[index - 1]),
      roadPath: road.getAttribute('d') || '',
      travelerDisplay: getComputedStyle(traveler).display,
      overflow: document.documentElement.scrollWidth - innerWidth
    };
  })()`);

  assert(state.display === 'block' && state.ordered, `Compact academic journey is not in chronological document flow (${state.display}, ${state.ordered})`, failures);
  assert(state.finalJumpVisible && state.jumpOverflow <= 1, `Compact semester jump bar hides S8 (${state.jumpOverflow}px overflow)`, failures);
  assert(state.cardsInside, 'A compact academic milestone extends beyond the viewport', failures);
  assert(state.triggerHeights.every((height) => height >= 44), `Compact semester controls are below the 44px touch target (${state.triggerHeights.join(', ')})`, failures);
  assert(state.finalExpanded === 'true' && state.finalPanelHidden === 'false' && state.finalCourseLabels.join('|') === '8.1 Internship Program-II|8.2 L3 Capstone', `Compact semester 8 details are inaccessible (${state.finalCourseLabels.join(', ')})`, failures);
  assert(state.roadPath.length > 80 && state.travelerDisplay === 'none', 'Compact fallback did not retain the lightweight road', failures);
  assert(state.overflow <= 1, `Compact academic page overflows horizontally by ${state.overflow}px`, failures);
  await client.screenshot('layout-academic-journey-compact-dark.png');
  await client.close();
}

async function validateHomeReducedMotion(failures) {
  const client = await createClient(1200, 900, 'light', false, true);
  await client.navigate('index.html');
  await wait(650);
  const state = await client.evaluate(`(async () => {
    const portfolio = document.querySelector('#section-portfolio .portfolio-carousel-viewport');
    const bravo = document.querySelector('#section-bravo .bravo-carousel-viewport');
    const portfolioRequests = [];
    const bravoRequests = [];
    const portfolioScrollTo = portfolio.scrollTo.bind(portfolio);
    const bravoScrollTo = bravo.scrollTo.bind(bravo);
    portfolio.scrollTo = (options) => {
      portfolioRequests.push(options && options.behavior);
      portfolioScrollTo({ ...options, behavior: 'auto' });
    };
    bravo.scrollTo = (options) => {
      bravoRequests.push(options && options.behavior);
      bravoScrollTo({ ...options, behavior: 'auto' });
    };
    document.querySelector('[data-portfolio-nav="next"]').click();
    document.querySelector('[data-bravo-nav="next"]').click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    return {
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      portfolioRequests,
      bravoRequests,
      routinePositions: Array.from(document.querySelectorAll('#section-routine .routine-entry')).map((card) => getComputedStyle(card).position),
      workingAnimation: getComputedStyle(document.querySelector('#section-contact .working-with-track')).animationName
    };
  })()`);

  assert(state.reducedMotion, 'Reduced-motion emulation did not apply to homepage', failures);
  assert(state.portfolioRequests.length > 0 && state.portfolioRequests.every((behavior) => behavior === 'auto'), `Portfolio requested animated scrolling under reduced motion (${state.portfolioRequests.join(', ')})`, failures);
  assert(state.bravoRequests.length > 0 && state.bravoRequests.every((behavior) => behavior === 'auto'), `Bravo requested animated scrolling under reduced motion (${state.bravoRequests.join(', ')})`, failures);
  assert(state.routinePositions.every((position) => position !== 'sticky'), `Routine deck remains sticky under reduced motion (${state.routinePositions.join(', ')})`, failures);
  assert(state.workingAnimation === 'none', `Working With marquee still animates under reduced motion (${state.workingAnimation})`, failures);
  await client.close();
}

(async () => {
  const failures = [];
  validateHeroVideoManifest(failures);
  validateRemovedHomeContent(failures);
  await validateHomeDesktop(failures);
  await validateShortDarkHome(failures);
  await validateAcademicDesktop(failures);
  await validateAcademicLightJourney(failures);
  await validateCompactHome(failures);
  await validateHomeReducedMotion(failures);
  await validateAcademicReducedMotion(failures);
  await validateAcademicCompact(failures);
  await validateCroweExpeditionControls(failures);
  await validateLegacyLightSurfaces(failures);

  if (failures.length) {
    failures.forEach((failure) => console.error(`FAIL ${failure}`));
    process.exitCode = 1;
    return;
  }

  console.log('PASS homepage dialog-style capsule controls and title bounds');
  console.log('PASS routine cards layer into a controlled sticky deck');
  console.log('PASS carousel and Working With edges use soft content masks');
  console.log('PASS academic journey exposes all eight semesters and seventeen courses on one cinematic road');
  console.log('PASS published course routes are visible without a duplicate carousel');
  console.log('PASS academic journey navigation respects reduced-motion preferences');
  console.log('PASS compact academic journey keeps every semester jump and course route accessible');
  console.log('PASS homepage carousels and routine respect reduced-motion preferences');
  console.log('PASS decorative dark-mode accents are blue/violet and Crowe Horwath actions do not clip');
  console.log('PASS legacy light-mode semester and capstone surfaces retain readable adaptive ink');
  console.log('Screenshots: /tmp/layout-home-hero-desktop.png, /tmp/layout-home-short-dark.png, /tmp/layout-home-career-dark.png, /tmp/layout-home-routine-desktop.png, /tmp/layout-home-routine-compact-light.png, /tmp/layout-home-portfolio-light.png, /tmp/layout-home-bravo-light.png, /tmp/layout-home-working-with-light.png, /tmp/layout-academic-journey-hero-dark.png, /tmp/layout-academic-journey-midpoint-dark.png, /tmp/layout-academic-journey-midpoint-light.png, /tmp/layout-academic-journey-destination-dark.png, /tmp/layout-academic-journey-compact-dark.png, /tmp/layout-home-compact.png, /tmp/layout-crowe-expedition-tablet-dark.png, /tmp/layout-crowe-expedition-compact-dark.png, /tmp/layout-semester-light-contrast.png, /tmp/layout-capstone-opportunities-light.png, /tmp/layout-capstone-skills-light.png');
})().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
