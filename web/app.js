// Stream PWA entry point (the tasks app too, CONCEPT.md §2.16): wires the centre (the conversation queue, a conversation, a list of
// Задачи, «Заметки», the Лента from ⋮), the left panel, details on the right, the composer, and starts sync and live updates.
// Self-contained parts live beside it: notify.js, msgmenu.js, magicwire.js, givewire.js, projectwire.js, launch.js.
import { startRequestApp } from './requestapp.js';
import { startActiveOrders } from './executor.js';
import { setupExpandedEditor } from './expandededitor.js';
import { notify } from './notify.js';
import { setupMessageMenu } from './msgmenu.js';
import { setupMagicWire } from './magicwire.js';
import { setupGiving } from './givewire.js';
import { projectActions, goalActions } from './projectwire.js';
import { handleLaunch } from './launch.js';
import { updateAppBadge } from './appbadge.js';
import { taskFromView } from './composercontext.js';
import { setupFoundRow } from './foundrow.js';
import { readRows, rowWords } from './wordrows.js';
import { openReports } from './reportsview.js';
import { partyName } from './parties.js';
import { quickFound } from './quickparse.js';
import { foundWords } from './textdates.js';
import { watchEdges } from './edges.js';
import { getSetting } from './db.js';
import { watchDialogs, backStack } from './backclose.js';
import { openTaskSheet } from './tasksheet.js';
import { setupComposer } from './composer.js';
import { setupFeed } from './feed.js';
import { startSync, synchronize } from './outbox.js';
import { refreshNow } from './refreshnow.js';
import { loadMailboxes } from './mailbox.js';
import { startFeedUpdates } from './live.js';
import { setupSmsCodes } from './smscodes.js';
import { makeEntry, makeCorrection, makeProjectChange, makeTaskChange, makePersonChange, makeGoalChange, makeViewChange } from './shared.js';
import { setupReviews } from './reviewwire.js';
import { createNoteActions } from './notesview.js';
import { createNoteOpener, inputSeed } from './notewire.js';
import { setupPicker } from './picker.js';
import { setupBulk } from './bulk.js';
import { setupStatus, setupSettings, registerWorker } from './settings.js';
import { setupDrawer, TODAY_VIEW } from './drawer.js';
import { setupPanelSize } from './panelsize.js';
import { setupSystem } from './system.js';
import { setAccounts, setSmsDelay, onCancelSend } from './tgbubble.js';
import { setChannelLooks } from './channels.js';
import { setupChatView } from './chatview.js';
import { setupContactDialog } from './contactdialog.js';
import { setupDetails } from './details.js';
import { createDoneCards } from './donecard.js';
import { setupTaskReports } from './reportwire.js';
import { taskReports } from './reportsheet.js';
import { setupWorks } from './workswire.js';
import { taskWriter, writeActions } from './quickwrite.js';
import { commentEntries } from './taskpanes.js';
import { openOrderSheet } from './orderline.js';
import { createTaskQuick } from './taskquick.js';
import { createConvQuick } from './convquick.js';
import { setupQuestions } from './question.js';
import { setupViewTitle, backTarget, toHome } from './viewswitch.js';
import { isWide } from './layout.js';
import { setDragEdge } from './taskdrag.js';
import { setupSwipeZones } from './swipezones.js';
import { visibleTasks } from './filters.js';
import { inWork } from './focus.js';
import { setupBottomNav, navActive } from './bottomnav.js';
import { sectionMode } from './panelnav.js';
import { setupTaskMoves } from './taskmovewire.js';
import { setupFilters } from './filterwire.js';
import { openBoxMenu, boxMenuItems } from './boxmenu.js';
import { boxShortcuts } from './viewpanel.js';
import { setupTaskAdd } from './taskadd.js';
import { setupPlusMenu, settled } from './plusmenu.js';
import { setupPlusSheets } from './plussheets.js';
import { accountTitle } from './tgbubble.js';
import { openForwardSheet } from './forwardsheet.js';
import { viewStore } from './viewstore.js';
import { setupCalendarWire } from './calwire.js';
import { setFeatures, markFeatures, has, rootView, signsInByLink, appTitle, effectiveFeatures } from './features.js';
import { startPersonFeatures, fetchGranted, reconcile } from './appfeatures.js';
import { APP_VIEW, featuresOff } from './listviews.js';
import { PROJECT_ROOT_VIEW, MINE_VIEW, isMineView } from './projectapp.js';
import { APP_TODAY } from './roleswitch.js';
import { setReplyRules } from './peoplebox.js';
import { ensureEntered } from './join.js';
import { setupAccount, watchAccess } from './account.js';
import { setupPush, renewPush, tellZone } from './push.js';
import { refreshShared } from './sharedstore.js';
import { commentsShared, prepareChange, refusedText, unanswered } from './given.js';
import { setupSearch } from './searchbar.js';
import { drawTabs, tabOf } from './tasktabs.js';

