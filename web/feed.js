// The centre of the screen (CONCEPT.md §5): the conversation queue (home, queuehome.js), one conversation (its task
// plaques on top, its messages in a row), the dashboard («Сейчас», dashboard.js, from «Задачи» in the left panel),
// «Заметки» (notesview.js),
// Задачи (a task list by the panel's filter) and Лента (all messages in a row: bursts, chains, day pills); filters,
// paging and live updates. A redraw keeps the row the reader looks at where it was; back from a conversation the
// queue shows the tile it was opened from.
import { dueReminders, isNote, showNotes } from './notes.js';
import { createNotesList } from './notesview.js';
import { listEntries, cachedJournal, cacheEvents } from './db.js';
import { createModelCache } from './feedmodel.js';
import { sharedNow } from './sharedstore.js';
import { createMediaLoader, createPager } from './feedpage.js';
import { createBubble, bubbleSignature } from './bubble.js';
import { commentLine } from './taskchat.js';
import { bursts, chains, sourceKey } from './projection.js';
import { isOpen, taskMembers } from './taskfold.js';
import { GROUPINGS } from './tasklist.js';
import { SORTS } from './grouping.js';
import { taskViewNodes } from './taskview.js';
import { has } from './features.js';
import { listView, listIdOf } from './listviews.js';
import { aiDecisionsList } from './archivesheet.js';
import { pulseBlocks, pulseCount, PULSE_DEFAULTS } from './pulse.js';
import { dashboardNodes } from './dashboard.js';
import { personOf } from './contacts.js';
import { partyConversation } from './cardtalk.js';
import { boxRow } from './boxrow.js';
import { isWide } from './layout.js';
import { boxShortcuts } from './viewpanel.js';
import { createQueueHome } from './queuehome.js';
import { viewStore } from './viewstore.js';
import { holdRender } from './holdrender.js';
import { dayKey, dayLabel } from './days.js';
import { conversations } from './conversations.js';
import { seriesHeads } from './chathead.js';
import { telegramPeople } from './contactlinks.js';
import { personThreads } from './personthreads.js';
import { waitingCount } from './queue.js';
import { convFilter } from './convfilter.js';
import { reviewDue } from './dayreview.js';
import { morningDue, weekDue } from './reviews.js';
import { rowOnScreen, putBack } from './scrollpin.js';
import { grow, shrink, reduced, play } from './motion.js';
import { syncProjectSettings } from './projectsettings.js';
import { noticeItems, noticeNodes, unseenCount, NOTICES_VIEW } from './notices.js';
import { userOf } from './given.js';
import { isProjectApp, isMineView } from './projectapp.js';

const NEAR_BOTTOM = 120;
const NEAR_TOP = 160;
const MODES = ['home', 'now', 'conversations', 'tasks', 'notes', 'feed', 'notices']; // home — the queue (queuehome.js), now — the dashboard; notices — the project app's (notices.js)
const OLD_MODES = { cases: 'conversations', messages: 'feed' }; // views saved by earlier versions
const DEFAULT_CONVERSATIONS = { queue: { since: '2026-11-13T00:00:00Z', snooze: { minutes: [15, 60, 180], noon: { hour: 12, until_hour: 11 }, evening: { hour: 18, until_hour: 17 },
  tomorrow_day: { hour: 13, from_hour: 17 }, morning: { hour: 9 } } } };

