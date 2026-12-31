// The calendar's editing in the grid, its arithmetic (design 2026-12-07, stage 2): the minute under a point of the
// hour grid (a 15-minute step), the change that puts a task there, the new times of a dragged event, the line that
// opens the quick-add sheet with the day and the time; an edge pulled (the length), a drop into the column without a time
// (owner 2026-12-31). Pure — tested in node (test/caldrag.test.ts); calpress.js
// does the pointer work, calwire.js writes through the usual paths.
import { boxChange, addDays } from './boxes.js';
import { dueDay } from './taskfold.js';
import { clock } from './calparts.js';

export const SNAP_MIN = 15;
const LAST = 24 * 60 - SNAP_MIN;

// The minute (from 00:00) at `y` px from the top of the hours, snapped to SNAP_MIN, inside the day.
export function minuteAt(y, hourPx) {
  const minutes = Math.round(((y / hourPx) * 60) / SNAP_MIN) * SNAP_MIN;
  return Math.min(LAST, Math.max(0, minutes));
}

// The task's change for «on `day` at `minute`»: the start with that time, the way the «Когда?» window writes it
// (someday, deferred and inbox leave for a dated task).
export const taskMove = (task, day, minute, now = new Date()) => boxChange(task, 'scheduled', { now, date: day, time: clock(minute) });

const at = (day, minute) => { const [year, month, date] = day.split('-').map(Number); return new Date(year, month - 1, date, Math.floor(minute / 60), minute % 60); };
const DAY_END = 24 * 60;

// The body of PATCH /api/calendar/events/… for an event moved to `day` at `minute`: the same length, its title; an
// all-day one (dragged from the column) lasts an hour.
export function eventMove(event, day, minute) {
  const length = event.allDay ? 60 * 60_000 : Math.max(15 * 60_000, Date.parse(event.end) - Date.parse(event.start));
  const start = at(day, minute);
  return { title: event.title, allDay: false, start: start.toISOString(), end: new Date(start.getTime() + length).toISOString() };
}

// A thing's new span when its `edge` ('top' | 'bottom') is pulled to `minute`: the other edge stays, a quarter at least,
// inside the day.
export function resizeSpan(item, edge, minute) {
  if (edge === 'top') return { start: Math.max(0, Math.min(minute, item.end - SNAP_MIN)), end: item.end };
  return { start: item.start, end: Math.min(DAY_END, Math.max(minute, item.start + SNAP_MIN)) };
}

// A task stretched in the grid: its start at `start` and the estimate the length (the grid draws a task that long).
export const taskResize = (task, day, start, end, now = new Date()) => ({ ...taskMove(task, day, start, now), estimate_min: end - start });

// An event stretched: the same day, the new times.
export const eventResize = (event, day, start, end) => ({ title: event.title, allDay: false, start: at(day, start).toISOString(), end: at(day, Math.min(end, DAY_END)).toISOString() });

// A task dropped into the column without a time: the day stays, the time goes — the start's, else the due's (a due
// with a time keeps its day), else the old calendar block's day becomes the start.
export function taskUntime(task, day) {
  if (task.start?.date) return { start: { date: task.start.date, time: null } };
  if (String(task.due ?? '').includes('T')) return { due: dueDay(task) };
  return { start: { date: day, time: null } };
}

// An event dropped into the column without a time: all day on `day`.
export const eventUntime = (event, day) => ({ title: event.title, allDay: true, start: day, end: addDays(day, 1) });

// What the quick-add sheet starts with for a task at `day` and `minute`: «^7.12.2026 14:00» (quickparse.js).
export function taskPrefix(day, minute) {
  const [year, month, date] = day.split('-').map(Number);
  return `^${date}.${month}.${year} ${clock(minute)}`;
}

// A new event's hours at `minute`: an hour long, not past the day.
export const eventHours = (minute) => ({ from: clock(minute), to: clock(Math.min(24 * 60 - 1, minute + 60)) });
