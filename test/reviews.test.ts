// The morning planning and the weekly review (owner 2026-12-07, GTD spec §6.6). Texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldAllReviews, morningDue, weekDue, mondayOf } from '../web/reviews.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldReviews } from '../web/dayreview.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { inboxTasks, todayTasks, freeMinutes, fitLine, morningRecord } from '../web/morningreview.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { lacksNext, waitingSince, weekData, weekRecord } from '../web/weekreview.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { listMenuItems } from '../web/listmenu.js';
import { temporaryStore } from './helpers.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';

const event = (review: Record<string, unknown>, ts: string): JournalEvent => ({
  id: crypto.randomUUID(), schema_version: 1, source: 'app', author: 'me', ts, kind: 'day_review', payload: { data: { review } },
});
const mine = { author: 'me', responsible: 'me', executors: ['me'] };
const config = { evening_at: '20:00', morning_at: '08:00', week_day: 5, week_at: '16:00' };
// 2026-12-07 is a Monday; 2026-12-11 a Friday.
const day = (date: number, hour: number, minute = 0) => new Date(2026, 11, date, hour, minute);

test('the parts are kept apart: a morning or weekly review never stands for the evening one', () => {
  const events = [
    event({ day: '2026-12-07', part: 'morning', sorted: 2 }, '2026-12-07T07:30:00Z'),
    event({ day: '2026-12-07', part: 'morning', sorted: 3 }, '2026-12-07T08:30:00Z'),
    event({ day: '2026-12-07', part: 'week', projects: 1 }, '2026-12-11T15:00:00Z'),
  ];
  const all = foldAllReviews(events);
  assert.equal(all.get('morning|2026-12-07').sorted, 3, 'the newest wins');
  assert.equal(all.get('week|2026-12-07').projects, 1);
  assert.equal(foldReviews(events).size, 0, 'the evening fold skips the other parts');
});

test('the morning planning is due from the morning to the evening until today has one', () => {
  assert.equal(morningDue(new Map(), day(7, 7, 59), config), false);
  assert.equal(morningDue(new Map(), day(7, 8), config), true);
  assert.equal(morningDue(new Map(), day(7, 20), config), false, 'the evening is the evening review\'s');
  assert.equal(morningDue(new Map([['morning|2026-12-07', {}]]), day(7, 9), config), false);
});

test('the weekly review is due from Friday 16:00 to Sunday, until the week has one', () => {
  assert.equal(mondayOf(day(13, 12)), '2026-12-07', 'Sunday belongs to the week before');
  assert.equal(mondayOf(day(7, 12)), '2026-12-07');
  assert.equal(weekDue(new Map(), day(10, 18), config), false, 'Thursday');
  assert.equal(weekDue(new Map(), day(11, 15), config), false, 'Friday before the time');
  assert.equal(weekDue(new Map(), day(11, 16), config), true);
  assert.equal(weekDue(new Map(), day(13, 9), config), true, 'still due on Sunday');
  assert.equal(weekDue(new Map([['week|2026-12-07', {}]]), day(12, 9), config), false);
  assert.equal(weekDue(new Map([['week|2026-12-07', {}]]), day(18, 17), config), true, 'a new week');
});

test('the free time: the working day from now, minus the timed events, overlaps once, all-day events free', () => {
  const now = day(7, 8);
  const events = [
    { start: day(7, 10).toISOString(), end: day(7, 11).toISOString(), allDay: false },
    { start: day(7, 10, 30).toISOString(), end: day(7, 12).toISOString(), allDay: false },
    { start: day(7, 17).toISOString(), end: day(7, 19).toISOString(), allDay: false },
    { start: '2026-12-07', end: '2026-12-08', allDay: true },
  ];
  assert.equal(freeMinutes([], now, ['09:00', '18:00']), 540);
  assert.equal(freeMinutes(events, now, ['09:00', '18:00']), 540 - 120 - 60);
  assert.equal(freeMinutes(events, day(7, 11), ['09:00', '18:00']), 420 - 60 - 60, 'from now on');
  assert.equal(freeMinutes(events, day(7, 19), ['09:00', '18:00']), 0, 'after work');
  assert.equal(fitLine({ estimate: 300, unestimated: 1 }, 180), 'Оценка 5 ч · свободно 3 ч · больше свободного на 2 ч · без оценки 1');
  assert.equal(fitLine({ estimate: 0, unestimated: 0 }, 60), 'Без оценок · свободно 1 ч');
});

