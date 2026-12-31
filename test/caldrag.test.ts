// The calendar's editing in the grid, its arithmetic (web/caldrag.js, design 2026-12-07 stage 2). Made-up things.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { minuteAt, taskMove, eventMove, taskPrefix, eventHours } from '../web/caldrag.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { parseQuick } from '../web/quickparse.js';

test('the minute under a point: a 15-minute step, inside the day', () => {
  assert.equal(minuteAt(48 * 14, 48), 840);
  assert.equal(minuteAt(48 * 14 + 5, 48), 840, '6 minutes past rounds down to the quarter');
  assert.equal(minuteAt(48 * 14 + 14, 48), 855);
  assert.equal(minuteAt(-30, 48), 0);
  assert.equal(minuteAt(48 * 30, 48), 1425);
});

test('a task dropped on an hour gets that day and time; someday and deferred leave', () => {
  const now = new Date(2026, 11, 7, 9);
  assert.deepEqual(taskMove({ status: 'todo' }, '2026-12-09', 870, now), { start: { date: '2026-12-09', time: '14:30' } });
  assert.deepEqual(taskMove({ status: 'deferred', someday: true }, '2026-12-09', 600, now), { start: { date: '2026-12-09', time: '10:00' }, someday: false, status: 'todo' });
});

test('an event keeps its length; its title goes with it', () => {
  const event = { title: 'Встреча', start: new Date(2026, 11, 7, 10).toISOString(), end: new Date(2026, 11, 7, 11, 30).toISOString() };
  const body = eventMove(event, '2026-12-08', 840);
  assert.equal(body.title, 'Встреча');
  assert.equal(body.allDay, false);
  assert.equal(new Date(body.start).getHours(), 14);
  assert.equal(Date.parse(body.end) - Date.parse(body.start), 90 * 60_000);
});

test('the quick-add line reads back as that day and time; a new event is an hour long', () => {
  const prefix = taskPrefix('2026-12-10', 855);
  assert.equal(prefix, '^10.12.2026 14:15');
  assert.deepEqual(parseQuick(`${prefix} Позвонить поставщику`, { now: new Date(2026, 11, 7) }).start, { date: '2026-12-10', time: '14:15' });
  assert.deepEqual(eventHours(600), { from: '10:00', to: '11:00' });
  assert.deepEqual(eventHours(1410), { from: '23:30', to: '23:59' });
});

// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { resizeSpan, taskResize, eventResize, taskUntime, eventUntime } from '../web/caldrag.js';

test('an edge pulled: the other edge stays, at least a quarter, inside the day', () => {
  const item = { start: 600, end: 660 };
  assert.deepEqual(resizeSpan(item, 'top', 540), { start: 540, end: 660 });
  assert.deepEqual(resizeSpan(item, 'top', 700), { start: 645, end: 660 }, 'the top never passes the bottom');
  assert.deepEqual(resizeSpan(item, 'bottom', 750), { start: 600, end: 750 });
  assert.deepEqual(resizeSpan(item, 'bottom', 500), { start: 600, end: 615 });
  assert.deepEqual(resizeSpan(item, 'bottom', 2000), { start: 600, end: 1440 });
});

test('a task stretched gets its start and its estimate', () => {
  const now = new Date(2026, 11, 7, 9);
  assert.deepEqual(taskResize({ status: 'todo', start: { date: '2026-12-09', time: '10:00' } }, '2026-12-09', 570, 690, now),
    { start: { date: '2026-12-09', time: '09:30' }, estimate_min: 120 });
});

test('an event stretched keeps its day and title', () => {
  const event = { title: 'Встреча', start: new Date(2026, 11, 8, 10).toISOString(), end: new Date(2026, 11, 8, 11).toISOString() };
  const body = eventResize(event, '2026-12-08', 600, 735);
  assert.equal(body.allDay, false);
  assert.equal(new Date(body.start).getHours(), 10);
  assert.equal(Date.parse(body.end) - Date.parse(body.start), 135 * 60_000);
});

test('a task dropped without a time: the day stays, the time goes', () => {
  assert.deepEqual(taskUntime({ status: 'todo', start: { date: '2026-12-09', time: '10:00' } }, '2026-12-09'), { start: { date: '2026-12-09', time: null } });
  const due = new Date(2026, 11, 9, 15).toISOString();
  assert.deepEqual(taskUntime({ status: 'todo', due }, '2026-12-09'), { due: '2026-12-09' }, 'a due with a time keeps only its day');
});

test('an event dropped without a time is all day; an all-day one on an hour lasts an hour', () => {
  const event = { title: 'Встреча', start: new Date(2026, 11, 8, 10).toISOString(), end: new Date(2026, 11, 8, 11).toISOString() };
  assert.deepEqual(eventUntime(event, '2026-12-08'), { title: 'Встреча', allDay: true, start: '2026-12-08', end: '2026-12-09' });
  const body = eventMove({ title: 'Отпуск', allDay: true, start: '2026-12-08', end: '2026-12-09' }, '2026-12-08', 600);
  assert.equal(body.allDay, false);
  assert.equal(Date.parse(body.end) - Date.parse(body.start), 60 * 60_000);
});
