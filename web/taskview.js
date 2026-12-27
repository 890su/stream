// The «Задачи» centre (task view panel, 2026-11-19): what the left panel's view (viewstate.js) asks for — one project
// by its sections (the view's project with «Все открытые»), or a list by dates (or by tags / people). Its name, count and
// list menu go to the top bar (ctx.onHead, viewswitch.js). Returns the nodes; feed.js places them. The pulse became the dashboard (dashboard.js, 2026-11-21).
import { executorHome } from './projectapp.js';
import { has } from './features.js';
import { executorProject } from './executor.js';
import { unanswered } from './given.js';
import { taskRow, sectionHeader, groupsOf } from './tasklist.js';
import { projectWarn, projectSectionHead, projectSections } from './projectview.js';
import { projectBarHead } from './projecthead.js';
import { settingsOpenFor, toggleProjectSettings, openProjectSettings } from './projectsettings.js';
import { filterShown, filterOf, filterCount, toggleFilter } from './boardfilter.js';
import { boardLookOpen, toggleBoardLook } from './boardviewpanel.js';
import { localDay } from './boxes.js';
import { aiWaitingNodes } from './aiwaiting.js';
import { applyView, dueGroups, viewTitle, DEFAULT_VIEW } from './viewstate.js';
import { PARKED, boxGroups, boxChange, boxTitle, dayTitle } from './boxes.js';
import { originOf } from './toproject.js';
import { eventsByDay, eventRow } from './boxevents.js';
import { byOrder, reorder, groupDrop } from './taskorder.js';
import { openListMenu } from './listmenu.js';
import { goalHead } from './goalview.js';
import { roleChips } from './roleswitch.js';
import { goalPage } from './goals.js';
import { sortTasks, closedDays } from './grouping.js';
import { emptyBin } from './taskactions.js';
import { dayLoad, loadLine } from './dayload.js';
import { agendaDays, agendaNodes, periodGroups, dayPrefix } from './agendaview.js';
import { viewGroups, dropChange, QUADRANTS } from './horizons.js';
import { listSwitch } from './listswitch.js';
import { boardNodes } from './boardview.js';
import { boardColumns } from './boardcols.js';
import { element } from './dom.js';

