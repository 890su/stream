// A board by a field and its lanes (board design 2026-12-15, stage 2): the columns by who does it, priority and due,
// what a drop writes, lanes, the stored view and the card's fields. Made-up tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Buildless client module.
import { keyOf, groupsBy, fieldMove, fieldColumns, lanesOf, cellId, splitCell } from '../web/boardgroups.js';
// @ts-expect-error Buildless client module.
import { boardColumns, columnMove, columnOf } from '../web/boardcols.js';
// @ts-expect-error Buildless client module.
import { foldViews, listView } from '../web/listviews.js';
// @ts-expect-error Buildless client module.
import { toggledFields, viewSummary } from '../web/boardviewpanel.js';
// @ts-expect-error Buildless client module.
import { cardFacts } from '../web/boardcard.js';

const mine = { author: 'me', responsible: 'me', executors: ['me'], controller: null, watchers: [], counterparty: null, members: [] };
const t = (id: string, data: Record<string, unknown> = {}): any => ({ id, title: id, status: 'todo', roles: mine, items: [], messages: [], project: 'p', ...data });
const now = new Date(2026, 11, 16, 12); // Wednesday, 16 December 2026, local time
const project = { id: 'p', title: 'Сайт', sections: [] };

test('due columns: overdue, today, tomorrow, this week till Sunday, later, none', () => {
  const days = { a: '2026-12-15', b: '2026-12-16', c: '2026-12-17', d: '2026-12-20', e: '2026-12-21' } as Record<string, string>;
  assert.deepEqual(Object.values(days).map((due) => keyOf(t('x', { due }), 'due', now)), ['overdue', 'today', 'tomorrow', 'week', 'later']);
  assert.equal(keyOf(t('x'), 'due', now), 'none');
  assert.deepEqual(groupsBy('due', []).map((group: any) => group.title), ['Просрочено', 'Сегодня', 'Завтра', 'На этой неделе', 'Позже', 'Без срока']);
});

test('a drop into a due column sets the day; «Просрочено» takes nothing', () => {
  const task = t('x');
  assert.deepEqual(fieldMove(task, 'due', 'today', now), { change: { due: '2026-12-16' } });
  assert.deepEqual(fieldMove(task, 'due', 'week', now), { change: { due: '2026-12-20' } });
  assert.deepEqual(fieldMove(task, 'due', 'later', now), { change: { due: '2026-12-21' } });
  assert.ok(fieldMove(task, 'due', 'overdue', now).error);
  assert.deepEqual(fieldMove(t('y', { due: '2026-12-16' }), 'due', 'none', now), { change: { due: null } });
  assert.equal(fieldMove(task, 'due', 'none', now), null);
});

test('people columns: «Я» first, then by count; a drop changes who does it, not for a given task', () => {
  const anna = { ...mine, executors: ['name:Анна'] };
  const tasks = [t('a', { roles: anna }), t('b', { roles: anna }), t('c', { roles: { ...mine, executors: ['name:Борис'] } })];
  assert.deepEqual(groupsBy('people', tasks).map((group: any) => group.title), ['Я', 'Анна', 'Борис']);
  assert.deepEqual(fieldMove(t('d'), 'people', 'name:Анна', now), { change: { roles: { executors: ['name:Анна'] } } });
  assert.ok(fieldMove(t('e', { given: { keeper: 'x' } }), 'people', 'name:Анна', now).error);
});

test('a board by priority: four columns and «Готово»; a move sets the priority and reopens a closed task', () => {
  const tasks = [t('hi', { priority: 3 }), t('none'), t('done', { status: 'done', doneAt: '2026-12-15T10:00:00Z', priority: 2 })];
  const columns = boardColumns(project, tasks, { columns: 'priority', now });
  assert.deepEqual(columns.map((column: any) => [column.title, column.tasks.map((task: any) => task.id)]), [['Высокий', ['hi']], ['Средний', []], ['Низкий', []], ['Без приоритета', ['none']], ['Готово', ['done']]]);
  assert.equal(columnOf(tasks[0], project, 'priority', now), 'col:priority:3');
  assert.deepEqual(columnMove(tasks[1], 'col:priority:2', project, 'priority', now), { change: { priority: 2 } });
  assert.deepEqual(columnMove(tasks[2], 'col:priority:2', project, 'priority', now), { change: { status: 'todo' } });
  assert.equal(fieldColumns('due', tasks, { now, doneDays: 7 }).at(-1).tasks.length, 1);
  assert.equal(fieldColumns('due', [t('old', { status: 'done', doneAt: '2026-12-01T10:00:00Z' })], { now, doneDays: 7 }).at(-1).tasks.length, 0);
});

test('lanes: only those with tasks, «Без контрагента» last; a cell id carries its lane', () => {
  const tasks = [t('a', { counterparty: 'c1', counterpartyTitle: 'Ковальски' }), t('b'), t('c', { counterparty: 'c1', counterpartyTitle: 'Ковальски' })];
  assert.deepEqual(lanesOf('party', tasks), [{ key: 'c1', title: 'Ковальски' }, { key: '', title: 'Без контрагента' }]);
  assert.deepEqual(lanesOf('none', tasks), [{ key: '', title: '' }]);
  assert.deepEqual(fieldMove(tasks[1], 'party', 'c1', now), { change: { counterparty: 'c1' } });
  assert.equal(cellId('col:section:a', 'name:Анна', 'people'), 'col:section:a|lane:name:Анна');
  assert.deepEqual(splitCell('col:section:a|lane:name:Анна'), { column: 'col:section:a', lane: 'name:Анна' });
  assert.deepEqual(splitCell('col:done'), { column: 'col:done', lane: null });
});

