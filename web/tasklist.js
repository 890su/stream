// The «Задачи» view in the centre (CONCEPT.md §5, 2026-11-19): the chips of the main lists on top, sections of a
// list («Просрочено · Сегодня · …», data in registry/filters.json), one row per task with its own actions — the
// «Готово» mark, swipes (taskquick.js) and the due date on the right. A tap on the row opens the task's details.
import { STATUSES, dueState, itemsProgress, isOpen } from './taskfold.js';
import { withWhom } from './conversations.js';
import { partyName } from './parties.js';
import { matchesFilter } from './filters.js';
import { startDay } from './boxes.js';
import { shownDate } from './taskorder.js';
import { closedDays } from './grouping.js';
import { icon as drawIcon } from './icons.js';

const day = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short' });
const DAY = 86_400_000;
const dayStart = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The due date as a word: { text, state } — «просрочено», «сегодня», «завтра», a weekday within a week, else a date.
// null without a due date. Pure (tested in node).
export function dueLabel(task, now = new Date()) {
  if (!task.due || task.status === 'done' || task.status === 'cancelled') return null;
  const state = dueState(task, now);
  if (state === 'overdue') return { text: 'просрочено', state };
  const date = new Date(`${String(task.due).slice(0, 10)}T00:00:00`);
  const days = Math.round((dayStart(date) - dayStart(now)) / DAY);
  if (days === 0) return { text: 'сегодня', state: 'today' };
  if (days === 1) return { text: 'завтра', state: 'later' };
  if (days > 1 && days < 7) return { text: weekday.format(date), state: 'later' };
  return { text: day.format(date), state: 'later' };
}

// The facts of a row under its title, in order, as in Doit.im: «@контекст», «#проект», then status (not for plain
// «сделать»), «готово?», ☑, who does it (every list but the first, `showAssignee`), with whom, «проверьте».
// Pure (tested in node).
export function rowParts(task, views, { showAssignee = false, showProject = true } = {}) {
  const parts = [];
  if (task.contextTitle) parts.push(`@${task.contextTitle}`);
  // With whom the matter is (contacts design §6) says more than the project; the project shows without it.
  if (task.counterpartyTitle) parts.push(`◆ ${task.counterpartyTitle}`);
  else if (showProject && task.projectTitle) parts.push(`#${task.projectTitle}`);
  else if (showProject && task.project_options?.length && !task.project) parts.push('проект?');
  if (!task.counterparty && task.counterparty_options?.length) parts.push('кто?');
  if (task.status !== 'todo') parts.push(STATUSES[task.status] ?? task.status);
  if (task.proposed === 'done') parts.push('готово?');
  if (task.items?.length) parts.push(`☑ ${itemsProgress(task)}`);
  const who = task.roles?.executors?.[0] ?? task.roles?.responsible;
  // «Я» on my own tasks says nothing (owner, 2026-12-01): only someone else doing it is named.
  const doer = showAssignee && who && who !== 'me' ? partyName(who, views) : '';
  if (doer) parts.push(doer);
  const whom = withWhom(views).filter((name) => name !== doer).slice(0, 2).join(', ');
  if (whom) parts.push(whom);
  if (task.confidence !== undefined && task.confidence < 0.6) parts.push('проверьте');
  return parts;
}

// The estimate as Doit shows it, in «помидорах» of 25 minutes (owner, 2026-12-02): at least one for any estimate.
export const POMODORO_MIN = 25;
export const pomodoros = (minutes) => (minutes > 0 ? Math.max(1, Math.round(minutes / POMODORO_MIN)) : 0);

// Tasks split by the filter's sections — each task into the first section it matches; a list without sections is
// one untitled section. Empty sections are dropped. Pure (tested in node).
export function sectionsOf(tasks, filter, now = new Date()) {
  if (!filter.sections?.length) return [{ id: 'all', title: null, tasks }];
  const sections = filter.sections.map((section, index) => ({ id: section.id ?? String(index), title: section.title, folded: !!section.folded, tasks: [] }));
  for (const task of tasks) {
    const index = filter.sections.findIndex((section) => matchesFilter(task, section, { now }));
    if (index >= 0) sections[index].tasks.push(task);
  }
  return sections.filter((section) => section.tasks.length);
}

