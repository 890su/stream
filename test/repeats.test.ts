// The schedule of a repeating task (web/repeats.js), the next task it makes (src/tasks/repeat.ts), and a move of one time. Made-up tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { nextOccurrence } from '../src/tasks/repeat.ts';
import { instantOf, wallOf, dueDayOf } from '../src/tasks/zones.ts';
import { foldTasks, type Task } from '../src/tasks/fold.ts';
import { taskEvent, textEvent, world, type Any } from './shareworld.ts';
// @ts-expect-error Buildless client module.
import { nextDay, repeatWords, carriedRepeat, weekdayOf } from '../web/repeats.js';
// @ts-expect-error Buildless client module.
import { settledMove, dateMove, onceChange, allChange } from '../web/repeatmove.js';
// @ts-expect-error Buildless client module.
import { repeatOf } from '../web/editorrepeat.js';

test('the next day: steps, weekdays, the date, the last day, the second Tuesday, the end', () => {
  const cases: [Any, string, string, string | null][] = [
    [{ every: 'day', n: 1 }, '2026-12-07', '2026-12-14', '2026-12-15'], // nobody closed it for a week: no pile
    [{ every: 'day', n: 3 }, '2026-12-07', '2026-12-14', '2026-12-16'],
    [{ every: 'week', n: 1 }, '2026-12-11', '2026-12-09', '2026-12-18'], // closed before its day
    [{ every: 'week', n: 1, days: [1, 2, 3, 4, 5] }, '2026-12-11', '2026-12-11', '2026-12-14'], // Friday → Monday
    [{ every: 'week', n: 1, days: [1, 4] }, '2026-12-14', '2026-12-14', '2026-12-17'],
    [{ every: 'week', n: 2, days: [1, 4] }, '2026-12-17', '2026-12-17', '2026-12-28'], // the week between is passed over
    [{ every: 'week', n: 2, days: [1] }, '2026-12-14', '2026-12-30', '2027-01-11'],
    [{ every: 'month', n: 1 }, '2026-01-31', '2026-01-31', '2026-02-28'],
    [{ every: 'month', n: 1, day: 31 }, '2026-02-28', '2026-02-28', '2026-03-31'], // the cut date comes back
    [{ every: 'month', n: 1, last_day: true }, '2028-01-31', '2028-01-31', '2028-02-29'],
    [{ every: 'month', n: 1, nth: { week: 2, day: 2 } }, '2026-12-08', '2026-12-08', '2027-01-12'],
    [{ every: 'month', n: 1, nth: { week: -1, day: 5 } }, '2026-12-25', '2026-12-25', '2027-01-29'],
    [{ every: 'month', n: 1, nth: { week: 2, day: 2 } }, '2026-12-01', '2026-12-01', '2026-12-08'], // first set on another day
    [{ every: 'month', n: 3 }, '2026-01-15', '2026-12-14', '2027-01-15'],
    [{ every: 'year', n: 1 }, '2028-02-29', '2028-02-29', '2029-02-28'],
    [{ every: 'year', n: 1, day: 29 }, '2031-02-28', '2031-02-28', '2032-02-29'],
    [{ every: 'week', n: 1, until: '2026-12-20' }, '2026-12-14', '2026-12-14', null],
    [{ every: 'week', n: 1, until: '2026-12-21' }, '2026-12-14', '2026-12-14', '2026-12-21'],
  ];
  for (const [repeat, base, after, expected] of cases) assert.equal(nextDay(repeat, base, after), expected, `${JSON.stringify(repeat)} ${base} ${after}`);
  assert.deepEqual([weekdayOf('2026-12-14'), weekdayOf('2026-12-20')], [1, 7]);
  assert.deepEqual(carriedRepeat({ every: 'month', n: 1, from: '2026-01-31' }, '2026-01-31'), { every: 'month', n: 1, day: 31 });
});

