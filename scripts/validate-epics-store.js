#!/usr/bin/env node
'use strict';

// Dependency-free persistence and hierarchy contracts. Run with:
//   node scripts/validate-epics-store.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'epics-store.js'), 'utf8');
const STORAGE_KEY = 'manu.epic-workspace.v1';
let idSequence = 0;
let passed = 0;

function plain(value) { return JSON.parse(JSON.stringify(value)); }
function storageFailure(name, message) { const error = new Error(message); error.name = name; return error; }

function createEnvironment(saved, sharedValues) {
  const values = sharedValues || new Map(saved === undefined ? [] : [[STORAGE_KEY, saved]]);
  const listeners = {};
  const environment = { failAccess: false, failRead: false, failWrite: false, writes: 0, reads: 0, beforeRead: null, values, listeners };
  const localStorage = {
    getItem(key) {
      if (environment.failRead) throw storageFailure('SecurityError', 'Storage blocked');
      environment.reads += 1;
      if (environment.beforeRead) environment.beforeRead(environment.reads);
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      if (environment.failWrite) throw storageFailure('QuotaExceededError', 'Storage full');
      environment.writes += 1;
      values.set(key, String(value));
    }
  };
  const window = {
    crypto: { randomUUID() { idSequence += 1; return `uuid-${idSequence}`; } },
    console,
    addEventListener(type, callback) { (listeners[type] ||= []).push(callback); }
  };
  Object.defineProperty(window, 'localStorage', {
    get() {
      if (environment.failAccess) throw storageFailure('SecurityError', 'Storage access blocked');
      return localStorage;
    }
  });
  environment.window = window;
  environment.storage = localStorage;
  environment.load = () => {
    vm.runInNewContext(source, { window }, { filename: 'js/epics-store.js' });
    environment.store = window.EpicStore;
    return environment.store;
  };
  environment.dispatch = (event, persist = true) => {
    if (persist && event.storageArea === localStorage) {
      if (event.key === null) values.clear();
      else if (event.key === STORAGE_KEY) {
        if (event.newValue === null) values.delete(STORAGE_KEY);
        else values.set(STORAGE_KEY, event.newValue);
      }
    }
    (listeners.storage || []).forEach((callback) => callback(event));
  };
  return environment;
}

function fixture() {
  const environment = createEnvironment();
  const store = environment.load();
  const epic = store.create({ type: 'epic', title: 'Launch Observatory', color: 'violet' });
  const sprint = store.create({ type: 'sprint', parentId: epic.id, title: 'Sprint One' });
  const story = store.create({ type: 'story', parentId: sprint.id, title: 'Build mission control' });
  const enhancement = store.create({ type: 'enhancement', parentId: story.id, title: 'Polish launch animation' });
  return { environment, store, epic, sprint, story, enhancement };
}

function test(name, callback) {
  try { callback(); passed += 1; process.stdout.write(`✓ ${name}\n`); }
  catch (error) { process.stderr.write(`✗ ${name}\n${error.stack}\n`); process.exitCode = 1; }
}

function unchangedOnFailure(environment, callback, expected) {
  const before = environment.store.exportData();
  const persisted = environment.values.get(STORAGE_KEY);
  const writes = environment.writes;
  assert.throws(callback, expected);
  assert.equal(environment.store.exportData(), before, 'In-memory workspace changed after failure');
  assert.equal(environment.values.get(STORAGE_KEY), persisted, 'Persisted workspace changed after failure');
  assert.equal(environment.writes, writes, 'Failed operation wrote browser storage');
}

test('The workspace starts empty and exposes its complete classic-script API', () => {
  const environment = createEnvironment();
  const store = environment.load();
  assert.deepEqual(plain(store.getState()), { version: 1, items: [], activity: [], settings: { displayName: 'Manu' }, nextNumber: 1 });
  assert.deepEqual(plain(store.storageStatus()), { available: true, error: null });
  ['getState', 'create', 'update', 'addComment', 'deleteComment', 'remove', 'getItem', 'children', 'descendants', 'ancestors', 'getProgress', 'subscribe', 'exportData', 'importData', 'updateSettings', 'reset', 'storageStatus'].forEach((method) => assert.equal(typeof store[method], 'function'));
  assert.equal(environment.writes, 0);
});

