// The fields and the date ranges that the owner's own filters add to the condition language of filters.js (CONCEPT.md §2.12,
// stage 4, 2026-12-02): priority, context, goal, project, counterparty, an own tag, a party in any role, free text, and
// the days of the due, the start and the close, tested against a named range («эта неделя», «через 7 дней»).
// Pure: no DOM, no storage — tested in node.
import { startDay } from './boxes.js';

const pad = (value) => String(value).padStart(2, '0');
export const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const shift = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

// The named ranges of a date field, as [from, to] days (inclusive; an open end is null). `weekStart` — 1 Monday (default)
// or 0 Sunday. `next:N` / `last:N` — N days from today on / back. An unknown name has no range.
export const RANGES = [
  ['overdue', 'до сегодня'], ['today', 'сегодня'], ['tomorrow', 'завтра'], ['yesterday', 'вчера'],
  ['this_week', 'эта неделя'], ['next_week', 'следующая неделя'], ['last_week', 'прошлая неделя'], ['workweek', 'рабочая неделя'],
  ['this_month', 'этот месяц'], ['next_month', 'следующий месяц'], ['last_month', 'прошлый месяц'],
  ['next:3', 'ближайшие 3 дня'], ['next:7', 'ближайшие 7 дней'], ['next:30', 'ближайшие 30 дней'], ['last:7', 'последние 7 дней'], ['last:30', 'последние 30 дней'],
];

export function dayRange(name, now = new Date(), weekStart = 1) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const back = (today.getDay() - weekStart + 7) % 7; // days since the week began
  const week = shift(today, -back);
  const key = dayKey;
  const text = String(name);
  if (text === 'overdue') return [null, key(shift(today, -1))];
  if (text === 'today') return [key(today), key(today)];
  if (text === 'tomorrow') return [key(shift(today, 1)), key(shift(today, 1))];
  if (text === 'yesterday') return [key(shift(today, -1)), key(shift(today, -1))];
  if (text === 'this_week') return [key(week), key(shift(week, 6))];
  if (text === 'next_week') return [key(shift(week, 7)), key(shift(week, 13))];
  if (text === 'last_week') return [key(shift(week, -7)), key(shift(week, -1))];
  if (text === 'workweek') { const monday = shift(week, (1 - weekStart + 7) % 7); return [key(monday), key(shift(monday, 4))]; }
  if (text === 'this_month') return [key(new Date(today.getFullYear(), today.getMonth(), 1)), key(new Date(today.getFullYear(), today.getMonth() + 1, 0))];
  if (text === 'next_month') return [key(new Date(today.getFullYear(), today.getMonth() + 1, 1)), key(new Date(today.getFullYear(), today.getMonth() + 2, 0))];
  if (text === 'last_month') return [key(new Date(today.getFullYear(), today.getMonth() - 1, 1)), key(new Date(today.getFullYear(), today.getMonth(), 0))];
  const next = /^next:(\d{1,3})$/.exec(text);
  if (next) return [key(today), key(shift(today, Number(next[1])))];
  const last = /^last:(\d{1,3})$/.exec(text);
  if (last) return [key(shift(today, -Number(last[1]))), key(today)];
  return null;
}

// The day (a local «YYYY-MM-DD») a date field of the task falls on, or null.
export function dayOf(task, field) {
  if (field === 'due_day') {
    if (!task.due) return null;
    const text = String(task.due);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const at = new Date(text);
    return Number.isFinite(+at) ? dayKey(at) : text.slice(0, 10);
  }
  if (field === 'start_day') return startDay(task) ?? null;
  if (field === 'done_day') return task.status === 'done' || task.status === 'cancelled' ? dayKey(new Date(task.updatedAt)) : null;
  if (field === 'created_day') return task.createdAt ? dayKey(new Date(task.createdAt)) : null;
  return null;
}

export const DATE_FIELDS = ['due_day', 'start_day', 'done_day', 'created_day'];

// { known, value, date? } for the fields of this file; { known: false } for any other (filters.js has the rest).
export function readOwn(task, field) {
  if (DATE_FIELDS.includes(field)) return { known: true, date: true, value: dayOf(task, field) };
  switch (field) {
    case 'priority': return { known: true, value: task.priority ?? 0 };
    case 'context': return { known: true, value: task.context ?? null };
    case 'project': return { known: true, path: true, value: task.projectPath ?? (task.project ? [task.project] : []) }; // a project with the ones inside it
    case 'project_kind': return { known: true, value: task.projectKind ?? null };
    case 'counterparty': return { known: true, value: task.counterparty ?? null };
    case 'goal': return { known: true, value: task.goalId ?? task.goal ?? null }; // markGoals puts the project's goal on `goalId`
    case 'tag': return { known: true, value: task.tags ?? [] };
    case 'party': return { known: true, value: [...new Set(Object.values(task.roles ?? {}).flat().filter(Boolean))] };
    case 'text': return { known: true, text: true, value: `${task.title ?? ''}\n${task.note ?? ''}`.toLowerCase() };
    case 'estimate': return { known: true, value: task.estimate_min ?? 0 };
    default: return { known: false };
  }
}

// Whether a date field's day lies in the named range.
export function inRange(day, name, now, weekStart = 1) {
  const range = dayRange(name, now, weekStart);
  if (!range || !day) return false;
  const [from, to] = range;
  return (!from || day >= from) && (!to || day <= to);
}
