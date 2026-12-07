// Google Calendar events in the boxes «Сегодня», «Завтра», «Запланировано» (web/boxevents.js, owner 2026-12-07).
// Events are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { eventsByDay, eventDays } from '../web/boxevents.js';

const now = new Date(2026, 11, 7, 9, 0); // Monday 2026-12-07, local
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).toISOString();
const timed = (title: string, day: number, hour: number) => ({ id: title, title, calendar: 'work', allDay: false, start: at(day, hour), end: at(day, hour + 1) });
const allDay = (title: string, start: string, end: string) => ({ id: title, title, calendar: 'work', allDay: true, start, end });
const titles = (map: Map<string, any[]>) => Object.fromEntries([...map.entries()].map(([day, items]) => [day, items.map((item) => item.event.title)]));

const events = [timed('Встреча', 7, 15), timed('Утро', 7, 8), allDay('Отпуск', '2026-12-07', '2026-12-09'), timed('Монтаж', 8, 10),
  timed('Склад', 11, 9), timed('Вчера', 6, 9)];

test('«Сегодня» — today\'s events, all-day first, then by time', () => {
  assert.deepEqual(titles(eventsByDay(events, 'today', now)), { '2026-12-07': ['Отпуск', 'Утро', 'Встреча'] });
});

test('«Завтра» — tomorrow\'s; an all-day event of several days is on each of them', () => {
  assert.deepEqual(titles(eventsByDay(events, 'tomorrow', now)), { '2026-12-08': ['Отпуск', 'Монтаж'] });
});

test('«Запланировано» — the days after tomorrow, by day; other boxes — none', () => {
  assert.deepEqual(titles(eventsByDay(events, 'scheduled', now)), { '2026-12-11': ['Склад'] });
  assert.equal(eventsByDay(events, 'next', now).size, 0);
  assert.equal(eventsByDay(null, 'today', now).size, 0);
});

test('an event\'s days and time', () => {
  assert.deepEqual(eventDays(timed('Встреча', 7, 15)), { keys: ['2026-12-07'], time: '15:00' });
  assert.deepEqual(eventDays(allDay('Отпуск', '2026-12-07', '2026-12-09')), { keys: ['2026-12-07', '2026-12-08'], time: null });
});
