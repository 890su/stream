// A task row like Doit.im (owner, 2026-11-30): the date before the title and the manual order of rows. `order` is one
// number per task (Doit's `pos`): any list sorts its groups by it, tasks without one keep their place after the
// ordered ones; a drop writes the order of the dragged task between its new neighbours — the whole group once, when
// it was never ordered. Pure: no DOM — tested in node.
import { startDay, localDay, addDays } from './boxes.js';
import { isOpen } from './taskfold.js';

const STEP = 1024;
const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short' });

const short = (day) => { const [, month, date] = day.split('-'); return `${Number(date)}.${month}`; };

// The date before the title: the start (a time today, «завтра», a weekday this week, else «4.12»), or the due as
// «до 4.12»; `late` — the day has passed. null — no date, or the task is closed.
export function rowDate(task, now = new Date()) {
  if (!isOpen(task)) return null;
  const start = startDay(task);
  const due = task.due ? String(task.due).slice(0, 10) : null;
  const day = start ?? due;
  if (!day) return null;
  const today = localDay(now);
  const prefix = start ? '' : 'до ';
  const time = start && task.start?.time ? task.start.time : '';
  if (day < today) return { text: `${prefix}${short(day)}`, state: 'late' };
  if (day === today) return { text: time || (start ? 'сегодня' : 'до сегодня'), state: 'today' };
  if (day === addDays(today, 1)) return { text: `${prefix}завтра${time ? ` ${time}` : ''}`, state: 'soon' };
  const days = Math.round((new Date(`${day}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86_400_000);
  if (days < 7) return { text: `${prefix}${weekday.format(new Date(`${day}T00:00:00`))}${time ? ` ${time}` : ''}`, state: 'soon' };
  return { text: `${prefix}${short(day)}${time ? ` ${time}` : ''}`, state: 'later' };
}

// The groups of «Сегодня» that say «today»: all day, before noon, after noon.
const TODAY_GROUPS = ['view:box:today', 'view:box:am', 'view:box:pm'];

// The date a row shows in `group` (taskview.js keys): nothing when the group's head already says it — «Сегодня» of a
// box or of the due groups, a day of «Запланировано» (only its time then), «Завтра» by due (owner, 2026-12-01: «плитки
// задач плохо скомпонованы» — «сегодня» on every row under «Сегодня» was noise).
export function shownDate(task, group, now = new Date()) {
  const date = rowDate(task, now);
  if (!date || !group) return date;
  const start = startDay(task);
  const due = task.due ? String(task.due).slice(0, 10) : null;
  const time = start && task.start?.time ? task.start.time : '';
  const today = localDay(now);
  if (start) {
    if ((TODAY_GROUPS.includes(group) && start === today) || group === `view:box:${start}`) return time ? { text: time, state: date.state } : null;
    return date;
  }
  if ((group === 'view:today' && due === today) || (group === 'view:tomorrow' && due === addDays(today, 1))) return null;
  return date;
}

// A group's tasks in the manual order: ordered first by `order`, the rest after them in the order they came.
export function byOrder(tasks) {
  if (!tasks.some((task) => typeof task.order === 'number')) return tasks;
  return tasks.map((task, index) => ({ task, index }))
    .sort((a, b) => (a.task.order ?? Infinity) - (b.task.order ?? Infinity) || a.index - b.index)
    .map(({ task }) => task);
}

// The order changes that put `id` before or after `target` (`place`: 'before' | 'after') in `group` (tasks as shown):
// [{ id, order }]. One change when both neighbours have an order and there is room between them; otherwise the
// whole group gets orders in steps. [] when nothing moves.
export function reorder(group, id, target, place) {
  const moving = group.find((task) => task.id === id);
  if (!moving || id === target) return [];
  const rest = group.filter((task) => task.id !== id);
  const at = rest.findIndex((task) => task.id === target);
  const index = at < 0 ? rest.length : place === 'after' ? at + 1 : at;
  const next = [...rest.slice(0, index), moving, ...rest.slice(index)];
  if (next.every((task, position) => task.id === group[position]?.id)) return [];
  const before = next[index - 1];
  const after = next[index + 1];
  const has = (task) => !task || typeof task.order === 'number';
  if (has(before) && has(after)) {
    const low = before ? before.order : (after ? after.order - 2 * STEP : 0);
    const high = after ? after.order : low + 2 * STEP;
    if (high - low > 1e-6) return [{ id, order: (low + high) / 2 }];
  }
  return next.map((task, position) => ({ id: task.id, order: (position + 1) * STEP })).filter((item) => next.find((task) => task.id === item.id).order !== item.order);
}

// What a drop into another group of a box list changes besides the order: a day of «Запланировано» — the start on
// that day (its time kept), «Сегодня» or «До сегодня» — the start today. null — that group does not move tasks.
export function groupDrop(task, groupId, now = new Date()) {
  const key = String(groupId ?? '').replace(/^view:/, '');
  const time = task.start?.time ?? null;
  if (['box:today', 'box:late', 'box:am', 'box:pm'].includes(key)) return { start: { date: localDay(now), time } };
  const day = /^box:(\d{4}-\d{2}-\d{2})$/.exec(key)?.[1];
  return day ? { start: { date: day, time } } : null;
}

// Doit.im's order of a list (its FAQ «Task Sorting», owner 2026-12-02): the inbox — by change, newest first; the
// calendar («Запланировано») — start, priority (high first), due, change; any other box — priority (high first), due,
// start, change. A day without a date comes last. A new array.
export function doitSort(tasks, box) {
  const late = '￿';
  const start = (task) => startDay(task) ?? late;
  const due = (task) => (task.due ? String(task.due).slice(0, 10) : late);
  const prio = (a, b) => (b.priority ?? 0) - (a.priority ?? 0);
  const changed = (a, b) => String(a.updatedAt ?? '').localeCompare(String(b.updatedAt ?? ''));
  const rules = {
    inbox: (a, b) => -changed(a, b),
    scheduled: (a, b) => start(a).localeCompare(start(b)) || prio(a, b) || due(a).localeCompare(due(b)) || changed(a, b),
  };
  const other = (a, b) => prio(a, b) || due(a).localeCompare(due(b)) || start(a).localeCompare(start(b)) || changed(a, b);
  return [...tasks].sort(rules[box] ?? other);
}
