(function(){
  "use strict";

  var canvas;
  var context;
  var width = 1;
  var height = 1;
  var dpr = 1;
  var animationFrame = 0;
  var resizeTimer = 0;
  var isDocumentVisible = !document.hidden;
  var reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  var mobileQuery = window.matchMedia("(max-width: 767.98px)");
  var isReducedMotion = reduceMotionQuery.matches;
  var isMobile = mobileQuery.matches;
  var palette;
  var sketches = [];
  var paperSpeckles = [];
  var pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
  var scrollPosition = { current: window.scrollY || 0, target: window.scrollY || 0 };
  var lastTimestamp = 0;

  /* Editorial productivity sketches. They stay near the page edges so content
   * remains the visual priority, while their imperfect double strokes echo the
   * hand-drawn festival artwork used on the Calendar page. */
  var SKETCH_BLUEPRINTS = [
    { x:0.018, y:0.16, scale:0.38, depth:0.22, kind:"check", phase:0.35, speed:0.00018, rotation:-0.09, accent:0 },
    { x:0.975, y:0.12, scale:0.36, depth:0.20, kind:"note", phase:1.30, speed:0.00016, rotation:0.055, accent:1 }
  ];

  function clamp(value, minimum, maximum){
    return Math.min(Math.max(value, minimum), maximum);
  }

  function lerp(start, end, amount){
    return start + (end - start) * amount;
  }

  function getPalette(){
    var isLight = document.documentElement.getAttribute("data-theme") === "light";
    if(isLight){
      return {
        grain:"rgba(48, 84, 125, 0.055)",
        pencil:"rgba(42, 70, 105, 0.13)",
        pencilSoft:"rgba(62, 98, 139, 0.055)",
        paper:"rgba(255, 255, 255, 0.20)",
        paperShadow:"rgba(42, 82, 124, 0.045)",
        accent:"rgba(20, 126, 224, 0.23)",
        violet:"rgba(110, 88, 214, 0.20)",
        amber:"rgba(218, 139, 24, 0.50)",
        green:"rgba(24, 145, 117, 0.50)",
        coral:"rgba(219, 83, 92, 0.45)"
      };
    }

    return {
      grain:"rgba(166, 204, 239, 0.045)",
      pencil:"rgba(169, 207, 241, 0.12)",
      pencilSoft:"rgba(135, 185, 229, 0.045)",
      paper:"rgba(35, 75, 110, 0.10)",
      paperShadow:"rgba(0, 5, 14, 0.08)",
      accent:"rgba(92, 190, 255, 0.23)",
      violet:"rgba(159, 136, 255, 0.20)",
      amber:"rgba(255, 190, 96, 0.48)",
      green:"rgba(91, 219, 182, 0.47)",
      coral:"rgba(255, 126, 132, 0.42)"
    };
  }

  function setLine(points){
    if(!points.length){
      return;
    }
    context.beginPath();
    context.moveTo(points[0][0], points[0][1]);
    for(var index = 1; index < points.length; index += 1){
      context.lineTo(points[index][0], points[index][1]);
    }
  }

  function seededUnit(seed){
    var value = Math.sin(seed * 12.9898) * 43758.5453;
    return value - Math.floor(value);
  }

  function buildStructures(){
    var source = isMobile ? [] : SKETCH_BLUEPRINTS;
    sketches = source.map(function(blueprint){
      return {
        x:blueprint.x,
        y:blueprint.y,
        scale:blueprint.scale,
        depth:blueprint.depth,
        kind:blueprint.kind,
        phase:blueprint.phase,
        speed:blueprint.speed,
        rotation:blueprint.rotation,
        accent:blueprint.accent
      };
    });

    var speckleCount = isMobile ? 8 : 22;
    paperSpeckles = [];
    for(var index = 0; index < speckleCount; index += 1){
      paperSpeckles.push({
        x:seededUnit(index + 11),
        y:seededUnit(index + 97),
        radius:0.3 + seededUnit(index + 211) * 0.7,
        alpha:0.12 + seededUnit(index + 307) * 0.36
      });
    }
  }

  function resizeCanvas(){
    if(!canvas || !context){
      return;
    }

    width = Math.max(1, document.documentElement.clientWidth || window.innerWidth || 1);
    height = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
    dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 1.5);

    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildStructures();
    drawScene(lastTimestamp || 0);
  }

  function scheduleResize(){
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resizeCanvas, 90);
  }

  function getAccent(index){
    if(index === 1){
      return palette.violet;
    }
    if(index === 2){
      return palette.amber;
    }
    if(index === 3){
      return palette.green;
    }
    return palette.accent;
  }

  function drawRoughLine(points, color, lineWidth, closePath){
    for(var pass = 0; pass < 2; pass += 1){
      var offset = pass === 0 ? -0.65 : 0.7;
      context.save();
      context.translate(offset, pass === 0 ? 0.45 : -0.35);
      context.strokeStyle = color;
      context.globalAlpha = pass === 0 ? 0.76 : 0.42;
      context.lineWidth = lineWidth + pass * 0.45;
      context.lineCap = "round";
      context.lineJoin = "round";
      setLine(points);
      if(closePath){
        context.closePath();
      }
      context.stroke();
      context.restore();
    }
  }

  function drawRoughCurve(start, controlOne, controlTwo, end, color, lineWidth){
    for(var pass = 0; pass < 2; pass += 1){
      var offset = pass === 0 ? -0.7 : 0.75;
      context.save();
      context.translate(offset, pass === 0 ? 0.5 : -0.4);
      context.beginPath();
      context.moveTo(start[0], start[1]);
      context.bezierCurveTo(controlOne[0], controlOne[1], controlTwo[0], controlTwo[1], end[0], end[1]);
      context.strokeStyle = color;
      context.globalAlpha = pass === 0 ? 0.74 : 0.40;
      context.lineWidth = lineWidth + pass * 0.4;
      context.lineCap = "round";
      context.stroke();
      context.restore();
    }
  }

  function roundedPaperPath(x, y, paperWidth, paperHeight, radius){
    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + paperWidth - radius, y);
    context.quadraticCurveTo(x + paperWidth, y, x + paperWidth, y + radius);
    context.lineTo(x + paperWidth, y + paperHeight - radius);
    context.quadraticCurveTo(x + paperWidth, y + paperHeight, x + paperWidth - radius, y + paperHeight);
    context.lineTo(x + radius, y + paperHeight);
    context.quadraticCurveTo(x, y + paperHeight, x, y + paperHeight - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();
  }

  function drawPaperCard(cardWidth, cardHeight, accent){
    context.save();
    context.shadowColor = palette.paperShadow;
    context.shadowBlur = isMobile ? 4 : 10;
    context.shadowOffsetY = isMobile ? 2 : 5;
    context.fillStyle = palette.paper;
    roundedPaperPath(-cardWidth * 0.5, -cardHeight * 0.5, cardWidth, cardHeight, 12);
    context.fill();
    context.shadowBlur = 0;
    context.shadowOffsetY = 0;
    context.strokeStyle = palette.pencilSoft;
    context.lineWidth = 1.2;
    context.stroke();
    context.fillStyle = accent;
    roundedPaperPath(-cardWidth * 0.5 + 7, -cardHeight * 0.5 + 8, 4, cardHeight - 16, 2);
    context.fill();
    context.restore();
  }

  function drawCheckSketch(accent, time, phase){
    var pulse = isReducedMotion || isMobile ? 1 : 0.96 + Math.sin(time * 0.0012 + phase) * 0.035;
    context.scale(pulse, pulse);
    drawRoughLine([[0,-35],[23,-29],[36,-8],[32,18],[12,35],[-14,32],[-34,15],[-38,-10],[-23,-30],[0,-35]], palette.pencil, 2.2, true);
    context.save();
    context.strokeStyle = accent;
    context.lineWidth = 5;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    context.moveTo(-20, 1);
    context.lineTo(-5, 17);
    context.lineTo(23, -17);
    var progress = isReducedMotion || isMobile ? 1 : clamp(((time * 0.00035 + phase * 0.16) % 1.45) / 0.48, 0, 1);
    context.setLineDash([88, 88]);
    context.lineDashOffset = 88 * (1 - progress);
    context.stroke();
    context.restore();
    drawRoughLine([[-48,44],[-22,47],[4,44],[31,46],[50,42]], accent, 2.1, false);
  }

  function drawNoteSketch(accent){
    drawPaperCard(128, 102, accent);
    drawRoughLine([[34,-51],[50,-34],[50,-12]], palette.pencil, 1.35, false);
    drawRoughLine([[34,-51],[34,-33],[50,-34]], palette.pencilSoft, 1.2, false);
    for(var row = 0; row < 3; row += 1){
      var y = -26 + row * 24;
      drawRoughLine([[-36,y],[-28,y + 1],[-24,y + 8],[-13,y - 7]], row < 2 ? accent : palette.pencilSoft, 1.8, false);
      drawRoughLine([[-3,y],[18,y - 1],[34,y + 1]], palette.pencil, 1.6, false);
    }
  }

  function drawListSketch(accent){
    drawPaperCard(116, 128, accent);
    drawRoughLine([[-28,-43],[-20,-35],[-8,-50]], accent, 2.3, false);
    drawRoughLine([[4,-42],[34,-43]], palette.pencil, 1.7, false);
    drawRoughLine([[-28,-10],[-20,-2],[-8,-17]], accent, 2.3, false);
    drawRoughLine([[4,-9],[31,-11]], palette.pencil, 1.7, false);
    drawRoughLine([[-30,23],[-13,23],[-13,40],[-30,40],[-30,23]], palette.pencilSoft, 1.5, true);
    drawRoughLine([[4,30],[28,28]], palette.pencil, 1.7, false);
    drawRoughLine([[-22,56],[-4,54],[20,56]], palette.pencilSoft, 1.2, false);
  }

  function drawPencilSketch(accent){
    context.save();
    context.fillStyle = "rgba(255,255,255,0.025)";
    context.beginPath();
    context.moveTo(-52,-10);
    context.lineTo(35,-10);
    context.lineTo(55,0);
    context.lineTo(35,10);
    context.lineTo(-52,10);
    context.closePath();
    context.fill();
    drawRoughLine([[-52,-10],[35,-10],[55,0],[35,10],[-52,10],[-52,-10]], accent, 2.1, true);
    drawRoughLine([[-40,-9],[-40,9]], palette.pencil, 1.4, false);
    drawRoughLine([[35,-9],[35,9]], palette.pencilSoft, 1.25, false);
    context.fillStyle = palette.pencil;
    context.beginPath();
    context.arc(50, 0, 2.2, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawDoneStamp(accent, time, phase){
    drawPaperCard(134, 86, accent);
    drawRoughLine([[-41,-15],[-30,-3],[-12,-26]], accent, 2.8, false);
    drawRoughLine([[0,-16],[35,-18]], palette.pencil, 1.7, false);
    drawRoughLine([[-41,14],[-25,14]], palette.pencilSoft, 1.4, false);
    drawRoughLine([[-12,14],[10,13],[34,15]], palette.pencil, 1.55, false);
    var bounce = isReducedMotion || isMobile ? 0 : Math.sin(time * 0.001 + phase) * 2;
    context.save();
    context.translate(43, -38 + bounce);
    context.rotate(-0.12);
    drawRoughLine([[-16,-4],[-5,-14],[8,-11],[17,2],[8,15],[-7,13],[-17,2],[-16,-4]], palette.coral, 1.7, true);
    drawRoughLine([[-7,1],[-1,7],[9,-5]], palette.coral, 2, false);
    context.restore();
  }

  function drawSwoopSketch(accent, time){
    drawRoughCurve([-72,10],[-31,-23],[31,29],[76,-10],accent,2.1);
    drawRoughLine([[64,-20],[77,-10],[65,-1]], accent, 2, false);
    var dashOffset = isReducedMotion || isMobile ? 0 : -(time * 0.009);
    context.save();
    context.setLineDash([2,8]);
    context.lineDashOffset = dashOffset;
    context.strokeStyle = palette.pencilSoft;
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(-65, 27);
    context.bezierCurveTo(-20, 7, 27, 42, 65, 19);
    context.stroke();
    context.restore();
  }

  function drawSparkSketch(accent, time, phase){
    var rotation = isReducedMotion || isMobile ? 0 : Math.sin(time * 0.0008 + phase) * 0.07;
    context.rotate(rotation);
    for(var ray = 0; ray < 6; ray += 1){
      var angle = ray * Math.PI / 3;
      var inner = 12;
      var outer = ray % 2 ? 25 : 31;
      drawRoughLine([
        [Math.cos(angle) * inner, Math.sin(angle) * inner],
        [Math.cos(angle) * outer, Math.sin(angle) * outer]
      ], ray % 2 ? palette.pencil : accent, 1.65, false);
    }
    context.fillStyle = accent;
    context.beginPath();
    context.arc(0,0,3.2,0,Math.PI * 2);
    context.fill();
  }

  function drawPaperSpeckles(){
    context.save();
    context.fillStyle = palette.grain;
    paperSpeckles.forEach(function(speckle){
      context.globalAlpha = speckle.alpha;
      context.beginPath();
      context.arc(speckle.x * width, speckle.y * height, speckle.radius, 0, Math.PI * 2);
      context.fill();
    });
    context.restore();
  }

  function drawSketch(sketch, time){
    var responsiveScale = clamp(width / 1440, 0.72, 1.14) * sketch.scale;
    var floatOffset = isReducedMotion || isMobile ? 0 : Math.sin(time * sketch.speed + sketch.phase) * 2.2;
    var scrollOffset = isReducedMotion || isMobile ? 0 : Math.sin(scrollPosition.current * 0.0004 + sketch.phase) * 1.1;
    var x = sketch.x * width + pointer.x * 2.2 * sketch.depth;
    var y = sketch.y * height + pointer.y * 1.6 * sketch.depth + floatOffset + scrollOffset;
    var accent = getAccent(sketch.accent);

    context.save();
    context.translate(x, y);
    context.rotate(sketch.rotation + (isReducedMotion || isMobile ? 0 : Math.sin(time * 0.00012 + sketch.phase) * 0.005));
    context.scale(responsiveScale, responsiveScale);

    if(sketch.kind === "check"){
      drawCheckSketch(accent, time, sketch.phase);
    } else if(sketch.kind === "note"){
      drawNoteSketch(accent);
    } else if(sketch.kind === "pencil"){
      drawPencilSketch(accent);
    } else if(sketch.kind === "list"){
      drawListSketch(accent);
    } else if(sketch.kind === "done"){
      drawDoneStamp(accent, time, sketch.phase);
    } else if(sketch.kind === "swoop"){
      drawSwoopSketch(accent, time);
    } else {
      drawSparkSketch(accent, time, sketch.phase);
    }
    context.restore();
  }

  function drawScene(timestamp){
    if(!context || !canvas){
      return;
    }

    palette = getPalette();
    context.clearRect(0, 0, width, height);
    drawPaperSpeckles();
    sketches.forEach(function(sketch){
      drawSketch(sketch, timestamp);
    });
  }

  function animate(timestamp){
    animationFrame = 0;
    if(isReducedMotion || isMobile || !isDocumentVisible){
      drawScene(timestamp || lastTimestamp || 0);
      return;
    }

    lastTimestamp = timestamp || 0;
    pointer.x = lerp(pointer.x, pointer.targetX, 0.055);
    pointer.y = lerp(pointer.y, pointer.targetY, 0.055);
    scrollPosition.current = lerp(scrollPosition.current, scrollPosition.target, 0.065);
    drawScene(lastTimestamp);
    animationFrame = window.requestAnimationFrame(animate);
  }

  function stopAnimation(){
    if(animationFrame){
      window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    }
  }

  function startAnimation(){
    stopAnimation();
    if(isReducedMotion || isMobile || !isDocumentVisible){
      pointer.x = pointer.targetX;
      pointer.y = pointer.targetY;
      scrollPosition.current = scrollPosition.target;
      drawScene(lastTimestamp || 0);
      return;
    }
    animationFrame = window.requestAnimationFrame(animate);
  }

  function setSectionPointerVariables(clientX, clientY){
    var targets = document.querySelectorAll(".tasks-hero, .task-forge-section, .tasks-forge-section");
    Array.prototype.forEach.call(targets, function(target){
      var bounds = target.getBoundingClientRect();
      var normalizedX = bounds.width ? (clientX - bounds.left) / bounds.width - 0.5 : 0;
      var normalizedY = bounds.height ? (clientY - bounds.top) / bounds.height - 0.5 : 0;
      var x = clamp(normalizedX, -0.5, 0.5) * 24;
      var y = clamp(normalizedY, -0.5, 0.5) * 18;
      target.style.setProperty("--lab-pointer-x", x.toFixed(2) + "px");
      target.style.setProperty("--lab-pointer-y", y.toFixed(2) + "px");
    });
  }

  function resetSectionPointerVariables(){
    var targets = document.querySelectorAll(".tasks-hero, .task-forge-section, .tasks-forge-section");
    Array.prototype.forEach.call(targets, function(target){
      target.style.setProperty("--lab-pointer-x", "0px");
      target.style.setProperty("--lab-pointer-y", "0px");
    });
  }

  function handlePointerMove(event){
    if(isMobile || isReducedMotion){
      return;
    }
    pointer.targetX = clamp((event.clientX / Math.max(width, 1) - 0.5) * 2, -1, 1);
    pointer.targetY = clamp((event.clientY / Math.max(height, 1) - 0.5) * 2, -1, 1);
    setSectionPointerVariables(event.clientX, event.clientY);
  }

  function handlePointerLeave(){
    pointer.targetX = 0;
    pointer.targetY = 0;
    resetSectionPointerVariables();
  }

  function handleScroll(){
    scrollPosition.target = window.scrollY || 0;
    if(isReducedMotion || isMobile){
      scrollPosition.current = scrollPosition.target;
      drawScene(lastTimestamp || 0);
    }
  }

  function handleVisibilityChange(){
    isDocumentVisible = !document.hidden;
    if(isDocumentVisible){
      startAnimation();
    } else {
      stopAnimation();
    }
  }

  function handleMotionPreference(){
    isReducedMotion = reduceMotionQuery.matches;
    if(isReducedMotion){
      pointer.targetX = 0;
      pointer.targetY = 0;
      pointer.x = 0;
      pointer.y = 0;
      resetSectionPointerVariables();
      revealAllImmediately();
    }
    startAnimation();
  }

  function handleMobilePreference(){
    isMobile = mobileQuery.matches;
    buildStructures();
    if(isMobile){
      pointer.targetX = 0;
      pointer.targetY = 0;
      pointer.x = 0;
      pointer.y = 0;
      resetSectionPointerVariables();
    }
    startAnimation();
  }

  function addMediaListener(mediaQuery, handler){
    if(typeof mediaQuery.addEventListener === "function"){
      mediaQuery.addEventListener("change", handler);
    } else if(typeof mediaQuery.addListener === "function"){
      mediaQuery.addListener(handler);
    }
  }

  function revealAllImmediately(){
    var revealItems = document.querySelectorAll("[data-lab-reveal]");
    Array.prototype.forEach.call(revealItems, function(item){
      item.classList.add("is-lab-visible");
    });
  }

  function setupReveals(){
    var revealItems = document.querySelectorAll("[data-lab-reveal]");
    if(!revealItems.length){
      return;
    }
    if(isReducedMotion || !("IntersectionObserver" in window)){
      revealAllImmediately();
      return;
    }

    var observer = new IntersectionObserver(function(entries){
      entries.forEach(function(entry){
        if(!entry.isIntersecting){
          return;
        }
        entry.target.classList.add("is-lab-visible");
        observer.unobserve(entry.target);
      });
    }, {
      rootMargin:"0px 0px -8% 0px",
      threshold:0.12
    });

    Array.prototype.forEach.call(revealItems, function(item, index){
      item.style.setProperty("--lab-reveal-index", String(index));
      observer.observe(item);
    });
  }

  function animateStatCounters(){
    var counters = document.querySelectorAll("#summaryTotalTasks, #summaryTodayTasks");
    if(isReducedMotion){
      return;
    }

    Array.prototype.forEach.call(counters, function(counter, index){
      var target = Number(counter.textContent);
      var startedAt = 0;
      var duration = 560 + (index * 90);
      if(!isFinite(target) || target <= 0){
        return;
      }
      counter.textContent = "0";
      function step(timestamp){
        if(!startedAt){
          startedAt = timestamp;
        }
        var progress = clamp((timestamp - startedAt) / duration, 0, 1);
        var eased = 1 - Math.pow(1 - progress, 3);
        counter.textContent = String(Math.round(target * eased));
        if(progress < 1){
          window.requestAnimationFrame(step);
        }
      }
      window.requestAnimationFrame(step);
    });
  }

  function observeTheme(){
    var observer = new MutationObserver(function(mutations){
      var themeChanged = mutations.some(function(mutation){
        return mutation.attributeName === "data-theme";
      });
      if(themeChanged){
        palette = getPalette();
        canvas.setAttribute("data-lab-theme", document.documentElement.getAttribute("data-theme") || "dark");
        drawScene(lastTimestamp || 0);
      }
    });
    observer.observe(document.documentElement, { attributes:true, attributeFilter:["data-theme"] });
  }

  function init(){
    setupReveals();
    animateStatCounters();
    canvas = document.getElementById("tasksLabCanvas");
    if(!canvas || typeof canvas.getContext !== "function"){
      return;
    }

    context = canvas.getContext("2d", { alpha:true, desynchronized:true });
    if(!context){
      return;
    }

    palette = getPalette();
    canvas.setAttribute("data-lab-theme", document.documentElement.getAttribute("data-theme") || "dark");
    resizeCanvas();
    observeTheme();

    window.addEventListener("resize", scheduleResize, { passive:true });
    window.addEventListener("pointermove", handlePointerMove, { passive:true });
    document.documentElement.addEventListener("pointerleave", handlePointerLeave, { passive:true });
    window.addEventListener("scroll", handleScroll, { passive:true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    addMediaListener(reduceMotionQuery, handleMotionPreference);
    addMediaListener(mobileQuery, handleMobilePreference);
    startAnimation();
  }

  if(document.readyState === "loading"){
    document.addEventListener("DOMContentLoaded", init, { once:true });
  } else {
    init();
  }
})();
