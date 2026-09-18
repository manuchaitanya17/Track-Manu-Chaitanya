(function(){
  "use strict";

  var canvas = document.getElementById("calendarCosmosCanvas");
  if(!canvas || !canvas.getContext) return;

  var context = canvas.getContext("2d", { alpha: true });
  if(!context) return;

  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var coarsePointer = window.matchMedia("(pointer: coarse)");
  var stars = [];
  var tiles = [];
  var frameId = 0;
  var previousTime = 0;
  var width = 0;
  var height = 0;
  var pixelRatio = 1;
  var depth = 1100;
  var pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
  var scrollPosition = window.scrollY || 0;
  var palette = getPalette();

  function getPalette(){
    var light = document.documentElement.getAttribute("data-theme") === "light";
    return light ? {
      star: "70,130,190",
      bright: "41,129,218",
      violet: "100,86,202",
      panel: "235,244,253",
      text: "28,62,99",
      opacity: 0.72
    } : {
      star: "137,201,255",
      bright: "77,172,255",
      violet: "139,125,255",
      panel: "16,32,59",
      text: "222,240,255",
      opacity: 0.82
    };
  }

  function randomStar(atFarEdge){
    return {
      x: (Math.random() - 0.5) * width * 1.75,
      y: (Math.random() - 0.5) * height * 1.75,
      z: atFarEdge ? depth : 80 + Math.random() * (depth - 80),
      radius: 0.45 + Math.random() * 1.2,
      speed: 2.2 + Math.random() * 3.4,
      tone: Math.random() > 0.82 ? "violet" : "star"
    };
  }

  function buildScene(){
    var starCount = width < 700 ? 42 : Math.min(104, Math.round(width / 15));
    stars = [];
    tiles = [];

    for(var index = 0; index < starCount; index += 1){
      stars.push(randomStar(false));
    }

    for(var tileIndex = 0; tileIndex < (width < 700 ? 4 : 7); tileIndex += 1){
      tiles.push({
        angle: Math.random() * Math.PI * 2,
        radius: 0.24 + Math.random() * 0.23,
        depth: 0.52 + Math.random() * 0.48,
        day: [2, 9, 16, 20, 24, 26, 31][tileIndex % 7],
        speed: (0.000012 + Math.random() * 0.000012) * (tileIndex % 2 ? -1 : 1)
      });
    }
  }

  function resize(){
    var rect = canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width || window.innerWidth));
    height = Math.max(1, Math.round(rect.height || window.innerHeight));
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    buildScene();
    if(reducedMotion.matches) drawScene(0, 0);
  }

  function roundedRect(x, y, w, h, radius){
    var r = Math.min(radius, w / 2, h / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  function drawStars(delta){
    var focalLength = Math.max(width, height) * 0.62;
    var centerX = width * 0.5 + pointer.x * 18;
    var centerY = height * 0.47 + pointer.y * 13 - (scrollPosition % 900) * 0.012;

    stars.forEach(function(star){
      if(!reducedMotion.matches){
        star.z -= star.speed * delta * 0.055;
      }
      if(star.z < 40){
        Object.assign(star, randomStar(true));
      }

      var scale = focalLength / star.z;
      var x = centerX + star.x * scale;
      var y = centerY + star.y * scale;
      if(x < -30 || x > width + 30 || y < -30 || y > height + 30){
        Object.assign(star, randomStar(true));
        return;
      }

      var proximity = Math.max(0.08, 1 - star.z / depth);
      var radius = Math.min(2.3, star.radius * (0.45 + proximity * 1.35));
      context.beginPath();
      context.fillStyle = "rgba(" + palette[star.tone] + "," + (proximity * palette.opacity).toFixed(3) + ")";
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    });
  }

  function drawOrbit(time){
    var centerX = width * (width < 700 ? 0.74 : 0.72) + pointer.x * 24;
    var centerY = height * 0.33 + pointer.y * 18 - (scrollPosition % 1200) * 0.018;
    var radiusX = Math.min(width * 0.32, 470);
    var radiusY = Math.min(height * 0.18, 175);

    context.save();
    context.translate(centerX, centerY);
    context.rotate(pointer.x * 0.018);

    [1, 0.72, 0.46].forEach(function(scale, index){
      context.beginPath();
      context.setLineDash(index === 0 ? [4, 11] : index === 1 ? [2, 15] : []);
      context.lineDashOffset = reducedMotion.matches ? 0 : -time * (0.006 + index * 0.002);
      context.strokeStyle = "rgba(" + (index === 1 ? palette.violet : palette.bright) + "," + (0.12 - index * 0.018) + ")";
      context.lineWidth = 1;
      context.ellipse(0, 0, radiusX * scale, radiusY * scale, index * 0.18, 0, Math.PI * 2);
      context.stroke();
    });
    context.setLineDash([]);

    var planetAngle = reducedMotion.matches ? 0.5 : time * 0.000045;
    var planetX = Math.cos(planetAngle) * radiusX * 0.72;
    var planetY = Math.sin(planetAngle) * radiusY * 0.72;
    var gradient = context.createRadialGradient(planetX - 7, planetY - 8, 2, planetX, planetY, 18);
    gradient.addColorStop(0, "rgba(235,248,255,0.96)");
    gradient.addColorStop(0.3, "rgba(" + palette.bright + ",0.86)");
    gradient.addColorStop(1, "rgba(" + palette.violet + ",0.05)");
    context.beginPath();
    context.fillStyle = gradient;
    context.arc(planetX, planetY, 18, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawTiles(time){
    var centerX = width * 0.5 + pointer.x * 30;
    var centerY = height * 0.52 + pointer.y * 20;
    var baseRadius = Math.min(width, height);

    tiles.forEach(function(tile, index){
      var angle = tile.angle + (reducedMotion.matches ? 0 : time * tile.speed);
      var x = centerX + Math.cos(angle) * baseRadius * tile.radius;
      var y = centerY + Math.sin(angle) * baseRadius * tile.radius * 0.62 - scrollPosition * 0.012 * tile.depth;
      var size = 29 + 12 * tile.depth;
      var alpha = (0.045 + tile.depth * 0.055) * palette.opacity;

      context.save();
      context.translate(x, y);
      context.rotate(Math.sin(angle) * 0.08);
      roundedRect(-size / 2, -size / 2, size, size, 9);
      context.fillStyle = "rgba(" + palette.panel + "," + alpha.toFixed(3) + ")";
      context.fill();
      context.strokeStyle = "rgba(" + palette.bright + "," + (alpha * 1.4).toFixed(3) + ")";
      context.lineWidth = 1;
      context.stroke();
      context.fillStyle = "rgba(" + palette.text + "," + Math.min(0.35, alpha * 3.2).toFixed(3) + ")";
      context.font = "700 " + Math.round(size * 0.34) + "px system-ui, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(String(tile.day), 0, 1);
      context.restore();
    });
  }

  function drawScene(time, delta){
    context.clearRect(0, 0, width, height);
    pointer.x += (pointer.targetX - pointer.x) * 0.045;
    pointer.y += (pointer.targetY - pointer.y) * 0.045;
    drawStars(delta || 0);
    drawOrbit(time || 0);
    drawTiles(time || 0);
  }

  function animate(time){
    var delta = previousTime ? Math.min(32, time - previousTime) : 16;
    previousTime = time;
    drawScene(time, delta);
    frameId = window.requestAnimationFrame(animate);
  }

  function start(){
    window.cancelAnimationFrame(frameId);
    previousTime = 0;
    if(reducedMotion.matches){
      drawScene(0, 0);
      return;
    }
    frameId = window.requestAnimationFrame(animate);
  }

  function setupReveal(){
    var targets = Array.prototype.slice.call(document.querySelectorAll([
      ".calendar-hero-copy",
      ".calendar-hero-panel",
      ".calendar-board-shell",
      ".cosmic-section-head",
      ".cosmic-universe-panel",
      "#section-holidays .calendar-panel",
      "#section-pto .calendar-panel"
    ].join(",")));

    targets.forEach(function(target){
      target.setAttribute("data-cosmic-reveal", "");
    });
    document.documentElement.classList.add("cosmic-enhanced");

    if(reducedMotion.matches || !("IntersectionObserver" in window)){
      targets.forEach(function(target){ target.classList.add("is-revealed"); });
      return;
    }

    function revealVisibleTargets(){
      targets.forEach(function(target){
        if(target.classList.contains("is-revealed")) return;
        var rect = target.getBoundingClientRect();
        if(rect.top < window.innerHeight * 1.04 && rect.bottom > -40){
          target.classList.add("is-revealed");
        }
      });
    }

    var observer = new IntersectionObserver(function(entries){
      entries.forEach(function(entry){
        if(entry.isIntersecting){
          entry.target.classList.add("is-revealed");
          observer.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -8%", threshold: 0.08 });

    targets.forEach(function(target){ observer.observe(target); });
    window.addEventListener("scroll", revealVisibleTargets, { passive: true });
    window.addEventListener("resize", revealVisibleTargets, { passive: true });
    window.requestAnimationFrame(revealVisibleTargets);
    window.setTimeout(revealVisibleTargets, 500);
  }

  function setupTilt(element, strength){
    if(!element || reducedMotion.matches || coarsePointer.matches) return;

    element.addEventListener("pointermove", function(event){
      var rect = element.getBoundingClientRect();
      var x = (event.clientX - rect.left) / rect.width - 0.5;
      var y = (event.clientY - rect.top) / rect.height - 0.5;
      element.style.setProperty("--tilt-x", (-y * strength).toFixed(2) + "deg");
      element.style.setProperty("--tilt-y", (x * strength).toFixed(2) + "deg");
    }, { passive: true });

    element.addEventListener("pointerleave", function(){
      element.style.setProperty("--tilt-x", "0deg");
      element.style.setProperty("--tilt-y", "0deg");
    }, { passive: true });
  }

  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("scroll", function(){
    scrollPosition = window.scrollY || 0;
    if(reducedMotion.matches) drawScene(0, 0);
  }, { passive: true });
  window.addEventListener("pointermove", function(event){
    if(reducedMotion.matches || coarsePointer.matches) return;
    pointer.targetX = event.clientX / Math.max(1, window.innerWidth) * 2 - 1;
    pointer.targetY = event.clientY / Math.max(1, window.innerHeight) * 2 - 1;
  }, { passive: true });

  document.addEventListener("visibilitychange", function(){
    if(document.hidden){
      window.cancelAnimationFrame(frameId);
    } else {
      start();
    }
  });

  reducedMotion.addEventListener("change", start);
  new MutationObserver(function(){
    palette = getPalette();
    if(reducedMotion.matches) drawScene(0, 0);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  resize();
  setupReveal();
  setupTilt(document.querySelector(".calendar-hero-panel"), 2.7);
  setupTilt(document.querySelector(".cosmic-universe-panel"), 1.2);
  start();
})();