test('Creating all four levels persists stable numbers, labels, defaults, and inherited colors', () => {
  const { environment, store, epic, sprint, story, enhancement } = fixture();
  assert.deepEqual([epic.label, sprint.label, story.label, enhancement.label], ['EP-001', 'SP-002', 'US-003', 'EN-004']);
  assert.deepEqual([epic.number, sprint.number, story.number, enhancement.number], [1, 2, 3, 4]);
  assert.equal(enhancement.color, 'violet');
  assert.equal(enhancement.priority, 'medium');
  assert.equal(enhancement.status, 'planned');
  assert.equal(enhancement.startDate, '');
  assert.equal(enhancement.targetDate, '');
  assert.equal(store.getState().nextNumber, 5);
  assert.equal(store.getState().activity[0].action, 'created');
  assert.equal(JSON.parse(environment.values.get(STORAGE_KEY)).items.length, 4);
  assert.equal(environment.writes, 4);
});

test('Hierarchy queries return detached arrays and ancestors in root-first order', () => {
  const { store, epic, sprint, story, enhancement } = fixture();
  assert.deepEqual(plain(store.children(null).map((item) => item.id)), [epic.id]);
  assert.deepEqual(plain(store.children(epic.id).map((item) => item.id)), [sprint.id]);
  assert.deepEqual(plain(store.descendants(epic.id).map((item) => item.id)), [sprint.id, story.id, enhancement.id]);
  assert.deepEqual(plain(store.ancestors(enhancement.id).map((item) => item.id)), [epic.id, sprint.id, story.id]);
  const snapshot = store.getState();
  snapshot.items[0].title = 'Changed outside the store';
  store.getItem(epic.id).title = 'Changed returned item';
  store.children(null)[0].comments.push({ text: 'Injected' });
  assert.equal(store.getItem(epic.id).title, epic.title);
  assert.equal(store.getItem(epic.id).comments.length, 0);
  assert.equal(store.getItem('missing'), null);
});

test('Reloading the classic script restores the complete saved workspace', () => {
  const { environment, store, story } = fixture();
  store.update(story.id, { description: 'A reliable workspace', startDate: '2026-10-11', targetDate: '2026-10-22' });
  store.addComment(story.id, 'Ready for review');
  const snapshot = store.exportData();
  const restored = createEnvironment(environment.values.get(STORAGE_KEY)).load();
  assert.equal(restored.exportData(), snapshot);
});

test('Progress rolls up completed descendant leaves and counts an empty item as one leaf', () => {
  const { store, epic, sprint, story, enhancement } = fixture();
  assert.deepEqual(plain(store.getProgress(epic.id)), { done: 0, total: 1, percent: 0 });
  store.update(enhancement.id, { status: 'done' });
  [epic, sprint, story, enhancement].forEach((item) => assert.deepEqual(plain(store.getProgress(item.id)), { done: 1, total: 1, percent: 100 }));
  store.create({ type: 'enhancement', parentId: story.id, title: 'Another improvement' });
  assert.deepEqual(plain(store.getProgress(epic.id)), { done: 1, total: 2, percent: 50 });
  const emptyEpic = store.create({ type: 'epic', title: 'An upcoming initiative', status: 'done' });
  assert.deepEqual(plain(store.getProgress(emptyEpic.id)), { done: 1, total: 1, percent: 100 });
  assert.deepEqual(plain(store.getProgress(null)), { done: 2, total: 3, percent: 67 });
  assert.deepEqual(plain(store.getProgress('missing')), { done: 0, total: 0, percent: 0 });
});

