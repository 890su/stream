// The top bar of an open project (owner, 2026-12-24, mock-up docs/plans/2026-12-24-project-head-prototype): its name with the parent
// above it; a tap on the name — the projects around it (the parent, the ones beside it, the ones inside it, «+ Подпроект», the task it
// grew from, «Закрыть проект»); then the views (list, board), the board's filter, «Колонки и карточки» and ✎ — its settings.
// `nearProjects` and `projectUpLine` are pure (tested in node); `projectBarHead` builds the head viewswitch.js draws.
import { isInactive } from './projects.js';
import { isOpen } from './taskfold.js';
import { popMenu } from './popmenu.js';
import { listSwitch } from './listswitch.js';
import { openOrderQueue } from './orderactions.js';

const LIVE = new Set(['active', 'paused']);
const byTitle = (a, b) => a.title.localeCompare(b.title, 'ru');

// The parent, the projects beside it (the same parent, itself among them) and inside it, active or paused, with their open tasks
// (inside ones counted too, as the left panel counts).
export function nearProjects(project, projects, tasks) {
  const byId = new Map(projects.map((item) => [item.id, item]));
  const childrenOf = new Map();
  for (const item of projects) if (item.parent && byId.has(item.parent)) childrenOf.set(item.parent, [...(childrenOf.get(item.parent) ?? []), item]);
  const own = new Map();
  for (const task of tasks) if (task.project && isOpen(task)) own.set(task.project, (own.get(task.project) ?? 0) + 1);
  const open = (id, seen = new Set()) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    return (own.get(id) ?? 0) + (childrenOf.get(id) ?? []).reduce((sum, child) => sum + open(child.id, seen), 0);
  };
  const row = (item) => ({ id: item.id, title: item.title, open: open(item.id) });
  const parent = project.parent && byId.get(project.parent) ? byId.get(project.parent) : null;
  const beside = projects.filter((item) => (item.id === project.id || LIVE.has(item.status)) && (parent ? item.parent === parent.id : !(item.parent && byId.has(item.parent))));
  const inside = (childrenOf.get(project.id) ?? []).filter((item) => LIVE.has(item.status));
  return { parent: parent && row(parent), beside: beside.sort(byTitle).map(row), inside: inside.sort(byTitle).map(row) };
}

const dayWord = (day) => day.split('-').reverse().join('.');
const peopleWord = (count) => (count % 10 === 1 && count % 100 !== 11 ? 'участник' : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? 'участника' : 'участников');
const STATE_WORDS = { paused: 'на паузе', done: 'завершён', archived: 'в архиве' };

// The small line above the name: the parent and what is unusual about the project (paused, not begun, a due).
export function projectUpLine(project, parent, today) {
  const state = isInactive(project, today) ? (project.someday ? 'когда-нибудь' : `с ${dayWord(project.start)}`) : STATE_WORDS[project.status] ?? '';
  return [parent ? `${parent.title} ›` : '', state, project.due ? `срок ${dayWord(project.due)}` : ''].filter(Boolean).join(' · ');
}

