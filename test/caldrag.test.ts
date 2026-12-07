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