test('Dates validate real calendar values, leap years, and chronology without partial saves', () => {
  const { environment, store, epic } = fixture();
  unchangedOnFailure(environment, () => store.update(epic.id, { startDate: '2026-02-29' }), /real calendar date/);
  unchangedOnFailure(environment, () => store.update(epic.id, { targetDate: '2026-02-30' }), /real calendar date/);
  unchangedOnFailure(environment, () => store.update(epic.id, { startDate: '2026-12-01', targetDate: '2026-11-01' }), /on or after/);
  unchangedOnFailure(environment, () => store.update(epic.id, { startDate: '10/11/2026' }), /YYYY-MM-DD/);
  unchangedOnFailure(environment, () => store.update(epic.id, { startDate: '0000-01-01' }), /real calendar date/);
  store.update(epic.id, { startDate: '2028-02-29', targetDate: '2028-02-29' });
  assert.equal(store.getItem(epic.id).startDate, '2028-02-29');
  store.update(epic.id, { startDate: '', targetDate: '' });
  assert.equal(store.getItem(epic.id).targetDate, '');
});

test('Invalid titles, enums, immutable fields, and skipped hierarchy levels fail safely', () => {
  const { environment, store, epic, story } = fixture();
  unchangedOnFailure(environment, () => store.create({ type: 'epic', title: '  ' }), /cannot be empty/);
  unchangedOnFailure(environment, () => store.create({ type: 'epic', title: 'a'.repeat(181) }), /180 characters/);
  unchangedOnFailure(environment, () => store.create({ type: 'epic', title: 'Wrong', parentId: epic.id }), /cannot have a parent/);
  unchangedOnFailure(environment, () => store.create({ type: 'story', title: 'Skipped', parentId: epic.id }), /Epic → Sprint/);
  unchangedOnFailure(environment, () => store.create({ type: 'sprint', title: 'Orphan' }), /Epic → Sprint/);
  unchangedOnFailure(environment, () => store.create({ type: 'sprint', title: 'Missing', parentId: 'absent' }), /no longer exists/);
  unchangedOnFailure(environment, () => store.update(story.id, { status: 'complete' }), /not supported/);
  unchangedOnFailure(environment, () => store.update(story.id, { priority: 'critical' }), /not supported/);
  unchangedOnFailure(environment, () => store.update(story.id, { color: 'green' }), /not supported/);
  unchangedOnFailure(environment, () => store.update(story.id, { parentId: story.id }), /cannot be changed/);
  unchangedOnFailure(environment, () => store.update(story.id, { description: 'a'.repeat(20001) }), /20000 characters/);
});

test('Comments save text and author, remain detached, and support deletion', () => {
  const { environment, store, story } = fixture();
  store.updateSettings({ displayName: '  Manu Chaitanya  ' });
  const comment = store.addComment(story.id, '  <script>plain text</script> Review the launch!  ');
  assert.equal(comment.author, 'Manu Chaitanya');
  assert.equal(comment.text, '<script>plain text</script> Review the launch!');
  comment.text = 'Mutated by caller';
  assert.equal(store.getItem(story.id).comments[0].text, '<script>plain text</script> Review the launch!');
  assert.equal(store.getState().activity[0].action, 'commented');
  unchangedOnFailure(environment, () => store.addComment(story.id, '  '), /cannot be empty/);
  unchangedOnFailure(environment, () => store.addComment(story.id, 'a'.repeat(5001)), /5000 characters/);
  assert.equal(store.deleteComment(story.id, comment.id), true);
  assert.equal(store.getItem(story.id).comments.length, 0);
  unchangedOnFailure(environment, () => store.deleteComment(story.id, comment.id), /no longer exists/);
});