// The number on a list's chip: its tasks outside folded sections («Дальше» does not count as «to do now»).
export function listCount(tasks, filter, now = new Date()) {
  return sectionsOf(tasks, filter, now).filter((section) => !section.folded).reduce((sum, section) => sum + section.tasks.length, 0);
}

// One task row, like Doit.im (owner, 2026-11-30): ⠿ handle (when the list can be reordered) · «Готово» mark · the title
// on a line of its own (up to two lines) · under it one quiet line — the date (the start, else «до» the due; a passed one
// in colour; none when the group's head says it), then the facts · ⚡ (taskquick.js). Owner, 2026-12-01: the date
// beside the title squeezed it into a narrow column.
// `group` — the list group the row is in (a drag lands in it); `onDrop` — what a drag of this row changes.
export function taskRow(task, views, { onOpen, showAssignee, showProject = true, quick, onDrop = null, group = null }) {
  const item = element('div', `task-item ${task.status}${task.proposed === 'done' ? ' proposed' : ''}${task.priority > 0 ? ` prio-${task.priority}` : ''}`);
  item.dataset.task = task.id;
  if (group !== null) item.dataset.group = group;
  const main = element('button', 'task-main');
  main.type = 'button';
  const text = element('span', 'task-text');
  text.append(element('span', 'task-title', task.title));
  const date = shownDate(task, group);
  const parts = rowParts(task, views, { showAssignee, showProject });
  // The start is the date shown; a due on another day goes after it, red once passed.
  if (startDay(task) && task.due && String(task.due).slice(0, 10) !== startDay(task)) parts.unshift(`срок ${dueLabel(task)?.text ?? day.format(new Date(`${String(task.due).slice(0, 10)}T00:00:00`))}`);
  if (date || parts.length) {
    const meta = element('span', 'task-meta');
    if (date) meta.append(element('span', `task-date ${date.state}`, date.text));
    if (parts.length) meta.append(document.createTextNode(`${date ? ' · ' : ''}${parts.join(' · ')}`));
    text.append(meta);
  }
  main.append(text);
  if (task.estimate_min > 0 && isOpen(task)) {
    const estimate = element('span', 'task-est', String(pomodoros(task.estimate_min)));
    estimate.title = `Оценка: ${task.estimate_min} мин`;
    estimate.setAttribute('aria-label', `Оценка: ${task.estimate_min} мин`);
    main.append(estimate);
  }
  main.onclick = () => onOpen(task.id);
  item.append(main);
  quick?.decorate(item, task, { onDrop });
  return item;
}

// A section header: title and count; a folded section is a button that unfolds it.
export function sectionHeader(section, { open, onToggle }) {
  const head = element(section.folded ? 'button' : 'div', 'task-section');
  if (section.folded) {
    head.type = 'button';
    head.setAttribute('aria-expanded', String(open));
    head.onclick = onToggle;
  }
  head.append(element('span', 'task-section-title', section.title), element('span', 'task-section-count', String(section.tasks.length)));
  return head;
}

// Grouping of the «Задачи» list (CONCEPT.md §5; owner 2026-12-02 after Doit.im: Priority · Context · Project · Time):
// by due sections (the list's own: a box groups by when to take it on), by time of day, priority, context, project,
// tags, people, or not at all.
export const GROUPINGS = { due: 'По срокам', days: 'По дням закрытия', time: 'По времени дня', priority: 'По приоритету', context: 'По контексту', project: 'По проекту', goal: 'По цели', tags: 'По меткам', people: 'По людям', none: 'Без групп' };

const PRIORITY_TITLES = ['Без приоритета', 'Низкий приоритет', 'Средний приоритет', 'Высокий приоритет'];

