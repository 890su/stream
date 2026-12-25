// Each list keeps its own view (task views design §2–§4, §7, stage 2): the fold of `view_change`, the defaults and
// unknown values, the matrix of «Следующие», «Когда-нибудь» by years and goals, what a drop writes, the task beside
// its list. Both servers take the new event and field. Made-up tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
// @ts-expect-error Buildless client module.
import { foldViews, featuresOff, listView, listIdOf, viewsOfList } from '../web/listviews.js';
// @ts-expect-error Buildless client module.
import { matrixGroups, yearGroups, yearKey, goalGroups, dropChange, viewGroups } from '../web/horizons.js';
// @ts-expect-error Buildless client module.
import { boxChange, boxOf } from '../web/boxes.js';
// @ts-expect-error Buildless client module.
import { sideFits, neighbour } from '../web/sidetask.js';
// @ts-expect-error Buildless client module.
import { SHARE_FIELDS } from '../web/sharefields.js';
import { taskEvent, world, type Any } from './shareworld.ts';

const mine = { author: 'me', responsible: 'me', executors: ['me'], controller: null, watchers: [], counterparty: null, members: [] };
const t = (id: string, data: Record<string, unknown> = {}): any => ({ id, title: id, status: 'todo', roles: mine, items: [], messages: [], ...data });
const viewEvent = (id: string, view: Any, ts: string) => ({ id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts, kind: 'view_change', payload: { ref: { type: 'view', id }, data: { view } } });
const known = { groups: ['due', 'priority', 'context'], orders: ['manual', 'due', 'title'] };

test('a list remembers its view, grouping and order field by field; the last change wins', () => {
  const views = foldViews([
    viewEvent('box:next', { view: 'list', group: 'context' }, '2026-12-15T10:00:00Z'),
    viewEvent('box:next', { order: 'title' }, '2026-12-15T10:02:00Z'),
    viewEvent('box:next', { view: 'matrix' }, '2026-12-15T10:01:00Z'),
    viewEvent('box:someday', { view: 'goals' }, '2026-12-15T10:00:00Z'),
  ]);
  assert.deepEqual(views.get('box:next'), { view: 'matrix', group: 'context', order: 'title' });
  const next = listView(views, 'box:next', known);
  assert.deepEqual([next.view, next.group, next.order, next.views], ['matrix', 'context', 'title', ['matrix', 'list']]);
  // «Следующие» and «Когда-нибудь» do not touch each other.
  assert.deepEqual([listView(views, 'box:someday', known).view, listView(views, 'box:someday', known).group], ['goals', null]);
});

test('defaults first; an unknown or unfit value reads as the default', () => {
  const empty = new Map();
  assert.equal(listView(empty, 'box:next', known).view, 'matrix');
  assert.equal(listView(empty, 'box:someday', known).view, 'years');
  assert.equal(listView(empty, 'box:today', known).view, 'list');
  assert.equal(listView(empty, `project:${randomUUID()}`, known).view, 'list');
  const odd = foldViews([viewEvent('box:today', { view: 'matrix', group: 'nonsense', order: 'nonsense', columns: 'diagonal' }, '2026-12-15T10:00:00Z')]);
  assert.deepEqual(Object.values(listView(odd, 'box:today', known)).slice(2, 6), ['list', null, null, 'sections']);
  assert.deepEqual(viewsOfList('box:scheduled'), ['calendar', 'agenda', 'list'], 'the calendar first (owner, 2026-12-15), then the feed');
  assert.equal(listView(empty, 'box:scheduled', known).view, 'calendar');
});

test('a list is named by what it shows; own filters and narrowed lists have no stored view', () => {
  const id = randomUUID();
  assert.equal(listIdOf({ when: 'all', whose: 'all', where: {}, box: 'next' }), 'box:next');
  assert.equal(listIdOf({ when: 'all', whose: 'all', where: { project: id } }), `project:${id}`);
  assert.equal(listIdOf({ when: 'all', whose: 'all', where: { goal: id } }), `goal:${id}`);
  assert.equal(listIdOf({ when: 'all', whose: 'all', where: { context: id } }), `context:${id}`);
  assert.equal(listIdOf({ when: 'done', whose: 'all', where: {} }), 'when:done');
  assert.equal(listIdOf({ when: 'all', whose: 'all', where: { person: id } }), null);
  assert.equal(listIdOf({ when: 'all', whose: 'mine', where: {} }), null);
  assert.equal(listIdOf({ filter: id, when: 'all', where: {} }), null);
});