// ctx: { project, projects, tasks, listView, today, origin ({ title, open() } | null), onView(view, columns?), onOpenProject(id),
//   actions (projectActions: leave, addSubproject…), settings: { open: bool, toggle(), subproject() }, filter: { shown, count, toggle() } | null,
//   look: { open, toggle() } | null — the board's «Колонки и карточки» }
export function projectBarHead(ctx) {
  const { project, listView } = ctx;
  // «Поручено мне» of the project app (projectapp.js) is nobody's project: no place among projects, no settings, no subprojects.
  const virtual = Boolean(project.virtual);
  const near = virtual ? { parent: null, beside: ctx.projects.map((item) => ({ id: item.id, title: item.title, open: ctx.tasks.filter((task) => task.project === item.id && isOpen(task)).length })), inside: [] }
    : nearProjects(project, ctx.projects, ctx.tasks);
  const menu = (anchor) => popMenu(anchor, [
    ...(near.parent ? [{ icon: 'up', label: near.parent.title, hint: `выше · ${near.parent.open}`, run: () => ctx.onOpenProject(near.parent.id) }] : []),
    ...near.beside.map((item) => ({ icon: item.id === project.id ? 'check' : 'folder', label: item.title, hint: item.id === project.id ? 'сейчас' : String(item.open || ''), run: () => { if (item.id !== project.id) ctx.onOpenProject(item.id); } })),
    ...near.inside.map((item) => ({ icon: 'into', label: item.title, hint: `внутри · ${item.open}`, run: () => ctx.onOpenProject(item.id) })),
    ...(ctx.actions?.addSubproject && !virtual ? [{ icon: 'plus', label: 'Подпроект', hint: `в «${project.title.slice(0, 24)}»`, run: ctx.settings.subproject }] : []),
    ...(ctx.origin ? [{ icon: 'task', label: `Из задачи «${ctx.origin.title}»`, run: ctx.origin.open }] : []),
    ...(ctx.actions?.leave ? [{ icon: 'cross', label: 'Закрыть проект', run: ctx.actions.leave }] : []),
  ]);
  const board = listView?.view === 'board';
  const actions = [];
  if (project.status === 'active' && (project.handler || project.order_queue)) {
    actions.push({ id: 'order-queue', label: 'Входящие заявки', icon: 'list', onClick: () => openOrderQueue(project.id) });
  }
  if (listView?.views?.length > 1) {
    // A computer: the views side by side; a phone: the current view's icon with a menu (the board's filter and look in it: the
    // name needs the room).
    actions.push(
      { id: 'view-list', label: 'Список', icon: 'list', wide: true, pressed: listView.view === 'list', onClick: () => { if (listView.view !== 'list') ctx.onView('list'); } },
      { id: 'view-board', label: 'Канбан', icon: 'board', wide: true, pressed: board, onClick: () => { if (!board) ctx.onView('board'); } },
      ...(listView.views.includes('calendar') ? [{ id: 'view-calendar', label: 'Календарь', icon: 'calendar', wide: true, pressed: listView.view === 'calendar', onClick: () => { if (listView.view !== 'calendar') ctx.onView('calendar'); } }] : []),
    );
    const phone = listSwitch(listView, { onView: ctx.onView });
    if (phone) {
      const open = phone.onClick;
      actions.push({ ...phone, narrow: true, onClick: (event) => {
        if (virtual) { // no sections to go by: the three views and the filter
          popMenu(event.currentTarget, [
            ...[['list', 'Список', 'list'], ['board', 'Канбан', 'board'], ['calendar', 'Календарь', 'calendar']].filter(([id]) => listView.views.includes(id))
              .map(([id, label, mark]) => ({ icon: mark, label, hint: listView.view === id ? 'сейчас' : undefined, run: () => { if (listView.view !== id) ctx.onView(id, id === 'board' ? 'status' : undefined); } })),
            ...(board && ctx.filter ? [{ icon: 'filter', label: 'Фильтр', hint: ctx.filter.count ? `выбрано ${ctx.filter.count}` : undefined, run: ctx.filter.toggle }] : []),
            ...(board && ctx.look ? [{ icon: 'gear', label: 'Колонки и карточки', run: ctx.look.toggle }] : []),
          ]);
          return;
        }
        if (!board || !ctx.look) { open(event); return; }
        const anchor = event.currentTarget;
        popMenu(anchor, [
          { icon: 'list', label: 'Список', run: () => ctx.onView('list') },
          { icon: 'board', label: 'Канбан', hint: 'сейчас', run: () => {} },
          ...(ctx.filter ? [{ icon: 'filter', label: 'Фильтр', hint: ctx.filter.count ? `выбрано ${ctx.filter.count}` : ctx.filter.shown ? 'открыт' : undefined, run: ctx.filter.toggle }] : []),
          { icon: 'gear', label: 'Колонки и карточки', run: ctx.look.toggle },
        ]);
      } });
    }
  }
  if (board && ctx.filter) actions.push({ id: 'board-filter', label: 'Фильтр', icon: 'filter', wide: Boolean(ctx.look), pressed: ctx.filter.shown || ctx.filter.count > 0, badge: ctx.filter.count || null, onClick: ctx.filter.toggle });
  if (board && ctx.look) actions.push({ id: 'board-look', label: 'Колонки и карточки', icon: 'gear', wide: true, pressed: ctx.look.open, onClick: ctx.look.toggle });
  if (!virtual && !project.shared) actions.push({ id: 'project-settings', label: 'Настройки проекта', icon: 'edit', pressed: ctx.settings.open, onClick: ctx.settings.toggle });
  return {
    title: project.title,
    // A project someone else keeps (project app stage 2): who leads it and how many are in it.
    up: virtual ? 'задачи без проекта' : project.shared ? [near.parent ? `${near.parent.title} ›` : '', `ведёт ${project.lead}`, project.people ? `${project.people} ${peopleWord(project.people)}` : ''].filter(Boolean).join(' · ')
      : projectUpLine(project, near.parent, ctx.today),
    count: ctx.tasks.filter((task) => task.project === project.id && isOpen(task)).length,
    onTitle: menu,
    titleLabel: `Проект «${project.title}»: проекты рядом`,
    actions,
  };
}
