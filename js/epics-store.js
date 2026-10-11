(function (global) {
  'use strict';

  // A complete workspace is written in one localStorage operation. State changes
  // become visible only after that operation succeeds, including import/reset.
  var STORAGE_KEY = 'manu.epic-workspace.v1';
  var TYPES = ['epic', 'sprint', 'story', 'enhancement'];
  var STATUSES = ['planned', 'active', 'blocked', 'done'];
  var PRIORITIES = ['low', 'medium', 'high', 'urgent'];
  var COLORS = ['teal', 'violet', 'amber', 'rose', 'blue'];
  var PREFIXES = { epic: 'EP', sprint: 'SP', story: 'US', enhancement: 'EN' };
  var PARENT_TYPES = { sprint: 'epic', story: 'sprint', enhancement: 'story' };
  var MUTABLE_FIELDS = ['title', 'description', 'status', 'priority', 'startDate', 'targetDate', 'color'];
  var ACTIVITY_ACTIONS = ['created', 'updated', 'commented', 'comment-deleted', 'deleted', 'settings'];
  var MAX_ITEMS = 10000;
  var MAX_COMMENTS = 2000;
  var MAX_ACTIVITY = 500;
  var MAX_IMPORT_LENGTH = 10 * 1024 * 1024;
  var subscribers = [];
  var localSequence = 0;
  var status = { available: true, error: null };
  var corruptStorage = false;
  var unreadableStorage = false;
  var lastPersistedRaw;
  var state = emptyState();

  function emptyState() {
    return { version: 1, items: [], activity: [], settings: { displayName: 'Manu' }, nextNumber: 1 };
  }

  function copy(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function fail(message) {
    throw new Error(message);
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function requiredRecord(value, name) {
    if (!isRecord(value)) fail(name + ' must be an object.');
    return value;
  }

  function string(value, name, maximum, allowEmpty, trim) {
    if (typeof value !== 'string') fail(name + ' must be text.');
    var result = trim ? value.trim() : value;
    if (!allowEmpty && !result.trim()) fail(name + ' cannot be empty.');
    if (result.length > maximum) fail(name + ' must be ' + maximum + ' characters or fewer.');
    return result;
  }

  function identifier(value, name) {
    var result = string(value, name, 100, false, false);
    if (!/^[a-zA-Z0-9_-]+$/.test(result)) fail(name + ' contains unsupported characters.');
    return result;
  }

  function option(value, allowed, name) {
    if (allowed.indexOf(value) === -1) fail(name + ' is not supported.');
    return value;
  }

  function date(value, name) {
    if (value === '') return value;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      fail(name + ' must use YYYY-MM-DD.');
    }
    var parsed = new Date(value + 'T00:00:00.000Z');
    if (!isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || value.slice(0, 4) === '0000') {
      fail(name + ' must be a real calendar date.');
    }
    return value;
  }

  function timestamp(value, name) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
      fail(name + ' must be an ISO timestamp.');
    }
    var parsed = new Date(value);
    if (!isFinite(parsed.getTime()) || parsed.toISOString() !== value) fail(name + ' is invalid.');
    return value;
  }

  function label(type, number) {
    return PREFIXES[type] + '-' + ('000' + number).slice(-Math.max(3, String(number).length));
  }

  function makeId() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    localSequence += 1;
    return 'work-' + Date.now().toString(36) + '-' + localSequence.toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function now() {
    return new Date().toISOString();
  }

  function touch(item) {
    // Keep updates valid if the system clock moves back or a backup contains
    // timestamps from a machine whose clock was ahead of this browser.
    item.updatedAt = [item.updatedAt, now()].sort().pop();
  }

  function find(id, source) {
    return (source || state).items.find(function (item) { return item.id === id; }) || null;
  }

  function requireItem(id, source) {
    var item = find(id, source);
    if (!item) fail('This work item no longer exists. Return to the workspace and try again.');
    return item;
  }

  function normalizeComment(value) {
    requiredRecord(value, 'Comment');
    return {
      id: identifier(value.id, 'Comment ID'),
      text: string(value.text, 'Comment', 5000, false, true),
      author: string(value.author, 'Comment author', 60, false, true),
      createdAt: timestamp(value.createdAt, 'Comment created date')
    };
  }

  function normalizeItem(value) {
    requiredRecord(value, 'Work item');
    var type = option(value.type, TYPES, 'Work item type');
    if (!Number.isSafeInteger(value.number) || value.number < 1) fail('Work item number must be a positive integer.');
    var itemLabel = label(type, value.number);
    if (value.label !== undefined && value.label !== itemLabel) fail('Work item label does not match its number.');
    if (!Array.isArray(value.comments) || value.comments.length > MAX_COMMENTS) fail('Work item comments must be a list of at most ' + MAX_COMMENTS + ' comments.');
    var item = {
      id: identifier(value.id, 'Work item ID'),
      number: value.number,
      label: itemLabel,
      type: type,
      parentId: value.parentId === null ? null : identifier(value.parentId, 'Parent ID'),
      title: string(value.title, 'Title', 180, false, true),
      description: string(value.description, 'Description', 20000, true, false),
      status: option(value.status, STATUSES, 'Status'),
      priority: option(value.priority, PRIORITIES, 'Priority'),
      startDate: date(value.startDate, 'Start date'),
      targetDate: date(value.targetDate, 'Target date'),
      color: option(value.color, COLORS, 'Color'),
      createdAt: timestamp(value.createdAt, 'Created date'),
      updatedAt: timestamp(value.updatedAt, 'Updated date'),
      comments: value.comments.map(normalizeComment)
    };
    if (item.startDate && item.targetDate && item.targetDate < item.startDate) fail('Target date must be on or after the start date.');
    if (item.updatedAt < item.createdAt) fail('Updated date cannot precede the created date.');
    return item;
  }

  function normalizeActivity(value) {
    requiredRecord(value, 'Activity');
    var action = option(value.action, ACTIVITY_ACTIONS, 'Activity action');
    return {
      id: identifier(value.id, 'Activity ID'),
      action: action,
      itemId: value.itemId === null ? null : identifier(value.itemId, 'Activity work item ID'),
      itemType: value.itemType === null ? null : option(value.itemType, TYPES, 'Activity work item type'),
      title: string(value.title, 'Activity title', 180, false, true),
      author: string(value.author, 'Activity author', 60, false, true),
      createdAt: timestamp(value.createdAt, 'Activity date')
    };
  }

  function validateState(value) {
    requiredRecord(value, 'Workspace');
    if (value.version !== 1) fail('This backup uses an unsupported workspace version.');
    if (!Array.isArray(value.items) || value.items.length > MAX_ITEMS) fail('Workspace must contain at most ' + MAX_ITEMS + ' work items.');
    if (!Array.isArray(value.activity) || value.activity.length > MAX_ACTIVITY) fail('Workspace activity must contain at most ' + MAX_ACTIVITY + ' entries.');
    requiredRecord(value.settings, 'Workspace settings');
    if (!Number.isSafeInteger(value.nextNumber) || value.nextNumber < 1) fail('The next work item number must be a positive integer.');
    var result = {
      version: 1,
      items: value.items.map(normalizeItem),
      activity: value.activity.map(normalizeActivity),
      settings: { displayName: string(value.settings.displayName, 'Display name', 60, false, true) },
      nextNumber: value.nextNumber
    };
    var byId = Object.create(null);
    var numbers = Object.create(null);
    var allIds = Object.create(null);
    var maxNumber = 0;
    result.items.forEach(function (item) {
      if (byId[item.id]) fail('The backup contains duplicate work item IDs.');
      if (numbers[item.number]) fail('The backup contains duplicate work item numbers.');
      byId[item.id] = item;
      numbers[item.number] = true;
      allIds[item.id] = true;
      maxNumber = Math.max(maxNumber, item.number);
    });
    if (result.nextNumber <= maxNumber) fail('The next work item number must follow all existing numbers.');
    result.items.forEach(function (item) {
      if (item.type === 'epic') {
        if (item.parentId !== null) fail('An epic cannot have a parent.');
      } else {
        var parent = byId[item.parentId];
        if (!parent) fail('The backup contains a work item without its parent.');
        if (parent.type !== PARENT_TYPES[item.type]) fail('Work items must follow Epic → Sprint → User Story → Enhancement.');
      }
      var seen = Object.create(null);
      var cursor = item;
      while (cursor) {
        if (seen[cursor.id]) fail('The backup contains a cycle in its work item hierarchy.');
        seen[cursor.id] = true;
        cursor = cursor.parentId === null ? null : byId[cursor.parentId];
      }
      item.comments.forEach(function (comment) {
        if (allIds[comment.id]) fail('The backup contains duplicate record IDs.');
        allIds[comment.id] = true;
      });
    });
    result.activity.forEach(function (entry) {
      if (allIds[entry.id]) fail('The backup contains duplicate record IDs.');
      allIds[entry.id] = true;
      if ((entry.itemId === null) !== (entry.itemType === null)) fail('Activity work item details are incomplete.');
    });
    return result;
  }

  function readJSON(raw) {
    if (typeof raw !== 'string' || raw.length > MAX_IMPORT_LENGTH) fail('Choose a workspace backup smaller than 10 MB.');
    var parsed;
    try { parsed = JSON.parse(raw); } catch (error) { fail('The backup is not valid JSON. Choose a workspace JSON export.'); }
    return validateState(parsed);
  }

  function notify(event) {
    subscribers.slice().forEach(function (subscriber) {
      try { subscriber(copy(state), event); } catch (error) {
        if (global.console && global.console.error) global.console.error('Epic workspace listener failed.', error);
      }
    });
  }

  function writeError(error) {
    if (error && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
      return 'Browser storage is full. Export your workspace, free some browser storage, and try again. Your last saved workspace is unchanged.';
    }
    return 'Your browser could not save this workspace. Enable local storage for this site, or open it in a regular browser window, and try again. Your last saved workspace is unchanged.';
  }

  function commit(candidate, event, recovery) {
    if (corruptStorage && !recovery) fail(status.error);
    var validated = validateState(candidate);
    var serialized = JSON.stringify(validated);
    var currentRaw;
    try {
      currentRaw = global.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      unreadableStorage = true;
      status = { available: false, error: writeError(error) };
      notify({ type: 'storage-error' });
      fail(status.error);
    }
    if (currentRaw !== lastPersistedRaw) {
      adoptSavedValue(currentRaw, true);
      fail('Another tab changed this workspace while you were saving. The latest saved work is now shown. Review it and try your change again.');
    }
    try {
      global.localStorage.setItem(STORAGE_KEY, serialized);
    } catch (error) {
      status = { available: false, error: writeError(error) };
      notify({ type: 'storage-error' });
      fail(status.error);
    }
    state = validated;
    lastPersistedRaw = serialized;
    corruptStorage = false;
    unreadableStorage = false;
    status = { available: true, error: null };
    notify(event);
  }

  function addActivity(candidate, action, item) {
    candidate.activity.unshift({
      id: makeId(),
      action: action,
      itemId: item ? item.id : null,
      itemType: item ? item.type : null,
      title: item ? item.title : 'Workspace settings updated',
      author: candidate.settings.displayName,
      createdAt: now()
    });
    candidate.activity = candidate.activity.slice(0, MAX_ACTIVITY);
  }

  function create(fields) {
    prepareMutation();
    requiredRecord(fields, 'New work item');
    if (state.items.length >= MAX_ITEMS) fail('This workspace has reached its limit of ' + MAX_ITEMS + ' work items.');
    var type = option(fields.type, TYPES, 'Work item type');
    var parentId = fields.parentId === undefined ? null : fields.parentId;
    var parent = parentId === null ? null : requireItem(parentId);
    if (type === 'epic' && parent) fail('An epic cannot have a parent.');
    if (type !== 'epic' && (!parent || parent.type !== PARENT_TYPES[type])) fail('Work items must follow Epic → Sprint → User Story → Enhancement.');
    var createdAt = now();
    var item = normalizeItem({
      id: makeId(), number: state.nextNumber, type: type, parentId: parentId,
      title: fields.title,
      description: fields.description === undefined ? '' : fields.description,
      status: fields.status === undefined ? 'planned' : fields.status,
      priority: fields.priority === undefined ? 'medium' : fields.priority,
      startDate: fields.startDate === undefined ? '' : fields.startDate,
      targetDate: fields.targetDate === undefined ? '' : fields.targetDate,
      color: fields.color === undefined ? (parent ? parent.color : 'teal') : fields.color,
      createdAt: createdAt, updatedAt: createdAt, comments: []
    });
    var candidate = copy(state);
    candidate.items.push(item);
    candidate.nextNumber += 1;
    addActivity(candidate, 'created', item);
    commit(candidate, { type: 'created', itemId: item.id });
    return copy(requireItem(item.id));
  }

  function update(id, fields) {
    prepareMutation();
    requiredRecord(fields, 'Work item changes');
    var original = requireItem(id);
    Object.keys(fields).forEach(function (field) {
      if (MUTABLE_FIELDS.indexOf(field) === -1) fail('The ' + field + ' field cannot be changed.');
    });
    var candidate = copy(state);
    var item = requireItem(id, candidate);
    Object.keys(fields).forEach(function (field) { item[field] = fields[field]; });
    item = normalizeItem(item);
    if (JSON.stringify(item) === JSON.stringify(original)) return copy(original);
    touch(item);
    candidate.items = candidate.items.map(function (record) { return record.id === id ? item : record; });
    addActivity(candidate, 'updated', item);
    commit(candidate, { type: 'updated', itemId: id });
    return copy(requireItem(id));
  }

  function addComment(id, text) {
    prepareMutation();
    var original = requireItem(id);
    if (original.comments.length >= MAX_COMMENTS) fail('This work item has reached its limit of ' + MAX_COMMENTS + ' comments.');
    var comment = normalizeComment({ id: makeId(), text: text, author: state.settings.displayName, createdAt: now() });
    var candidate = copy(state);
    var item = requireItem(id, candidate);
    item.comments.push(comment);
    touch(item);
    addActivity(candidate, 'commented', item);
    commit(candidate, { type: 'commented', itemId: id, commentId: comment.id });
    return copy(comment);
  }

  function deleteComment(id, commentId) {
    prepareMutation();
    var candidate = copy(state);
    var item = requireItem(id, candidate);
    var index = item.comments.findIndex(function (comment) { return comment.id === commentId; });
    if (index === -1) fail('This comment no longer exists.');
    item.comments.splice(index, 1);
    touch(item);
    addActivity(candidate, 'comment-deleted', item);
    commit(candidate, { type: 'comment-deleted', itemId: id, commentId: commentId });
    return true;
  }

  function descendants(id) {
    var result = [];
    function visit(parentId) {
      state.items.filter(function (item) { return item.parentId === parentId; }).forEach(function (item) {
        result.push(item);
        visit(item.id);
      });
    }
    if (find(id)) visit(id);
    return copy(result);
  }

  function remove(id) {
    prepareMutation();
    var original = requireItem(id);
    var removed = [id].concat(descendants(id).map(function (item) { return item.id; }));
    var candidate = copy(state);
    candidate.items = candidate.items.filter(function (item) { return removed.indexOf(item.id) === -1; });
    addActivity(candidate, 'deleted', original);
    commit(candidate, { type: 'deleted', itemId: id, removedIds: removed.slice() });
    return removed.length;
  }

  function ancestors(id) {
    var result = [];
    var item = find(id);
    while (item && item.parentId !== null) {
      item = find(item.parentId);
      if (item) result.unshift(item);
    }
    return copy(result);
  }

  function getProgress(id) {
    var items = id === null || id === undefined ? state.items : (find(id) ? [find(id)].concat(descendants(id)) : []);
    var parentIds = Object.create(null);
    items.forEach(function (item) { if (item.parentId !== null) parentIds[item.parentId] = true; });
    var leaves = items.filter(function (item) { return !parentIds[item.id]; });
    var done = leaves.filter(function (item) { return item.status === 'done'; }).length;
    return { done: done, total: leaves.length, percent: leaves.length ? Math.round(done / leaves.length * 100) : 0 };
  }

  function updateSettings(fields) {
    prepareMutation();
    requiredRecord(fields, 'Workspace settings');
    Object.keys(fields).forEach(function (field) {
      if (field !== 'displayName') fail('The ' + field + ' setting is not supported.');
    });
    if (fields.displayName === undefined) return copy(state.settings);
    var displayName = string(fields.displayName, 'Display name', 60, false, true);
    if (displayName === state.settings.displayName) return copy(state.settings);
    var candidate = copy(state);
    candidate.settings.displayName = displayName;
    addActivity(candidate, 'settings', null);
    commit(candidate, { type: 'settings' });
    return copy(state.settings);
  }

  function adoptSavedValue(raw, emit) {
    if (raw === lastPersistedRaw && !unreadableStorage) return;
    var candidate;
    try { candidate = raw === null ? emptyState() : readJSON(raw); } catch (error) {
      lastPersistedRaw = raw;
      unreadableStorage = false;
      corruptStorage = true;
      status = { available: false, error: 'Saved workspace data is damaged or unsupported. Import a valid backup or use Reset workspace to recover. The original browser data has been preserved.' };
      if (emit) notify({ type: 'storage-error' });
      fail(status.error);
    }
    state = candidate;
    lastPersistedRaw = raw;
    unreadableStorage = false;
    corruptStorage = false;
    status = { available: true, error: null };
    if (emit) notify({ type: 'external-update' });
  }

  function readSavedValue(emit) {
    var raw;
    try { raw = global.localStorage.getItem(STORAGE_KEY); } catch (error) {
      unreadableStorage = true;
      status = { available: false, error: writeError(error) };
      if (emit) notify({ type: 'storage-error' });
      fail(status.error);
    }
    adoptSavedValue(raw, emit);
  }

  function prepareMutation() {
    // Storage events can be delayed in a background tab. Read the latest saved
    // hierarchy before applying each operation so independent changes survive.
    readSavedValue(true);
    if (corruptStorage) fail(status.error);
  }

  try { readSavedValue(false); } catch (error) { /* Preserve the saved value for explicit recovery. */ }

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('storage', function (event) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      try {
        if (event.storageArea && event.storageArea !== global.localStorage) return;
        // Read disk rather than event.newValue: a queued event may describe an
        // older write than this tab has already observed or saved itself.
        readSavedValue(true);
      } catch (error) {
        // readSavedValue has already preserved the view and reported the error.
      }
    });
  }

  global.EpicStore = Object.freeze({
    getState: function () { return copy(state); },
    getItem: function (id) { var item = find(id); return item ? copy(item) : null; },
    children: function (parentId) {
      var normalizedParent = parentId === undefined ? null : parentId;
      return copy(state.items.filter(function (item) { return item.parentId === normalizedParent; }));
    },
    descendants: descendants,
    ancestors: ancestors,
    getProgress: getProgress,
    create: create,
    update: update,
    addComment: addComment,
    deleteComment: deleteComment,
    remove: remove,
    updateSettings: updateSettings,
    subscribe: function (callback) {
      if (typeof callback !== 'function') fail('A workspace listener must be a function.');
      subscribers.push(callback);
      return function () { subscribers = subscribers.filter(function (subscriber) { return subscriber !== callback; }); };
    },
    exportData: function () { return JSON.stringify(state, null, 2); },
    importData: function (raw) {
      var candidate = readJSON(raw);
      commit(candidate, { type: 'imported' }, true);
      return copy(state);
    },
    reset: function () {
      commit(emptyState(), { type: 'reset' }, true);
      return copy(state);
    },
    storageStatus: function () { return copy(status); }
  });
})(window);