test('Recursive deletion removes exactly a selected branch and retains stable numbering', () => {
  const { store, epic, sprint, story, enhancement } = fixture();
  const otherEpic = store.create({ type: 'epic', title: 'A separate initiative' });
  assert.equal(store.remove(sprint.id), 3);
  [sprint, story, enhancement].forEach((item) => assert.equal(store.getItem(item.id), null));
  assert.equal(store.getItem(epic.id).id, epic.id);
  assert.equal(store.getItem(otherEpic.id).id, otherEpic.id);
  assert.equal(store.getState().activity[0].action, 'deleted');
  const newSprint = store.create({ type: 'sprint', parentId: epic.id, title: 'Next iteration' });
  assert.equal(newSprint.number, 6);
  assert.equal(store.remove(epic.id), 2);
  assert.deepEqual(plain(store.children(null).map((item) => item.id)), [otherEpic.id]);
});

test('Subscribers see saved detached snapshots and unsubscribe cleanly', () => {
  const environment = createEnvironment();
  const store = environment.load();
  const events = [];
  const unsubscribe = store.subscribe((snapshot, event) => {
    assert.equal(JSON.parse(environment.values.get(STORAGE_KEY)).items.length, snapshot.items.length);
    events.push(event.type);
    snapshot.items.length = 0;
  });
  const epic = store.create({ type: 'epic', title: 'Listener contract' });
  store.update(epic.id, { status: 'active' });
  assert.equal(store.getState().items.length, 1);
  unsubscribe();
  store.addComment(epic.id, 'No more subscriber notifications');
  assert.deepEqual(events, ['created', 'updated']);
});

test('An unchanged update avoids writing storage or generating duplicate activity', () => {
  const { environment, store, epic } = fixture();
  const writes = environment.writes;
  const before = store.exportData();
  store.update(epic.id, { title: epic.title, status: epic.status });
  store.updateSettings({ displayName: 'Manu' });
  assert.equal(environment.writes, writes);
  assert.equal(store.exportData(), before);
});

test('Items remain editable when an imported backup contains future timestamps', () => {
  const { store, epic } = fixture();
  const backup = JSON.parse(store.exportData());
  backup.items[0].createdAt = '2099-01-01T00:00:00.000Z';
  backup.items[0].updatedAt = '2099-01-02T00:00:00.000Z';
  store.importData(JSON.stringify(backup));
  store.update(epic.id, { title: 'Editable after a clock correction' });
  store.addComment(epic.id, 'Clock differences do not prevent saving');
  assert.equal(store.getItem(epic.id).title, 'Editable after a clock correction');
  assert.equal(store.getItem(epic.id).updatedAt, '2099-01-02T00:00:00.000Z');
});

test('JSON export/import round trips the complete hierarchy, settings, and comments', () => {
  const { store, story } = fixture();
  store.updateSettings({ displayName: 'Mission owner' });
  store.addComment(story.id, 'Track acceptance criteria');
  const exported = store.exportData();
  const target = createEnvironment();
  const targetStore = target.load();
  targetStore.importData(exported);
  assert.equal(targetStore.exportData(), exported);
  assert.equal(JSON.parse(target.values.get(STORAGE_KEY)).items.length, 4);
  assert.equal(targetStore.getItem(story.id).comments[0].author, 'Mission owner');
});

test('Imports reject malformed schema, IDs, orphans, cycles, and inconsistent numbering atomically', () => {
  const { environment, store } = fixture();
  const original = JSON.parse(store.exportData());
  const mutations = [
    (value) => { value.version = 2; },
    (value) => { value.items[1].parentId = 'missing'; },
    (value) => { value.items[1].parentId = value.items[2].id; },
    (value) => { value.items[0].parentId = value.items[3].id; },
    (value) => { value.items[1].id = value.items[0].id; },
    (value) => { value.items[1].number = value.items[0].number; value.items[1].label = 'SP-001'; },
    (value) => { value.items[0].label = 'EP-999'; },
    (value) => { value.nextNumber = 4; },
    (value) => { value.nextNumber = 1.5; },
    (value) => { value.items[0].comments = {}; },
    (value) => { value.items[0].priority = 'critical'; },
    (value) => { value.items[0].updatedAt = 'not a timestamp'; },
    (value) => { value.items[0].description = 'x'.repeat(20001); },
    (value) => { value.items[0].startDate = '2026-10-12'; value.items[0].targetDate = '2026-10-11'; },
    (value) => { value.settings.displayName = ''; },
    (value) => { value.activity[0].id = value.items[0].id; },
    (value) => { value.activity[0].itemType = null; }
  ];
  mutations.forEach((mutate) => {
    const invalid = plain(original);
    mutate(invalid);
    unchangedOnFailure(environment, () => store.importData(JSON.stringify(invalid)), /./);
  });
  unchangedOnFailure(environment, () => store.importData('{broken'), /not valid JSON/);
  unchangedOnFailure(environment, () => store.importData(' '.repeat(10 * 1024 * 1024 + 1)), /smaller than 10 MB/);
});

