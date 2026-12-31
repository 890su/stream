// Checks the GTD boxes (CONCEPT.md §2.12): which box a task is in, moving by dates, the change a box makes, the box
// views and the «Когда?» window's day. Tasks are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxOf, boxChange, boxGroups, startDay } from '../web/boxes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { applyView, viewTitle, DEFAULT_VIEW } from '../web/viewstate.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { matchesFilter } from '../web/filters.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { changeFor, undoOf } from '../web/taskactions.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxOfDay } from '../web/whenpicker.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks } from '../web/taskfold.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxShortcuts } from '../web/viewpanel.js';

const now = new Date('2026-11-30T12:00:00');
const mine = { responsible: 'me', executors: ['me'] };
const t = (id: string, data: Record<string, unknown> = {}) => ({ id, title: id, status: 'todo', roles: mine, items: [], updatedAt: '2026-11-30T09:00:00Z', ...data });

test('a task is in one box, first rule wins', () => {
  const cases: [Record<string, unknown>, string | null][] = [
    [{}, 'next'],
    [{ status: 'inbox' }, 'inbox'],
    [{ unconfirmed: true, start: { date: '2026-11-30' } }, 'inbox'],
    [{ status: 'waiting' }, 'waiting'],
    [{ roles: { responsible: 'me', executors: ['tg:7'], controller: 'me' } }, 'control'],
    [{ someday: true }, 'someday'],
    [{ idea: true }, 'someday'],
    [{ status: 'doing', start: { date: '2026-12-09' } }, 'today'],
    [{ start: { date: '2026-11-30', time: '10:00' } }, 'today'],
    [{ start: { date: '2026-11-25' } }, 'today'],
    [{ due: '2026-11-28' }, 'today'],
    // No start: the due's day stands for it (owner 2026-12-07: «задачи на завтра не появляются в «Завтра»»).
    [{ due: '2026-12-01' }, 'tomorrow'],
    [{ due: '2026-12-01T15:00:00' }, 'tomorrow'],
    [{ due: '2026-12-02' }, 'scheduled'],
    [{ start: { date: '2026-12-05' }, due: '2026-12-01' }, 'scheduled'],
    [{ start: { date: '2026-12-01' } }, 'tomorrow'],
    [{ start: { date: '2026-12-05' } }, 'scheduled'],
    [{ status: 'deferred', remindAt: '2026-12-01T07:00:00Z' }, 'tomorrow'],
    [{ plan: { start: '2026-12-03T08:00:00Z', duration_min: 60 } }, 'scheduled'],
    [{ status: 'done', start: { date: '2026-11-30' } }, null],
    [{ status: 'cancelled' }, null],
  ];
  for (const [data, box] of cases) assert.equal(boxOf(t('x', data), now), box, JSON.stringify(data));
});

test('a scheduled task moves to tomorrow and today by itself', () => {
  const task = t('позвонить', { start: { date: '2026-12-02' } });
  assert.equal(boxOf(task, new Date('2026-11-30T23:59:00')), 'scheduled');
  assert.equal(boxOf(task, new Date('2026-12-01T00:01:00')), 'tomorrow');
  assert.equal(boxOf(task, new Date('2026-12-02T08:00:00')), 'today');
  assert.equal(boxOf(task, new Date('2026-12-09T08:00:00')), 'today'); // a start passed stays «Сегодня»
});

test('the change a box makes; empty when nothing changes', () => {
  assert.deepEqual(boxChange(t('a'), 'today', { now }), { start: { date: '2026-11-30', time: null } });
  assert.deepEqual(boxChange(t('a', { status: 'inbox' }), 'tomorrow', { now }), { start: { date: '2026-12-01', time: null }, status: 'todo' });
  assert.deepEqual(boxChange(t('a', { someday: true }), 'scheduled', { now, date: '2026-12-10', time: '09:30' }), { start: { date: '2026-12-10', time: '09:30' }, someday: false });
  assert.deepEqual(boxChange(t('a', { start: { date: '2026-12-10' } }), 'someday', { now }), { start: null, someday: true });
  assert.deepEqual(boxChange(t('a', { status: 'deferred', remindAt: '2026-12-01T07:00:00Z' }), 'next', { now }), { status: 'todo' });
  assert.deepEqual(boxChange(t('a', { status: 'waiting' }), 'next', { now }), { status: 'todo' });
  assert.deepEqual(boxChange(t('a'), 'waiting', { now }), { status: 'waiting' });
  assert.deepEqual(boxChange(t('a'), 'next', { now }), {});
  // Another day keeps the hour; a day from the window without «время» drops it.
  assert.deepEqual(boxChange(t('a', { start: { date: '2026-11-30', time: '15:00' } }), 'tomorrow', { now }), { start: { date: '2026-12-01', time: '15:00' } });
  assert.deepEqual(boxChange(t('a', { start: { date: '2026-11-30', time: '15:00' } }), 'scheduled', { now, date: '2026-12-07', time: null }), { start: { date: '2026-12-07', time: null } });
  // Applied, the change puts the task into that box.
  for (const box of ['today', 'tomorrow', 'scheduled', 'next', 'someday', 'waiting', 'inbox']) {
    const task = t('b', { status: 'inbox', start: { date: '2026-11-29' } });
    const change = boxChange(task, box, { now, date: '2026-12-12' });
    const after = { ...task, ...change };
    assert.equal(boxOf(after, now), box, box);
  }
});