// Tasks grouped as `by` says; the biggest group first for tags and people, the others in their natural order; the
// rest («Без метки», «Мои заметки», «Без контекста»…) last. `viewsOf(task)` — the task's messages. Pure: sections like
// sectionsOf.
export function groupsOf(tasks, by, viewsOf) {
  if (by === 'none') return tasks.length ? [{ id: 'all:', title: 'Все', tasks, folded: false }] : [];
  if (by === 'days') return closedDays(tasks);
  if (by === 'time') {
    // Doit now (⚡), all day, before noon, after noon — by the start time.
    const timeOf = (task) => task.start?.time ?? '';
    const parts = [['now', '⚡ Сейчас', (task) => task.status === 'doing'], ['allday', 'Весь день', (task) => !timeOf(task)],
      ['am', 'До полудня', (task) => timeOf(task) < '12:00'], ['pm', 'После полудня', () => true]];
    const left = new Set(tasks);
    return parts.map(([id, title, test]) => {
      const list = [...left].filter(test);
      for (const task of list) left.delete(task);
      return { id: `time:${id}`, title, tasks: list, folded: false };
    }).filter((group) => group.tasks.length);
  }
  if (by === 'priority') {
    return [3, 2, 1, 0].map((level) => ({ id: `priority:${level}`, title: PRIORITY_TITLES[level], tasks: tasks.filter((task) => (task.priority ?? 0) === level), folded: false })).filter((group) => group.tasks.length);
  }
  const groups = new Map();
  for (const task of tasks) {
    let key;
    if (by === 'context') key = task.contextTitle ?? '';
    else if (by === 'project') key = task.projectTitle ?? '';
    else if (by === 'goal') key = task.goalTitle ?? '';
    else if (by === 'tags') {
      const own = task.tags ?? [];
      if (own.length) key = `&${own[0]}`;
      else {
        const counts = new Map();
        for (const tag of viewsOf(task).flatMap((view) => view.tags ?? [])) counts.set(tag, (counts.get(tag) ?? 0) + 1);
        key = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'))[0]?.[0] ?? '';
      }
    } else key = withWhom(viewsOf(task))[0] ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(task);
  }
  const rest = { tags: 'Без метки', context: 'Без контекста', project: 'Без проекта', goal: 'Без цели' }[by] ?? 'Мои заметки';
  const bySize = by === 'tags' || by === 'people';
  return [...groups.entries()]
    .sort(([a, x], [b, y]) => Number(!a) - Number(!b) || (bySize ? y.length - x.length : 0) || a.localeCompare(b, 'ru'))
    .map(([key, list]) => ({ id: `${by}:${key}`, title: key ? (by === 'context' ? `@${key}` : by === 'project' ? `#${key}` : by === 'goal' ? `◎ ${key}` : key) : rest, tasks: list, folded: false }));
}

// The head of a list opened from the left panel: the list's name and count, and «···» — the list menu (listmenu.js:
// grouping, tag filter). The pulse is the dashboard (task manager spec §5); the grouping switch became the menu.
export function listHead(filter, count, { onBack, onMenu }) {
  const bar = element('div', 'task-list-head');
  if (onBack) {
    const back = element('button', 'link-button task-list-back', '← Пульт');
    back.type = 'button';
    back.onclick = onBack;
    bar.append(back);
  }
  const title = element('span', 'task-list-title', filter.title);
  if (count) title.append(element('span', 'task-list-count', String(count)));
  bar.append(title);
  if (onMenu) {
    const more = element('button', 'icon-button task-list-menu');
    more.type = 'button';
    more.setAttribute('aria-label', 'Меню списка: группировка, фильтр по меткам');
    more.setAttribute('aria-haspopup', 'menu');
    more.append(drawIcon('more'));
    more.onclick = () => onMenu(more);
    bar.append(more);
  }
  return bar;
}

export function emptyTasks(filter) {
  const texts = { today: 'На сегодня всё. Новое появится здесь само.', new: 'Разбирать нечего.', waiting: 'Ни от кого ничего не ждёте.', control: 'Поручений на контроле нет.' };
  return element('div', 'empty', texts[filter.id] ?? `Задач в списке «${filter.title}» нет.`);
}
