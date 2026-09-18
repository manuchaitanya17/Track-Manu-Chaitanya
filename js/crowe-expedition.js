(function () {
  "use strict";

  var EVEREST_SUMMIT_METERS = 8848.86;
  var ROUTE_SAMPLE_COUNT = 640;
  var CLIMBER_SCALE = 0.75;

  var EXPEDITION_STAGES = [
    {
      id: "day-1",
      nav: "Day 1",
      semester: "Day 1 at Crowe",
      elevation: 0,
      elevationLabel: "Trailhead",
      phase: "The professional journey begins",
      accent: "#79bcff",
      routeT: 0,
      type: "trailhead"
    },
    {
      id: "semester-7",
      nav: "S7",
      semester: "Semester 07",
      elevation: 0,
      elevationLabel: "Base Camp",
      phase: "IP-I",
      accent: "#63dfa1",
      routeT: 0.19,
      type: "semester",
      card: {
        number: "07",
        status: "In progress",
        statusTone: "in-progress",
        phase: "Industry Transition",
        title: "Seventh Semester",
        summary: "Internship Program-I + L2 Capstone",
        description: "Academic work moved into industry delivery through Internship Program-I while L2 Capstone extended the semester’s applied project work.",
        courses: [
          { code: "7.1", title: "Internship Program-I", status: "Completed", tone: "completed", href: "experience-capstone-i.html", action: "Open" },
          { code: "7.2", title: "L2 Capstone", status: "In progress", tone: "in-progress", action: "Listed" }
        ]
      }
    },
    {
      id: "semester-8",
      nav: "S8",
      semester: "Semester 08",
      elevation: 300,
      elevationLabel: "300 m — Career elevation",
      phase: "IP-II",
      accent: "#6be0ff",
      routeT: 0.39,
      type: "semester",
      card: {
        number: "08",
        status: "In progress",
        statusTone: "in-progress",
        phase: "Launch",
        title: "Eighth Semester",
        summary: "Internship Program-II",
        description: "The Final Semester combined Internship Program-II with L3 Capstone to complete the transition into industry immersion.",
        courses: [
          { code: "8.1", title: "Internship Program-II", status: "Completed", tone: "completed", href: "experience-internship-program-ii.html", action: "Open" },
          { code: "8.2", title: "L3 Capstone", status: "In progress", tone: "in-progress", action: "Listed" }
        ]
      }
    },
    {
      id: "semester-9",
      nav: "S9",
      semester: "Semester 09",
      elevation: 1000,
      elevationLabel: "1,000 m — Career elevation",
      phase: "CRW-I",
      accent: "#79bcff",
      routeT: 0.58,
      type: "semester",
      card: {
        number: "09",
        status: "Documented",
        statusTone: "documented",
        phase: "Crowe Delivery",
        title: "Ninth Semester",
        summary: "CRW-I",
        description: "CRW-I marks the steeper course section, with verified delivery across Krayden, Spinel Europe, and United Mining Industries and a wider set of operational controls.",
        courses: [
          { code: "9.1", title: "CRW-I", status: "Documented", tone: "documented", href: "experience-crw-i.html", action: "Open" }
        ]
      }
    },
    {
      id: "semester-10",
      nav: "S10",
      semester: "Semester 10",
      elevation: 2000,
      elevationLabel: "2,000 m — Career elevation",
      phase: "CRW-II + L1 Capstone",
      accent: "#ffd681",
      routeT: 0.79,
      type: "semester",
      card: {
        number: "10",
        status: "In progress",
        statusTone: "in-progress",
        phase: "Converging Routes",
        title: "Tenth Semester",
        summary: "CRW-II + L1 Capstone",
        description: "Two distinct course routes circle the same formation. CRW-II advances on the professional side while the L1 Capstone follows a structured technical revision route; both reconnect at this checkpoint.",
        courses: [
          { code: "10.1", title: "CRW-II", status: "Status not published", tone: "documented", href: "crw-ii.html", action: "Open" },
          { code: "10.2", title: "L1 Capstone", status: "In progress", tone: "in-progress", href: "sixthSemester-l1-capstone.html", action: "Open" }
        ]
      }
    },
    {
      id: "journey-so-far",
      nav: "Now",
      semester: "Journey So Far",
      elevation: 2000,
      elevationLabel: "Beyond 2,000 m",
      phase: "Current altitude reached",
      title: "The Mountain Continues",
      description: "Every stage has taken me higher, but this is still only part of the climb. The completed route remains visible below while Everest’s 8,848.86 m summit rises far beyond this metaphorical 2,000 m career checkpoint.",
      accent: "#a78bfa",
      routeT: 1,
      type: "conclusion"
    }
  ];

  var SEMESTER_CARDS = EXPEDITION_STAGES.filter(function (stage) {
    return stage.type === "semester";
  });

  var ROUTE_KNOT_INTERVAL = 1 / (EXPEDITION_STAGES.length - 1);
  var ROUTE_TANGENTS = EXPEDITION_STAGES.map(function (stage, index, stages) {
    if (index === 0) return (stages[1].routeT - stage.routeT) / ROUTE_KNOT_INTERVAL;
    if (index === stages.length - 1) return (stage.routeT - stages[index - 1].routeT) / ROUTE_KNOT_INTERVAL;
    var previousSlope = (stage.routeT - stages[index - 1].routeT) / ROUTE_KNOT_INTERVAL;
    var nextSlope = (stages[index + 1].routeT - stage.routeT) / ROUTE_KNOT_INTERVAL;
    if (!previousSlope || !nextSlope || previousSlope * nextSlope <= 0) return 0;
    return (2 * previousSlope * nextSlope) / (previousSlope + nextSlope);
  });

  var state = {
    activeIndex: -1,
    selectedIndex: 0,
    controlledProgress: 0,
    downwardScrollUnlocked: false,
    progress: 0,
    displayedElevation: 0,
    targetElevation: 0,
    targetElevationBeyond: false,
    lastAltitudePaint: 0,
    renderedProgress: 0,
    routeLength: 0,
    routeSamples: [],
    targetRouteProgress: 0,
    renderedRouteProgress: 0,
    routeVelocity: 0,
    renderedAngle: 0,
    motionReady: false,
    sceneDirty: true,
    overlayDirty: true,
    motionFrame: 0,
    lastMotionTime: 0,
    lastScrollTime: 0,
    scrollIdleTimer: 0,
    navigationCueTimer: 0,
    touchStartY: null,
    openSemesterId: null,
    pinnedSemesterId: null,
    popupSource: null,
    closeTimer: 0,
    popupResizeObserver: null,
    restoringFocusTarget: null,
    keyboardActivationId: null,
    reduced: window.matchMedia("(prefers-reduced-motion: reduce)"),
    finePointer: window.matchMedia("(hover: hover) and (pointer: fine)"),
    particleField: null
  };

  var dom = {};

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function onMediaChange(query, handler) {
    if (typeof query.addEventListener === "function") query.addEventListener("change", handler);
    else if (typeof query.addListener === "function") query.addListener(handler);
  }

  function formatElevation(value, beyond) {
    if (beyond) return "2,000 m+";
    return Math.max(0, Math.round(value)).toLocaleString("en-US") + " m";
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[character];
    });
  }

  function stageTemplate(stage, index) {
    return [
      '<article class="expedition-stage" id="camp-', stage.id, '" data-expedition-stage="', stage.id, '" data-stage-index="', index, '" style="--stage-accent:', stage.accent, '" aria-label="', escapeHtml(stage.semester + ", " + stage.elevationLabel), '">',
        '<span class="sr-only">', escapeHtml(stage.semester + ": " + stage.phase), '</span>',
      '</article>'
    ].join("");
  }

  function courseTemplate(course) {
    var action = course.href
      ? '<a class="semester-course__action" data-course-action href="' + escapeHtml(course.href) + '" aria-label="Open ' + escapeHtml(course.title) + '">' + escapeHtml(course.action) + ' <span aria-hidden="true">↗</span></a>'
      : '<span class="semester-course__action semester-course__action--listed" data-course-action>' + escapeHtml(course.action) + '</span>';

    return [
      '<li class="semester-course" data-course-row="', escapeHtml(course.code), '">',
        '<i class="semester-course__dot semester-course__dot--', escapeHtml(course.tone), '" aria-hidden="true"></i>',
        '<span class="semester-course__code">', escapeHtml(course.code), '</span>',
        '<span class="semester-course__copy">',
          '<strong>', escapeHtml(course.title), '</strong>',
          '<small data-course-status>', escapeHtml(course.status), '</small>',
        '</span>',
        action,
      '</li>'
    ].join("");
  }

  function semesterCardTemplate(stage) {
    var card = stage.card;
    var titleId = "semester-popup-title-" + stage.id;
    var manifestId = "semester-manifest-" + stage.id;
    var count = card.courses.length;
    return [
      '<article class="semester-popup" id="semester-popup-', stage.id, '" data-semester-popup="', stage.id, '" data-semester-card role="dialog" aria-modal="false" aria-hidden="true" aria-labelledby="', titleId, '" tabindex="-1" style="--stage-accent:', stage.accent, '" inert>',
        '<button class="semester-popup__close" type="button" data-semester-close aria-label="Close ', escapeHtml(card.title), '"><span aria-hidden="true">×</span></button>',
        '<div class="semester-card__topline">',
          '<span class="semester-card__label" data-semester-label>Semester ', escapeHtml(card.number), '</span>',
          '<span class="semester-card__status semester-card__status--', escapeHtml(card.statusTone), '" data-semester-status><i aria-hidden="true"></i>', escapeHtml(card.status), '</span>',
        '</div>',
        '<div class="semester-card__heading">',
          '<div>',
            '<span class="semester-card__phase" data-semester-phase>', escapeHtml(card.phase), '</span>',
            '<h3 id="', titleId, '" data-semester-title>', escapeHtml(card.title), '</h3>',
          '</div>',
          '<button class="semester-card__toggle" type="button" data-course-toggle aria-expanded="true" aria-controls="', manifestId, '">',
            '<span>Hide courses</span><i aria-hidden="true">−</i>',
          '</button>',
        '</div>',
        '<p class="semester-card__summary" data-semester-summary>', escapeHtml(card.summary), '</p>',
        '<p class="semester-card__description" data-semester-description>', escapeHtml(card.description), '</p>',
        '<div class="semester-manifest is-expanded" id="', manifestId, '" data-course-manifest role="region" aria-label="', escapeHtml(card.title), ' course manifest" aria-hidden="false">',
          '<div class="semester-manifest__inner">',
            '<div class="semester-manifest__heading">',
              '<span data-course-manifest-heading>Course Manifest</span>',
              '<span data-course-count>', count, count === 1 ? ' Subject' : ' Subjects', '</span>',
            '</div>',
            '<ul class="semester-course-list">', card.courses.map(courseTemplate).join(""), '</ul>',
          '</div>',
        '</div>',
      '</article>'
    ].join("");
  }

  function milestoneTemplate(stage) {
    return [
      '<button class="semester-milestone" type="button" data-semester-trigger="', stage.id, '" aria-haspopup="dialog" aria-controls="semester-popup-', stage.id, '" aria-expanded="false" aria-label="Open ', escapeHtml(stage.card.title), ' course manifest" style="--stage-accent:', stage.accent, '">',
        '<svg class="semester-milestone__tent camp-tent" viewBox="-39 -33 78 66" aria-hidden="true" focusable="false">',
          '<path class="tent-glow" d="M-34 24 0-27 36 24Z"/>',
          '<path class="tent-shell" d="M-34 24 0-27 36 24Z"/>',
          '<path class="tent-seam" d="M0-27V24"/>',
          '<path class="tent-light" d="M1-15 22 24H1Z"/>',
        '</svg>',
      '</button>'
    ].join("");
  }

  function renderStory() {
    dom.story.innerHTML = EXPEDITION_STAGES.map(stageTemplate).join("");
    dom.navigator.innerHTML = EXPEDITION_STAGES.map(function (stage, index) {
      return '<button type="button" data-expedition-nav="' + stage.id + '" aria-label="Move climber to ' + escapeHtml(stage.semester) + ': ' + escapeHtml(stage.phase) + '" title="' + escapeHtml(stage.semester) + '"><span>' + stage.nav + '</span><span class="sr-only">, stage ' + (index + 1) + ' of ' + EXPEDITION_STAGES.length + '</span></button>';
    }).join("");
    dom.milestoneControls.innerHTML = [
      '<div class="trailhead-marker" data-trailhead-label><i aria-hidden="true"></i><span>Day 1 at Crowe</span></div>',
      SEMESTER_CARDS.map(milestoneTemplate).join("")
    ].join("");
    dom.popupLayer.innerHTML = SEMESTER_CARDS.map(semesterCardTemplate).join("");

    dom.stages = Array.prototype.slice.call(dom.story.querySelectorAll("[data-expedition-stage]"));
    dom.navItems = Array.prototype.slice.call(dom.navigator.querySelectorAll("[data-expedition-nav]"));
    dom.navItems.forEach(function (item, index) {
      item.setAttribute("aria-pressed", String(index === 0));
      item.classList.toggle("is-target", index === 0);
    });
    dom.markers = Array.prototype.slice.call(document.querySelectorAll("[data-camp-marker]"));
    dom.semesterTriggers = Array.prototype.slice.call(dom.milestoneControls.querySelectorAll("[data-semester-trigger]"));
    dom.semesterPopups = Array.prototype.slice.call(dom.popupLayer.querySelectorAll("[data-semester-popup]"));
    dom.trailheadLabel = dom.milestoneControls.querySelector("[data-trailhead-label]");
    dom.semesterPopups.forEach(function (popup) {
      if ("inert" in popup) popup.inert = true;
    });
  }

  function navigateToStage(stageId, updateHistory) {
    var target = document.getElementById("camp-" + stageId);
    var targetIndex = EXPEDITION_STAGES.findIndex(function (stage) { return stage.id === stageId; });
    if (!target || targetIndex < 0) return;
    state.selectedIndex = targetIndex;
    state.controlledProgress = targetIndex / (EXPEDITION_STAGES.length - 1);
    dom.ascent.setAttribute("data-selected-stage", stageId);
    dom.navItems.forEach(function (item, index) {
      item.classList.toggle("is-target", index === targetIndex);
      item.setAttribute("aria-pressed", String(index === targetIndex));
    });
    requestTick();
    if (updateHistory && window.location.hash !== "#camp-" + stageId) {
      window.history.pushState({ expeditionStage: stageId }, "", "#camp-" + stageId);
    }
  }

  function bindNavigator() {
    dom.navigator.addEventListener("click", function (event) {
      var link = event.target.closest && event.target.closest("button[data-expedition-nav]");
      if (!link || !dom.navigator.contains(link)) return;
      event.preventDefault();
      navigateToStage(link.getAttribute("data-expedition-nav"), true);
    });

    dom.navigator.addEventListener("keydown", function (event) {
      var control = event.target.closest && event.target.closest("button[data-expedition-nav]");
      if (!control || !dom.navigator.contains(control)) return;
      var index = dom.navItems.indexOf(control);
      var targetIndex = index;
      if (event.key === "ArrowDown" || event.key === "ArrowRight") targetIndex = Math.min(dom.navItems.length - 1, index + 1);
      else if (event.key === "ArrowUp" || event.key === "ArrowLeft") targetIndex = Math.max(0, index - 1);
      else if (event.key === "Home") targetIndex = 0;
      else if (event.key === "End") targetIndex = dom.navItems.length - 1;
      else return;
      event.preventDefault();
      dom.navItems[targetIndex].focus({ preventScroll: true });
      navigateToStage(dom.navItems[targetIndex].getAttribute("data-expedition-nav"), true);
    });

    window.addEventListener("popstate", function () {
      var match = window.location.hash.match(/^#camp-(.+)$/);
      if (match) navigateToStage(match[1], false);
      else navigateToStage("day-1", false);
    });
  }

  function getActiveIndex(progress) {
    return clamp(Math.round(progress * (EXPEDITION_STAGES.length - 1)), 0, EXPEDITION_STAGES.length - 1);
  }

  function mapProgressToRoute(progress) {
    var scaled = clamp(progress, 0, 1) * (EXPEDITION_STAGES.length - 1);
    var lowerIndex = Math.min(EXPEDITION_STAGES.length - 2, Math.floor(scaled));
    var upperIndex = lowerIndex + 1;
    var localProgress = clamp(scaled - lowerIndex, 0, 1);
    var from = EXPEDITION_STAGES[lowerIndex].routeT;
    var to = EXPEDITION_STAGES[upperIndex].routeT;
    var localSquared = localProgress * localProgress;
    var localCubed = localSquared * localProgress;
    var fromWeight = (2 * localCubed) - (3 * localSquared) + 1;
    var fromTangentWeight = localCubed - (2 * localSquared) + localProgress;
    var toWeight = (-2 * localCubed) + (3 * localSquared);
    var toTangentWeight = localCubed - localSquared;
    return clamp(
      (fromWeight * from) +
      (fromTangentWeight * ROUTE_KNOT_INTERVAL * ROUTE_TANGENTS[lowerIndex]) +
      (toWeight * to) +
      (toTangentWeight * ROUTE_KNOT_INTERVAL * ROUTE_TANGENTS[upperIndex]),
      Math.min(from, to),
      Math.max(from, to)
    );
  }

  function setAltitudeTarget(target, beyond) {
    state.targetElevation = target;
    state.targetElevationBeyond = beyond;
    if (state.reduced.matches) {
      state.displayedElevation = target;
      dom.altitudeValue.textContent = formatElevation(target, beyond);
    }
  }

  function setActiveStage(index) {
    if (state.activeIndex === index) return;
    state.activeIndex = index;
    var stage = EXPEDITION_STAGES[index];

    dom.stages.forEach(function (element, elementIndex) {
      element.classList.toggle("is-active", elementIndex === index);
      element.classList.toggle("is-past", elementIndex < index);
    });
    dom.navItems.forEach(function (element, elementIndex) {
      element.classList.toggle("is-active", elementIndex === index);
      element.classList.toggle("is-past", elementIndex < index);
      if (elementIndex === index) element.setAttribute("aria-current", "step");
      else element.removeAttribute("aria-current");
    });
    dom.semesterTriggers.forEach(function (element) {
      var stageId = element.getAttribute("data-semester-trigger");
      var triggerIndex = EXPEDITION_STAGES.findIndex(function (item) { return item.id === stageId; });
      element.classList.toggle("is-active", triggerIndex === index);
      element.classList.toggle("is-past", triggerIndex < index);
      element.classList.toggle("is-future", triggerIndex > index);
    });

    var activeMarkerIndex = index === EXPEDITION_STAGES.length - 1 ? EXPEDITION_STAGES.length - 2 : index;
    dom.markers.forEach(function (element, elementIndex) {
      element.classList.toggle("is-active", elementIndex === activeMarkerIndex);
      element.classList.toggle("is-past", elementIndex < activeMarkerIndex);
      element.classList.toggle("is-future", elementIndex > activeMarkerIndex);
    });

    dom.ascent.setAttribute("data-active-stage", stage.id);
    dom.altitudeStage.textContent = stage.semester;
    dom.altitudePhase.textContent = stage.phase;
    setAltitudeTarget(stage.elevation, index === EXPEDITION_STAGES.length - 1);
    dom.liveStatus.textContent = stage.semester + ", " + stage.elevationLabel + ", " + stage.phase;
    dom.climber.classList.toggle("is-high", index >= 3);
    dom.futurePeak.classList.toggle("is-visible", index === EXPEDITION_STAGES.length - 1);
  }

  function getPathPose(routeProgress) {
    if (!state.routeSamples.length) return { point: { x: 166, y: 798 }, angle: 0 };
    var scaledIndex = clamp(routeProgress, 0, 1) * (state.routeSamples.length - 1);
    var lowerIndex = Math.floor(scaledIndex);
    var upperIndex = Math.min(state.routeSamples.length - 1, lowerIndex + 1);
    var fraction = scaledIndex - lowerIndex;
    var lower = state.routeSamples[lowerIndex];
    var upper = state.routeSamples[upperIndex];
    return {
      point: {
        x: lower.x + ((upper.x - lower.x) * fraction),
        y: lower.y + ((upper.y - lower.y) * fraction)
      },
      angle: lower.angle + ((upper.angle - lower.angle) * fraction)
    };
  }

  function shortestAngleDelta(from, to) {
    return ((to - from + 540) % 360) - 180;
  }

  function positionMilestoneControls(refreshStaticMarkers) {
    if (refreshStaticMarkers) {
      var stickyRect = dom.sticky.getBoundingClientRect();
      var markerPositions = dom.markers.map(function (marker) {
        var id = marker.getAttribute("data-camp-marker");
        var control = id === "day-1" ? dom.trailheadLabel : dom.milestoneControls.querySelector('[data-semester-trigger="' + id + '"]');
        if (!control) return null;
        var rect = marker.getBoundingClientRect();
        return {
          control: control,
          x: clamp(rect.left + (rect.width / 2) - stickyRect.left, 54, stickyRect.width - 54),
          y: clamp(rect.top + (rect.height / 2) - stickyRect.top, 86, stickyRect.height - 48)
        };
      });
      markerPositions.forEach(function (position) {
        if (!position) return;
        position.control.style.setProperty("--marker-x", position.x.toFixed(2) + "px");
        position.control.style.setProperty("--marker-y", position.y.toFixed(2) + "px");
      });
    }

  }

  function rectIntersectionArea(a, b) {
    var width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    var height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return width * height;
  }

  function placeOpenPopup() {
    if (!state.openSemesterId) return;
    var popup = dom.popupLayer.querySelector('[data-semester-popup="' + state.openSemesterId + '"]');
    var trigger = dom.milestoneControls.querySelector('[data-semester-trigger="' + state.openSemesterId + '"]');
    if (!popup || !trigger) return;

    if (window.innerWidth <= 900) {
      popup.style.removeProperty("left");
      popup.style.removeProperty("top");
      popup.setAttribute("data-placement", "bottom-sheet");
      return;
    }

    var stickyRect = dom.sticky.getBoundingClientRect();
    var triggerRect = trigger.getBoundingClientRect();
    var width = popup.offsetWidth;
    var height = popup.offsetHeight;
    var gap = 18;
    var safeTop = 92;
    var safeBottom = Math.max(safeTop + 1, stickyRect.height - 16);
    var safeLeft = 16;
    var safeRight = stickyRect.width - 16;
    var targetLeft = triggerRect.left - stickyRect.left;
    var targetRight = triggerRect.right - stickyRect.left;
    var targetTop = triggerRect.top - stickyRect.top;
    var targetBottom = triggerRect.bottom - stickyRect.top;
    var targetCenterX = triggerRect.left + (triggerRect.width / 2) - stickyRect.left;
    var targetCenterY = triggerRect.top + (triggerRect.height / 2) - stickyRect.top;
    var top = clamp(targetCenterY - (height / 2), safeTop, safeBottom - height);
    var candidates = [
      { side: "right", left: targetRight + gap, top: top },
      { side: "left", left: targetLeft - width - gap, top: top },
      { side: "below", left: targetCenterX - (width / 2), top: targetBottom + gap },
      { side: "above", left: targetCenterX - (width / 2), top: targetTop - height - gap },
      { side: "center", left: (stickyRect.width - width) / 2, top: top }
    ];
    var obstacleElements = [dom.hud, dom.navigator];
    var obstacles = obstacleElements.filter(Boolean).map(function (element) {
      var rect = element.getBoundingClientRect();
      return {
        left: rect.left - stickyRect.left - 8,
        right: rect.right - stickyRect.left + 8,
        top: rect.top - stickyRect.top - 8,
        bottom: rect.bottom - stickyRect.top + 8
      };
    });

    candidates.forEach(function (candidate, index) {
      candidate.left = clamp(candidate.left, safeLeft, safeRight - width);
      candidate.top = clamp(candidate.top, safeTop, safeBottom - height);
      candidate.right = candidate.left + width;
      candidate.bottom = candidate.top + height;
      candidate.score = index * 1200;
      obstacles.forEach(function (obstacle) { candidate.score += rectIntersectionArea(candidate, obstacle) * 12; });
      candidate.score += rectIntersectionArea(candidate, {
        left: targetLeft - 8,
        right: targetRight + 8,
        top: targetTop - 8,
        bottom: targetBottom + 8
      }) * 20;
    });
    candidates.sort(function (a, b) { return a.score - b.score; });
    popup.style.left = candidates[0].left.toFixed(2) + "px";
    popup.style.top = candidates[0].top.toFixed(2) + "px";
    popup.setAttribute("data-placement", candidates[0].side);
  }

  function setManifestExpanded(popup, expanded) {
    var toggle = popup.querySelector("[data-course-toggle]");
    var manifest = popup.querySelector("[data-course-manifest]");
    if (!toggle || !manifest) return;
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.querySelector("span").textContent = expanded ? "Hide courses" : "Show courses";
    toggle.querySelector("i").textContent = expanded ? "−" : "+";
    manifest.classList.toggle("is-expanded", expanded);
    manifest.setAttribute("aria-hidden", String(!expanded));
    if ("inert" in manifest) manifest.inert = !expanded;
    window.requestAnimationFrame(placeOpenPopup);
  }

  function clearPopupCloseTimer() {
    window.clearTimeout(state.closeTimer);
    state.closeTimer = 0;
  }

  function updatePopupTriggerStates() {
    dom.semesterTriggers.forEach(function (trigger) {
      var triggerId = trigger.getAttribute("data-semester-trigger");
      trigger.setAttribute("aria-expanded", String(triggerId === state.openSemesterId));
      trigger.tabIndex = state.pinnedSemesterId && triggerId !== state.pinnedSemesterId ? -1 : 0;
    });
  }

  function openSemesterPopup(semesterId, options) {
    var popup = dom.popupLayer.querySelector('[data-semester-popup="' + semesterId + '"]');
    var trigger = dom.milestoneControls.querySelector('[data-semester-trigger="' + semesterId + '"]');
    if (!popup || !trigger) return;
    clearPopupCloseTimer();

    dom.semesterPopups.forEach(function (element) {
      var isOpen = element === popup;
      element.classList.toggle("is-open", isOpen);
      element.setAttribute("aria-hidden", String(!isOpen));
      if ("inert" in element) element.inert = !isOpen;
      if (!isOpen) {
        element.style.setProperty("--tilt-x", "0deg");
        element.style.setProperty("--tilt-y", "0deg");
      }
    });

    state.openSemesterId = semesterId;
    state.pinnedSemesterId = options && options.pinned ? semesterId : null;
    state.popupSource = trigger;
    setManifestExpanded(popup, true);
    updatePopupTriggerStates();
    dom.popupLayer.classList.add("is-open");
    window.requestAnimationFrame(placeOpenPopup);
  }

  function closeSemesterPopup(options) {
    if (!state.openSemesterId) return;
    clearPopupCloseTimer();
    var restoreTarget = state.popupSource;
    dom.semesterPopups.forEach(function (popup) {
      popup.classList.remove("is-open");
      popup.setAttribute("aria-hidden", "true");
      popup.style.setProperty("--tilt-x", "0deg");
      popup.style.setProperty("--tilt-y", "0deg");
      if ("inert" in popup) popup.inert = true;
    });
    state.openSemesterId = null;
    state.pinnedSemesterId = null;
    state.keyboardActivationId = null;
    state.popupSource = null;
    dom.popupLayer.classList.remove("is-open");
    updatePopupTriggerStates();
    if (options && options.restoreFocus && restoreTarget) {
      state.restoringFocusTarget = restoreTarget;
      restoreTarget.focus({ preventScroll: true });
      window.setTimeout(function () { state.restoringFocusTarget = null; }, 0);
    }
  }

  function schedulePopupClose() {
    if (state.pinnedSemesterId) return;
    clearPopupCloseTimer();
    state.closeTimer = window.setTimeout(function () { closeSemesterPopup(); }, 240);
  }

  function semesterIdFromControl(control) {
    return control.getAttribute("data-semester-trigger");
  }

  function bindSemesterPopups() {
    var controls = dom.semesterTriggers;
    controls.forEach(function (control) {
      control.addEventListener("click", function (event) {
        var semesterId = semesterIdFromControl(control);
        if (!semesterId) return;
        if (event.detail === 0 && state.keyboardActivationId === semesterId) return;
        if (state.openSemesterId === semesterId && state.pinnedSemesterId === semesterId) {
          closeSemesterPopup();
          return;
        }
        openSemesterPopup(semesterId, { pinned: true });
      });
      control.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          var semesterId = semesterIdFromControl(control);
          if (!semesterId) return;
          if (state.openSemesterId === semesterId && state.pinnedSemesterId === semesterId) {
            state.keyboardActivationId = semesterId;
            closeSemesterPopup({ restoreFocus: true });
            return;
          }
          openSemesterPopup(semesterId, { pinned: true });
          state.keyboardActivationId = semesterId;
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          closeSemesterPopup({ restoreFocus: true });
        }
      });
      control.addEventListener("keyup", function (event) {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        var semesterId = semesterIdFromControl(control);
        if (semesterId && state.keyboardActivationId === semesterId) state.keyboardActivationId = null;
      });
    });

    dom.semesterPopups.forEach(function (popup) {
      popup.addEventListener("pointerenter", function () {
        if (state.finePointer.matches) clearPopupCloseTimer();
      });
      popup.addEventListener("pointerleave", function () {
        if (state.finePointer.matches) schedulePopupClose();
      });
    });
    dom.popupLayer.addEventListener("focusin", clearPopupCloseTimer);
    dom.popupLayer.addEventListener("focusout", function (event) {
      if (state.pinnedSemesterId) return;
      var next = event.relatedTarget;
      if (next && (dom.popupLayer.contains(next) || dom.milestoneControls.contains(next))) return;
      schedulePopupClose();
    });
    dom.popupLayer.addEventListener("click", function (event) {
      var closeButton = event.target.closest && event.target.closest("[data-semester-close]");
      if (closeButton) {
        closeSemesterPopup({ restoreFocus: true });
        return;
      }
      var toggle = event.target.closest && event.target.closest("[data-course-toggle]");
      if (!toggle) return;
      var popup = toggle.closest("[data-semester-popup]");
      setManifestExpanded(popup, toggle.getAttribute("aria-expanded") !== "true");
    });
    dom.popupLayer.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSemesterPopup({ restoreFocus: true });
      }
    });

    document.addEventListener("pointerdown", function (event) {
      if (!state.openSemesterId) return;
      if (dom.popupLayer.contains(event.target) || dom.milestoneControls.contains(event.target)) return;
      closeSemesterPopup();
    });

    if ("ResizeObserver" in window) {
      state.popupResizeObserver = new ResizeObserver(function () { window.requestAnimationFrame(placeOpenPopup); });
      dom.semesterPopups.forEach(function (popup) { state.popupResizeObserver.observe(popup); });
    }
  }

  function updateSceneTargets() {
    state.sceneDirty = false;
    var progress = state.controlledProgress;
    state.progress = progress;
    state.targetRouteProgress = mapProgressToRoute(progress);
  }

  function smoothRouteProgress(current, target, velocity, deltaSeconds) {
    // Button changes are discrete, so a longer critically damped transition
    // makes each camp-to-camp ascent visible without overshoot.
    var smoothTime = 0.14;
    var omega = 2 / smoothTime;
    var scaledTime = omega * deltaSeconds;
    var decay = 1 / (1 + scaledTime + (0.48 * scaledTime * scaledTime) + (0.235 * scaledTime * scaledTime * scaledTime));
    var difference = current - target;
    var temporary = (velocity + (omega * difference)) * deltaSeconds;
    var nextVelocity = (velocity - (omega * temporary)) * decay;
    var nextValue = target + ((difference + temporary) * decay);
    if ((target - current > 0) === (nextValue > target)) {
      nextValue = target;
      nextVelocity = 0;
    }
    return { value: nextValue, velocity: nextVelocity };
  }

  function renderAltitude(timestamp, elapsed, firstFrame, reduced) {
    if (firstFrame || reduced) state.displayedElevation = state.targetElevation;
    else state.displayedElevation += (state.targetElevation - state.displayedElevation) * (1 - Math.exp(-elapsed / 180));
    var remaining = Math.abs(state.targetElevation - state.displayedElevation);
    if (remaining < 0.5) {
      state.displayedElevation = state.targetElevation;
      remaining = 0;
    }
    if (reduced || firstFrame || timestamp - state.lastAltitudePaint >= 32 || remaining === 0) {
      dom.altitudeValue.textContent = formatElevation(state.displayedElevation, state.targetElevationBeyond && remaining === 0);
      state.lastAltitudePaint = timestamp;
    }
  }

  function renderClimberMotion(timestamp) {
    var firstFrame = !state.motionReady;
    var elapsed = state.lastMotionTime ? Math.min(64, timestamp - state.lastMotionTime) : 16.67;
    state.lastMotionTime = timestamp;
    var reduced = state.reduced.matches;

    if (firstFrame || reduced) {
      state.renderedProgress = reduced
        ? getActiveIndex(state.progress) / (EXPEDITION_STAGES.length - 1)
        : state.progress;
      state.routeVelocity = 0;
    } else {
      var routeMotion = smoothRouteProgress(
        state.renderedProgress,
        state.progress,
        state.routeVelocity,
        Math.min(elapsed, 34) / 1000
      );
      state.renderedProgress = routeMotion.value;
      state.routeVelocity = routeMotion.velocity;
    }

    var remaining = Math.abs(state.progress - state.renderedProgress);
    var isSettled = reduced || (remaining <= 0.00012 && Math.abs(state.routeVelocity) <= 0.0012);
    if (isSettled) {
      if (!reduced) state.renderedProgress = state.progress;
      state.routeVelocity = 0;
      remaining = 0;
    }
    var reachedNow = isSettled && state.selectedIndex === EXPEDITION_STAGES.length - 1;
    if (!state.downwardScrollUnlocked && reachedNow) {
      state.downwardScrollUnlocked = true;
      dom.ascent.setAttribute("data-scroll-locked", "false");
      dom.ascent.classList.add("is-scroll-released");
    }
    dom.ascent.classList.toggle("is-motion-active", !isSettled);

    state.renderedRouteProgress = mapProgressToRoute(state.renderedProgress);
    var pose = getPathPose(state.renderedRouteProgress);
    if (firstFrame || reduced) state.renderedAngle = pose.angle;
    else {
      var angleStep = shortestAngleDelta(state.renderedAngle, pose.angle) * (1 - Math.exp(-elapsed / 96));
      state.renderedAngle += clamp(angleStep, -1.4, 1.4);
    }
    state.motionReady = true;
    dom.hud.style.setProperty("--expedition-progress", state.renderedProgress.toFixed(4));
    if (state.particleField) state.particleField.setProgress(state.renderedProgress);
    setActiveStage(getActiveIndex(reduced ? state.progress : state.renderedProgress));
    renderAltitude(timestamp, elapsed, firstFrame, reduced);

    dom.climber.style.transform = "translate3d(" + pose.point.x.toFixed(2) + "px," + pose.point.y.toFixed(2) + "px,0) rotate(" + state.renderedAngle.toFixed(2) + "deg) scale(" + CLIMBER_SCALE + ")";
    dom.routeProgress.style.strokeDashoffset = String(1 - state.renderedRouteProgress);

    if (!reduced && remaining > 0.00035) dom.climber.classList.add("is-moving");
    else dom.climber.classList.remove("is-moving");

    if (state.overlayDirty || firstFrame) {
      positionMilestoneControls(state.overlayDirty || firstFrame);
      state.overlayDirty = false;
    }
    return !isSettled || (!reduced && Math.abs(state.targetElevation - state.displayedElevation) > 0.5);
  }

  function expeditionFrame(timestamp) {
    state.motionFrame = 0;
    if (state.sceneDirty) updateSceneTargets();
    var keepMoving = renderClimberMotion(timestamp);
    if (state.sceneDirty || keepMoving) state.motionFrame = window.requestAnimationFrame(expeditionFrame);
    else state.lastMotionTime = 0;
  }

  function requestTick() {
    state.sceneDirty = true;
    if (!state.motionFrame) state.motionFrame = window.requestAnimationFrame(expeditionFrame);
  }

  function recalculateScene() {
    state.routeLength = dom.route.getTotalLength();
    state.routeSamples = [];
    for (var sampleIndex = 0; sampleIndex <= ROUTE_SAMPLE_COUNT; sampleIndex += 1) {
      var samplePoint = dom.route.getPointAtLength(state.routeLength * (sampleIndex / ROUTE_SAMPLE_COUNT));
      state.routeSamples.push({ x: samplePoint.x, y: samplePoint.y, angle: 0 });
    }
    state.routeSamples.forEach(function (sample, sampleIndex, samples) {
      var behind = samples[Math.max(0, sampleIndex - 2)];
      var ahead = samples[Math.min(samples.length - 1, sampleIndex + 2)];
      var deltaX = ahead.x - behind.x;
      var deltaY = ahead.y - behind.y;
      var tangentLength = Math.max(0.001, Math.hypot(deltaX, deltaY));
      sample.angle = clamp((deltaX / tangentLength) * 5, -5, 5);
    });
    state.overlayDirty = true;
    if (state.particleField) state.particleField.resize();
    requestTick();
    if (state.openSemesterId) window.requestAnimationFrame(placeOpenPopup);
  }

  function expeditionOccupiesViewport(deltaY) {
    var rect = dom.ascent.getBoundingClientRect();
    var reachesLockPoint = rect.top <= window.innerHeight * 0.08 || rect.top - deltaY <= window.innerHeight * 0.08;
    return reachesLockPoint && rect.bottom >= window.innerHeight * 0.62;
  }

  function showNavigatorCue() {
    window.clearTimeout(state.navigationCueTimer);
    dom.navigator.classList.remove("is-awaiting-selection");
    window.requestAnimationFrame(function () { dom.navigator.classList.add("is-awaiting-selection"); });
    state.navigationCueTimer = window.setTimeout(function () {
      dom.navigator.classList.remove("is-awaiting-selection");
    }, 720);
    dom.liveStatus.textContent = "Choose an expedition stage button. Scrolling continues after Journey So Far.";
  }

  function bindScrollGate() {
    window.addEventListener("wheel", function (event) {
      if (state.downwardScrollUnlocked || !event.cancelable || event.ctrlKey) return;
      if (event.deltaY <= 0 || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      if (event.target.closest && event.target.closest("[data-semester-popup]")) return;
      if (!expeditionOccupiesViewport(event.deltaY)) return;
      event.preventDefault();
      if (Math.abs(dom.ascent.getBoundingClientRect().top) > 2) {
        dom.ascent.scrollIntoView({ block: "start", behavior: "auto" });
      }
      showNavigatorCue();
    }, { passive: false });
  }

  function bindScroll() {
    window.addEventListener("scroll", function () {
      state.lastScrollTime = performance.now();
      dom.ascent.classList.add("is-scrolling");
      if (state.particleField) state.particleField.setScrolling(true);
      window.clearTimeout(state.scrollIdleTimer);
      state.scrollIdleTimer = window.setTimeout(function () {
        dom.ascent.classList.remove("is-scrolling");
        if (state.particleField) state.particleField.setScrolling(false);
      }, 150);
      if (state.openSemesterId && !state.pinnedSemesterId) closeSemesterPopup();
    }, { passive: true });
    window.addEventListener("resize", recalculateScene, { passive: true });
    window.addEventListener("orientationchange", recalculateScene, { passive: true });
    onMediaChange(state.reduced, function () {
      if (state.particleField) state.particleField.setReduced(state.reduced.matches);
      if (state.activeIndex >= 0) {
        var activeStage = EXPEDITION_STAGES[state.activeIndex];
        setAltitudeTarget(activeStage.elevation, state.activeIndex === EXPEDITION_STAGES.length - 1);
      }
      dom.semesterPopups.forEach(function (popup) {
        popup.style.setProperty("--tilt-x", "0deg");
        popup.style.setProperty("--tilt-y", "0deg");
      });
      requestTick();
    });
  }

  function bindTilt() {
    if (!state.finePointer.matches) return;
    dom.semesterPopups.forEach(function (popup) {
      popup.addEventListener("pointermove", function (event) {
        if (state.reduced.matches || !popup.classList.contains("is-open") || window.innerWidth <= 900) return;
        var rect = popup.getBoundingClientRect();
        var x = (event.clientX - rect.left) / rect.width - 0.5;
        var y = (event.clientY - rect.top) / rect.height - 0.5;
        popup.style.setProperty("--tilt-x", (x * 1.8).toFixed(2) + "deg");
        popup.style.setProperty("--tilt-y", (y * -1.4).toFixed(2) + "deg");
      });
      popup.addEventListener("pointerleave", function () {
        popup.style.setProperty("--tilt-x", "0deg");
        popup.style.setProperty("--tilt-y", "0deg");
      });
    });
  }

  function createParticleField(canvas) {
    var context = canvas.getContext("2d", { alpha: true });
    var particles = [];
    var width = 0;
    var height = 0;
    var ratio = 1;
    var visible = true;
    var reduced = state.reduced.matches;
    var scrolling = false;
    var running = false;
    var frame = 0;
    var progress = 0;

    function targetCount() {
      if (reduced) return 0;
      if (window.innerWidth < 480) return 22;
      if (window.innerWidth < 768) return 30;
      if (window.innerWidth < 1200) return 48;
      return 76;
    }

    function resetParticle(particle, fromTop) {
      particle.x = Math.random() * width;
      particle.y = fromTop ? -12 : Math.random() * height;
      particle.radius = 0.5 + Math.random() * 1.65;
      particle.speed = 0.28 + Math.random() * 0.95;
      particle.drift = 0.18 + Math.random() * 0.55;
      particle.alpha = 0.18 + Math.random() * 0.58;
      return particle;
    }

    function buildParticles() {
      var count = targetCount();
      particles.length = count;
      for (var i = 0; i < count; i += 1) particles[i] = resetParticle(particles[i] || {}, false);
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      buildParticles();
    }

    function drawFog(time) {
      var fogY = height * (0.34 + (progress * 0.18));
      var gradient = context.createRadialGradient(width * (0.45 + Math.sin(time / 8000) * 0.05), fogY, 10, width * 0.5, fogY, width * 0.62);
      gradient.addColorStop(0, "rgba(157, 213, 239, 0.055)");
      gradient.addColorStop(0.5, "rgba(126, 176, 211, 0.025)");
      gradient.addColorStop(1, "rgba(86, 118, 157, 0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
    }

    function draw(time) {
      running = false;
      if (!visible || reduced || scrolling || document.hidden) return;
      context.clearRect(0, 0, width, height);
      drawFog(time);
      var wind = 0.22 + (progress * 0.58);
      particles.forEach(function (particle) {
        particle.y += particle.speed * (0.9 + progress * 0.55);
        particle.x += particle.drift + wind;
        if (particle.y > height + 10 || particle.x > width + 14) resetParticle(particle, true);
        context.beginPath();
        context.moveTo(particle.x, particle.y);
        context.lineTo(particle.x - (3 + progress * 6), particle.y - (1 + progress * 2));
        context.strokeStyle = "rgba(229, 246, 255," + particle.alpha.toFixed(3) + ")";
        context.lineWidth = particle.radius;
        context.lineCap = "round";
        context.stroke();
      });
      schedule();
    }

    function schedule() {
      if (running || !visible || reduced || scrolling || document.hidden) return;
      running = true;
      frame = window.requestAnimationFrame(draw);
    }

    function setVisible(nextVisible) {
      visible = nextVisible;
      if (!visible) {
        window.cancelAnimationFrame(frame);
        running = false;
        context.clearRect(0, 0, width, height);
      } else schedule();
    }

    function setReduced(nextReduced) {
      reduced = nextReduced;
      buildParticles();
      if (reduced) {
        window.cancelAnimationFrame(frame);
        running = false;
        context.clearRect(0, 0, width, height);
      } else schedule();
    }

    function setScrolling(nextScrolling) {
      scrolling = nextScrolling;
      if (scrolling) {
        window.cancelAnimationFrame(frame);
        running = false;
      } else schedule();
    }

    if ("IntersectionObserver" in window) {
      var observer = new IntersectionObserver(function (entries) {
        setVisible(entries.some(function (entry) { return entry.isIntersecting; }));
      }, { threshold: 0.01 });
      observer.observe(dom.ascent);
    } else {
      setVisible(true);
    }

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        window.cancelAnimationFrame(frame);
        running = false;
      } else schedule();
    });

    resize();
    schedule();

    return {
      resize: resize,
      setReduced: setReduced,
      setScrolling: setScrolling,
      setProgress: function (nextProgress) { progress = nextProgress; },
      getParticleCount: function () { return particles.length; },
      isRunning: function () { return running; }
    };
  }

  function cacheDom() {
    dom.ascent = document.getElementById("expedition-ascent");
    dom.sticky = dom.ascent && dom.ascent.querySelector(".expedition-sticky");
    dom.story = document.getElementById("expeditionStory");
    dom.navigator = document.getElementById("expeditionNavigator");
    dom.milestoneControls = document.getElementById("expeditionMilestoneControls");
    dom.popupLayer = document.getElementById("semesterPopupLayer");
    dom.route = document.getElementById("expeditionRoute");
    dom.routeProgress = document.getElementById("expeditionRouteProgress");
    dom.climber = document.getElementById("expeditionClimber");
    dom.camera = document.getElementById("expeditionCamera");
    dom.altitudeValue = document.getElementById("altitudeValue");
    dom.altitudeStage = document.getElementById("altitudeStage");
    dom.altitudePhase = document.getElementById("altitudePhase");
    dom.altitudeProgress = document.getElementById("altitudeProgress");
    dom.hud = dom.altitudeValue && dom.altitudeValue.closest(".expedition-hud");
    dom.liveStatus = document.getElementById("expeditionLiveStatus");
    dom.futurePeak = document.querySelector("[data-future-peak]");
    dom.canvas = document.getElementById("atmosphereCanvas");
    dom.hero = document.querySelector(".expedition-hero");
    dom.mantra = document.querySelector(".climb-mantra");
    dom.parallaxLayers = Array.prototype.slice.call(document.querySelectorAll("[data-parallax]"));
  }

  function initSceneVisibility() {
    var scenes = [dom.hero, dom.mantra, dom.ascent].filter(Boolean);
    if (!("IntersectionObserver" in window)) {
      scenes.forEach(function (scene) { scene.classList.add("is-scene-visible"); });
      return;
    }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        entry.target.classList.toggle("is-scene-visible", entry.isIntersecting);
      });
    }, { rootMargin: "12% 0px", threshold: 0.01 });
    scenes.forEach(function (scene) { observer.observe(scene); });
  }

  function resolveInitialHash() {
    var match = window.location.hash.match(/^#camp-(.+)$/);
    if (!match) return;
    window.setTimeout(function () {
      navigateToStage(match[1], false);
      dom.ascent.scrollIntoView({ block: "start", behavior: "auto" });
    }, 40);
  }

  function init() {
    cacheDom();
    if (!dom.ascent || !dom.sticky || !dom.story || !dom.route || !dom.climber || !dom.milestoneControls || !dom.popupLayer) return;
    renderStory();
    dom.ascent.setAttribute("data-selected-stage", EXPEDITION_STAGES[0].id);
    dom.ascent.setAttribute("data-scroll-locked", "true");
    dom.camera.style.transform = "none";
    dom.parallaxLayers.forEach(function (layer) {
      layer.style.setProperty("--parallax-x", "0px");
      layer.style.setProperty("--parallax-y", "0px");
    });
    dom.climber.removeAttribute("transform");
    state.routeLength = dom.route.getTotalLength();
    bindNavigator();
    bindSemesterPopups();
    bindTilt();
    bindScroll();
    bindScrollGate();
    initSceneVisibility();
    state.particleField = createParticleField(dom.canvas);
    window.CroweExpedition.particleField = state.particleField;
    recalculateScene();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(recalculateScene);
    resolveInitialHash();
  }

  window.CroweExpedition = {
    stages: EXPEDITION_STAGES,
    data: EXPEDITION_STAGES,
    semesters: SEMESTER_CARDS,
    everestSummitMeters: EVEREST_SUMMIT_METERS,
    navigateTo: function (stageId) { navigateToStage(stageId, true); },
    openSemester: function (stageId) { openSemesterPopup(stageId, { pinned: true }); },
    closeSemester: function () { closeSemesterPopup(); },
    getState: function () {
      return {
        activeIndex: state.activeIndex,
        selectedIndex: state.selectedIndex,
        controlledProgress: state.controlledProgress,
        downwardScrollUnlocked: state.downwardScrollUnlocked,
        progress: state.progress,
        renderedProgress: state.renderedProgress,
        targetRouteProgress: state.targetRouteProgress,
        renderedRouteProgress: state.renderedRouteProgress,
        routeVelocity: state.routeVelocity,
        renderedAngle: state.renderedAngle,
        climberScale: CLIMBER_SCALE,
        openSemesterId: state.openSemesterId,
        pinnedSemesterId: state.pinnedSemesterId
      };
    }
  };

  document.addEventListener("DOMContentLoaded", init);
})();