test('«Отложить до…» writes a start, not deferred; «Вернуть» restores someday as a boolean', () => {
  assert.deepEqual(changeFor('defer', t('a', { status: 'inbox' }), '2026-12-04T09:00:00'), { start: { date: '2026-12-04', time: null }, status: 'todo' });
  assert.deepEqual(changeFor('defer', t('a'), '2026-12-04T09:00:00'), { start: { date: '2026-12-04', time: null } });
  assert.deepEqual(undoOf(t('a'), { someday: true, start: null }), { someday: false, start: null });
  assert.deepEqual(undoOf(t('a', { start: { date: '2026-12-04', time: null } }), { start: null }), { start: { date: '2026-12-04', time: null } });
});

test('start and someday fold from task changes', () => {
  const change = (id: string, ts: string, task: Record<string, unknown>) => ({ id, kind: 'task_change', ts, author: 'me', payload: { ref: { type: 'task', id: 'T' }, data: { task } } });
  const [task] = foldTasks([
    change('1', '2026-11-30T08:00:00Z', { op: 'create', title: 'Сайт' }),
    change('2', '2026-11-30T09:00:00Z', { op: 'update', start: { date: '2026-12-05', time: '10:00' } }),
    change('3', '2026-11-30T10:00:00Z', { op: 'update', someday: true, start: null }),
  ]);
  assert.equal(task.start, null);
  assert.equal(task.someday, true);
  assert.equal(boxOf(task, now), 'someday');
});

test('box views: counts, order, a person narrows, title, filter field box', () => {
  const tasks: any[] = [
    t('сегодня', { start: { date: '2026-11-30' } }),
    t('просрочено', { due: '2026-11-27' }),
    t('завтра', { start: { date: '2026-12-01' } }),
    t('позже', { start: { date: '2026-12-08' } }),
    t('раньше', { start: { date: '2026-12-03' } }),
    t('следующее', {}),
    t('команда', { roles: { responsible: 'tg:8', executors: ['tg:9'] } }),
    t('записано', { filed: true, start: { date: '2026-11-30' } }),
  ];
  const ids = (box: string) => applyView(tasks, { ...DEFAULT_VIEW, whose: 'all', box }, { now }).map((task: any) => task.id);
  assert.deepEqual(ids('today'), ['просрочено', 'сегодня']);
  assert.deepEqual(ids('scheduled'), ['сегодня', 'завтра', 'раньше', 'позже', 'просрочено'], 'everything dated (owner 2026-12-31); a due without a start sorts after the starts');
  assert.deepEqual(ids('tomorrow'), ['завтра', 'раньше'], 'tomorrow and the next days');
  assert.deepEqual(ids('next'), ['следующее']); // the team's task and a filed one are in no box of mine
  const mine = tasks.filter((task) => !task.filed && task.id !== 'команда');
  assert.equal(mine.filter((task) => boxOf(task, now) === 'today').length, 2);
  assert.equal(mine.filter((task) => boxOf(task, now) === 'scheduled').length, 2);
  assert.equal(boxShortcuts(tasks, { now, projects: [], people: [] }).find((item: any) => item.id === 'today').count, 2);
  assert.equal(viewTitle({ ...DEFAULT_VIEW, box: 'tomorrow' }), 'Завтра');
  assert.equal(matchesFilter(tasks[2], { all: [{ field: 'box', op: 'eq', value: 'tomorrow' }] }, { now }), true);
  assert.equal(matchesFilter(tasks[2], { all: [{ field: 'snoozed', op: 'eq', value: true }] }, { now }), true);
  assert.equal(matchesFilter(tasks[0], { all: [{ field: 'snoozed', op: 'eq', value: true }] }, { now }), false);
});

