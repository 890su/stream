// Filters tasks by time or state, responsibility, and location or participant. The left panel's filters
// (docs/plans/2026-11-21-workspace-redesign-design.md): current, active, control, waiting, future, unconfirmed, done,
// cancelled; the older ids stay for saved views. A task the AI made and the owner has not confirmed (`unconfirmed`)
// shows only under «Неподтверждённые».
import { dueState, involvesMe, isOpen, dueDay } from './taskfold.js';
import { isMineToDo, inWork } from './focus.js';
import { projectScope } from './projects.js';
import { projectGoals } from './goals.js';
import { boxOf, inBox, boxTitle, startsLater, startsBy } from './boxes.js';
import { doitSort } from './taskorder.js';
import { matchesFilter } from './filters.js';
import { personById } from './contactlinks.js';
import { sortTasks } from './grouping.js';
import { DEFAULT_BASE } from './userfilters.js';

export const WHEN = [
  { id: 'current', title: 'Текущие', icon: '⏵' },
  { id: 'waiting', title: 'В ожидании', icon: '⌛' },
  { id: 'future', title: 'Будущие', icon: '⏭' },
  { id: 'unconfirmed', title: 'Неподтверждённые', icon: '?' },
  { id: 'today', title: 'До конца дня', icon: '☀' },
  { id: 'inbox', title: 'Входящие', icon: '📥' },
  { id: 'upcoming', title: 'Предстоящее', icon: '🗓' },
  { id: 'deferred', title: 'Отложено', icon: '⏸' },
  { id: 'all', title: 'Все открытые', icon: '☰' },
  { id: 'done', title: 'Законченные', icon: '✓' },
  { id: 'cancelled', title: 'Отменённые', icon: '✕' },
  { id: 'trash', title: 'Корзина', icon: '🗑' },
  { id: 'unreported', title: 'Не учтено', icon: '🧾' },
];
export const WHOSE = [
  { id: 'all', title: 'С моим участием' },
  { id: 'mine', title: 'Делаю я' },
  { id: 'control', title: 'На контроле' },
  { id: 'watch', title: 'Слежу' },
  { id: 'review', title: 'На проверке' },
  { id: 'team', title: 'Команда' },
];
// `box` — a GTD box (boxes.js, CONCEPT.md §2.12): when set, it replaces `when`. `filter` — the id of the owner's own
// filter (userfilters.js): its base view narrowed by its conditions; the other keys are then ignored.
export const DEFAULT_VIEW = { when: 'all', whose: 'mine', where: {}, box: null, filter: null };

// The panel's «Ещё» (review step 4, 2026-12-01): only the lists the boxes do not give — all mine, delegated, closed.
// «Текущие», «В ожидании», «Будущие», «Неподтверждённые» were the boxes under other names (⚡ Сейчас, Жду,
// Запланировано, Входящие) and left the panel; a saved view with them still opens and is named as before.
export const MORE_LISTS = [
  { title: 'Все мои', icon: 'person', view: { when: 'all', whose: 'mine', where: {} } },
  { title: 'Поручено мной', icon: 'group', view: { when: 'all', whose: 'control', where: {} } },
  { title: 'Законченные', icon: 'check', view: { when: 'done', whose: 'all', where: {} } },
  { title: 'Отменённые', icon: 'cross', view: { when: 'cancelled', whose: 'all', where: {} } },
  { title: 'Корзина', icon: 'trash', view: { when: 'trash', whose: 'all', where: {} } },
];

// The left panel's filters before 2026-12-01 — names for old saved views and links.
export const PANEL_FILTERS = [
  { title: 'Текущие', view: { when: 'current', whose: 'all', where: {} } },
  { title: 'Активные', view: { when: 'all', whose: 'mine', where: {} } },
  { title: 'На контроле', view: { when: 'all', whose: 'control', where: {} } },
  { title: 'В ожидании', view: { when: 'waiting', whose: 'all', where: {} } },
  { title: 'Будущие', view: { when: 'future', whose: 'all', where: {} } },
  { title: 'Неподтверждённые', view: { when: 'unconfirmed', whose: 'all', where: {} } },
  { title: 'Законченные', view: { when: 'done', whose: 'all', where: {} } },
  { title: 'Отменённые', view: { when: 'cancelled', whose: 'all', where: {} } },
];

// Put off until a later day (CONCEPT.md §2.12): a start ahead, or an old deferred task with its reminder ahead.
const snoozed = (task, now) => startsLater(task, now) || (task.status === 'deferred' && Boolean(task.remindAt) && Date.parse(task.remindAt) > now.getTime());

const dayEnd = (now) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();

