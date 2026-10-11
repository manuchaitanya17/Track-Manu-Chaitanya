(function(){
  var STORAGE_KEY = "site-tasks-v1";
  var NOTIFIED_KEY = "site-task-notified-v1";
  var DAY_TYPE_KEY = "site-day-types-v1";
  var START_HOUR = 0;
  var END_HOUR = 24;
  var HOUR_HEIGHT = 92;
  var REMINDER_GRACE_MS = 10 * 60 * 1000;
  var CHECK_INTERVAL_MS = 30 * 1000;
  var DEFAULT_CUSTOM_REPEAT_INTERVAL = 2;
  var DEFAULT_CUSTOM_REPEAT_UNIT = "days";
  var UPCOMING_OCCURRENCE_LIMIT = 8;
  var UPCOMING_OCCURRENCE_HORIZON_DAYS = 180;
  var CELESTIAL_SCHEDULE_START = 5 * 60;
  var CELESTIAL_SCHEDULE_END = 21 * 60;
  var CELESTIAL_TIMEZONE = (Intl.DateTimeFormat().resolvedOptions().timeZone || "local");
  var CELESTIAL_TIME_RANGES = Object.freeze([
    Object.freeze({ name: "dawn", start: 5 * 60, end: 8 * 60, label: "Dawn" }),
    Object.freeze({ name: "morning", start: 8 * 60, end: 12 * 60, label: "Morning ascent" }),
    Object.freeze({ name: "afternoon", start: 12 * 60, end: 16 * 60, label: "High sun" }),
    Object.freeze({ name: "sunset", start: 16 * 60, end: 19 * 60, label: "Sunset descent" })
  ]);

  var LANE_META = {
    "crw-ii": {
      label: "CRW-II",
      typeLabel: "Billing Type",
      defaultType: "billable",
      types: ["billable", "non-billable"]
    },
    "l1-capstone": {
      label: "L1 Capstone",
      typeLabel: "Focus Area",
      defaultType: "course-revision",
      types: ["course-revision", "opportunities-applications", "interviews-hustle"]
    }
  };

  var TASK_TYPE_META = {
    "billable": {
      label: "Billable",
      lane: "crw-ii",
      className: "tasks-task-billable"
    },
    "non-billable": {
      label: "Non Billable",
      lane: "crw-ii",
      className: "tasks-task-non-billable"
    },
    "course-revision": {
      label: "Course Revision",
      lane: "l1-capstone",
      className: "tasks-task-course-revision"
    },
    "opportunities-applications": {
      label: "Opportunities and Applications",
      lane: "l1-capstone",
      className: "tasks-task-opportunities"
    },
    "interviews-hustle": {
      label: "Interviews Hustle",
      lane: "l1-capstone",
      className: "tasks-task-interviews"
    }
  };

  var LEGACY_CATEGORY_MAP = {
    work: { lane: "crw-ii", taskType: "billable" },
    personal: { lane: "crw-ii", taskType: "non-billable" },
    health: { lane: "crw-ii", taskType: "non-billable" },
    deep: { lane: "l1-capstone", taskType: "course-revision" },
    admin: { lane: "l1-capstone", taskType: "course-revision" }
  };

  var LEGACY_LANE_MAP = {
    "l2-capstone": "l1-capstone"
  };

  var DAY_TYPE_META = {
    easy: {
      label: "Easy",
      message: "Today is an easy day. Move with calm confidence and build clean momentum."
    },
    normal: {
      label: "Normal",
      message: "Today is a normal day. Stay balanced, stay focused, and keep your rhythm."
    },
    tough: {
      label: "Tough",
      message: "Today is a tough day, you need to be consistent throughout!"
    }
  };

  var REPEAT_META = {
    none: {
      title: "One-Time Task",
      hint: "Runs once on the selected date."
    },
    weekdays: {
      title: "Weekday Repetition"
    },
    monthly: {
      title: "Monthly Repetition"
    },
    custom: {
      title: "Custom Repetition"
    }
  };

  var DAY_NAME_FORMATTER = new Intl.DateTimeFormat("en-US", { weekday: "short" });
  var FULL_DAY_FORMATTER = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  var MONTH_FORMATTER = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
  var WEEK_RANGE_FORMATTER = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
  var FORM_DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  var TIME_FORMATTER = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

  var state = {
    tasks: [],
    dayTypes: {},
    view: "week",
    anchorDate: stripTime(new Date()),
    selectedDate: stripTime(new Date()),
    editingTaskId: null,
    query: "",
    reminderTicker: null,
    timePicker: {
      isOpen: false,
      field: null,
      mode: "hour",
      hour: 9,
      minute: 0,
      period: "AM",
      returnFocus: null
    },
    datePicker: {
      isOpen: false,
      monthAnchor: stripTime(new Date()),
      returnFocus: null
    },
    timelineScrollInitialized: false,
    forgeHighlightTimer: null,
    completionFeedbackTimer: null,
    celestialPointerFrame: null,
    celestialPointerTarget: null,
    celestialPointerEvent: null,
    celestialCardObserver: null
  };

  var refs = {};

  function stripTime(date){
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  }

  function startOfWeek(date){
    var current = stripTime(date);
    var offset = (current.getDay() + 6) % 7;
    current.setDate(current.getDate() - offset);
    return current;
  }

  function addDays(date, amount){
    var next = new Date(date);
    next.setDate(next.getDate() + amount);
    return next;
  }

  function diffInDays(startDate, endDate){
    var start = stripTime(startDate);
    var end = stripTime(endDate);
    return Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
  }

  function sameDay(a, b){
    return a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
  }

  function dateKey(date){
    var month = String(date.getMonth() + 1).padStart(2, "0");
    var day = String(date.getDate()).padStart(2, "0");
    return date.getFullYear() + "-" + month + "-" + day;
  }

  function parseDateKey(value){
    var parts = String(value || "").split("-").map(Number);
    if(parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]){
      return null;
    }
    return new Date(parts[0], parts[1] - 1, parts[2], 12);
  }

  function normalizeRepeat(value){
    return REPEAT_META[value] ? value : "none";
  }

  function getTaskRecurrence(task){
    // Keep saved schedules equivalent when retired choices are edited.
    if(task.repeat === "daily" || task.repeat === "weekly"){
      return {
        repeat: "custom",
        interval: 1,
        unit: task.repeat === "daily" ? "days" : "weeks"
      };
    }
    return {
      repeat: normalizeRepeat(task.repeat),
      interval: normalizeRepeatInterval(task.repeatInterval),
      unit: normalizeRepeatUnit(task.repeatUnit)
    };
  }

  function isValidRepeatInterval(value){
    var interval = Number(value);
    return String(value).trim() !== "" && isFinite(interval) &&
      interval >= 1 && interval <= 30 && Math.floor(interval) === interval;
  }

  function getLegacyTaskClassification(value){
    return LEGACY_CATEGORY_MAP[value] || LEGACY_CATEGORY_MAP.work;
  }

  function normalizeLane(value, legacyCategory){
    value = LEGACY_LANE_MAP[value] || value;
    if(LANE_META[value]){
      return value;
    }
    if(TASK_TYPE_META[value]){
      return TASK_TYPE_META[value].lane;
    }
    if(TASK_TYPE_META[legacyCategory]){
      return TASK_TYPE_META[legacyCategory].lane;
    }
    return getLegacyTaskClassification(legacyCategory || value).lane;
  }

  function normalizeTaskType(value, lane, legacyCategory){
    var normalizedLane = normalizeLane(lane, legacyCategory || value);
    var legacyClassification;

    if(TASK_TYPE_META[value] && TASK_TYPE_META[value].lane === normalizedLane){
      return value;
    }
    if(TASK_TYPE_META[legacyCategory] && TASK_TYPE_META[legacyCategory].lane === normalizedLane){
      return legacyCategory;
    }

    legacyClassification = getLegacyTaskClassification(legacyCategory || value);
    if(legacyClassification.lane === normalizedLane){
      return legacyClassification.taskType;
    }
    return LANE_META[normalizedLane].defaultType;
  }

  function normalizeRepeatInterval(value){
    var interval = Number(value);
    if(!isFinite(interval)){
      return DEFAULT_CUSTOM_REPEAT_INTERVAL;
    }
    interval = Math.round(interval);
    if(interval < 1){
      return 1;
    }
    if(interval > 30){
      return 30;
    }
    return interval;
  }

  function normalizeRepeatUnit(value){
    return value === "weeks" || value === "months" ? value : "days";
  }

  function getPluralizedUnit(interval, unit){
    if(unit === "weeks"){
      return interval === 1 ? "week" : "weeks";
    }
    if(unit === "months"){
      return interval === 1 ? "month" : "months";
    }
    return interval === 1 ? "day" : "days";
  }

  function getMonthlyOccurrenceDate(startDate, monthOffset){
    var targetYear = startDate.getFullYear() + Math.floor((startDate.getMonth() + monthOffset) / 12);
    var targetMonth = (startDate.getMonth() + monthOffset) % 12;
    var daysInMonth = new Date(targetYear, targetMonth + 1, 0, 12).getDate();
    var targetDay = Math.min(startDate.getDate(), daysInMonth);
    return new Date(targetYear, targetMonth, targetDay, 12);
  }

  function occursMonthlyOnDate(startDate, targetDate, monthInterval){
    var monthDiff = (targetDate.getFullYear() - startDate.getFullYear()) * 12 + (targetDate.getMonth() - startDate.getMonth());
    if(monthDiff < 0 || monthDiff % monthInterval !== 0){
      return false;
    }
    return sameDay(getMonthlyOccurrenceDate(startDate, monthDiff), targetDate);
  }

  function formatDateInput(date){
    return dateKey(stripTime(date));
  }

  function formatDateDisplay(date){
    return FORM_DATE_FORMATTER.format(stripTime(date));
  }

  function getRepeatCopy(repeat, selectedDate, interval, unit){
    var normalizedRepeat = normalizeRepeat(repeat);
    var targetDate = stripTime(selectedDate || new Date());
    var meta = REPEAT_META[normalizedRepeat] || REPEAT_META.none;

    if(normalizedRepeat === "weekdays"){
      return {
        title: meta.title,
        hint: "Repeats Monday to Friday from " + formatDateDisplay(targetDate) + ". Weekends are skipped."
      };
    }

    if(normalizedRepeat === "monthly"){
      return {
        title: meta.title,
        hint: "Repeats every month on day " + targetDate.getDate() +
          (targetDate.getDate() > 28 ? ", or the last day of shorter months." : ".")
      };
    }

    if(normalizedRepeat === "custom"){
      return {
        title: meta.title,
        hint: "Repeats every " + interval + " " + getPluralizedUnit(interval, unit) + " from " + formatDateDisplay(targetDate) + "." +
          (unit === "months" && targetDate.getDate() > 28 ? " Shorter months use their last day." : "")
      };
    }

    return {
      title: meta.title,
      hint: meta.hint
    };
  }

  function startOfMonthGrid(date){
    var first = new Date(date.getFullYear(), date.getMonth(), 1, 12);
    first.setDate(first.getDate() - first.getDay());
    return first;
  }

  function roundToNextHalfHour(date){
    var next = new Date(date.getTime());
    next.setSeconds(0, 0);
    var minutes = next.getMinutes();
    var rounded = minutes < 30 ? 30 : 60;
    if(rounded === 60){
      next.setHours(next.getHours() + 1, 0, 0, 0);
    } else {
      next.setMinutes(30, 0, 0);
    }
    if(next.getHours() < START_HOUR){
      next.setHours(START_HOUR, 0, 0, 0);
    }
    if(next.getHours() >= END_HOUR){
      next.setHours(END_HOUR - 2, 0, 0, 0);
    }
    return next;
  }

  function formatTimeInput(date){
    var hours = padNumber(date.getHours());
    var minutes = padNumber(date.getMinutes());
    return hours + ":" + minutes;
  }

  function padNumber(value){
    return String(value).padStart(2, "0");
  }

  function parseTimeValue(timeString){
    var parts = String(timeString || "").split(":").map(Number);
    if(parts.length !== 2 || isNaN(parts[0]) || isNaN(parts[1])){
      return null;
    }

    var hour24 = parts[0];
    var minute = parts[1];
    var period = hour24 >= 12 ? "PM" : "AM";
    var hour12 = hour24 % 12 || 12;

    return {
      hour24: hour24,
      hour12: hour12,
      minute: minute,
      period: period
    };
  }

  function buildTimeValue(hour12, minute, period){
    var hour24 = hour12 % 12;
    if(period === "PM"){
      hour24 += 12;
    }
    return padNumber(hour24) + ":" + padNumber(minute);
  }

  function formatTimeDisplay(timeString){
    var parsed = parseTimeValue(timeString);
    if(!parsed){
      return "--:--";
    }
    return padNumber(parsed.hour12) + ":" + padNumber(parsed.minute) + " " + parsed.period;
  }

  function combineDateTime(dateString, timeString){
    var date = parseDateKey(dateString);
    if(!date){
      return null;
    }

    var parts = String(timeString || "").split(":").map(Number);
    if(parts.length !== 2 || isNaN(parts[0]) || isNaN(parts[1])){
      return null;
    }

    date.setHours(parts[0], parts[1], 0, 0);
    return date;
  }

  function minutesFromTime(timeString){
    var parts = String(timeString || "").split(":").map(Number);
    if(parts.length !== 2 || isNaN(parts[0]) || isNaN(parts[1])){
      return null;
    }
    return parts[0] * 60 + parts[1];
  }

  function parseCelestialTime(timeString){
    var match = /^(\d{2}):(\d{2})$/.exec(String(timeString || "").trim());
    var hour;
    var minute;

    if(!match){
      return null;
    }

    hour = Number(match[1]);
    minute = Number(match[2]);
    if(hour < 0 || hour > 23 || minute < 0 || minute > 59){
      return null;
    }

    return (hour * 60) + minute;
  }

  function getCelestialTheme(startTime, timezone, options){
    var settings = typeof options === "boolean" ? { allDay: options } : (options || {});
    var resolvedTimezone = timezone || CELESTIAL_TIMEZONE;
    var minutes;
    var range;
    var progress;
    var nightMinutes;
    var x;
    var y;

    if(settings.allDay){
      return {
        name: "cycle",
        label: "Full-day sky",
        body: "cycle",
        minutes: null,
        progress: 0.5,
        x: 50,
        y: 20,
        timezone: resolvedTimezone
      };
    }

    minutes = parseCelestialTime(startTime);
    if(minutes === null){
      return {
        name: "neutral",
        label: "Unscheduled sky",
        body: "orb",
        minutes: null,
        progress: 0.5,
        x: 50,
        y: 34,
        timezone: resolvedTimezone
      };
    }

    range = CELESTIAL_TIME_RANGES.find(function(candidate){
      return minutes >= candidate.start && minutes < candidate.end;
    });

    if(minutes >= CELESTIAL_SCHEDULE_START && minutes <= CELESTIAL_SCHEDULE_END){
      progress = Math.min(Math.max((minutes - CELESTIAL_SCHEDULE_START) / (CELESTIAL_SCHEDULE_END - CELESTIAL_SCHEDULE_START), 0), 1);
      x = 9 + (82 * progress);
      y = 78 - (60 * Math.sin(Math.PI * progress));
      return {
        name: range ? range.name : "night",
        label: range ? range.label : "Evening moon",
        body: range ? "sun" : "moon",
        minutes: minutes,
        progress: progress,
        x: Number(x.toFixed(3)),
        y: Number(y.toFixed(3)),
        timezone: resolvedTimezone
      };
    }

    nightMinutes = minutes > CELESTIAL_SCHEDULE_END ? minutes - CELESTIAL_SCHEDULE_END : minutes + ((24 * 60) - CELESTIAL_SCHEDULE_END);
    progress = Math.min(Math.max(nightMinutes / (((24 * 60) - CELESTIAL_SCHEDULE_END) + CELESTIAL_SCHEDULE_START), 0), 1);
    x = 9 + (82 * progress);
    y = 78 - (60 * Math.sin(Math.PI * progress));
    return {
      name: "night",
      label: minutes < 5 * 60 ? "Pre-dawn moon" : "Night sky",
      body: "moon",
      minutes: minutes,
      progress: progress,
      x: Number(x.toFixed(3)),
      y: Number(y.toFixed(3)),
      timezone: resolvedTimezone
    };
  }

  function getCurrentCelestialScene(currentDate){
    var now = currentDate instanceof Date && !isNaN(currentDate.getTime()) ? currentDate : new Date();
    var time = formatTimeInput(now);
    var theme = getCelestialTheme(time, CELESTIAL_TIMEZONE);

    return {
      time: time,
      theme: theme,
      x: Number((12 + (76 * theme.progress)).toFixed(3)),
      y: Number((58 - (39 * Math.sin(Math.PI * theme.progress))).toFixed(3)),
      timezone: CELESTIAL_TIMEZONE
    };
  }

  function getCelestialMarkerSize(taskCount){
    var count = Math.max(0, Number(taskCount) || 0);

    if(!count){
      return 116;
    }

    /* Three tasks resolve to 92px: exactly twice the original 46px mark. */
    return Math.max(46, Math.min(116, 128 - (count * 12)));
  }

  function getCelestialArcHeight(taskCount){
    var count = Math.max(0, Number(taskCount) || 0);

    if(count <= 3){
      return 460;
    }
    if(count <= 6){
      return 420;
    }
    if(count <= 9){
      return 390;
    }
    return 360;
  }

  window.TasksCelestial = Object.freeze({
    timezone: CELESTIAL_TIMEZONE,
    scheduleStart: CELESTIAL_SCHEDULE_START,
    scheduleEnd: CELESTIAL_SCHEDULE_END,
    ranges: CELESTIAL_TIME_RANGES,
    parseTime: parseCelestialTime,
    getCelestialTheme: getCelestialTheme,
    getCurrentScene: getCurrentCelestialScene,
    getMarkerSize: getCelestialMarkerSize,
    getArcHeight: getCelestialArcHeight
  });

  function getTaskStart(task){
    if(task.allDay){
      return combineDateTime(task.date, "06:00");
    }
    return combineDateTime(task.date, task.startTime);
  }

  function getTaskEnd(task){
    if(task.allDay){
      return combineDateTime(task.date, "23:59");
    }
    return combineDateTime(task.date, task.endTime);
  }

  function getReminderDate(task){
    return task.reminder ? getTaskStart(task) : null;
  }

  function getTaskClass(task){
    var lane = normalizeLane(task.lane, task.category);
    var taskType = normalizeTaskType(task.taskType, lane, task.category);
    return TASK_TYPE_META[taskType].className;
  }

  function getTaskCategoryLabel(task){
    var lane = normalizeLane(task.lane, task.category);
    var taskType = normalizeTaskType(task.taskType, lane, task.category);
    return LANE_META[lane].label + " · " + TASK_TYPE_META[taskType].label;
  }

  function syncTaskTypeOptions(preferredType){
    var lane;
    var laneMeta;
    var nextTaskType;

    if(!refs.taskLane || !refs.taskType){
      return;
    }

    lane = normalizeLane(refs.taskLane.value);
    laneMeta = LANE_META[lane];
    nextTaskType = normalizeTaskType(preferredType || refs.taskType.value, lane, preferredType || refs.taskType.value);
    refs.taskLane.value = lane;
    refs.taskType.innerHTML = "";

    laneMeta.types.forEach(function(taskType){
      var option = document.createElement("option");
      option.value = taskType;
      option.textContent = TASK_TYPE_META[taskType].label;
      refs.taskType.appendChild(option);
    });

    refs.taskType.value = nextTaskType;
    refs.taskTypeLabel.textContent = laneMeta.typeLabel;
    refs.taskTypeField.setAttribute("data-lane", lane);
  }

  function loadTasks(){
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if(!raw){
        return [];
      }

      var parsed = JSON.parse(raw);
      if(!Array.isArray(parsed)){
        return [];
      }

      return parsed.filter(function(task){
        return task &&
          typeof task.id === "string" &&
          typeof task.title === "string" &&
          typeof task.date === "string";
      }).map(function(task){
        var completedDates = Array.isArray(task.completedDates) ? task.completedDates.filter(function(entry){
          return parseDateKey(entry);
        }) : [];
        var lane = normalizeLane(task.lane, task.category);
        var taskType = normalizeTaskType(task.taskType, lane, task.category);
        var recurrence = getTaskRecurrence(task);

        if(Boolean(task.done) && completedDates.indexOf(task.date) === -1){
          completedDates.push(task.date);
        }

        return {
          id: task.id,
          title: task.title,
          date: task.date,
          allDay: Boolean(task.allDay),
          startTime: task.startTime || "",
          endTime: task.endTime || "",
          lane: lane,
          taskType: taskType,
          reminder: task.reminder !== false,
          notes: task.notes || "",
          repeat: recurrence.repeat,
          repeatInterval: recurrence.interval,
          repeatUnit: recurrence.unit,
          done: Boolean(task.done),
          completedDates: completedDates,
          createdAt: typeof task.createdAt === "number" ? task.createdAt : Date.now()
        };
      });
    } catch (error) {
      return [];
    }
  }

  function saveTasks(){
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.tasks));
    } catch (error) {}
  }

  function readNotifiedMap(){
    try {
      var raw = localStorage.getItem(NOTIFIED_KEY);
      if(!raw){
        return {};
      }
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function saveNotifiedMap(map){
    try {
      localStorage.setItem(NOTIFIED_KEY, JSON.stringify(map));
    } catch (error) {}
  }

  function getVisibleTasks(){
    var query = state.query.trim().toLowerCase();
    if(!query){
      return state.tasks.slice();
    }

    return state.tasks.filter(function(task){
      return task.title.toLowerCase().indexOf(query) !== -1 ||
        task.notes.toLowerCase().indexOf(query) !== -1 ||
        getTaskCategoryLabel(task).toLowerCase().indexOf(query) !== -1;
    });
  }

  function sortTasks(tasks){
    return tasks.slice().sort(function(a, b){
      if(a.date !== b.date){
        return a.date < b.date ? -1 : 1;
      }
      if(Boolean(a.allDay) !== Boolean(b.allDay)){
        return a.allDay ? -1 : 1;
      }
      var aStart = a.allDay ? 0 : minutesFromTime(a.startTime);
      var bStart = b.allDay ? 0 : minutesFromTime(b.startTime);
      if(aStart !== bStart){
        return aStart - bStart;
      }
      return a.title.localeCompare(b.title);
    });
  }

  function getWeekDays(){
    var start = startOfWeek(state.anchorDate);
    var days = [];
    for(var i = 0; i < 7; i += 1){
      days.push(addDays(start, i));
    }
    return days;
  }

  function getVisibleDays(){
    if(state.view === "day"){
      return [stripTime(state.selectedDate || state.anchorDate)];
    }
    return getWeekDays();
  }

  function getPeriodStep(direction){
    if(state.view === "day"){
      return addDays(state.anchorDate, direction);
    }
    if(state.view === "month"){
      return new Date(state.anchorDate.getFullYear(), state.anchorDate.getMonth() + direction, 1, 12);
    }
    return addDays(state.anchorDate, direction * 7);
  }

  function getWeekRangeLabel(days){
    var first = days[0];
    var last = days[days.length - 1];
    var sameYear = first.getFullYear() === last.getFullYear();
    var sameMonth = first.getMonth() === last.getMonth() && sameYear;
    if(sameMonth){
      return WEEK_RANGE_FORMATTER.format(first) + " - " + last.getDate() + " " + last.getFullYear();
    }
    if(sameYear){
      return WEEK_RANGE_FORMATTER.format(first) + " - " + WEEK_RANGE_FORMATTER.format(last) + " " + last.getFullYear();
    }
    return WEEK_RANGE_FORMATTER.format(first) + " " + first.getFullYear() + " - " + WEEK_RANGE_FORMATTER.format(last) + " " + last.getFullYear();
  }

  function getRepeatLabel(task){
    var repeat = normalizeRepeat(task.repeat);
    if(repeat === "none"){
      return "";
    }
    if(repeat === "weekdays"){
      return "Weekdays";
    }
    if(repeat === "custom"){
      return "Every " + normalizeRepeatInterval(task.repeatInterval) + " " + getPluralizedUnit(normalizeRepeatInterval(task.repeatInterval), normalizeRepeatUnit(task.repeatUnit));
    }
    return repeat.charAt(0).toUpperCase() + repeat.slice(1);
  }

  function getTasksForDate(date, tasks){
    var targetDate = stripTime(date);
    return sortTasks((tasks || getVisibleTasks()).filter(function(task){
      return taskOccursOnDate(task, targetDate);
    }).map(function(task){
      return buildTaskOccurrence(task, targetDate);
    }));
  }

  function getTaskById(taskId){
    return state.tasks.find(function(task){
      return task.id === taskId;
    }) || null;
  }

  function getUpcomingTasks(tasks){
    var sourceTasks = tasks || getVisibleTasks();
    var today = stripTime(new Date());
    var now = Date.now();
    var upcoming = [];

    for(var offset = 0; offset <= UPCOMING_OCCURRENCE_HORIZON_DAYS; offset += 1){
      getTasksForDate(addDays(today, offset), sourceTasks).forEach(function(task){
        var reminderDate;
        if(task.done){
          return;
        }
        reminderDate = getTaskStart(task);
        if(reminderDate && reminderDate.getTime() >= now - REMINDER_GRACE_MS){
          upcoming.push(task);
        }
      });

      if(upcoming.length >= UPCOMING_OCCURRENCE_LIMIT * 4){
        break;
      }
    }

    return sortTasks(upcoming).slice(0, UPCOMING_OCCURRENCE_LIMIT);
  }

  function createId(){
    return "task-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

  function loadDayTypes(){
    try {
      var raw = localStorage.getItem(DAY_TYPE_KEY);
      if(!raw){
        return {};
      }
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function saveDayTypes(){
    try {
      localStorage.setItem(DAY_TYPE_KEY, JSON.stringify(state.dayTypes));
    } catch (error) {}
  }

  function getTodayDayTypeKey(){
    return dateKey(stripTime(new Date()));
  }

  function renderDayType(){
    var todayKey = getTodayDayTypeKey();
    var selectedType = state.dayTypes[todayKey] || "";
    var meta = DAY_TYPE_META[selectedType];

    refs.dayTypeDateLabel.textContent = FULL_DAY_FORMATTER.format(stripTime(new Date()));
    refs.dayTypeMessage.textContent = meta ? meta.message : "Select a category for today to define the tone of the day.";
    if(refs.summaryDayType){
      refs.summaryDayType.textContent = meta ? meta.label : "Not Set";
    }
    if(refs.summaryDayTypeCopy){
      refs.summaryDayTypeCopy.textContent = meta ? meta.message : "Choose Easy, Normal, or Tough to define today's pace.";
    }

    Array.prototype.forEach.call(refs.dayTypeOptions.querySelectorAll("[data-day-type]"), function(button){
      var type = button.getAttribute("data-day-type");
      button.classList.toggle("is-active", type === selectedType);
      button.classList.toggle("is-easy", type === "easy");
      button.classList.toggle("is-normal", type === "normal");
      button.classList.toggle("is-tough", type === "tough");
      button.setAttribute("aria-pressed", String(type === selectedType));
    });
  }

  function setRepeatFormValues(repeat, interval, unit){
    if(!refs.taskRepeat){
      return;
    }

    var recurrence = getTaskRecurrence({repeat: repeat, repeatInterval: interval, repeatUnit: unit});
    refs.taskRepeat.value = recurrence.repeat;
    if(refs.taskRepeatInterval){
      refs.taskRepeatInterval.value = String(recurrence.interval);
    }
    if(refs.taskRepeatUnit){
      refs.taskRepeatUnit.value = recurrence.unit;
    }
    syncRepeatUI();
  }

  function syncRepeatUI(){
    if(!refs.taskRepeat){
      return;
    }

    var repeat = normalizeRepeat(refs.taskRepeat.value);
    var intervalValue = refs.taskRepeatInterval ? refs.taskRepeatInterval.value : "1";
    var interval = normalizeRepeatInterval(intervalValue);
    var validInterval = isValidRepeatInterval(intervalValue);
    var unit = normalizeRepeatUnit(refs.taskRepeatUnit ? refs.taskRepeatUnit.value : "days");
    var selectedDate = parseDateKey(refs.taskDate.value) || state.selectedDate || stripTime(new Date());
    var copy = getRepeatCopy(repeat, selectedDate, interval, unit);

    refs.taskRepeat.value = repeat;
    if(refs.taskRepeatInterval){
      refs.taskRepeatInterval.disabled = repeat !== "custom";
      refs.taskRepeatInterval.required = repeat === "custom";
      refs.taskRepeatInterval.setCustomValidity(repeat === "custom" && !validInterval ? "Enter a whole number from 1 to 30." : "");
    }
    if(refs.taskRepeatUnit){
      refs.taskRepeatUnit.value = unit;
      refs.taskRepeatUnit.disabled = repeat !== "custom";
    }
    if(refs.taskRepeatCustom){
      refs.taskRepeatCustom.hidden = repeat !== "custom";
    }
    if(refs.taskRepeatSummary){
      refs.taskRepeatSummary.textContent = copy.title;
    }
    if(refs.taskRepeatHint){
      refs.taskRepeatHint.textContent = repeat === "custom" && !validInterval ? "Choose a whole number from 1 to 30 to set the repeat interval." : copy.hint;
    }

    if(refs.taskRepeatOptions){
      Array.prototype.forEach.call(refs.taskRepeatOptions.querySelectorAll("[data-repeat]"), function(button){
        var buttonRepeat = button.getAttribute("data-repeat");
        var isActive = buttonRepeat === repeat;
        button.classList.toggle("is-active", isActive);
        button.setAttribute("aria-pressed", String(isActive));
      });
    }
  }

  function getTimeFieldMeta(field){
    if(field === "start"){
      return {
        input: refs.taskStartTime,
        trigger: refs.taskStartTimeTrigger,
        value: refs.taskStartTimeValue,
        label: "start time"
      };
    }

    if(field === "end"){
      return {
        input: refs.taskEndTime,
        trigger: refs.taskEndTimeTrigger,
        value: refs.taskEndTimeValue,
        label: "end time"
      };
    }

    return null;
  }

  function syncTimeFieldDisplay(field){
    var meta = getTimeFieldMeta(field);
    if(!meta){
      return;
    }
    meta.value.textContent = formatTimeDisplay(meta.input.value);
  }

  function syncTimeFieldDisplays(){
    syncTimeFieldDisplay("start");
    syncTimeFieldDisplay("end");
  }

  function syncDateFieldDisplay(){
    var selectedDate = parseDateKey(refs.taskDate.value);
    refs.taskDateValue.textContent = selectedDate ? formatDateDisplay(selectedDate) : "Select date";
  }

  function renderTaskFormMode(){
    var isEditing = Boolean(state.editingTaskId);
    refs.taskFormEditing.hidden = !isEditing;
    refs.taskSubmitBtn.textContent = isEditing ? "Update Task" : "Save Task";
    refs.taskResetBtn.textContent = isEditing ? "Cancel Edit" : "Reset";
  }

  function setDefaultFormValues(baseDate){
    var now = new Date();
    var targetDate = stripTime(baseDate || state.selectedDate || now);
    var today = stripTime(now);
    var start;
    var end;

    if(targetDate.getTime() === today.getTime()){
      start = roundToNextHalfHour(now);
      end = new Date(start.getTime() + 60 * 60 * 1000);
      if(stripTime(start).getTime() !== targetDate.getTime()){
        start = new Date(targetDate.getTime());
        start.setHours(23, 0, 0, 0);
        end = new Date(targetDate.getTime());
        end.setHours(23, 59, 0, 0);
      } else if(stripTime(end).getTime() !== targetDate.getTime()){
        end = new Date(targetDate.getTime());
        end.setHours(23, 59, 0, 0);
      }
    } else {
      start = new Date(targetDate.getTime());
      start.setHours(9, 0, 0, 0);
      end = new Date(targetDate.getTime());
      end.setHours(10, 0, 0, 0);
    }

    refs.taskDate.value = formatDateInput(targetDate);
    syncDateFieldDisplay();
    refs.taskLane.value = "crw-ii";
    syncTaskTypeOptions("billable");
    refs.taskAllDay.checked = false;
    refs.taskReminder.checked = true;
    refs.taskStartTime.value = formatTimeInput(start);
    refs.taskEndTime.value = formatTimeInput(end);
    refs.taskNotes.value = "";
    syncTimeFieldDisplays();
    setRepeatFormValues("none", DEFAULT_CUSTOM_REPEAT_INTERVAL, DEFAULT_CUSTOM_REPEAT_UNIT);
    updateTimeFields();
  }

  function clearEditingState(){
    state.editingTaskId = null;
    renderTaskFormMode();
  }

  function populateFormForTask(task){
    if(!task){
      return;
    }

    var targetDate = parseDateKey(task.date) || state.selectedDate || stripTime(new Date());
    setDefaultFormValues(targetDate);
    refs.taskTitle.value = task.title;
    refs.taskDate.value = task.date;
    refs.taskLane.value = task.lane;
    syncTaskTypeOptions(task.taskType);
    refs.taskAllDay.checked = Boolean(task.allDay);
    refs.taskReminder.checked = task.reminder !== false;
    refs.taskNotes.value = task.notes || "";
    setRepeatFormValues(task.repeat, task.repeatInterval, task.repeatUnit);

    if(!task.allDay){
      refs.taskStartTime.value = task.startTime;
      refs.taskEndTime.value = task.endTime;
    }

    syncDateFieldDisplay();
    syncTimeFieldDisplays();
    syncRepeatUI();
    updateTimeFields();
  }

  function enterEditMode(taskId){
    var task = getTaskById(taskId);
    if(!task){
      return;
    }

    state.editingTaskId = taskId;
    renderTaskFormMode();
    populateFormForTask(task);
    refs.taskForm.scrollIntoView({ behavior: "smooth", block: "start" });
    refs.taskTitle.focus();
    showToast("Edit mode", "Update the task details and save the changes.");
  }

  function updateTimeFields(){
    var isAllDay = refs.taskAllDay.checked;
    refs.taskTimeGrid.hidden = isAllDay;
    refs.taskStartTime.required = !isAllDay;
    refs.taskEndTime.required = !isAllDay;
    refs.taskStartTimeTrigger.disabled = isAllDay;
    refs.taskEndTimeTrigger.disabled = isAllDay;
    if(isAllDay && state.timePicker.isOpen){
      closeTimePicker(false);
    }
  }

  function renderDatePicker(){
    if(!state.datePicker.isOpen){
      return;
    }

    var monthAnchor = new Date(state.datePicker.monthAnchor);
    var selectedDate = parseDateKey(refs.taskDate.value) || stripTime(new Date());
    var today = stripTime(new Date());
    var cursor = startOfMonthGrid(monthAnchor);

    refs.taskDateLabel.textContent = MONTH_FORMATTER.format(monthAnchor);
    refs.taskDateCalendar.innerHTML = "";

    for(var index = 0; index < 42; index += 1){
      var day = addDays(cursor, index);
      var dayButton = document.createElement("button");
      dayButton.type = "button";
      dayButton.className = "tasks-date-day";
      if(day.getMonth() !== monthAnchor.getMonth()){
        dayButton.classList.add("is-outside");
      }
      if(sameDay(day, today)){
        dayButton.classList.add("is-today");
      }
      if(sameDay(day, selectedDate)){
        dayButton.classList.add("is-selected");
      }
      dayButton.textContent = String(day.getDate());
      dayButton.setAttribute("data-date", dateKey(day));
      dayButton.setAttribute("aria-label", FULL_DAY_FORMATTER.format(day));
      refs.taskDateCalendar.appendChild(dayButton);
    }
  }

  function openDatePicker(){
    if(state.timePicker.isOpen){
      closeTimePicker(false);
    }

    state.datePicker.isOpen = true;
    state.datePicker.monthAnchor = parseDateKey(refs.taskDate.value) || state.selectedDate || stripTime(new Date());
    state.datePicker.returnFocus = refs.taskDateTrigger;
    refs.taskDateTrigger.setAttribute("aria-expanded", "true");
    refs.taskDatePopover.hidden = false;
    renderDatePicker();
  }

  function closeDatePicker(restoreFocus){
    var returnFocus = state.datePicker.returnFocus;
    refs.taskDateTrigger.setAttribute("aria-expanded", "false");
    refs.taskDatePopover.hidden = true;
    state.datePicker.isOpen = false;
    state.datePicker.returnFocus = null;

    if(restoreFocus && returnFocus && typeof returnFocus.focus === "function"){
      returnFocus.focus();
    }
  }

  function selectDate(date){
    refs.taskDate.value = formatDateInput(date);
    syncDateFieldDisplay();
    syncRepeatUI();
    state.datePicker.monthAnchor = new Date(date.getFullYear(), date.getMonth(), 1, 12);
    closeDatePicker(true);
  }

  function taskOccursOnDate(task, targetDate){
    var startDate = parseDateKey(task.date);
    var normalizedTarget = stripTime(targetDate);
    var recurrence = getTaskRecurrence(task);
    var repeat = recurrence.repeat;
    var dayDiff;

    if(!startDate){
      return false;
    }

    dayDiff = diffInDays(startDate, normalizedTarget);
    if(dayDiff < 0){
      return false;
    }

    if(repeat === "weekdays"){
      return normalizedTarget.getDay() >= 1 && normalizedTarget.getDay() <= 5;
    }

    if(repeat === "monthly"){
      return occursMonthlyOnDate(startDate, normalizedTarget, 1);
    }

    if(repeat === "custom"){
      if(recurrence.unit === "weeks"){
        return dayDiff % (recurrence.interval * 7) === 0;
      }
      if(recurrence.unit === "months"){
        return occursMonthlyOnDate(startDate, normalizedTarget, recurrence.interval);
      }
      return dayDiff % recurrence.interval === 0;
    }

    return dayDiff === 0;
  }

  function isTaskDoneOnDate(task, occurrenceDateKey){
    if(Array.isArray(task.completedDates) && task.completedDates.indexOf(occurrenceDateKey) !== -1){
      return true;
    }
    return normalizeRepeat(task.repeat) === "none" && Boolean(task.done);
  }

  function buildTaskOccurrence(task, occurrenceDate){
    var occurrenceDateKey = dateKey(occurrenceDate);

    return {
      id: task.id + "::" + occurrenceDateKey,
      seriesId: task.id,
      occurrenceDate: occurrenceDateKey,
      title: task.title,
      date: occurrenceDateKey,
      allDay: Boolean(task.allDay),
      startTime: task.startTime || "",
      endTime: task.endTime || "",
      lane: task.lane,
      taskType: task.taskType,
      reminder: task.reminder !== false,
      notes: task.notes || "",
      repeat: normalizeRepeat(task.repeat),
      repeatInterval: normalizeRepeatInterval(task.repeatInterval),
      repeatUnit: normalizeRepeatUnit(task.repeatUnit),
      done: isTaskDoneOnDate(task, occurrenceDateKey),
      createdAt: task.createdAt
    };
  }

  function getDialCoordinates(index, total, radius){
    var angle = (index / total) * Math.PI * 2 - (Math.PI / 2);
    return {
      left: 50 + (Math.cos(angle) * radius),
      top: 50 + (Math.sin(angle) * radius)
    };
  }

  function getTimePickerAngle(){
    if(state.timePicker.mode === "hour"){
      return ((state.timePicker.hour % 12) * 30) - 90;
    }
    return (state.timePicker.minute * 6) - 90;
  }

  function renderTimePickerDial(){
    refs.timePickerDialRing.innerHTML = "";

    if(state.timePicker.mode === "hour"){
      for(var hourIndex = 0; hourIndex < 12; hourIndex += 1){
        var hourValue = hourIndex === 0 ? 12 : hourIndex;
        var hourCoords = getDialCoordinates(hourIndex, 12, 38);
        var hourButton = document.createElement("button");
        hourButton.type = "button";
        hourButton.className = "tasks-time-dial-node tasks-time-dial-node--hour" + (hourValue === state.timePicker.hour ? " is-active" : "");
        hourButton.textContent = String(hourValue);
        hourButton.setAttribute("aria-label", "Select hour " + hourValue);
        hourButton.setAttribute("data-dial-value", String(hourValue));
        hourButton.style.left = hourCoords.left + "%";
        hourButton.style.top = hourCoords.top + "%";
        refs.timePickerDialRing.appendChild(hourButton);
      }
      return;
    }

    for(var minuteIndex = 0; minuteIndex < 60; minuteIndex += 1){
      var isMajorMinute = minuteIndex % 5 === 0;
      var isActiveMinute = minuteIndex === state.timePicker.minute;
      var minuteCoords = getDialCoordinates(minuteIndex, 60, 42);
      var minuteButton = document.createElement("button");
      minuteButton.type = "button";
      minuteButton.className = "tasks-time-dial-node tasks-time-dial-node--minute" +
        (isMajorMinute ? " is-major" : " is-minor") +
        (isActiveMinute ? " is-active" : "");
      minuteButton.textContent = (isMajorMinute || isActiveMinute) ? padNumber(minuteIndex) : "";
      minuteButton.setAttribute("aria-label", "Select minute " + padNumber(minuteIndex));
      minuteButton.setAttribute("data-dial-value", String(minuteIndex));
      minuteButton.style.left = minuteCoords.left + "%";
      minuteButton.style.top = minuteCoords.top + "%";
      refs.timePickerDialRing.appendChild(minuteButton);
    }
  }

  function renderTimePicker(){
    if(!state.timePicker.isOpen){
      return;
    }

    refs.timePickerTitle.textContent = "Set " + getTimeFieldMeta(state.timePicker.field).label;
    refs.timePickerHourButton.textContent = padNumber(state.timePicker.hour);
    refs.timePickerMinuteButton.textContent = padNumber(state.timePicker.minute);
    refs.timePickerHourButton.classList.toggle("is-active", state.timePicker.mode === "hour");
    refs.timePickerMinuteButton.classList.toggle("is-active", state.timePicker.mode === "minute");
    refs.timePickerAmButton.classList.toggle("is-active", state.timePicker.period === "AM");
    refs.timePickerPmButton.classList.toggle("is-active", state.timePicker.period === "PM");
    refs.timePickerAmButton.setAttribute("aria-pressed", String(state.timePicker.period === "AM"));
    refs.timePickerPmButton.setAttribute("aria-pressed", String(state.timePicker.period === "PM"));
    refs.timePickerHint.textContent = state.timePicker.mode === "hour" ?
      "Select the hour on the dial, then refine the minutes." :
      "Select the minutes on the dial or use the quick picks below.";
    refs.timePickerDialHand.style.setProperty("--tasks-dial-angle", getTimePickerAngle() + "deg");
    refs.timePickerDialHand.style.setProperty("--tasks-dial-length", state.timePicker.mode === "hour" ? "38%" : "42%");
    renderTimePickerDial();
  }

  function positionTimePicker(){
    var meta;
    var triggerRect;
    var dialogWidth;
    var dialogHeight;
    var viewportWidth;
    var viewportHeight;
    var margin = 12;
    var gap = 12;
    var left;
    var top;
    var placement = "below";
    var roomRight;
    var roomLeft;
    var roomBelow;
    var roomAbove;
    var maxHeight;

    if(!state.timePicker.isOpen || !refs.timePickerDialog){
      return;
    }

    meta = getTimeFieldMeta(state.timePicker.field);
    if(!meta || !meta.trigger){
      return;
    }

    viewportWidth = document.documentElement.clientWidth;
    viewportHeight = window.innerHeight;
    triggerRect = meta.trigger.getBoundingClientRect();
    refs.timePickerDialog.style.width = Math.min(540, viewportWidth - (margin * 2)) + "px";
    refs.timePickerDialog.style.maxHeight = (viewportHeight - (margin * 2)) + "px";
    dialogWidth = refs.timePickerDialog.offsetWidth;
    dialogHeight = refs.timePickerDialog.offsetHeight;
    roomRight = viewportWidth - triggerRect.right - gap - margin;
    roomLeft = triggerRect.left - gap - margin;
    roomBelow = viewportHeight - triggerRect.bottom - gap - margin;
    roomAbove = triggerRect.top - gap - margin;

    if(viewportWidth >= 900 && roomRight >= dialogWidth){
      placement = "right";
      left = triggerRect.right + gap;
      top = Math.max(margin, Math.min(triggerRect.top, viewportHeight - dialogHeight - margin));
    } else if(viewportWidth >= 900 && roomLeft >= dialogWidth){
      placement = "left";
      left = triggerRect.left - dialogWidth - gap;
      top = Math.max(margin, Math.min(triggerRect.top, viewportHeight - dialogHeight - margin));
    } else {
      left = Math.max(margin, Math.min(triggerRect.left, viewportWidth - dialogWidth - margin));
      if(roomBelow >= Math.min(dialogHeight, 320) || roomBelow >= roomAbove){
        placement = "below";
        top = triggerRect.bottom + gap;
        maxHeight = Math.max(180, roomBelow);
      } else {
        placement = "above";
        maxHeight = Math.max(180, roomAbove);
        top = Math.max(margin, triggerRect.top - gap - Math.min(dialogHeight, maxHeight));
      }
      refs.timePickerDialog.style.maxHeight = Math.min(viewportHeight - (margin * 2), maxHeight) + "px";
    }

    refs.timePickerDialog.style.left = Math.round(left) + "px";
    refs.timePickerDialog.style.top = Math.round(top) + "px";
    refs.timePickerModal.setAttribute("data-time-anchor", state.timePicker.field);
    refs.timePickerModal.setAttribute("data-time-placement", placement);
  }

  function openTimePicker(field){
    var meta = getTimeFieldMeta(field);
    var parsed = parseTimeValue(meta.input.value || "09:00");

    if(state.datePicker.isOpen){
      closeDatePicker(false);
    }

    if(state.timePicker.isOpen){
      closeTimePicker(false);
    }

    state.timePicker.isOpen = true;
    state.timePicker.field = field;
    state.timePicker.mode = "hour";
    state.timePicker.hour = parsed.hour12;
    state.timePicker.minute = parsed.minute;
    state.timePicker.period = parsed.period;
    state.timePicker.returnFocus = meta.trigger;

    meta.trigger.setAttribute("aria-expanded", "true");
    refs.timePickerModal.hidden = false;
    document.body.classList.add("tasks-time-modal-open");
    renderTimePicker();
    positionTimePicker();
    refs.timePickerDialog.focus();
  }

  function closeTimePicker(restoreFocus){
    var meta = getTimeFieldMeta(state.timePicker.field);
    var returnFocus = state.timePicker.returnFocus;

    if(meta){
      meta.trigger.setAttribute("aria-expanded", "false");
    }

    refs.timePickerModal.hidden = true;
    refs.timePickerModal.removeAttribute("data-time-anchor");
    refs.timePickerModal.removeAttribute("data-time-placement");
    refs.timePickerDialog.removeAttribute("style");
    document.body.classList.remove("tasks-time-modal-open");
    state.timePicker.isOpen = false;
    state.timePicker.field = null;
    state.timePicker.returnFocus = null;

    if(restoreFocus && returnFocus && typeof returnFocus.focus === "function"){
      returnFocus.focus();
    }
  }

  function applyTimePicker(){
    var meta = getTimeFieldMeta(state.timePicker.field);
    if(!meta){
      return;
    }

    meta.input.value = buildTimeValue(state.timePicker.hour, state.timePicker.minute, state.timePicker.period);
    syncTimeFieldDisplay(state.timePicker.field);
    closeTimePicker(true);
  }

  function handleDialSelection(event){
    var dialNode = event.target.closest("[data-dial-value]");
    if(!dialNode){
      return;
    }

    var selectedValue = Number(dialNode.getAttribute("data-dial-value"));
    if(isNaN(selectedValue)){
      return;
    }

    if(state.timePicker.mode === "hour"){
      state.timePicker.hour = selectedValue || 12;
      state.timePicker.mode = "minute";
      renderTimePicker();
      refs.timePickerMinuteButton.focus();
      return;
    }

    state.timePicker.minute = selectedValue;
    renderTimePicker();
  }

  function showToast(title, message){
    var toast = document.createElement("article");
    toast.className = "tasks-toast";
    toast.innerHTML = "<strong></strong><p></p>";
    toast.querySelector("strong").textContent = title;
    toast.querySelector("p").textContent = message;
    refs.toastStack.appendChild(toast);

    window.setTimeout(function(){
      toast.style.opacity = "0";
      toast.style.transform = "translateY(8px)";
    }, 3800);

    window.setTimeout(function(){
      if(toast.parentNode){
        toast.parentNode.removeChild(toast);
      }
    }, 4300);
  }

  function getNotificationStatusText(permission){
    if(!("Notification" in window)){
      return "This browser does not support system notifications. Task reminders still appear as in-page alerts.";
    }

    if(permission === "granted"){
      return "Notifications are enabled. Timed tasks alert at their start time and all-day tasks alert at 6:00 AM.";
    }

    if(permission === "denied"){
      return "Notifications are blocked in this browser. You can still keep the page open for in-page reminder toasts.";
    }

    return "Notifications are available but not enabled yet. Allow them to get system-level task alerts.";
  }

  function syncNotificationUI(){
    var permission = "Notification" in window ? Notification.permission : "unsupported";
    refs.notificationStatus.textContent = getNotificationStatusText(permission);
    if(permission === "granted"){
      refs.notificationPermissionBtn.textContent = "Notifications Ready";
      refs.notificationPermissionBtn.disabled = true;
      return;
    }
    if(permission === "denied"){
      refs.notificationPermissionBtn.textContent = "Notifications Blocked";
      refs.notificationPermissionBtn.disabled = true;
      return;
    }
    refs.notificationPermissionBtn.textContent = "Allow Notifications";
    refs.notificationPermissionBtn.disabled = !("Notification" in window);
  }

  function requestNotificationPermission(){
    if(!("Notification" in window)){
      syncNotificationUI();
      return;
    }

    Notification.requestPermission().then(function(){
      syncNotificationUI();
    });
  }

  function sendReminder(task){
    var start = getTaskStart(task);
    var timeCopy = task.allDay ? "All-day task for " + FULL_DAY_FORMATTER.format(start) : TIME_FORMATTER.format(start) + " on " + FULL_DAY_FORMATTER.format(start);
    var message = task.title + " is starting now.";

    showToast(task.title, timeCopy);

    if("Notification" in window && Notification.permission === "granted"){
      var notification = new Notification(task.title, {
        body: message + " " + timeCopy,
        tag: task.id,
        renotify: false
      });

      notification.onclick = function(){
        window.focus();
      };
    }
  }

  function checkTaskReminders(){
    var now = Date.now();
    var notified = readNotifiedMap();
    var nextNotified = {};
    var todaysTasks = getTasksForDate(stripTime(new Date()), state.tasks);

    Object.keys(notified).forEach(function(key){
      if(now - notified[key] < 5 * 24 * 60 * 60 * 1000){
        nextNotified[key] = notified[key];
      }
    });

    todaysTasks.forEach(function(task){
      if(task.done || !task.reminder){
        return;
      }

      var reminderDate = getReminderDate(task);
      if(!reminderDate){
        return;
      }

      var reminderKey = task.seriesId + ":" + reminderDate.getTime();
      var delta = now - reminderDate.getTime();

      if(delta >= 0 && delta <= REMINDER_GRACE_MS && !nextNotified[reminderKey]){
        sendReminder(task);
        nextNotified[reminderKey] = now;
      }
    });

    saveNotifiedMap(nextNotified);
  }

  function updateSummary(){
    var tasks;
    var todayTasks;
    var nextReminderTask;

    if(!refs.summaryTotalTasks || !refs.summaryTodayTasks || !refs.summaryNextAlert || !refs.summaryNextAlertCopy){
      return;
    }

    tasks = state.tasks.slice();
    todayTasks = getTasksForDate(stripTime(new Date()), tasks);
    nextReminderTask = getUpcomingTasks(tasks)[0];

    refs.summaryTotalTasks.textContent = tasks.length;
    refs.summaryTodayTasks.textContent = todayTasks.filter(function(task){ return !task.done; }).length;

    if(nextReminderTask){
      var nextStart = getTaskStart(nextReminderTask);
      refs.summaryNextAlert.textContent = nextReminderTask.allDay ? "6:00 AM" : TIME_FORMATTER.format(nextStart);
      refs.summaryNextAlertCopy.textContent = nextReminderTask.title + " on " + FULL_DAY_FORMATTER.format(nextStart) + ".";
    } else {
      refs.summaryNextAlert.textContent = "None";
      refs.summaryNextAlertCopy.textContent = "Add a task with reminders to start the live alert loop.";
    }
  }

  function clampNumber(value, minimum, maximum){
    return Math.min(Math.max(Number(value) || 0, minimum), maximum);
  }

  function formatMinuteClock(totalMinutes){
    var safeMinutes = clampNumber(totalMinutes, 0, 24 * 60);
    var hours = Math.floor(safeMinutes / 60);
    var minutes = safeMinutes % 60;
    var date = new Date(2026, 0, 1, hours === 24 ? 23 : hours, hours === 24 ? 59 : minutes, 0, 0);
    if(hours === 24){
      return "12:00 AM";
    }
    return TIME_FORMATTER.format(date);
  }

  function getMergedTaskIntervals(tasks, rangeStart, rangeEnd){
    var intervals = tasks.filter(function(task){
      return !task.allDay && !task.done;
    }).map(function(task){
      var start = minutesFromTime(task.startTime);
      var end = minutesFromTime(task.endTime);
      if(start === null || end === null || end <= start){
        return null;
      }
      return {
        start: Math.max(start, rangeStart === undefined ? 0 : rangeStart),
        end: Math.min(end, rangeEnd === undefined ? 24 * 60 : rangeEnd)
      };
    }).filter(function(interval){
      return interval && interval.end > interval.start;
    }).sort(function(a, b){
      return a.start - b.start;
    });
    var merged = [];

    intervals.forEach(function(interval){
      var previous = merged[merged.length - 1];
      if(!previous || interval.start > previous.end){
        merged.push({ start: interval.start, end: interval.end });
        return;
      }
      previous.end = Math.max(previous.end, interval.end);
    });

    return merged;
  }

  function getTaskLifecycleState(task){
    var now = new Date();
    var start;
    var end;

    if(task.done){
      return "completed";
    }
    if(task.allDay || !sameDay(parseDateKey(task.date), stripTime(now))){
      return "not-started";
    }

    start = getTaskStart(task);
    end = getTaskEnd(task);
    if(start && end && now.getTime() >= start.getTime() && now.getTime() < end.getTime()){
      return "in-progress";
    }
    return "not-started";
  }

  function applyTaskLifecycle(element, task){
    var lifecycle = getTaskLifecycleState(task);
    element.setAttribute("data-task-state", lifecycle);
    element.classList.toggle("is-in-progress", lifecycle === "in-progress");
    element.classList.toggle("is-done", lifecycle === "completed");
  }

  function getFocusStreak(baseDate){
    var streak = 0;
    var cursor = stripTime(baseDate || new Date());

    for(var offset = 0; offset < 30; offset += 1){
      var occurrences = getTasksForDate(addDays(cursor, -offset), state.tasks);
      if(!occurrences.length || !occurrences.some(function(task){ return task.done; })){
        break;
      }
      streak += 1;
    }
    return streak;
  }

  function calculateLabMetrics(selectedDate){
    var occurrences = getTasksForDate(selectedDate, state.tasks);
    var incomplete = occurrences.filter(function(task){ return !task.done; });
    var completedCount = occurrences.length - incomplete.length;
    var completion = occurrences.length ? Math.round((completedCount / occurrences.length) * 100) : 0;
    var allDayCount = incomplete.filter(function(task){ return task.allDay; }).length;
    var mergedAllDay = getMergedTaskIntervals(incomplete, 0, 24 * 60);
    var occupiedMinutes = mergedAllDay.reduce(function(total, interval){
      return total + (interval.end - interval.start);
    }, 0);
    var workloadMinutes = occupiedMinutes + (allDayCount * 90);
    var focusEnergy = occurrences.length ? Math.round((completion * 0.62) + (Math.min(workloadMinutes / 360, 1) * 28) + 10) : 0;
    var heatSegments = occurrences.length ? clampNumber(Math.ceil(workloadMinutes / 60), 1, 10) : 0;
    var heatLabel = heatSegments <= 2 ? "Calm" : heatSegments <= 5 ? "Focused" : heatSegments <= 8 ? "Loaded" : "Intense";
    var intensity = workloadMinutes <= 180 ? "Light" : workloadMinutes <= 360 ? "Balanced" : workloadMinutes <= 540 ? "Heavy" : "Extreme";
    var now = new Date();
    var isToday = sameDay(selectedDate, stripTime(now));
    var nowMinutes = now.getHours() * 60 + now.getMinutes();
    var objective = incomplete.find(function(task){
      return getTaskLifecycleState(task) === "in-progress";
    }) || incomplete.find(function(task){
      return task.allDay || !isToday || minutesFromTime(task.startTime) >= nowMinutes;
    }) || incomplete[0] || null;
    var nextTask = incomplete.find(function(task){
      return !task.allDay && (!isToday || minutesFromTime(task.startTime) >= nowMinutes);
    }) || incomplete[0] || null;
    var busiestStart = null;
    var busiestCount = 0;
    var freeStart = 8 * 60;
    var freeEnd = 20 * 60;
    var freeDuration = 0;
    var dayIntervals = getMergedTaskIntervals(incomplete, 8 * 60, 20 * 60);
    var cursor = 8 * 60;
    var badges = [];
    var selectedDayType = sameDay(selectedDate, stripTime(new Date())) ? state.dayTypes[getTodayDayTypeKey()] : "";

    for(var slot = 8 * 60; slot < 20 * 60; slot += 30){
      var overlapCount = incomplete.filter(function(task){
        if(task.allDay){
          return false;
        }
        var start = minutesFromTime(task.startTime);
        var end = minutesFromTime(task.endTime);
        return start < slot + 30 && end > slot;
      }).length;
      if(overlapCount > busiestCount){
        busiestCount = overlapCount;
        busiestStart = slot;
      }
    }

    dayIntervals.forEach(function(interval){
      if(interval.start - cursor > freeDuration){
        freeDuration = interval.start - cursor;
        freeStart = cursor;
        freeEnd = interval.start;
      }
      cursor = Math.max(cursor, interval.end);
    });
    if((20 * 60) - cursor > freeDuration){
      freeDuration = (20 * 60) - cursor;
      freeStart = cursor;
      freeEnd = 20 * 60;
    }

    if(occurrences.some(function(task){
      return !task.allDay && (minutesFromTime(task.endTime) - minutesFromTime(task.startTime)) >= 90;
    })){
      badges.push({ label: "Deep Work", icon: "DW" });
    }
    if(occurrences.some(function(task){ return !task.allDay && minutesFromTime(task.startTime) <= 8 * 60; })){
      badges.push({ label: "Early Start", icon: "ES" });
    }
    if(occurrences.length && workloadMinutes <= 360){
      badges.push({ label: "No Overload", icon: "NO" });
    }
    if(occurrences.length && workloadMinutes >= 120 && workloadMinutes <= 420){
      badges.push({ label: "Balanced Day", icon: "BD" });
    }
    if(occurrences.some(function(task){ return normalizeRepeat(task.repeat) !== "none"; })){
      badges.push({ label: "Repeat Ready", icon: "RR" });
    }

    var streak = getFocusStreak(selectedDate);
    if(streak){
      badges.unshift({ label: streak + (streak === 1 ? " Day Focus Streak" : " Day Focus Streak"), icon: "FS" });
    }
    if(DAY_TYPE_META[selectedDayType]){
      badges.unshift({ label: DAY_TYPE_META[selectedDayType].label + " Pace", icon: selectedDayType === "easy" ? "EP" : selectedDayType === "normal" ? "NP" : "TP" });
    }

    return {
      occurrences: occurrences,
      incomplete: incomplete,
      completedCount: completedCount,
      completion: completion,
      workloadMinutes: workloadMinutes,
      focusEnergy: clampNumber(focusEnergy, 0, 100),
      heatSegments: heatSegments,
      heatLabel: heatLabel,
      intensity: intensity,
      objective: objective,
      nextTask: nextTask,
      busiestWindow: busiestStart === null ? "No pressure window" : formatMinuteClock(busiestStart) + " – " + formatMinuteClock(busiestStart + 30),
      freeWindow: freeDuration > 0 ? formatMinuteClock(freeStart) + " – " + formatMinuteClock(freeEnd) : "No open window",
      badges: badges.slice(0, 5)
    };
  }

  function setLabProgress(fill, value, label){
    var safeValue = Math.round(clampNumber(value, 0, 100));
    var track;
    if(!fill){
      return;
    }
    fill.style.width = safeValue + "%";
    fill.style.setProperty("--lab-progress", safeValue + "%");
    track = fill.parentElement;
    if(track){
      track.setAttribute("role", "progressbar");
      track.setAttribute("aria-label", label);
      track.setAttribute("aria-valuemin", "0");
      track.setAttribute("aria-valuemax", "100");
      track.setAttribute("aria-valuenow", String(safeValue));
    }
  }

  function createForgeFlag(label, className){
    var flag = document.createElement("span");
    flag.className = "forge-block-flag " + className;
    flag.textContent = label;
    return flag;
  }

  function createCelestialElement(className){
    var element = document.createElement("span");
    element.className = className;
    return element;
  }

  function createOrbitalPath(){
    var namespace = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(namespace, "svg");
    var orbit = document.createElementNS(namespace, "path");

    svg.setAttribute("class", "celestial-orbit celestial-day-arc__orbit");
    svg.setAttribute("viewBox", "0 0 320 170");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    orbit.setAttribute("class", "celestial-orbit__arc");
    orbit.setAttribute("d", "M 29 133 C 74 -4, 246 -4, 291 133");
    svg.appendChild(orbit);
    return svg;
  }

  function createCelestialBody(theme){
    var body = createCelestialElement("celestial-body celestial-body--" + theme.body);
    var rays = createCelestialElement("celestial-body__rays");
    var orb = createCelestialElement("celestial-body__orb");
    var glint = createCelestialElement("celestial-body__glint");

    body.appendChild(rays);
    body.appendChild(orb);
    body.appendChild(glint);

    if(theme.body === "moon"){
      ["one", "two", "three"].forEach(function(name){
        body.appendChild(createCelestialElement("celestial-body__crater celestial-body__crater--" + name));
      });
    }

    return body;
  }

  function createCelestialCompletionBurst(){
    var burst = createCelestialElement("celestial-completion-burst");
    burst.setAttribute("aria-hidden", "true");
    for(var rayIndex = 0; rayIndex < 8; rayIndex += 1){
      var ray = document.createElement("i");
      ray.style.setProperty("--burst-angle", (rayIndex * 45) + "deg");
      burst.appendChild(ray);
    }
    return burst;
  }

  function getArcYFromX(x){
    var progress = Math.min(Math.max((x - 9) / 82, 0), 1);
    return 78 - (60 * Math.sin(Math.PI * progress));
  }

  function getCelestialArcLayout(tasks){
    var allDayTasks = tasks.filter(function(task){ return task.allDay; });
    var allDayIndex = 0;
    var layouts = tasks.map(function(task){
      var theme = getCelestialTheme(task.startTime, CELESTIAL_TIMEZONE, { allDay: task.allDay });
      var x = theme.x;
      var y = theme.y;

      if(task.allDay){
        if(allDayTasks.length === 1){
          x = 50;
        } else {
          x = 17 + ((66 * allDayIndex) / (allDayTasks.length - 1));
        }
        y = getArcYFromX(x);
        allDayIndex += 1;
      }

      return { task: task, theme: theme, x: x, y: y, baseX: x, collision: 0 };
    });
    var ordered = layouts.slice().sort(function(a, b){ return a.baseX - b.baseX; });
    var clusters = [];
    var cluster = [];
    var viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    var minimumGap = viewportWidth < 768 ? 18 : viewportWidth < 1200 ? 10 : tasks.length <= 3 ? 7 : tasks.length <= 6 ? 5.5 : 4;

    ordered.forEach(function(layout){
      var previous = cluster[cluster.length - 1];
      if(previous && layout.baseX - previous.baseX >= minimumGap){
        clusters.push(cluster);
        cluster = [];
      }
      cluster.push(layout);
    });
    if(cluster.length){
      clusters.push(cluster);
    }

    clusters.forEach(function(group){
      var center;
      var span;
      var start;
      var groupGap;

      if(group.length < 2){
        return;
      }
      center = group.reduce(function(total, layout){ return total + layout.baseX; }, 0) / group.length;
      groupGap = Math.min(minimumGap, 82 / (group.length - 1));
      span = groupGap * (group.length - 1);
      start = Math.min(Math.max(center - (span / 2), 9), 91 - span);
      group.forEach(function(layout, groupIndex){
        layout.x = start + (groupGap * groupIndex);
        layout.y = getArcYFromX(layout.x);
        layout.collision = groupIndex;
      });
    });

    return layouts;
  }

  function createCelestialArcMarker(layout, index){
    var task = layout.task;
    var theme = layout.theme;
    var lifecycle = getTaskLifecycleState(task);
    var marker = document.createElement("button");
    var body = createCelestialBody(theme);
    var number = createCelestialElement("celestial-arc-marker__number");
    var time = createCelestialElement("celestial-arc-marker__time");
    var detail = createCelestialElement("celestial-arc-marker__detail");
    var detailCategory = createCelestialElement("celestial-arc-marker__category");
    var detailTitle = document.createElement("strong");
    var detailMeta = document.createElement("small");
    var timeLabel = task.allDay ? "All day" : formatTimeDisplay(task.startTime);
    var lifecycleLabel = lifecycle === "completed" ? "Completed" : lifecycle === "in-progress" ? "In progress" : "Not started";

    marker.type = "button";
    marker.className = "celestial-arc-marker celestial-theme--" + theme.name + " is-" + lifecycle;
    marker.style.setProperty("--marker-x", layout.x + "%");
    marker.style.setProperty("--marker-y", layout.y + "%");
    marker.style.setProperty("--celestial-progress", String(theme.progress));
    marker.style.setProperty("--celestial-sketch-rotation", ((theme.progress * 120) - 60).toFixed(2) + "deg");
    marker.style.setProperty("--celestial-moon-shift", ((theme.progress * 14) - 7).toFixed(2) + "px");
    marker.style.setProperty("--marker-stagger", Math.min(index, 12) * 70 + "ms");
    marker.setAttribute("data-forge-task-id", task.id);
    marker.setAttribute("data-series-id", task.seriesId || task.id);
    marker.setAttribute("data-occurrence-date", task.date);
    marker.setAttribute("data-celestial-theme", theme.name);
    marker.setAttribute("data-celestial-body", theme.body);
    marker.setAttribute("data-celestial-source", task.allDay ? "allDay" : "startTime");
    marker.setAttribute("data-celestial-time", task.allDay ? "all-day" : String(task.startTime || ""));
    marker.setAttribute("data-celestial-timezone", theme.timezone);
    marker.setAttribute("data-forge-state", lifecycle);
    marker.setAttribute("aria-label", "Task " + (index + 1) + ", " + task.title + ", " + timeLabel + ", " + lifecycle.replace("-", " ") + ". Open in day planner from the shared trajectory.");
    if(task.allDay){
      marker.setAttribute("data-all-day-marker", "true");
    }
    if(layout.collision){
      marker.setAttribute("data-collision-lane", String(layout.collision));
    }

    body.setAttribute("aria-hidden", "true");
    number.textContent = String(index + 1).padStart(2, "0");
    number.setAttribute("aria-hidden", "true");
    time.textContent = timeLabel;
    time.setAttribute("aria-hidden", "true");
    detail.setAttribute("aria-hidden", "true");
    detailCategory.textContent = getTaskCategoryLabel(task) + " · " + lifecycleLabel;
    detailTitle.textContent = task.title;
    detailMeta.textContent = task.allDay ? "All day" : formatTimeDisplay(task.startTime) + " – " + formatTimeDisplay(task.endTime);
    detail.appendChild(detailCategory);
    detail.appendChild(detailTitle);
    detail.appendChild(detailMeta);
    marker.appendChild(body);
    marker.appendChild(number);
    marker.appendChild(time);
    marker.appendChild(detail);
    return marker;
  }

  function renderCelestialDayArc(tasks){
    var orbit;
    var timedCount;
    var allDayCount;
    var markerSize;
    var arcHeight;

    if(!refs.celestialArcCanvas || !refs.celestialArcMarkers){
      return;
    }

    Array.prototype.forEach.call(refs.celestialArcCanvas.querySelectorAll(".celestial-day-arc__orbit"), function(existingOrbit){
      existingOrbit.remove();
    });
    refs.celestialArcMarkers.innerHTML = "";
    markerSize = getCelestialMarkerSize(tasks.length);
    arcHeight = getCelestialArcHeight(tasks.length);
    refs.celestialDayArc.style.setProperty("--celestial-marker-size", markerSize + "px");
    refs.celestialDayArc.style.setProperty("--celestial-arc-height", arcHeight + "px");
    refs.celestialDayArc.setAttribute("data-task-count", String(tasks.length));
    refs.celestialDayArc.classList.toggle("is-empty", !tasks.length);
    if(refs.celestialArcEmpty){
      refs.celestialArcEmpty.hidden = Boolean(tasks.length);
    }
    orbit = createOrbitalPath();
    refs.celestialArcCanvas.insertBefore(orbit, refs.celestialArcMarkers);

    getCelestialArcLayout(tasks).forEach(function(layout, index){
      refs.celestialArcMarkers.appendChild(createCelestialArcMarker(layout, index));
    });

    timedCount = tasks.filter(function(task){ return !task.allDay; }).length;
    allDayCount = tasks.length - timedCount;
    refs.celestialArcSummary.textContent = tasks.length ?
      tasks.length + (tasks.length === 1 ? " task" : " tasks") + " · " + timedCount + " timed · " + allDayCount + " all-day" :
      "No scheduled moments yet";
  }

  function renderHeroCompletion(tasks){
    var orderedTasks;
    var completedTasks;
    var featuredTask;
    var featuredLifecycle;
    var stateName;
    var stateLabel;
    var eyebrow;
    var taskTitle;
    var taskMeta;

    if(!refs.heroCompletionStudio){
      return;
    }

    orderedTasks = tasks.slice().sort(function(a, b){
      if(a.allDay !== b.allDay){
        return a.allDay ? -1 : 1;
      }
      return minutesFromTime(a.startTime) - minutesFromTime(b.startTime);
    });
    completedTasks = orderedTasks.filter(function(task){ return task.done; });
    featuredTask = completedTasks[completedTasks.length - 1] || orderedTasks.find(function(task){
      return getTaskLifecycleState(task) === "in-progress";
    }) || orderedTasks[0] || null;
    featuredLifecycle = featuredTask ? getTaskLifecycleState(featuredTask) : "empty";

    if(completedTasks.length){
      stateName = "complete";
      stateLabel = "Checked off";
      eyebrow = "A small win, captured";
    } else if(featuredLifecycle === "in-progress"){
      stateName = "active";
      stateLabel = "In progress";
      eyebrow = "Making progress";
    } else if(featuredTask){
      stateName = "ready";
      stateLabel = "Up next";
      eyebrow = "Ready to begin";
    } else {
      stateName = "empty";
      stateLabel = "Fresh page";
      eyebrow = "A clean start";
    }

    taskTitle = featuredTask ? featuredTask.title : "Your next task will appear here";
    taskMeta = featuredTask ? getTaskCategoryLabel(featuredTask) + " · " + (featuredTask.allDay ? "All day" : formatTimeDisplay(featuredTask.startTime) + " – " + formatTimeDisplay(featuredTask.endTime)) : "Create a task and watch the first check find its place.";
    refs.heroCompletionStudio.setAttribute("data-completion-state", stateName);
    renderHeroCelestialClock();
    refs.heroCompletionDate.textContent = sameDay(state.selectedDate, stripTime(new Date())) ? "Today · " + WEEK_RANGE_FORMATTER.format(state.selectedDate) : WEEK_RANGE_FORMATTER.format(state.selectedDate);
    refs.heroCompletionCounter.textContent = completedTasks.length + " / " + orderedTasks.length;
    refs.heroCompletionState.textContent = stateLabel;
    refs.heroCompletionEyebrow.textContent = eyebrow;
    refs.heroCompletionTask.textContent = taskTitle;
    refs.heroCompletionMeta.textContent = taskMeta;
    refs.heroCompletionCard.setAttribute("aria-label", stateLabel + ": " + taskTitle + ". " + taskMeta);
    if(refs.heroCompletionAnnouncement.textContent !== stateLabel + ": " + taskTitle){
      refs.heroCompletionAnnouncement.textContent = stateLabel + ": " + taskTitle;
    }
  }

  function renderHeroCelestialClock(currentDate){
    var scene;

    if(!refs.heroCompletionStudio){
      return;
    }

    scene = getCurrentCelestialScene(currentDate);
    refs.heroCompletionStudio.setAttribute("data-celestial-theme", scene.theme.name);
    refs.heroCompletionStudio.setAttribute("data-celestial-body", scene.theme.body);
    refs.heroCompletionStudio.setAttribute("data-celestial-source", "currentTime");
    refs.heroCompletionStudio.setAttribute("data-celestial-time", scene.time);
    refs.heroCompletionStudio.setAttribute("data-celestial-timezone", scene.timezone);
    refs.heroCompletionStudio.setAttribute("data-celestial-side", scene.x < 50 ? "left" : "right");
    refs.heroCompletionStudio.style.setProperty("--hero-celestial-x", scene.x + "%");
    refs.heroCompletionStudio.style.setProperty("--hero-celestial-y", scene.y + "%");
    refs.heroCompletionStudio.style.setProperty("--hero-celestial-progress", (scene.theme.progress * 100).toFixed(3));
  }

  function renderForgeBlocks(tasks){
    if(!refs.taskForgeBlocks){
      return;
    }

    if(state.celestialCardObserver){
      state.celestialCardObserver.disconnect();
    }
    refs.taskForgeBlocks.innerHTML = "";
    refs.forgeDateLabel.textContent = FULL_DAY_FORMATTER.format(state.selectedDate);
    renderCelestialDayArc(tasks);
    observeCelestialCards();
  }

  function renderProductivityLab(visibleTasks){
    if(!refs.taskForgeBlocks){
      return;
    }

    var metrics = calculateLabMetrics(state.selectedDate);
    var visibleOccurrences = getTasksForDate(state.selectedDate, visibleTasks || getVisibleTasks());

    renderHeroCompletion(visibleOccurrences);
    refs.forgeFocusValue.textContent = metrics.focusEnergy + "%";
    setLabProgress(refs.forgeFocusFill, metrics.focusEnergy, "Focus energy");
    refs.forgeHeatValue.textContent = metrics.heatLabel;
    refs.forgeHeatSegments.innerHTML = "";
    for(var segmentIndex = 0; segmentIndex < 10; segmentIndex += 1){
      var segment = document.createElement("span");
      var heatTone = segmentIndex < 2 ? "cool" : segmentIndex < 4 ? "steady" : segmentIndex < 6 ? "warm" : segmentIndex < 8 ? "hot" : "critical";
      segment.setAttribute("data-segment", String(segmentIndex + 1));
      segment.setAttribute("data-heat-tone", heatTone);
      segment.setAttribute("title", "Workload level " + (segmentIndex + 1));
      segment.style.setProperty("--segment-index", String(segmentIndex + 1));
      if(segmentIndex < metrics.heatSegments){
        segment.classList.add("is-active");
      }
      refs.forgeHeatSegments.appendChild(segment);
    }

    renderForgeBlocks(visibleOccurrences);
  }

  function renderMiniMonth(){
    var monthStart = new Date(state.selectedDate.getFullYear(), state.selectedDate.getMonth(), 1, 12);
    var offset = (monthStart.getDay() + 6) % 7;
    var gridStart = addDays(monthStart, -offset);
    var currentWeek = getWeekDays().map(dateKey);

    refs.miniMonthLabel.textContent = MONTH_FORMATTER.format(monthStart);
    refs.miniMonthGrid.innerHTML = "";

    for(var i = 0; i < 42; i += 1){
      var cellDate = addDays(gridStart, i);
      var button = document.createElement("button");
      button.type = "button";
      button.className = "tasks-mini-day";
      button.textContent = cellDate.getDate();
      button.setAttribute("data-date", dateKey(cellDate));

      if(cellDate.getMonth() !== monthStart.getMonth()){
        button.classList.add("is-outside");
      }
      if(sameDay(cellDate, stripTime(new Date()))){
        button.classList.add("is-today");
      }
      if(sameDay(cellDate, state.selectedDate)){
        button.classList.add("is-selected");
      }
      if(currentWeek.indexOf(dateKey(cellDate)) !== -1){
        button.classList.add("is-in-week");
      }

      refs.miniMonthGrid.appendChild(button);
    }
  }

  function renderMonthView(visibleTasks){
    if(!refs.tasksMonthGrid){
      return;
    }

    var monthStart = new Date(state.anchorDate.getFullYear(), state.anchorDate.getMonth(), 1, 12);
    var gridStart = startOfMonthGrid(monthStart);
    var today = stripTime(new Date());
    refs.tasksMonthGrid.innerHTML = "";

    for(var index = 0; index < 42; index += 1){
      var cellDate = addDays(gridStart, index);
      var cellTasks = getTasksForDate(cellDate, visibleTasks);
      var cell = document.createElement("article");
      var dateButton = document.createElement("button");
      var taskStack = document.createElement("div");

      cell.className = "tasks-month-cell";
      cell.setAttribute("data-date", dateKey(cellDate));
      if(cellDate.getMonth() !== monthStart.getMonth()){
        cell.classList.add("is-outside");
      }
      if(sameDay(cellDate, today)){
        cell.classList.add("is-today");
      }
      if(sameDay(cellDate, state.selectedDate)){
        cell.classList.add("is-selected");
      }
      if(cellTasks.length){
        cell.classList.add("has-tasks");
      }

      dateButton.type = "button";
      dateButton.className = "tasks-month-date";
      dateButton.setAttribute("data-date", dateKey(cellDate));
      dateButton.setAttribute("aria-label", "Select " + FULL_DAY_FORMATTER.format(cellDate));
      dateButton.textContent = String(cellDate.getDate());
      cell.appendChild(dateButton);

      taskStack.className = "tasks-month-task-stack";
      cellTasks.slice(0, 3).forEach(function(task){
        var taskButton = document.createElement("button");
        taskButton.type = "button";
        taskButton.className = "tasks-month-task " + getTaskClass(task);
        applyTaskLifecycle(taskButton, task);
        taskButton.setAttribute("data-task-id", task.id);
        taskButton.setAttribute("data-series-id", task.seriesId || task.id);
        taskButton.setAttribute("data-occurrence-date", task.date);
        taskButton.setAttribute("data-repeat", normalizeRepeat(task.repeat));
        taskButton.innerHTML = "<span class=\"tasks-month-task-dot\" aria-hidden=\"true\"></span><span class=\"tasks-month-task-title\"></span>";
        taskButton.querySelector(".tasks-month-task-title").textContent = task.title;
        taskButton.title = task.title + (getRepeatLabel(task) ? " · Repeats " + getRepeatLabel(task).toLowerCase() : "");
        taskStack.appendChild(taskButton);
      });

      if(cellTasks.length > 3){
        var more = document.createElement("button");
        more.type = "button";
        more.className = "tasks-month-more";
        more.setAttribute("data-date", dateKey(cellDate));
        more.textContent = "+" + (cellTasks.length - 3) + " more";
        more.setAttribute("aria-label", "Show " + cellTasks.length + " tasks on " + FULL_DAY_FORMATTER.format(cellDate));
        taskStack.appendChild(more);
      }

      cell.appendChild(taskStack);
      refs.tasksMonthGrid.appendChild(cell);
    }
  }

  function renderWeekHeader(days){
    refs.tasksWeekdays.innerHTML = "";
    refs.tasksWeekdays.style.setProperty("--tasks-visible-days", String(days.length));

    var spacer = document.createElement("div");
    spacer.className = "tasks-weekday-spacer";
    refs.tasksWeekdays.appendChild(spacer);

    days.forEach(function(day){
      var button = document.createElement("button");
      button.type = "button";
      button.className = "tasks-day-head";
      button.setAttribute("data-date", dateKey(day));
      button.setAttribute("aria-label", "Show " + FULL_DAY_FORMATTER.format(day));
      button.innerHTML = "<small></small><strong></strong><span></span>";
      button.querySelector("small").textContent = DAY_NAME_FORMATTER.format(day);
      button.querySelector("strong").textContent = String(day.getDate()).padStart(2, "0");
      button.querySelector("span").textContent = day.toLocaleDateString("en-US", { month: "short" });

      if(sameDay(day, state.selectedDate)){
        button.classList.add("is-selected");
      }
      if(sameDay(day, stripTime(new Date()))){
        button.classList.add("is-today");
      }

      refs.tasksWeekdays.appendChild(button);
    });
  }

  function renderAllDayRow(days, visibleTasks){
    refs.tasksAllDayGrid.innerHTML = "";
    refs.tasksAllDayGrid.style.setProperty("--tasks-visible-days", String(days.length));

    days.forEach(function(day){
      var cell = document.createElement("div");
      cell.className = "tasks-all-day-cell";
      if(sameDay(day, state.selectedDate)){
        cell.classList.add("is-selected");
      }

      getTasksForDate(day, visibleTasks).filter(function(task){
        return task.allDay;
      }).forEach(function(task){
        var taskButton = document.createElement("button");
        taskButton.type = "button";
        taskButton.className = "tasks-all-day-task " + getTaskClass(task);
        applyTaskLifecycle(taskButton, task);
        taskButton.setAttribute("data-task-id", task.id);
        taskButton.setAttribute("data-series-id", task.seriesId || task.id);
        taskButton.setAttribute("data-occurrence-date", task.date);
        taskButton.innerHTML = "<span class=\"tasks-event-title\"></span>";
        taskButton.querySelector(".tasks-event-title").textContent = task.title;
        taskButton.title = task.notes || task.title;
        cell.appendChild(taskButton);
      });

      if(!cell.children.length){
        cell.innerHTML = "";
      }

      refs.tasksAllDayGrid.appendChild(cell);
    });
  }

  function renderTimeAxis(){
    refs.tasksTimeAxis.innerHTML = "";

    for(var hour = START_HOUR; hour < END_HOUR; hour += 1){
      var label = document.createElement("div");
      var date = new Date(2026, 0, 1, hour, 0, 0, 0);
      label.className = "tasks-axis-label";
      label.textContent = date.toLocaleTimeString("en-US", { hour: "numeric" });
      refs.tasksTimeAxis.appendChild(label);
    }
  }

  function buildOverlapLayout(tasks){
    if(!tasks.length){
      return [];
    }

    var sorted = tasks.slice().sort(function(a, b){
      if(a.startMinutes !== b.startMinutes){
        return a.startMinutes - b.startMinutes;
      }
      return a.endMinutes - b.endMinutes;
    });
    var groups = [];
    var group = [];
    var currentEnd = -1;

    sorted.forEach(function(task){
      if(!group.length || task.startMinutes < currentEnd){
        group.push(task);
        currentEnd = Math.max(currentEnd, task.endMinutes);
        return;
      }
      groups.push(group);
      group = [task];
      currentEnd = task.endMinutes;
    });

    if(group.length){
      groups.push(group);
    }

    groups.forEach(function(cluster){
      var active = [];
      var maxColumns = 1;

      cluster.forEach(function(task){
        active = active.filter(function(activeTask){
          return activeTask.endMinutes > task.startMinutes;
        });

        var used = active.map(function(activeTask){
          return activeTask.column;
        });
        var column = 0;
        while(used.indexOf(column) !== -1){
          column += 1;
        }
        task.column = column;
        active.push(task);
        maxColumns = Math.max(maxColumns, active.length, column + 1);
      });

      cluster.forEach(function(task){
        task.columns = maxColumns;
      });
    });

    return sorted;
  }

  function renderTimeline(days, visibleTasks){
    var gridWidth = refs.tasksGridArea.clientWidth || 1;
    var dayWidth = gridWidth / Math.max(days.length, 1);
    var innerGap = 8;
    var totalHeight = (END_HOUR - START_HOUR) * HOUR_HEIGHT;

    refs.tasksGridArea.style.height = totalHeight + "px";
    refs.tasksGridArea.style.setProperty("--tasks-visible-days", String(days.length));
    refs.tasksGridColumns.style.setProperty("--tasks-visible-days", String(days.length));
    refs.tasksGridColumns.innerHTML = "";
    refs.tasksGridEvents.innerHTML = "";

    days.forEach(function(day){
      var column = document.createElement("div");
      column.className = "tasks-grid-column";
      if(sameDay(day, state.selectedDate)){
        column.classList.add("is-selected");
      }
      if(sameDay(day, stripTime(new Date()))){
        column.classList.add("is-today");
      }
      refs.tasksGridColumns.appendChild(column);
    });

    days.forEach(function(day, dayIndex){
      var timedTasks = getTasksForDate(day, visibleTasks).filter(function(task){
        return !task.allDay;
      }).map(function(task){
        return {
          task: task,
          startMinutes: minutesFromTime(task.startTime),
          endMinutes: minutesFromTime(task.endTime)
        };
      }).filter(function(item){
        return item.startMinutes !== null && item.endMinutes !== null && item.endMinutes > item.startMinutes;
      });

      buildOverlapLayout(timedTasks).forEach(function(item){
        var startOffset = Math.max(item.startMinutes, START_HOUR * 60) - START_HOUR * 60;
        var endOffset = Math.min(item.endMinutes, END_HOUR * 60) - START_HOUR * 60;
        var top = (startOffset / 60) * HOUR_HEIGHT;
        var height = Math.max(((endOffset - startOffset) / 60) * HOUR_HEIGHT, 20);
        var usableDayWidth = dayWidth - 8;
        var columnWidth = (usableDayWidth - innerGap * (item.columns - 1)) / item.columns;
        var left = dayIndex * dayWidth + item.column * (columnWidth + innerGap) + 4;
        var event = document.createElement("button");
        event.type = "button";
        event.className = "tasks-timed-task " + getTaskClass(item.task);
        applyTaskLifecycle(event, item.task);
        event.setAttribute("data-task-id", item.task.id);
        event.style.left = left + "px";
        event.style.width = Math.max(columnWidth, 34) + "px";
        event.style.top = top + "px";
        event.style.height = height + "px";
        if(height <= (HOUR_HEIGHT / 2) + 1){
          event.classList.add("is-short-duration");
        }
        if(height >= HOUR_HEIGHT * 2){
          event.classList.add("is-long-duration");
        }
        if(height <= 28){
          event.classList.add("is-micro-duration");
        }
        event.setAttribute("data-series-id", item.task.seriesId || item.task.id);
        event.setAttribute("data-occurrence-date", item.task.date);
        event.innerHTML = "<small></small><strong></strong><span></span>";
        event.querySelector("small").textContent = getTaskCategoryLabel(item.task);
        event.querySelector("strong").textContent = item.task.title;
        event.querySelector("span").textContent = TIME_FORMATTER.format(getTaskStart(item.task)) + " - " + TIME_FORMATTER.format(getTaskEnd(item.task));
        event.title = item.task.title + " — " + TIME_FORMATTER.format(getTaskStart(item.task)) + " - " + TIME_FORMATTER.format(getTaskEnd(item.task));
        refs.tasksGridEvents.appendChild(event);
        fitTimedTaskCopy(event);
      });
    });

    renderNowLine(days);
  }

  function getRecommendedTimelineScrollTop(){
    var today = new Date();
    var todayInWeek = getWeekDays().some(function(day){
      return sameDay(day, stripTime(today));
    });
    var anchorHour = todayInWeek ? Math.max(today.getHours() - 1, 0) : 6;
    return Math.max((anchorHour - START_HOUR) * HOUR_HEIGHT, 0);
  }

  function autoScrollTimeline(force){
    if(!refs.tasksTimelineScroll){
      return;
    }
    if(!force && state.timelineScrollInitialized){
      return;
    }
    refs.tasksTimelineScroll.scrollTop = getRecommendedTimelineScrollTop();
    state.timelineScrollInitialized = true;
  }

  function renderNowLine(days){
    var today = new Date();
    var nowMinutes = today.getHours() * 60 + today.getMinutes();
    var dayIndex = days.findIndex(function(day){
      return sameDay(day, stripTime(today));
    });

    if(dayIndex === -1 || nowMinutes < START_HOUR * 60 || nowMinutes > END_HOUR * 60){
      refs.tasksNowLine.hidden = true;
      return;
    }

    refs.tasksNowLine.hidden = false;
    refs.tasksNowLine.style.top = ((nowMinutes - START_HOUR * 60) / 60) * HOUR_HEIGHT + "px";
  }

  function fitTimedTaskCopy(eventCard){
    var title = eventCard.querySelector("strong");
    var label = eventCard.querySelector("small");
    var meta = eventCard.querySelector("span");
    var titleFontSize;
    var labelFontSize;
    var metaFontSize;
    var attempts = 0;
    var minFontSize = 8.5;

    if(!title){
      return;
    }

    eventCard.classList.remove("is-compact", "is-tight", "is-micro");
    title.style.fontSize = "";
    title.style.lineHeight = "";
    if(label){
      label.style.display = "";
      label.style.fontSize = "";
      label.style.lineHeight = "";
    }
    if(meta){
      meta.style.display = "";
      meta.style.fontSize = "";
      meta.style.lineHeight = "";
    }

    if(eventCard.classList.contains("is-short-duration")){
      eventCard.classList.add("is-compact");
      return;
    }

    if(eventCard.scrollHeight > eventCard.clientHeight){
      eventCard.classList.add("is-compact");
    }

    titleFontSize = parseFloat(window.getComputedStyle(title).fontSize);
    labelFontSize = label ? parseFloat(window.getComputedStyle(label).fontSize) : 0;
    metaFontSize = meta ? parseFloat(window.getComputedStyle(meta).fontSize) : 0;

    while(eventCard.scrollHeight > eventCard.clientHeight && attempts < 14){
      titleFontSize -= 0.5;
      title.style.fontSize = Math.max(titleFontSize, minFontSize) + "px";
      title.style.lineHeight = "1.02";
      if(label){
        labelFontSize -= 0.25;
        label.style.fontSize = Math.max(labelFontSize, 7) + "px";
        label.style.lineHeight = "1";
      }
      if(meta){
        metaFontSize -= 0.25;
        meta.style.fontSize = Math.max(metaFontSize, 7.5) + "px";
        meta.style.lineHeight = "1";
      }
      attempts += 1;
    }

    attempts = 0;
    while(title.scrollWidth > title.clientWidth && titleFontSize > minFontSize && attempts < 12){
      titleFontSize -= 0.5;
      title.style.fontSize = Math.max(titleFontSize, minFontSize) + "px";
      attempts += 1;
    }

    attempts = 0;
    while(meta && meta.scrollWidth > meta.clientWidth && metaFontSize > 8 && attempts < 12){
      metaFontSize -= 0.5;
      meta.style.fontSize = Math.max(metaFontSize, 8) + "px";
      attempts += 1;
    }
  }

  function createTaskListItem(task, options){
    options = options || {};
    var item = document.createElement("article");
    var start = getTaskStart(task);
    var timeMeta = task.allDay ? "All day" : TIME_FORMATTER.format(start) + " - " + TIME_FORMATTER.format(getTaskEnd(task));
    item.className = "tasks-list-item " + getTaskClass(task);
    applyTaskLifecycle(item, task);

    item.innerHTML = [
      '<button type="button" class="tasks-list-check" data-action="toggle"></button>',
      '<div class="tasks-list-copy">',
      '<strong></strong>',
      '<div class="tasks-list-meta"></div>',
      '<p></p>',
      '</div>',
      '<div class="tasks-list-actions">',
      options.allowEdit ? '<button type="button" class="tasks-edit-btn" data-action="edit" aria-label="Edit task"><span class="icon-edit2"></span></button>' : '',
      '<button type="button" class="tasks-delete-btn" data-action="delete" aria-label="Delete task"><span class="icon-bin"></span></button>',
      '</div>'
    ].join("");

    item.setAttribute("data-task-id", task.id);
    item.setAttribute("data-series-id", task.seriesId || task.id);
    item.setAttribute("data-occurrence-date", task.date);
    item.setAttribute("data-repeat", normalizeRepeat(task.repeat));
    item.querySelector("strong").textContent = task.title;
    if(task.notes){
      item.querySelector("p").textContent = task.notes;
    } else {
      item.querySelector("p").remove();
    }

    var check = item.querySelector(".tasks-list-check");
    check.innerHTML = task.done ? '<span class="icon-checkbox-checked"></span>' : '<span class="icon-checkbox-unchecked"></span>';
    if(task.done){
      check.classList.add("is-active");
    }

    var meta = item.querySelector(".tasks-list-meta");
    meta.appendChild(createPill(timeMeta, task));
    meta.appendChild(createPill(getTaskCategoryLabel(task), task));
    if(getRepeatLabel(task)){
      var repeatPill = createPill(getRepeatLabel(task), task);
      repeatPill.classList.add("tasks-repeat-badge");
      repeatPill.setAttribute("data-repeat", normalizeRepeat(task.repeat));
      meta.appendChild(repeatPill);
    }
    if(options.showDate !== false){
      meta.appendChild(createPill(FULL_DAY_FORMATTER.format(parseDateKey(task.date)), task));
    }

    return item;
  }

  function createPill(text, task){
    var pill = document.createElement("span");
    pill.className = "tasks-list-pill " + getTaskClass(task);
    pill.textContent = text;
    return pill;
  }

  function renderLists(visibleTasks){
    var selectedTasks = getTasksForDate(state.selectedDate, visibleTasks);

    refs.selectedDayTitle.textContent = FULL_DAY_FORMATTER.format(state.selectedDate);
    refs.selectedDayList.innerHTML = "";

    if(!selectedTasks.length){
      refs.selectedDayList.innerHTML = '<div class="tasks-empty">No tasks are scheduled for the selected day yet. Use the form to add a timed block or an all-day task.</div>';
    } else {
      selectedTasks.forEach(function(task){
        refs.selectedDayList.appendChild(createTaskListItem(task, { showDate: false, allowEdit: true }));
      });
    }
  }

  function syncViewUI(){
    var labels = {
      day: "Day View",
      week: "Week View",
      month: "Month View"
    };
    var activeTab = null;

    refs.plannerPanel.classList.toggle("is-view-day", state.view === "day");
    refs.plannerPanel.classList.toggle("is-view-week", state.view === "week");
    refs.plannerPanel.classList.toggle("is-view-month", state.view === "month");
    refs.tasksScheduleView.hidden = state.view === "month";
    refs.tasksMonthView.hidden = state.view !== "month";
    refs.tasksViewKicker.textContent = labels[state.view];

    Array.prototype.forEach.call(refs.taskViewTabs, function(tab){
      var isActive = tab.getAttribute("data-view") === state.view;
      tab.classList.toggle("is-active", isActive);
      tab.setAttribute("aria-selected", String(isActive));
      tab.setAttribute("tabindex", isActive ? "0" : "-1");
      tab.removeAttribute("aria-current");
      if(isActive){
        activeTab = tab;
      }
    });

    if(activeTab){
      refs.tasksCalendarViewport.setAttribute("aria-labelledby", activeTab.id);
    }

    refs.prevWeekBtn.setAttribute("aria-label", "Previous " + state.view);
    refs.nextWeekBtn.setAttribute("aria-label", "Next " + state.view);
  }

  function animateCalendarView(){
    if(!refs.tasksCalendarViewport){
      return;
    }
    refs.tasksCalendarViewport.classList.remove("is-view-entering");
    void refs.tasksCalendarViewport.offsetWidth;
    refs.tasksCalendarViewport.classList.add("is-view-entering");
    window.setTimeout(function(){
      refs.tasksCalendarViewport.classList.remove("is-view-entering");
    }, 420);
  }

  function setCalendarView(view, options){
    if(["day", "week", "month"].indexOf(view) === -1){
      return;
    }
    options = options || {};
    if(state.view === view && !options.force){
      return;
    }
    state.view = view;
    state.anchorDate = stripTime(state.selectedDate || state.anchorDate);
    state.timelineScrollInitialized = false;
    renderPlanner();
    animateCalendarView();
    if(state.view !== "month"){
      window.requestAnimationFrame(function(){
        autoScrollTimeline(true);
      });
    }
  }

  function renderPlanner(){
    var visibleTasks = getVisibleTasks();
    var days;

    syncViewUI();
    if(state.view === "month"){
      refs.weekRangeLabel.textContent = MONTH_FORMATTER.format(state.anchorDate);
      renderMonthView(visibleTasks);
    } else {
      days = getVisibleDays();
      refs.weekRangeLabel.textContent = state.view === "day" ? FULL_DAY_FORMATTER.format(days[0]) : getWeekRangeLabel(days);
      renderWeekHeader(days);
      renderAllDayRow(days, visibleTasks);
      renderTimeAxis();
      renderTimeline(days, visibleTasks);
    }
    renderMiniMonth();
    renderLists(visibleTasks);
    updateSummary();
    renderProductivityLab(visibleTasks);
    syncNotificationUI();
  }

  function scrollPlannerIntoView(){
    document.getElementById("section-planner").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleCreateTask(event){
    event.preventDefault();

    var title = refs.taskTitle.value.trim();
    var date = refs.taskDate.value;
    var allDay = refs.taskAllDay.checked;
    var startTime = refs.taskStartTime.value;
    var endTime = refs.taskEndTime.value;
    var repeat = normalizeRepeat(refs.taskRepeat ? refs.taskRepeat.value : "none");
    var repeatInterval = normalizeRepeatInterval(refs.taskRepeatInterval ? refs.taskRepeatInterval.value : 1);
    var repeatUnit = normalizeRepeatUnit(refs.taskRepeatUnit ? refs.taskRepeatUnit.value : "days");
    var lane = normalizeLane(refs.taskLane.value);
    var taskType = normalizeTaskType(refs.taskType.value, lane);

    if(!title || !date){
      showToast("Task not saved", "A task title and date are required.");
      return;
    }

    if(repeat === "custom" && !isValidRepeatInterval(refs.taskRepeatInterval.value)){
      syncRepeatUI();
      refs.taskRepeatInterval.reportValidity();
      showToast("Task not saved", "The repeat interval must be a whole number from 1 to 30.");
      return;
    }

    if(!allDay){
      if(!startTime || !endTime){
        showToast("Task not saved", "Timed tasks need both a start time and an end time.");
        return;
      }
      if(minutesFromTime(endTime) <= minutesFromTime(startTime)){
        showToast("Task not saved", "The end time must be later than the start time.");
        return;
      }
    }

    var existingTask = state.editingTaskId ? getTaskById(state.editingTaskId) : null;
    var isEditing = Boolean(existingTask);
    var task = {
      id: existingTask ? existingTask.id : createId(),
      title: title,
      date: date,
      allDay: allDay,
      startTime: allDay ? "" : startTime,
      endTime: allDay ? "" : endTime,
      lane: lane,
      taskType: taskType,
      reminder: refs.taskReminder.checked,
      notes: refs.taskNotes.value.trim(),
      repeat: repeat,
      repeatInterval: repeatInterval,
      repeatUnit: repeatUnit,
      done: existingTask ? existingTask.done : false,
      completedDates: existingTask ? (existingTask.completedDates || []).slice() : [],
      createdAt: existingTask ? existingTask.createdAt : Date.now()
    };

    if(existingTask){
      state.tasks = state.tasks.map(function(entry){
        return entry.id === existingTask.id ? task : entry;
      });
    } else {
      state.tasks.push(task);
    }
    saveTasks();
    state.anchorDate = parseDateKey(task.date);
    state.selectedDate = parseDateKey(task.date);
    clearEditingState();
    refs.taskForm.reset();
    setDefaultFormValues(state.selectedDate);
    renderPlanner();
    checkTaskReminders();
    showToast(isEditing ? "Task updated" : "Task saved", isEditing ? task.title + " has been updated." : task.title + " has been added to the planner.");
    refs.taskSubmitBtn.classList.add("is-lab-saved");
    refs.taskSubmitBtn.textContent = isEditing ? "Task Updated" : "Task Forged";
    window.setTimeout(function(){
      refs.taskSubmitBtn.classList.remove("is-lab-saved");
      renderTaskFormMode();
    }, 1000);
    scrollPlannerIntoView();
  }

  function updateTask(taskId, updater){
    state.tasks = state.tasks.map(function(task){
      return task.id === taskId ? updater(task) : task;
    });
    saveTasks();
    renderPlanner();
  }

  function toggleTaskCompletion(taskId, occurrenceDateKey){
    var completedNow = false;

    state.tasks = state.tasks.map(function(task){
      var completedDates;
      var isOneTime;
      var alreadyDone;

      if(task.id !== taskId){
        return task;
      }

      completedDates = Array.isArray(task.completedDates) ? task.completedDates.slice() : [];
      isOneTime = normalizeRepeat(task.repeat) === "none";
      alreadyDone = completedDates.indexOf(occurrenceDateKey) !== -1 || (isOneTime && Boolean(task.done));

      if(alreadyDone){
        completedDates = completedDates.filter(function(entry){
          return entry !== occurrenceDateKey;
        });
      } else {
        completedDates.push(occurrenceDateKey);
        completedNow = true;
      }

      return Object.assign({}, task, {
        done: isOneTime ? !alreadyDone : task.done,
        completedDates: completedDates
      });
    });

    saveTasks();
    renderPlanner();
    if(completedNow){
      runCompletionFeedback(taskId, occurrenceDateKey);
    }
  }

  function runCompletionFeedback(taskId, occurrenceDateKey){
    var matches = document.querySelectorAll('[data-series-id="' + taskId + '"][data-occurrence-date="' + occurrenceDateKey + '"]');
    document.body.classList.remove("is-task-completing");
    void document.body.offsetWidth;
    document.body.classList.add("is-task-completing");
    Array.prototype.forEach.call(matches, function(match){
      match.classList.add("just-completed");
    });

    if(state.completionFeedbackTimer){
      window.clearTimeout(state.completionFeedbackTimer);
    }
    state.completionFeedbackTimer = window.setTimeout(function(){
      document.body.classList.remove("is-task-completing");
      Array.prototype.forEach.call(document.querySelectorAll(".just-completed"), function(match){
        match.classList.remove("just-completed");
      });
    }, 900);
  }

  function deleteTask(taskId){
    var taskToDelete = getTaskById(taskId);
    state.tasks = state.tasks.filter(function(task){
      return task.id !== taskId;
    });
    if(state.editingTaskId === taskId){
      clearEditingState();
      refs.taskForm.reset();
      setDefaultFormValues(state.selectedDate);
    }
    saveTasks();
    renderPlanner();
    showToast("Task deleted", taskToDelete && normalizeRepeat(taskToDelete.repeat) !== "none" ?
      "The repeating task series has been removed from the planner." :
      "The task has been removed from the planner.");
  }

  function handleListAction(event){
    var actionButton = event.target.closest("[data-action]");
    if(!actionButton){
      return;
    }

    var item = event.target.closest("[data-task-id]");
    if(!item){
      return;
    }

    var taskId = item.getAttribute("data-series-id") || item.getAttribute("data-task-id");
    var occurrenceDateKey = item.getAttribute("data-occurrence-date");
    var action = actionButton.getAttribute("data-action");

    if(action === "toggle"){
      toggleTaskCompletion(taskId, occurrenceDateKey);
      return;
    }

    if(action === "edit"){
      enterEditMode(taskId);
      return;
    }

    if(action === "delete"){
      deleteTask(taskId);
    }
  }

  function handleWeekdaySelection(event){
    var button = event.target.closest("[data-date]");
    if(!button){
      return;
    }

    var nextDate = parseDateKey(button.getAttribute("data-date"));
    if(!nextDate){
      return;
    }

    state.selectedDate = nextDate;
    state.anchorDate = nextDate;
    renderPlanner();
  }

  function handleTaskSelect(event){
    var taskButton = event.target.closest("[data-task-id]");
    var occurrenceDate;
    if(!taskButton){
      return;
    }

    occurrenceDate = parseDateKey(taskButton.getAttribute("data-occurrence-date"));
    if(!occurrenceDate){
      occurrenceDate = parseDateKey(taskButton.getAttribute("data-date"));
    }
    if(!occurrenceDate){
      return;
    }

    state.selectedDate = occurrenceDate;
    state.anchorDate = occurrenceDate;
    renderPlanner();
  }

  function handleMonthSelection(event){
    if(event.target.closest("[data-task-id]")){
      handleTaskSelect(event);
      return;
    }
    handleWeekdaySelection(event);
  }

  function findRenderedTaskElement(taskId, seriesId, occurrenceDateKey){
    var candidates = document.querySelectorAll("#tasksCalendarViewport [data-task-id][data-occurrence-date]");
    return Array.prototype.find.call(candidates, function(candidate){
      return candidate.getAttribute("data-occurrence-date") === occurrenceDateKey &&
        (candidate.getAttribute("data-task-id") === taskId || candidate.getAttribute("data-series-id") === seriesId);
    }) || null;
  }

  function handleForgeTaskSelect(event){
    var block = event.target.closest("[data-forge-task-id][data-occurrence-date]");
    var occurrenceDate;
    var taskId;
    var seriesId;
    var reduceMotion;

    if(!block){
      return;
    }

    occurrenceDate = parseDateKey(block.getAttribute("data-occurrence-date"));
    if(!occurrenceDate){
      return;
    }
    taskId = block.getAttribute("data-forge-task-id");
    seriesId = block.getAttribute("data-series-id") || taskId.split("::")[0];
    reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    state.selectedDate = occurrenceDate;
    state.anchorDate = occurrenceDate;
    state.view = "day";
    state.timelineScrollInitialized = false;
    renderPlanner();
    animateCalendarView();

    window.requestAnimationFrame(function(){
      var target = findRenderedTaskElement(taskId, seriesId, dateKey(occurrenceDate));
      var planner = document.getElementById("section-planner");
      if(planner){
        planner.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      }
      if(!target){
        return;
      }
      target.classList.add("is-forge-highlight");
      target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center", inline: "nearest" });
      if(state.forgeHighlightTimer){
        window.clearTimeout(state.forgeHighlightTimer);
      }
      state.forgeHighlightTimer = window.setTimeout(function(){
        target.classList.remove("is-forge-highlight");
      }, reduceMotion ? 80 : 1900);
    });
  }

  function resetCelestialPointer(block){
    if(!block){
      return;
    }
    block.style.removeProperty("--celestial-tilt-x");
    block.style.removeProperty("--celestial-tilt-y");
    block.style.removeProperty("--celestial-shift-x");
    block.style.removeProperty("--celestial-shift-y");
    block.style.removeProperty("--celestial-scene-x");
    block.style.removeProperty("--celestial-scene-y");
    block.style.removeProperty("--celestial-body-x");
    block.style.removeProperty("--celestial-body-y");
    block.style.removeProperty("--celestial-glass-x");
    block.style.removeProperty("--celestial-glass-y");
    block.classList.remove("is-celestial-pointed");
  }

  function canUseCelestialPointer(){
    return window.matchMedia &&
      window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      window.innerWidth >= 768;
  }

  function updateCelestialPointer(){
    var block = state.celestialPointerTarget;
    var pointer = state.celestialPointerEvent;
    var rect;
    var normalizedX;
    var normalizedY;

    state.celestialPointerFrame = null;
    if(!block || !pointer || !document.documentElement.contains(block) || !canUseCelestialPointer()){
      resetCelestialPointer(block);
      return;
    }

    rect = block.getBoundingClientRect();
    normalizedX = Math.min(Math.max((pointer.clientX - rect.left) / Math.max(rect.width, 1), 0), 1) - 0.5;
    normalizedY = Math.min(Math.max((pointer.clientY - rect.top) / Math.max(rect.height, 1), 0), 1) - 0.5;
    block.style.setProperty("--celestial-tilt-x", (-normalizedY * 5).toFixed(2) + "deg");
    block.style.setProperty("--celestial-tilt-y", (normalizedX * 6).toFixed(2) + "deg");
    block.style.setProperty("--celestial-shift-x", (normalizedX * 8).toFixed(2) + "px");
    block.style.setProperty("--celestial-shift-y", (normalizedY * 6).toFixed(2) + "px");
    block.style.setProperty("--celestial-scene-x", (-normalizedX * 3).toFixed(2) + "px");
    block.style.setProperty("--celestial-scene-y", (-normalizedY * 2).toFixed(2) + "px");
    block.style.setProperty("--celestial-body-x", (normalizedX * 5.5).toFixed(2) + "px");
    block.style.setProperty("--celestial-body-y", (normalizedY * 4.5).toFixed(2) + "px");
    block.style.setProperty("--celestial-glass-x", (normalizedX * 1.4).toFixed(2) + "px");
    block.style.setProperty("--celestial-glass-y", (normalizedY * 1.1).toFixed(2) + "px");
    block.classList.add("is-celestial-pointed");
  }

  function handleCelestialPointerMove(event){
    var block = event.target.closest(".celestial-task-card");

    if(!block || !canUseCelestialPointer()){
      return;
    }
    if(state.celestialPointerTarget && state.celestialPointerTarget !== block){
      resetCelestialPointer(state.celestialPointerTarget);
    }
    state.celestialPointerTarget = block;
    state.celestialPointerEvent = { clientX: event.clientX, clientY: event.clientY };
    if(!state.celestialPointerFrame){
      state.celestialPointerFrame = window.requestAnimationFrame(updateCelestialPointer);
    }
  }

  function handleCelestialPointerOut(event){
    var block = event.target.closest(".celestial-task-card");

    if(!block || (event.relatedTarget && block.contains(event.relatedTarget))){
      return;
    }
    resetCelestialPointer(block);
    if(state.celestialPointerTarget === block){
      state.celestialPointerTarget = null;
      state.celestialPointerEvent = null;
    }
  }

  function observeCelestialCards(){
    var cards;
    var observed;

    if(!refs.taskForgeBlocks){
      return;
    }
    cards = refs.taskForgeBlocks.querySelectorAll(".celestial-task-card");
    observed = Array.prototype.slice.call(cards);
    if(refs.celestialDayArc){
      observed.push(refs.celestialDayArc);
    }
    if(!("IntersectionObserver" in window)){
      observed.forEach(function(element){
        element.classList.add("is-celestial-visible");
      });
      return;
    }

    if(!state.celestialCardObserver){
      state.celestialCardObserver = new IntersectionObserver(function(entries){
        entries.forEach(function(entry){
          entry.target.classList.toggle("is-celestial-visible", entry.isIntersecting);
        });
      }, { rootMargin: "160px 0px", threshold: 0.04 });
    }

    observed.forEach(function(element){
      state.celestialCardObserver.observe(element);
    });
  }

  function attachEvents(){
    refs.taskForm.addEventListener("submit", handleCreateTask);
    refs.taskForm.addEventListener("reset", function(){
      window.setTimeout(function(){
        clearEditingState();
        setDefaultFormValues(state.selectedDate);
      }, 0);
    });

    refs.taskDateTrigger.addEventListener("click", function(){
      if(state.datePicker.isOpen){
        closeDatePicker(true);
        return;
      }
      openDatePicker();
    });
    refs.dayTypeOptions.addEventListener("click", function(event){
      var button = event.target.closest("[data-day-type]");
      var selectedType;
      if(!button){
        return;
      }

      selectedType = button.getAttribute("data-day-type");
      if(!DAY_TYPE_META[selectedType]){
        return;
      }

      state.dayTypes[getTodayDayTypeKey()] = selectedType;
      saveDayTypes();
      renderDayType();
      renderProductivityLab(getVisibleTasks());
      showToast("Day category saved", DAY_TYPE_META[selectedType].message);
    });
    if(refs.taskRepeat){
      refs.taskRepeat.addEventListener("change", syncRepeatUI);
    }
    if(refs.taskRepeatOptions){
      refs.taskRepeatOptions.addEventListener("click", function(event){
        var button = event.target.closest("[data-repeat]");
        if(!button){
          return;
        }

        refs.taskRepeat.value = button.getAttribute("data-repeat");
        syncRepeatUI();
      });
    }
    if(refs.taskRepeatInterval){
      refs.taskRepeatInterval.addEventListener("input", syncRepeatUI);
    }
    if(refs.taskRepeatUnit){
      refs.taskRepeatUnit.addEventListener("change", syncRepeatUI);
    }
    refs.taskLane.addEventListener("change", function(){
      syncTaskTypeOptions();
    });
    refs.taskAllDay.addEventListener("change", updateTimeFields);
    refs.taskStartTimeTrigger.addEventListener("click", function(){
      openTimePicker("start");
    });
    refs.taskEndTimeTrigger.addEventListener("click", function(){
      openTimePicker("end");
    });
    refs.taskSearch.addEventListener("input", function(event){
      state.query = event.target.value.trim().toLowerCase();
      renderPlanner();
    });

    refs.taskViewSwitch.addEventListener("click", function(event){
      var tab = event.target.closest("[data-view]");
      if(!tab){
        return;
      }
      setCalendarView(tab.getAttribute("data-view"));
    });
    refs.taskViewSwitch.addEventListener("keydown", function(event){
      if(event.key !== "ArrowLeft" && event.key !== "ArrowRight"){
        return;
      }
      var tabs = Array.prototype.slice.call(refs.taskViewTabs);
      var currentIndex = tabs.indexOf(document.activeElement);
      if(currentIndex === -1){
        return;
      }
      event.preventDefault();
      var direction = event.key === "ArrowRight" ? 1 : -1;
      var nextTab = tabs[(currentIndex + direction + tabs.length) % tabs.length];
      nextTab.focus();
      setCalendarView(nextTab.getAttribute("data-view"));
    });

    refs.prevWeekBtn.addEventListener("click", function(){
      state.anchorDate = getPeriodStep(-1);
      state.selectedDate = state.anchorDate;
      renderPlanner();
      animateCalendarView();
    });

    refs.nextWeekBtn.addEventListener("click", function(){
      state.anchorDate = getPeriodStep(1);
      state.selectedDate = state.anchorDate;
      renderPlanner();
      animateCalendarView();
    });

    refs.todayWeekBtn.addEventListener("click", function(){
      state.anchorDate = stripTime(new Date());
      state.selectedDate = stripTime(new Date());
      renderPlanner();
      animateCalendarView();
      if(state.view !== "month"){
        autoScrollTimeline(true);
      }
    });

    refs.notificationPermissionBtn.addEventListener("click", requestNotificationPermission);
    refs.taskDatePrev.addEventListener("click", function(){
      state.datePicker.monthAnchor = new Date(state.datePicker.monthAnchor.getFullYear(), state.datePicker.monthAnchor.getMonth() - 1, 1, 12);
      renderDatePicker();
    });
    refs.taskDateNext.addEventListener("click", function(){
      state.datePicker.monthAnchor = new Date(state.datePicker.monthAnchor.getFullYear(), state.datePicker.monthAnchor.getMonth() + 1, 1, 12);
      renderDatePicker();
    });
    refs.taskDateToday.addEventListener("click", function(){
      selectDate(stripTime(new Date()));
    });
    refs.taskDateClose.addEventListener("click", function(){
      closeDatePicker(true);
    });
    refs.taskDateCalendar.addEventListener("click", function(event){
      var dayButton = event.target.closest("[data-date]");
      if(!dayButton){
        return;
      }
      var selectedDate = parseDateKey(dayButton.getAttribute("data-date"));
      if(selectedDate){
        selectDate(selectedDate);
      }
    });
    refs.timePickerHourButton.addEventListener("click", function(){
      state.timePicker.mode = "hour";
      renderTimePicker();
    });
    refs.timePickerMinuteButton.addEventListener("click", function(){
      state.timePicker.mode = "minute";
      renderTimePicker();
    });
    refs.timePickerAmButton.addEventListener("click", function(){
      state.timePicker.period = "AM";
      renderTimePicker();
    });
    refs.timePickerPmButton.addEventListener("click", function(){
      state.timePicker.period = "PM";
      renderTimePicker();
    });
    refs.timePickerClose.addEventListener("click", function(){
      closeTimePicker(true);
    });
    refs.timePickerCancel.addEventListener("click", function(){
      closeTimePicker(true);
    });
    refs.timePickerApply.addEventListener("click", applyTimePicker);
    refs.timePickerDialRing.addEventListener("click", handleDialSelection);
    refs.timePickerModal.addEventListener("click", function(event){
      var quickMinute = event.target.closest("[data-quick-minute]");
      if(quickMinute){
        state.timePicker.mode = "minute";
        state.timePicker.minute = Number(quickMinute.getAttribute("data-quick-minute"));
        renderTimePicker();
        return;
      }

      if(event.target === refs.timePickerModal){
        closeTimePicker(true);
      }
    });
    refs.miniMonthGrid.addEventListener("click", handleWeekdaySelection);
    refs.tasksWeekdays.addEventListener("click", handleWeekdaySelection);
    refs.tasksAllDayGrid.addEventListener("click", handleTaskSelect);
    refs.tasksGridEvents.addEventListener("click", handleTaskSelect);
    refs.tasksMonthGrid.addEventListener("click", handleMonthSelection);
    refs.selectedDayList.addEventListener("click", handleListAction);
    refs.taskForgeBlocks.addEventListener("click", handleForgeTaskSelect);
    refs.celestialArcMarkers.addEventListener("click", handleForgeTaskSelect);
    refs.taskForgeBlocks.addEventListener("pointermove", handleCelestialPointerMove);
    refs.taskForgeBlocks.addEventListener("pointerout", handleCelestialPointerOut);
    refs.taskForgeBlocks.addEventListener("pointercancel", handleCelestialPointerOut);

    window.addEventListener("resize", function(){
      renderPlanner();
      renderDatePicker();
      positionTimePicker();
    });
    document.addEventListener("click", function(event){
      if(state.datePicker.isOpen && !refs.taskDateField.contains(event.target)){
        closeDatePicker(false);
      }
    });
    document.addEventListener("visibilitychange", function(){
      if(document.visibilityState === "visible"){
        renderPlanner();
        checkTaskReminders();
      }
    });
    document.addEventListener("keydown", function(event){
      if(event.key === "Escape"){
        if(state.timePicker.isOpen){
          event.preventDefault();
          closeTimePicker(true);
        } else if(state.datePicker.isOpen){
          event.preventDefault();
          closeDatePicker(true);
        }
      }
    });
  }

  function cacheRefs(){
    refs.taskForm = document.getElementById("taskForm");
    refs.taskFormEditing = document.getElementById("taskFormEditing");
    refs.taskSubmitBtn = document.getElementById("taskSubmitBtn");
    refs.taskResetBtn = document.getElementById("taskResetBtn");
    refs.dayTypeDateLabel = document.getElementById("dayTypeDateLabel");
    refs.dayTypeOptions = document.getElementById("dayTypeOptions");
    refs.dayTypeMessage = document.getElementById("dayTypeMessage");
    refs.taskTitle = document.getElementById("taskTitle");
    refs.taskDateField = document.getElementById("taskDateField");
    refs.taskDate = document.getElementById("taskDate");
    refs.taskDateTrigger = document.getElementById("taskDateTrigger");
    refs.taskDateValue = document.getElementById("taskDateValue");
    refs.taskDatePopover = document.getElementById("taskDatePopover");
    refs.taskDateLabel = document.getElementById("taskDateLabel");
    refs.taskDatePrev = document.getElementById("taskDatePrev");
    refs.taskDateNext = document.getElementById("taskDateNext");
    refs.taskDateCalendar = document.getElementById("taskDateCalendar");
    refs.taskDateToday = document.getElementById("taskDateToday");
    refs.taskDateClose = document.getElementById("taskDateClose");
    refs.taskLane = document.getElementById("taskLane");
    refs.taskTypeField = document.getElementById("taskTypeField");
    refs.taskTypeLabel = document.getElementById("taskTypeLabel");
    refs.taskType = document.getElementById("taskType");
    refs.taskRepeat = document.getElementById("taskRepeat");
    refs.taskRepeatOptions = document.getElementById("taskRepeatOptions");
    refs.taskRepeatSummary = document.getElementById("taskRepeatSummary");
    refs.taskRepeatHint = document.getElementById("taskRepeatHint");
    refs.taskRepeatCustom = document.getElementById("taskRepeatCustom");
    refs.taskRepeatInterval = document.getElementById("taskRepeatInterval");
    refs.taskRepeatUnit = document.getElementById("taskRepeatUnit");
    refs.taskAllDay = document.getElementById("taskAllDay");
    refs.taskStartTime = document.getElementById("taskStartTime");
    refs.taskEndTime = document.getElementById("taskEndTime");
    refs.taskStartTimeTrigger = document.getElementById("taskStartTimeTrigger");
    refs.taskEndTimeTrigger = document.getElementById("taskEndTimeTrigger");
    refs.taskStartTimeValue = document.getElementById("taskStartTimeValue");
    refs.taskEndTimeValue = document.getElementById("taskEndTimeValue");
    refs.taskReminder = document.getElementById("taskReminder");
    refs.taskNotes = document.getElementById("taskNotes");
    refs.taskTimeGrid = document.getElementById("taskTimeGrid");
    refs.taskSearch = document.getElementById("taskSearch");
    refs.plannerPanel = document.querySelector(".tasks-panel--planner");
    refs.taskViewSwitch = document.querySelector(".tasks-view-switch");
    refs.taskViewTabs = document.querySelectorAll(".tasks-view-tab[data-view]");
    refs.tasksViewKicker = document.getElementById("tasksViewKicker");
    refs.tasksCalendarViewport = document.getElementById("tasksCalendarViewport");
    refs.tasksScheduleView = document.getElementById("tasksScheduleView");
    refs.tasksMonthView = document.getElementById("tasksMonthView");
    refs.tasksMonthGrid = document.getElementById("tasksMonthGrid");
    refs.prevWeekBtn = document.getElementById("prevWeekBtn");
    refs.nextWeekBtn = document.getElementById("nextWeekBtn");
    refs.todayWeekBtn = document.getElementById("todayWeekBtn");
    refs.weekRangeLabel = document.getElementById("weekRangeLabel");
    refs.tasksWeekdays = document.getElementById("tasksWeekdays");
    refs.tasksAllDayGrid = document.getElementById("tasksAllDayGrid");
    refs.tasksTimelineScroll = document.getElementById("tasksTimelineScroll");
    refs.tasksTimeAxis = document.getElementById("tasksTimeAxis");
    refs.tasksGridArea = document.getElementById("tasksGridArea");
    refs.tasksGridColumns = document.getElementById("tasksGridColumns");
    refs.tasksGridEvents = document.getElementById("tasksGridEvents");
    refs.tasksNowLine = document.getElementById("tasksNowLine");
    refs.selectedDayTitle = document.getElementById("selectedDayTitle");
    refs.selectedDayList = document.getElementById("selectedDayList");
    refs.notificationPermissionBtn = document.getElementById("notificationPermissionBtn");
    refs.notificationStatus = document.getElementById("notificationStatus");
    refs.timePickerModal = document.getElementById("timePickerModal");
    refs.timePickerDialog = refs.timePickerModal.querySelector(".tasks-time-dialog");
    refs.timePickerTitle = document.getElementById("timePickerTitle");
    refs.timePickerClose = document.getElementById("timePickerClose");
    refs.timePickerHourButton = document.getElementById("timePickerHourButton");
    refs.timePickerMinuteButton = document.getElementById("timePickerMinuteButton");
    refs.timePickerAmButton = document.getElementById("timePickerAmButton");
    refs.timePickerPmButton = document.getElementById("timePickerPmButton");
    refs.timePickerHint = document.getElementById("timePickerHint");
    refs.timePickerDialRing = document.getElementById("timePickerDialRing");
    refs.timePickerDialHand = document.getElementById("timePickerDialHand");
    refs.timePickerCancel = document.getElementById("timePickerCancel");
    refs.timePickerApply = document.getElementById("timePickerApply");
    refs.toastStack = document.getElementById("tasksToastStack");
    refs.miniMonthLabel = document.getElementById("miniMonthLabel");
    refs.miniMonthGrid = document.getElementById("miniMonthGrid");
    refs.summaryTotalTasks = document.getElementById("summaryTotalTasks");
    refs.summaryTodayTasks = document.getElementById("summaryTodayTasks");
    refs.summaryDayType = document.getElementById("summaryDayType");
    refs.summaryDayTypeCopy = document.getElementById("summaryDayTypeCopy");
    refs.summaryNextAlert = document.getElementById("summaryNextAlert");
    refs.summaryNextAlertCopy = document.getElementById("summaryNextAlertCopy");
    refs.heroCompletionStudio = document.getElementById("heroCompletionStudio");
    refs.heroCompletionDate = document.getElementById("heroCompletionDate");
    refs.heroCompletionCounter = document.getElementById("heroCompletionCounter");
    refs.heroCompletionCard = document.getElementById("heroCompletionCard");
    refs.heroCompletionState = document.getElementById("heroCompletionState");
    refs.heroCompletionEyebrow = document.getElementById("heroCompletionEyebrow");
    refs.heroCompletionTask = document.getElementById("heroCompletionTask");
    refs.heroCompletionMeta = document.getElementById("heroCompletionMeta");
    refs.heroCompletionAnnouncement = document.getElementById("heroCompletionAnnouncement");
    refs.heroCelestialIllustration = document.getElementById("heroCelestialIllustration");
    refs.heroCelestialBody = document.getElementById("heroCelestialBody");
    refs.celestialDayArc = document.getElementById("celestialDayArc");
    refs.celestialArcCanvas = document.getElementById("celestialArcCanvas");
    refs.celestialArcMarkers = document.getElementById("celestialArcMarkers");
    refs.celestialArcSummary = document.getElementById("celestialArcSummary");
    refs.celestialArcEmpty = document.getElementById("celestialArcEmpty");
    refs.taskForgeBlocks = document.getElementById("taskForgeBlocks");
    refs.forgeDateLabel = document.getElementById("forgeDateLabel");
    refs.forgeFocusValue = document.getElementById("forgeFocusValue");
    refs.forgeFocusFill = document.getElementById("forgeFocusFill");
    refs.forgeHeatValue = document.getElementById("forgeHeatValue");
    refs.forgeHeatSegments = document.getElementById("forgeHeatSegments");
  }

  function init(){
    cacheRefs();
    state.tasks = loadTasks();
    state.dayTypes = loadDayTypes();
    state.anchorDate = stripTime(new Date());
    state.selectedDate = stripTime(new Date());
    renderTaskFormMode();
    setDefaultFormValues(state.selectedDate);
    attachEvents();
    renderDayType();
    renderPlanner();
    window.requestAnimationFrame(function(){
      autoScrollTimeline(true);
    });
    checkTaskReminders();
    state.reminderTicker = window.setInterval(function(){
      checkTaskReminders();
      renderHeroCelestialClock();
    }, CHECK_INTERVAL_MS);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