test('box groups', () => {
  const late = t('поздно', { start: { date: '2026-11-28' } });
  const today = t('сегодня', { start: { date: '2026-11-30', time: '15:00' } });
  assert.deepEqual(boxGroups([today, late], 'today', now).map((group: any) => [group.title, group.tasks.map((task: any) => task.id)]),
    [['Просрочено', ['поздно']], ['После полудня', ['сегодня']]]);
  // As in Doit.im's «Today»: ⚡ in work, then all day, before noon, after noon.
  const day = (id: string, extra: Record<string, unknown> = {}) => t(id, { start: { date: '2026-11-30', ...extra } });
  const split = boxGroups([day('утром', { time: '09:30' }), day('весь'), t('в работе', { status: 'doing', start: { date: '2026-11-30' } }), day('вечером', { time: '20:00' }), day('в полдень', { time: '12:00' })], 'today', now);
  assert.deepEqual(split.map((group: any) => [group.id, group.tasks.map((task: any) => task.id)]),
    [['box:now', ['в работе']], ['box:today', ['весь']], ['box:am', ['утром']], ['box:pm', ['вечером', 'в полдень']]]);
  assert.deepEqual(split.map((group: any) => group.title), ['⚡ Сейчас', 'Весь день', 'До полудня', 'После полудня']);
  const groups = boxGroups([t('b', { start: { date: '2026-12-09' } }), t('a', { start: { date: '2026-12-04' } }), t('c', { start: { date: '2026-12-04' } })], 'scheduled', now);
  assert.deepEqual(groups.map((group: any) => group.tasks.map((task: any) => task.id)), [['a', 'c'], ['b']]);
  const byDue = boxGroups([t('срок', { due: '2026-12-06' }), t('начало', { start: { date: '2026-12-04' } })], 'scheduled', now);
  assert.deepEqual(byDue.map((group: any) => group.tasks.map((task: any) => task.id)), [['начало'], ['срок']], 'a due-only task under its due day');
  assert.equal(boxGroups([], 'next', now), null);
  assert.equal(startDay(t('z')), null);
});

test('the «Когда?» window: a day picks its box', () => {
  assert.equal(boxOfDay('2026-11-29', now), 'today');
  assert.equal(boxOfDay('2026-11-30', now), 'today');
  assert.equal(boxOfDay('2026-12-01', now), 'tomorrow');
  assert.equal(boxOfDay('2026-12-02', now), 'scheduled');
});

// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { inBox, SOON_DAYS, BOXES } from '../web/boxes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { markNext } from '../web/projects.js';

// Owner 2026-12-31 (after Doit.im): a task may stand in several boxes.
const gave = { responsible: 'me', executors: ['tg:7'], controller: 'me' };
const boxesOf = (task: Record<string, unknown>) => BOXES.map((box: { id: string }) => box.id).filter((id: string) => inBox(task, id, now));

test('«Контроль» follows «Жду»: what I gave and check', () => {
  assert.deepEqual(BOXES.map((box: { id: string }) => box.id).slice(-2), ['waiting', 'control']);
  assert.deepEqual(boxesOf(t('a', { roles: gave })), ['control']);
  assert.deepEqual(boxesOf(t('a', { roles: gave, due: '2026-12-02' })), ['control'], 'given and not late: only «Контроль» (owner 2026-12-31)');
  assert.deepEqual(boxesOf(t('a', { roles: gave, due: '2026-11-28' })), ['today', 'scheduled', 'control'], 'given and late: in «Сегодня» and «Запланировано» too');
  assert.deepEqual(boxesOf(t('a', { roles: gave, start: { date: '2026-11-30' } })), ['control'], 'given, its day today: not late yet');
  assert.deepEqual(boxGroups([t('a', { roles: gave, due: '2026-11-28' })], 'today', now).map((group: any) => group.title), ['Просрочено']);
  assert.deepEqual(boxesOf(t('a', { roles: gave, status: 'review', share: { to: 'anna' } })), ['today', 'control'], 'done by them: my check is today');
  assert.deepEqual(boxesOf(t('a', { status: 'waiting' })), ['waiting'], '«Жду» — only what I wait for');
});

test('«Завтра» holds tomorrow and the days after it; late ones stay in «Сегодня»', () => {
  assert.equal(SOON_DAYS, 3);
  assert.deepEqual(boxesOf(t('a', { start: { date: '2026-12-01' } })), ['tomorrow', 'scheduled']);
  assert.deepEqual(boxesOf(t('a', { start: { date: '2026-12-03' } })), ['tomorrow', 'scheduled']);
  assert.deepEqual(boxesOf(t('a', { start: { date: '2026-12-04' } })), ['scheduled']);
  assert.deepEqual(boxesOf(t('a', { due: '2026-11-28' })), ['today', 'scheduled'], 'late: «Сегодня» and «Запланировано», not «Завтра»');
  const groups = boxGroups([t('a', { start: { date: '2026-12-02' } }), t('b', { due: '2026-12-01' })], 'tomorrow', now);
  assert.deepEqual(groups.map((group: any) => [group.title, group.tasks.map((task: any) => task.id)]), [['Завтра', ['b']], ['ср, 2 дек.', ['a']]]);
});