test('Imports reject duplicate comment IDs across items', () => {
  const { environment, store, epic, story } = fixture();
  store.addComment(epic.id, 'First comment');
  store.addComment(story.id, 'Second comment');
  const invalid = JSON.parse(store.exportData());
  invalid.items[2].comments[0].id = invalid.items[0].comments[0].id;
  unchangedOnFailure(environment, () => store.importData(JSON.stringify(invalid)), /duplicate record IDs/);
});

test('A corrupt stored workspace stays preserved until explicit valid import or reset', () => {
  const corrupt = '{"version":1,"broken":true}';
  const environment = createEnvironment(corrupt);
  const store = environment.load();
  assert.equal(store.getState().items.length, 0);
  assert.equal(store.storageStatus().available, false);
  assert.match(store.storageStatus().error, /preserved/);
  unchangedOnFailure(environment, () => store.create({ type: 'epic', title: 'Do not overwrite damaged data' }), /Import a valid backup/);
  assert.equal(environment.values.get(STORAGE_KEY), corrupt);
  const backup = fixture().store.exportData();
  store.importData(backup);
  assert.equal(store.getState().items.length, 4);
  assert.equal(store.storageStatus().available, true);
  const resetEnvironment = createEnvironment('not JSON');
  const resetStore = resetEnvironment.load();
  resetStore.reset();
  assert.equal(resetStore.storageStatus().available, true);
  resetStore.create({ type: 'epic', title: 'Recovered' });
  assert.equal(resetStore.getState().items.length, 1);
});

test('Quota errors preserve state, persisted data, numbering, comments, and imports', () => {
  const { environment, store, epic, story } = fixture();
  const comment = store.addComment(story.id, 'Keep this comment');
  const backup = fixture().store.exportData();
  environment.failWrite = true;
  [
    () => store.create({ type: 'epic', title: 'Unsaved initiative' }),
    () => store.update(epic.id, { title: 'Unsaved title' }),
    () => store.addComment(story.id, 'Unsaved comment'),
    () => store.deleteComment(story.id, comment.id),
    () => store.remove(epic.id),
    () => store.updateSettings({ displayName: 'Unsaved owner' }),
    () => store.importData(backup),
    () => store.reset()
  ].forEach((operation) => unchangedOnFailure(environment, operation, /storage is full/));
  assert.equal(store.storageStatus().available, false);
  assert.equal(store.getItem(story.id).comments.length, 1);
  environment.failWrite = false;
  const recovered = store.create({ type: 'epic', title: 'Saved after space is freed' });
  assert.equal(recovered.number, 5);
  assert.equal(store.storageStatus().available, true);
});

test('Unavailable storage loads safely but refuses unsaved changes and can recover', () => {
  const environment = createEnvironment();
  environment.failAccess = true;
  const store = environment.load();
  assert.equal(store.storageStatus().available, false);
  assert.equal(store.getState().items.length, 0);
  unchangedOnFailure(environment, () => store.create({ type: 'epic', title: 'Blocked write' }), /Enable local storage/);
  environment.failAccess = false;
  store.create({ type: 'epic', title: 'Browser storage restored' });
  assert.equal(store.storageStatus().available, true);
});

