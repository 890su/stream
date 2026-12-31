// The calendar's layout of overlapping things, its moves by gestures and the box it opens from
// (web/callayout.js, web/calnav.js, web/calmode.js; design 2026-12-07).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { layoutTimed } from '../web/callayout.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { move, weekDays, mondayOf, weekHead, dayHead } from '../web/calnav.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxStartDay, hasCalendar } from '../web/calmode.js';

const thing = (id: string, start: number, end: number) => ({ id, start, end });
const cols = (items: any[]) => layoutTimed(items).map((entry: any) => [entry.item.id, entry.col, entry.cols]);

test('layout: apart — one column; overlapping — side by side; a free column is taken again', () => {
  assert.deepEqual(cols([thing('a', 540, 600), thing('b', 600, 660)]), [['a', 0, 1], ['b', 0, 1]]);
  assert.deepEqual(cols([thing('a', 540, 660), thing('b', 600, 700)]), [['a', 0, 2], ['b', 1, 2]]);
  assert.deepEqual(cols([thing('a', 540, 600), thing('b', 550, 720), thing('c', 610, 640)]), [['a', 0, 2], ['b', 1, 2], ['c', 0, 2]]);
  const [short] = layoutTimed([thing('s', 600, 605)]);
  assert.equal(short.height, 20, 'a short thing keeps room for its title');
});

test('moves: day ↕ by a day, week ↕ by a week, day ↔ week, today, a picked day', () => {
  const day = { view: 'day', day: '2026-12-08' };
  assert.deepEqual(move(day, 'up', '2026-12-07'), { view: 'day', day: '2026-12-09' });
  assert.deepEqual(move(day, 'down', '2026-12-07'), { view: 'day', day: '2026-12-07' });
  assert.deepEqual(move(day, 'toWeek', '2026-12-07'), { view: 'week', day: '2026-12-08' });
  assert.deepEqual(move(day, 'toDay', '2026-12-07'), day, 'already a day');
  const week = { view: 'week', day: '2026-12-08' };
  assert.deepEqual(move(week, 'up', '2026-12-07'), { view: 'week', day: '2026-12-15' });
  assert.deepEqual(move(week, 'down', '2026-12-07'), { view: 'week', day: '2026-12-01' });
  assert.deepEqual(move(week, 'toDay', '2026-12-07'), { view: 'day', day: '2026-12-08' });
  assert.deepEqual(move(week, 'today', '2026-12-07'), { view: 'week', day: '2026-12-07' });
  assert.deepEqual(move(week, { pick: '2026-12-11' }, '2026-12-07'), { view: 'day', day: '2026-12-11' });
});

test('weeks start on Monday, across a year; titles', () => {
  assert.equal(mondayOf('2026-12-06'), '2026-11-30', 'a Sunday belongs to the week before');
  assert.deepEqual(weekDays('2026-12-31'), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  assert.equal(weekHead('2026-12-08'), '7–13 дек');
  assert.equal(weekHead('2026-12-30'), '28 дек – 3 янв');
  assert.equal(dayHead('2026-12-08'), 'Вт, 8 дек');
});

test('the box a calendar opens from', () => {
  const now = new Date(2026, 11, 8, 9);
  assert.equal(boxStartDay('today', now), '2026-12-08');
  assert.equal(boxStartDay('tomorrow', now), '2026-12-09');
  assert.equal(boxStartDay('scheduled', now), '2026-12-08', 'everything dated is planned: from today (owner 2026-12-31)');
  assert.equal(hasCalendar('next'), false);
});