test('«Запланировано» — everything with a start or a due, late on top, then the days from today', () => {
  const tasks = [t('late', { due: '2026-11-20' }), t('today', { start: { date: '2026-11-30', time: '10:00' } }), t('later', { start: { date: '2026-12-10' } }), t('none')];
  assert.deepEqual(tasks.filter((task) => inBox(task, 'scheduled', now)).map((task) => task.id), ['late', 'today', 'later']);
  assert.deepEqual(boxGroups(tasks.slice(0, 3), 'scheduled', now).map((group: any) => group.title), ['Просрочено', 'Сегодня', 'чт, 10 дек.']);
  assert.equal(inBox(t('a', { status: 'inbox', due: '2026-12-01' }), 'scheduled', now), false, 'not yet sorted');
  assert.equal(inBox(t('a', { someday: true, due: '2026-12-01' }), 'scheduled', now), false);
});

test('«Следующие»: one task of each project — the first by the project order; tasks without a project all', () => {
  const project = { id: 'p', title: 'Сайт', kind: 'stream', status: 'active', parent: null, sections: [{ id: 's1', title: 'Первый' }, { id: 's2', title: 'Второй' }] };
  const tasks = [t('b', { project: 'p', section: 's2', order: 1 }), t('a2', { project: 'p', section: 's1', order: 2 }), t('a1', { project: 'p', section: 's1', order: 1 }),
    t('dated', { project: 'p', section: 's1', order: 0, start: { date: '2026-12-05' } }), t('free1'), t('free2')];
  markNext(tasks, [project], '2026-11-30');
  assert.deepEqual(tasks.filter((task) => inBox(task, 'next', now)).map((task) => task.id), ['a1', 'free1', 'free2']);
  assert.deepEqual(applyView(tasks, { box: 'next', whose: 'all', when: 'all', where: {}, all: true }, { now }).map((task: any) => task.id).sort(), ['a1', 'a2', 'b', 'free1', 'free2'], '«Все задачи проектов»');
  assert.deepEqual(applyView(tasks, { box: 'next', whose: 'all', when: 'all', where: {} }, { now }).map((task: any) => task.id).sort(), ['a1', 'free1', 'free2']);
});

test('the boxes of a view count a task in each box it stands in', () => {
  const tasks = [t('soon', { start: { date: '2026-12-01' } }), t('given', { roles: gave, due: '2026-12-05' })];
  const ids = (box: string) => applyView(tasks, { box, whose: 'all', when: 'all', where: {} }, { now }).map((task: any) => task.id);
  assert.deepEqual([ids('tomorrow'), ids('scheduled'), ids('control'), ids('waiting')], [['soon'], ['soon'], ['given'], []]);
});

// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { plannerDays } from '../web/dayplan.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskItem } from '../web/calitems.js';

test('the day plan and the calendar show a task I gave only when it is late', () => {
  const planned = t('given', { roles: gave, due: '2026-12-02' });
  const late = t('late', { roles: gave, due: '2026-11-28' });
  const plan = plannerDays([planned, late, t('mine', { due: '2026-12-02' })], { now, days: 4 });
  assert.deepEqual([plan.overdue.map((item: any) => item.task.id), plan.days.flatMap((day: any) => day.items.map((item: any) => item.task.id))], [['late'], ['mine']]);
  assert.equal(taskItem(planned, '2026-12-02', now), null);
  assert.equal(taskItem(late, '2026-11-30', now)?.late, true, 'late: on today, marked late');
});

test('«Контроль» counts the late ones apart, for a red number beside the count', () => {
  const tasks = [t('given', { roles: gave, due: '2026-12-05' }), t('late1', { roles: gave, due: '2026-11-28' }), t('late2', { roles: gave, start: { date: '2026-11-29' } }), t('mine', { due: '2026-11-20' })];
  const shortcuts = boxShortcuts(tasks, { now });
  const control = shortcuts.find((box: { id: string }) => box.id === 'control');
  assert.deepEqual([control.count, control.late], [3, 2]);
  assert.equal(shortcuts.find((box: { id: string }) => box.id === 'today').late, undefined, 'only «Контроль» has it');
});