test('Read errors do not destroy the stored workspace', () => {
  const backup = fixture().store.exportData();
  const environment = createEnvironment(backup);
  environment.failRead = true;
  const store = environment.load();
  assert.equal(store.storageStatus().available, false);
  assert.equal(environment.values.get(STORAGE_KEY), backup);
  assert.equal(environment.writes, 0);
  unchangedOnFailure(environment, () => store.create({ type: 'epic', title: 'Avoid overwriting unseen saved work' }), /Enable local storage/);
  environment.failRead = false;
  const recovered = store.create({ type: 'epic', title: 'Restore existing work before saving' });
  assert.equal(recovered.number, 5);
  assert.equal(store.getState().items.length, 5);
});

test('Cross-tab storage updates replace state without duplicate writes and ignore unrelated keys', () => {
  const environment = createEnvironment();
  const store = environment.load();
  const backup = fixture().store.exportData();
  const events = [];
  store.subscribe((snapshot, event) => events.push(event.type));
  environment.dispatch({ key: 'another-workspace', newValue: backup, storageArea: environment.storage });
  assert.equal(store.getState().items.length, 0);
  environment.dispatch({ key: STORAGE_KEY, newValue: backup, storageArea: environment.storage });
  assert.equal(store.exportData(), backup);
  assert.equal(environment.writes, 0);
  assert.deepEqual(events, ['external-update']);
  environment.dispatch({ key: STORAGE_KEY, newValue: null, storageArea: environment.storage });
  assert.equal(store.getState().items.length, 0);
  environment.dispatch({ key: STORAGE_KEY, newValue: backup, storageArea: environment.storage });
  environment.dispatch({ key: null, newValue: null, storageArea: environment.storage });
  assert.equal(store.getState().items.length, 0);
});

test('An invalid cross-tab update preserves the current view and requires explicit recovery', () => {
  const { environment, store } = fixture();
  const before = store.exportData();
  environment.dispatch({ key: STORAGE_KEY, newValue: '{damaged', storageArea: environment.storage });
  assert.equal(store.exportData(), before);
  assert.equal(store.storageStatus().available, false);
  unchangedOnFailure(environment, () => store.create({ type: 'epic', title: 'Avoid overwriting damage' }), /damaged or unsupported/);
  store.importData(before);
  assert.equal(store.storageStatus().available, true);
});

test('Stale tabs preserve independent creates, field edits, and comments before events arrive', () => {
  const first = createEnvironment();
  const firstStore = first.load();
  const second = createEnvironment(undefined, first.values);
  const secondStore = second.load();
  const epic = firstStore.create({ type: 'epic', title: 'Created in the first tab' });
  const sprint = firstStore.create({ type: 'sprint', parentId: epic.id, title: 'Keep this sprint' });
  const secondEpic = secondStore.create({ type: 'epic', title: 'Created in the stale second tab' });
  assert.equal(secondEpic.number, 3);
  assert.equal(secondStore.getState().items.length, 3);
  assert.equal(secondStore.getItem(sprint.id).title, 'Keep this sprint');
  const firstComment = firstStore.addComment(epic.id, 'First tab comment');
  const secondComment = secondStore.addComment(epic.id, 'Second tab comment');
  firstStore.update(epic.id, { description: 'First tab description' });
  secondStore.update(epic.id, { priority: 'urgent' });
  assert.equal(secondStore.getItem(epic.id).description, 'First tab description');
  assert.equal(secondStore.getItem(epic.id).comments.length, 2);
  firstStore.deleteComment(epic.id, secondComment.id);
  assert.equal(firstStore.getItem(epic.id).comments[0].id, firstComment.id);
  secondStore.remove(secondEpic.id);
  const saved = JSON.parse(first.values.get(STORAGE_KEY));
  assert.equal(saved.items.length, 2);
  assert.equal(saved.items[0].comments[0].id, firstComment.id);
  assert.equal(saved.items[0].description, 'First tab description');
  assert.equal(saved.items[0].priority, 'urgent');
});

