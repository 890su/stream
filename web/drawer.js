// Shows chat groups and their directory, task lists or notebook filters, with docked and overlay navigation.
import { placeEdges } from './edges.js';
import { sourceKey } from './projection.js';
import { viewPanel } from './viewpanel.js';
import { viewStore } from './viewstore.js';
import { accountTitle } from './tgbubble.js';
import { isWide, onWideChange } from './layout.js';
import { holdRender } from './holdrender.js';
import { chatDirectoryNodes } from './chatdirectory.js';
import { notePanelNodes } from './notepanel.js';
import { panelMode, panelForView, modePress, fieldScroll } from './panelnav.js';
import { element } from './dom.js';
export { panelMode, modePress, sectionMode } from './panelnav.js';
import { favourites, searchConversations } from './favourites.js';
import { convGroupNodes } from './convgroups.js';
import { convFilter } from './convfilter.js';
import { has } from './features.js';
import { PROJECT_ROOT_VIEW, isMineView, executorHome } from './projectapp.js';
import { APP_TODAY, APP_BOXES } from './roleswitch.js';
import { isLate } from './boxes.js';
import { applyView } from './viewstate.js';
import { appPanelNodes } from './apppanel.js';

const MODES = ['conversations', 'tasks', 'notes'];
const TITLES = { conversations: 'Чат', notes: 'Заметки', tasks: 'Задачи' };

// The default of «Задачи»: the box «Сегодня» (the default of «Чат» is the group «Все»).
export const TODAY_VIEW = Object.freeze({ when: 'all', whose: 'all', where: {}, box: 'today' });

