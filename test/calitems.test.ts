// The calendar's things of a day: my tasks and Google events in one shape (web/calitems.js, design 2026-12-07).
// Tasks and events are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { dayItems, taskItem, taskWhen } from '../web/calitems.js';

const now = new Date(2026, 11, 8, 9, 0); // Tuesday 2026-12-08, local
const mine = { responsible: 'me', executors: ['me'] };
const t = (id: string, data: Record<string, unknown> = {}) => ({ id, title: id, status: 'todo', roles: mine, items: [], ...data });
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const ids = (list: any[]) => list.map((item) => item.id);

test('a task\'s day and time: the start, else the due with its time', () => {
  assert.deepEqual(taskWhen(t('a', { start: { date: '2026-12-08', time: '09:30' } })), { day: '2026-12-08', start: 570 });
  assert.deepEqual(taskWhen(t('b', { due: '2026-12-08T15:00' })), { day: '2026-12-08', start: 900 });
  assert.deepEqual(taskWhen(t('c', { due: '2026-12-09' })), { day: '2026-12-09', start: null });
  assert.equal(taskWhen(t('d')), null);
});

test('timed tasks in the grid with their estimate, untimed ones beside it', () => {
  const day = dayItems({ tasks: [t('утро', { start: { date: '2026-12-08', time: '09:00' }, estimate_min: 120 }), t('весь', { start: { date: '2026-12-08' } }),
    t('поздно', { start: { date: '2026-12-08', time: '23:30' }, estimate_min: 60 }), t('без оценки', { due: '2026-12-08T15:00' })], day: '2026-12-08', now });
  assert.deepEqual(day.timed.map((item: any) => [item.id, item.start, item.end]), [['утро', 540, 660], ['без оценки', 900, 930], ['поздно', 1410, 1440]]);
  assert.deepEqual(ids(day.untimed), ['весь']);
});

test('today also shows the late and the in-work ones; another day does not', () => {
  const tasks = [t('просрочено', { due: '2026-12-05' }), t('в работе', { status: 'doing' }), t('сегодня', { start: { date: '2026-12-08' } })];
  const today = dayItems({ tasks, day: '2026-12-08', now });
  assert.deepEqual(ids(today.untimed), ['просрочено', 'в работе', 'сегодня']);
  assert.equal(today.untimed[0].late, true);
  assert.deepEqual(ids(dayItems({ tasks, day: '2026-12-09', now }).untimed), []);
});

test('a closed task on the day it was closed; not mine, unconfirmed, trashed — not shown', () => {
  const closed = t('сделано', { status: 'done', start: { date: '2026-12-01' }, doneAt: local(8, 11) });
  assert.equal(taskItem(closed, '2026-12-08', now).done, true);
  assert.equal(taskItem(closed, '2026-12-01', now), null);
  for (const data of [{ roles: { responsible: 'tg:7', executors: ['tg:7'] } }, { unconfirmed: true }, { trashed: true }]) {
    assert.equal(taskItem(t('x', { start: { date: '2026-12-08' }, ...data }), '2026-12-08', now), null, JSON.stringify(data));
  }
});

test('events: all-day on each of its days, timed on the day it starts, cut at midnight', () => {
  const events = [{ id: 'e1', calendar: 'w', title: 'Отпуск', allDay: true, start: '2026-12-07', end: '2026-12-09' },
    { id: 'e2', calendar: 'w', title: 'Ночная смена', allDay: false, start: local(8, 23), end: local(9, 1) },
    { id: 'e3', calendar: 'w', title: 'Встреча', allDay: false, start: local(8, 10), end: local(8, 11, 30) }];
  const day = dayItems({ events, day: '2026-12-08', now, calendars: new Map([['w', 'Работа']]) });
  assert.deepEqual(ids(day.allDay), ['w/e1']);
  assert.deepEqual(day.timed.map((item: any) => [item.title, item.start, item.end]), [['Встреча', 600, 690], ['Ночная смена', 1380, 1440]]);
  assert.equal(day.timed[0].calendar, 'Работа');
  assert.deepEqual(ids(dayItems({ events, day: '2026-12-09', now }).timed), [], 'the night shift is on the day it starts');
});
