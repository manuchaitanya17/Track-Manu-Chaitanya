(function () {
  'use strict';

  const storageKey = 'manu.epic-workspace.sidebar-width.v1';
  const minWidth = 200;
  const maxWidth = 480;
  const mainMinWidth = 520;
  const root = document.documentElement;
  const sidebar = document.getElementById('sidebar');
  const handle = document.getElementById('sidebar-resizer');
  const desktop = window.matchMedia('(min-width: 801px)');
  if (!sidebar || !handle) return;

  const parsePreference = value => {
    if (value === null || value === '') return null;
    const width = Number(value);
    return Number.isFinite(width) && width >= minWidth && width <= maxWidth ? Math.round(width) : null;
  };
  const readPreference = () => {
    try { return parsePreference(localStorage.getItem(storageKey)); }
    catch (_) { return null; }
  };
  let preferredWidth = readPreference();
  let currentWidth = 232;
  let drag = null;

  const defaultWidth = () => window.matchMedia('(max-width: 1200px)').matches ? 215 : 232;
  const limit = () => Math.max(minWidth, Math.min(maxWidth, (root.clientWidth || window.innerWidth) - mainMinWidth));
  const clamp = width => Math.round(Math.max(minWidth, Math.min(limit(), width)));

  function renderWidth(width) {
    currentWidth = clamp(width);
    root.style.setProperty('--sidebar-width', currentWidth + 'px');
    handle.setAttribute('aria-valuemin', String(minWidth));
    handle.setAttribute('aria-valuemax', String(limit()));
    handle.setAttribute('aria-valuenow', String(currentWidth));
    handle.setAttribute('aria-valuetext', currentWidth + ' pixels');
  }

  function applyLayout() {
    handle.hidden = !desktop.matches;
    handle.tabIndex = desktop.matches ? 0 : -1;
    if (!desktop.matches) {
      root.style.removeProperty('--sidebar-width');
      return;
    }
    renderWidth(preferredWidth === null ? defaultWidth() : preferredWidth);
  }

  function savePreference() {
    try {
      if (preferredWidth === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, String(preferredWidth));
    } catch (_) {
      // Resizing remains available when browser preferences cannot be saved.
    }
  }

  function finishDrag(commit) {
    if (!drag) return;
    const previous = drag;
    drag = null;
    document.body.classList.remove('is-sidebar-resizing');
    if (commit && previous.moved) {
      preferredWidth = currentWidth;
      savePreference();
    } else preferredWidth = previous.preferredWidth;
    if (handle.hasPointerCapture(previous.pointerId)) handle.releasePointerCapture(previous.pointerId);
    applyLayout();
  }

  function resetWidth() {
    finishDrag(false);
    preferredWidth = null;
    savePreference();
    applyLayout();
  }

  handle.addEventListener('pointerdown', event => {
    if (!desktop.matches || !event.isPrimary || event.button !== 0 || drag) return;
    event.preventDefault();
    handle.focus({preventScroll: true});
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: currentWidth,
      preferredWidth,
      moved: false
    };
    document.body.classList.add('is-sidebar-resizing');
    try { handle.setPointerCapture(event.pointerId); } catch (_) {}
  });

  window.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.preventDefault();
    const nextWidth = clamp(drag.startWidth + event.clientX - drag.startX);
    if (nextWidth !== currentWidth) drag.moved = true;
    renderWidth(nextWidth);
  }, {passive: false});
  window.addEventListener('pointerup', event => {
    if (drag && event.pointerId === drag.pointerId) finishDrag(true);
  });
  window.addEventListener('pointercancel', event => {
    if (drag && event.pointerId === drag.pointerId) finishDrag(false);
  });
  handle.addEventListener('lostpointercapture', () => finishDrag(false));
  window.addEventListener('blur', () => finishDrag(false));

  handle.addEventListener('keydown', event => {
    if (!desktop.matches || event.altKey || event.ctrlKey || event.metaKey) return;
    let width;
    if (event.key === 'Enter') {
      event.preventDefault();
      resetWidth();
      return;
    }
    if (event.key === 'ArrowLeft') width = currentWidth - (event.shiftKey ? 40 : 10);
    else if (event.key === 'ArrowRight') width = currentWidth + (event.shiftKey ? 40 : 10);
    else if (event.key === 'Home') width = minWidth;
    else if (event.key === 'End') width = limit();
    else return;
    event.preventDefault();
    finishDrag(false);
    renderWidth(width);
    preferredWidth = currentWidth;
    savePreference();
  });
  handle.addEventListener('dblclick', event => {
    if (!desktop.matches) return;
    event.preventDefault();
    resetWidth();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !drag) return;
    event.preventDefault();
    event.stopPropagation();
    finishDrag(false);
  }, true);

  window.addEventListener('resize', () => {
    finishDrag(false);
    applyLayout();
  });
  desktop.addEventListener('change', () => {
    finishDrag(false);
    applyLayout();
  });
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return;
    finishDrag(false);
    preferredWidth = event.key === null ? null : parsePreference(event.newValue);
    applyLayout();
  });

  applyLayout();
}());
