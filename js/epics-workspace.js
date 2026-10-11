(function () {
  'use strict';

  const store = window.EpicStore;
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
  const types = {
    epic: {name: 'Epic', plural: 'Epics', child: 'sprint', icon: 'layers', color: 'teal', prompt: 'Every great project starts with an idea.'},
    sprint: {name: 'Sprint', plural: 'Sprints', child: 'story', icon: 'cycle', color: 'violet', prompt: 'A focused stretch of work. A little closer to the vision.'},
    story: {name: 'User Story', plural: 'User Stories', child: 'enhancement', icon: 'story', color: 'amber', prompt: 'Give a user need a clear, achievable outcome.'},
    enhancement: {name: 'Enhancement', plural: 'Enhancements', child: null, icon: 'spark', color: 'blue', prompt: 'The thoughtful details that make something better.'}
  };
  const statuses = {planned: 'Planned', active: 'In Progress', blocked: 'Blocked', done: 'Completed'};
  const paths = {
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
    cycle: '<path d="M20 7a9 9 0 0 0-15-2L3 7m0-4v4h4M4 17a9 9 0 0 0 15 2l2-2m0 4v-4h-4"/>',
    story: '<path d="M5 3h12a2 2 0 0 1 2 2v16H7a3 3 0 0 1-3-3V5a2 2 0 0 1 1-2ZM4 17h15M8 7h7M8 11h5"/>',
    spark: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    list: '<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    edit: '<path d="m15 4 5 5M4 20l4-1L20 7a2 2 0 0 0-3-3L5 16l-1 4Z"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    comment: '<path d="M21 11a9 9 0 0 1-9 9c-2 0-3-.4-4-1l-5 2 2-5a9 9 0 1 1 16-5Z"/>',
    flag: '<path d="M5 21V3m0 0c5-3 9 3 14 0v10c-5 3-9-3-14 0"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
    dot: '<circle cx="12" cy="12" r="4"/>',
    globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>'
  };
  const icon = (name, cls = '') => `<svg class="${esc(cls)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.layers}</svg>`;
  const typeIcon = (type, color) => `<span class="type-icon ${esc(color || types[type].color)}">${icon(types[type].icon)}</span>`;
  const badge = status => `<span class="badge status-${esc(status)}"><i></i>${statuses[status]}</span>`;
  const link = item => `#/item/${encodeURIComponent(item.id)}`;
  const date = value => value ? new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}) : 'Not Set';
  const time = value => new Date(value).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
  const initial = name => (name.trim()[0] || 'M').toUpperCase();
  const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; };
  let route = {view: 'epics', id: null};
  let filter = 'all';
  let search = '';
  let sort = 'newest';
  let viewMode = 'grid';
  let detailTab = 'overview';
  let creation = {type: 'epic', parentId: null};
  let editingId = null;
  let editingSnapshot = null;
  let confirmAction = null;
  let lastFocus = null;
  let focusReturn = null;
  let toastTimer;
  const drafts = Object.create(null);

  function toast(message, error = false) {
    clearTimeout(toastTimer);
    const el = $('#toast');
    el.textContent = message;
    el.className = `toast show${error ? ' error' : ''}`;
    toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
  }

  function showError(id, error) {
    const el = $(`#${id}`);
    el.textContent = error.message || String(error);
    el.hidden = false;
  }

  function openDialog(id) {
    lastFocus = document.activeElement;
    focusReturn = lastFocus ? {id:lastFocus.id,action:lastFocus.dataset.action,itemId:lastFocus.dataset.id,value:lastFocus.dataset.value} : null;
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    const dialog = $(`#${id}`);
    dialog.querySelectorAll('.form-error').forEach(el => { el.hidden = true; el.textContent = ''; });
    dialog.showModal();
    document.body.classList.add('dialog-open');
  }

  function closeDialog(dialog) {
    (dialog || $('dialog[open]'))?.close();
    document.body.classList.remove('dialog-open');
    if (lastFocus?.isConnected) lastFocus.focus({preventScroll:true});
    else {
      const replacement = focusReturn?.id ? document.getElementById(focusReturn.id) : focusReturn?.action ? Array.from(document.querySelectorAll('[data-action]')).find(el=>el.dataset.action===focusReturn.action && el.dataset.id===focusReturn.itemId && el.dataset.value===focusReturn.value) : null;
      (replacement || $('#main-content')).focus({preventScroll:true});
    }
  }

  function updateChrome() {
    const state = store.getState();
    const epics = store.children(null);
    const current = route.id && store.getItem(route.id);
    $('#epic-count').textContent = epics.length;
    $('#profile-name').textContent = state.settings.displayName;
    $('#profile-avatar').textContent = initial(state.settings.displayName);
    $('.workspace-name strong').textContent = `${state.settings.displayName}’s Workspace`;
    document.querySelectorAll('[data-nav]').forEach(el => {
      const active = el.dataset.nav === (route.view === 'item' ? 'epics' : route.view);
      el.classList.toggle('active', active);
      if (active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    $('#sidebar-projects').innerHTML = epics.length ? `<span class="nav-label">YOUR EPICS</span><nav class="side-nav epic-nav">${epics.slice(0, 5).map(item => `<a class="nav-link ${current && (current.id === item.id || store.ancestors(current.id).some(p => p.id === item.id)) ? 'selected' : ''}" href="${link(item)}"><span class="project-dot ${item.color}"></span><span>${esc(item.title)}</span></a>`).join('')}</nav>` : '';
    const crumbs = ['<a href="#/epics">Workspace</a>'];
    if (current) {
      crumbs.push('<a href="#/epics">My Epics</a>');
      store.ancestors(current.id).forEach(parent => crumbs.push(`<a href="${link(parent)}" title="${esc(parent.title)}">${esc(parent.label)}</a>`));
      crumbs.push(`<strong>${esc(current.label)}</strong>`);
    } else crumbs.push(`<strong>${{epics: 'My Epics', roadmap: 'Roadmap', activity: 'Activity'}[route.view] || 'My Epics'}</strong>`);
    $('#breadcrumbs').innerHTML = crumbs.join('<span aria-hidden="true">/</span>');
    const childType = current ? types[current.type].child : 'epic';
    $('#primary-create').innerHTML = `${icon('plus')}<span>New ${types[childType || 'epic'].name}</span>`;
    const storage = store.storageStatus();
    $('#saved-indicator').innerHTML = storage.available ? '<i></i>Saved Locally' : '<i></i>Storage Needs Attention';
    $('#saved-indicator').classList.toggle('error', !storage.available);
    $('.storage-indicator').classList.toggle('error', !storage.available);
    $('#storage-banner').hidden = storage.available;
    $('#storage-banner').textContent = storage.error || 'Browser storage is unavailable. Enable site storage to save your workspace.';
    document.title = `${current ? current.title : {epics: 'My Epics', roadmap: 'Roadmap', activity: 'Activity'}[route.view] || 'Workspace'} · Atlas`;
  }

  function heroArt() {
    return `<div class="hero-art" aria-hidden="true"><div class="hero-grid"></div><svg class="constellation" viewBox="0 0 470 300" fill="none"><path d="M92 105 230 152 355 74M230 152 340 228M92 105 164 246" stroke="currentColor" stroke-dasharray="4 5"/><circle cx="92" cy="105" r="5"/><circle cx="355" cy="74" r="5"/><circle cx="340" cy="228" r="5"/><circle cx="164" cy="246" r="5"/></svg><div class="orbit-ring ring-one"></div><div class="orbit-ring ring-two"></div><div class="orbital-core">${icon('layers')}</div><div class="floating-node node-epic">${typeIcon('epic')}<span><small>THE BIG PICTURE</small><strong>Your Next Epic</strong></span><i></i></div><div class="floating-node node-sprint">${typeIcon('sprint')}<span><small>ONE STEP AT A TIME</small><strong>A Focused Sprint</strong></span></div><div class="floating-node node-story">${typeIcon('story')}<span><small>MEANINGFUL PROGRESS</small><strong>A User Story Worth Building</strong></span><span class="node-check">${icon('check')}</span></div><span class="art-caption">IDEA → INTENTION → IMPACT</span></div>`;
  }

  function stats() {
    const state = store.getState();
    const epics = state.items.filter(item => item.type === 'epic');
    const active = epics.filter(item => item.status === 'active').length;
    const completed = epics.filter(item => item.status === 'done').length;
    const childCount = state.items.length - epics.length;
    const definitions = [
      ['layers', 'Total Epics', epics.length, 'Big ideas with a place to grow', 'teal'],
      ['cycle', 'In Progress', active, 'Momentum, one Sprint at a time', 'violet'],
      ['check', 'Completed', completed, 'Good work, brought to life', 'blue'],
      ['story', 'Work Items', childCount, 'Sprints, User Stories & Enhancements', 'amber']
    ];
    return `<div class="stats-grid">${definitions.map(([symbol, label, value, note, color], index) => `<article class="stat-card"><div class="stat-top"><span class="stat-label">${label}</span><span class="stat-icon ${color}">${icon(symbol)}</span></div><strong>${value.toString().padStart(2, '0')}</strong><span class="stat-note">${note}</span><span class="stat-number" aria-hidden="true">0${index+1}</span></article>`).join('')}</div>`;
  }

  function hierarchyStrip() {
    return `<div class="hierarchy-strip">${Object.entries(types).map(([key, type], index) => `${index ? `<span class="hierarchy-arrow">${icon('arrow')}</span>` : ''}<div class="hierarchy-step">${typeIcon(key)}<div><strong>${type.name}</strong><small>${['The Vision', 'The Focus', 'The Outcome', 'The Details'][index]}</small></div></div>`).join('')}</div>`;
  }

  function toolbar() {
    const counts = {all: store.children(null).length, active: store.children(null).filter(x => x.status === 'active').length, done: store.children(null).filter(x => x.status === 'done').length};
    return `<div class="toolbar"><div class="filter-tabs" role="group" aria-label="Filter Epics">${Object.entries({all: 'All Epics', active: 'In Progress', done: 'Completed'}).map(([key, label]) => `<button type="button" class="filter-tab${filter === key ? ' active' : ''}" data-action="filter" data-value="${key}" aria-pressed="${filter === key}">${label}<span>${counts[key]}</span></button>`).join('')}</div><div class="toolbar-right"><label class="search-field">${icon('search')}<input id="epic-search" type="search" value="${esc(search)}" placeholder="Search Epics…" aria-label="Search Epics"><kbd>/</kbd></label><label class="sort-select"><span class="sr-only">Sort Epics</span><select id="sort-select"><option value="newest" ${sort==='newest'?'selected':''}>Newest First</option><option value="oldest" ${sort==='oldest'?'selected':''}>Oldest First</option><option value="title" ${sort==='title'?'selected':''}>Title A–Z</option><option value="target" ${sort==='target'?'selected':''}>Target Date</option><option value="priority" ${sort==='priority'?'selected':''}>Priority</option></select></label><div class="view-switch" role="group" aria-label="Epic View"><button class="icon-button${viewMode==='grid'?' active':''}" data-action="view" data-value="grid" aria-label="Card View" aria-pressed="${viewMode==='grid'}">${icon('grid')}</button><button class="icon-button${viewMode==='list'?' active':''}" data-action="view" data-value="list" aria-label="List View" aria-pressed="${viewMode==='list'}">${icon('list')}</button></div></div></div>`;
  }

  function emptyGraphic() {
    return `<svg class="empty-illustration" viewBox="0 0 180 120" fill="none" aria-hidden="true"><circle cx="90" cy="60" r="52" fill="currentColor" opacity=".035"/><path d="M30 93h120M43 99h94" stroke="currentColor" opacity=".1"/><rect x="42" y="32" width="96" height="56" rx="10" fill="var(--surface, #fff)" stroke="currentColor" stroke-opacity=".15"/><rect x="52" y="23" width="76" height="61" rx="9" fill="var(--surface, #fff)" stroke="currentColor" stroke-opacity=".2"/><rect x="62" y="14" width="56" height="66" rx="8" fill="var(--surface, #fff)" stroke="currentColor" stroke-opacity=".3"/><path d="m90 31 13 7-13 7-13-7 13-7ZM77 44l13 7 13-7M77 50l13 7 13-7" stroke="currentColor" stroke-width="1.5"/><path d="M78 66h24" stroke="currentColor" opacity=".25"/><path d="M139 21v10m-5-5h10M34 49v6m-3-3h6" stroke="currentColor" stroke-width="1.5"/><circle cx="141" cy="69" r="3" fill="currentColor" opacity=".3"/></svg>`;
  }

  function emptyState(type = 'epic', filtered = false) {
    return `<div class="empty-state${type !== 'epic' ? ' compact' : ''}">${emptyGraphic()}<div class="empty-copy"><span class="eyebrow">${filtered ? 'A CLEAR VIEW' : 'A FRESH START'}</span><h3>${filtered ? 'No Epics In This View' : type === 'epic' ? 'The Next Big Thing Starts Here.' : `Make Room For Your First ${types[type].name}.`}</h3><p>${filtered ? 'Try another filter or a different search.' : type === 'epic' ? 'Turn that idea you’ve been thinking about into an Epic.<br>Then build it, one meaningful step at a time.' : `Break the work into ${types[type].plural} and give each one a clear path forward.`}</p></div><button type="button" class="button ${filtered ? 'secondary' : 'primary'}" data-action="${filtered ? 'clear-filters' : type === 'epic' ? 'create' : 'create-child'}">${icon(filtered ? 'search' : 'plus')}${filtered ? 'Clear Filters' : `Create ${type === 'epic' ? 'Your First Epic' : `A ${types[type].name}`}`}</button></div>`;
  }

  function progressHTML(item) {
    const progress = store.getProgress(item.id);
    return `<div class="card-progress"><div class="progress-label"><span>${progress.done} Of ${progress.total} Complete</span><strong>${progress.percent}%</strong></div><div class="progress-track"><span class="${item.color}" style="width:${progress.percent}%"></span></div></div>`;
  }

  function card(item, index) {
    const children = store.children(item.id);
    const childType = types[item.type].child;
    const overdue = item.targetDate && item.targetDate < today() && item.status !== 'done';
    return `<article class="item-card ${item.color}" style="--card-index:${index}"><div class="card-top"><span class="item-code">${esc(item.label)}</span><button class="icon-button card-menu" type="button" data-action="edit" data-id="${esc(item.id)}" aria-label="Edit ${esc(item.title)}">${icon('edit')}</button></div><div class="card-body">${typeIcon(item.type,item.color)}<h3><a href="${link(item)}">${esc(item.title)}</a></h3><p>${esc(item.description || 'A new idea, ready to take shape.')}</p></div><div class="card-tags">${badge(item.status)}<span class="priority priority-${item.priority}">${icon('flag')}${item.priority.charAt(0).toUpperCase()+item.priority.slice(1)}</span></div>${progressHTML(item)}<div class="card-footer"><span class="child-count">${icon(childType ? types[childType].icon : 'spark')}${childType ? `${children.length} ${(children.length === 1 ? types[childType].name : types[childType].plural)}` : 'Enhancement'}</span><span class="card-date${overdue ? ' overdue' : ''}">${icon('calendar')}${item.targetDate ? date(item.targetDate) : 'No Target Date'}${overdue ? ' · Overdue' : ''}</span></div></article>`;
  }

  function row(item) {
    const p = store.getProgress(item.id);
    return `<article class="item-row"><div class="row-title">${typeIcon(item.type, item.color)}<div><span class="item-code">${esc(item.label)}</span><a href="${link(item)}">${esc(item.title)}</a></div></div><div class="row-meta">${badge(item.status)}<span class="priority priority-${item.priority}">${item.priority.charAt(0).toUpperCase()+item.priority.slice(1)}</span></div><div class="row-progress"><span>${p.percent}%</span><div class="progress-track"><span class="${item.color}" style="width:${p.percent}%"></span></div></div><span class="row-dates">${icon('calendar')}${item.targetDate ? date(item.targetDate) : 'No Target Date'}</span><a class="icon-button" href="${link(item)}" aria-label="Open ${esc(item.title)}">${icon('arrow')}</a></article>`;
  }

  function collection() {
    let items = store.children(null).filter(item => (filter === 'all' || item.status === filter) && `${item.title} ${item.description} ${item.label}`.toLowerCase().includes(search.toLowerCase()));
    const priorityOrder = {urgent:0,high:1,medium:2,low:3};
    items.sort((a,b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'target' ? (a.targetDate || '9999').localeCompare(b.targetDate || '9999') : sort === 'priority' ? priorityOrder[a.priority]-priorityOrder[b.priority] : sort === 'oldest' ? a.number-b.number : b.number-a.number);
    $('#epic-collection').innerHTML = items.length ? `<div class="${viewMode==='list'?'items-list':'items-grid'}">${items.map(viewMode==='list'?row:card).join('')}</div>` : emptyState('epic', Boolean(search || filter !== 'all'));
    $('#collection-count').textContent = `${items.length} ${items.length===1?'Epic':'Epics'}`;
  }

  function renderEpics() {
    $('#main-content').innerHTML = `<div class="page-heading"><div class="heading-copy"><span class="eyebrow">THE BIG PICTURE</span><h1>My Epics<span class="heading-dot">.</span></h1><p>A home for your ideas. A clear path to making them happen.</p></div><span class="page-date">${new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'})}</span></div><section class="hero-panel"><div class="hero-copy"><span class="hero-tag"><i></i>SMALL STEPS. EXTRAORDINARY THINGS.</span><h2>Big Ideas.<br>Beautifully <span>In Motion.</span></h2><p>From the first spark to the final detail.<br>Your entire journey, in one thoughtful workspace.</p><div class="hero-actions"><button class="button primary" type="button" data-action="create">${icon('plus')}Create An Epic</button><a class="hero-link" href="#/roadmap">Explore Your Roadmap ${icon('arrow')}</a></div></div>${heroArt()}</section>${stats()}<section class="epics-section" aria-labelledby="epics-title"><div class="section-heading"><div><h2 id="epics-title">Your Epics <span id="collection-count" class="section-count"></span></h2><p>Think big. Start small. Keep going.</p></div><span class="section-note">A little clarity goes a long way.</span></div>${toolbar()}<div id="epic-collection" aria-live="polite"></div></section>${hierarchyStrip()}<footer class="workspace-footer"><span>Made for the way you think.</span><span>YOUR IDEAS. YOUR PACE. YOUR SPACE.</span></footer>`;
    collection();
  }

  function commentPanel(item) {
    return `<section class="panel comments-panel" aria-labelledby="comments-heading"><div class="panel-heading"><h2 id="comments-heading">Discussion <span class="section-count">${item.comments.length}</span></h2>${icon('comment')}</div><div class="panel-body"><form id="comment-form" class="comment-form"><label class="sr-only" for="comment-text">Add A Comment</label><textarea id="comment-text" name="comment" rows="3" maxlength="5000" required placeholder="Leave a thought, an update, or a little context…">${esc(drafts[item.id] || '')}</textarea><div class="comment-form-footer"><span class="form-hint">Posting As ${esc(store.getState().settings.displayName)}</span><button class="button primary small" type="submit">Post Comment ${icon('arrow')}</button></div><p id="comment-error" class="form-error" role="alert" hidden></p></form><div class="comment-list">${item.comments.length ? item.comments.slice().reverse().map(comment => `<article class="comment"><span class="comment-avatar">${esc(initial(comment.author))}</span><div class="comment-body"><div class="comment-header"><strong>${esc(comment.author)}</strong><time datetime="${esc(comment.createdAt)}">${time(comment.createdAt)}</time><button class="icon-button comment-delete" type="button" data-action="delete-comment" data-id="${esc(item.id)}" data-comment="${esc(comment.id)}" aria-label="Delete comment">${icon('trash')}</button></div><p class="comment-text">${esc(comment.text)}</p></div></article>`).join('') : '<p class="comments-empty">A space for the thinking behind the work.<br>Be the first to leave a comment.</p>'}</div></div></section>`;
  }

  function detailSidebar(item) {
    const p = store.getProgress(item.id);
    const options = (values, current) => Object.entries(values).map(([value,label]) => `<option value="${value}"${current===value?' selected':''}>${label}</option>`).join('');
    return `<aside class="detail-sidebar"><section class="panel"><div class="panel-heading"><h2>At A Glance</h2>${icon('layers')}</div><div class="panel-body"><div class="detail-summary"><div class="progress-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="ring-bg" cx="50" cy="50" r="42"/><circle class="ring-fill ${item.color}" cx="50" cy="50" r="42" pathLength="100" stroke-dasharray="${p.percent} 100"/></svg><strong>${p.percent}<small>%</small></strong></div><div><strong>${p.done} Of ${p.total}</strong><small>Work Items Complete</small></div></div><div class="field-row"><label for="item-status">Status</label><select id="item-status" data-field="status">${options(statuses,item.status)}</select></div><div class="field-row"><label for="item-priority">Priority</label><select id="item-priority" data-field="priority">${options({low:'Low',medium:'Medium',high:'High',urgent:'Urgent'},item.priority)}</select></div></div></section><section class="panel"><div class="panel-heading"><h2>The Timeline</h2>${icon('calendar')}</div><div class="panel-body date-fields"><div class="form-field"><label for="item-start">Start Date</label><input id="item-start" type="date" data-field="startDate" value="${esc(item.startDate)}"${item.targetDate?` max="${item.targetDate}"`:''}></div><div class="form-field"><label for="item-target">Target Date</label><input id="item-target" type="date" data-field="targetDate" value="${esc(item.targetDate)}"${item.startDate?` min="${item.startDate}"`:''}></div><span class="form-hint">Changes save automatically.</span><p id="date-error" class="form-error" role="alert" hidden></p>${item.targetDate && item.targetDate < today() && item.status!=='done' ? '<p class="overdue-note">Past the target date. A good moment to revisit the plan.</p>':''}</div></section><section class="panel"><div class="panel-heading"><h2>The Little Details</h2>${icon('clock')}</div><div class="panel-body detail-meta"><div><span>Created</span><strong>${time(item.createdAt)}</strong></div><div><span>Last Updated</span><strong>${time(item.updatedAt)}</strong></div><div><span>Work Item</span><strong>${esc(item.label)}</strong></div><div><span>Stored In</span><strong>This Browser</strong></div></div></section><button class="button ghost danger-text" type="button" data-action="delete" data-id="${esc(item.id)}">${icon('trash')}Delete ${types[item.type].name}</button></aside>`;
  }

  function board(item) {
    const children = store.children(item.id);
    if (!children.length) return emptyState(types[item.type].child);
    return `<div class="board" aria-label="${types[types[item.type].child].plural} by status">${Object.entries(statuses).map(([status, label]) => `<section class="board-column" data-drop-status="${status}"><div class="board-column-header"><span class="badge status-${status}"><i></i>${label}</span><span>${children.filter(c=>c.status===status).length}</span></div><div class="board-cards">${children.filter(c=>c.status===status).map(child=>`<article class="board-card" draggable="true" data-drag-id="${esc(child.id)}"><span class="item-code">${esc(child.label)}</span><a href="${link(child)}">${esc(child.title)}</a><div class="board-card-footer"><span class="priority priority-${child.priority}">${child.priority.charAt(0).toUpperCase()+child.priority.slice(1)}</span><span>${store.getProgress(child.id).percent}%</span></div><label class="sr-only" for="board-${esc(child.id)}">Change status for ${esc(child.title)}</label><select id="board-${esc(child.id)}" class="board-status" data-board-id="${esc(child.id)}">${Object.entries(statuses).map(([value,text])=>`<option value="${value}"${value===child.status?' selected':''}>${text}</option>`).join('')}</select></article>`).join('')}<span class="board-placeholder">${children.some(c=>c.status===status)?'':'No Work Items Yet'}</span></div></section>`).join('')}</div><p class="board-hint">Drag cards between columns, or use their status menu.</p>`;
  }

  function renderItem(item) {
    const meta = types[item.type];
    const childType = meta.child;
    const children = store.children(item.id);
    const mainSection = detailTab === 'discussion' ? '' : childType ? `<section class="detail-work-section"><div class="section-heading"><div><h2>${types[childType].plural} <span class="section-count">${children.length}</span></h2><p>${{sprint:'Focused chapters in the bigger story.',story:'Clear outcomes. Meaningful pieces of work.',enhancement:'The finishing touches that move things forward.'}[childType]}</p></div><button class="button primary small" type="button" data-action="create-child">${icon('plus')}New ${types[childType].name}</button></div>${detailTab==='board' ? board(item) : children.length ? `<div class="items-grid detail-items">${children.map(card).join('')}</div>` : emptyState(childType)}</section>` : `<section class="leaf-panel"><span class="leaf-icon">${icon(item.status==='done'?'check':'spark')}</span><span class="eyebrow">${item.status==='done'?'A LITTLE WIN':'EVERY DETAIL COUNTS'}</span><h2>${item.status==='done'?'A Thoughtful Detail, Delivered.':'Ready To Bring This Detail To Life?'}</h2><p>${item.status==='done'?'This Enhancement is complete. On to the next good thing.':'Keep the context here. Add a comment, set a target, and make it happen.'}</p><button class="button ${item.status==='done'?'secondary':'primary'} completion-action" type="button" data-action="complete">${icon(item.status==='done'?'cycle':'check')}${item.status==='done'?'Reopen Enhancement':'Mark As Completed'}</button></section>`;
    $('#main-content').innerHTML = `<div class="detail-heading"><div class="detail-heading-title"><div class="detail-kicker">${typeIcon(item.type,item.color)}<span class="eyebrow">${meta.name.toUpperCase()}</span><span class="item-code">${esc(item.label)}</span>${badge(item.status)}</div><div class="detail-title"><h1>${esc(item.title)}</h1><p>${meta.prompt}</p></div></div><div class="detail-actions"><button class="button secondary small" type="button" data-action="edit" data-id="${esc(item.id)}">${icon('edit')}Edit Details</button>${childType?`<button class="button primary small" type="button" data-action="create-child">${icon('plus')}New ${types[childType].name}</button>`:''}</div></div><div class="detail-layout"><div class="detail-main"><nav class="detail-tabs" aria-label="Work item views">${Object.entries({overview:'Overview',...(childType?{board:'Board'}:{}),discussion:`Discussion (${item.comments.length})`}).map(([key,label])=>`<button type="button" class="detail-tab${detailTab===key?' active':''}" data-action="detail-tab" data-value="${key}" aria-current="${detailTab===key?'page':'false'}">${label}</button>`).join('')}</nav>${detailTab!=='discussion'?`<section class="description-block"><div class="section-heading"><h2>The Brief</h2><button class="icon-button" type="button" data-action="edit" data-id="${esc(item.id)}" aria-label="Edit description">${icon('edit')}</button></div><p class="${item.description?'':'muted'}">${esc(item.description || 'Add the vision, the context, and what success looks like. A little clarity goes a long way.')}</p></section>`:''}${mainSection}${commentPanel(item)}</div>${detailSidebar(item)}</div><footer class="workspace-footer"><a href="${store.ancestors(item.id).length?link(store.ancestors(item.id).slice(-1)[0]):'#/epics'}">← Back To ${store.ancestors(item.id).length?esc(types[store.ancestors(item.id).slice(-1)[0].type].name):'All Epics'}</a><span>SMALL STEPS. REAL PROGRESS.</span></footer>`;
  }

  function renderRoadmap() {
    const items = store.getState().items;
    const dated = items.filter(item => item.startDate || item.targetDate);
    const undated = items.filter(item => !item.startDate && !item.targetDate);
    const ordered = [];
    const visit = parentId => store.children(parentId).forEach(item => {ordered.push(item);visit(item.id);});
    visit(null);
    let timeline = '';
    if (dated.length) {
      const millis = v => new Date(`${v}T12:00:00Z`).getTime();
      const allDates = dated.flatMap(item=>[item.startDate,item.targetDate].filter(Boolean));
      const first = Math.min(...allDates.map(millis));
      const last = Math.max(...allDates.map(millis));
      const day = 86400000;
      const min = first-3*day;
      const max = Math.max(last+3*day,min+14*day);
      const span = max-min;
      const axis = Array.from({length:5},(_,index)=>new Date(min+span*index/4).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}));
      timeline = `<section class="timeline-panel"><div class="timeline-heading"><h2>The Path Ahead</h2><span class="muted">${dated.length} Scheduled Work Items</span></div><div class="timeline-axis"><span>WORK ITEM</span><div>${axis.map(d=>`<span>${d}</span>`).join('')}</div></div>${ordered.filter(item=>dated.some(d=>d.id===item.id)).map(item=>{const start=millis(item.startDate||item.targetDate);const end=millis(item.targetDate||item.startDate);const depth=store.ancestors(item.id).length;return `<div class="timeline-row"><a href="${link(item)}" class="timeline-label" style="--depth:${depth}">${typeIcon(item.type,item.color)}<span><small>${esc(item.label)}</small><strong>${esc(item.title)}</strong></span></a><div class="timeline-track"><a href="${link(item)}" class="timeline-bar ${item.color} ${item.status==='done'?'completed':''}" style="left:${(start-min)/span*100}%;width:${Math.max(2,(end-start)/span*100)}%" title="${esc(item.title)}: ${date(item.startDate)} → ${date(item.targetDate)}"><span>${esc(item.title)}</span></a></div><span class="timeline-date">${date(item.targetDate||item.startDate)}</span></div>`;}).join('')}</section>`;
    } else timeline = `<div class="empty-state">${emptyGraphic()}<div class="empty-copy"><span class="eyebrow">SEE THE WAY FORWARD</span><h3>${items.length?'Give Your Plans A Place In Time.':'Your Roadmap Is A Blank Canvas.'}</h3><p>${items.length?'Set a start or target date on any work item.<br>Your timeline will take shape right here.':'Create your first Epic, then add dates to see the big picture.'}</p></div><a class="button primary" href="#/epics">${icon('layers')}Go To My Epics</a></div>`;
    $('#main-content').innerHTML = `<div class="page-heading"><div class="heading-copy"><span class="eyebrow">THE JOURNEY, AT A GLANCE</span><h1>Your Roadmap<span class="heading-dot">.</span></h1><p>A little perspective on what’s happening, and what’s next.</p></div><a class="button secondary" href="#/epics">${icon('layers')}My Epics</a></div><div class="timeline-legend">${Object.entries(types).map(([key,type])=>`<span>${typeIcon(key)}${type.name}</span>`).join('')}</div>${timeline}${undated.length?`<section class="unscheduled-section"><div class="section-heading"><div><h2>Room For Possibility <span class="section-count">${undated.length}</span></h2><p>Work items waiting for their dates.</p></div></div><div class="items-list">${undated.map(row).join('')}</div></section>`:''}${hierarchyStrip()}`;
  }

  function activityEntry(entry) {
    const item = store.getItem(entry.itemId);
    const action = {created:'created',updated:'updated',commented:'commented on','comment-deleted':'removed a comment from',deleted:'deleted',completed:'completed',settings:'updated'}[entry.action] || entry.action.replace(/[-_]/g,' ');
    return `<article class="activity-item"><span class="activity-icon ${types[entry.itemType]?.color || 'teal'}">${icon(entry.action==='commented'?'comment':entry.action==='deleted'?'trash':'cycle')}</span><div class="activity-copy"><p><strong>${esc(entry.author)}</strong> ${esc(action)} ${entry.itemType?esc(types[entry.itemType]?.name||entry.itemType):'workspace settings'}</p>${item?`<a href="${link(item)}">${esc(entry.title)}</a>`:`<span>${esc(entry.title)}</span>`}</div><time class="activity-time" datetime="${esc(entry.createdAt)}">${time(entry.createdAt)}</time></article>`;
  }

  function renderActivity() {
    const activity = store.getState().activity;
    $('#main-content').innerHTML = `<div class="page-heading"><div class="heading-copy"><span class="eyebrow">THE STORY BEHIND THE WORK</span><h1>Recent Activity<span class="heading-dot">.</span></h1><p>Every new idea, update, and conversation. All in one place.</p></div><span class="badge status-active"><i></i>${activity.length} Updates</span></div><section class="panel activity-page"><div class="panel-heading"><h2>Workspace Activity</h2><span class="muted">Latest First · Up To 500 Updates</span></div><div class="panel-body">${activity.length?`<div class="activity-list">${activity.map(activityEntry).join('')}</div>`:`<div class="empty-state compact">${emptyGraphic()}<div class="empty-copy"><h3>Good Things Are On Their Way.</h3><p>Your workspace activity appears here as you create and update work.</p></div><button class="button primary" type="button" data-action="create">${icon('plus')}Create An Epic</button></div>`}</div></section>`;
  }

  function render() {
    const active = document.activeElement;
    const activeId = document.activeElement?.id;
    const activeAction = document.activeElement?.dataset.action;
    const activeValue = document.activeElement?.dataset.value;
    const focusedInMain = $('#main-content').contains(document.activeElement);
    updateChrome();
    if (route.view === 'item') {
      const item = store.getItem(route.id);
      if (item) renderItem(item);
      else $('#main-content').innerHTML = `<div class="empty-state">${emptyGraphic()}<div class="empty-copy"><h1>This Page Has Moved On.</h1><p>This work item may have been deleted or belongs to a different browser workspace.</p></div><a class="button primary" href="#/epics">Back To My Epics</a></div>`;
    } else if (route.view === 'roadmap') renderRoadmap();
    else if (route.view === 'activity') renderActivity();
    else renderEpics();
    if (focusedInMain) {
      const replacement = activeId ? document.getElementById(activeId) : activeAction ? Array.from(document.querySelectorAll('[data-action]')).find(el => el.dataset.action === activeAction && el.dataset.value === activeValue) : null;
      replacement?.focus({preventScroll: true});
      if (replacement && typeof active?.selectionStart === 'number') {
        try {replacement.setSelectionRange(active.selectionStart, active.selectionEnd);} catch (_) {}
      }
    }
  }

  function readRoute() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    const previous = route.id;
    let id = null;
    try {id = parts[1] ? decodeURIComponent(parts[1]) : null;} catch (_) {}
    route = {view: ['epics','roadmap','activity','item'].includes(parts[0])?parts[0]:'epics',id};
    if (previous !== route.id) detailTab = 'overview';
    document.body.classList.remove('sidebar-open');
    $('.mobile-menu').setAttribute('aria-expanded','false');
    render();
    window.scrollTo({top:0,behavior:'instant'});
    $('#main-content').focus({preventScroll: true});
  }

  function openCreate(type = 'epic', parentId = null) {
    creation = {type,parentId};
    const meta = types[type];
    const form = $('#create-form');
    form.reset();
    $('#create-title').textContent = `Create ${type==='epic'?'An':'A'} ${meta.name}`;
    const parent = parentId && store.getItem(parentId);
    $('#create-subtitle').textContent = parent ? `Part of ${parent.label} · ${parent.title}` : meta.prompt;
    $('#create-submit').innerHTML = `Create ${meta.name} ${icon('arrow')}`;
    form.elements.color.value = parent?.color || meta.color;
    $('#create-name').placeholder = {epic:'What are you building?',sprint:'Give this Sprint a focus',story:'As a user, I want to…',enhancement:'What could be even better?'}[type];
    $('#create-target').removeAttribute('min');
    $('#create-start').removeAttribute('max');
    openDialog('create-dialog');
    $('#create-name').focus();
  }

  function createForRoute() {
    const item = route.view === 'item' && store.getItem(route.id);
    const childType = item && types[item.type].child;
    openCreate(childType || 'epic', childType ? item.id : null);
  }

  function editItem(id) {
    const item = store.getItem(id);
    if (!item) return;
    editingId = id;
    editingSnapshot = item;
    const form = $('#item-form');
    ['title','description','color'].forEach(field=>form.elements[field].value = item[field]);
    openDialog('item-dialog');
  }

  function confirm(title, message, button, fn) {
    confirmAction = fn;
    $('#confirm-title').textContent = title;
    $('#confirm-message').textContent = message;
    $('#confirm-submit').textContent = button;
    openDialog('confirm-dialog');
  }

  document.addEventListener('click', event => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'create' || action === 'create-child') createForRoute();
    else if (action === 'close-dialog') closeDialog(target.closest('dialog'));
    else if (action === 'menu') {const open=document.body.classList.toggle('sidebar-open');target.setAttribute('aria-expanded',String(open));}
    else if (action === 'close-menu') {document.body.classList.remove('sidebar-open');$('.mobile-menu').setAttribute('aria-expanded','false');}
    else if (action === 'settings') {$('#display-name').value=store.getState().settings.displayName;openDialog('settings-dialog');}
    else if (action === 'edit') editItem(target.dataset.id);
    else if (action === 'filter') {filter=target.dataset.value;render();}
    else if (action === 'view') {viewMode=target.dataset.value;render();}
    else if (action === 'clear-filters') {filter='all';search='';render();}
    else if (action === 'detail-tab') {detailTab=target.dataset.value;render();}
    else if (action === 'complete') {try {const item=store.getItem(route.id);store.update(item.id,{status:item.status==='done'?'active':'done'});toast(item.status==='done'?'Enhancement reopened.':'A little win. Enhancement completed.');}catch(error){toast(error.message,true);}}
    else if (action === 'delete') {
      const item=store.getItem(target.dataset.id);
      if (!item) return;
      const count=store.descendants(item.id).length;
      confirm(`Delete This ${types[item.type].name}?`,`“${item.title}”${count?` and ${count} nested work ${count===1?'item':'items'}`:''} will be removed, including their comments. This cannot be undone.`, 'Delete Item',()=>{const onDeletedPage=route.id===item.id||store.descendants(item.id).some(c=>c.id===route.id);store.remove(item.id);if(onDeletedPage)location.hash=item.parentId?`#/item/${encodeURIComponent(item.parentId)}`:'#/epics';toast('Work item deleted.');});
    } else if (action === 'delete-comment') confirm('Delete This Comment?','This comment will be permanently removed.','Delete Comment',()=>{store.deleteComment(target.dataset.id,target.dataset.comment);toast('Comment removed.');});
    else if (action === 'export') {
      const blob=new Blob([store.exportData()],{type:'application/json'});
      const url=URL.createObjectURL(blob);
      const anchor=document.createElement('a');anchor.href=url;anchor.download=`atlas-workspace-${today()}.json`;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Your backup is ready.');
    } else if (action === 'import') {$('#import-file').value='';$('#import-file').click();}
    else if (action === 'reset') confirm('Reset This Workspace?', 'Every Epic, Sprint, User Story, Enhancement, comment, and activity entry will be removed from this browser. Export a backup first if you want to keep them. This cannot be undone.', 'Reset Workspace', () => {store.reset();filter='all';search='';location.hash='/epics';render();toast('A fresh workspace is ready.');});
  });

  $('#create-form').addEventListener('submit',event=>{
    event.preventDefault();
    try {
      const data=Object.fromEntries(new FormData(event.target));
      const item=store.create({...data,...creation});
      closeDialog($('#create-dialog'));
      location.hash=link(item).slice(1);
      toast(`${types[item.type].name} created. A fresh page is waiting.`);
    } catch(error) {showError('create-error',error);updateChrome();}
  });

  $('#item-form').addEventListener('submit',event=>{
    event.preventDefault();
    try {
      const fields=Object.fromEntries(new FormData(event.target));
      const changes=Object.fromEntries(Object.entries(fields).filter(([key,value])=>value!==editingSnapshot[key]));
      store.update(editingId,changes);
      closeDialog($('#item-dialog'));
      toast('Details saved.');
    } catch(error) {showError('edit-error',error);updateChrome();}
  });

  $('#settings-form').addEventListener('submit',event=>{
    event.preventDefault();
    try {store.updateSettings({displayName:$('#display-name').value});toast('Your name is saved.');}catch(error){showError('settings-error',error);updateChrome();}
  });

  $('#confirm-submit').addEventListener('click',()=>{
    if (!confirmAction) return;
    try {confirmAction();confirmAction=null;closeDialog($('#confirm-dialog'));}catch(error){showError('confirm-error',error);updateChrome();}
  });

  $('#import-file').addEventListener('change',async event=>{
    const file=event.target.files[0];
    if (!file) return;
    if (file.size>10*1024*1024) {showError('settings-error',new Error('Choose a backup smaller than 10 MB.'));return;}
    let contents;
    try {contents=await file.text();JSON.parse(contents);}catch(error){showError('settings-error',new Error('That file is not valid JSON. Choose an Atlas workspace backup.'));return;}
    confirm('Restore This Workspace?',`Importing “${file.name}” replaces every work item and comment currently in this browser. Export a backup first if you want to keep them.`, 'Restore Backup',()=>{store.importData(contents);filter='all';search='';location.hash='/epics';render();toast('Your workspace has been restored.');});
  });

  document.addEventListener('submit',event=>{
    if (event.target.id!=='comment-form') return;
    event.preventDefault();
    try {store.addComment(route.id,event.target.elements.comment.value);delete drafts[route.id];render();toast('Your comment is saved.');}catch(error){showError('comment-error',error);updateChrome();}
  });

  document.addEventListener('input',event=>{
    if (event.target.id==='epic-search') {search=event.target.value;collection();}
    if (event.target.id==='comment-text') drafts[route.id]=event.target.value;
  });

  document.addEventListener('change',event=>{
    const target=event.target;
    if (target.id==='sort-select') {sort=target.value;collection();}
    if (target.id==='create-start') $('#create-target').min=target.value;
    if (target.id==='create-target') $('#create-start').max=target.value;
    if (target.dataset.field) {
      const original=store.getItem(route.id);
      try {store.update(route.id,{[target.dataset.field]:target.value});toast('Saved to your workspace.');}catch(error){target.value=original[target.dataset.field];showError('date-error',error);updateChrome();}
    }
    if (target.dataset.boardId) {try {store.update(target.dataset.boardId,{status:target.value});toast('Status updated.');}catch(error){toast(error.message,true);render();}}
  });

  document.addEventListener('dragstart',event=>{
    const card=event.target.closest('[data-drag-id]');
    if (card) {event.dataTransfer.setData('text/plain',card.dataset.dragId);event.dataTransfer.effectAllowed='move';card.classList.add('dragging');}
  });
  document.addEventListener('dragover',event=>{const column=event.target.closest('[data-drop-status]');if(column){event.preventDefault();column.classList.add('drag-over');}});
  document.addEventListener('dragleave',event=>{const column=event.target.closest('[data-drop-status]');if(column&&!column.contains(event.relatedTarget))column.classList.remove('drag-over');});
  document.addEventListener('dragend',()=>document.querySelectorAll('.drag-over,.dragging').forEach(el=>el.classList.remove('drag-over','dragging')));
  document.addEventListener('drop',event=>{
    const column=event.target.closest('[data-drop-status]');
    if (!column) return;
    event.preventDefault();
    const id=event.dataTransfer.getData('text/plain');
    const item=store.getItem(id);
    if (!item || item.parentId!==route.id) return;
    try {store.update(id,{status:column.dataset.dropStatus});toast('Moved. Progress looks good on you.');}catch(error){toast(error.message,true);render();}
  });

  document.addEventListener('keydown',event=>{
    if (event.metaKey || event.ctrlKey || event.altKey || event.target.closest('input,textarea,select,[contenteditable="true"]') || $('dialog[open]')) return;
    if(event.key.toLowerCase()==='n'){event.preventDefault();createForRoute();}
    if(event.key==='/'){event.preventDefault();if(route.view!=='epics'){location.hash='/epics';setTimeout(()=>$('#epic-search')?.focus(),0);}else $('#epic-search').focus();}
    if(event.key==='Escape'){document.body.classList.remove('sidebar-open');$('.mobile-menu').setAttribute('aria-expanded','false');}
  });
  document.querySelectorAll('dialog').forEach(dialog=>{
    dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog(dialog);});
    dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeDialog(dialog);}});
    dialog.addEventListener('close',()=>{if(!$('dialog[open]'))document.body.classList.remove('dialog-open');});
  });
  store.subscribe((state,event)=>{
    if(event.type==='storage-error') {updateChrome();return;}
    if(event.type==='imported' || event.type==='reset') Object.keys(drafts).forEach(id=>delete drafts[id]);
    const active=document.activeElement;
    const preserveDate=event.type==='external-update' && active?.matches('input[type="date"][data-field]');
    const pendingDate=preserveDate?{id:active.id,value:active.value}:null;
    render();
    if(pendingDate && document.getElementById(pendingDate.id)) document.getElementById(pendingDate.id).value=pendingDate.value;
  });
  window.addEventListener('hashchange',readRoute);
  if (!location.hash) history.replaceState(null,'','#/epics');
  readRoute();
}());