// `working` — ids of the task in work and the paused ones (focus.js inWork), for «Текущие».
function whenMatch(task, when, now, working) {
  if (when === 'unconfirmed') return isOpen(task) && (task.unconfirmed === true || task.status === 'inbox');
  // Done work written unconfirmed before 2026-11-24 is shown; an AI record a second look cancelled stays hidden.
  if (task.unconfirmed === true && task.status !== 'done') return false;
  if (when === 'any') return true; // a project's own list: open and closed alike
  if (when === 'done') return task.status === 'done';
  if (when === 'cancelled') return task.status === 'cancelled' && !task.trashed;
  if (when === 'trash') return task.status === 'cancelled' && Boolean(task.trashed); // thrown away, until the bin is emptied (filed)
  if (when === 'unreported') return task.status === 'done' && (task.report?.missing?.length ?? 0) > 0; // for the report and the bill
  if (!isOpen(task)) return false;
  switch (when) {
    case 'current': return working.has(task.id);
    case 'waiting': return task.status === 'waiting';
    case 'future': return dueState(task, now) === 'later' || task.status === 'deferred' || startsLater(task, now) || (Boolean(task.plan?.start) && Date.parse(task.plan.start) >= dayEnd(now));
    case 'today': return !snoozed(task, now) && (['overdue', 'today'].includes(dueState(task, now)) || Boolean(task.next) || task.status === 'deferred' || startsBy(task, now));
    case 'inbox': return task.status === 'inbox';
    case 'upcoming': return dueState(task, now) === 'later';
    case 'deferred': return task.status === 'deferred';
    default: return true; // all
  }
}

// I gave it: I made it or check it, and someone else does it (the tasks app's «Поручил я», roleswitch.js).
const gaveIt = (task) => (task.roles?.author === 'me' || task.createdBy === 'me' || task.roles?.controller === 'me') && (task.roles?.executors?.length ?? 0) > 0 && !task.roles.executors.includes('me');
function whoseMatch(task, whose, { box = false } = {}) {
  const delegated = task.roles?.controller === 'me' && (task.roles.executors?.length ?? 0) > 0 && !task.roles.executors.includes('me');
  switch (whose) {
    case 'gave': return gaveIt(task);
    case 'part': return involvesMe(task) && !isMineToDo(task) && !gaveIt(task);
    case 'mine': return isMineToDo(task);
    case 'control': return delegated && task.status !== 'waiting';
    case 'watch': return task.status === 'waiting' || (delegated && task.status !== 'review');
    case 'review': return task.status === 'review' && task.roles?.controller === 'me';
    case 'team': return !involvesMe(task);
    // A task of a project I am a member of with «Все задачи» (project app stage 2) is the team's: it stands in the project whoever does it —
    // but not in my boxes, where only what I have a role in is (design 2026-12-25-tasks-app-manager).
    default: return involvesMe(task) || (!box && task.given?.via === 'project');
  }
}

const goalCache = new WeakMap(); // projects array → project id → its goal (one pass per fold)
function goalOf(task, projects) {
  if (task.goal) return task.goal;
  if (!task.project) return null;
  if (!goalCache.has(projects)) goalCache.set(projects, projectGoals(projects));
  return goalCache.get(projects).get(task.project) ?? null;
}

function whereMatch(task, where, { projects = [], people = [] }) {
  if (where.goal && goalOf(task, projects) !== where.goal) return false;
  if (where.project) {
    const scope = projectScope(projects, where.project);
    if (!scope.has(task.project)) return false;
    if (task.nested && scope.has(task.parentTask.project)) return false; // its parent stands for it in the same project
  }
  if (where.counterparty && task.counterparty !== where.counterparty) return false;
  if (where.context && task.context !== where.context) return false;
  if (where.person) {
    const points = new Set(personById(people, where.person)?.points ?? []);
    if (!Object.values(task.roles ?? {}).flat().some((party) => points.has(party))) return false;
  }
  return true;
}

// The tasks of a view (filed ones never).
export function applyView(tasks, view, ctx = {}) {
  const now = ctx.now ?? new Date();
  if (view.filter) {
    // The owner's own filter: its base view, then its conditions, then its order.
    const filter = (ctx.filters ?? []).find((item) => item.id === view.filter);
    if (!filter) return [];
    const base = { ...DEFAULT_BASE, ...(filter.base ?? {}), where: { ...(filter.base?.where ?? {}) }, filter: null };
    const own = applyView(tasks, base, ctx).filter((task) => matchesFilter(task, filter, { now, weekStart: ctx.weekStart ?? 1 }));
    return filter.order && filter.order !== 'manual' ? sortTasks(own, filter.order) : own;
  }
  const where = view.where ?? {};
  const focus = view.when === 'current' ? inWork(tasks) : null;
  const working = new Set(focus ? [focus.current, ...focus.paused].filter(Boolean).map((task) => task.id) : []);
  if (view.box) {
    // A box: open tasks I take part in, in Doit.im's order for that box (taskorder.js doitSort). A task stands in each box
    // it belongs to (inBox, owner 2026-12-31); «Следующие» with `all` — every task of the projects, not the first only.
    const here = view.box === 'next' && view.all ? (task) => boxOf(task, now) === 'next' : (task) => inBox(task, view.box, now);
    return doitSort(tasks.filter((task) => !task.filed && here(task) && whoseMatch(task, view.whose, { box: true }) && whereMatch(task, where, ctx)), view.box);
  }
  const shown = tasks.filter((task) => !task.filed && whenMatch(task, view.when, now, working) && whoseMatch(task, view.whose) && whereMatch(task, where, ctx));
  if (view.when === 'upcoming') return shown.sort((a, b) => String(a.due).localeCompare(String(b.due)));
  if (['done', 'cancelled', 'trash'].includes(view.when)) return shown.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return shown;
}