test('the repeat in words; the window makes only what its mode means', () => {
  const words = (repeat: Any) => repeatWords(repeat);
  assert.deepEqual([words({ every: 'week', n: 1, days: [5, 1, 2, 3, 4] }), words({ every: 'week', n: 1, days: [3, 1] }), words({ every: 'week', n: 2, days: [1] }),
    words({ every: 'month', n: 1, nth: { week: 2, day: 2 } }), words({ every: 'month', n: 1, nth: { week: -1, day: 5 } }), words({ every: 'month', n: 1, last_day: true }), words({ every: 'day', n: 1, until: '2026-12-31' })],
  ['По будням', 'По пн, ср', 'Каждые 2 нед.: пн', 'Ежемесячно во второй вторник', 'Ежемесячно в последнюю пятницу', 'Ежемесячно в последний день', 'Ежедневно до 31.12.2026']);
  assert.deepEqual(repeatOf({ every: 'week', n: '250', days: [3, 1], rule: 'nth' }), { every: 'week', n: 99, days: [1, 3] });
  assert.deepEqual(repeatOf({ every: 'month', n: '', days: [3], rule: 'nth', week: '-1', weekday: '5', until: '2027-01-01' }), { every: 'month', n: 1, nth: { week: -1, day: 5 }, until: '2027-01-01' });
});