test('the morning lists: «Входящие» oldest first, my «Сегодня»; the record', () => {
  const now = day(7, 8);
  const tasks = [
    { id: 'b', title: 'Позже', status: 'inbox', roles: mine, items: [], createdAt: '2026-12-06T10:00:00Z' },
    { id: 'a', title: 'Раньше', status: 'todo', unconfirmed: true, roles: mine, items: [], createdAt: '2026-12-05T10:00:00Z' },
    { id: 't', title: 'Сегодня', status: 'todo', start: { date: '2026-12-07', time: null }, estimate_min: 60, roles: mine, items: [] },
    { id: 'x', title: 'В корзине', status: 'inbox', trashed: true, roles: mine, items: [] },
  ];
  assert.deepEqual(inboxTasks(tasks, now).map((task: { id: string }) => task.id), ['a', 'b']);
  assert.deepEqual(todayTasks(tasks, now).map((task: { id: string }) => task.id), ['t']);
  assert.deepEqual(morningRecord({ day: '2026-12-07', sorted: 2, today: 1, estimate: 60, free: 300 }),
    { day: '2026-12-07', part: 'morning', sorted: 2, today: 1, estimate_min: 60, free_min: 300 });
});

test('the week: projects without a next step, long waits, someday, idle goals', () => {
  const now = day(11, 17);
  const sections = [{ id: 's-next', role: 'next' }, { id: 's-ideas', role: 'ideas' }];
  const projects = [
    { id: 'p1', title: 'Сайт', kind: 'goal', status: 'active', sections, goal: 'g1' },
    { id: 'p2', title: 'Склад', kind: 'goal', status: 'active', sections },
    { id: 'p3', title: 'Поток', kind: 'stream', status: 'active', sections: [] },
    { id: 'p4', title: 'Потом', kind: 'goal', status: 'active', someday: true, sections },
  ];
  const goals = [{ id: 'g1', title: 'Рост', status: 'active' }, { id: 'g2', title: 'Здоровье', status: 'active' }, { id: 'g3', title: 'Старое', status: 'done' }];
  const tasks = [
    { id: 'n', title: 'Шаг склада', status: 'todo', project: 'p2', section: 's-next', roles: mine, items: [], history: [] },
    { id: 'w1', title: 'Ответ поставщика', status: 'waiting', roles: mine, items: [], createdAt: '2026-11-01T10:00:00Z',
      history: [{ ts: '2026-11-01T10:00:00Z', change: { op: 'create' } }, { ts: '2026-12-01T10:00:00Z', change: { status: 'waiting' } }] },
    { id: 'w2', title: 'Свежее ожидание', status: 'waiting', roles: mine, items: [], createdAt: '2026-12-10T10:00:00Z', history: [] },
    { id: 's', title: 'Выучить польский', status: 'todo', someday: true, roles: mine, items: [], createdAt: '2026-10-01T10:00:00Z', history: [] },
  ];
  assert.equal(lacksNext(projects[0], tasks, '2026-12-11'), true);
  assert.equal(lacksNext(projects[1], tasks, '2026-12-11'), false);
  assert.equal(lacksNext(projects[2], tasks, '2026-12-11'), false, 'a stream has no next step to lack');
  assert.equal(lacksNext(projects[3], tasks, '2026-12-11'), false, 'not begun');
  assert.equal(waitingSince(tasks[1]), '2026-12-01T10:00:00Z');
  const data = weekData({ tasks, projects, goals, now, waitingDays: 7 });
  assert.equal(data.week, '2026-12-07');
  assert.deepEqual(data.stale.map((project: { id: string }) => project.id), ['p1']);
  assert.deepEqual(data.waiting.map((row: { task: { id: string }; days: number }) => [row.task.id, row.days]), [['w1', 10]]);
  assert.deepEqual(data.someday.map((task: { id: string }) => task.id), ['s']);
  assert.deepEqual(data.idle.map((goal: { id: string }) => goal.id), ['g2'], 'g1 has an active project; g3 is done');
  assert.deepEqual(weekRecord(data, ' Неплохо '), { day: '2026-12-07', part: 'week', projects: 1, waiting: 1, someday: 1, goals: 1, note: 'Неплохо' });
});

test('the list menu offers the weekly review', () => {
  const items = listMenuItems({ onGroup: () => {}, onTag: () => {}, onClearTags: () => {}, onWeek: () => {} });
  assert.ok(items.some((item: { label: string }) => item.label === 'Обзор недели'));
  assert.deepEqual(listMenuItems({ onGroup: () => {}, onMorning: () => {}, onReview: () => {} }).slice(-2).map((item: { label: string }) => item.label), ['План на день', 'Обзор дня']);
});

test('the journal takes the morning and weekly reviews without a rating, the evening one needs it', () => {
  const storage = temporaryStore();
  try {
    assert.equal(storage.store.appendEvent(event({ day: '2026-12-07', part: 'morning', sorted: 2, today: 3, estimate_min: 120, free_min: 300 }, '2026-12-07T08:00:00Z')).created, true);
    assert.equal(storage.store.appendEvent(event({ day: '2026-12-07', part: 'week', projects: 1, note: 'ок' }, '2026-12-11T16:00:00Z')).created, true);
    assert.throws(() => storage.store.appendEvent(event({ day: '2026-12-07' }, '2026-12-07T20:00:00Z')), /оценка/);
    assert.throws(() => storage.store.appendEvent(event({ day: '2026-12-07', part: 'noon' }, '2026-12-07T12:00:00Z')));
  } finally { storage.cleanup(); }
});