// `onContact(key)` — open a conversation; `onPerson(id)` — a person's card on the right; `onTasks()` — show the list
// of the chosen filter; `onTasksHome()` — the section's default list; `onCalendar(again)` — «Календарь» of the wide panel's
// buttons, `calendarShown()` — it is in front; `onNow()` — the dashboard; `onGroups()` — show the chosen group of conversations (the queue).
export function setupDrawer({ feed, onProject = () => {}, onMine = () => {}, onNotices = () => {}, onToday = () => {}, onContact, onTask = () => {}, onPerson = () => {}, onTasks = () => {}, onTasksHome = null, onCalendar = null, calendarShown = () => false, onNow = () => {}, onReports = null, onNotes = () => {}, onGroups = () => {},
  pinned = () => [], noteGroups = [], notePageSize, onFilterChange, onCreateProject = () => {}, onCreateGoal = () => {}, filterTools = null, section = () => null, onDuplicates, onRemind = null, tasksTab = () => null }) {
  const drawer = document.querySelector('#drawer');
  const backdrop = document.querySelector('#drawer-backdrop');
  const bodies = Object.fromEntries(MODES.map((name) => [name, document.querySelector(`#panel-${name}`)]));
  const scroll = document.querySelector('.drawer-body');
  const tagSection = document.querySelector('#drawer-tag-section');
  const tagCount = document.querySelector('#drawer-tag-count');
  const tagsBox = document.querySelector('#drawer-tags');
  const modeBox = document.querySelector('#drawer-mode');
  const expanded = new Map();
  const contactsState = { query: '' };
  let sectionPanel = panelForView(feed.mode());
  let mode = sectionPanel;

  // The drawer sits between the top bar and the composer; both stay visible and usable (edges.js keeps it there).
  const place = placeEdges;
  const isOpen = () => drawer.classList.contains('open');

  // A tap in the panel opens something in the centre: on a phone the panel closes first (its history entry is
  // popped), then `go` runs.
  function leaveFor(go) {
    const pending = isOpen() && history.state?.drawer;
    if (pending) window.addEventListener('popstate', () => go(), { once: true });
    close();
    if (!pending) go();
  }

  function show(on) {
    if (isWide()) { render(); return; } // a column of its own on a wide screen: always open
    drawer.classList.remove('dragging'); backdrop.classList.remove('dragging');
    drawer.style.transform = ''; backdrop.style.opacity = '';
    if (on) {
      place();
      drawer.hidden = false; backdrop.hidden = false;
      render();
      void drawer.offsetWidth; // apply the closed position first, so the opening slides in
      drawer.classList.add('open');
      if (!history.state?.drawer) history.pushState({ drawer: true }, '');
    } else {
      drawer.classList.remove('open');
      backdrop.hidden = true;
      setTimeout(() => { if (!isWide() && !isOpen()) drawer.hidden = true; }, 230);
    }
  }

  function close() {
    if (isWide() || !isOpen()) return;
    show(false);
    if (history.state?.drawer) history.back();
  }

  function open(next = null) {
    if (next) setMode(next, false);
    show(true);
  }

  function setMode(next, draw = true) {
    if (next !== mode) scroll.scrollTop = 0;
    mode = panelMode(next);
    if (draw) render();
  }
  // The same as picking the default row; opening the notebook resets only its own filters.
  function showGroup(id) {
    contactsState.directoryMode = 'chats';
    contactsState.chatQuery = '';
    contactsState.chatShown = undefined;
    convFilter.set(id);
    render();
  }
  const openDefault = {
    conversations: () => { showGroup('all'); onGroups(); },
    tasks: () => { viewStore.replace(has('own') ? TODAY_VIEW : has('focus') ? APP_TODAY : PROJECT_ROOT_VIEW); (onTasksHome ?? onTasks)(); }, // «Сегодня» as a list: the calendar has its own button
    notes: () => { feed.noteFilter('all'); onNotes(); },
  };
  // `current` — the section in front; the bottom bar passes the one it saw before closing «План».
  function press(next, current = section()) {
    const action = modePress(current, mode, next, isWide(), isOpen());
    if (action === 'stay') return;
    if (action === 'default') leaveFor(() => { setMode(next); openDefault[next](); });
    else if (action === 'close') close();
    else if (action === 'open') open(next);
    else setMode(next);
  }
  for (const button of drawer.querySelectorAll('.panel-modes [data-panel]')) {
    button.onclick = () => press(button.dataset.panel);
  }
  // The project app (projectapp.js): «Задачи» is «Проект», and «Мои», «Уведомления» stand beside it.
  if (!has('own')) {
    const tasksButton = drawer.querySelector('.panel-modes [data-panel="tasks"]');
    tasksButton?.setAttribute('aria-label', 'Проект'); tasksButton?.setAttribute('title', 'Проект');
    const svg = tasksButton?.querySelector('svg');
    if (svg) svg.innerHTML = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'; // a folder, as in the bottom bar
    if (tasksButton) tasksButton.onclick = () => leaveFor(() => onProject(null));
    if (has('focus') && tasksButton) { // «Сегодня»; «Мои» are its «Делаю я» (roleswitch.js)
      tasksButton.setAttribute('aria-label', 'Сегодня'); tasksButton.setAttribute('title', 'Сегодня');
      if (svg) svg.innerHTML = '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z"/>';
      tasksButton.onclick = () => leaveFor(() => onToday());
      const mineButton = drawer.querySelector('.panel-modes [data-app-section="mine"]');
      if (mineButton) mineButton.hidden = true;
    }
  }
  for (const button of drawer.querySelectorAll('.panel-modes [data-app-section]')) {
    button.onclick = () => leaveFor(() => (button.dataset.appSection === 'mine' ? onMine() : onNotices()));
  }
  // «Календарь» beside the sections (owner, 2026-12-19): the panel shows the tasks' lists, the centre the calendar.
  const calendarButton = drawer.querySelector('.panel-modes [data-calendar]');
  if (calendarButton) calendarButton.onclick = async () => { const again = calendarShown(); setMode('tasks'); await onCalendar?.(again); render(); };
  // Typing in a field of the panel on a phone (the contacts search): the field goes up so the keyboard leaves the results in
  // sight (owner, 2026-12-06; panels.css lets the panel reach down to the keyboard). Twice: at once, and when the keyboard is up.
  drawer.addEventListener('focusin', (event) => {
    const field = event.target;
    if (isWide() || !field.matches?.('input, textarea')) return;
    const lift = () => { scroll.scrollTop = fieldScroll(scroll.scrollTop, field.getBoundingClientRect().top, scroll.getBoundingClientRect().top); };
    requestAnimationFrame(lift);
    setTimeout(lift, 300);
  });

  // The screen swipe from the left (swipezones.js: an edge, or before the first tab) opens the drawer; right to left
  // on the drawer or backdrop closes it. The panel follows the finger; past a third of its width it closes.
  const START_PX = 12;
  let drag = null; // { x, y, opening, width, horizontal }
  // `external` — driven by the screen swipe (swipezones.js, touch events): pointer events leave it alone.
  function begin(event, opening, external = false) {
    if (isWide() || event.pointerType === 'mouse' || document.body.classList.contains('selecting') || document.body.classList.contains('picking')) return;
    drag = { x: event.clientX, y: event.clientY, opening, width: drawer.offsetWidth || 300, horizontal: null, external };
  }
  function move(event) {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.horizontal === null) {
      if (Math.abs(dx) < START_PX && Math.abs(dy) < START_PX) return;
      drag.horizontal = Math.abs(dx) > Math.abs(dy) * 1.5 && (drag.opening ? dx > 0 : dx < 0);
      if (!drag.horizontal) { drag = null; return; }
      if (drag.opening) { place(); drawer.hidden = false; backdrop.hidden = false; render(); }
      drawer.classList.add('dragging'); backdrop.classList.add('dragging');
    }
    const offset = drag.opening ? Math.min(0, dx - drag.width) : Math.min(0, dx);
    drawer.style.transform = `translateX(${offset}px)`;
    backdrop.style.opacity = String(1 + offset / drag.width);
  }
  function end(event) {
    if (!drag) return;
    const moved = drag.horizontal ? event.clientX - drag.x : 0;
    const { opening, width, horizontal } = drag;
    drag = null;
    if (!horizontal) return;
    const far = Math.abs(moved) > width / 3;
    if (opening) show(far);
    else if (far) close(); else show(true);
  }
  for (const surface of [drawer, backdrop]) surface.addEventListener('pointerdown', (event) => { if (isOpen() && !event.target.closest('.conv-tile')) begin(event, false); });
  window.addEventListener('pointermove', (event) => { if (!drag?.external) move(event); }, { passive: true });
  window.addEventListener('pointerup', (event) => { if (!drag?.external) end(event); });
  window.addEventListener('pointercancel', () => { if (drag?.external) return; if (drag?.horizontal) show(drag.opening ? false : true); drag = null; });

  // Sources (CONCEPT.md §8.2): my notes, each messenger account, the phone, the system. One at a time.
  const SOURCE_TITLES = { me: 'Заметки', phone: 'Телефон', viber: 'Viber', whatsapp: 'WhatsApp', system: 'Система' };
  const sourceTitle = (key) => SOURCE_TITLES[key] ?? (key.startsWith('telegram:') ? accountTitle(key.slice(9)) : key);
  function renderSources() {
    const counts = new Map();
    for (const view of feed.views()) if (!view.deleted) { const key = sourceKey(view.event); counts.set(key, (counts.get(key) ?? 0) + 1); }
    const active = feed.sourceFilter();
    const keys = [...counts.keys()].sort((a, b) => (a === 'me' ? -1 : b === 'me' ? 1 : sourceTitle(a).localeCompare(sourceTitle(b), 'ru')));
    const sources = keys.length > 1 || active ? keys : [];
    modeBox.replaceChildren(element('h3', 'drawer-section', 'Показывать'), chipRow([doneChip(), ...sources.map((key) => {
      const chip = element('button', `chip ${active === key ? 'on' : 'suggest'}`, `${sourceTitle(key)} ${counts.get(key)}`);
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(active === key));
      chip.onclick = async () => { await feed.setSourceFilter(active === key ? null : key); onFilterChange(); render(); };
      return chip;
    })]));
  }

  // «Завершённые» in the Лента: messages whose tasks are all finished (CONCEPT.md §5).
  function doneChip() {
    const done = element('button', `chip ${feed.showDone() ? 'on' : 'suggest'}`, '✓ Завершённые');
    done.type = 'button';
    done.setAttribute('aria-pressed', String(feed.showDone()));
    done.onclick = async () => { await feed.setShowDone(!feed.showDone()); render(); };
    return done;
  }

  const chipRow = (chips) => { const row = element('div', 'chips'); row.append(...chips); return row; };
  function renderTaskFilters() {
    if (!has('own')) { // the project app (apppanel.js): the projects, «Мои», «Уведомления»
      const view = viewStore.get();
      const tasks = feed.tasks();
      const workspace = executorHome(feed.projects(), view.where?.project);
      const current = feed.mode() === 'notices' ? { notices: true, project: workspace?.id }
        : workspace ? { project: workspace.id, executor_section: view.executor_section ?? 1 }
        : feed.mode() === 'tasks' ? (view.box ? { box: view.box } : isMineView(view) ? { mine: true } : { project: view.where?.project }) : {};
      const boxes = has('focus') ? APP_BOXES.map((box) => {
        const list = applyView(tasks, { ...APP_TODAY, whose: view.box ? view.whose ?? 'all' : 'all', box: box.id });
        return { ...box, count: list.length, ...(box.id === 'control' ? { late: list.filter((task) => isLate(task)).length } : {}) };
      }) : null;
      modeBox.replaceChildren(...appPanelNodes({ projects: feed.projects(), tasks, unseen: feed.noticesUnseen?.() ?? 0, boxes,
        onBox: (box) => leaveFor(() => { viewStore.replace({ ...APP_TODAY, whose: viewStore.get().box ? viewStore.get().whose ?? 'all' : 'all', box }); onTasks(); }),
        current,
        onExecutor: (project, executor_section) => leaveFor(() => {
          viewStore.replace({ ...PROJECT_ROOT_VIEW, where: { project }, executor_section });
          onTasks();
        }),
        onProject: (id) => leaveFor(() => onProject(id)), onMine: () => leaveFor(() => onMine()), onNotices: () => leaveFor(() => onNotices()) }));
      return;
    }
    modeBox.replaceChildren(viewPanel({
      store: viewStore, tasks: feed.tasks().filter(feed.taskMatches()), projects: feed.projects(), counterparties: feed.counterparties(), people: feed.people(), contexts: feed.contexts(), goals: feed.goals(), filters: filterTools?.list() ?? [],
      onNewFilter: () => filterTools?.edit(null), onEditFilter: (filter) => filterTools?.edit(filter), onSaveFilter: (title, view) => filterTools?.saveView(title, view), onMigrateFilters: () => filterTools?.migrate(),
      expanded, onCreateProject, onCreateGoal, inTasks: feed.mode() === 'tasks', showApply: !isWide() || feed.mode() !== 'tasks', tab: tasksTab(), // tasktabs.js
      now: { on: feed.mode() === 'now', count: feed.pulseCount(), open: () => leaveFor(() => onNow()) },
      reports: onReports ? () => leaveFor(() => onReports()) : null,
      done() { leaveFor(() => onTasks()); },
    }));
  }

  function renderTags() {
    const counts = new Map();
    for (const view of feed.views()) if (!view.deleted) for (const tag of view.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    const active = new Set(feed.tagFilter());
    for (const tag of active) if (!counts.has(tag)) counts.set(tag, 0);
    const tags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'));
    tagSection.hidden = !tags.length;
    tagCount.hidden = !active.size;
    tagCount.textContent = String(active.size);
    tagsBox.replaceChildren(...tags.map(([tag, count]) => {
      const chip = element('button', `chip ${active.has(tag) ? 'on' : 'suggest'}`, `${tag} ${count}`);
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(active.has(tag)));
      chip.onclick = async () => {
        if (active.has(tag)) active.delete(tag); else active.add(tag);
        await feed.setTagFilter([...active]);
        onFilterChange();
        render();
      };
      return chip;
    }));
  }

  const groupNodes = () => convGroupNodes({ conversations: feed.chatList(), views: feed.views(), tags: feed.tagFilter(), active: convFilter.get(),
    onPick: (id) => { showGroup(id); leaveFor(() => onGroups()); } });

  function render() {
    for (const [key, node] of Object.entries(bodies)) node.hidden = key !== mode;
    const calendarOn = calendarShown();
    for (const button of drawer.querySelectorAll('.panel-modes [data-panel]')) button.setAttribute('aria-pressed', String(button.dataset.panel === mode && !(calendarOn && mode === 'tasks' && !has('own')))); // in Stream the calendar is a tab of «Задачи»
    drawer.querySelector('.panel-modes [data-calendar]')?.setAttribute('aria-pressed', String(calendarOn));
    if (!has('own')) {
      const mine = feed.mode() === 'tasks' && isMineView(viewStore.get());
      const boxed = Boolean(viewStore.get().box); // with «Сегодня и Фокус» the first button is «Сегодня»
      const on = { tasks: feed.mode() === 'tasks' && !mine && !calendarOn && (!has('focus') || boxed), mine, notices: feed.mode() === 'notices' };
      drawer.querySelector('.panel-modes [data-panel="tasks"]')?.setAttribute('aria-pressed', String(on.tasks));
      for (const button of drawer.querySelectorAll('.panel-modes [data-app-section]')) button.setAttribute('aria-pressed', String(on[button.dataset.appSection]));
      const badge = drawer.querySelector('.panel-modes [data-app-section="notices"] .nav-badge');
      const unseen = feed.noticesUnseen?.() ?? 0;
      if (badge) { badge.hidden = !unseen; badge.textContent = unseen > 99 ? '99+' : String(unseen || ''); }
    }
    const inFeed = feed.mode() === 'feed';
    drawer.setAttribute('aria-label', mode === 'tasks' && inFeed ? 'Фильтры ленты' : TITLES[mode]);
    if (drawer.hidden) return; // drawn when it opens
    if (mode === 'conversations') {
      bodies.conversations.replaceChildren(...groupNodes());
      const known = new Map(feed.conversations().map((item) => [item.key, item]));
      bodies.conversations.append(...chatDirectoryNodes({ people: feed.people(), conversations: feed.conversations(), counterparties: feed.counterparties(), state: contactsState,
        readChats: () => ({ conversations: feed.chatList(), group: convFilter.get(), tags: feed.tagFilter(), current: feed.conversationKey() }),
        pinned: favourites(pinned()).map((item) => ({ ...item, last: known.get(item.key)?.last ?? null })),
        search: (query) => searchConversations(feed.conversations(), query),
        onConversation: (key) => leaveFor(() => onContact(key)),
        onRemind,
        onDuplicates,
        onOpen: (contact) => leaveFor(async () => { if (contact.key) await onContact(contact.key); if (contact.id) onPerson(contact.id); }) }));
    } else if (mode === 'notes') {
      const context = { keys: new Map(feed.views().map((view) => [view.id, feed.keyOf(view.id)])), tasksById: new Map(feed.tasks().map((task) => [task.id, task])),
        people: feed.people(), counterparties: feed.counterparties(), conversations: feed.conversations() };
      bodies.notes.replaceChildren(...notePanelNodes({ views: feed.views(), context, groups: noteGroups, state: feed.noteSelection(), expanded, pageSize: notePageSize,
        onPick: (selection) => { feed.noteFilter(selection); render(); leaveFor(onNotes); },
        onSearch: (query) => { feed.noteFilter({ query }); if (feed.mode() === 'notes') feed.render({ quiet: true }); } }));
    } else {
      if (inFeed) renderSources(); else renderTaskFilters();
      if (has('own')) renderTags(); else tagSection.hidden = true;
    }
  }

  viewStore.onChange(() => {
    if (!drawer.hidden && mode === 'tasks' && feed.mode() !== 'feed') render();
    onFilterChange();
  });
  backdrop.onclick = close;
  window.addEventListener('popstate', () => { if (isOpen() && !history.state?.drawer) show(false); });
  const dock = (wide) => {
    drawer.classList.remove('open', 'dragging'); drawer.style.transform = ''; backdrop.hidden = true;
    drawer.hidden = !wide;
    if (wide) render();
  };
  onWideChange(dock);
  if (isWide()) dock(true);
  // A new project's name or a contact search being typed survives live updates (holdrender.js).
  const held = holdRender(drawer, () => { if (!drawer.hidden) render(); });
  // The screen swipe from the left (swipezones.js) opens the panel following the finger.
  const swipeDrag = { begin: (point) => begin(point, true, true), move, end };
  function refresh() {
    const next = panelForView(feed.mode());
    if (sectionPanel !== next) {
      sectionPanel = next;
      if (next === 'conversations') contactsState.directoryMode = 'chats';
      setMode(next, false);
    }
    // Keep the focused search field and its caret, but never freeze chat rows or counts.
    if (!drawer.hidden && mode === 'conversations' && bodies.conversations.contains(document.activeElement)
      && document.activeElement.matches('input[type="search"]')) {
      bodies.conversations.querySelector('.conv-groups')?.replaceWith(...groupNodes());
      bodies.conversations.querySelector('.sidebar-chats')?.refresh();
    }
    held();
  }
  return { render: refresh, close, open, press, isOpen, drag: swipeDrag, mode: () => mode };
}
