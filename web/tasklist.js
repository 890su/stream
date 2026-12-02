// The «Задачи» view in the centre (CONCEPT.md §5, 2026-11-19): the chips of the main lists on top, sections of a
// list («Просрочено · Сегодня · …», data in registry/filters.json), one row per task with its own actions — the
// «Готово» mark, swipes (taskquick.js) and the due date on the right. A tap on the row opens the task's details.
import { STATUSES, dueState, itemsProgress, isOpen } from './taskfold.js';
import { withWhom } from './conversations.js';
import { partyName } from './parties.js';
import { matchesFilter } from './filters.js';
import { startDay } from './boxes.js';
import { shownDate } from './taskorder.js';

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
  if (startDay(task) && task.due && String(task.due).slice(0, 10) !== startDay(task)) parts.unshift(`срок ${dueLabel(task)?.text ?? String(task.due).slice(0, 10)}`);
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

// The chips of the main lists (`pinned`) with counts, the current list always among them, and «Ещё…».
// `counts` — Map filter id -> number.
// Grouping of the «Задачи» list (CONCEPT.md §5): by due sections (the filter's own), by tags, by people.
export const GROUPINGS = { due: 'По срокам', tags: 'По меткам', people: 'По людям' };

// Tasks grouped by their most used tag or by the first person they are with; the biggest group first, the rest
// («Без метки», «Мои заметки») last. `viewsOf(task)` — the task's messages. Pure: sections like sectionsOf.
export function groupsOf(tasks, by, viewsOf) {
  const groups = new Map();
  for (const task of tasks) {
    const views = viewsOf(task);
    let key;
    if (by === 'tags') {
      const counts = new Map();
      for (const tag of views.flatMap((view) => view.tags ?? [])) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      key = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'))[0]?.[0] ?? '';
    } else key = withWhom(views)[0] ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(task);
  }
  const rest = by === 'tags' ? 'Без метки' : 'Мои заметки';
  return [...groups.entries()]
    .sort(([a, x], [b, y]) => Number(!a) - Number(!b) || y.length - x.length || a.localeCompare(b, 'ru'))
    .map(([key, list]) => ({ id: `${by}:${key}`, title: key || rest, tasks: list, folded: false }));
}

// The head of a list opened from the left panel: «← Пульт», the list's name and count, the grouping switch
// (по срокам → по меткам → по людям). Lists are not chips any more: the pulse is the screen (task manager spec §5).
export function listHead(filter, count, { onBack, grouping = 'due', onGroup }) {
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
  if (onGroup) {
    const group = element('button', 'link-button task-list-group', `≡ ${GROUPINGS[grouping]}`);
    group.type = 'button';
    group.setAttribute('aria-label', `Группировка: ${GROUPINGS[grouping]}. Сменить`);
    group.onclick = onGroup;
    bar.append(group);
  }
  return bar;
}

export function emptyTasks(filter) {
  const texts = { today: 'На сегодня всё. Новое появится здесь само.', new: 'Разбирать нечего.', waiting: 'Ни от кого ничего не ждёте.', control: 'Поручений на контроле нет.' };
  return element('div', 'empty', texts[filter.id] ?? `Задач в списке «${filter.title}» нет.`);
}
