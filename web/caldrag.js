// The calendar's editing in the grid, its arithmetic (design 2026-12-07, stage 2): the minute under a point of the
// hour grid (a 15-minute step), the change that puts a task there, the new times of a dragged event, the line that
// opens the quick-add sheet with the day and the time. Pure — tested in node (test/caldrag.test.ts); calpress.js
// does the pointer work, calwire.js writes through the usual paths.
import { boxChange } from './boxes.js';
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

// The body of PATCH /api/calendar/events/… for a timed event moved to `day` at `minute`: the same length, its title.
export function eventMove(event, day, minute) {
  const length = Math.max(15 * 60_000, Date.parse(event.end) - Date.parse(event.start));
  const [year, month, date] = day.split('-').map(Number);
  const start = new Date(year, month - 1, date, Math.floor(minute / 60), minute % 60);
  return { title: event.title, allDay: false, start: start.toISOString(), end: new Date(start.getTime() + length).toISOString() };
}

// What the quick-add sheet starts with for a task at `day` and `minute`: «^7.12.2026 14:00» (quickparse.js).
export function taskPrefix(day, minute) {
  const [year, month, date] = day.split('-').map(Number);
  return `^${date}.${month}.${year} ${clock(minute)}`;
}

// A new event's hours at `minute`: an hour long, not past the day.
export const eventHours = (minute) => ({ from: clock(minute), to: clock(Math.min(24 * 60 - 1, minute + 60)) });