test('the matrix: four squares by priority, empty ones too; a drop sets the priority', () => {
  const tasks = [t('a', { priority: 3 }), t('b', { priority: 2 }), t('c'), t('d', { priority: 3 })];
  const squares = matrixGroups(tasks);
  assert.deepEqual(squares.map((group: any) => [group.title, group.tasks.map((task: any) => task.id)]),
    [['Срочно и важно', ['a', 'd']], ['Важно, не срочно', ['b']], ['Срочно, не важно', []], ['Без приоритета', ['c']]]);
  assert.equal(squares.reduce((sum: number, group: any) => sum + group.tasks.length, 0), tasks.length, 'no task is lost');
  assert.deepEqual(dropChange(tasks[2], 'prio:1'), { priority: 1 });
  assert.equal(dropChange(tasks[0], 'prio:3'), null);
  assert.equal(dropChange(tasks[0], 'box:today'), undefined, 'not a group of these views');
});

test('years: past and this one are «Этот год», the next two by name, then «Позже»; across New Year', () => {
  const tasks = [t('old', { someday_year: 2025 }), t('now', { someday_year: 2026 }), t('next', { someday_year: 2027 }), t('far', { someday_year: 2031 }), t('none')];
  const lastDay = yearGroups(tasks, new Date('2026-12-31T23:59:00'));
  assert.deepEqual(lastDay.map((group: any) => [group.title, group.tasks.map((task: any) => task.id)]),
    [['Этот год', ['old', 'now']], ['2027', ['next']], ['2028', []], ['Позже', ['far']], ['Без года', ['none']]]);
  const firstDay = yearGroups(tasks, new Date('2027-01-01T00:01:00'));
  assert.deepEqual(firstDay.map((group: any) => group.title), ['Этот год', '2028', '2029', 'Позже', 'Без года']);
  assert.deepEqual(firstDay[0].tasks.map((task: any) => task.id), ['old', 'now', 'next'], 'nothing moved by itself: 2027 is this year now');
  assert.equal(yearKey(t('x', { someday_year: 2028 }), 2026), '2028');
  const at = new Date('2026-12-15T12:00:00');
  assert.deepEqual(dropChange(tasks[4], 'year:2027', at), { someday_year: 2027 });
  assert.deepEqual(dropChange(tasks[2], 'year:later', at), { someday_year: 2029 });
  assert.deepEqual(dropChange(tasks[2], 'year:none', at), { someday_year: null });
  assert.deepEqual(dropChange(tasks[0], 'year:this', at), { someday_year: 2026 });
});

test('a someday task leaves its year behind when it leaves the box', () => {
  const now = new Date('2026-12-15T12:00:00');
  const task = t('a', { someday: true, someday_year: 2027 });
  assert.equal(boxOf(task, now), 'someday');
  for (const box of ['today', 'next', 'scheduled', 'waiting', 'inbox']) assert.equal(boxChange(task, box, { now }).someday_year, null, box);
  assert.equal(boxChange(t('b'), 'next', { now }).someday_year, undefined, 'a task without a year writes nothing of it');
});

test('goals: a group per active goal, «Без цели» last; a goal given by the project is not dropped off', () => {
  const goals = [{ id: 'g1', title: 'Сайт', status: 'active' }, { id: 'g2', title: 'Старое', status: 'done' }, { id: 'g3', title: 'Курс', status: 'active' }];
  const tasks = [t('own', { goal: 'g1', goalId: 'g1' }), t('project', { goalId: 'g3' }), t('old', { goal: 'g2', goalId: 'g2' }), t('free')];
  const groups = goalGroups(tasks, goals);
  assert.deepEqual(groups.map((group: any) => [group.title, group.tasks.map((task: any) => task.id)]),
    [['Сайт', ['own']], ['Курс', ['project']], ['Без цели', ['old', 'free']]]);
  assert.deepEqual(dropChange(tasks[3], 'goal:g1'), { goal: 'g1' });
  assert.deepEqual(dropChange(tasks[0], 'goal:none'), { goal: null });
  assert.deepEqual(dropChange(tasks[1], 'goal:g1'), { error: 'Цель задана проектом' });
  assert.equal(dropChange(tasks[1], 'goal:g3'), null);
  assert.equal(viewGroups('list', tasks), null);
});