let details; // right panel «Подробности» (CONCEPT.md §5)
let search = null; // the one search (searchbar.js)
let rowWriter = null; // a subtask, work or a note from a few words (quickwrite.js): a row's window and a task's view on a computer
// «Календарь» of the bottom bar and the wide panel (owner, 2026-12-19): «Сегодня» as the calendar; pressed again — today.
// The project app's sections (projectapp.js, design 2026-12-25): «Проект» — the project open last, «Мои» — my tasks everywhere, «Уведомления».
let lastProjectView = PROJECT_ROOT_VIEW;
viewStore.onChange(() => { const view = viewStore.get(); if (view.when === 'all' && view.where?.project) lastProjectView = view; });
// The tabs of «Задачи» (tasktabs.js, owner 2026-12-31): the goal open last, and a tab picked with nothing to open yet —
// its tree waits in the left panel until a project or a goal is chosen (any change of the view lets it go).
let lastGoalView = null;
let pickedTab = null;
viewStore.onChange(() => { const view = viewStore.get(); if (view.when === 'all' && view.where?.goal) lastGoalView = view; pickedTab = null; });
async function openProject(id = null) { viewStore.replace(id ? { ...PROJECT_ROOT_VIEW, where: { project: id } } : lastProjectView); await goView?.('tasks'); }
async function openMine() { viewStore.replace(MINE_VIEW); await goView?.('tasks'); }
async function openNotices() { await goView?.('notices'); }
async function openToday() { viewStore.replace(APP_TODAY); await goView?.('tasks'); if (feedRef?.listViewShown() === 'calendar') await feedRef.setListView({ view: 'list' }); } // «Календарь» is its own button (review 2026-12-25) // the tasks app with «Сегодня и Фокус» (roleswitch.js)
async function openCalendar(again) {
  if (again) { calendarScreen?.today(); return; }
  viewStore.replace(TODAY_VIEW);
  await goView?.('tasks');
  if (feedRef?.listViewShown() !== 'calendar') await feedRef?.setListView({ view: 'calendar' });
}
const calendarInFront = () => feedRef?.mode() === 'tasks' && feedRef?.listViewShown() === 'calendar';
const taskTab = () => tabOf({ view: viewStore.get(), calendar: calendarInFront(), picked: pickedTab });
// A tab pressed: «Задачи» — «Сегодня» as a list; «Проекты» / «Цели» — the one open last, or (none yet, or the tab pressed
// again) its tree in the left panel; «Календарь» — the calendar (again: today). On a phone the same tab again opens the panel.
async function openTaskTab(id) {
  const again = taskTab() === id && feedRef?.mode() === 'tasks';
  if (id === 'calendar') { await openCalendar(again && calendarInFront()); drawTaskTabs(); return; }
  if (id === 'tasks') {
    if (again && !isWide()) { drawer?.open('tasks'); return; }
    viewStore.replace(TODAY_VIEW);
    await goView?.('tasks');
    if (feedRef?.listViewShown() === 'calendar') await feedRef.setListView({ view: 'list' });
    drawTaskTabs();
    return;
  }
  const known = (view) => (id === 'projects'
    ? feedRef?.projects().some((project) => project.id === view?.where?.project && project.status !== 'deleted')
    : feedRef?.goals().some((goal) => goal.id === view?.where?.goal && goal.status !== 'deleted'));
  const last = id === 'projects' ? lastProjectView : lastGoalView;
  if (!again && last && known(last)) { viewStore.replace(last); await goView?.('tasks'); drawTaskTabs(); return; }
  if (feedRef?.mode() !== 'tasks') await goView?.('tasks');
  pickedTab = id;
  if (!isWide()) drawer?.open('tasks');
  drawer?.render();
  drawTaskTabs();
}
// Both rows of tabs: at the foot of the left panel on a computer (with «Задачи» in it), over the sections on a phone (in «Задачи»).
function drawTaskTabs() {
  if (!has('own') || !feedRef) return;
  const tab = taskTab();
  const panel = document.querySelector('#task-tabs-panel');
  const bar = document.querySelector('#task-tabs-bar');
  for (const host of [panel, bar]) if (host) drawTabs(host, tab, (next) => void openTaskTab(next));
  if (panel) panel.hidden = drawer?.mode() !== 'tasks';
  if (bar) bar.hidden = !(feedRef.mode() === 'tasks' || (drawer?.isOpen() && drawer?.mode() === 'tasks'));
}
let calendarScreen; // the calendar view of Сегодня / Завтра / Запланировано (calwire.js)
let taskAddRef; // the quick-add sheet (taskadd.js), for the calendar's empty hour
let doneCards;
let works; // the work log of a task (workswire.js)
let taskQuick; // taskquick.js: task actions with «Вернуть»
let picker;
let bulk;
let drawer;
let filterTools = null; // the owner's own filters (filterwire.js)
let system;
let chatView; // { open(key), close(), sync() } — one conversation (CONCEPT.md §2.5)
let viewSwitch; // the view's name in the top bar (viewswitch.js)
let goView; // switches the view and opens a conversation (setupViews)
// «Отчёты» (reportsview.js): the report lines of all tasks by client, project, person or type.
let reportsConfig = null;
const showReports = () => openReports({ tasks: () => feedRef.tasks(), types: () => feedRef.workTypes(), step: reportsConfig?.billable_step_min ?? 15, nameOf: (party) => partyName(party), openTask: (id) => details.openTask(id), notify });
let openFeed = () => {}; // ⋮ → «Лента» (setupViews)
let convActions; // convquick.js: the queue marks on a conversation (snooze, requeue, archive)
let contactReach; // { openConversation(key), writeTo(chat) } — of the «+» sheets and the person card