test('the board view is kept in the journal: columns, lanes, card fields, «Готово» days', () => {
  const event = (view: Record<string, unknown>, ts: string) => ({ kind: 'view_change', ts, payload: { ref: { type: 'view', id: 'project:p' }, data: { view } } });
  const views = foldViews([event({ view: 'board', columns: 'due' }, '1'), event({ lanes: 'people', fields: ['due', 'tags'], done_days: 7 }, '2')]);
  const shown = listView(views, 'project:p');
  assert.deepEqual([shown.view, shown.columns, shown.lanes, shown.fields, shown.doneDays], ['board', 'due', 'people', ['tags', 'due'], 7]);
  const fresh = listView(new Map(), 'project:p');
  assert.deepEqual([fresh.lanes, fresh.fields.length, fresh.doneDays], ['none', 7, 30]);
  assert.equal(viewSummary(shown), 'Срок · дорожки: Исполнители');
});

test('the card shows only the chosen fields', () => {
  assert.deepEqual(toggledFields(['tags', 'due'], 'due'), ['tags']);
  assert.deepEqual(toggledFields(['due'], 'tags'), ['tags', 'due']);
  const task = t('x', { due: '2026-12-16', tags: ['wifi'], items: [{ text: 'a', done: false }], roles: { ...mine, executors: ['name:Анна Новак'] } });
  const facts = cardFacts(task, [], { now, fields: new Set(['due']) });
  assert.deepEqual([facts.tags, facts.marks.map((mark: any) => mark.kind), facts.doer], [[], ['due'], null]);
});

// Stage 3: the filter, column limits and when a card fades.
// @ts-expect-error Buildless client module.
import { passes, filterChoices, isEmpty, EMPTY_FILTER, filterOf, setFilter } from '../web/boardfilter.js';

test('the filter: mine, who does it, a tag, a due, a word in the title, tags or items', () => {
  const anna = { ...mine, executors: ['name:Анна'] };
  const tasks = [t('Роутер', { tags: ['wifi'], due: '2026-12-15' }), t('Камеры', { roles: anna, items: [{ text: 'кабель', done: false }] }), t('Акт', { due: '2026-12-25' })];
  const pick = (filter: Record<string, unknown>) => tasks.filter((task) => passes(task, { ...EMPTY_FILTER, ...filter }, now)).map((task) => task.id);
  assert.deepEqual(pick({ mine: true }), ['Роутер', 'Акт']);
  assert.deepEqual(pick({ who: 'name:Анна' }), ['Камеры']);
  assert.deepEqual(pick({ tag: 'wifi' }), ['Роутер']);
  assert.deepEqual(pick({ due: 'overdue' }), ['Роутер']);
  assert.deepEqual(pick({ due: 'week' }), ['Роутер']);
  assert.deepEqual(pick({ due: 'none' }), ['Камеры']);
  assert.deepEqual(pick({ text: 'КАБЕЛЬ' }), ['Камеры']);
  assert.deepEqual(filterChoices(tasks), { people: [{ key: 'name:Анна', title: 'Анна' }], tags: ['wifi'] });
  assert.equal(isEmpty(EMPTY_FILTER), true);
  setFilter('p', { tag: 'wifi' });
  assert.equal(filterOf('p').tag, 'wifi');
  setFilter('p', { tag: null });
  assert.equal(isEmpty(filterOf('p')), true);
});

test('limits and the fading days are the board view; 0 days never fades', () => {
  const event = (view: Record<string, unknown>) => ({ kind: 'view_change', ts: '1', payload: { ref: { type: 'view', id: 'project:p' }, data: { view } } });
  const shown = listView(foldViews([event({ limits: { 'col:status:doing': 3 }, stale_days: 0 })]), 'project:p');
  assert.deepEqual([shown.limits, shown.staleDays], [{ 'col:status:doing': 3 }, 0]);
  assert.equal(listView(new Map(), 'project:p').staleDays, 14);
  const old = t('old', { updatedAt: '2026-12-01T10:00:00Z' });
  assert.equal(cardFacts(old, [], { now, staleDays: 0 }).stale, false);
  assert.equal(cardFacts(old, [], { now, staleDays: 7 }).stale, true);
  assert.equal(cardFacts(old, [], { now, staleDays: 30 }).stale, false);
});

test('a finger pages the board by one column, a short move stays', async () => {
  // @ts-expect-error Buildless client module.
  const { pageTarget } = await import('../web/boardswipe.js');
  const lefts = [0, 312, 624, 936];
  assert.equal(pageTarget(lefts, 312, -120), 624);
  assert.equal(pageTarget(lefts, 312, 90), 0);
  assert.equal(pageTarget(lefts, 330, -10), 312);
  assert.equal(pageTarget(lefts, 936, -200), 936);
  assert.equal(pageTarget([], 0, -200), 0);
});
