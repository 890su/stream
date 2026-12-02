// The orders of a task list (CONCEPT.md §2.12, stage 4, 2026-12-02): the manual order (a drag writes it), by due,
// start, priority, title, last change, creation. Inside a group; the groups themselves are tasklist.js `groupsOf`.
// The owner's own filter keeps its order (userfilters.js). Pure: no DOM — tested in node.
import { startDay } from './boxes.js';
import { dayOf } from './filterfields.js';

export const SORTS = { manual: 'Как поставил', due: 'По сроку', start: 'По началу', priority: 'По приоритету', title: 'По названию', changed: 'По изменению', created: 'По созданию' };

const dayAt = (day) => day ?? '￿'; // a task without the day goes last
const text = (value) => String(value ?? '');

// A new array of the tasks in the order; 'manual' (or an unknown id) keeps them as they are.
export function sortTasks(tasks, order) {
  const by = {
    due: (a, b) => dayAt(dayOf(a, 'due_day')).localeCompare(dayAt(dayOf(b, 'due_day'))),
    start: (a, b) => dayAt(startDay(a)).localeCompare(dayAt(startDay(b))) || text(a.start?.time ?? '99').localeCompare(text(b.start?.time ?? '99')),
    priority: (a, b) => (b.priority ?? 0) - (a.priority ?? 0),
    title: (a, b) => text(a.title).localeCompare(text(b.title), 'ru'),
    changed: (a, b) => text(b.updatedAt).localeCompare(text(a.updatedAt)),
    created: (a, b) => text(b.createdAt).localeCompare(text(a.createdAt)),
  }[order];
  return by ? [...tasks].sort((a, b) => by(a, b) || text(b.updatedAt).localeCompare(text(a.updatedAt))) : [...tasks];
}

// «Закрыто по дням»: the groups of a closed list — Сегодня, Вчера, then the date — newest day first. Pure.
export function closedDays(tasks, now = new Date()) {
  const dayKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const names = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', weekday: 'short' });
  const groups = new Map();
  for (const task of tasks) {
    const key = dayKey(new Date(task.updatedAt));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(task);
  }
  return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([key, list]) => ({
    id: `closed:${key}`, title: key === today ? 'Сегодня' : key === yesterday ? 'Вчера' : names.format(new Date(`${key}T00:00:00`)),
    tasks: list.sort((a, b) => text(b.updatedAt).localeCompare(text(a.updatedAt))), folded: false }));
}