const base: Task = { id: 't1', title: 'Обход серверной', status: 'done', roles: { author: 'me', responsible: 'me', executors: ['me'], controller: null, watchers: [], counterparty: 'tg:7', members: ['tel:+48600100200'] },
  items: [], assignee: 'me', filed: false, messages: [], owner_titled: true, created_by: 'me', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-14T10:00:00Z' } as unknown as Task;

test('the next task keeps the start with its hour, the priority, the context, the tags, the goal, the estimate, the reminders and the people', () => {
  const next = nextOccurrence({ ...base, start: { date: '2026-12-11', time: '09:00' }, due: '2026-12-12', priority: 3, context: 'c1', tags: ['сервер'], goal: 'g1', estimate_min: 50, counterparty: 'k1',
    reminders: [{ id: 'a', before_min: 60, of: 'start' }, { id: 'b', at: '2026-12-11T07:30:00.000Z' }], repeat: { every: 'week', n: 1, days: [1, 2, 3, 4, 5] } } as Task, new Date('2026-12-11T15:00:00Z'))!;
  assert.deepEqual([next.start, next.due], [{ date: '2026-12-14', time: '09:00' }, '2026-12-15'], 'the due keeps its distance from the start');
  assert.deepEqual([next.priority, next.context, next.tags_add, next.goal, next.estimate_min, next.counterparty, next.repeat_of], [3, 'c1', ['сервер'], 'g1', 50, 'k1', 't1']);
  assert.deepEqual(next.reminders, [{ id: 'a', before_min: 60, of: 'start' }, { id: 'b', at: '2026-12-14T07:30:00.000Z' }]);
  assert.deepEqual(next.roles, base.roles);
  assert.equal(nextOccurrence({ ...base, start: { date: '2026-12-14' }, repeat: { every: 'week', n: 1, until: '2026-12-18' } } as Task, new Date('2026-12-14T10:00:00Z')), null);
});

test('a due with a time keeps its hour on the wall when the clocks change; the day is the person\'s', () => {
  const due = (at: string, zone: string, closed: string) => nextOccurrence({ ...base, due: at, repeat: { every: 'week', n: 1 } } as Task, new Date(closed), zone)!.due;
  assert.equal(due('2026-10-23T16:00:00.000Z', 'Europe/Warsaw', '2026-10-23T17:00:00Z'), '2026-10-30T17:00:00.000Z', '18:00 before and after');
  assert.equal(due('2026-10-23T16:00:00.000Z', 'Europe/Minsk', '2026-10-23T17:00:00Z'), '2026-10-30T16:00:00.000Z', 'Minsk does not change its clocks');
  assert.deepEqual(wallOf(instantOf('2026-03-29', '02:30')), ['2026-03-29', '03:30'], 'an hour that does not exist is read an hour later');
  assert.equal(new Date(instantOf('2026-12-14', '09:00')).toISOString(), '2026-12-14T08:00:00.000Z');
  assert.deepEqual([dueDayOf('2026-12-13T23:30:00.000Z'), dueDayOf('2026-12-14'), dueDayOf('когда-то'), dueDayOf(null)], ['2026-12-14', '2026-12-14', null, null]);
});

test('moved once, the row stays where it was; moved for good, it goes along', () => {
  const task = { title: 'x', status: 'todo', start: { date: '2026-12-14', time: '09:00' }, repeat: { every: 'week', n: 1 } };
  const change = { start: { date: '2026-12-17', time: '09:00' } };
  assert.equal(settledMove(task, change), null, 'asked');
  const move = dateMove(task, change);
  assert.deepEqual(onceChange(task, change, move).repeat, { every: 'week', n: 1, from: '2026-12-14' });
  assert.deepEqual(allChange({ ...task, repeat: { every: 'week', n: 1, days: [1] } }, change, move).repeat, { every: 'week', n: 1, days: [4] });
  const after = (repeat: Any) => (nextOccurrence({ ...base, start: change.start, repeat } as Task, new Date('2026-12-17T12:00:00Z'))!.start as Any).date;
  assert.deepEqual([after(onceChange(task, change, move).repeat), after(allChange(task, change, move).repeat)], ['2026-12-21', '2026-12-24']);
  // Back on its own day — as if never moved. Weekdays and a daily repeat are not asked about; nor is a change that moves nothing.
  const moved = { ...task, ...change, repeat: { every: 'week', n: 1, from: '2026-12-14' } };
  assert.deepEqual(onceChange(moved, { start: task.start }, dateMove(moved, { start: task.start })).repeat, { every: 'week', n: 1 });
  assert.deepEqual(settledMove({ ...task, repeat: { every: 'day', n: 1 } }, change).repeat, { every: 'day', n: 1, from: '2026-12-14' });
  assert.deepEqual(settledMove(task, { start: null, someday: true }).repeat, { every: 'week', n: 1, from: '2026-12-14' }, 'put off without a day');
  assert.deepEqual(settledMove(task, { priority: 2 }), { priority: 2 });
  assert.deepEqual(settledMove(task, { status: 'done' }), { status: 'done' });
});

test('both apps: the owner\'s and a person\'s repeat goes on by the same rules; the linked note goes along, the comment stays', () => world(async (w) => {
  const anna = await w.person('Анна');
  for (const [user, store] of [[w.owner, w.store], [anna, w.spaces.of(anna.id).store]] as const) {
    const id = randomUUID();
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const note = { ...textEvent('Ключ от щита у охраны'), ts: hourAgo };
    const old = { ...textEvent('Схема стойки'), ts: hourAgo };
    const comment = textEvent('Сегодня сделал быстрее');
    for (const event of [note, old, comment]) assert.equal((await user.put(event)).status, 201);
    assert.equal((await user.put(taskEvent(id, { op: 'create', title: 'Обход', status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'], members: ['tel:+48600100200'] }, start: { date: '2026-12-14', time: '09:00' },
      repeat: { every: 'week', n: 1, days: [1, 2, 3, 4, 5] }, reminders: [{ id: 'a', before_min: 15, of: 'start' }] }))).status, 201);
    await user.change(id, { add: [note.id], keep: [note.id] });
    await user.change(id, { add: [old.id] }); // linked before `keep` was there
    await user.change(id, { add: [comment.id] });
    assert.equal((await user.change(id, { status: 'done' })).status, 201);
    const next = foldTasks(store.triage.taskEvents()).find((task) => task.repeat_of === id)!;
    assert.deepEqual([next.start?.time, weekdayOf(next.start!.date) <= 5, next.reminders, next.roles.members], ['09:00', true, [{ id: 'a', before_min: 15, of: 'start' }], ['tel:+48600100200']]);
    assert.deepEqual(next.messages.sort(), [note.id, old.id].sort());
    assert.equal(foldTasks(store.triage.taskEvents(id))[0]!.messages.length, 3, 'the closed one keeps everything');
  }
}));
