// The calendar's things of one day (design docs/plans/2026-12-07-calendar-design.md): my tasks and Google events
// turned into one shape, `CalItem`, and sorted into the day's three places — all-day, by hours, without a time.
// Pure: no DOM — tested in node (test/calitems.test.ts). The day and week views draw only what this returns.
//
// Contracts:
/** @typedef {{
 *   kind: 'task' | 'event',
 *   id: string,               // the task's id, or `${calendar}/${eventId}`
 *   title: string,
 *   day: string,              // 'YYYY-MM-DD', the device's local day
 *   start: number | null,     // minutes from 00:00; null — no time (an all-day event, an untimed task)
 *   end: number | null,       // minutes, > start, at most 1440; a task: start + estimate, or + 30
 *   done: boolean,            // a task closed (done or cancelled)
 *   late: boolean,            // an open task of an earlier day, shown on today
 *   task?: object,            // the folded task (taskfold.js): «Готово» and its card
 *   event?: object,           // the Google event (/api/calendar): its window
 *   calendar?: string,        // the event's calendar title
 * }} CalItem */
/** @typedef {{ day: string, allDay: CalItem[], timed: CalItem[], untimed: CalItem[] }} DayItems */
import { isOpen, involvesMe } from './taskfold.js';
import { localDay, startDay, givenQuiet } from './boxes.js';
import { eventDays } from './boxevents.js';

export const DAY_MIN = 1440;
export const TASK_MIN = 30; // a task without an estimate takes this long in the grid

const minutesOf = (date) => date.getHours() * 60 + date.getMinutes();
const toMinutes = (time) => { const [h, m] = String(time).split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };

// When a task is planned: { day, start } — the start (its day and time), else the old deferred reminder or the
// calendar block (startDay, boxes.js; the block's time), else the due (its time when it has one). null — no date.
export function taskWhen(task) {
  if (task.start?.date) return { day: task.start.date, start: task.start.time ? toMinutes(task.start.time) : null };
  const planned = startDay(task);
  if (planned) return { day: planned, start: task.plan?.start && !task.start ? minutesOf(new Date(task.plan.start)) : null };
  if (!task.due) return null;
  const due = String(task.due);
  if (!due.includes('T')) return { day: due.slice(0, 10), start: null };
  const date = new Date(due);
  return Number.isNaN(date.getTime()) ? { day: due.slice(0, 10), start: null } : { day: localDay(date), start: minutesOf(date) };
}

// Is the task mine to see on the calendar: I take part, the AI's unconfirmed ones and the filed or trashed are not.
const shown = (task) => involvesMe(task) && !task.unconfirmed && !task.filed && !task.trashed;

// A task as a CalItem on `day`, or null when it is not there. Open: on its planned day; on today also when it is
// late (an earlier day) or in work without a date. Closed: on the day it was closed (`doneAt`).
export function taskItem(task, day, now = new Date()) {
  if (!shown(task)) return null;
  const today = localDay(now);
  const when = taskWhen(task);
  const item = (start, late = false, done = false) => {
    const end = start === null ? null : Math.min(DAY_MIN, start + (Number(task.estimate_min) > 0 ? Number(task.estimate_min) : TASK_MIN));
    return { kind: 'task', id: task.id, title: task.title, day, start, end, done, late, task };
  };
  if (isOpen(task) && givenQuiet(task, now)) return null; // given and not late: «Контроль» only (owner 2026-12-31)
  if (!isOpen(task)) {
    if (!task.doneAt || localDay(new Date(task.doneAt)) !== day) return null;
    return item(when?.day === day ? when.start : null, false, true);
  }
  if (when?.day === day) return item(when.start);
  if (day === today && ((when && when.day < today) || (!when && task.status === 'doing'))) return item(null, Boolean(when));
  return null;
}

// The CalItems of one event on `day`: all-day on each of its days; timed on the day it starts, cut at 24:00.
export function eventItem(event, day, calendars = new Map()) {
  const { keys, time } = eventDays(event);
  if (!keys.includes(day)) return null;
  const base = { kind: 'event', id: `${event.calendar}/${event.id}`, title: event.title, day, done: false, late: false, event, calendar: calendars.get(event.calendar) ?? '' };
  if (time === null) return { ...base, start: null, end: null };
  const start = toMinutes(time);
  const end = new Date(event.end);
  const sameDay = !Number.isNaN(end.getTime()) && localDay(end) === day;
  return { ...base, start, end: Math.max(start + 15, sameDay ? minutesOf(end) : DAY_MIN) };
}

// The order of the untimed tasks: late first, then open before closed, higher priority, then by title.
const untimedOrder = (a, b) => Number(b.late) - Number(a.late) || Number(a.done) - Number(b.done)
  || (b.task?.priority ?? 0) - (a.task?.priority ?? 0) || a.title.localeCompare(b.title, 'ru');

// One day's things: `tasks` — the folded tasks (feedmodel.js), `events` — Google events (planevents.js `busy`),
// `calendars` — Map(id → title).
export function dayItems({ tasks = [], events = [], day, now = new Date(), calendars = new Map() }) {
  const result = { day, allDay: [], timed: [], untimed: [] };
  for (const event of events) {
    const item = eventItem(event, day, calendars);
    if (item) (item.start === null ? result.allDay : result.timed).push(item);
  }
  for (const task of tasks) {
    const item = taskItem(task, day, now);
    if (item) (item.start === null ? result.untimed : result.timed).push(item);
  }
  result.timed.sort((a, b) => a.start - b.start || a.end - b.end);
  result.allDay.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  result.untimed.sort(untimedOrder);
  return result;
}