// The views (docs/plans/2026-11-21-workspace-redesign-design.md): the conversation queue is the root (2026-11-22) —
// the app always starts there and the system back ends there (backTarget, viewswitch.js); a list of Задачи and the Лента (⋮ → «Лента
// сообщений») get a history entry of their own, a conversation its own (chatview.js). Views saved by earlier versions
// map to the new ones (feed.js).
function setupViews(feed) {
  const update = () => viewSwitch?.update();
  if (rootView() === 'tasks') viewStore.replace(has('own') ? TODAY_VIEW : has('focus') ? APP_TODAY : PROJECT_ROOT_VIEW); // the tasks app opens on «Сегодня» or its project
  feed.setMode(rootView());
  // A reload (an app update) keeps the entry's old state — a panel, a conversation, a view: none of them is open now.
  if (history.state?.view || history.state?.drawer || history.state?.conversation || history.state?.details || history.state?.task) history.replaceState(null, '');
  const after = () => { chatView?.sync(); updateFilter(); drawer?.render(); details?.contextChanged(); update(); };
  const enter = (next) => {
    // The left panel's entry becomes the view's: one back from there goes home.
    const state = history.state;
    if (state?.view || state?.drawer) history.replaceState({ view: next }, ''); else history.pushState({ view: next }, '');
  };
  async function show(next) {
    if (details?.taskOpen()) await details.leaveTask();
    await feed.setMode(next);
    after();
  }
  window.addEventListener('popstate', () => {
    if (backStack?.covers()) return; // a window over another one closed (backclose.js)
    const target = backTarget(feed.mode(), history.state);
    if (target) void show(target);
  });
  // `key` — a conversation to open; Задачи and the Лента keep an open conversation as a filter.
  async function go(next, key = null) {
    if (next === 'conversations' && key === 'me') return go('notes'); // my notes are not a chat (CONCEPT.md §2.13)
    // The card gives the screen to the view: its entry is popped first, so no dead entry stays behind.
    if (details?.taskOpen()) await details.leaveTask();
    if (next === 'conversations') {
      if (!key) return;
      const opening = key !== chatView?.key(); // opening draws the conversation itself: the mode switch need not draw
      if (feed.mode() !== 'conversations') await feed.setMode('conversations', { draw: !opening });
      if (opening) await chatView.open(key);
      after();
      return;
    }
    // Home from a view or a conversation: pop its entry; the popstate above comes back with the queue.
    if (next === 'home' || next === rootView()) { if (toHome(history.state) === 'back') history.back(); else await show(rootView()); return; }
    // «Заметки» shows every note: an open chat closes, its history entry becomes the list's.
    if (next === 'notes' && chatView?.key()) { await chatView.close(); if (history.state?.conversation) history.replaceState({ view: next }, ''); }
    if (next !== feed.mode()) enter(next);
    await feed.setMode(next);
    after();
  }
  goView = go;
  viewSwitch = setupViewTitle({ feed });
  update();
  // ⋮ → «Лента».
  openFeed = async () => {
    if (chatView?.key()) chatView.close();
    enter('feed');
    await feed.setMode('feed');
    after();
  };
}

// The reset button next to the filter icon shows how many tags (and, in the Лента, sources) filter the centre.
function updateFilter() {
  const count = (feedRef?.tagFilter().length ?? 0) + (feedRef?.mode() === 'feed' && feedRef?.sourceFilter() ? 1 : 0);
  $('#filter-reset').hidden = !count;
  $('#filter-count').textContent = count ? String(count) : '';
  document.body.classList.toggle('filtered', Boolean(count)); // the top bar stays for its reset (CSS)
}
let feedRef;
let composerRef; // tag suggestions follow the feed: frequent tags are known once it is loaded