// ctx: { tasks, viewsOf(task), now, matches (tags / a conversation), view, projects, people, counterparties, grouping,
//   onGroup, onResetView, onOpen, quick, isOpenSection(key), toggle(key, open), keepRows(key, rows), project,
//   projectActions, showDone, pulseConfig, onOpenProject(id), aiWaiting, onHead({ title, count?, onMenu? }) }
// `aiWaiting` — { decisions, acts, keyOf, open, tasksById }: «Ждут решения ИИ» above the «Неподтверждённые» list.
export function taskViewNodes(ctx) {
  const { viewsOf, now, quick } = ctx;
  const workspace = executorHome(ctx.projects ?? [], ctx.project?.id);
  if (!has('own') && workspace && (!ctx.project || ctx.project.virtual)) {
    ctx.onHead?.({ title: workspace.title, actions: [] });
    const picker = element('div', 'chips');
    for (const project of (ctx.projects ?? []).filter((item) => item.executor_mode || item.order_queue)) {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'chip suggest';
      choice.textContent = project.title;
      choice.onclick = () => ctx.onOpenProject?.(project.id);
      picker.append(choice);
    }
    return [picker, executorProject(workspace, ctx.tasks, ctx.onOpen, ctx.notify)];
  }

  const view = ctx.view ?? DEFAULT_VIEW;
  const data = { now, projects: ctx.projects ?? [], people: ctx.people ?? [], contexts: ctx.contexts ?? [], goals: ctx.goals ?? [], filters: ctx.userFilters ?? [], weekStart: ctx.weekStart ?? 1 };
  // The owner's own filter brings its grouping and order; any other list takes the device's (the «···» menu).
  const own = view.filter ? data.filters.find((item) => item.id === view.filter) : null;
  const grouping = own ? own.group ?? 'due' : ctx.grouping ?? 'due';
  const sort = own ? own.order ?? 'manual' : ctx.sort ?? 'manual';
  const tasks = ctx.tasks.filter(ctx.matches ?? (() => true));
  const nodes = [];
  // The rows of each group as shown — a drag lands among them (taskdrag.js, owner 2026-11-30).
  const shownIn = new Map();
  const byId = new Map(ctx.tasks.map((task) => [task.id, task]));
  // A drop on the left panel: a box, a project, a goal (with «Вернуть»); true — it was one. The board uses it too.
  const panelDrop = (task, drop) => {
    if (drop.box) { quick.act(task, boxChange(task, drop.box, { now }), `${boxTitle(drop.box)}: «${task.title}»`); return true; }
    if (drop.project) { quick.act(task, { project: drop.project, section: null }, `В проект: «${task.title}»`); return true; }
    if (drop.goal) { quick.act(task, { goal: drop.goal }, `В цель: «${task.title}»`); return true; }
    return false;
  };
  const dropFor = (task, key) => (drop) => {
    if (!quick?.many) return;
    if (panelDrop(task, drop)) return;
    const other = drop.group !== key;
    // Into another group: a day of «Запланировано» (the start), «Сегодня», a section of the project, a square of the
    // matrix (the priority), a year or a goal of «Когда-нибудь» (horizons.js); elsewhere only the order inside a group.
    const special = other ? dropChange(task, String(drop.group ?? '').replace(/^view:/, ''), now) : undefined;
    if (special?.error) { ctx.notify?.(special.error); return; }
    const moved = !other ? null : special !== undefined ? special : drop.group?.startsWith('section:') ? { section: drop.group.slice(8) === 'loose' ? null : drop.group.slice(8) } : groupDrop(task, drop.group, now);
    if (other && !moved) { ctx.notify?.('Сюда — только порядок внутри своей группы'); return; }
    const list = shownIn.get(drop.group) ?? [];
    const orders = reorder(other ? [...list, task] : list, task.id, drop.target, drop.place);
    const parts = orders.map(({ id, order }) => ({ id, change: { op: 'update', order, ...(id === task.id && moved ? moved : {}) } }));
    if (moved && !orders.some((item) => item.id === task.id)) parts.push({ id: task.id, change: { op: 'update', ...moved } });
    if (parts.length) quick.many(parts, byId, moved ? `Перенесено: «${task.title}»` : 'Порядок изменён');
  };
  const row = (task, { showProject = true, group = null } = {}) => taskRow(task, viewsOf(task), { onOpen: ctx.onOpen, showAssignee: true, showProject, quick, nameOf: ctx.nameOf,
    group, onDrop: group === null ? null : dropFor(task, group) });
  // A group in the manual order; in a box what is in work (⚡) comes first.
  const ordered = (list) => { if (sort !== 'manual') return sortTasks(list, sort); const sorted = byOrder(list); return view.box ? [...sorted.filter((task) => task.status === 'doing'), ...sorted.filter((task) => task.status !== 'doing')] : sorted; };

  if (ctx.project) {
    // One project: its header, then every section (empty ones too: the plan stays visible), loose tasks first.
    const shown = applyView(tasks, { ...view, when: 'any' }, data).filter((task) => task.status !== 'cancelled' && (task.status !== 'done' || ctx.showDone));
    // The top bar carries the project (owner, 2026-12-24): its name and place, the views, the board's filter and look, its settings
    // (projecthead.js); the work field keeps the board or the list and «Нет следующего шага» when it is so.
    const project = ctx.project;
    // «Поручено мне» of the project app (projectapp.js) is nobody's: nothing to set, rename or warn about. A project someone else keeps
    // (a member's, stage 2): a task may be added to it if allowed; its columns and settings are the keeper's.
    const actions = project.virtual ? null : project.shared
      ? (project.can_add && ctx.projectActions ? { addTask: ctx.projectActions.addTask, saveProject: () => ctx.notify?.('Колонки меняет тот, кто ведёт проект') } : null)
      : ctx.projectActions;
    const origin = originOf(project.id, ctx.tasks);
    const redraw = () => ctx.redraw?.();
    const listId = ctx.listView?.id ?? `project:${project.id}`;
    ctx.onHead?.(projectBarHead({ project, projects: ctx.projects ?? [], tasks: ctx.tasks, listView: ctx.listView, today: localDay(now), actions,
      origin: origin && { title: origin.title, open: () => ctx.onOpen(origin.id) }, onView: ctx.onView, onOpenProject: (id) => ctx.onOpenProject?.(id),
      settings: actions ? { open: settingsOpenFor() === project.id, toggle: () => toggleProjectSettings(project, actions, redraw),
        subproject: () => openProjectSettings(project, actions, { then: 'subproject', changed: redraw }) } : { open: false, toggle: () => {}, subproject: () => {} },
      filter: { shown: filterShown(project.id), count: filterCount(filterOf(project.id)), toggle: () => { toggleFilter(project.id); redraw(); } },
      look: ctx.onBoardView ? { open: boardLookOpen(listId), toggle: () => { toggleBoardLook(listId); redraw(); } } : null }));
    if (project.handler || project.executor_mode || project.order_queue) {
      nodes.push(executorProject(project, tasks, ctx.onOpen, ctx.notify));
      nodes.push(...shown.filter((task) => !task.remote).map((task) => row(task, { showProject: false })));
      return nodes;
    }
    const warn = actions && !project.shared ? projectWarn(project, shown, actions) : null;
    if (warn) nodes.push(warn);
    // The project app's calendar of a project: its days in a row — the start (a visit's time), else the term (agendaview.js).
    if (ctx.listView?.view === 'calendar') {
      nodes.push(...agendaNodes({ items: agendaDays(shown.filter((task) => task.status !== 'done'), new Map(), { now, from: 0 }), row: (task, key) => row(task, { showProject: false, group: key }),
        keep: (key, list) => shownIn.set(key, list), eventNodes: () => [], load: () => null, onAdd: null }));
      return nodes;
    }
    if (ctx.listView?.view === 'board') {
      const all = applyView(tasks, { ...view, when: 'any' }, data); // the board shows what was closed in 30 days in «Готово»
      nodes.push(...boardNodes({ project: ctx.project, tasks: all, shown: ctx.listView, onBoardView: ctx.onBoardView, onPanelDrop: quick?.act ? panelDrop : null, now, viewsOf, onOpen: ctx.onOpen, quick, current: ctx.current,
        actions, notify: ctx.notify, onClosed: ctx.onClosed, redraw: ctx.redraw }));
      return nodes;
    }
    if (project.virtual) {
      // No sections of its own: what waits for an answer first, then by status in the board's order (Сделать · В работе · Жду ·
      // На проверке · Готово).
      const asked = shown.filter((task) => task.given?.state === 'offered');
      const columns = [{ id: 'col:asked', title: 'Ждут ответа', tasks: asked }, ...boardColumns(project, shown.filter((task) => !asked.includes(task)), { columns: 'status', now })];
      for (const column of columns) {
        if (!column.tasks.length) continue;
        nodes.push(sectionHeader({ id: column.id, title: column.title, tasks: column.tasks }, { open: true, onToggle: () => {} }));
        const key = `view:${column.id}`;
        const list = byOrder(column.tasks);
        shownIn.set(key, list);
        nodes.push(...list.map((task) => row(task, { showProject: false, group: key })));
      }
      if (!shown.length) nodes.push(element('div', 'empty', 'Вам пока ничего не поручено. Задача придёт сюда с уведомлением.'));
      return nodes;
    }
    for (const section of projectSections(ctx.project, shown)) {
      if (section.title) nodes.push(projectSectionHead(section, ctx.project, actions));
      const key = `section:${section.id}`;
      const list = byOrder(section.tasks);
      shownIn.set(key, list);
      nodes.push(...list.map((task) => row(task, { showProject: false, group: key })));
    }
    return nodes;
  }
  if (ctx.boxRow) nodes.push(ctx.boxRow);
  const inView = applyView(tasks, view, data);
  // A goal's page above its tasks: progress, projects, «Изменить» (goalview.js).
  if (ctx.goal) nodes.push(goalHead(ctx.goal, goalPage(ctx.goal, data.projects, ctx.tasks), ctx.goalActions));
  // The tag filter of the list (Doit's «Tag Filter»): only tags used in this list; several chosen — a task has all.
  const usedTags = [...new Set(inView.flatMap((task) => task.tags ?? []))].sort((a, b) => a.localeCompare(b, 'ru'));
  const chosen = new Set([...(ctx.taskTags ?? [])].filter((tag) => usedTags.includes(tag)));
  const shown = chosen.size ? inView.filter((task) => [...chosen].every((tag) => task.tags?.includes(tag))) : inView;
  // A goal's page is named by its own head, any other list by the top bar.
  const title = ctx.goal ? 'Цель' : ctx.title ?? viewTitle(view, { ...ctx, filters: data.filters });
  // The list's own view (listviews.js): the matrix, the years, the goals — groups of their own; the switch in the head.
  const special = ctx.listView && !ctx.goal ? viewGroups(ctx.listView.view, shown, { now, goals: data.goals }) : null;
  const switcher = ctx.listView && !ctx.goal ? listSwitch(ctx.listView, { onView: ctx.onView, calendarAction: ctx.calendarAction }) : ctx.calendarAction;
  ctx.onHead?.({ title, count: ctx.goal ? 0 : shown.length, actions: switcher ? [switcher] : undefined, onMenu: (anchor) => openListMenu(anchor, { current: grouping, sort, tags: usedTags, active: chosen,
    onGroup: own ? (by) => ctx.filterActions?.patch(own.id, { group: by === 'due' ? null : by }) : ctx.onGroup,
    onSort: own ? (by) => ctx.filterActions?.patch(own.id, { order: by === 'manual' ? null : by }) : ctx.onSort,
    onTag: ctx.onTaskTag, onClearTags: ctx.onClearTaskTags, onEdit: ctx.onEdit, onEditFilter: own ? () => ctx.filterActions?.edit(own) : null, onWeek: ctx.onWeek, ...(view.box === 'today' ? { onMorning: ctx.onMorning, onReview: ctx.onReview } : {}) }) });
  if (view.when === 'trash' && shown.length) {
    const empty = element('button', 'link-button trash-empty', `Очистить корзину · ${shown.length}`);
    empty.type = 'button';
    empty.onclick = () => quick?.many?.(emptyBin(shown), byId, `Корзина очищена: ${shown.length}`);
    nodes.push(empty);
  }
  if (ctx.onRole && view.box) nodes.push(roleChips(view, ctx.onRole)); // «Всё · Делаю я · Поручил я · Участвую» (the tasks app)
  const waiting = view.box === 'inbox' ? [] : unanswered(ctx.tasks);
  if (waiting.length) {
    const open = element('button', 'given-waiting', `Вам поручили: ${waiting.length === 1 ? waiting[0].title : waiting.length}`);
    open.type = 'button';
    open.onclick = () => (waiting.length === 1 ? ctx.onOpen(waiting[0].id) : ctx.onInbox?.());
    nodes.push(open);
  }
  // «Сегодня» says how much it is (Doit.im «Daily Plan»): the estimates, the time in work, how many have none.
  if (view.box === 'today' && shown.length) {
    const line = loadLine(dayLoad(shown, now));
    if (line) nodes.push(element('p', 'details-meta day-load', line)); // the day's plan and review are in the list's menu
  }
  if ((view.when === 'unconfirmed' || view.box === 'inbox') && ctx.aiWaiting) nodes.push(...aiWaitingNodes(ctx.aiWaiting));
  // «Запланировано» as a feed (agendaview.js): the days in a row, free ones too; carried onto a day — its start.
  if (ctx.listView?.view === 'agenda' && view.box === 'scheduled') {
    const calendar = ctx.calendar;
    const events = calendar ? eventsByDay(calendar.events, 'scheduled', now) : new Map();
    nodes.push(...agendaNodes({ items: agendaDays(shown, events, { now }),
      row: (task, key) => row(task, { group: key }), keep: (key, list) => shownIn.set(key, list),
      eventNodes: (items) => items.map((item) => eventRow(item, { calendars: calendar.titles, canWrite: calendar.canWrite, onEvent: calendar.edit })),
      load: (list) => loadLine(dayLoad(list, now)), onAdd: ctx.onAddTask ? (day) => ctx.onAddTask(dayPrefix(day)) : null }));
    return nodes;
  }
  const byDue = grouping === 'due' && !special;
  const closed = ['done', 'cancelled', 'trash'].includes(view.when) && !view.box; // closed lists read by the day they were closed
  // A box groups by when to take it on (Сегодня: late and today; Запланировано: by day), the others by due.
  // The list of «Запланировано» is short (design §6): by weeks and the month, without events; the days are the feed's.
  const periods = view.box === 'scheduled' && byDue ? periodGroups(shown, now) : null;
  let grouped = special ?? periods ?? (byDue ? closed ? closedDays(shown, now) : (view.box && boxGroups(shown, view.box, now)) || dueGroups(shown, now) : groupsOf(shown, grouping, viewsOf));
  // Google Calendar events among the boxes' days (boxevents.js): «Сегодня» and «Завтра» — a block «Календарь» on top;
  // «Запланировано» — under each day, a day with events only gets its head too.
  const calendar = ctx.calendar;
  const dayEvents = calendar && byDue && !periods ? eventsByDay(calendar.events, view.box, now) : new Map();
  const eventNodes = (items) => items.map((item) => eventRow(item, { calendars: calendar.titles, canWrite: calendar.canWrite, onEvent: calendar.edit }));
  if (view.box === 'scheduled' && dayEvents.size) {
    const have = new Set(grouped.map((group) => group.id));
    for (const day of dayEvents.keys()) if (!have.has(`box:${day}`)) grouped.push({ id: `box:${day}`, title: dayTitle(day), tasks: [] });
    grouped.sort((a, b) => a.id.localeCompare(b.id));
  } else if (dayEvents.size) {
    const items = [...dayEvents.values()].flat();
    const key = 'view:calendar';
    const open = !ctx.isOpenSection(key);
    nodes.push(sectionHeader({ title: 'Календарь', tasks: items, folded: true }, { open, onToggle: () => ctx.flip(key, open) }));
    if (open) nodes.push(...eventNodes(items));
  }
  // A box whose tasks have no due at all: one list without the «Без срока» head.
  if (!special && view.box && grouped.length === 1 && grouped[0].id === 'none') {
    const list = ordered(grouped[0].tasks);
    shownIn.set('view:none', list);
    nodes.push(...list.map((task) => row(task, { group: 'view:none' })));
    grouped = [];
  }
  // The matrix stands as four squares (two by two where it fits), each with its own «+».
  const matrix = ctx.listView?.view === 'matrix' && special ? element('div', 'matrix') : null;
  if (matrix) nodes.push(matrix);
  for (const group of grouped) {
    const key = `view:${group.id}`;
    const into = matrix ? matrix.appendChild(element('section', `matrix-cell ${group.id.replace(':', '-')}${group.tasks.length ? '' : ' empty'}`)) : null;
    const put = (...items) => (into ? into.append(...items) : nodes.push(...items));
    group.tasks = ordered(group.tasks);
    shownIn.set(key, group.tasks);
    const open = !ctx.isOpenSection(key); // every group starts open; a tap folds it
    const events = view.box === 'scheduled' ? dayEvents.get(group.id.slice(4)) ?? [] : []; // a day of «Запланировано»: its events first
    const head = sectionHeader({ ...group, tasks: events.length ? [...events, ...group.tasks] : group.tasks, folded: true }, { open, onToggle: () => ctx.flip(key, open) });
    head.dataset.group = key;
    if (special) (into ?? head).dataset.dropGroup = key; // an empty square, year or goal takes a task too
    put(head);
    if (open) {
      put(...eventNodes(events));
      const rows = group.tasks.map((task) => row(task, { group: key }));
      ctx.keepRows(key, rows);
      put(...rows);
    }
    const sign = into && ctx.onAddTask ? QUADRANTS.find((item) => `prio:${item.level}` === group.id)?.sign : undefined;
    if (sign !== undefined) {
      const add = element('button', 'link-button matrix-add', '+ Задача');
      add.type = 'button';
      add.onclick = () => ctx.onAddTask(sign);
      into.append(add);
    }
  }
  if (!shown.length && !special) nodes.push(element('div', 'empty', emptyText(view)));
  // Undated tasks of projects that are not active now are no next steps, but they are never out of sight.
  const parked = view.box === 'next' ? applyView(tasks, { ...view, box: PARKED.id }, data).length : 0;
  if (parked) {
    const more = element('button', 'link-button parked-line', `Ещё ${parked} в неактивных проектах`);
    more.type = 'button';
    more.onclick = () => ctx.onBox?.(PARKED.id);
    nodes.push(more);
  }
  return nodes;
}

