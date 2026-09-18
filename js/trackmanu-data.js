(function (window) {
  "use strict";

  if (window.TrackManuData) return;

  var KEYS = Object.freeze({
    ratings: "dailyWorkRatings.v1",
    ratingsDraft: "dailyWorkRatings.draft.v1",
    smoking: "smokingRecord.v1",
    fitness: "intensityFitness.v1",
    saving: "identity-month-end-records-v1"
  });

  var RATING_RANGES = [
    { start: [2026, 1, 1], end: [2026, 1, 15], value: { consistency: 2, discipline: 2, determination: 2, interest: 2 } },
    { start: [2026, 1, 16], end: [2026, 1, 31], value: { consistency: 3, discipline: 3, determination: 3, interest: 4 } },
    { start: [2026, 2, 1], end: [2026, 2, 15], value: { consistency: 4, discipline: 4, determination: 4, interest: 4 } },
    { start: [2026, 2, 16], end: [2026, 2, 28], value: { consistency: 2, discipline: 3, determination: 5, interest: 4 } },
    { start: [2026, 3, 1], end: [2026, 3, 22], value: { consistency: 2, discipline: 3, determination: 2, interest: 3 } },
    { start: [2026, 3, 23], end: [2026, 8, 30], value: { consistency: 3, discipline: 3, determination: 3, interest: 3 } },
    { start: [2026, 8, 31], end: [2026, 9, 18], value: { consistency: 2, discipline: 2, determination: 2, interest: 2 } }
  ];

  var SMOKING_RANGES = [
    { start: [2026, 1, 1], end: [2026, 1, 15], value: 8 },
    { start: [2026, 1, 16], end: [2026, 1, 31], value: 6 },
    { start: [2026, 2, 1], end: [2026, 2, 15], value: 4 },
    { start: [2026, 2, 16], end: [2026, 2, 28], value: 10 },
    { start: [2026, 3, 1], end: [2026, 3, 22], value: 6 },
    { start: [2026, 3, 23], end: [2026, 8, 30], value: 6 },
    { start: [2026, 8, 31], end: [2026, 9, 18], value: 8 }
  ];

  var FITNESS_RANGES = [
    {
      start: [2026, 1, 1],
      end: [2026, 3, 22],
      value: { cardioHours: 0, weightHours: 1, dietStatus: "uncontrolled", waterLiters: 2 }
    },
    {
      start: [2026, 3, 23],
      end: [2026, 8, 30],
      value: { cardioHours: 0, weightHours: 1, dietStatus: "uncontrolled", waterLiters: 1.5 }
    },
    {
      start: [2026, 8, 31],
      end: [2026, 9, 18],
      value: { cardioHours: 0, weightHours: 1, dietStatus: "uncontrolled", waterLiters: 2 }
    }
  ];

  var SAVING_PLAN = Object.freeze({
    label: "Current Monthly Allocation",
    categories: Object.freeze([
      Object.freeze({ code: "B1", title: "Bill-1", amount: 6000, kind: "expense" }),
      Object.freeze({ code: "B2", title: "Bill-2", amount: 4000, kind: "expense" }),
      Object.freeze({ code: "H", title: "Home", amount: 10000, kind: "expense" }),
      Object.freeze({ code: "PM", title: "Pocket Money", amount: 6000, kind: "expense" }),
      Object.freeze({ code: "S", title: "Savings", amount: 34832, kind: "savings" })
    ])
  });

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function toDateKey(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
  }

  function fromDateKey(key) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
    if (!match) return null;
    var date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return toDateKey(date) === key ? date : null;
  }

  function currentMonthKey(date) {
    var value = date instanceof Date ? date : new Date();
    return value.getFullYear() + "-" + pad2(value.getMonth() + 1);
  }

  function safeParse(raw, fallback) {
    try {
      var parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (error) {
      return fallback;
    }
  }

  function readKey(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw === null ? fallback : safeParse(raw, fallback);
    } catch (error) {
      return fallback;
    }
  }

  function emit(source, action) {
    window.dispatchEvent(new CustomEvent("trackmanu:datachange", {
      detail: { source: source, action: action || "update" }
    }));
  }

  function writeKey(key, value, source, action) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      emit(source, action || "save");
      return true;
    } catch (error) {
      return false;
    }
  }

  function removeKey(key, source) {
    try {
      window.localStorage.removeItem(key);
      emit(source, "clear");
      return true;
    } catch (error) {
      return false;
    }
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function buildSeedMap(ranges) {
    var result = {};
    ranges.forEach(function (range) {
      var cursor = new Date(range.start[0], range.start[1] - 1, range.start[2]);
      var end = new Date(range.end[0], range.end[1] - 1, range.end[2]);
      while (cursor.getTime() <= end.getTime()) {
        result[toDateKey(cursor)] = typeof range.value === "object" ? clone(range.value) : range.value;
        cursor.setDate(cursor.getDate() + 1);
      }
    });
    return result;
  }

  var RATING_SEEDS = buildSeedMap(RATING_RANGES);
  var SMOKING_SEEDS = buildSeedMap(SMOKING_RANGES);
  var FITNESS_SEEDS = buildSeedMap(FITNESS_RANGES);

  function sanitizeRatingEntry(entry) {
    if (!entry || typeof entry !== "object") return null;
    var clean = {};
    var keys = ["consistency", "discipline", "determination", "interest"];
    for (var index = 0; index < keys.length; index += 1) {
      var rating = Math.round(Number(entry[keys[index]]));
      if (!Number.isFinite(rating) || rating < 1 || rating > 5) return null;
      clean[keys[index]] = rating;
    }
    if (typeof entry.savedAt === "string") clean.savedAt = entry.savedAt;
    return clean;
  }

  function loadRatings() {
    var raw = readKey(KEYS.ratings, {});
    var storedEntries = raw && typeof raw === "object" && raw.entries && typeof raw.entries === "object" ? raw.entries : {};
    var entries = Object.assign({}, clone(RATING_SEEDS));
    Object.keys(storedEntries).forEach(function (key) {
      if (!fromDateKey(key)) return;
      var entry = sanitizeRatingEntry(storedEntries[key]);
      if (entry) entries[key] = entry;
    });
    return { entries: entries };
  }

  function saveRatings(store) {
    var source = store && store.entries && typeof store.entries === "object" ? store.entries : {};
    var entries = {};
    Object.keys(source).forEach(function (key) {
      if (!fromDateKey(key)) return;
      var entry = sanitizeRatingEntry(source[key]);
      if (entry) entries[key] = entry;
    });
    return writeKey(KEYS.ratings, { entries: entries }, "my-day", "save");
  }

  function loadRatingsDraft() {
    var draft = readKey(KEYS.ratingsDraft, null);
    return draft && typeof draft === "object" ? draft : null;
  }

  function saveRatingsDraft(draft) {
    return writeKey(KEYS.ratingsDraft, draft || {}, "my-day", "draft");
  }

  function clearRatingsDraft() {
    try { window.localStorage.removeItem(KEYS.ratingsDraft); } catch (error) {}
  }

  function clearRatings() {
    try { window.localStorage.removeItem(KEYS.ratingsDraft); } catch (error) {}
    return removeKey(KEYS.ratings, "my-day");
  }

  function sanitizeSmoking(store) {
    var result = {};
    if (!store || typeof store !== "object" || Array.isArray(store)) return result;
    Object.keys(store).forEach(function (key) {
      var count = Number(store[key]);
      if (fromDateKey(key) && Number.isFinite(count) && count >= 0) result[key] = count;
    });
    return result;
  }

  function loadSmoking() {
    return Object.assign({}, clone(SMOKING_SEEDS), sanitizeSmoking(readKey(KEYS.smoking, {})));
  }

  function saveSmoking(store) {
    return writeKey(KEYS.smoking, sanitizeSmoking(store), "smoking", "save");
  }

  function sanitizeFitnessEntry(entry) {
    if (!entry || typeof entry !== "object") return null;
    var cardio = Number(entry.cardioHours);
    var weight = Number(entry.weightHours);
    var water = Number(entry.waterLiters);
    if (!Number.isFinite(cardio) || cardio < 0 || !Number.isFinite(weight) || weight < 0 || !Number.isFinite(water) || water < 0) return null;
    var clean = {
      cardioHours: cardio,
      weightHours: weight,
      dietStatus: entry.dietStatus === "controlled" ? "controlled" : "uncontrolled",
      waterLiters: water
    };
    if (typeof entry.savedAt === "string") clean.savedAt = entry.savedAt;
    return clean;
  }

  function loadFitness() {
    var stored = readKey(KEYS.fitness, {});
    var entries = Object.assign({}, clone(FITNESS_SEEDS));
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      Object.keys(stored).forEach(function (key) {
        if (!fromDateKey(key)) return;
        var clean = sanitizeFitnessEntry(stored[key]);
        if (clean) entries[key] = clean;
      });
    }
    return entries;
  }

  function saveFitness(store) {
    var cleanStore = {};
    if (store && typeof store === "object" && !Array.isArray(store)) {
      Object.keys(store).forEach(function (key) {
        if (!fromDateKey(key)) return;
        var clean = sanitizeFitnessEntry(store[key]);
        if (clean) cleanStore[key] = clean;
      });
    }
    return writeKey(KEYS.fitness, cleanStore, "fitness", "save");
  }

  function getSavingPlan() {
    return clone(SAVING_PLAN);
  }

  function savingCategories() {
    return SAVING_PLAN.categories;
  }

  function sanitizeSavingRecords(records) {
    if (!Array.isArray(records)) return [];
    return records.filter(function (record) {
      return record && /^\d{4}-\d{2}$/.test(record.month || "") && record.entries && typeof record.entries === "object";
    }).map(function (record) {
      var entries = {};
      savingCategories().forEach(function (category) {
        var amount = Number(record.entries[category.code]);
        entries[category.code] = Number.isFinite(amount) && amount >= 0 ? amount : 0;
      });
      return {
        month: record.month,
        note: typeof record.note === "string" ? record.note : "",
        savedAt: typeof record.savedAt === "string" && !Number.isNaN(Date.parse(record.savedAt))
          ? record.savedAt
          : new Date().toISOString(),
        entries: entries
      };
    });
  }

  function loadSaving() {
    return sanitizeSavingRecords(readKey(KEYS.saving, []));
  }

  function saveSaving(records) {
    return writeKey(KEYS.saving, sanitizeSavingRecords(records), "saving", "save");
  }

  function clearSmoking() { return removeKey(KEYS.smoking, "smoking"); }
  function clearFitness() { return removeKey(KEYS.fitness, "fitness"); }

  function calculateSavingStats(entries) {
    var expenses = 0;
    var savings = 0;
    savingCategories().forEach(function (category) {
      var amount = Number(entries && entries[category.code]) || 0;
      if (category.kind === "savings") savings += amount;
      else expenses += amount;
    });
    var total = expenses + savings;
    return {
      expenses: expenses,
      savings: savings,
      total: total,
      savingsRate: total ? (savings / total) * 100 : 0,
      savingsEdge: savings - expenses
    };
  }

  function formatCurrency(value) {
    return "Rs. " + (Number(value) || 0).toLocaleString("en-IN");
  }

  function mean(values) {
    var valid = values.map(Number).filter(Number.isFinite);
    return valid.length ? valid.reduce(function (sum, value) { return sum + value; }, 0) / valid.length : null;
  }

  var api = {
    version: "1.0.0",
    keys: KEYS,
    date: {
      toKey: toDateKey,
      fromKey: fromDateKey,
      currentMonthKey: currentMonthKey
    },
    ratings: {
      load: loadRatings,
      save: saveRatings,
      clear: clearRatings,
      loadDraft: loadRatingsDraft,
      saveDraft: saveRatingsDraft,
      clearDraft: clearRatingsDraft,
      average: function (entry) {
        var clean = sanitizeRatingEntry(entry);
        return clean ? mean([clean.consistency, clean.discipline, clean.determination, clean.interest]) : null;
      }
    },
    smoking: { load: loadSmoking, save: saveSmoking, clear: clearSmoking },
    fitness: { load: loadFitness, save: saveFitness, clear: clearFitness, normalize: sanitizeFitnessEntry },
    saving: {
      load: loadSaving,
      save: saveSaving,
      plan: getSavingPlan,
      stats: calculateSavingStats,
      formatCurrency: formatCurrency
    },
    notify: emit
  };

  window.addEventListener("storage", function (event) {
    var source = Object.keys(KEYS).find(function (name) { return KEYS[name] === event.key; });
    if (source) emit(source === "ratings" || source === "ratingsDraft" ? "my-day" : source, "external");
  });

  Object.defineProperty(window, "TrackManuData", {
    value: api,
    configurable: false,
    enumerable: true,
    writable: false
  });
})(window);