const $ = (selector) => document.querySelector(selector);
// The panels and what hangs on them: the photo viewer, the picker, bulk actions, contacts, the open chat, the right panel,
// the calendar, «Система», own filters, the left panel and the message menu.
function setupPanels(feed, composer, config, openNote) {
  // Photos are thumbnails in the feed; a tap opens them full size.
  const viewer = $('#viewer');
  $('#viewer-close').onclick = () => viewer.close();
  viewer.addEventListener('click', (event) => { if (event.target === viewer || event.target.id === 'viewer-image') viewer.close(); });
  document.body.addEventListener('click', (event) => {
    const image = event.target.closest('[data-viewer]');
    if (!image?.src) return;
    $('#viewer-image').src = image.src;
    $('#viewer-image').alt = image.alt;
    viewer.showModal();
  });
  const correct = (view, op) => composer.queue(makeCorrection(view.id, op)).catch((error) => notify(error.message));
  picker = setupPicker({ getVisible: () => feed.visible(), getChain: (id) => feed.chain(id), notify });
  const link = (view, target) => composer.queue(makeCorrection(view.id, 'link', { target })).catch((error) => notify(error.message));
  // Connect a message to any other one chosen in the picker.
  const pickLink = (view) => picker.open({ exclude: view.id, onPick: async (target) => {
    await link(view, target.id);
    notify('Связано', { label: 'Отменить', run: () => correct(view, 'unlink') });
  } });
  const forward = (views) => openForwardSheet(views, {
    pageSize: config.default_page_size, tasks: feed.tasks, conversations: feed.conversations,
    people: feed.people, counterparties: feed.counterparties, known: composer.knownRecipients,
    taskId: () => details?.taskOpen() ? details.current()?.id : null, notify, latest: feed.view,
    send: (source, chat, taskId, feedback) => composer.forward(source, chat, taskId, feedback),
  });
  bulk = setupBulk(feed, composer, { correct, link, pickLink, notify, forward });
  const contacts = setupContactDialog({ feed, composer, notify, pageSize: config.default_page_size });
  chatView = setupChatView({ feed, composer, correct, notify, goTo: (key) => goView?.('conversations', key), addToTask: (id, button, options) => details.addToTask(id, button, options), openTask: (id) => details.openTask(id), openCard: () => details.openChatCard(), openPerson: (id) => details.openPerson(id), openCounterparty: (id) => details.openCounterparty(id),
    choosePerson: contacts.choosePerson, convQuick: convActions, queueConfig: () => feed.queueConfig(), onSelect: () => details?.render() });
  // «Отдать в работу» (orderline.js): the server publishes the task in the bot's group and writes the order into the task.
  const orders = { bots: config.order_bots ?? [], open: (task, bot, text) => openOrderSheet(task, bot, { text, send: async (order) => {
    try {
      const response = await fetch('/api/orders/send', { method: 'POST', headers: { Authorization: `Bearer ${await getSetting('ownerToken')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ task: task.id, ...order }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(String(body.error ?? 'Сервер не ответил').replace(/^\d{3} /, ''));
      notify(`Заявка ${body.number} в группе`);
      await feed.refresh().catch(() => {});
      return true;
    } catch (error) { notify(error instanceof TypeError ? 'Нет связи: заявка не отправлена' : error.message); return false; }
  } }) };
  details = setupDetails({ writer: () => rowWriter, orders, works: () => works?.context() ?? null, feed, composer, notify, doneCards, config, quick: taskQuick, onRender: () => viewSwitch?.update(), openConversation: (key) => goView?.('conversations', key),
    reach: { contacts, call: (...args) => system.call(...args), googleStatus: (id) => system.call('/api/google/contacts?person=' + encodeURIComponent(id)), google: async (...args) => {
      if (!await synchronize()) throw new Error('Сначала дождитесь сохранения изменений Stream');
      return system.call(...args);
    }, openChat: (key) => contactReach.openConversation(key), writeTo: (chat) => contactReach.writeTo(chat) },
    // The right panel follows the centre (contextpanel.js): the open chat's context and acts, a note edited in place.
    context: () => ({ mode: feed.mode(), conversation: feed.mode() === 'conversations' ? feed.conversation() : null }),
    chat: { quick: () => convActions, selectedTask: () => chatView?.selectedTask?.() ?? null, writeTo: (chat) => chatView.writeTo(chat) || contactReach.writeTo(chat), person: () => chatView?.person(), leave: () => chatView?.leave() }, openNote });
  details.calendar.subscribe(() => feed.render()); // new calendar events: the boxes' lists show them (boxevents.js)
  calendarScreen = setupCalendarWire({ quick: () => taskQuick, details: () => details, setView: (view) => feed.setListView({ view }), onHeadChange: () => viewSwitch?.update(),
    addTask: (prefix) => taskAddRef?.open({ prefix }) });
  system = setupSystem({ config, notify, onLooksChanged: () => feed.render({ quiet: true }), onTrack: (messageId) => composer.queue(makeCorrection(messageId, 'track')).catch((error) => notify(error.message)) });
  onCancelSend((view) => system.cancelSend(view, (text) => composer.prefill(text))); // an SMS in its minute (tgbubble.js)
  filterTools = setupFilters({ feed, queue: composer.queue, notify, store: viewStore, open: (view) => { viewStore.replace(view); goView?.('tasks'); } });
  setupPanelSize(); // the side columns' widths by dragging their edges (wide screens)
  drawer = setupDrawer({
    onDuplicates: contacts.duplicates,
    tasksTab: () => (has('own') ? taskTab() : null), // the tabs of «Задачи» split the panel (tasktabs.js)
    onRemind: (row, conversation) => convActions?.remind(row, conversation), // the bell of a chat row: the long press's tiles
    feed, filterTools, noteGroups: config.notes_navigation, notePageSize: config.default_page_size,
    onCreateGoal: (title) => composer.queue(makeGoalChange(crypto.randomUUID(), { op: 'create', title, status: 'active' })).catch((error) => notify(error.message)),
    onCreateProject: (project) => composer.queue(makeProjectChange(crypto.randomUUID(), { op: 'create', status: 'active', ...project })).catch((error) => notify(error.message)),
    onContact: (key) => goView?.('conversations', key),
    onTask: (id) => details.openTask(id),
    onPerson: (id) => details.openPerson(id),
    onTasks: () => goView?.('tasks'),
    onReports: () => showReports(),
    onCalendar: (again) => openCalendar(again),
    onProject: (id) => openProject(id), onMine: () => openMine(), onNotices: () => openNotices(), onToday: () => openToday(),
    calendarShown: () => feed.mode() === 'tasks' && feed.listViewShown() === 'calendar' && (has('own') || Boolean(viewStore.get().box)), // a project's calendar view is the project's
    onTasksHome: async () => { await goView?.('tasks'); if (feed.listViewShown() === 'calendar') await feed.setListView({ view: 'list' }); },
    onNow: () => goView?.('now'),
    onNotes: () => goView?.('notes'),
    // A group of «Беседы» in the panel: the queue shows it from its top.
    // The section in front for the panel's own switch (the same reading as the bottom bar's).
    section: () => sectionMode(navActive({ mode: feed.mode(), drawerOpen: Boolean(drawer?.isOpen()) && !isWide(), drawerMode: drawer?.mode() ?? null })),
    onGroups: async () => { await goView?.('home'); await feed.render({ top: true, quiet: true }); },
    pinned: () => composer.pinned(),
    onFilterChange: updateFilter,
  });
  // A task carried to the left edge of a phone opens the tasks panel to drop it on a box or a project (taskdrag.js).
  setDragEdge({ open: () => { if (isWide() || drawer.isOpen()) return false; drawer.open('tasks'); return true; }, close: () => { if (!isWide()) drawer.close(); } });
  // The message menu, a part of a message and «☑+» (msgmenu.js).
  setupMessageMenu({ feed, composer, details, chatView, system, picker, bulk, correct, link, pickLink, forward, openNote, go: (...args) => goView?.(...args), notify });
  search = setupSearch({ feed, go: (...args) => goView?.(...args), notify,
    open: { task: (id) => details.openTask(id), person: (id) => details.openPerson(id), project: (id) => openProject(id), note: (view) => openNote({ view }) } });
}

async function main() {
  watchDialogs(); // the system back closes an open dialog instead of leaving the app
  // Chrome on Android: let the keyboard overlay the page so CSS can slide the layout instead of a jump resize.
  if ('virtualKeyboard' in navigator) navigator.virtualKeyboard.overlaysContent = true;
  watchEdges(); // the task card and the panels end where the composer is, wherever it moves (edges.js)
  const response = await fetch('/capture-config.json');
  if (!response.ok) throw new Error('Не удалось загрузить настройки приложения. Повторите запуск');
  const config = await response.json();
  if (config.app) { setFeatures(config.app); await startRequestApp(); return; }
  setFeatures(config.app); // Stream, or the tasks app of an invited person (CONCEPT.md §2.16)
  if (config.app) {
    startPersonFeatures(); // a person's own set (appfeatures.js): the owner's, less what they switched off
    config.app = { ...config.app, features: effectiveFeatures() }; // what the pure modules read (projectapp.js); features.js keeps the server's
  }
  markFeatures();
  if (signsInByLink()) {
    watchAccess({ notify });
    setupAccount({ box: $('#account-box'), dialog: $('#settings'), notify, features: () => (feedRef ? { off: featuresOff(feedRef.listViews()), queue: (entry) => composerRef.queue(entry) } : null) });
    await ensureEntered();
    void fetchGranted();
  }
  setAccounts(config.telegram?.accounts);
  setSmsDelay(config.sms_delay_s);
  setChannelLooks(config.channel_looks);
  setReplyRules(config.people_reply); // through which channels people answer clients (peoplebox.js)
  const onQueue = setupStatus();
  let taskMoves = null; // «Переместить», «Сделать проектом» and the edit mode of a list (taskmovewire.js)
  let quick = null; // task actions where a task is seen (taskquick.js), once the composer's queue exists
  const quickRef = { decorate: (item, task, options) => quick?.decorate(item, task, options), done: (task) => quick?.done(task), act: (...args) => quick?.act(...args), reset: () => quick?.reset(),
    start: (task, current) => quick?.start(task, current), pause: (task) => quick?.pause(task), many: (...args) => quick?.many(...args) };
  let convQuick = null; // swipes on conversation rows (convquick.js), once the composer's queue exists
  const convQuickRef = { decorate: (row, conversation) => convQuick?.decorate(row, conversation), decorateArchived: (row, conversation) => convQuick?.decorateArchived(row, conversation),
    remind: (...args) => convQuick?.remind(...args), openTask: (...args) => convQuick?.openTask(...args),
    snooze: (...args) => convQuick?.snooze(...args), archive: (...args) => convQuick?.archive(...args), acts: { keep: (d) => convQuick.acts.keep(d), reject: (d) => convQuick.acts.reject(d), answer: (d, c) => convQuick.acts.answer(d, c) }, requeue: (...args) => convQuick?.requeue(...args) };
  // The evening review, the morning planning and the weekly review (reviewwire.js).
  const reviews = setupReviews({ config, feed: () => feedRef, details: () => details, act: (...args) => quick?.act(...args), queue: (entry) => composerRef.queue(entry), notify,
    openGoal: async (id) => { viewStore.replace({ when: 'all', whose: 'all', where: { goal: id } }); await goView?.('tasks'); } });
  const filterActions = { patch: (...args) => filterTools?.patch(...args), edit: (filter) => filterTools?.edit(filter) };
  const feed = setupFeed({ notify, onQueue, recipients: () => composerRef?.knownRecipients() ?? [], filterActions, limits: config, onOpenTask: (id) => { if (!chatView?.showTask(id)) details.openTask(id); }, onOpenConversation: (key, task) => { if (task) chatView?.pick(key, task); goView?.('conversations', key); },
    quick: quickRef, convQuick: convQuickRef, onMoreLists: () => drawer?.open('tasks'), onReports: () => showReports(), onCalendar: has('own') ? () => openTaskTab('calendar') : null, onEdit: () => taskMoves?.enter(),
    onOpenNotes: () => goView?.('notes'),
    onReview: () => reviews.evening(), onMorning: () => reviews.morning(), onWeek: () => reviews.week(), calendar: () => details?.calendar, calendarScreen: () => calendarScreen,
    onAddTask: (prefix) => taskAddRef?.open({ prefix }),
    onClosed: (task) => taskReports.offer?.(task), // a card dropped in «Готово» of a board offers the report
    onViewChange: (id, view) => composerRef.queue(makeViewChange(id, view)).catch((error) => notify(error.message)),
    noteActions: createNoteActions({ queue: (entry) => composerRef.queue(entry), notify, goTo: (key) => goView?.('conversations', key), details: () => details,
      create: ({ tags, facet }) => openNote({ seed: { tags, facet } }) }),
    // The open project and goal (projectwire.js).
    projectActions: projectActions({ feed: () => feedRef, queue: (entry) => composerRef.queue(entry), details: () => details, drawer: () => drawer, notify, config }),
    goalActions: goalActions({ feed: () => feedRef, queue: (entry) => composerRef.queue(entry), drawer: () => drawer, notify }),
    taskCard: (task) => (details?.current()?.id === task.id ? null : doneCards?.card(task)), onRender: () => { if (config.app && feed.listViews().has(APP_VIEW)) reconcile({ off: featuresOff(feed.listViews()) }); details?.render(); works?.render(); bulk?.repaint(); drawer?.render(); chatView?.sync(); composerRef?.refreshTags(); viewSwitch?.update(); updateAppBadge({ chats: feed.chatList(), byKey: feed.chatByKey }); } });
  feedRef = feed;
  // A change of a task someone gave me goes without what only they change; my own task handed on by hand leaves its holder (given.js).
  const prepare = (entry) => {
    const { kind, payload } = entry.event;
    const task = kind === 'task_change' && payload.data.task.op !== 'create' ? feed.task(payload.ref.id) : null;
    if (!task) return entry;
    const { change, refused } = prepareChange(task, payload.data.task);
    if (!change) throw new Error(refused.length ? refusedText(refused) : 'Здесь нечего менять');
    if (refused.length) notify(refusedText(refused));
    return change === payload.data.task ? entry : { ...entry, event: { ...entry.event, payload: { ...payload, data: { task: change } } } };
  };
  const composer = setupComposer(config, {
    prepare, commentTo: (id) => { const task = feed.task(id); return Boolean(task) && details?.writesTo() === id && commentsShared(task); }, // only where the input says so
    chosenTask: () => feed.task(details?.writesTo() ?? '') ?? null, cardTask: () => (details?.taskOpen() && !isWide() ? feed.task(details.current()?.id ?? '') ?? null : null), writeTask: (id, task, text) => writer[id](task, text),
    intent: () => feed.mode() === 'tasks' && !details?.taskOpen() && !(details?.side() && !isWide()) ? 'task' : 'note', // the task beside the list has an input of its own // no task chosen — a new one of the open list
    contextTags: () => feed.mode() === 'notes' ? feed.noteSelection().tags : [],
    noteTask: () => feed.mode() === 'notes' && feed.noteSelection().facet?.field === 'tasks' ? feed.noteSelection().facet.id : null,
    chatTask: () => chatView?.selectedTask?.() ?? null,
    noteRefs: () => {
      if (feed.mode() !== 'notes') return null;
      const facet = feed.noteSelection().facet;
      return facet && ['people', 'counterparties'].includes(facet.field) ? { people: facet.field === 'people' ? [facet.id] : [], counterparties: facet.field === 'counterparties' ? [facet.id] : [] } : null;
    },
    createTask: async (draft) => {
      const result = taskFromView(draft.text, { view: viewStore.get(), filters: feed.filters(), projects: feed.projects(), contexts: feed.contexts(), people: feed.people(), config: config.composer, off: foundDates.off() });
      if (result.ambiguous) { notify('У фильтра неоднозначные условия — проверьте новую задачу в форме'); taskFromInput(); return false; }
      const fields = result.fields;
      if (fields.project === 'given') delete fields.project; // «Поручено мне» of the tasks app is no project: a task made there is one's own
      fields.tags_add = [...new Set([...(fields.tags_add ?? []), ...draft.tags])];
      if (draft.files.length || draft.richText) {
        const entry = await makeEntry({ kind: draft.files.length ? 'file' : 'text', text: draft.text, files: draft.files, tags: draft.tags, richText: draft.richText, writtenIn: 'task' });
        await composer.queue(entry); fields.add = [entry.event.id];
      }
      const id = crypto.randomUUID();
      await composer.queue(makeTaskChange(id, fields));
      // It went by the day in its words, maybe out of the open list: say where.
      if (result.dated && fields.start) notify(foundWords({ kind: 'start', date: fields.start.date, time: fields.start.time }).text.replace(/^./u, (letter) => letter.toUpperCase()), { label: 'Открыть', run: () => details.openTask(id) });
      return true;
    }, notify, onSent: () => feed.render({ bottom: true }), getViews: () => feed.views(),
    // A note that went nowhere: the list «Заметки» shows it on top; elsewhere (but the Лента) say where it is.
    onNote: () => { if (feed.mode() === 'notes') feed.render({ top: true }); else if (feed.mode() !== 'feed') notify('Заметка сохранена', { label: 'Открыть', run: () => goView?.('notes') }); },
    recipientList: () => (details?.taskOpen() ? details.recipientsOfCard() : null), // the long press on «Отправить»
    // The link window's sections: conversations and tasks as the feed sees them, and what is open now.
    linkContext: () => {
      const open = details?.current()?.kind === 'task' ? details.current().id : null;
      const key = feed.conversationKey();
      const today = feed.taskFilters().find((item) => item.id === 'today');
      return { conversations: feed.conversations(), tasks: feed.tasks(), openConversation: key, openTask: open,
        conversationTasks: feed.conversations().find((item) => item.key === key)?.tasks ?? [],
        today: today ? visibleTasks(feed.tasks(), { filter: today }) : [] };
    } });
  composerRef = composer;
  // Dates in plain words of a new task, as chips over the input (foundrow.js, owner 2026-12-24).
  const foundDates = setupFoundRow({ active: () => feed.mode() === 'tasks' && !details?.taskOpen() && !(details?.side() && !isWide()), read: (text) => quickFound(text.split('\n')[0], { projects: feed.projects(), contexts: feed.contexts() }),
    recording: () => Boolean(details?.writesTo()), measures: (text) => readRows(text).rows.map(rowWords) });
  // «Поручить» to a person of the tasks app (givewire.js).
  setupGiving({ feed, composer, notify, system: () => system });
  // A record of «Ход работы» is a comment of the task first (taskpanes.js); its id is what work lines point at.
  const comment = async (task, text) => {
    try { const entries = await commentEntries(task, text); for (const entry of entries) await composer.queue(entry); return entries[0]?.event.id ?? null; } catch (error) { notify(error.message); return null; }
  };
  const writer = taskWriter({ queue: composer.queue, notify, comment, work: (task, text) => works.record(task, text) }); // the field of a row's window
  rowWriter = writer;
  taskQuick = quick = createTaskQuick({ queue: composer.queue, notify, config, current: () => inWork(feed.tasks()).current,
    onHold: (task, at) => openTaskSheet(task, { at, feed, quick, writer, openConversation: (key) => goView?.('conversations', key) }) });
  taskMoves = setupTaskMoves({ feed, quick, queue: composer.queue, notify, config, host: $('#messages'), openProject: async (id) => { await goView?.('tasks'); feed.setProject(id); drawer?.render(); } });
  // A new task is opened once the feed has drawn it (the queue redraws without waiting).
  convActions = convQuick = createConvQuick({ queue: composer.queue, notify, config: () => feed.queueConfig(), tasks: () => feed.tasks(), done: (task, sheet) => quick.done(task, sheet),
    ai: () => ({ questions: feed.questions(), proposals: feed.proposals(), tasksById: new Map(feed.tasks().map((task) => [task.id, task])) }), openTask: async (id) => { if (!feed.task(id)) await feed.render(); details.openTask(id); } });
  // The work log of a task (workswire.js, 2026-12-14): the page's «Работы» tab and the window of a long press.
  reportsConfig = config.works;
  works = setupWorks({ config, feed, queue: composer.queue, notify, redraw: () => details?.render(), comment });
  // What the card's input writes to no chat is a record of «Процесс» (cardtabs.js): its work lines too.
  document.addEventListener('composer:sent', (event) => { const sent = event.detail; if (sent?.task && sent.text) works.fromComment(sent.task, sent.id, sent.text); });
  // The closing report and the cancel reason (reportwire.js, 2026-12-06): a task closed from its card offers the report.
  const reports = setupTaskReports({ config, queue: composer.queue, notify, quick, openTask: (id) => details?.openTask(id),
    openTaskId: () => (details?.taskOpen() ? details.current()?.id ?? null : null), offer: (task) => doneCards?.offer(task), workTypes: () => feed.workTypes(), works: () => works.context() });
  doneCards = createDoneCards({ config, queue: composer.queue, notify, onChange: () => { details?.render(); feed.render(); }, close: (task) => quick.done(task), drop: (task) => quick.act(task, { proposed: null }, `Ещё не готово: «${task.title}»`),
    report: reports.open });
  setupViews(feed);
  // Чат · Задачи · Заметки at the bottom of a phone (bottomnav.js; «План» gave way to the right panel, 2026-12-06).
  const nav = setupBottomNav({
    state: () => ({ mode: feed.mode(), drawerOpen: Boolean(drawer?.isOpen()) && !isWide(), drawerMode: drawer?.mode() ?? null,
      card: Boolean(details?.isOpen()), calendar: has('calendar') && feed.mode() === 'tasks' && feed.listViewShown() === 'calendar' && (has('own') || Boolean(viewStore.get().box)), mine: !has('own') && isMineView(viewStore.get()),
      project: !has('own') && has('focus') && !viewStore.get().box && Boolean(viewStore.get().where?.project) }), // the panels are set up a moment later
    waiting: () => feed.waitingCount?.() ?? 0,
    given: () => unanswered(feed.tasks()).length,
    go: (view) => goView?.(view),
    openDrawer: (mode) => drawer?.open(mode),
    pressDrawer: (mode, current) => drawer?.press(mode, current),
    onChange: () => viewSwitch?.update(),
    closeDrawer: () => drawer?.close(),
    closeRight: () => details?.close(),
    rightOpen: () => Boolean(details?.isOpen()),
    openCalendar: (again) => openCalendar(again),
    openProject: () => openProject(), openMine, openNotices, openToday, notices: () => feed.noticesUnseen?.() ?? 0,
    // A long press on «Задачи»: the column of boxes; a pick puts that list in front (boxmenu.js).
    boxMenu: (anchor) => openBoxMenu(anchor, { items: boxMenuItems(boxShortcuts(feed.tasks().filter(feed.taskMatches()), { now: new Date(), projects: feed.projects(), people: feed.people() }), viewStore.get().box),
      onPick: async (item) => { viewStore.replace(item.view); await goView?.('tasks'); } }),
  });
  const titleUpdate = viewSwitch.update;
  // The top bar names the section and the panel in front (owner, 2026-12-30: «заголовка текущего раздела … не хватает») and
  // carries 🔍; an open chat has its own head instead (CSS, body.in-chat). A section changed under an open search closes it.
  viewSwitch.update = () => { foundDates.draw(); nav.update(); drawTaskTabs(); composer.refreshContext(); titleUpdate(nav.section()); search?.follow();
    document.body.classList.toggle('chat-section', ['home', 'conversations'].includes(feed.mode())); };
  const navWatch = new MutationObserver(() => viewSwitch.update());
  for (const node of [$('#drawer'), $('#details')]) navWatch.observe(node, { attributes: true, attributeFilter: ['hidden', 'class'] });
  navWatch.observe($('#drawer .drawer-body'), { subtree: true, attributes: true, attributeFilter: ['hidden'] }); // the panel's section changed: its tabs follow
  viewSwitch.update();
  // The quick add of a task (taskadd.js): in a task list it starts from that list.
  const taskAdd = taskAddRef = setupTaskAdd({ view: () => (feed.mode() === 'tasks' ? viewStore.get() : null), project: () => (feed.mode() === 'tasks' ? feed.project() : null), notify,
    contexts: () => feed.contexts(), projects: () => feed.projects().filter((project) => project.status === 'active' || project.status === 'paused'), tags: () => feed.knownTags(),
    save: (fields) => composer.queue(makeTaskChange(crypto.randomUUID(), fields)) });
  // «+» in every section (plusmenu.js, owner 2026-12-02): a task, a project, a contact, a conversation (plussheets.js).
  // The panels of a phone give the screen to what was made.
  const clearPanels = async () => {
    if (isWide()) return;
    if (drawer?.isOpen()) { const wait = settled(); drawer.close(); await wait; }
    if (details?.isOpen()) { const wait = settled(); details.close(); await wait; }
  };
  contactReach = {
    openConversation: async (key) => { await clearPanels(); await goView?.('conversations', key); },
    // A chat begun with a number: it is the recipient of the next message typed on the queue.
    writeTo: async (chat) => {
      await clearPanels();
      if (feed.mode() !== 'home') { const wait = settled(); await goView?.('home'); await wait; }
      composer.choose(chat);
      composer.focus();
      notify(`Напишите сообщение — уйдёт: ${chat.title} · ${accountTitle(chat.account) || 'SMS'}`);
    },
  };
  const sheets = setupPlusSheets({ conversations: () => feed.conversations(), people: () => feed.people(), notify,
    createProject: (id, change) => composer.queue(makeProjectChange(id, change)),
    openProject: async (id) => { await clearPanels(); viewStore.replace({ when: 'all', whose: 'all', where: { project: id } }); await goView?.('tasks'); },
    googleAccounts: () => system.call('/api/google/contacts'), profileLabels: config.contact_profile,
    createPerson: (id, change) => composer.queue(makePersonChange(id, change)),
    openPerson: (id) => details.openPerson(id),
    ...contactReach });
  // «Задача» and «Заметка» take the typed words along (CONCEPT.md §2.13); the input empties once they are saved.
  const openNote = createNoteOpener({ feed, composer, notify, goTo: () => goView?.('notes') });
  const noteFromInput = () => {
    const text = composer.draftText();
    openNote({ seed: inputSeed({ text, tags: composer.draftTags(), openTask: composer.topic()?.task ?? null,
      conversation: feed.mode() === 'conversations' ? feed.conversationKey() : null }), onSaved: () => composer.taken(text) });
  };
  const taskFromInput = () => { const text = composer.draftText(); taskAdd.open({ text, onSaved: () => composer.taken(text) }); };
  const creation = setupPlusMenu({ run: (id) => ({ 'write-step': () => composer.writeAs('step'), 'write-note': () => composer.writeAs('note'), 'write-work': () => composer.writeAs('work'), attach: () => composer.openAttach(), ai: () => $('#magic-button').click(), schedule: () => composer.schedule(), recipients: () => composer.chooseRecipients(), task: taskFromInput, note: noteFromInput, ...sheets })[id](),
    // Words over an open task: the three first (owner, 2026-12-24) — a subtask, a comment, work done.
    extra: () => [...(composer.writableTask() ? writeActions(composer.writableTask()).map((action) => ({ id: `write-${action.id}`, title: action.label, icon: action.icon, first: true })) : []), ...(document.body.classList.contains('task-input') ? [{ id: 'attach', title: 'Фото или файл', icon: 'clip', first: true }] : []), ...(composer.canSchedule() ? [{ id: 'schedule', title: 'Отложенная отправка', icon: 'clock' }] : []), ...(composer.hasRecipients() ? [{ id: 'recipients', title: 'Кому отправить', icon: 'person' }] : [])] });
  composer.creationMenu(() => creation.open());
  // In the tasks the input is «+», the words, the microphone or «Отправить» (owner, 2026-12-24): files and the AI are behind «+».
  const attachPress = $('#attach-button').onclick;
  $('#attach-button').onclick = () => (document.body.classList.contains('task-input') && $('#attach-menu').hidden ? creation.open() : attachPress());
  setupExpandedEditor({ writeHost: document.querySelector('.write-host'), input: $('#message'), action: $('#action-button'), aiButton: $('#magic-button'), attachButton: $('#attach-button'), rich: composer.rich(), config: config.composer });
  $('#note-new').onclick = () => { composer.closePanels(); noteFromInput(); };
  setupQuestions({ getView: (id) => feed.view(id), getTask: (id) => feed.task(id), queue: composer.queue, notify });
  setupPanels(feed, composer, config, openNote);
  // ✨ in the tags row (magicwire.js).
  setupMagicWire({ button: $('#magic-button'), feed, composer, config: config.composer, quick, details: () => details, chatView: () => chatView, notify });
  // Screen swipes (edges 12 %): the left panel from the left, the right one from the right, in the chats too (owner,
  // 2026-12-30); one tab: no views to swipe between since the view switch is gone.
  setupSwipeZones({ isWide, notify, drawer, details,
    tabs: { index: () => 0, count: () => 1, go: async () => {} },
    openRight: () => details.reopen() }); // what belongs to the centre, or the card open there
  window.addEventListener('queue-change', () => feed.render().catch((error) => notify(error.message)));
  let pendingContacts;
  const refreshContacts = () => {
    pendingContacts ??= composer.loadRecipients().then(() => feed.render({ quiet: true })).finally(() => { pendingContacts = null; });
    return pendingContacts;
  };
  // One-time codes from SMS — the owner's Stream only (src/phonecodes.ts).
  const smsCodes = !config.app && has('system') ? setupSmsCodes({ getToken: () => getSetting('ownerToken') }) : null;
  const live = startFeedUpdates({ feed, notify, codes: () => void smsCodes?.refresh(), shared: () => void refreshShared().then((changed) => { if (changed) return feed.render({ quiet: true }); }), getToken: () => getSetting('ownerToken'),
    updated: (event) => {
      composer.refreshTags();
      const tg = event?.payload?.data?.telegram;
      if (tg?.chat_type === 'private' && !composer.knownRecipients().some((c) => c.key === tg.account + '|' + tg.chat_id)) void refreshContacts();
    }, interval: config.feed_refresh_ms });
  await setupSettings(config, feed, () => live.reconnect(), { notify, drawer: () => drawer, system: () => system, updateFilter, openFeed: () => openFeed(),
    refreshNow: () => refreshNow({ synchronize, live, feed, notify, token: () => getSetting('ownerToken') }) });
  await registerWorker(feed, composer, notify);
  // The mailboxes, for «Написать письмо» on a contact (mailbox.js, emailtargets.js).
  if (has('email')) void loadMailboxes(async (path) => { const response = await fetch(path, { headers: { Authorization: `Bearer ${await getSetting('ownerToken')}` } }); if (!response.ok) throw new Error('почта'); return response.json(); }).then(() => chatView?.sync());
  startSync(config, notify);
  setupPush({ box: $('#push-box'), dialog: $('#settings'), notify });
  void renewPush();
  void tellZone();
  window.addEventListener('open-task', (event) => void refreshShared().then(() => feed.render()).then(() => { if (feed.task(event.detail)) details.openTask(event.detail); }));
  // A pressed notice of a new message (src/push/chatnotices.ts): its chat.
  window.addEventListener('open-chat', (event) => void goView?.('conversations', event.detail));
  await refreshShared();
  await feed.refresh();
  startActiveOrders((id) => details.openTask(id), notify);
  composer.refreshTags(); // frequent tags are known once the feed is loaded
  void refreshContacts();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine) void refreshContacts(); });
  // The pulse counts time (waiting hours, minutes in work, midnight): redraw it each minute while it is on screen.
  setInterval(() => {
    if (document.hidden) return;
    if (['home', 'now', 'notes'].includes(feed.mode())) feed.render();
    else viewSwitch?.update(); // a note's reminder may have fired: the badge of «Чат»
  }, 60_000);

  // What the address asks for: Google's answer, the icon's shortcuts, a pressed notification (launch.js).
  await handleLaunch({ feed, composer, details, taskAdd, go: (...args) => goView?.(...args), notify });
  navigator.storage?.persist?.().catch(() => {});
}

main().catch((error) => notify(`Не удалось открыть ${appTitle()}. ${error.message}`));