// An empty list says what to do next (review step 5, U-6): per box, else per filter.
export const EMPTY_BOX = {
  inbox: 'Входящие пусты. Новая задача — кнопкой «+» внизу.',
  today: 'На сегодня всё. Добавьте кнопкой «+» или перенесите сюда из «Следующих»: смахните строку влево → «Когда?».',
  next: 'Следующих шагов нет. Кнопкой «+» — записать, что делать дальше.',
  tomorrow: 'На завтра ничего нет. Задачу переносит сюда «Когда?» — смахните строку влево.',
  scheduled: 'Запланированного нет. День задаче ставит «Когда?» — смахните строку влево.',
  someday: 'Отложенного «на когда-нибудь» нет.',
  waiting: 'Ни от кого ничего не ждёте.',
  parked: 'В неактивных проектах задач без даты нет.',
};

export function emptyText(view) {
  if (view.box) return EMPTY_BOX[view.box] ?? 'Здесь пусто.';
  if (view.when === 'done') return 'Готовых задач здесь нет.';
  if (view.when === 'cancelled') return 'Отменённых задач нет.';
  if (view.when === 'trash') return 'Корзина пуста. Сюда уходит задача по значку корзины в её карточке.';
  if (view.filter) return 'Под условия этого фильтра задач нет. Условия — «···» → «Изменить фильтр».';
  if (view.where?.project) return 'В проекте нет задач. Кнопка «+» — первый шаг.';
  return 'Под этот фильтр задач нет — условия меняются в панели слева: «Ещё» → «Свой фильтр».';
}