test('A queued old storage event cannot roll back a newer observation or this tab’s saved change', () => {
  const { environment, store, epic } = fixture();
  const staleValue = environment.values.get(STORAGE_KEY);
  const otherTab = createEnvironment(undefined, environment.values);
  const otherStore = otherTab.load();
  otherStore.update(epic.id, { priority: 'high' });
  store.addComment(epic.id, 'A newer saved change in the first tab');
  const before = store.exportData();
  const events = [];
  store.subscribe((snapshot, event) => events.push(event.type));
  environment.dispatch({ key: STORAGE_KEY, newValue: staleValue, storageArea: environment.storage }, false);
  assert.equal(store.exportData(), before);
  assert.equal(store.getItem(epic.id).priority, 'high');
  assert.equal(store.getItem(epic.id).comments.length, 1);
  assert.deepEqual(events, []);
});

test('A detected concurrent write rejects the candidate and exposes the latest saved state', () => {
  const { environment, store, epic } = fixture();
  const remote = JSON.parse(store.exportData());
  remote.items[0].description = 'Another tab saved this during validation';
  const remoteRaw = JSON.stringify(remote);
  const expectedRead = environment.reads + 2;
  const writes = environment.writes;
  const events = [];
  store.subscribe((snapshot, event) => events.push(event.type));
  environment.beforeRead = (readNumber) => {
    if (readNumber === expectedRead) environment.values.set(STORAGE_KEY, remoteRaw);
  };
  assert.throws(() => store.update(epic.id, { title: 'Do not apply this stale candidate' }), /Another tab changed.*try your change again/);
  assert.equal(environment.values.get(STORAGE_KEY), remoteRaw);
  assert.equal(environment.writes, writes);
  assert.equal(store.getItem(epic.id).description, remote.items[0].description);
  assert.equal(store.getItem(epic.id).title, epic.title);
  assert.equal(store.storageStatus().available, true);
  assert.deepEqual(events, ['external-update']);
  store.update(epic.id, { title: 'Retried with the latest saved work' });
  assert.equal(store.getItem(epic.id).description, remote.items[0].description);
});

test('Import and reset reject a workspace replaced by another tab until the new state is reviewed', () => {
  ['import', 'reset'].forEach((operation) => {
    const { environment, store, epic } = fixture();
    const original = store.exportData();
    const otherTab = createEnvironment(undefined, environment.values);
    const otherStore = otherTab.load();
    otherStore.addComment(epic.id, 'Saved after the first tab opened its confirmation');
    const latest = environment.values.get(STORAGE_KEY);
    const writes = environment.writes;
    assert.throws(() => operation === 'import' ? store.importData(original) : store.reset(), /Another tab changed/);
    assert.equal(environment.values.get(STORAGE_KEY), latest);
    assert.equal(environment.writes, writes);
    assert.equal(store.getItem(epic.id).comments.length, 1);
    if (operation === 'import') {
      store.importData(original);
      assert.equal(store.getItem(epic.id).comments.length, 0);
    } else {
      store.reset();
      assert.equal(store.getState().items.length, 0);
    }
  });
});

test('Reset persists a fully empty workspace and restarts numbering', () => {
  const { environment, store } = fixture();
  store.updateSettings({ displayName: 'Different owner' });
  store.reset();
  assert.deepEqual(plain(store.getState()), { version: 1, items: [], activity: [], settings: { displayName: 'Manu' }, nextNumber: 1 });
  assert.deepEqual(plain(store.getProgress(null)), { done: 0, total: 0, percent: 0 });
  assert.equal(JSON.parse(environment.values.get(STORAGE_KEY)).items.length, 0);
  assert.equal(store.create({ type: 'epic', title: 'A fresh start' }).number, 1);
});

if (!process.exitCode) process.stdout.write(`\n${passed} EpicStore contracts passed.\n`);
