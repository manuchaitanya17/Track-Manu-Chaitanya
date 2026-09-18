(function(){
  var STORAGE_KEY = 'site-theme';
  var OVERRIDE_KEY = 'site-theme-override';
  var scheduleTimer = null;

  function ensureTahoeStyles(){
    if(document.querySelector('link[data-tahoe-styles]')) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'css/tahoe-system.css?v=20260916-3';
    link.setAttribute('data-tahoe-styles', '');
    document.head.appendChild(link);
  }

  function getScheduledTheme(now){
    var current = now instanceof Date ? now : new Date();
    var hours = current.getHours();
    return hours >= 6 && hours < 18 ? 'light' : 'dark';
  }

  function getNextBoundaryTime(now){
    var current = now instanceof Date ? new Date(now.getTime()) : new Date();
    var next = new Date(current.getTime());
    var hours = current.getHours();

    if (hours < 6) {
      next.setHours(6, 0, 0, 0);
      return next;
    }

    if (hours < 18) {
      next.setHours(18, 0, 0, 0);
      return next;
    }

    next.setDate(next.getDate() + 1);
    next.setHours(6, 0, 0, 0);
    return next;
  }

  function readOverride(){
    try {
      var raw = localStorage.getItem(OVERRIDE_KEY);
      if(!raw) return null;

      var parsed = JSON.parse(raw);
      var isThemeValid = parsed && (parsed.theme === 'light' || parsed.theme === 'dark');
      var isExpiryValid = parsed && typeof parsed.expiresAt === 'number';

      if(!isThemeValid || !isExpiryValid){
        localStorage.removeItem(OVERRIDE_KEY);
        return null;
      }

      if(parsed.expiresAt <= Date.now()){
        localStorage.removeItem(OVERRIDE_KEY);
        return null;
      }

      return parsed;
    } catch (error) {
      return null;
    }
  }

  function clearOverride(){
    try {
      localStorage.removeItem(OVERRIDE_KEY);
    } catch (error) {}
  }

  function getResolvedTheme(){
    var override = readOverride();
    return override ? override.theme : getScheduledTheme();
  }

  function getAppliedTheme(){
    var current = document.documentElement.getAttribute('data-theme');
    return current === 'light' || current === 'dark' ? current : null;
  }

  function applyTheme(theme){
    document.documentElement.classList.add('theme-is-transitioning');
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch (error) {}
    syncButtons(theme);
    window.setTimeout(function(){
      document.documentElement.classList.remove('theme-is-transitioning');
    }, 520);
  }

  function setManualOverride(theme){
    var nextBoundary = getNextBoundaryTime();
    try {
      localStorage.setItem(OVERRIDE_KEY, JSON.stringify({
        theme: theme,
        expiresAt: nextBoundary.getTime()
      }));
    } catch (error) {}
  }

  function syncThemeToClock(){
    var theme = getResolvedTheme();
    if(theme !== getAppliedTheme()){
      applyTheme(theme);
      return;
    }
    syncButtons(theme);
  }

  function scheduleThemeSync(){
    var nextBoundary = getNextBoundaryTime();
    var delay = Math.max(1000, nextBoundary.getTime() - Date.now() + 200);

    if(scheduleTimer){
      window.clearTimeout(scheduleTimer);
    }

    scheduleTimer = window.setTimeout(function(){
      clearOverride();
      syncThemeToClock();
      scheduleThemeSync();
    }, delay);
  }

  function syncButtons(theme){
    var targetLabel = theme === 'light' ? 'Dark' : 'Light';
    Array.prototype.forEach.call(document.querySelectorAll('.theme-toggle-btn'), function(button){
      var label = button.querySelector('.theme-toggle-label');
      if(label){
        label.textContent = targetLabel;
      }
      button.setAttribute('data-current-theme', theme);
      button.setAttribute('aria-label', 'Switch to ' + targetLabel.toLowerCase() + ' mode');
      button.setAttribute('title', 'Switch to ' + targetLabel.toLowerCase() + ' mode');
      button.removeAttribute('aria-pressed');
    });
  }

  function buildButton(container){
    if(!container || container.querySelector('.theme-toggle-shell')) return;
    var shell = document.createElement('div');
    shell.className = 'theme-toggle-shell';
    shell.innerHTML = [
      '<button type="button" class="theme-toggle-btn">',
      '<span class="theme-toggle-glyph" aria-hidden="true"><span></span></span>',
      '<span class="theme-toggle-label">Light</span>',
      '</button>'
    ].join('');
    container.appendChild(shell);
    var button = shell.querySelector('.theme-toggle-btn');
    button.addEventListener('click', function(){
      var nextTheme = getAppliedTheme() === 'light' ? 'dark' : 'light';
      setManualOverride(nextTheme);
      applyTheme(nextTheme);
    });
  }

  function init(){
    ensureTahoeStyles();
    Array.prototype.forEach.call(document.querySelectorAll('#pb-navbar .container'), buildButton);
    syncThemeToClock();
    scheduleThemeSync();

    document.addEventListener('visibilitychange', function(){
      if(document.visibilityState !== 'visible') return;
      syncThemeToClock();
      scheduleThemeSync();
    });
  }

  ensureTahoeStyles();
  syncThemeToClock();

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

(function(){
  'use strict';

  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  var surfaceSelector = [
    '.hero-control-panel', '.hero-semester-card', '.hero-day-banner',
    '.hero-panel', '.hero-banner', '.hero-frame', '.hero-bar',
    '.overview-panel', '.phase-banner', '.phase-panel', '.experience-panel',
    '.experience-card', '.experience-surface', '.snapshot-card', '.bravo-card',
    '.journey-panel', '.journey-card', '.semester-card', '.subject-card',
    '.topic-card', '.resource-card', '.wide-resource', '.summary-card',
    '.info-card', '.source-card', '.question-card', '.side-panel', '.editor-panel',
    '.report-panel', '.cheatsheet-panel', '.download-card', '.split-panel',
    '.tasks-hero-panel', '.tasks-panel', '.tasks-modal-card', '.tasks-picker-dialog',
    '.calendar-hero-panel', '.calendar-board', '.calendar-panel', '.calendar-modal-card',
    '.identity-card', '.money-card', '.smoke-panel', '.smoke-summary-panel',
    '.smoke-history-panel', '.tracker-panel', '.tracker-summary-panel',
    '.tracker-history-panel', '.routine-shell', '.routine-block', '.rating-card',
    '.ratings-date-bar', '.ratings-history-summary', '.ratings-history-shell',
    '.career-panel', '.blog-entry', '.working-with-shell', '.site-service-item', '.single-portfolio',
    '.timeline-artboard', '.theory-board', '.page-board', '.score-board', '.notice'
  ].join(',');

  function addAmbientLayer(){
    if(!document.body || document.querySelector('.tahoe-ambient')) return;
    var ambient = document.createElement('div');
    ambient.className = 'tahoe-ambient';
    ambient.setAttribute('aria-hidden', 'true');
    ambient.innerHTML = '<i></i><i></i><i></i><i></i>';
    document.body.insertBefore(ambient, document.body.firstChild);
  }

  function wrapMainContent(){
    if(!document.body || document.querySelector('main[data-tahoe-main]')) return;
    var sections = Array.prototype.filter.call(document.body.children, function(node){
      return node.tagName === 'SECTION';
    });
    if(!sections.length) return;
    var main = document.createElement('main');
    main.id = 'main-content';
    main.setAttribute('data-tahoe-main', '');
    main.setAttribute('tabindex', '-1');
    document.body.insertBefore(main, sections[0]);
    sections.forEach(function(section){ main.appendChild(section); });
  }

  function addSkipLink(){
    if(!document.body || document.querySelector('.tahoe-skip-link')) return;
    var target = document.querySelector('main[id], section[id]');
    if(!target) return;
    if(!target.id) target.id = 'main-content';
    if(!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    var link = document.createElement('a');
    link.className = 'tahoe-skip-link';
    link.href = '#' + target.id;
    link.textContent = 'Skip to content';
    document.body.insertBefore(link, document.body.firstChild);
  }

  function improveAccessibility(){
    var socialNames = {
      'icon-facebook2': 'Facebook',
      'icon-twitter': 'Twitter',
      'icon-instagram2': 'Instagram',
      'icon-linkedin2': 'LinkedIn'
    };

    Array.prototype.forEach.call(document.querySelectorAll('a.social-item'), function(link){
      if(link.hasAttribute('aria-label')) return;
      var name = 'Social profile';
      Object.keys(socialNames).some(function(className){
        if(!link.querySelector('.' + className)) return false;
        name = socialNames[className];
        return true;
      });
      link.setAttribute('aria-label', name);
    });

    Array.prototype.forEach.call(document.querySelectorAll('a[target="_blank"]'), function(link){
      var rel = (link.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
      if(rel.indexOf('noopener') === -1) rel.push('noopener');
      link.setAttribute('rel', rel.join(' '));
    });

    Array.prototype.forEach.call(document.querySelectorAll('.img-pop-up'), function(link){
      if(link.hasAttribute('aria-label')) return;
      var card = link.closest('.single-portfolio');
      var title = card && card.querySelector('.p-inner h4');
      link.setAttribute('aria-label', 'Open image' + (title ? ': ' + title.textContent.trim() : ''));
    });

    Array.prototype.forEach.call(document.querySelectorAll('.semester-card[data-semester-page]'), function(card){
      if(card.tagName === 'A' || card.hasAttribute('role') || card.querySelector('a[href], button')) return;
      card.setAttribute('role', 'button');
      if(!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '0');
      card.addEventListener('keydown', function(event){
        if(event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        card.click();
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.filters li[data-filter]'), function(filter){
      filter.setAttribute('role', 'button');
      if(!filter.hasAttribute('tabindex')) filter.setAttribute('tabindex', '0');
      filter.setAttribute('aria-pressed', filter.classList.contains('active') ? 'true' : 'false');
      filter.addEventListener('keydown', function(event){
        if(event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        filter.click();
      });
    });

    var scrollRegions = [
      ['.calendar-board-shell', 'Holiday calendar'],
      ['.tasks-panel--planner', 'Tasks schedule'],
      ['.code-editor-wrap', 'Source code'],
      ['.bravo-carousel-viewport', 'Carousel'],
      ['.portfolio-carousel-viewport', 'Portfolio carousel']
    ];
    scrollRegions.forEach(function(entry){
      Array.prototype.forEach.call(document.querySelectorAll(entry[0]), function(region){
        if(!region.hasAttribute('tabindex')) region.setAttribute('tabindex', '0');
        if(!region.hasAttribute('aria-label')) region.setAttribute('aria-label', entry[1]);
        if(!region.hasAttribute('role')) region.setAttribute('role', 'region');
      });
    });
  }

  function syncNavigationCurrent(nav){
    if(!nav) return;
    var claimedTargets = Object.create(null);
    Array.prototype.forEach.call(nav.querySelectorAll('.nav-link'), function(link){
      var parent = link.closest('.nav-item');
      var active = link.classList.contains('active') || (parent && parent.classList.contains('active'));
      var target = link.getAttribute('href') || '';
      link.removeAttribute('aria-current');
      if(!active) return;
      if(claimedTargets[target]){
        link.classList.remove('active');
        if(parent) parent.classList.remove('active');
        return;
      }
      claimedTargets[target] = true;
      link.setAttribute('aria-current', 'location');
    });
  }

  function syncControlStates(root){
    var scope = root && root.querySelectorAll ? root : document;
    Array.prototype.forEach.call(scope.querySelectorAll('.bravo-indicator, .semester-indicator, .subject-dot'), function(control){
      var active = control.classList.contains('is-active') || control.classList.contains('active');
      control.setAttribute('aria-pressed', active ? 'true' : 'false');
      if(active) control.setAttribute('aria-current', 'true');
      else control.removeAttribute('aria-current');
    });
    Array.prototype.forEach.call(scope.querySelectorAll('.filters li[data-filter]'), function(control){
      control.setAttribute('aria-pressed', control.classList.contains('active') ? 'true' : 'false');
    });
  }

  function decorateNavigation(){
    var nav = document.getElementById('pb-navbar');
    if(!nav) return;
    if(!nav.hasAttribute('aria-label')) nav.setAttribute('aria-label', 'Primary navigation');

    syncNavigationCurrent(nav);

    var scheduled = false;
    function syncNav(){
      scheduled = false;
      nav.classList.toggle('is-tahoe-condensed', window.scrollY > 48);
    }
    window.addEventListener('scroll', function(){
      if(scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(syncNav);
    }, { passive: true });
    syncNav();
  }

  function capRevealDelays(root){
    var scope = root && root.querySelectorAll ? root : document;
    Array.prototype.forEach.call(scope.querySelectorAll('.reveal, .reveal-up, .hs-reveal, .will-reveal'), function(node, index){
      var delay = Math.min((index % 5) * 38, 152);
      node.style.setProperty('transition-delay', delay + 'ms', 'important');
    });
  }

  function decorateSurfaces(root){
    var scope = root && root.querySelectorAll ? root : document;
    Array.prototype.forEach.call(scope.querySelectorAll(surfaceSelector), function(surface){
      surface.classList.add('tahoe-surface');
    });
  }

  function observeDynamicContent(){
    if(!('MutationObserver' in window) || !document.body) return;
    var observer = new MutationObserver(function(mutations){
      mutations.forEach(function(mutation){
        Array.prototype.forEach.call(mutation.addedNodes, function(node){
          if(node.nodeType !== 1) return;
          if(node.matches && node.matches(surfaceSelector)) node.classList.add('tahoe-surface');
          decorateSurfaces(node);
          capRevealDelays(node);
        });
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    var stateObserver = new MutationObserver(function(mutations){
      mutations.forEach(function(mutation){
        if(mutation.target && mutation.target.nodeType === 1){
          syncControlStates(mutation.target.parentElement || document);
          syncNavigationCurrent(document.getElementById('pb-navbar'));
        }
      });
    });
    stateObserver.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });
  }

  function initPointerLight(){
    if(!finePointer.matches || reducedMotion.matches) return;
    var frame = null;
    var x = window.innerWidth * 0.5;
    var y = window.innerHeight * 0.25;

    document.addEventListener('pointermove', function(event){
      x = event.clientX;
      y = event.clientY;
      if(frame) return;
      frame = window.requestAnimationFrame(function(){
        frame = null;
        var surface = document.elementFromPoint(x, y);
        surface = surface && surface.closest ? surface.closest('.tahoe-surface') : null;
        if(surface){
          var rect = surface.getBoundingClientRect();
          surface.style.setProperty('--tahoe-spot-x', ((x - rect.left) / rect.width * 100).toFixed(1) + '%');
          surface.style.setProperty('--tahoe-spot-y', ((y - rect.top) / rect.height * 100).toFixed(1) + '%');
        }
      });
    }, { passive: true });
  }

  function initControlMagnetism(){
    if(!finePointer.matches || reducedMotion.matches) return;
    var selector = '.theme-toggle-btn, .navbar-toggler, .bravo-nav, .portfolio-nav, .blog-carousel-button';
    document.addEventListener('pointermove', function(event){
      var control = event.target.closest && event.target.closest(selector);
      if(!control) return;
      var rect = control.getBoundingClientRect();
      var dx = (event.clientX - rect.left - rect.width / 2) * 0.08;
      var dy = (event.clientY - rect.top - rect.height / 2) * 0.08;
      control.style.setProperty('--tahoe-control-x', dx.toFixed(2) + 'px');
      control.style.setProperty('--tahoe-control-y', dy.toFixed(2) + 'px');
    }, { passive: true });
    document.addEventListener('pointerout', function(event){
      var control = event.target.closest && event.target.closest(selector);
      if(!control || (event.relatedTarget && control.contains(event.relatedTarget))) return;
      control.style.removeProperty('--tahoe-control-x');
      control.style.removeProperty('--tahoe-control-y');
    });
  }

  function init(){
    document.documentElement.classList.add('tahoe-ui');
    document.body.classList.add('tahoe-ready');
    addAmbientLayer();
    wrapMainContent();
    addSkipLink();
    improveAccessibility();
    syncControlStates(document);
    decorateNavigation();
    decorateSurfaces(document);
    capRevealDelays(document);
    observeDynamicContent();
    initPointerLight();
    initControlMagnetism();
  }

  window.addEventListener('pageshow', function(){
    document.documentElement.classList.remove('theme-is-transitioning');
  });

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
