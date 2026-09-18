(function (window, document) {
  "use strict";

  var DATA = window.TrackManuData;
  var root;
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var TRACK_VIDEO_SOURCES = [
    "videos/track/6077401-uhd_4096_2160_25fps.mp4",
    "videos/track/7005891-uhd_3840_2160_24fps.mp4"
  ];

  function byId(id) {
    return document.getElementById(id);
  }

  function all(selector, scope) {
    return Array.prototype.slice.call((scope || document).querySelectorAll(selector));
  }

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object || {}, key);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function todayKey() {
    return DATA.date.toKey(startOfDay(new Date()));
  }

  function currentMonthKey() {
    return DATA.date.currentMonthKey(new Date());
  }

  function formatDate(key) {
    var date = DATA.date.fromKey(key);
    if (!date) return key || "Unknown date";
    return date.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric"
    });
  }

  function formatMonth(key) {
    var match = /^(\d{4})-(\d{2})$/.exec(String(key || ""));
    if (!match) return key || "Unknown month";
    return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleDateString(undefined, {
      month: "long",
      year: "numeric"
    });
  }

  function formatNumber(value, digits) {
    var numeric = Number(value);
    if (!Number.isFinite(numeric)) return "0";
    var precision = Number.isFinite(digits) ? digits : 0;
    return numeric.toFixed(precision).replace(/\.?0+$/, "");
  }

  function plural(value, singular, pluralLabel) {
    return value + " " + (value === 1 ? singular : (pluralLabel || singular + "s"));
  }

  function setText(id, text) {
    var node = byId(id);
    if (node) node.textContent = text;
  }

  function setStatus(id, message, kind) {
    var node = byId(id);
    if (!node) return;
    node.textContent = message || "";
    node.dataset.state = kind || "info";
  }

  function syncDatePicker(input) {
    if (input && window.RecordDatePicker && typeof window.RecordDatePicker.sync === "function") {
      window.RecordDatePicker.sync(input);
    }
  }

  function download(filename, content, type) {
    var blob = new Blob([content], { type: type || "text/plain" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 250);
  }

  function csvCell(value) {
    var text = String(value === null || value === undefined ? "" : value);
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function sortedDateRows(store, mapper) {
    return Object.keys(store || {}).map(function (date) {
      return mapper(date, store[date]);
    }).filter(Boolean).sort(function (a, b) {
      return b.date.localeCompare(a.date);
    });
  }

  function filterByDays(rows, range) {
    if (range === "all") return rows;
    var days = Number(range);
    if (!Number.isFinite(days) || days < 1) return rows;
    var cutoff = startOfDay(new Date());
    cutoff.setDate(cutoff.getDate() - (days - 1));
    var cutoffKey = DATA.date.toKey(cutoff);
    var today = todayKey();
    return rows.filter(function (row) {
      return row.date >= cutoffKey && row.date <= today;
    });
  }

  function makeCell(row, text, label, className) {
    var cell = document.createElement("td");
    cell.textContent = text;
    cell.setAttribute("data-label", label);
    if (className) cell.className = className;
    row.appendChild(cell);
    return cell;
  }

  function renderEmptyRow(body, columns, message) {
    if (!body) return;
    var row = document.createElement("tr");
    var cell = document.createElement("td");
    cell.colSpan = columns;
    cell.className = "tm-table-empty";
    cell.textContent = message;
    row.appendChild(cell);
    body.appendChild(row);
  }

  function getSavingPlanTarget() {
    var plan = DATA.saving.plan();
    var category = plan.categories.find(function (item) { return item.code === "S"; });
    return category ? Number(category.amount) || 0 : 0;
  }

  function getCurrentSavingRecord(records) {
    var month = currentMonthKey();
    return (records || []).find(function (record) { return record.month === month; }) || null;
  }

  function getRaceModel() {
    var date = todayKey();
    var ratings = DATA.ratings.load().entries;
    var smoking = DATA.smoking.load();
    var fitness = DATA.fitness.load();
    var saving = DATA.saving.load();
    var savingRecord = getCurrentSavingRecord(saving);
    var savingTarget = getSavingPlanTarget();
    var savingActual = savingRecord ? Number(savingRecord.entries.S) || 0 : 0;
    var pieces = {
      "my-day": hasOwn(ratings, date) && DATA.ratings.average(ratings[date]) !== null ? 1 : 0,
      smoking: hasOwn(smoking, date) ? 1 : 0,
      fitness: hasOwn(fitness, date) ? 1 : 0,
      saving: savingRecord && savingTarget > 0 ? clamp(savingActual / savingTarget, 0, 1) : 0
    };
    var progress = (pieces["my-day"] + pieces.smoking + pieces.fitness + pieces.saving) / 4;
    var complete = pieces["my-day"] === 1 && pieces.smoking === 1 && pieces.fitness === 1 && pieces.saving === 1;
    return {
      date: date,
      ratings: ratings,
      smoking: smoking,
      fitness: fitness,
      saving: saving,
      savingRecord: savingRecord,
      savingTarget: savingTarget,
      savingActual: savingActual,
      pieces: pieces,
      progress: progress,
      complete: complete
    };
  }

  function previousDatedRow(store, currentKey) {
    var keys = Object.keys(store || {}).filter(function (key) {
      return key < currentKey && DATA.date.fromKey(key);
    }).sort().reverse();
    return keys.length ? { date: keys[0], value: store[keys[0]] } : null;
  }

  function computeFitnessStreak(store) {
    var cursor = startOfDay(new Date());
    var streak = 0;
    while (hasOwn(store, DATA.date.toKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  function renderOverview(model) {
    var rating = model.ratings[model.date];
    var ratingAverage = rating ? DATA.ratings.average(rating) : null;
    var smokeCount = hasOwn(model.smoking, model.date) ? Number(model.smoking[model.date]) : null;
    var previousSmoke = previousDatedRow(model.smoking, model.date);
    var fitnessEntry = model.fitness[model.date] || null;
    var fitnessHours = fitnessEntry ? Number(fitnessEntry.cardioHours || 0) + Number(fitnessEntry.weightHours || 0) : 0;
    var savingRemaining = Math.max(0, model.savingTarget - model.savingActual);
    var savingPercent = model.savingTarget ? clamp((model.savingActual / model.savingTarget) * 100, 0, 100) : 0;

    setText("tmOverviewMyDayValue", ratingAverage === null ? "Not Recorded" : formatNumber(ratingAverage, 2) + " / 5");
    setText("tmOverviewMyDayMeta", ratingAverage === null ? "Four ratings are waiting for today." : "Consistency, discipline, determination and interest recorded.");
    setText("tmOverviewSmokingValue", smokeCount === null ? "Not Recorded" : plural(smokeCount, "cigarette"));
    setText("tmOverviewSmokingMeta", smokeCount === null
      ? "No count has been saved for today."
      : previousSmoke
        ? "Previous recorded day: " + previousSmoke.value + "."
        : "Today is the first available record.");
    setText("tmOverviewFitnessValue", fitnessEntry ? formatNumber(fitnessHours, 2) + " hr" : "Not Recorded");
    setText("tmOverviewFitnessMeta", fitnessEntry
      ? formatNumber(fitnessEntry.waterLiters, 2) + " L water · Diet " + fitnessEntry.dietStatus + "."
      : "No fitness log has been saved for today.");
    setText("tmOverviewSavingValue", model.savingRecord ? DATA.saving.formatCurrency(model.savingActual) : "No Month Record");
    setText("tmOverviewSavingMeta", model.savingRecord
      ? formatNumber(savingPercent, 0) + "% of the existing " + DATA.saving.formatCurrency(model.savingTarget) + " savings allocation · " + DATA.saving.formatCurrency(savingRemaining) + " remaining."
      : "Save this month's actual allocation to join the race.");

    all("[data-summary-value]").forEach(function (node) {
      var tracker = node.getAttribute("data-summary-value");
      if (tracker === "my-day") node.textContent = ratingAverage === null ? "Waiting" : formatNumber(ratingAverage, 1) + "/5 Today";
      if (tracker === "smoking") node.textContent = smokeCount === null ? "Waiting" : smokeCount + " Today";
      if (tracker === "fitness") node.textContent = fitnessEntry ? formatNumber(fitnessHours, 1) + " hr Today" : "Waiting";
      if (tracker === "saving") node.textContent = model.savingRecord ? formatNumber(savingPercent, 0) + "% This Month" : "Waiting";
    });

    all("[data-summary-detail]").forEach(function (node) {
      var tracker = node.getAttribute("data-summary-detail");
      if (tracker === "my-day") node.textContent = ratingAverage === null
        ? "Four daily ratings are waiting."
        : "All four daily ratings are recorded.";
      if (tracker === "smoking") node.textContent = smokeCount === null
        ? "No daily count has been saved yet."
        : previousSmoke
          ? "Previous recorded day: " + previousSmoke.value + "."
          : "Today is the first available record.";
      if (tracker === "fitness") node.textContent = fitnessEntry
        ? formatNumber(fitnessEntry.waterLiters, 2) + " L water · Diet " + fitnessEntry.dietStatus + "."
        : "Cardio, strength, diet and water are waiting.";
      if (tracker === "saving") node.textContent = model.savingRecord
        ? DATA.saving.formatCurrency(savingRemaining) + " remains against the existing allocation."
        : "No actual month-end allocation is saved yet.";
    });

    setText("tmFitnessStreak", plural(computeFitnessStreak(model.fitness), "day"));
  }

  function initTrackBackgroundVideo() {
    var video = document.querySelector("[data-track-background-video]");
    var hero = byId("tmHero");
    if (!video || !hero) return;

    var storageKey = "track-background-video";
    var failedSources = [];
    var selectedSource = "";
    var heroVisible = true;

    video.defaultMuted = true;
    video.muted = true;

    function lastSource() {
      try {
        return window.sessionStorage.getItem(storageKey) || "";
      } catch (error) {
        return "";
      }
    }

    function rememberSource(source) {
      try {
        window.sessionStorage.setItem(storageKey, source);
      } catch (error) {
        // The video still works when storage is unavailable.
      }
    }

    function chooseSource() {
      var available = TRACK_VIDEO_SOURCES.filter(function (source) {
        return failedSources.indexOf(source) === -1;
      });
      if (!available.length) return "";

      var previous = lastSource();
      var fresh = available.filter(function (source) { return source !== previous; });
      var candidates = fresh.length ? fresh : available;
      return candidates[Math.floor(Math.random() * candidates.length)];
    }

    function canPlay() {
      return !reducedMotion.matches && !document.hidden && heroVisible;
    }

    function deactivate() {
      video.classList.remove("is-active");
      video.pause();
    }

    function loadSource(source) {
      if (!source || selectedSource === source) return;
      selectedSource = source;
      video.classList.remove("is-active");
      video.setAttribute("src", source);
      video.load();
      rememberSource(source);
    }

    function activate() {
      if (!canPlay()) {
        deactivate();
        return;
      }

      if (!selectedSource) loadSource(chooseSource());
      if (!selectedSource) return;

      var activeSource = selectedSource;
      var playAttempt = video.play();
      if (!playAttempt || typeof playAttempt.then !== "function") {
        if (canPlay() && activeSource === selectedSource) video.classList.add("is-active");
        return;
      }

      playAttempt.then(function () {
        if (canPlay() && activeSource === selectedSource) video.classList.add("is-active");
      }).catch(function () {
        video.classList.remove("is-active");
      });
    }

    video.addEventListener("canplay", activate);
    video.addEventListener("playing", function () {
      if (canPlay()) video.classList.add("is-active");
    });
    video.addEventListener("error", function () {
      if (selectedSource && failedSources.indexOf(selectedSource) === -1) {
        failedSources.push(selectedSource);
      }
      deactivate();
      selectedSource = "";
      video.removeAttribute("src");
      video.load();
      if (canPlay()) activate();
    });

    if ("IntersectionObserver" in window) {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          heroVisible = entry.isIntersecting;
          if (heroVisible) activate();
          else deactivate();
        });
      }, { threshold: 0.02 });
      observer.observe(hero);
    }

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) deactivate();
      else activate();
    });

    var handleMotionChange = function () {
      if (reducedMotion.matches) deactivate();
      else activate();
    };
    if (typeof reducedMotion.addEventListener === "function") reducedMotion.addEventListener("change", handleMotionChange);
    else if (typeof reducedMotion.addListener === "function") reducedMotion.addListener(handleMotionChange);

    activate();
  }

  function smokeRows() {
    return sortedDateRows(DATA.smoking.load(), function (date, count) {
      var numeric = Number(count);
      return DATA.date.fromKey(date) && Number.isFinite(numeric) ? { date: date, count: numeric } : null;
    });
  }

  function smokeCountInput() {
    return document.querySelector('#tmSmokeForm input[name="tm_smoke_count"]:checked, #tmSmokeForm input[name="smoke_count"]:checked, #tmSmokeForm input[data-smoke-count]:checked');
  }

  function populateSmokeForm() {
    var form = byId("tmSmokeForm");
    var input = byId("tmSmokeDate");
    if (!form || !input) return;
    var selected = DATA.date.fromKey(input.value) && input.value <= todayKey() ? input.value : todayKey();
    input.max = todayKey();
    input.value = selected;
    all('input[name="tm_smoke_count"], input[name="smoke_count"], input[data-smoke-count]', form).forEach(function (radio) {
      radio.checked = false;
    });
    var store = DATA.smoking.load();
    if (hasOwn(store, selected)) {
      var radio = all('input[name="tm_smoke_count"], input[name="smoke_count"], input[data-smoke-count]', form).find(function (candidate) {
        return Number(candidate.value) === Number(store[selected]);
      });
      if (radio) radio.checked = true;
    }
    syncDatePicker(input);
  }

  function renderSmoke() {
    var range = byId("tmSmokeRange");
    var body = byId("tmSmokeTableBody");
    if (!body) return;
    var allRows = smokeRows();
    var rows = filterByDays(allRows, range ? range.value : "30");
    var total = rows.reduce(function (sum, row) { return sum + row.count; }, 0);
    var smokeFree = rows.filter(function (row) { return row.count === 0; }).length;
    var now = startOfDay(new Date());
    var day = now.getDay();
    var weekStart = new Date(now);
    weekStart.setDate(now.getDate() - ((day + 6) % 7));
    var monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    var yearStart = new Date(now.getFullYear(), 0, 1);
    var keyNow = todayKey();
    var weekKey = DATA.date.toKey(weekStart);
    var monthKey = DATA.date.toKey(monthStart);
    var yearKey = DATA.date.toKey(yearStart);
    var weekRows = allRows.filter(function (row) { return row.date >= weekKey && row.date <= keyNow; });
    var monthRows = allRows.filter(function (row) { return row.date >= monthKey && row.date <= keyNow; });
    var yearRows = allRows.filter(function (row) { return row.date >= yearKey && row.date <= keyNow; });
    var weekTotal = weekRows.reduce(function (sum, row) { return sum + row.count; }, 0);
    var monthTotal = monthRows.reduce(function (sum, row) { return sum + row.count; }, 0);
    var yearTotal = yearRows.reduce(function (sum, row) { return sum + row.count; }, 0);
    var weekSmokeFree = weekRows.filter(function (row) { return row.count === 0; }).length;
    var monthLow = monthRows.filter(function (row) { return row.count <= 4; }).length;
    var today = allRows.find(function (row) { return row.date === keyNow; });
    body.innerHTML = "";
    if (!rows.length) renderEmptyRow(body, 2, "No smoking records in this range yet.");
    rows.forEach(function (item) {
      var row = document.createElement("tr");
      if (item.date === todayKey()) row.classList.add("is-today");
      makeCell(row, formatDate(item.date), "Date");
      makeCell(row, String(item.count), "Recorded count");
      body.appendChild(row);
    });
    setText("tmSmokeSummary", rows.length
      ? plural(rows.length, "entry") + " · " + total + " total · " + plural(smokeFree, "smoke-free day")
      : "No records in this range yet.");
    setText("tmSmokeRangeSummary", rows.length
      ? plural(rows.length, "entry") + " · " + total + " total · " + plural(smokeFree, "smoke-free day")
      : "No records in this range yet.");
    setText("tmSmokeToday", today ? String(today.count) : "—");
    setText("tmSmokeWeek", String(weekTotal));
    setText("tmSmokeMonth", String(monthTotal));
    setText("tmSmokeYear", String(yearTotal));
    setText("tmSmokeFreeWeekValue", weekSmokeFree + "/7");
    setText("tmSmokeLowMonthValue", String(monthLow));
    setText("tmSmokeLoggingValue", weekRows.length + "/7");
    if (byId("tmSmokeFreeWeekBar")) byId("tmSmokeFreeWeekBar").style.width = clamp(weekSmokeFree / 7 * 100, 0, 100) + "%";
    if (byId("tmSmokeLowMonthBar")) byId("tmSmokeLowMonthBar").style.width = clamp(monthRows.length ? monthLow / monthRows.length * 100 : 0, 0, 100) + "%";
    if (byId("tmSmokeLoggingBar")) byId("tmSmokeLoggingBar").style.width = clamp(weekRows.length / 7 * 100, 0, 100) + "%";
  }

  function exportSmoke(asJson) {
    var range = byId("tmSmokeRange");
    var rows = filterByDays(smokeRows(), range ? range.value : "all");
    if (asJson) {
      download("smoking_record.json", JSON.stringify(rows, null, 2), "application/json");
      return;
    }
    var lines = [["date", "count"]].concat(rows.slice().reverse().map(function (row) {
      return [row.date, row.count];
    })).map(function (line) { return line.map(csvCell).join(","); });
    download("smoking_record.csv", lines.join("\n"), "text/csv");
  }

  function initSmoke() {
    var form = byId("tmSmokeForm");
    var dateInput = byId("tmSmokeDate");
    if (!form || !dateInput) return;
    dateInput.max = todayKey();
    if (!dateInput.value) dateInput.value = todayKey();
    populateSmokeForm();
    renderSmoke();
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var selectedDate = dateInput.value;
      var selectedCount = smokeCountInput();
      if (!DATA.date.fromKey(selectedDate) || selectedDate > todayKey()) {
        setStatus("tmSmokeStatus", "Choose a valid date up to today.", "error");
        return;
      }
      if (!selectedCount) {
        setStatus("tmSmokeStatus", "Select the recorded cigarette count.", "error");
        return;
      }
      var count = Number(selectedCount.value);
      if (!Number.isFinite(count) || count < 0 || count > 10) {
        setStatus("tmSmokeStatus", "Choose a count from 0 to 10.", "error");
        return;
      }
      var store = DATA.smoking.load();
      store[selectedDate] = count;
      DATA.smoking.save(store);
      setStatus("tmSmokeStatus", "Saved " + count + " for " + formatDate(selectedDate) + ".", "success");
      renderSmoke();
    });
    dateInput.addEventListener("change", function () {
      populateSmokeForm();
      var exists = hasOwn(DATA.smoking.load(), dateInput.value);
      setStatus("tmSmokeStatus", exists ? "Saved record loaded for editing." : "No saved record for this date yet.", "info");
    });
    if (byId("tmSmokeRange")) byId("tmSmokeRange").addEventListener("change", renderSmoke);
    if (byId("tmSmokeExportCsv")) byId("tmSmokeExportCsv").addEventListener("click", function () { exportSmoke(false); });
    if (byId("tmSmokeExportJson")) byId("tmSmokeExportJson").addEventListener("click", function () { exportSmoke(true); });
    if (byId("tmSmokeClear")) byId("tmSmokeClear").addEventListener("click", function () {
      if (!window.confirm("Clear saved smoking records from this browser? Built-in history will remain available.")) return;
      DATA.smoking.clear();
      setStatus("tmSmokeStatus", "Saved browser records cleared. Built-in history remains.", "warning");
      populateSmokeForm();
      renderAll();
    });
  }

  function fitnessMetrics(entry) {
    var clean = DATA.fitness.normalize(entry) || { cardioHours: 0, weightHours: 0, dietStatus: "uncontrolled", waterLiters: 0 };
    clean.totalHours = clean.cardioHours + clean.weightHours;
    return clean;
  }

  function fitnessRows() {
    return sortedDateRows(DATA.fitness.load(), function (date, entry) {
      return DATA.date.fromKey(date) ? { date: date, metrics: fitnessMetrics(entry) } : null;
    });
  }

  function populateFitnessForm() {
    var form = byId("tmFitnessForm");
    var dateInput = byId("tmFitnessDate");
    if (!form || !dateInput) return;
    var selected = DATA.date.fromKey(dateInput.value) && dateInput.value <= todayKey() ? dateInput.value : todayKey();
    dateInput.max = todayKey();
    dateInput.value = selected;
    byId("tmCardioHours").value = "";
    byId("tmWeightHours").value = "";
    byId("tmWaterLiters").value = "";
    var dietSelect = byId("tmDietStatus");
    if (dietSelect) dietSelect.value = "";
    all('input[name="tm_diet_status"], input[name="diet_status"]', form).forEach(function (radio) { radio.checked = false; });
    var saved = DATA.fitness.load()[selected];
    if (saved) {
      var metrics = fitnessMetrics(saved);
      byId("tmCardioHours").value = formatNumber(metrics.cardioHours, 2);
      byId("tmWeightHours").value = formatNumber(metrics.weightHours, 2);
      byId("tmWaterLiters").value = formatNumber(metrics.waterLiters, 2);
      if (dietSelect) dietSelect.value = metrics.dietStatus;
      var diet = document.querySelector('#tmFitnessForm input[name="tm_diet_status"][value="' + metrics.dietStatus + '"], #tmFitnessForm input[name="diet_status"][value="' + metrics.dietStatus + '"]');
      if (diet) diet.checked = true;
    }
    syncDatePicker(dateInput);
  }

  function renderFitness() {
    var body = byId("tmFitnessTableBody");
    if (!body) return;
    var range = byId("tmFitnessRange");
    var allRows = fitnessRows();
    var rows = filterByDays(allRows, range ? range.value : "30");
    var totalHours = rows.reduce(function (sum, row) { return sum + row.metrics.totalHours; }, 0);
    var water = rows.reduce(function (sum, row) { return sum + row.metrics.waterLiters; }, 0);
    var controlled = rows.filter(function (row) { return row.metrics.dietStatus === "controlled"; }).length;
    body.innerHTML = "";
    if (!rows.length) renderEmptyRow(body, 6, "No fitness logs in this range yet.");
    rows.forEach(function (item) {
      var row = document.createElement("tr");
      if (item.date === todayKey()) row.classList.add("is-today");
      makeCell(row, formatDate(item.date), "Date");
      makeCell(row, formatNumber(item.metrics.cardioHours, 2) + " hr", "Cardio");
      makeCell(row, formatNumber(item.metrics.weightHours, 2) + " hr", "Weights");
      makeCell(row, formatNumber(item.metrics.totalHours, 2) + " hr", "Total");
      makeCell(row, item.metrics.dietStatus, "Diet", "tm-status-text is-" + item.metrics.dietStatus);
      makeCell(row, formatNumber(item.metrics.waterLiters, 2) + " L", "Water");
      body.appendChild(row);
    });
    setText("tmFitnessSummary", rows.length
      ? plural(rows.length, "entry") + " · " + formatNumber(totalHours, 2) + " total hr · " + plural(controlled, "controlled-diet day") + " · " + formatNumber(rows.length ? water / rows.length : 0, 2) + " L avg water"
      : "No fitness logs in this range yet.");
    setText("tmFitnessRangeSummary", rows.length
      ? plural(rows.length, "entry") + " · " + formatNumber(totalHours, 2) + " total hr · " + plural(controlled, "controlled-diet day") + " · " + formatNumber(rows.length ? water / rows.length : 0, 2) + " L avg water"
      : "No fitness logs in this range yet.");

    var now = startOfDay(new Date());
    var weekStart = new Date(now);
    weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    var weekKey = DATA.date.toKey(weekStart);
    var keyNow = todayKey();
    var weekRows = allRows.filter(function (row) { return row.date >= weekKey && row.date <= keyNow; });
    var weekHours = weekRows.reduce(function (sum, row) { return sum + row.metrics.totalHours; }, 0);
    var weekCardio = weekRows.reduce(function (sum, row) { return sum + row.metrics.cardioHours; }, 0);
    var weekStrength = weekRows.reduce(function (sum, row) { return sum + row.metrics.weightHours; }, 0);
    var weekWater = weekRows.reduce(function (sum, row) { return sum + row.metrics.waterLiters; }, 0);
    var today = allRows.find(function (row) { return row.date === keyNow; });
    var cardioShare = weekHours ? weekCardio / weekHours * 100 : 0;
    var strengthShare = weekHours ? weekStrength / weekHours * 100 : 0;
    setText("tmFitnessTodayHours", today ? formatNumber(today.metrics.totalHours, 2) : "0");
    setText("tmFitnessWeekHours", formatNumber(weekHours, 2));
    setText("tmFitnessAvgWater", formatNumber(weekRows.length ? weekWater / weekRows.length : 0, 2));
    setText("tmFitnessStreak", plural(computeFitnessStreak(DATA.fitness.load()), "day"));
    setText("tmFitnessCardioValue", formatNumber(cardioShare, 0) + "%");
    setText("tmFitnessStrengthValue", formatNumber(strengthShare, 0) + "%");
    setText("tmFitnessLoggingValue", weekRows.length + "/7");
    if (byId("tmFitnessCardioBar")) byId("tmFitnessCardioBar").style.width = clamp(cardioShare, 0, 100) + "%";
    if (byId("tmFitnessStrengthBar")) byId("tmFitnessStrengthBar").style.width = clamp(strengthShare, 0, 100) + "%";
    if (byId("tmFitnessLoggingBar")) byId("tmFitnessLoggingBar").style.width = clamp(weekRows.length / 7 * 100, 0, 100) + "%";
  }

  function exportFitness(asJson) {
    var range = byId("tmFitnessRange");
    var rows = filterByDays(fitnessRows(), range ? range.value : "all");
    if (asJson) {
      download("intensity_fitness.json", JSON.stringify(rows, null, 2), "application/json");
      return;
    }
    var lines = [["date", "cardio_hours", "weight_training_hours", "total_hours", "diet_status", "water_liters"]]
      .concat(rows.slice().reverse().map(function (row) {
        return [row.date, row.metrics.cardioHours, row.metrics.weightHours, row.metrics.totalHours, row.metrics.dietStatus, row.metrics.waterLiters];
      })).map(function (line) { return line.map(csvCell).join(","); });
    download("intensity_fitness.csv", lines.join("\n"), "text/csv");
  }

  function initFitness() {
    var form = byId("tmFitnessForm");
    var dateInput = byId("tmFitnessDate");
    if (!form || !dateInput) return;
    dateInput.max = todayKey();
    if (!dateInput.value) dateInput.value = todayKey();
    populateFitnessForm();
    renderFitness();
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var date = dateInput.value;
      var cardio = Number(byId("tmCardioHours").value || 0);
      var weight = Number(byId("tmWeightHours").value || 0);
      var water = Number(byId("tmWaterLiters").value || 0);
      var dietInput = document.querySelector('#tmFitnessForm input[name="tm_diet_status"]:checked, #tmFitnessForm input[name="diet_status"]:checked');
      var diet = byId("tmDietStatus") ? byId("tmDietStatus").value : (dietInput ? dietInput.value : "");
      if (!DATA.date.fromKey(date) || date > todayKey()) {
        setStatus("tmFitnessStatus", "Choose a valid date up to today.", "error");
        return;
      }
      if (!diet) {
        setStatus("tmFitnessStatus", "Choose the recorded diet status.", "error");
        return;
      }
      if (![cardio, weight, water].every(function (value) { return Number.isFinite(value) && value >= 0; })) {
        setStatus("tmFitnessStatus", "Hours and water must be zero or positive numbers.", "error");
        return;
      }
      var store = DATA.fitness.load();
      store[date] = {
        cardioHours: cardio,
        weightHours: weight,
        dietStatus: diet,
        waterLiters: water,
        savedAt: new Date().toISOString()
      };
      DATA.fitness.save(store);
      setStatus("tmFitnessStatus", "Saved fitness record for " + formatDate(date) + ".", "success");
      renderFitness();
    });
    dateInput.addEventListener("change", function () {
      populateFitnessForm();
      var exists = hasOwn(DATA.fitness.load(), dateInput.value);
      setStatus("tmFitnessStatus", exists ? "Saved fitness record loaded for editing." : "No saved fitness record for this date yet.", "info");
    });
    if (byId("tmFitnessRange")) byId("tmFitnessRange").addEventListener("change", renderFitness);
    if (byId("tmFitnessExportCsv")) byId("tmFitnessExportCsv").addEventListener("click", function () { exportFitness(false); });
    if (byId("tmFitnessExportJson")) byId("tmFitnessExportJson").addEventListener("click", function () { exportFitness(true); });
    if (byId("tmFitnessClear")) byId("tmFitnessClear").addEventListener("click", function () {
      if (!window.confirm("Clear saved fitness records from this browser? Built-in history will remain available.")) return;
      DATA.fitness.clear();
      setStatus("tmFitnessStatus", "Saved browser records cleared. Built-in history remains.", "warning");
      populateFitnessForm();
      renderAll();
    });
  }

  function savingInput(code) {
    return byId("tmSaving" + code);
  }

  function savingTemplate() {
    var entries = {};
    DATA.saving.plan().categories.forEach(function (item) { entries[item.code] = item.amount; });
    return entries;
  }

  function fillSavingForm(record, useTemplate) {
    var monthInput = byId("tmSavingMonth");
    var noteInput = byId("tmSavingNote");
    if (!monthInput) return;
    var entries = record ? record.entries : (useTemplate ? savingTemplate() : { B1: 0, B2: 0, H: 0, PM: 0, S: 0 });
    DATA.saving.plan().categories.forEach(function (item) {
      var input = savingInput(item.code);
      if (input) input.value = Number(entries[item.code]) || 0;
    });
    if (noteInput) noteInput.value = record ? record.note || "" : "";
  }

  function renderSaving() {
    var list = byId("tmSavingHistoryList");
    var empty = byId("tmSavingHistoryEmpty");
    if (!list) return;
    var records = DATA.saving.load().slice().sort(function (a, b) { return b.month.localeCompare(a.month); });
    list.innerHTML = "";
    if (empty) empty.hidden = records.length > 0;
    records.forEach(function (record) {
      var stats = DATA.saving.stats(record.entries);
      var article = document.createElement("article");
      article.className = "tm-saving-record tahoe-surface";
      var header = document.createElement("div");
      header.className = "tm-saving-record__head";
      var titleWrap = document.createElement("div");
      var title = document.createElement("h4");
      title.textContent = formatMonth(record.month);
      var saved = document.createElement("p");
      saved.textContent = record.savedAt && !Number.isNaN(Date.parse(record.savedAt))
        ? "Saved " + new Date(record.savedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
        : "Month-End Record";
      titleWrap.appendChild(title);
      titleWrap.appendChild(saved);
      var total = document.createElement("strong");
      total.textContent = DATA.saving.formatCurrency(stats.total);
      header.appendChild(titleWrap);
      header.appendChild(total);
      article.appendChild(header);
      var chips = document.createElement("div");
      chips.className = "tm-saving-record__chips";
      ["Expenses " + DATA.saving.formatCurrency(stats.expenses), "Savings " + DATA.saving.formatCurrency(stats.savings), "Rate " + formatNumber(stats.savingsRate, 1) + "%"].forEach(function (text) {
        var chip = document.createElement("span");
        chip.textContent = text;
        chips.appendChild(chip);
      });
      article.appendChild(chips);
      var breakdown = document.createElement("div");
      breakdown.className = "tm-saving-record__breakdown";
      DATA.saving.plan().categories.forEach(function (category) {
        var line = document.createElement("span");
        line.textContent = category.code + " " + DATA.saving.formatCurrency(record.entries[category.code]);
        breakdown.appendChild(line);
      });
      article.appendChild(breakdown);
      if (record.note) {
        var note = document.createElement("p");
        note.className = "tm-saving-record__note";
        note.textContent = record.note;
        article.appendChild(note);
      }
      var actions = document.createElement("div");
      actions.className = "tm-saving-record__actions";
      var loadButton = document.createElement("button");
      loadButton.type = "button";
      loadButton.className = "tm-button tm-button--small";
      loadButton.textContent = "Load to Edit";
      loadButton.dataset.savingAction = "load";
      loadButton.dataset.savingMonth = record.month;
      var deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "tm-button tm-button--small tm-button--danger";
      deleteButton.textContent = "Delete";
      deleteButton.dataset.savingAction = "delete";
      deleteButton.dataset.savingMonth = record.month;
      actions.appendChild(loadButton);
      actions.appendChild(deleteButton);
      article.appendChild(actions);
      list.appendChild(article);
    });
    var latest = records[0] || null;
    var target = getSavingPlanTarget();
    var latestStats = latest ? DATA.saving.stats(latest.entries) : null;
    var actual = latestStats ? latestStats.savings : 0;
    var remaining = Math.max(0, target - actual);
    var percent = target ? clamp(actual / target * 100, 0, 100) : 0;
    setText("tmSavingLatestMonth", latest ? formatMonth(latest.month) : "—");
    setText("tmSavingActual", DATA.saving.formatCurrency(actual));
    setText("tmSavingPlan", DATA.saving.formatCurrency(target));
    setText("tmSavingRemaining", DATA.saving.formatCurrency(remaining));
    setText("tmSavingProgressValue", latest ? formatNumber(percent, 0) + "% of the Savings Allocation" : "No Saved Month");
    setText("tmSavingHistoryMeta", records.length
      ? plural(records.length, "saved month") + ". Latest record: " + formatMonth(records[0].month) + "."
      : "No month-end records saved yet.");
    if (byId("tmSavingProgressBar")) byId("tmSavingProgressBar").style.width = percent + "%";
    setText("tmSavingSummary", records.length
      ? plural(records.length, "saved month") + " · Latest: " + formatMonth(records[0].month)
      : "No month-end records saved yet.");
  }

  function initSavingMonthPicker(input) {
    var picker = input ? input.closest("[data-saving-month-picker]") : null;
    if (!picker) return { sync: function () {} };

    var trigger = picker.querySelector(".tm-month-trigger");
    var popover = picker.querySelector(".tm-month-popover");
    var value = picker.querySelector("[data-saving-month-value]");
    var yearLabel = picker.querySelector("[data-saving-month-year]");
    var grid = picker.querySelector("[data-saving-month-grid]");
    var previous = picker.querySelector("[data-saving-month-previous]");
    var next = picker.querySelector("[data-saving-month-next]");
    var current = picker.querySelector("[data-saving-month-current]");
    var closeButton = picker.querySelector("[data-saving-month-close]");
    var monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    var shortNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var currentYear = new Date().getFullYear();
    var viewYear = currentYear;

    function parts(key) {
      var match = /^(\d{4})-(\d{2})$/.exec(key || "");
      return match ? { year: Number(match[1]), month: Number(match[2]) } : null;
    }

    function monthKey(year, month) {
      return year + "-" + String(month).padStart(2, "0");
    }

    function sync() {
      var selected = parts(input.value);
      if (selected) viewYear = selected.year;
      value.textContent = selected ? formatMonth(input.value) : "Select a Month";
      trigger.setAttribute("aria-label", selected
        ? "Change Saving Record month, currently " + formatMonth(input.value)
        : "Choose Saving Record month");
      if (!popover.hidden) render();
    }

    function select(key) {
      input.value = key;
      sync();
      close(true);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function render() {
      var selected = parts(input.value);
      yearLabel.textContent = String(viewYear);
      grid.innerHTML = "";
      monthNames.forEach(function (name, index) {
        var number = index + 1;
        var key = monthKey(viewYear, number);
        var button = document.createElement("button");
        button.type = "button";
        button.className = "tm-month-option";
        button.textContent = shortNames[index];
        button.dataset.monthKey = key;
        button.setAttribute("role", "gridcell");
        button.setAttribute("aria-label", name + " " + viewYear);
        button.setAttribute("aria-selected", selected && selected.year === viewYear && selected.month === number ? "true" : "false");
        button.disabled = key > currentMonthKey();
        button.classList.toggle("is-selected", button.getAttribute("aria-selected") === "true");
        button.classList.toggle("is-current", key === currentMonthKey());
        button.addEventListener("click", function () { select(key); });
        grid.appendChild(button);
      });
      previous.disabled = viewYear <= 2000;
      next.disabled = viewYear >= currentYear;
    }

    function open() {
      if (!popover.hidden) return;
      var selected = parts(input.value);
      viewYear = selected ? selected.year : currentYear;
      render();
      popover.hidden = false;
      picker.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
      window.requestAnimationFrame(function () {
        var target = grid.querySelector(".is-selected:not(:disabled), .is-current:not(:disabled), .tm-month-option:not(:disabled)");
        if (target) target.focus();
      });
    }

    function close(restoreFocus) {
      if (popover.hidden) return;
      popover.hidden = true;
      picker.classList.remove("is-open");
      trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus) trigger.focus();
    }

    trigger.addEventListener("click", function () {
      if (popover.hidden) open();
      else close(false);
    });
    previous.addEventListener("click", function () {
      viewYear -= 1;
      render();
    });
    next.addEventListener("click", function () {
      if (viewYear < currentYear) {
        viewYear += 1;
        render();
      }
    });
    current.addEventListener("click", function () { select(currentMonthKey()); });
    closeButton.addEventListener("click", function () { close(true); });
    grid.addEventListener("keydown", function (event) {
      var options = all(".tm-month-option:not(:disabled)", grid);
      var index = options.indexOf(document.activeElement);
      if (index < 0) return;
      var nextIndex = index;
      if (event.key === "ArrowLeft") nextIndex = index - 1;
      if (event.key === "ArrowRight") nextIndex = index + 1;
      if (event.key === "ArrowUp") nextIndex = index - 3;
      if (event.key === "ArrowDown") nextIndex = index + 3;
      if (event.key === "Home") nextIndex = 0;
      if (event.key === "End") nextIndex = options.length - 1;
      if (nextIndex === index) return;
      event.preventDefault();
      options[clamp(nextIndex, 0, options.length - 1)].focus();
    });
    document.addEventListener("pointerdown", function (event) {
      if (!popover.hidden && !picker.contains(event.target)) close(false);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !popover.hidden) {
        event.preventDefault();
        close(true);
      }
    });
    sync();
    return { sync: sync, close: close };
  }

  function initSaving() {
    var form = byId("tmSavingForm");
    var month = byId("tmSavingMonth");
    var list = byId("tmSavingHistoryList");
    if (!form || !month || !list) return;
    month.max = currentMonthKey();
    if (!month.value) month.value = currentMonthKey();
    var monthPicker = initSavingMonthPicker(month);
    monthPicker.sync();
    var initial = getCurrentSavingRecord(DATA.saving.load());
    fillSavingForm(initial, !initial);
    renderSaving();
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!/^\d{4}-\d{2}$/.test(month.value) || month.value > currentMonthKey()) {
        setStatus("tmSavingStatus", "Choose a valid month up to the current month.", "error");
        return;
      }
      var entries = {};
      var valid = DATA.saving.plan().categories.every(function (category) {
        var input = savingInput(category.code);
        var amount = input ? Number(input.value) : NaN;
        if (!Number.isFinite(amount) || amount < 0) return false;
        entries[category.code] = amount;
        return true;
      });
      if (!valid) {
        setStatus("tmSavingStatus", "Enter a non-negative amount for every category.", "error");
        return;
      }
      var records = DATA.saving.load();
      var record = {
        month: month.value,
        note: byId("tmSavingNote") ? byId("tmSavingNote").value.trim() : "",
        savedAt: new Date().toISOString(),
        entries: entries
      };
      var index = records.findIndex(function (item) { return item.month === record.month; });
      if (index >= 0) records[index] = record;
      else records.push(record);
      DATA.saving.save(records);
      setStatus("tmSavingStatus", formatMonth(record.month) + " saved. You can load it again to edit.", "success");
      renderSaving();
    });
    month.addEventListener("change", function () {
      monthPicker.sync();
      var record = DATA.saving.load().find(function (item) { return item.month === month.value; });
      fillSavingForm(record, !record);
      setStatus("tmSavingStatus", record ? "Saved month loaded for editing." : "New month loaded with the existing allocation template.", "info");
    });
    if (byId("tmSavingReset")) byId("tmSavingReset").addEventListener("click", function () {
      fillSavingForm(null, true);
      setStatus("tmSavingStatus", "Form reset to the existing allocation template.", "info");
    });
    list.addEventListener("click", function (event) {
      var button = event.target.closest("[data-saving-action]");
      if (!button) return;
      var records = DATA.saving.load();
      var record = records.find(function (item) { return item.month === button.dataset.savingMonth; });
      if (!record) return;
      if (button.dataset.savingAction === "load") {
        month.value = record.month;
        monthPicker.sync();
        fillSavingForm(record, false);
        form.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "center" });
        setStatus("tmSavingStatus", formatMonth(record.month) + " loaded for editing.", "success");
        return;
      }
      if (button.dataset.savingAction === "delete") {
        if (!window.confirm("Delete the saved record for " + formatMonth(record.month) + "?")) return;
        DATA.saving.save(records.filter(function (item) { return item.month !== record.month; }));
        if (month.value === record.month) fillSavingForm(null, true);
        setStatus("tmSavingStatus", formatMonth(record.month) + " deleted.", "warning");
        renderAll();
      }
    });
  }

  function renderAll() {
    var model = getRaceModel();
    renderOverview(model);
    renderSmoke();
    renderFitness();
    renderSaving();
  }

  function init() {
    root = document.querySelector(".trackmanu-page");
    if (!root || root.dataset.trackmanuReady === "true") return;
    root.dataset.trackmanuReady = "true";
    initTrackBackgroundVideo();
    if (!DATA) {
      root.classList.add("tm-data-unavailable");
      setStatus("tmOverviewStatus", "Tracker data is unavailable.", "error");
      return;
    }
    initSmoke();
    initFitness();
    initSaving();
    var model = getRaceModel();
    renderOverview(model);

    window.addEventListener("trackmanu:datachange", function (event) {
      if (event.detail && event.detail.action === "draft") return;
      window.setTimeout(renderAll, 0);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})(window, document);