// How many tasks each option of an axis would show, the other axes kept: Map(option id → count).
export function countsFor(tasks, view, axis, ctx = {}) {
  const options = axis === 'when' ? WHEN : WHOSE;
  return new Map(options.map((option) => [option.id, applyView(tasks, { ...view, [axis]: option.id, ...(axis === 'when' ? { box: null } : {}) }, ctx).length]));
}

export const isDefaultView = (view) => !view.box && !view.filter && view.when === DEFAULT_VIEW.when && view.whose === DEFAULT_VIEW.whose && !Object.values(view.where ?? {}).some(Boolean);

// The view in words: «Все открытые · Слежу · ▸ Проект · ◆ Контрагент · Человек».
export function viewTitle(view, { projects = [], counterparties = [], people = [], contexts = [], goals = [], filters = [] } = {}) {
  if (view.filter) return filters.find((item) => item.id === view.filter)?.title ?? 'Фильтр';
  const where = view.where ?? {};
  const goal = where.goal ? `◎ ${goals.find((item) => item.id === where.goal)?.title ?? 'цель'}` : '';
  const context = where.context ? `@${contexts.find((item) => item.id === where.context)?.title ?? 'контекст'}` : '';
  if (goal && view.when === 'all' && !view.box && !where.project && !where.counterparty && !where.person && !where.context) return goal; // a goal's list
  if (view.box) return [boxTitle(view.box), goal, where.project ? `▸ ${projects.find((item) => item.id === where.project)?.title ?? 'проект'}` : '',
    where.counterparty ? `◆ ${counterparties.find((item) => item.id === where.counterparty)?.title ?? 'контрагент'}` : '', context,
    where.person ? personById(people, where.person)?.name ?? 'человек' : ''].filter(Boolean).join(' · ');
  if (context && view.when === 'all' && !where.project && !where.counterparty && !where.person) return context; // «@Компьютер» — a context's list
  const panel = !Object.values(where).some(Boolean) && [...MORE_LISTS, ...PANEL_FILTERS].find((item) => item.view.when === view.when && item.view.whose === view.whose);
  if (panel) return panel.title;
  return [
    WHEN.find((item) => item.id === view.when)?.title,
    view.whose !== 'all' ? WHOSE.find((item) => item.id === view.whose)?.title : '', goal,
    where.project ? `▸ ${projects.find((item) => item.id === where.project)?.title ?? 'проект'}` : '',
    where.counterparty ? `◆ ${counterparties.find((item) => item.id === where.counterparty)?.title ?? 'контрагент'}` : '', context,
    where.person ? personById(people, where.person)?.name ?? 'человек' : '',
  ].filter(Boolean).join(' · ');
}

const DAY = 86_400_000;
const dayStart = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// A list by dates: Просрочено · Сегодня · Завтра · На этой неделе · Позже · Без срока (empty groups left out).
export function dueGroups(tasks, now = new Date()) {
  const groups = [['overdue', 'Просрочено'], ['today', 'Сегодня'], ['tomorrow', 'Завтра'], ['week', 'На этой неделе'], ['later', 'Позже'], ['none', 'Без срока']]
    .map(([id, title]) => ({ id, title, tasks: [] }));
  const byId = new Map(groups.map((group) => [group.id, group]));
  const sunday = dayStart(now) + ((7 - now.getDay()) % 7) * DAY;
  for (const task of tasks) {
    const state = dueState(task, now);
    if (state !== 'later') { byId.get(state).tasks.push(task); continue; }
    const day = dayStart(new Date(`${dueDay(task)}T00:00:00`));
    byId.get(day - dayStart(now) === DAY ? 'tomorrow' : day <= sunday ? 'week' : 'later').tasks.push(task);
  }
  for (const group of groups) group.tasks.sort((a, b) => String(a.due ?? '').localeCompare(String(b.due ?? '')));
  return groups.filter((group) => group.tasks.length);
}