test('a task stands beside a list, the dashboard or an open chat of a wide screen; ↑ ↓ walk the list', () => {
  assert.equal(sideFits({ wide: true, mode: 'tasks' }), true);
  assert.equal(sideFits({ wide: true, mode: 'now' }), true);
  assert.equal(sideFits({ wide: true, mode: 'conversations', conversation: { key: 'k' } }), true);
  assert.equal(sideFits({ wide: true, mode: 'home' }), false, 'the queue keeps the whole card');
  assert.equal(sideFits({ wide: false, mode: 'tasks' }), false, 'a phone keeps the whole card');
  assert.equal(neighbour(['a', 'b', 'c'], 'b', 1), 'c');
  assert.equal(neighbour(['a', 'b', 'c'], 'a', -1), null);
  assert.equal(neighbour(['a', 'b', 'c'], 'gone', 1), 'a');
});

test('the year in «Когда-нибудь» of a given task is the task\'s, seen by both (owner, 2026-12-25)', () => {
  assert.deepEqual(SHARE_FIELDS.someday_year, { see: 'yes', write: 'shared' });
});

test('a box kept as a calendar is a list once «Календарь» is switched off; a project\'s calendar stays the project\'s', () => {
  const views = foldViews([viewEvent('box:today', { view: 'calendar' }, '2026-12-25T10:00:00Z'), viewEvent('project:p1', { view: 'calendar' }, '2026-12-25T10:00:00Z')]);
  assert.equal(listView(views, 'box:today', { calendar: false }).view, 'list');
  assert.ok(!listView(views, 'box:today', { calendar: false }).views.includes('calendar'));
  assert.equal(listView(views, 'box:today').view, 'calendar');
  assert.equal(listView(views, 'project:p1', { projectApp: true, calendar: false }).view, 'calendar');
});

test('what a person switched off is a view of the app in their journal', () => {
  const views = foldViews([viewEvent('when:app', { features_off: ['calendar'] }, '2026-12-25T10:00:00Z'), viewEvent('when:app', { features_off: ['calendar', 'own_tasks'] }, '2026-12-25T11:00:00Z')]);
  assert.deepEqual(featuresOff(views), ['calendar', 'own_tasks']);
  assert.deepEqual(featuresOff(new Map()), []);
});

test('both servers take a view of a list and a year; a view names a list, not a record', () => world(async (w) => {
  const anna = await w.person('Анна');
  for (const user of [w.owner, anna]) {
    const put = (id: string, view: Any) => user.put(viewEvent(id, view, new Date().toISOString()) as never);
    assert.equal((await put('box:next', { view: 'matrix', group: null })).status, 201);
    assert.equal((await put(`project:${randomUUID()}`, { view: 'list', columns: 'status' })).status, 201);
    assert.equal((await put('box:next', { view: 'spiral' })).status, 400);
    assert.equal((await put('when:app', { features_off: ['calendar'] })).status, 201);
    assert.equal((await put('when:app', { features_off: ['own'] })).status, 400, 'only the person\'s features');
    assert.equal((await user.put({ ...viewEvent('x', { view: 'list' }, new Date().toISOString()), payload: { ref: { type: 'task', id: randomUUID() }, data: { view: { view: 'list' } } } } as never)).status, 400);
    const id = randomUUID();
    assert.equal((await user.put(taskEvent(id, { op: 'create', title: 'Выучить язык', status: 'todo', someday: true, someday_year: 2028 }))).status, 201);
    assert.equal((await user.change(id, { someday_year: 1999 })).status, 400);
  }
}));

test('the weekly review starts «Когда-нибудь» with what is meant for this year', async () => {
  // @ts-expect-error Buildless client module.
  const { weekData } = await import('../web/weekreview.js');
  const now = new Date('2027-01-08T12:00:00');
  const tasks = [t('free', { someday: true, createdAt: '2026-01-01' }), t('late', { someday: true, someday_year: 2026, createdAt: '2026-06-01' }), t('now', { someday: true, someday_year: 2027, createdAt: '2026-07-01' }), t('next', { someday: true, someday_year: 2028, createdAt: '2025-01-01' })];
  assert.deepEqual(weekData({ tasks, now }).someday.map((task: any) => task.id), ['late', 'now', 'next', 'free']);
});

test('a project of the project app has a calendar too, and its board goes by status unless chosen', () => {
  assert.deepEqual(viewsOfList('project:given', { projectApp: true }), ['list', 'board', 'calendar']);
  assert.deepEqual(viewsOfList('project:given'), ['list', 'board'], 'Stream keeps its calendar as a section of its own');
  assert.equal(listView(new Map(), 'project:given', { projectApp: true }).columns, 'status');
  assert.equal(listView(new Map([['project:given', { columns: 'due' }]]), 'project:given', { projectApp: true }).columns, 'due');
  assert.equal(listView(new Map(), 'project:p1').columns, 'sections');
  assert.equal(listView(new Map([['project:given', { view: 'calendar' }]]), 'project:given', { projectApp: true }).view, 'calendar');
});