export function setupFeed({ notify, onQueue, limits, recipients = () => [], onRender = () => {}, onOpenTask = () => {}, onOpenConversation = () => {}, taskCard = () => null, quick = null, convQuick = null, onReports = null, onMoreLists = () => {}, projectActions = null, goalActions = null, filterActions = null, noteActions = null, onOpenNotes = () => {}, onEdit = null, onReview = null, onMorning = null, onWeek = null, calendar = () => null, calendarScreen = () => null, onViewChange = null, onAddTask = null, onClosed = null }) {
  const scroller = document.querySelector('#messages');
  const list = document.querySelector('#feed-list');
  const historyState = document.querySelector('#history-state');
  const nodes = new Map(); // event id -> { node, signature }
  const modelCache = createModelCache(); // what the journal says, between redraws (feedmodel.js)
  let convCache = {}; // the conversations of a model and a minute
  let rendered = false;
  let showArchive = false;
  let views = new Map(); // message id -> current view, for the action panel
  let viewList = []; // all current views, a new array per render (tag statistics key on it)
  let visibleList = [];
  let tagFilter = new Set(); // messages carrying every selected tag (drawer.js)
  let sourceFilter = null; // 'me' | 'telegram:by' | 'phone' | 'system'… (drawer.js)
  let currentKeys = new Set();
  let currentViews = new Set();
  let noteMode = 'all'; // «Заметки N» of the open conversation: all · only · none (notes.js)
  let conversationKey = null; // the open conversation (Чат) or the contact filter (Задачи, Лента) — chatview.js
  let taskHead = null; // the name, count and menu of the open list of Задачи, for the top bar (viewswitch.js)
  let current = null; // that conversation as of the last render
  let convList = []; // all conversations, each with its place in the queue (queue.js)
  let proposalList = new Map(); // the AI's waiting proposals by message (proposals.js)
  let asked = new Map(); // the AI's waiting questions (v21 `ask`) by message (questions.js)
  let rechecks = new Map(); // «✨ Сверить с перепиской» proposals waiting, by record (recheck.js)
  let convKeys = new Map(); // message id -> conversation key (conversations.js)
  let taskList = []; // all tasks (CONCEPT.md §2.8), for the right panel
  let projectList = []; // all projects (CONCEPT.md §2.11)
  let peopleList = []; let counterpartyList = []; // the directory (contacts.js)
  let goalsAll = []; // goals above projects (goals.js)
  let reviewsAll = new Map(); // the evening reviews by day (dayreview.js)
  let partsAll = new Map(); // every review by part|day (reviews.js): the morning planning and the weekly review
  let filtersAll = []; // the owner's own filters (userfilters.js)
  let kindsAll = []; // the kinds of tasks (kinds.js)
  let workTypesAll = []; // the types of work lines (works.js)
  let contextsAll = []; // contexts: the defaults of registry/contexts.json and the owner's own (contexts.js)
  // The project open in Задачи: the view's project when it shows all open tasks (viewstate.js, viewpanel.js).
  const currentGoal = () => { const view = viewStore.get(); return (mode === 'tasks' && view.when === 'all' && !view.box && !view.where?.project && goalsAll.find((item) => item.id === view.where?.goal)) || null; };
  const currentProject = () => { const view = viewStore.get(); return (mode === 'tasks' && view.when === 'all' && projectList.find((item) => item.id === view.where?.project)) || null; };
  const openSections = new Set(); // Задачи: folded sections («Дальше») the owner unfolded
  let showDone = false; // Лента: messages of finished tasks shown (drawer.js)
  let mode = 'home';
  // «Уведомления» of the project app (notices.js): the items, how many are new, and the mark as it was when the section opened (what stands out).
  let noticeList = []; let noticesUnseen = 0; let noticesSeenAtOpen = null;
  const noticesSeen = () => listViewsAll.get(NOTICES_VIEW)?.seen ?? null;
  const taskFilters = limits.filters?.length ? limits.filters : [{ id: 'all', title: 'Все', all: [] }]; // saved filters (registry/filters.json)
  let taskFilterId = (() => { try { return localStorage.getItem('stream.taskFilter.v3'); } catch { return null; } })();
  const taskFilter = () => taskFilters.find((item) => item.id === taskFilterId) ?? taskFilters[0]; // the first one is the default
  let groupNodes = new Map(); // 'done' -> rows under that header, for smooth folding
  // Each list's view, grouping and order (listviews.js): `view_change` in the journal; a list without an id of its own
  // (a person, a counterparty, tags) keeps the choice for this session.
  let listViewsAll = new Map();
  const sessionViews = new Map();
  // Who does a task, for the circle of its row: the contact's name, else their chat's.
  const doerName = (party) => personOf(party, peopleList)?.name ?? partyConversation(party, convList)?.title ?? null;
  const shownList = () => {
    const id = listIdOf(viewStore.get());
    return listView(id ? listViewsAll : sessionViews, id ?? 'session', { groups: Object.keys(GROUPINGS), orders: Object.keys(SORTS), projectApp: isProjectApp(limits), calendar: has('calendar') });
  };
  const setListView = async (fields) => {
    const id = listIdOf(viewStore.get());
    if (id && onViewChange) await onViewChange(id, fields);
    else sessionViews.set('session', { ...sessionViews.get('session'), ...fields });
    return render({ top: true, quiet: true });
  };
  const setSort = (next) => setListView({ order: Object.hasOwn(SORTS, next) && next !== 'manual' ? next : null });
  const setGrouping = (next) => setListView({ group: Object.hasOwn(GROUPINGS, next) && next !== 'due' ? next : null });
  // The tags the list is filtered by («···» → «Метка»); a list change drops those it does not use (taskview.js).
  const taskTags = new Set();
  const toggleTaskTag = (tag) => { if (taskTags.has(tag)) taskTags.delete(tag); else taskTags.add(tag); return render({ top: true, quiet: true }); };
  const clearTaskTags = () => { taskTags.clear(); return render({ top: true, quiet: true }); };
  // Lists and the dashboard read from the top (the most important on top); a conversation and the Лента read from the
  // bottom, like a chat.
  const readsDown = () => ['tasks', 'notes', 'home', 'now', 'notices'].includes(mode) || (mode === 'conversations' && !conversationKey);
  const atQueue = () => mode === 'home' || (mode === 'conversations' && !conversationKey);
  let queuePin = null; // the queue's row on screen when a conversation or another view took the screen
  // The queue settings (registry/conversations.json); a cached registry of an older version has none.
  const queueConfig = () => (limits.conversations?.queue ? limits.conversations : DEFAULT_CONVERSATIONS);
  const load = createMediaLoader();
  const { refresh, loadOlder, hasOlder, needsRefresh } = createPager({ scroller, historyState, notify, limits,
    render: (...args) => draw(...args), fillSince: () => queueConfig().queue.since, onState: (sync) => onQueue({ sync }) });

  const pinRow = (node) => rowOnScreen(scroller, list, node);
  const home = createQueueHome({ scroller, list, render: (options) => draw(options), active: atQueue, hasOlder, loadOlder, convQuick, limits,
    open: (key) => onOpenConversation(key), openReminders: () => { notesList.show('fired'); onOpenNotes(); } });
  const notesList = createNotesList({ redraw: () => render({ quiet: true }), actions: noteActions, queueConfig: () => queueConfig(),
    colors: limits.notebook?.colors, hasOlder, loadOlder });

  // `keep` — { key, top }: the header that was tapped stays where it was; `quiet` — no animation of new rows;
  // `top` — a list goes to the top (true) or to a remembered position (a number); `pin` — rowOnScreen(): that row stays
  // where it was.
  // Google Calendar events for «Сегодня», «Завтра», «Запланировано» (boxevents.js); read at most once a minute.
  const boxCalendar = () => {
    const cal = ['today', 'tomorrow', 'scheduled'].includes(viewStore.get()?.box) ? calendar() : null;
    if (!cal) return null;
    void cal.load();
    return { events: cal.busy(), titles: cal.titles(), canWrite: cal.canWrite, edit: cal.edit };
  };

  async function render({ bottom = false, keep = null, quiet = false, top = false, pin = null } = {}) {
    if (mode !== 'tasks') document.body.classList.remove('wide-board');
    const queued = await listEntries();
    // What the journal says (feedmodel.js): rebuilt only when the journal, the outbox or the config changed.
    const journal = await cachedJournal();
    const model = modelCache.get(journal.events, journal.generation, queued, limits, await sharedNow());
    const { pending, projected, tasksById, aiOff, allChains } = model;
    taskList = model.tasks; projectList = model.projects; counterpartyList = model.counterparties;
    // The project app: a project no longer open (taken out of it, «Поручено мне» empty) gives way to the first one there is.
    if (model.projectApp && mode === 'tasks') {
      const shownView = viewStore.get();
      if (shownView.where?.project && projectList.length && !projectList.some((item) => item.id === shownView.where.project)) viewStore.replace({ ...shownView, where: { project: projectList[0].id } });
    }
    contextsAll = model.contexts; workTypesAll = model.workTypes; kindsAll = model.kinds; goalsAll = model.goals; reviewsAll = model.reviews; partsAll = model.parts; filtersAll = model.filters; listViewsAll = model.listViews;
    proposalList = model.proposals; asked = model.asked; rechecks = model.rechecks; views = model.views; viewList = projected; convKeys = model.convKeys;
    const proposals = model.proposals;
    const now = new Date();
    if (model.projectApp) {
      noticeList = noticeItems(taskList, projected.filter((view) => view.event.payload?.data?.comment).map((view) => view.event),
        { nameOf: (author) => (author.startsWith('contact:user:') ? userOf(author.slice('contact:user:'.length)) : 'Система') });
      noticesUnseen = unseenCount(noticeList, noticesSeen());
    }
    const live = projected.filter((view) => !view.deleted);
    const inArchivedTopic = (view) => allChains.get(view.id)?.archived;
    const kept = live.filter((view) => showArchive || (!view.archived && !inArchivedTopic(view)));
    const tagged = (view) => [...tagFilter].every((tag) => view.tags.includes(tag));
    const inSource = (view) => !sourceFilter || sourceKey(view.event) === sourceFilter;
    // Deleted messages stay in the queue's input: a read mark on one still covers what came before it (queue.js).
    const forQueue = projected.filter((view) => showArchive || (!view.archived && !inArchivedTopic(view)));
    // My comments in a person's tasks stand in their conversation too (conversations.js mineInTasks).
    const inConversation = (view) => !conversationKey || currentKeys.has(convKeys.get(view.id)) || currentViews.has(view.id);
    // Лента: context-only messages and all-finished tasks show with «Завершённые».
    const finished = (view) => view.taskIds.length ? view.taskIds.every((id) => !isOpen(tasksById.get(id) ?? { status: 'todo' })) : view.conversationOnly;
    // The queue moves with the clock (snoozes, quiet days): rebuilt once a minute, or when the journal, the queue
    // settings (settings.js replaces them) or the archive switch changed; a tap in between reuses it.
    const convStamp = [Math.floor(now.getTime() / 60_000), showArchive];
    const known = recipients();
    if (convCache.known !== known || convCache.model !== model || convCache.config !== queueConfig() || convCache.stamp?.join() !== convStamp.join()) {
      convCache = { model, config: queueConfig(), stamp: convStamp, list: conversations(forQueue, taskList, { now, config: { ...queueConfig(), ai_off: aiOff }, keys: convKeys, questions: asked, proposals }) };
      convCache.known = known;
      peopleList = telegramPeople(model.people, known);
      convCache.threads = personThreads(convCache.list, peopleList);
    }
    convList = convCache.list;
    current = conversationKey ? convCache.threads.byKey.get(conversationKey) ?? null : null;
    currentKeys = new Set(current?.parts?.map((part) => part.key) ?? [conversationKey]);
    currentViews = new Set((current?.views ?? []).map((view) => view.id));
    const inside = mode === 'conversations' && Boolean(conversationKey);
    const visible = inside ? showNotes(kept.filter(inConversation), noteMode)
      : kept.filter((view) => tagged(view) && inSource(view) && inConversation(view) && (showDone || !finished(view)));
    visibleList = visible;
    onQueue({ total: queued.length, failed: queued.filter((entry) => entry.error).length });

    const nearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR_BOTTOM;
    const children = [];
    const newcomers = [];
    groupNodes = new Map();
    const chainOf = chains(visible, isNote);
    const nextOf = new Map();
    for (const view of visible) if (view.continues && !nextOf.has(view.continues)) nextOf.set(view.continues, view.id);
    // The topic line goes once per bubble: on its first part.
    const node = (view, first = true) => {
      const queuedEntry = pending.get(view.id);
      const chain = first ? chainOf.get(view.id) : undefined;
      const next = nextOf.get(view.id); // the message that continues this one, for "unlink" under it
      const faded = Boolean(view.archived || inArchivedTopic(view));
      const notebook = mode === 'notes';
      // In a conversation, a comment says which task it is of (project app stage 3); a tap opens the task.
      const taskOfComment = inside && tasksById.get(view.event.payload?.data?.comment?.task);
      const taskLine = taskOfComment ? { ...commentLine(taskOfComment, projectList, view.id), open: () => onOpenTask(taskOfComment.id) } : null;
      const signature = bubbleSignature(view, queuedEntry, chain) + (next ?? '') + faded + notebook + (taskLine ? taskLine.text + taskLine.rows : '');
      let cached = nodes.get(view.id);
      if (!cached && rendered) newcomers.push(view.id);
      if (!cached || cached.signature !== signature) {
        cached = { signature, node: createBubble(view, queuedEntry, { load: (reference) => load(reference, queuedEntry), notify, jump, chain, limits, next, faded, notebook, taskLine }) };
        nodes.set(view.id, cached);
      }
      return cached.node;
    };
    let lastDay;
    let lastTs = 0;
    const pill = (date) => {
      if (dayKey(date) === lastDay) return;
      lastDay = dayKey(date);
      const node = document.createElement('div');
      node.className = 'date-pill';
      node.textContent = dayLabel(date);
      children.push(node);
    };
    // A message and its continuations share one bubble; each keeps its own actions and history.
    // Messages close in time only stand closer together (time alone is not a connection).
    function renderGroup(group) {
      pill(new Date(group[0].event.ts));
      const close = Date.parse(group[0].event.ts) - lastTs <= limits.burst_gap_min * 60000;
      lastTs = Date.parse(group.at(-1).event.ts);
      let item;
      if (group.length === 1) item = node(group[0]);
      else {
        item = document.createElement('div');
        item.className = 'burst';
        item.append(...group.map((view, index) => node(view, index === 0)));
      }
      item.classList.toggle('close', close && children.at(-1)?.className !== 'date-pill');
      children.push(item);
    }
    const empty = (text) => { const box = document.createElement('div'); box.className = 'empty'; box.textContent = text; children.push(box); };
    const filtered = Boolean((mode === 'feed' && sourceFilter) || tagFilter.size || conversationKey);
    // The open project's settings follow it; another list or mode closes them (projectsettings.js).
    syncProjectSettings(mode === 'tasks' ? currentProject() : null, projectActions);
    if (atQueue()) {
      // The conversations of the group chosen in the left panel, the newest on top (queuehome.js, convfilter.js).
      children.push(...home.nodes({ conversations: convCache.threads.list, filter: convFilter.get(), tags: [...tagFilter], counterparties: counterpartyList, questions: asked,
        reminders: dueReminders(projected, { tags: [...tagFilter], now }), now,
        review: dueReviews(now) }));
    } else if (mode === 'now') {
      // The dashboard: in work on top, paused and next under it (dashboard.js).
      const viewsOf = (task) => task.messages.map((id) => views.get(id)).filter(Boolean);
      children.push(...dashboardNodes({ tasks: taskList, projects: projectList, viewsOf, now, quick, config: limits.pulse ?? PULSE_DEFAULTS, onOpen: onOpenTask, nameOf: doerName }));
    } else if (mode === 'notices') {
      // What others did in my tasks, the newest first; opening the section marks them seen (notices.js).
      children.push(...noticeNodes(noticeList, { seen: noticesSeenAtOpen, now, onOpen: onOpenTask }));
      const newest = noticeList[0]?.ts;
      if (newest && newest > (noticesSeen() ?? '') && onViewChange) void onViewChange(NOTICES_VIEW, { seen: newest });
    } else if (mode === 'notes') {
      // Every note with what it is linked to and its reminder (notesview.js, CONCEPT.md §2.13).
      children.push(...notesList.nodes({ views: projected, now, node,
        context: { keys: convKeys, tasksById, conversations: convList, people: peopleList, counterparties: counterpartyList } }));
    } else if (mode === 'tasks') {
      // A saved list, or one project by its sections (taskview.js, CONCEPT.md §5, §2.11).
      const viewsOf = (task) => task.messages.map((id) => views.get(id)).filter(Boolean);
      taskHead = null;
      // The calendar instead of the list of Сегодня / Завтра / Запланировано when its mode is on (calwire.js).
      const screen = calendarScreen();
      const shown = shownList();
      // The board and the matrix take the right column too until a task opens there (wide.css).
      // In the project app the plan of one's own days has no place: the project takes the right column too (projectapp.js).
      document.body.classList.toggle('wide-board', (['board', 'matrix'].includes(shown.view) && (shown.view !== 'board' || Boolean(currentProject()))) || isProjectApp(limits));
      const calendarNode = shown.view === 'calendar' ? screen?.nodeFor(viewStore.get(), taskList) ?? null : null;
      // Its head is read live (listHead): a swipe moves the calendar without redrawing the feed.
      if (calendarNode) { children.push(calendarNode); taskHead = { live: () => screen.head() }; }
      else children.push(...taskViewNodes({ listView: shown, title: isProjectApp(limits) && isMineView(viewStore.get()) ? 'Мои задачи' : null,
        // The tasks app with «Сегодня и Фокус»: the role switch over a box (roleswitch.js), the boxes in a row on a phone.
        onRole: isProjectApp(limits) && has('focus') ? (next) => { viewStore.replace(next); void render({ top: true }); } : null,
        boxRow: isWide() || (isProjectApp(limits) && !(has('focus') && viewStore.get().box)) ? null : boxRow(boxShortcuts(taskList.filter(taskMatches()), { now, projects: projectList, people: peopleList }), viewStore.get().box,
          { onPick: (box) => { viewStore.replace(box.view); void render({ top: true }); }, onProjects: onMoreLists, onReports }), onView: (view, columns) => setListView(columns ? { view, columns } : { view }), onBoardView: (fields) => setListView(fields), current: () => taskList.find((task) => task.status === 'doing' && task.roles?.executors?.includes('me')) ?? null,
        onClosed: (task) => onClosed?.(task), redraw: () => render({ quiet: true }), onAddTask, calendarAction: shown.views.includes('calendar') ? screen?.listAction(viewStore.get().box) ?? null : null, onHead: (head) => { taskHead = head; }, tasks: taskList, viewsOf, now, filters: taskFilters, filter: taskFilter(), matches: taskMatches(), grouping: shown.group ?? 'due', onGroup: setGrouping, sort: shown.order ?? 'manual', onSort: setSort, userFilters: filtersAll, filterActions, taskTags, onTaskTag: toggleTaskTag, onClearTaskTags: clearTaskTags,
        onPick: (id) => setTaskFilter(id), onBox: (box) => { viewStore.replace({ when: 'all', whose: 'all', where: {}, box }); void render({ top: true }); }, onInbox: () => { viewStore.replace({ when: 'all', whose: 'all', where: {}, box: 'inbox' }); void render({ top: true }); }, onMore: onMoreLists, onOpen: onOpenTask, quick, showDone, notify,
        isOpenSection: (key) => openSections.has(key), toggle: (key, open) => toggleGroup(key, open, () => { if (open) openSections.delete(key); else openSections.add(key); }),
        flip: (key, hiding) => toggleGroup(key, hiding, () => { if (openSections.has(key)) openSections.delete(key); else openSections.add(key); }),
        calendar: boxCalendar(), onReview, onMorning, onWeek, keepRows: (key, rows) => groupNodes.set(key, rows), project: currentProject(), projects: projectList, projectActions, goal: currentGoal(), goals: goalsAll, goalActions, onEdit,
        view: viewStore.get(), nameOf: doerName, people: peopleList, counterparties: counterpartyList, contexts: contextsAll, onResetView: () => viewStore.reset(),
        pulseConfig: limits.pulse, onOpenProject: (id) => setProject(id),
        aiWaiting: convQuick?.acts ? { decisions: aiDecisionsList(asked, proposalList, tasksById), acts: convQuick.acts, keyOf: (id) => convKeys.get(id), open: (key) => onOpenConversation(key), tasksById: tasksById } : null }));
    } else {
      // One conversation and the Лента: the messages in a row, nothing folded by task (owner, 2026-11-24).
      for (const group of bursts(visible, isNote)) renderGroup(group);
      // «Задача выполнена?» — after the conversation's messages (CONCEPT.md §2.9).
      if (inside && current) for (const task of current.tasks) { const card = taskCard(task); if (card) children.push(card); }
      if (!visible.length) empty(inside ? (noteMode === 'only' ? 'В этом чате нет заметок.' : 'В этом чате нет сообщений.') : filtered ? 'Под фильтр ничего не подходит.'
        : showArchive || !projected.length ? 'Здесь появятся ваши записи. Напишите, наговорите голосом или приложите фото.'
        : 'Все сообщения в архиве. Показать их: ⋮ → «Показывать архив».');
      // The channel line «Telegram PL · Анна» once per series, not on every bubble (chathead.js, review 2026-12-01).
      const series = [];
      let pillBefore = false;
      for (const child of children) {
        if (child.classList?.contains('date-pill')) { pillBefore = true; continue; }
        for (const bubble of child.classList?.contains('bubble') ? [child] : [...(child.querySelectorAll?.('.bubble') ?? [])]) {
          series.push({ bubble, channel: bubble.querySelector('.tg-head')?.dataset.channel ?? null, author: bubble.classList.contains('incoming') ? 'in' : 'out', break: pillBefore });
          pillBefore = false;
        }
      }
      const heads = seriesHeads(series, { inConversation: inside });
      series.forEach((item, index) => item.bubble.classList.toggle('series', !heads[index]));
    }
    const chipsLeft = list.querySelector('.task-lists')?.scrollLeft ?? 0; // live redraws keep the chips where they were
    // Off the bottom, a redraw (a live message, older history, the archive) keeps the row on screen where it was.
    const held = rendered && !pin && (readsDown() ? atQueue() && top === false && scroller.scrollTop > NEAR_BOTTOM : !nearBottom) ? pinRow() : null;
    list.replaceChildren(...children);
    notesList.layout(list);
    const chipsRow = list.querySelector('.task-lists');
    if (chipsRow) chipsRow.scrollLeft = chipsLeft;
    list.classList.toggle('reads-down', readsDown()); // a list starts at the top, a chat at the bottom
    const anchor = keep && list.querySelector(`[data-group="${CSS.escape(keep.key)}"]`);
    if (anchor) scroller.scrollTop += anchor.getBoundingClientRect().top - keep.top;
    else if (pin && putBack(scroller, list, pin)) { /* the row stays where it was */ }
    else if (readsDown()) { if (top !== false) scroller.scrollTop = typeof top === 'number' ? top : 0; else if (held) putBack(scroller, list, held); }
    else if (bottom || nearBottom || !rendered) {
      // A new message slides in and the feed glides to it; the first paint goes straight to the bottom.
      const fresh = !quiet && newcomers.length && newcomers.length <= 3;
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: fresh && !reduced() ? 'smooth' : 'auto' });
    } else if (held) putBack(scroller, list, held);
    if (!quiet && newcomers.length <= 3) {
      for (const id of newcomers) { const node = nodes.get(id)?.node; if (node?.isConnected) play(node, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }]); }
    }
    rendered = true;
    onRender();
  }

  // Shows or hides the rows under a header smoothly; the header stays in place.
  function toggleGroup(key, hiding, change) {
    const header = list.querySelector(`[data-group="${CSS.escape(key)}"]`);
    const keep = header ? { key, top: header.getBoundingClientRect().top } : null;
    const apply = async () => { change(); await render({ keep, quiet: true }); if (!hiding) grow(groupNodes.get(key) ?? []); };
    if (hiding) shrink(groupNodes.get(key) ?? [], apply); else apply();
  }

  // Scrolls to a message (from a reply quote) and flashes it.
  function jump(id) {
    const node = nodes.get(id)?.node;
    if (!node?.isConnected) { notify('Исходное сообщение скрыто или ещё не загружено'); return; }
    node.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
  }

  let stick = true; // the reader is at the bottom: keep them there when photos finish loading
  scroller.addEventListener('scroll', () => {
    const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR_BOTTOM;
    stick = !readsDown() && atEnd;
    if (mode === 'now' || atQueue()) return; // the queue fills itself (feedpage.js), its archive grows by itself
    if (readsDown() ? atEnd : scroller.scrollTop < NEAR_TOP) loadOlder(); // a list reaches older history at its end
  }, { passive: true });
  list.addEventListener('load', () => { if (stick) scroller.scrollTop = scroller.scrollHeight; }, true);
  // The keyboard opening or closing resizes the feed: keep the last message glued to the composer.
  new ResizeObserver(() => { if (stick && !readsDown()) scroller.scrollTop = scroller.scrollHeight; }).observe(scroller);
  // A live event from any device: cache it like a fetched page and redraw.
  // Updates from outside wait while a project form or a list of choices in the centre is in use (holdrender.js).
  const draw = holdRender(list, render);
  async function receive(event) {
    await cacheEvents([event]);
    await draw();
  }

  // Opens a conversation (with null it closes, and Беседы give the screen back to the queue, on the tile it was
  // opened from); in Задачи and Лента it filters.
  async function openConversation(key) {
    const next = key || null;
    if (next === conversationKey) return;
    const entering = mode === 'conversations' && next && !conversationKey;
    // The system back may switch the view home before the conversation closes (app.js): leaving all the same.
    const leaving = (mode === 'conversations' || mode === 'home') && !next && conversationKey;
    if (leaving) mode = 'home';
    if (entering && atQueue()) queuePin = pinRow();
    conversationKey = next;
    noteMode = 'all';
    stick = Boolean(next) && mode !== 'tasks';
    const pin = leaving ? queuePin : null;
    await render({ bottom: true, top: true, quiet: true, pin });
    if (entering || leaving) play(list, [{ opacity: 0, transform: `translateX(${entering ? 24 : -24}px)` }, { opacity: 1, transform: 'none' }]);
  }

  function setShowArchive(value) { showArchive = value; return render(); }
  function setNoteMode(value) { noteMode = value; return render({ bottom: true, quiet: true }); }
  function setTagFilter(tags) { tagFilter = new Set(tags); return render({ bottom: true, top: true }); }
  function setShowDone(value) { showDone = value; return render(); }
  function setSourceFilter(key) { sourceFilter = key || null; return render({ bottom: true, top: true }); }
  // `draw: false` — the caller draws right after (a conversation opening from a queue tile): one redraw, not two.
  function setMode(next, { draw = true } = {}) {
    quick?.reset?.();
    const wanted = OLD_MODES[next] ?? next;
    if (atQueue()) queuePin = pinRow(); // the queue stays where it was read, and comes back there
    mode = MODES.includes(wanted) ? wanted : 'home';
    if (mode === 'notices') noticesSeenAtOpen = noticesSeen();
    document.body.classList.toggle('in-notices', mode === 'notices'); // the tasks app has no input there (panels.css)
    stick = !readsDown();
    const pin = atQueue() ? queuePin : null;
    if (!draw) return Promise.resolve();
    return render({ bottom: !readsDown(), top: true, quiet: true, pin });
  }
  // Contact and tag filters match a task through any of its messages.
  const taskMatches = () => byMessages; // the project, people and counterparty are the view's (viewstate.js)
  const byMessages = (task) => (!conversationKey && !tagFilter.size) || task.messages.some((id) => {
    const view = views.get(id);
    return view && !view.deleted && (!conversationKey || currentKeys.has(convKeys.get(id))) && [...tagFilter].every((tag) => view.tags.includes(tag));
  });
  // A project in Задачи (null — back to the lists).
  function setProject(id) { quick?.reset?.(); if (id) viewStore.replace({ when: 'all', whose: 'all', where: { project: id } }); else viewStore.reset(); return render({ top: true, quiet: true }); }
  viewStore.onChange(() => { quick?.reset?.(); void render({ top: true, quiet: true }); });
  function setTaskFilter(id) {
    quick?.reset?.();
    taskFilterId = id;
    try { localStorage.setItem('stream.taskFilter.v3', id); } catch { /* storage may be blocked */ }
    return render({ top: true });
  }
  // Messages of one task, oldest first, for its details (details.js).
  const taskViews = (taskId) => { const task = taskList.find((item) => item.id === taskId); return task ? taskMembers(task, viewList) : []; };

  // The view switch on «Беседы» counts tasks for today.
  const pulseTotal = () => pulseCount(pulseBlocks({ tasks: taskList, now: new Date(), config: limits.pulse ?? PULSE_DEFAULTS }));

  // The tiles of the reviews that are due now, on top of «Чат»: the morning planning, the evening review, the week's.
  function dueReviews(now) {
    const config = limits.tasks?.review ?? {};
    return [
      ...(onMorning && morningDue(partsAll, now, config) ? [{ title: 'План на день', snippet: 'Разобрать входящие, сверить «Сегодня» с календарём', onOpen: onMorning }] : []),
      ...(onReview && reviewDue(reviewsAll, now, config.evening_at) ? [{ onOpen: onReview }] : []),
      ...(onWeek && weekDue(partsAll, now, config) ? [{ title: 'Обзор недели', snippet: 'Проекты без шага, долгие ожидания, когда-нибудь, цели', onOpen: onWeek }] : []),
    ];
  }

  return { noticesUnseen: () => noticesUnseen, listViews: () => listViewsAll, setListView, listViewShown: () => shownList().view, review: (day) => reviewsAll.get(day) ?? null, partReview: (part, day) => partsAll.get(`${part}|${day}`) ?? null, listHead: () => (mode === 'tasks' ? (taskHead?.live ? taskHead.live() : taskHead) : mode === 'notes' ? notesList.head() : null), noteFilter: notesList.show, noteSelection: notesList.selection, keyOf: (id) => convKeys.get(id), pulseCount: pulseTotal, refresh, loadOlder, hasOlder, render: draw, receive, jump, setShowArchive, setTagFilter, tagFilter: () => [...tagFilter], setMode, mode: () => mode, taskViews, setTaskFilter, taskFilter, taskFilters: () => taskFilters, taskMatches,
    task: (id) => taskList.find((task) => task.id === id),
    needsRefresh, openConversation, noteMode: () => noteMode, setNoteMode, chatList: () => convCache.threads?.list ?? [], chatByKey: (key) => convCache.threads?.byKey.get(key) ?? null, conversation: () => current, queueConfig, conversationKey: () => conversationKey, conversations: () => convList,
    questions: () => asked, proposals: () => proposalList, rechecks: (taskId) => rechecks.get(taskId) ?? [], waitingCount: () => waitingCount(convCache.threads?.list ?? []) + (dueReminders(viewList) ? 1 : 0),
    setSourceFilter, sourceFilter: () => sourceFilter, tasks: () => taskList,
    projects: () => projectList, project: currentProject, setProject, people: () => peopleList, counterparties: () => counterpartyList, contexts: () => contextsAll, workTypes: () => workTypesAll, kinds: () => kindsAll, goals: () => goalsAll, filters: () => filtersAll, goal: currentGoal, knownTags: () => [...new Set(taskList.flatMap((task) => task.tags ?? []))].sort((a, b) => a.localeCompare(b, 'ru')),
    setShowDone, showDone: () => showDone,
    showArchive: () => showArchive, nextLinked: (id) => visibleList.find((view) => view.continues === id),
    view: (id) => views.get(id), views: () => viewList,
    chain: (id) => chains(visibleList).get(id),
    // A fresh bubble for another surface (details): same rendering and media loading, no feed bookkeeping.
    bubble: (view) => createBubble(view, undefined, { load: (reference) => load(reference), notify, jump, limits }),
    previous: (id) => visibleList[visibleList.findIndex((view) => view.id === id) - 1],
    latest: () => visibleList.at(-1),
    visible: () => visibleList, scrollToBottom: () => { scroller.scrollTop = scroller.scrollHeight; } };
}
