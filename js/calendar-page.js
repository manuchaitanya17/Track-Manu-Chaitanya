(function(){
  var HOLIDAYS = [
    { date: "2026-01-26", title: "Republic Day" },
    { date: "2026-03-04", title: "Holi" },
    { date: "2026-03-20", title: "Day before Idu'l Fitr" },
    { date: "2026-10-02", title: "Gandhi Jayanti" },
    { date: "2026-10-20", title: "Dussehra" },
    { date: "2026-11-09", title: "Day after Diwali" },
    { date: "2026-11-24", title: "Gurupurab" },
    { date: "2026-12-25", title: "Christmas Day" },
    { date: "2026-12-31", title: "New Year's Eve" },
    { date: "2027-01-01", title: "New Year's Day" }
  ];

  var PTO_STORAGE_KEY = "site-calendar-custom-pto-v1";

  var PTO_SEED_ENTRIES = [
    { date: "2026-03-27", title: "Casual Leave", leaveType: "casual" },
    { date: "2026-03-30", title: "Casual Leave", leaveType: "casual" },
    { date: "2026-03-31", title: "Casual Leave", leaveType: "casual" },
    { date: "2026-04-22", title: "Sick Leave", leaveType: "sick" },
    { date: "2026-04-23", title: "Sick Leave", leaveType: "sick" },
    { date: "2026-07-06", title: "Sick Leave", leaveType: "sick" },
    { date: "2026-08-06", title: "Sick Leave", leaveType: "sick" }
  ];

  var PTO_META = {
    casual: {
      label: "Casual Leave",
      copy: "Short planned leave used for personal days and flexible time away."
    },
    sick: {
      label: "Sick Leave",
      copy: "Medical recovery or health-related time away from office delivery."
    },
    earned: {
      label: "Earned Leave",
      copy: "Longer leave bank for larger breaks, travel, or planned resets."
    },
    other: {
      label: "Other Leave",
      copy: "Custom leave bucket for personal leave names outside the main PTO types."
    }
  };

  var RANGE_START = new Date(2026, 0, 1);
  var RANGE_END = new Date(2027, 0, 1);
  var INITIAL_FALLBACK = new Date(2026, 2, 1);
  var MONTH_FORMATTER = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
  var SHORT_MONTH_FORMATTER = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
  var DATE_FORMATTER = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  var LIST_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  var DAY_NAME_FORMATTER = new Intl.DateTimeFormat("en-US", { month: "short" });
  var WEEKDAY_FORMATTER = new Intl.DateTimeFormat("en-US", { weekday: "short" });
  var DAY_MONTH_FORMATTER = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
  var PTO_DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

  var state = {
    view: "month",
    month: null,
    selectedDate: null,
    query: "",
    customPtoEntries: [],
    ptoEntries: [],
    ptoPickerMonth: null
  };

  var calendarEventMap = Object.create(null);
  var monthGroups = Object.create(null);
  var ptoGroups = Object.create(null);

  function toDate(isoDate){
    var parts = isoDate.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2], 12);
  }

  function stripTime(date){
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  }

  function startOfMonth(date){
    return new Date(date.getFullYear(), date.getMonth(), 1, 12);
  }

  function startOfWeek(date){
    var current = stripTime(date);
    current.setDate(current.getDate() - current.getDay());
    return current;
  }

  function dateKey(date){
    var month = String(date.getMonth() + 1).padStart(2, "0");
    var day = String(date.getDate()).padStart(2, "0");
    return date.getFullYear() + "-" + month + "-" + day;
  }

  function monthKey(date){
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
  }

  function sameDay(a, b){
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function sameMonth(a, b){
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
  }

  function addDays(date, amount){
    var next = new Date(date);
    next.setDate(next.getDate() + amount);
    return next;
  }

  function clampMonth(date){
    var month = startOfMonth(date);
    if(month < RANGE_START){
      return new Date(RANGE_START);
    }
    if(month > RANGE_END){
      return new Date(RANGE_END);
    }
    return month;
  }

  function clampDate(date){
    var value = stripTime(date);
    if(value < RANGE_START){
      return stripTime(RANGE_START);
    }
    if(value > RANGE_END){
      return stripTime(RANGE_END);
    }
    return value;
  }

  function getToday(){
    return stripTime(new Date());
  }

  function getPtoLabel(leaveType, title){
    var trimmed = String(title || "").trim();
    if(trimmed){
      return trimmed;
    }
    if(PTO_META[leaveType]){
      return PTO_META[leaveType].label;
    }
    return PTO_META.other.label;
  }

  function normalizePtoSeedEntry(entry){
    var leaveType = PTO_META[entry.leaveType] ? entry.leaveType : "other";
    return {
      date: entry.date,
      title: getPtoLabel(leaveType, entry.title),
      leaveType: leaveType,
      source: "seed"
    };
  }

  function normalizeCustomPtoEntry(entry){
    var leaveType = PTO_META[entry.leaveType] ? entry.leaveType : "other";
    if(!entry || typeof entry.date !== "string"){
      return null;
    }
    return {
      date: entry.date,
      title: getPtoLabel(leaveType, entry.title),
      leaveType: leaveType,
      source: "custom"
    };
  }

  function loadCustomPtoEntries(){
    try {
      var raw = localStorage.getItem(PTO_STORAGE_KEY);
      if(!raw){
        return [];
      }

      var parsed = JSON.parse(raw);
      if(!Array.isArray(parsed)){
        return [];
      }

      return parsed.map(normalizeCustomPtoEntry).filter(Boolean);
    } catch (error) {
      return [];
    }
  }

  function saveCustomPtoEntries(){
    try {
      localStorage.setItem(PTO_STORAGE_KEY, JSON.stringify(state.customPtoEntries));
    } catch (error) {
      return;
    }
  }

  function buildMergedPtoEntries(){
    var byDate = Object.create(null);

    PTO_SEED_ENTRIES.forEach(function(entry){
      byDate[entry.date] = normalizePtoSeedEntry(entry);
    });

    state.customPtoEntries.forEach(function(entry){
      byDate[entry.date] = normalizeCustomPtoEntry(entry);
    });

    return Object.keys(byDate).sort().map(function(key){
      return byDate[key];
    });
  }

  function getInitialMonth(){
    var todayMonth = startOfMonth(getToday());
    if(todayMonth >= RANGE_START && todayMonth <= RANGE_END){
      return todayMonth;
    }
    return new Date(INITIAL_FALLBACK);
  }

  function getFilteredHolidayList(){
    var query = state.query.trim().toLowerCase();
    return HOLIDAYS.filter(function(holiday){
      return !query || holiday.title.toLowerCase().indexOf(query) !== -1;
    });
  }

  function getFilteredCalendarEntries(){
    var query = state.query.trim().toLowerCase();
    return HOLIDAYS.concat(state.ptoEntries).filter(function(entry){
      return !query || entry.title.toLowerCase().indexOf(query) !== -1;
    });
  }

  function getEntriesForDate(date){
    return (calendarEventMap[dateKey(date)] || []).filter(function(entry){
      return !state.query || entry.title.toLowerCase().indexOf(state.query) !== -1;
    });
  }

  function createCalendarEvent(entry, className){
    var event = document.createElement("button");
    event.type = "button";
    event.className = className || "calendar-event";
    event.setAttribute("data-event-date", entry.isoDate);
    event.setAttribute("data-event-kind", entry.kind);
    if(entry.kind === "pto"){
      event.classList.add("calendar-event--pto");
    }
    if(entry.kind === "holiday" && sameDay(entry.dateValue, getNextHoliday().dateValue)){
      event.classList.add("is-next-up");
    }
    event.textContent = entry.title;
    event.title = entry.title + " - " + DATE_FORMATTER.format(entry.dateValue);
    event.setAttribute("aria-label", (entry.kind === "pto" ? "Personal leave: " : "Office holiday: ") + event.title);
    return event;
  }

  function getMonthHolidayCount(monthDate){
    return getFilteredHolidayList().filter(function(holiday){
      return holiday.dateValue.getFullYear() === monthDate.getFullYear() && holiday.dateValue.getMonth() === monthDate.getMonth();
    }).length;
  }

  function getNextHoliday(){
    var today = getToday();
    var upcoming = HOLIDAYS.find(function(holiday){
      return holiday.dateValue >= today;
    });
    return upcoming || HOLIDAYS[HOLIDAYS.length - 1];
  }

  function getDaysAway(target){
    var diff = stripTime(target).getTime() - getToday().getTime();
    return Math.round(diff / 86400000);
  }

  function buildCalendarGrid(){
    var grid = document.getElementById("calendarGrid");
    var label = document.getElementById("calendarMonthLabel");
    var meta = document.getElementById("calendarMonthMeta");
    var visibleEntries = getFilteredCalendarEntries();
    var firstDay = startOfMonth(state.month);
    var offset = firstDay.getDay();
    var gridStart = addDays(firstDay, -offset);
    var nextHolidayKey = dateKey(getNextHoliday().dateValue);

    label.textContent = MONTH_FORMATTER.format(firstDay);
    grid.innerHTML = "";

    for(var i = 0; i < 42; i += 1){
      var cellDate = addDays(gridStart, i);
      var cellKey = dateKey(cellDate);
      var dayEvents = (calendarEventMap[cellKey] || []).filter(function(entry){
        return !state.query || entry.title.toLowerCase().indexOf(state.query) !== -1;
      });
      var cell = document.createElement("article");
      var head = document.createElement("div");
      var badge = document.createElement("span");
      var eventStack = document.createElement("div");

      cell.className = "calendar-cell";
      cell.setAttribute("data-calendar-date", cellKey);
      if(!sameMonth(cellDate, firstDay)){
        cell.classList.add("is-outside");
      }
      if(sameDay(cellDate, getToday())){
        cell.classList.add("is-today");
      }
      if(sameDay(cellDate, state.selectedDate)){
        cell.classList.add("is-selected");
      }
      if(dayEvents.length){
        cell.classList.add("has-event");
      }
      if(dayEvents.some(function(entry){ return entry.kind === "holiday"; })){
        cell.classList.add("has-holiday");
      }
      if(dayEvents.some(function(entry){ return entry.kind === "pto"; })){
        cell.classList.add("has-pto");
      }
      if(cellKey === nextHolidayKey){
        cell.classList.add("is-next-holiday");
      }

      head.className = "calendar-cell-head";
      badge.className = "calendar-day-badge";
      badge.textContent = !sameMonth(cellDate, firstDay) && cellDate.getDate() === 1
        ? cellDate.getDate() + " " + DAY_NAME_FORMATTER.format(cellDate)
        : cellDate.getDate();
      head.appendChild(badge);
      cell.appendChild(head);

      eventStack.className = "calendar-event-stack";
      dayEvents.forEach(function(entry){
        eventStack.appendChild(createCalendarEvent(entry));
      });

      cell.appendChild(eventStack);
      grid.appendChild(cell);
    }

    var currentMonthMatches = visibleEntries.filter(function(entry){
      return sameMonth(entry.dateValue, firstDay);
    });

    if(state.query && currentMonthMatches.length === 0){
      meta.textContent = "No matching holidays or PTO appear in " + MONTH_FORMATTER.format(firstDay) + ".";
    } else if(currentMonthMatches.length === 0){
      meta.textContent = "No office holidays or PTO fall inside " + MONTH_FORMATTER.format(firstDay) + ".";
    } else if(currentMonthMatches.length === 1){
      meta.textContent = "1 holiday or PTO entry appears in " + MONTH_FORMATTER.format(firstDay) + ".";
    } else {
      meta.textContent = currentMonthMatches.length + " holiday or PTO entries appear in " + MONTH_FORMATTER.format(firstDay) + ".";
    }

  }

  function buildDayView(){
    var container = document.getElementById("calendarDayView");
    var label = document.getElementById("calendarMonthLabel");
    var meta = document.getElementById("calendarMonthMeta");
    var date = state.selectedDate;
    var entries = getEntriesForDate(date);
    var card = document.createElement("article");
    var dateBlock = document.createElement("div");
    var content = document.createElement("div");
    var eyebrow = document.createElement("span");
    var dayNumber = document.createElement("strong");
    var month = document.createElement("span");
    var heading = document.createElement("h3");
    var list = document.createElement("div");

    label.textContent = DATE_FORMATTER.format(date);
    container.innerHTML = "";
    card.className = "calendar-day-card";
    dateBlock.className = "calendar-day-date";
    content.className = "calendar-day-content";
    eyebrow.textContent = WEEKDAY_FORMATTER.format(date);
    dayNumber.textContent = date.getDate();
    month.textContent = MONTH_FORMATTER.format(date);
    heading.textContent = entries.length ? "Schedule for this day" : "A clear day";
    list.className = "calendar-agenda-list";

    dateBlock.appendChild(eyebrow);
    dateBlock.appendChild(dayNumber);
    dateBlock.appendChild(month);
    content.appendChild(heading);

    if(entries.length){
      entries.forEach(function(entry){
        var row = createCalendarEvent(entry, "calendar-agenda-event");
        var kind = document.createElement("small");
        kind.textContent = entry.kind === "pto" ? "Personal leave" : "Office holiday";
        row.appendChild(kind);
        list.appendChild(row);
      });
    } else {
      var empty = document.createElement("p");
      empty.className = "calendar-agenda-empty";
      empty.textContent = state.query ? "No matching holidays or PTO on this date." : "No office holiday or PTO is scheduled for this date.";
      list.appendChild(empty);
    }

    content.appendChild(list);
    card.appendChild(dateBlock);
    card.appendChild(content);
    container.appendChild(card);
    meta.textContent = entries.length === 1 ? "1 calendar entry on this date." : entries.length + " calendar entries on this date.";
  }

  function buildWeekView(){
    var container = document.getElementById("calendarWeekView");
    var label = document.getElementById("calendarMonthLabel");
    var meta = document.getElementById("calendarMonthMeta");
    var start = startOfWeek(state.selectedDate);
    var end = addDays(start, 6);
    var total = 0;

    label.textContent = DAY_MONTH_FORMATTER.format(start) + " - " + DAY_MONTH_FORMATTER.format(end) + ", " + end.getFullYear();
    container.innerHTML = "";

    for(var index = 0; index < 7; index += 1){
      var date = addDays(start, index);
      var entries = getEntriesForDate(date);
      var column = document.createElement("article");
      var dayButton = document.createElement("button");
      var list = document.createElement("div");
      total += entries.length;

      column.className = "calendar-week-column";
      if(sameDay(date, getToday())) column.classList.add("is-today");
      if(sameDay(date, state.selectedDate)) column.classList.add("is-selected");
      dayButton.type = "button";
      dayButton.className = "calendar-week-day";
      dayButton.setAttribute("data-calendar-date", dateKey(date));
      dayButton.innerHTML = "<small></small><strong></strong><span></span>";
      dayButton.querySelector("small").textContent = WEEKDAY_FORMATTER.format(date);
      dayButton.querySelector("strong").textContent = date.getDate();
      dayButton.querySelector("span").textContent = DAY_NAME_FORMATTER.format(date);
      list.className = "calendar-week-events";

      if(entries.length){
        entries.forEach(function(entry){
          list.appendChild(createCalendarEvent(entry, "calendar-week-event"));
        });
      } else {
        var quiet = document.createElement("span");
        quiet.className = "calendar-week-empty";
        quiet.textContent = "No events";
        list.appendChild(quiet);
      }

      column.appendChild(dayButton);
      column.appendChild(list);
      container.appendChild(column);
    }

    meta.textContent = total === 1 ? "1 calendar entry in this week." : total + " calendar entries in this week.";
  }

  function buildYearView(){
    var container = document.getElementById("calendarYearView");
    var label = document.getElementById("calendarMonthLabel");
    var meta = document.getElementById("calendarMonthMeta");
    var year = state.selectedDate.getFullYear();
    var visibleEntries = getFilteredCalendarEntries().filter(function(entry){
      return entry.dateValue.getFullYear() === year;
    });

    label.textContent = String(year);
    container.innerHTML = "";

    for(var monthIndex = 0; monthIndex < 12; monthIndex += 1){
      var monthDate = new Date(year, monthIndex, 1, 12);
      var monthEntries = visibleEntries.filter(function(entry){
        return entry.dateValue.getMonth() === monthIndex;
      });
      var card = document.createElement("button");
      var head = document.createElement("span");
      var count = document.createElement("strong");
      var preview = document.createElement("span");

      card.type = "button";
      card.className = "calendar-year-month";
      card.setAttribute("data-year-month", monthKey(monthDate));
      if(monthIndex === state.selectedDate.getMonth()) card.classList.add("is-selected");
      head.className = "calendar-year-month-name";
      head.textContent = new Intl.DateTimeFormat("en-US", { month: "long" }).format(monthDate);
      count.className = "calendar-year-month-count";
      count.textContent = monthEntries.length + " " + (monthEntries.length === 1 ? "entry" : "entries");
      preview.className = "calendar-year-month-preview";
      preview.textContent = monthEntries.length
        ? monthEntries.slice(0, 2).map(function(entry){ return entry.title; }).join(" · ")
        : "Clear month";

      card.appendChild(head);
      card.appendChild(count);
      card.appendChild(preview);
      container.appendChild(card);
    }

    meta.textContent = visibleEntries.length === 1 ? "1 calendar entry in " + year + "." : visibleEntries.length + " calendar entries in " + year + ".";
  }

  function getFestivalVisual(holiday){
    var title = holiday.title.toLowerCase();
    var visual = {
      type: "new-year",
      svg: '<svg viewBox="0 0 64 64"><path class="festival-line" d="M32 11v18M20 17l7 13M44 17l-7 13M14 29l13 5M50 29l-13 5"/><path class="festival-line festival-line--secondary" d="M18 48l4-8 8-3 8 3 8 8M11 43h7M46 43h7"/><circle class="festival-fill" cx="32" cy="33" r="3"/></svg>'
    };

    if(title.indexOf("republic") !== -1){
      visual.type = "republic";
      visual.svg = '<svg viewBox="0 0 64 64"><path class="festival-line" d="M14 51V13M16 15c12-7 21 7 34-1v22c-13 8-22-6-34 1"/><path class="festival-line festival-line--secondary" d="M17 22c11-5 20 6 32 0M17 30c11-5 20 6 32 0"/><circle class="festival-fill" cx="33" cy="27" r="3.5"/></svg>';
    } else if(title.indexOf("holi") !== -1){
      visual.type = "holi";
      visual.svg = '<svg viewBox="0 0 64 64"><circle class="festival-line" cx="32" cy="32" r="9"/><path class="festival-line" d="M32 9v10M32 45v10M9 32h10M45 32h10M16 16l7 7M41 41l7 7M48 16l-7 7M23 41l-7 7"/><circle class="festival-fill" cx="20" cy="30" r="4"/><circle class="festival-fill festival-fill--secondary" cx="42" cy="35" r="5"/></svg>';
    } else if(title.indexOf("fitr") !== -1){
      visual.type = "eid";
      visual.svg = '<svg viewBox="0 0 64 64"><path class="festival-line" d="M39 12a20 20 0 1 0 11 34A22 22 0 0 1 39 12Z"/><path class="festival-line festival-line--secondary" d="M45 18l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/><path class="festival-line" d="M48 37v14M43 42h10M45 51h6"/></svg>';
    } else if(title.indexOf("gandhi") !== -1){
      visual.type = "gandhi";
      visual.svg = '<svg viewBox="0 0 64 64"><circle class="festival-line" cx="21" cy="33" r="11"/><circle class="festival-line" cx="43" cy="33" r="11"/><path class="festival-line" d="M32 31c-3-3-5-3-7 0M10 31l-5-3M54 31l5-3"/><path class="festival-line festival-line--secondary" d="M32 8v9M20 11l5 8M44 11l-5 8"/></svg>';
    } else if(title.indexOf("dussehra") !== -1){
      visual.type = "dussehra";
      visual.svg = '<svg viewBox="0 0 64 64"><path class="festival-line" d="M15 11c22 10 22 32 0 42M16 12c-9 13-9 27 0 40M16 32h37"/><path class="festival-line festival-line--secondary" d="M46 25l8 7-8 7M25 28v8"/></svg>';
    } else if(title.indexOf("diwali") !== -1){
      visual.type = "diwali";
      visual.svg = '<svg viewBox="0 0 64 64"><path class="festival-line" d="M13 38c4 12 34 12 38 0H13Z"/><path class="festival-line festival-line--secondary" d="M32 36c-8-8-2-15 1-22 7 8 9 15-1 22Z"/><path class="festival-line" d="M18 51h28M12 20l4 3M52 20l-4 3M12 31H7M57 31h-5"/></svg>';
    } else if(title.indexOf("gurupurab") !== -1){
      visual.type = "gurupurab";
      visual.svg = '<svg viewBox="0 0 64 64"><circle class="festival-line" cx="32" cy="32" r="15"/><path class="festival-line" d="M32 8v10M32 46v10M8 32h10M46 32h10M15 15l7 7M42 42l7 7M49 15l-7 7M22 42l-7 7"/><path class="festival-line festival-line--secondary" d="M24 39c5-2 11-2 16 0M25 25c4 7 10 7 14 0"/></svg>';
    } else if(title.indexOf("christmas") !== -1){
      visual.type = "christmas";
      visual.svg = '<svg viewBox="0 0 64 64"><path class="festival-line festival-line--secondary" d="M32 8l3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1Z"/><path class="festival-line" d="M32 25 18 43h9l-8 10h26l-8-10h9L32 25ZM32 53v5"/></svg>';
    } else if(title.indexOf("eve") !== -1){
      visual.type = "new-year-eve";
      visual.svg = '<svg viewBox="0 0 64 64"><path class="festival-line" d="M20 13v9M11 18l8 4M29 18l-8 4M45 25v10M35 30l9 5M55 30l-9 5M30 43v11M19 48l10 6M41 48l-10 6"/><circle class="festival-fill" cx="20" cy="22" r="3"/><circle class="festival-fill festival-fill--secondary" cx="45" cy="35" r="3"/><circle class="festival-fill" cx="30" cy="54" r="3"/></svg>';
    }

    return visual;
  }

  function createHolidayVisual(holiday){
    var definition = getFestivalVisual(holiday);
    var visual = document.createElement("span");
    visual.className = "festival-sketch festival-sketch--" + definition.type;
    visual.setAttribute("aria-hidden", "true");
    visual.innerHTML = definition.svg;
    return { element: visual, type: definition.type };
  }

  function buildHolidayList(){
    var list = document.getElementById("holidayList");
    var filtered = getFilteredHolidayList();

    list.innerHTML = "";

    if(filtered.length === 0){
      var empty = document.createElement("div");
      empty.className = "calendar-empty";
      empty.textContent = "No holidays match the current search.";
      list.appendChild(empty);
      return;
    }

    filtered.forEach(function(holiday){
      var item = document.createElement("button");
      var head = document.createElement("div");
      var datePill = document.createElement("span");
      var title = document.createElement("strong");
      var meta = document.createElement("span");
      var copy = document.createElement("span");
      var visual = createHolidayVisual(holiday);

      item.type = "button";
      item.className = "holiday-list-item holiday-list-item--" + visual.type;
      item.setAttribute("data-date", holiday.isoDate);

      head.className = "holiday-list-item-head";
      copy.className = "holiday-list-copy";
      meta.className = "holiday-list-meta";
      datePill.className = "holiday-date-pill";
      datePill.textContent = SHORT_MONTH_FORMATTER.format(holiday.dateValue);
      title.textContent = holiday.title;
      meta.textContent = LIST_DATE_FORMATTER.format(holiday.dateValue) + " - Click to open this month in the calendar.";

      head.appendChild(datePill);
      head.appendChild(title);
      copy.appendChild(head);
      copy.appendChild(meta);
      item.appendChild(visual.element);
      item.appendChild(copy);
      list.appendChild(item);
    });
  }

  function setOrbitPosition(element, angle, radiusX, radiusY){
    var x = 50 + Math.cos(angle) * radiusX;
    var y = 50 + Math.sin(angle) * radiusY;
    element.style.setProperty("--orbit-x", x.toFixed(3) + "%");
    element.style.setProperty("--orbit-y", y.toFixed(3) + "%");
    element.style.setProperty("--orbit-angle", (angle * 180 / Math.PI).toFixed(3) + "deg");
  }

  function getYearProgressAngle(date){
    var yearStart = new Date(date.getFullYear(), 0, 1, 12);
    var yearEnd = new Date(date.getFullYear() + 1, 0, 1, 12);
    var progress = (date.getTime() - yearStart.getTime()) / (yearEnd.getTime() - yearStart.getTime());
    return -Math.PI / 2 + progress * Math.PI * 2;
  }

  function updateCosmicSelection(){
    var selectedKey = monthKey(state.selectedDate || getToday());
    var selectedMonth = state.selectedDate || getToday();
    var activeLabel = document.getElementById("cosmicActiveMonth");

    Array.prototype.forEach.call(document.querySelectorAll("[data-cosmic-month]"), function(button){
      button.classList.toggle("is-active", button.getAttribute("data-cosmic-month") === selectedKey);
    });

    if(activeLabel){
      activeLabel.textContent = new Intl.DateTimeFormat("en-US", { month: "short" }).format(selectedMonth);
    }
  }

  function buildCosmicYearMap(){
    var monthOrbit = document.getElementById("cosmicMonthOrbit");
    var eventOrbit = document.getElementById("cosmicEventOrbit");
    var year = 2026;
    var nextHoliday = getNextHoliday();
    var yearHolidays = HOLIDAYS.filter(function(holiday){
      return holiday.dateValue.getFullYear() === year;
    });
    var yearPto = state.ptoEntries.filter(function(entry){
      return entry.dateValue.getFullYear() === year;
    });

    if(!monthOrbit || !eventOrbit) return;
    monthOrbit.innerHTML = "";
    eventOrbit.innerHTML = "";

    for(var monthIndex = 0; monthIndex < 12; monthIndex += 1){
      var monthDate = new Date(year, monthIndex, 1, 12);
      var monthName = new Intl.DateTimeFormat("en-US", { month: "short" }).format(monthDate);
      var holidayCount = yearHolidays.filter(function(entry){ return entry.dateValue.getMonth() === monthIndex; }).length;
      var ptoCount = yearPto.filter(function(entry){ return entry.dateValue.getMonth() === monthIndex; }).length;
      var planet = document.createElement("button");
      var name = document.createElement("strong");
      var signals = document.createElement("span");
      var angle = -Math.PI / 2 + monthIndex * Math.PI * 2 / 12;

      planet.type = "button";
      planet.className = "cosmic-month-planet";
      if(holidayCount || ptoCount) planet.classList.add("has-signals");
      planet.setAttribute("data-cosmic-month", monthKey(monthDate));
      planet.setAttribute("aria-label", monthName + " " + year + ", " + holidayCount + " holidays and " + ptoCount + " PTO days");
      planet.style.setProperty("--month-index", monthIndex);
      setOrbitPosition(planet, angle, 40.5, 37);

      name.textContent = monthName;
      signals.className = "cosmic-month-signals";
      signals.textContent = holidayCount || ptoCount ? holidayCount + "H · " + ptoCount + "P" : "Clear";
      planet.appendChild(name);
      planet.appendChild(signals);
      monthOrbit.appendChild(planet);
    }

    yearHolidays.forEach(function(holiday, index){
      var marker = document.createElement("button");
      var angle = getYearProgressAngle(holiday.dateValue) - 0.012 * (index % 3);
      marker.type = "button";
      marker.className = "cosmic-event-marker cosmic-event-marker--holiday";
      marker.setAttribute("data-cosmic-date", holiday.isoDate);
      marker.setAttribute("data-cosmic-kind", "holiday");
      marker.setAttribute("aria-label", holiday.title + ", " + DATE_FORMATTER.format(holiday.dateValue));
      marker.title = holiday.title;
      if(sameDay(holiday.dateValue, nextHoliday.dateValue)) marker.classList.add("is-next");
      setOrbitPosition(marker, angle, 47, 43);
      marker.innerHTML = '<span class="sr-only"></span>';
      marker.querySelector("span").textContent = holiday.title;
      eventOrbit.appendChild(marker);
    });

    yearPto.forEach(function(entry, index){
      var marker = document.createElement("button");
      var angle = getYearProgressAngle(entry.dateValue) + 0.014 * (index % 4);
      marker.type = "button";
      marker.className = "cosmic-event-marker cosmic-event-marker--pto";
      marker.setAttribute("data-cosmic-date", entry.isoDate);
      marker.setAttribute("data-cosmic-kind", "pto");
      marker.setAttribute("aria-label", entry.title + ", " + DATE_FORMATTER.format(entry.dateValue));
      marker.title = entry.title;
      setOrbitPosition(marker, angle, 44, 39.5);
      marker.innerHTML = '<span class="sr-only"></span>';
      marker.querySelector("span").textContent = entry.title;
      eventOrbit.appendChild(marker);
    });

    document.getElementById("cosmicHolidayCount").textContent = yearHolidays.length;
    document.getElementById("cosmicPtoCount").textContent = yearPto.length;
    updateCosmicSelection();
  }

  function buildPtoGroups(){
    var container = document.getElementById("ptoGroupGrid");
    var order = ["casual", "sick", "earned", "other"];

    container.innerHTML = "";

    order.forEach(function(type){
      var meta = PTO_META[type];
      var entries = (ptoGroups[type] || []).slice().sort(function(a, b){
        return a.dateValue - b.dateValue;
      });
      var group = document.createElement("article");
      var head = document.createElement("div");
      var copyBlock = document.createElement("div");
      var title = document.createElement("h3");
      var copy = document.createElement("p");
      var count = document.createElement("span");
      var list = document.createElement("div");

      group.className = "pto-group";
      head.className = "pto-group-head";
      count.className = "pto-group-count";
      list.className = "pto-list";

      title.textContent = meta.label;
      copy.textContent = meta.copy;
      count.textContent = entries.length;

      copyBlock.appendChild(title);
      copyBlock.appendChild(copy);
      head.appendChild(copyBlock);
      head.appendChild(count);
      group.appendChild(head);

      if(entries.length === 0){
        var empty = document.createElement("div");
        empty.className = "pto-empty";
        empty.textContent = "No " + meta.label.toLowerCase() + " entries are stored yet.";
        list.appendChild(empty);
      } else {
        entries.forEach(function(entry){
          var button = document.createElement("button");
          var name = document.createElement("strong");
          var date = document.createElement("span");

          button.type = "button";
          button.className = "pto-list-item";
          button.setAttribute("data-pto-date", entry.isoDate);

          name.textContent = entry.title;
          date.textContent = LIST_DATE_FORMATTER.format(entry.dateValue) + " - Click to open this month in the calendar.";

          button.appendChild(name);
          button.appendChild(date);
          list.appendChild(button);
        });
      }

      group.appendChild(list);
      container.appendChild(group);
    });
  }

  function updateSummary(){
    var nextHoliday = getNextHoliday();
    var daysAway = getDaysAway(nextHoliday.dateValue);
    var total = HOLIDAYS.length;
    var yearly = HOLIDAYS.filter(function(holiday){
      return holiday.dateValue.getFullYear() === 2026;
    }).length;
    var activeMonths = Object.keys(monthGroups).length;
    var totalPto = state.ptoEntries.length;
    var casualPto = (ptoGroups.casual || []).length;
    var sickPto = (ptoGroups.sick || []).length;
    var earnedPto = (ptoGroups.earned || []).length;
    var otherPto = (ptoGroups.other || []).length;

    document.getElementById("summaryTotalHolidays").textContent = total;
    document.getElementById("summaryCurrentYear").textContent = yearly;
    document.getElementById("summaryActiveMonths").textContent = activeMonths;
    document.getElementById("summaryNextCountdown").textContent = daysAway >= 0 ? daysAway + "d" : "Done";
    document.getElementById("summaryNextCopy").textContent = nextHoliday.title + " - " + DATE_FORMATTER.format(nextHoliday.dateValue) + ".";
    document.getElementById("summaryTotalPto").textContent = totalPto;
    document.getElementById("summaryCasualPto").textContent = casualPto;
    document.getElementById("summarySickPto").textContent = sickPto;
    document.getElementById("summaryEarnedPto").textContent = earnedPto;
    document.getElementById("summaryOtherPto").textContent = otherPto;

    document.getElementById("nextHolidayTitle").textContent = nextHoliday.title;
    document.getElementById("nextHolidayText").textContent = DATE_FORMATTER.format(nextHoliday.dateValue);
    document.getElementById("nextHolidayCountdown").textContent = daysAway >= 0
      ? daysAway + " day" + (daysAway === 1 ? "" : "s") + " away"
      : "Latest listed holiday";
    document.getElementById("heroOrbitDay").textContent = String(nextHoliday.dateValue.getDate()).padStart(2, "0");
    document.getElementById("heroOrbitMonth").textContent = new Intl.DateTimeFormat("en-US", { month: "short" }).format(nextHoliday.dateValue);
    document.getElementById("cosmicNextHoliday").textContent = nextHoliday.title;
    document.getElementById("cosmicNextDate").textContent = DATE_FORMATTER.format(nextHoliday.dateValue) + " · " + (daysAway >= 0 ? daysAway + " days from now" : "latest listed holiday");
    document.getElementById("cosmicNextJump").setAttribute("data-cosmic-date", nextHoliday.isoDate);
  }

  function syncCalendarView(){
    var viewIds = {
      day: "calendarDayView",
      week: "calendarWeekView",
      month: "calendarMonthView",
      year: "calendarYearView"
    };
    var activeTab = null;

    Object.keys(viewIds).forEach(function(view){
      document.getElementById(viewIds[view]).hidden = view !== state.view;
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-calendar-view]"), function(tab){
      var isActive = tab.getAttribute("data-calendar-view") === state.view;
      tab.classList.toggle("is-active", isActive);
      tab.setAttribute("aria-selected", String(isActive));
      tab.setAttribute("tabindex", isActive ? "0" : "-1");
      if(isActive) activeTab = tab;
    });

    document.getElementById("calendarViewKicker").textContent = state.view.charAt(0).toUpperCase() + state.view.slice(1) + " View";
    if(activeTab){
      document.getElementById("calendarViewViewport").setAttribute("aria-labelledby", activeTab.id);
    }
    document.getElementById("prevMonthBtn").setAttribute("aria-label", "Previous " + state.view);
    document.getElementById("nextMonthBtn").setAttribute("aria-label", "Next " + state.view);
  }

  function renderCalendarView(){
    state.selectedDate = clampDate(state.selectedDate || getInitialMonth());
    state.month = clampMonth(startOfMonth(state.selectedDate));
    syncCalendarView();

    if(state.view === "day"){
      buildDayView();
    } else if(state.view === "week"){
      buildWeekView();
    } else if(state.view === "year"){
      buildYearView();
    } else {
      buildCalendarGrid();
    }

    updateCosmicSelection();

    var viewport = document.getElementById("calendarViewViewport");
    viewport.classList.remove("is-entering");
    void viewport.offsetWidth;
    viewport.classList.add("is-entering");
    window.setTimeout(function(){
      viewport.classList.remove("is-entering");
    }, 360);
  }

  function setCalendarView(view){
    if(["day", "week", "month", "year"].indexOf(view) === -1){
      return;
    }
    state.view = view;
    renderCalendarView();
  }

  function moveCalendar(direction){
    var next;
    if(state.view === "day"){
      next = addDays(state.selectedDate, direction);
    } else if(state.view === "week"){
      next = addDays(state.selectedDate, direction * 7);
    } else if(state.view === "year"){
      next = new Date(state.selectedDate.getFullYear() + direction, state.selectedDate.getMonth(), 1, 12);
    } else {
      next = new Date(state.selectedDate.getFullYear(), state.selectedDate.getMonth() + direction, 1, 12);
    }
    state.selectedDate = clampDate(next);
    renderCalendarView();
  }

  function renderAll(){
    updateSummary();
    renderCalendarView();
    buildHolidayList();
    buildPtoGroups();
  }

  function setPtoFormStatus(message, isError){
    var status = document.getElementById("ptoFormStatus");
    status.textContent = message;
    status.classList.toggle("is-error", Boolean(isError));
  }

  function closePtoDatePicker(returnFocus){
    var popover = document.getElementById("ptoDatePopover");
    var trigger = document.getElementById("ptoDateTrigger");
    popover.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if(returnFocus){
      trigger.focus();
    }
  }

  function buildPtoDatePicker(){
    var selectedValue = document.getElementById("ptoDate").value;
    var selectedDate = selectedValue ? toDate(selectedValue) : null;
    var visibleMonth = state.ptoPickerMonth || startOfMonth(selectedDate || getToday());
    var grid = document.getElementById("ptoPickerGrid");
    var firstDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1, 12);
    var gridStart = addDays(firstDay, -firstDay.getDay());
    var today = getToday();

    document.getElementById("ptoPickerTitle").textContent = MONTH_FORMATTER.format(visibleMonth);
    document.getElementById("ptoPickerPrev").disabled = visibleMonth <= startOfMonth(RANGE_START);
    document.getElementById("ptoPickerNext").disabled = visibleMonth >= startOfMonth(RANGE_END);
    grid.innerHTML = "";

    for(var index = 0; index < 42; index += 1){
      var cellDate = addDays(gridStart, index);
      var button = document.createElement("button");
      var outsideRange = cellDate < RANGE_START || cellDate > RANGE_END;
      button.type = "button";
      button.textContent = cellDate.getDate();
      button.setAttribute("data-pto-picker-date", dateKey(cellDate));
      button.setAttribute("aria-label", DATE_FORMATTER.format(cellDate));
      button.className = "calendar-date-option";
      button.classList.toggle("is-outside", !sameMonth(cellDate, visibleMonth));
      button.classList.toggle("is-today", sameDay(cellDate, today));
      button.classList.toggle("is-selected", Boolean(selectedDate && sameDay(cellDate, selectedDate)));
      button.disabled = outsideRange;
      if(selectedDate && sameDay(cellDate, selectedDate)){
        button.setAttribute("aria-current", "date");
      }
      grid.appendChild(button);
    }
  }

  function setPtoDate(date){
    var selectedDate = clampDate(date);
    document.getElementById("ptoDate").value = dateKey(selectedDate);
    document.getElementById("ptoDateDisplay").textContent = PTO_DATE_FORMATTER.format(selectedDate);
    state.ptoPickerMonth = startOfMonth(selectedDate);
    buildPtoDatePicker();
  }

  function initPtoDatePicker(){
    var picker = document.getElementById("ptoDatePicker");
    var trigger = document.getElementById("ptoDateTrigger");
    var popover = document.getElementById("ptoDatePopover");

    trigger.addEventListener("click", function(){
      var isOpen = !popover.hidden;
      if(isOpen){
        closePtoDatePicker(false);
        return;
      }
      buildPtoDatePicker();
      popover.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
    });

    document.getElementById("ptoPickerPrev").addEventListener("click", function(){
      state.ptoPickerMonth = startOfMonth(new Date(state.ptoPickerMonth.getFullYear(), state.ptoPickerMonth.getMonth() - 1, 1, 12));
      buildPtoDatePicker();
    });

    document.getElementById("ptoPickerNext").addEventListener("click", function(){
      state.ptoPickerMonth = startOfMonth(new Date(state.ptoPickerMonth.getFullYear(), state.ptoPickerMonth.getMonth() + 1, 1, 12));
      buildPtoDatePicker();
    });

    document.getElementById("ptoPickerToday").addEventListener("click", function(){
      setPtoDate(getToday());
      closePtoDatePicker(true);
    });

    document.getElementById("ptoPickerGrid").addEventListener("click", function(event){
      var option = event.target.closest("[data-pto-picker-date]");
      if(!option || option.disabled) return;
      setPtoDate(toDate(option.getAttribute("data-pto-picker-date")));
      closePtoDatePicker(true);
    });

    document.addEventListener("pointerdown", function(event){
      if(!popover.hidden && !picker.contains(event.target)){
        closePtoDatePicker(false);
      }
    });

    document.addEventListener("keydown", function(event){
      if(event.key === "Escape" && !popover.hidden){
        closePtoDatePicker(true);
      }
    });
  }

  function resetPtoForm(){
    setPtoDate(getToday());
    document.getElementById("ptoType").value = "casual";
    document.getElementById("ptoLabel").value = "";
    setPtoFormStatus("Saved PTO stays tied to the selected date in this browser.", false);
  }

  function savePtoEntry(){
    var date = document.getElementById("ptoDate").value;
    var leaveType = document.getElementById("ptoType").value;
    var title = getPtoLabel(leaveType, document.getElementById("ptoLabel").value);
    var dateValue;

    if(!date){
      setPtoFormStatus("Choose a date before saving the PTO entry.", true);
      return;
    }

    if(!PTO_META[leaveType]){
      leaveType = "other";
    }

    dateValue = toDate(date);
    state.customPtoEntries = state.customPtoEntries.filter(function(entry){
      return entry.date !== date;
    });
    state.customPtoEntries.push({
      date: date,
      leaveType: leaveType,
      title: title
    });

    saveCustomPtoEntries();
    hydrateData();
    buildCosmicYearMap();
    state.selectedDate = clampDate(dateValue);
    state.view = "month";
    renderAll();
    resetPtoForm();
    setPtoFormStatus(title + " has been saved for " + DATE_FORMATTER.format(dateValue) + ".", false);
    document.getElementById("section-calendar").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function goToMonth(monthDate){
    state.selectedDate = clampDate(startOfMonth(monthDate));
    state.view = "month";
    renderCalendarView();
  }

  function handleClicks(){
    document.getElementById("prevMonthBtn").addEventListener("click", function(){
      moveCalendar(-1);
    });

    document.getElementById("nextMonthBtn").addEventListener("click", function(){
      moveCalendar(1);
    });

    document.getElementById("todayMonthBtn").addEventListener("click", function(){
      state.selectedDate = clampDate(getToday());
      renderCalendarView();
    });

    document.getElementById("calendarViewSwitch").addEventListener("click", function(event){
      var tab = event.target.closest("[data-calendar-view]");
      if(!tab) return;
      setCalendarView(tab.getAttribute("data-calendar-view"));
    });

    document.getElementById("calendarViewSwitch").addEventListener("keydown", function(event){
      if(event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-calendar-view]"));
      var current = tabs.indexOf(document.activeElement);
      if(current === -1) return;
      event.preventDefault();
      var direction = event.key === "ArrowRight" ? 1 : -1;
      var nextTab = tabs[(current + direction + tabs.length) % tabs.length];
      nextTab.focus();
      setCalendarView(nextTab.getAttribute("data-calendar-view"));
    });

    document.getElementById("calendarViewViewport").addEventListener("click", function(event){
      var eventButton = event.target.closest("[data-event-date]");
      var yearButton;
      var dateTarget;
      var selected;

      if(eventButton){
        selected = toDate(eventButton.getAttribute("data-event-date"));
        state.selectedDate = clampDate(selected);
        setCalendarView("day");
        return;
      }

      yearButton = event.target.closest("[data-year-month]");
      if(yearButton){
        var parts = yearButton.getAttribute("data-year-month").split("-").map(Number);
        goToMonth(new Date(parts[0], parts[1] - 1, 1, 12));
        return;
      }

      dateTarget = event.target.closest("[data-calendar-date]");
      if(!dateTarget) return;
      selected = toDate(dateTarget.getAttribute("data-calendar-date"));
      state.selectedDate = clampDate(selected);
      if(state.view === "week"){
        setCalendarView("day");
      } else {
        renderCalendarView();
      }
    });

    document.getElementById("holidaySearch").addEventListener("input", function(event){
      state.query = event.target.value.trim().toLowerCase();
      renderAll();
    });

    document.getElementById("section-cosmic").addEventListener("click", function(event){
      var monthButton = event.target.closest("[data-cosmic-month]");
      var dateButton = event.target.closest("[data-cosmic-date]");
      var parts;

      if(monthButton){
        parts = monthButton.getAttribute("data-cosmic-month").split("-").map(Number);
        goToMonth(new Date(parts[0], parts[1] - 1, 1, 12));
        document.getElementById("section-calendar").scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }

      if(dateButton){
        state.selectedDate = clampDate(toDate(dateButton.getAttribute("data-cosmic-date")));
        setCalendarView("day");
        document.getElementById("section-calendar").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });

    document.getElementById("holidayList").addEventListener("click", function(event){
      var button = event.target.closest(".holiday-list-item");
      if(!button) return;
      var selected = HOLIDAYS.find(function(holiday){
        return holiday.isoDate === button.getAttribute("data-date");
      });
      if(!selected) return;
      goToMonth(startOfMonth(selected.dateValue));
      document.getElementById("section-calendar").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    document.getElementById("ptoGroupGrid").addEventListener("click", function(event){
      var button = event.target.closest(".pto-list-item");
      if(!button) return;
      var selected = state.ptoEntries.find(function(entry){
        return entry.isoDate === button.getAttribute("data-pto-date");
      });
      if(!selected) return;
      goToMonth(startOfMonth(selected.dateValue));
      document.getElementById("section-calendar").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    document.getElementById("ptoForm").addEventListener("submit", function(event){
      event.preventDefault();
      savePtoEntry();
    });
  }

  function initSectionNav(){
    var sectionLinks = Array.prototype.slice.call(document.querySelectorAll('#pb-navbar a[href^="#"]'));
    var trackedSections = sectionLinks
      .map(function(link){
        return document.querySelector(link.getAttribute("href"));
      })
      .filter(Boolean);

    if(!trackedSections.length){
      return;
    }

    function setActive(id){
      Array.prototype.forEach.call(sectionLinks, function(link){
        var isActive = link.getAttribute("href") === "#" + id;
        link.parentNode.classList.toggle("active", isActive);
      });
    }

    var observer = new IntersectionObserver(function(entries){
      entries.forEach(function(entry){
        if(entry.isIntersecting){
          setActive(entry.target.id);
        }
      });
    }, {
      rootMargin: "-35% 0px -45% 0px",
      threshold: 0.02
    });

    trackedSections.forEach(function(section){
      observer.observe(section);
    });
  }

  function hydrateData(){
    calendarEventMap = Object.create(null);
    monthGroups = Object.create(null);
    ptoGroups = Object.create(null);

    HOLIDAYS.forEach(function(holiday){
      holiday.kind = "holiday";
      holiday.isoDate = holiday.date;
      holiday.dateValue = toDate(holiday.date);
      holiday.monthDate = startOfMonth(holiday.dateValue);

      var key = dateKey(holiday.dateValue);
      var groupKey = monthKey(holiday.dateValue);

      if(!calendarEventMap[key]){
        calendarEventMap[key] = [];
      }
      calendarEventMap[key].push(holiday);

      if(!monthGroups[groupKey]){
        monthGroups[groupKey] = [];
      }
      monthGroups[groupKey].push(holiday);
    });

    state.ptoEntries = buildMergedPtoEntries();

    state.ptoEntries.forEach(function(entry){
      entry.kind = "pto";
      entry.isoDate = entry.date;
      entry.dateValue = toDate(entry.date);
      entry.monthDate = startOfMonth(entry.dateValue);

      var key = dateKey(entry.dateValue);
      if(!calendarEventMap[key]){
        calendarEventMap[key] = [];
      }
      calendarEventMap[key].push(entry);

      if(!ptoGroups[entry.leaveType]){
        ptoGroups[entry.leaveType] = [];
      }
      ptoGroups[entry.leaveType].push(entry);
    });
  }

  document.addEventListener("DOMContentLoaded", function(){
    state.customPtoEntries = loadCustomPtoEntries();
    hydrateData();
    state.selectedDate = clampDate(getToday());
    state.month = startOfMonth(state.selectedDate);
    resetPtoForm();
    initPtoDatePicker();
    buildCosmicYearMap();
    renderAll();
    handleClicks();
    initSectionNav();
  });
})();
