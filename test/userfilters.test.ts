import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldFilters, filterOfSavedView, uuidFrom, filterView, optionsOf, describeCondition, blankCondition, isComplete, FIELD_DEFS } from '../web/userfilters.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { dayRange, dayOf, inRange } from '../web/filterfields.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { matchesFilter } from '../web/filters.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { sortTasks, closedDays } from '../web/grouping.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { applyView, DEFAULT_VIEW, viewTitle } from '../web/viewstate.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { filterDraft, draftData, draftChange } from '../web/filtereditor.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { trashChange, restoreChange, emptyBin, changeFor, undoOf } from '../web/taskactions.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks } from '../web/taskfold.js';
import { temporaryStore, event } from './helpers.ts';

// The owner's own filters and the bin (CONCEPT.md §2.12, stage 4, 2026-12-02). Names and days are made up.
const F1 = 'f1111111-1111-4111-8111-111111111111';
const F2 = 'f2222222-2222-4222-8222-222222222222';
let n = 0;
const filterEvent = (id: string, filter: Record<string, unknown>) => ({ id: `e${n}`, schema_version: 1, source: 'app', author: 'me', ts: `2026-12-02T10:00:${String(++n).padStart(2, '0')}.000Z`, kind: 'filter_change', payload: { ref: { type: 'filter', id }, data: { filter } } });
// 2026-12-02 is a Wednesday.
const now = new Date('2026-12-02T09:00:00');
const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `Задача ${id}`, status: 'todo', filed: false, tags: [], priority: 0, roles: { executors: ['me'], responsible: 'me' }, updatedAt: '2026-12-02T08:00:00Z', createdAt: '2026-11-20T08:00:00Z', ...extra });

test('filters fold from changes: an unknown one is ignored, position then title, archived ones stay in the fold', () => {
  const filters = foldFilters([
    filterEvent(F2, { op: 'update', title: 'Нет такого' }),
    filterEvent(F1, { op: 'create', title: 'Горит', all: [{ field: 'priority', op: 'in', value: [3] }], group: 'project' }),
    filterEvent(F2, { op: 'create', title: 'Дом', base: { when: 'all', whose: 'mine', box: null, where: {} } }),
    filterEvent(F1, { op: 'update', order: 'due', pos: 5 }),
    filterEvent(F2, { op: 'update', status: 'archived' }),
  ]);
  assert.deepEqual(filters.map((item: any) => [item.title, item.group, item.order, item.status]), [['Горит', 'project', 'due', 'active'], ['Дом', null, null, 'archived']]);
  assert.deepEqual(filters[1].base, { when: 'all', whose: 'mine', box: null, where: {} });
  assert.deepEqual(filterView(filters[0]), { when: 'all', whose: 'all', where: {}, box: null, filter: F1 });
});

test('the week starts on Monday or Sunday; the named ranges have their borders', () => {
  assert.deepEqual(dayRange('this_week', now), ['2026-11-30', '2026-12-06']);
  assert.deepEqual(dayRange('this_week', now, 0), ['2026-11-29', '2026-12-05']);
  assert.deepEqual(dayRange('next_week', now), ['2026-12-07', '2026-12-13']);
  assert.deepEqual(dayRange('last_week', now), ['2026-11-23', '2026-11-29']);
  assert.deepEqual(dayRange('workweek', now), ['2026-11-30', '2026-12-04']);
  assert.deepEqual(dayRange('workweek', now, 0), ['2026-11-30', '2026-12-04']);
  assert.deepEqual(dayRange('this_month', now), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(dayRange('next_month', now), ['2027-01-01', '2027-01-31']);
  assert.deepEqual(dayRange('last_month', now), ['2026-11-01', '2026-11-30']);
  assert.deepEqual(dayRange('next:7', now), ['2026-12-02', '2026-12-09']);
  assert.deepEqual(dayRange('last:3', now), ['2026-11-29', '2026-12-02']);
  assert.deepEqual(dayRange('overdue', now), [null, '2026-12-01']);
  assert.equal(dayRange('someday', now), null);
  assert.equal(inRange('2026-12-06', 'this_week', now), true);
  assert.equal(inRange('2026-12-06', 'this_week', now, 0), false, 'Sunday begins the next week when weeks start on Sunday');
  assert.equal(inRange(null, 'today', now), false);
});

test('every kind of condition: states, priority, context, tags, people, text, days, «нет», any and all', () => {
  const items = [
    task('a', { priority: 3, context: 'c-home', tags: ['срочно'], due: '2026-12-04', project: 'p-net', title: 'Настроить Wi-Fi' }),
    task('b', { priority: 1, tags: ['дом', 'срочно'], due: '2026-12-09', counterparty: 'k1', note: 'Позвонить мастеру' }),
    task('c', { goalId: 'g1', start: { date: '2026-12-02', time: null }, roles: { executors: ['tel:+48123456789'], responsible: 'me' } }),
    task('d', { status: 'done', updatedAt: '2026-12-01T12:00:00Z', due: '2026-12-01T18:00:00.000Z' }),
  ];
  const pick = (filter: object, weekStart = 1) => items.filter((item) => matchesFilter(item, filter, { now, weekStart })).map((item: any) => item.id);
  assert.deepEqual(pick({ all: [{ field: 'priority', op: 'in', value: [2, 3] }] }), ['a']);
  assert.deepEqual(pick({ all: [{ field: 'priority', op: 'gte', value: 1 }] }), ['a', 'b']);
  assert.deepEqual(pick({ all: [{ field: 'context', op: 'in', value: ['c-home'] }] }), ['a']);
  assert.deepEqual(pick({ all: [{ field: 'context', op: 'empty' }] }), ['b', 'c', 'd']);
  assert.deepEqual(pick({ all: [{ field: 'tag', op: 'includes', value: 'срочно' }] }), ['a', 'b']);
  assert.deepEqual(pick({ all: [{ field: 'tag', op: 'excludes', value: 'срочно' }, { field: 'status', op: 'ne', value: 'done' }] }), ['c']);
  assert.deepEqual(pick({ all: [{ field: 'party', op: 'includes', value: 'tel:+48123456789' }] }), ['c']);
  assert.deepEqual(pick({ all: [{ field: 'project', op: 'in', value: 'p-net' }] }), ['a']);
  assert.deepEqual(pick({ all: [{ field: 'counterparty', op: 'not_empty' }] }), ['b']);
  assert.deepEqual(pick({ all: [{ field: 'goal', op: 'in', value: ['g1'] }] }), ['c']);
  assert.deepEqual(pick({ all: [{ field: 'text', op: 'contains', value: ['wi-fi'] }] }), ['a']);
  assert.deepEqual(pick({ all: [{ field: 'text', op: 'contains', value: ['мастеру', 'позвонить'] }] }), ['b']);
  assert.deepEqual(pick({ all: [{ field: 'text', op: 'not_contains', value: ['wi-fi'] }] }), ['b', 'c', 'd']);
  assert.deepEqual(pick({ all: [{ field: 'due_day', op: 'within', value: 'this_week' }] }), ['a', 'd']);
  assert.deepEqual(pick({ all: [{ field: 'due_day', op: 'within', value: 'next_week' }] }), ['b']);
  assert.deepEqual(pick({ all: [{ field: 'due_day', op: 'not_within', value: 'this_week' }, { field: 'due_day', op: 'not_empty' }] }), ['b']);
  assert.deepEqual(pick({ all: [{ field: 'due_day', op: 'empty' }] }), ['c']);
  assert.deepEqual(pick({ all: [{ field: 'start_day', op: 'within', value: 'today' }] }), ['c']);
  assert.deepEqual(pick({ all: [{ field: 'done_day', op: 'within', value: 'yesterday' }] }), ['d']);
  assert.deepEqual(pick({ any: [{ field: 'priority', op: 'in', value: [3] }, { field: 'start_day', op: 'within', value: 'today' }] }), ['a', 'c']);
  assert.deepEqual(pick({ all: [{ field: 'status', op: 'eq', value: 'todo' }], any: [{ field: 'priority', op: 'in', value: [1] }, { field: 'tag', op: 'includes', value: 'срочно' }] }), ['a', 'b']);
  assert.deepEqual(pick({ all: [{ field: 'nothing', op: 'eq', value: 1 }] }), [], 'an unknown field matches nothing');
  assert.deepEqual(pick({ all: [{ field: 'due_day', op: 'within', value: 'whenever' }] }), [], 'an unknown range matches nothing');
  assert.equal(dayOf(items[3], 'due_day'), '2026-12-01');
  // The same filter, on the border of two weeks
  const sunday = [task('s', { due: '2026-12-06' })];
  const onSunday = (weekStart: number) => sunday.filter((item) => matchesFilter(item, { all: [{ field: 'due_day', op: 'within', value: 'this_week' }] }, { now, weekStart })).length;
  assert.deepEqual([onSunday(1), onSunday(0)], [1, 0]);
});

test('a filter in a view: its base view first, then the conditions, then its order; its title; an unknown id shows nothing', () => {
  const items = [
    task('a', { priority: 3, due: '2026-12-09', updatedAt: '2026-12-02T09:00:00Z' }),
    task('b', { priority: 3, due: '2026-12-04', updatedAt: '2026-12-02T08:00:00Z' }),
    task('c', { priority: 1, due: '2026-12-03' }),
    task('d', { priority: 3, status: 'done', updatedAt: '2026-12-01T10:00:00Z' }),
    task('e', { priority: 3, roles: { executors: ['tel:+48111'], responsible: 'tel:+48111' } }),
  ];
  const filters = foldFilters([
    filterEvent(F1, { op: 'create', title: 'Горит', base: { when: 'all', whose: 'mine', box: null, where: {} }, all: [{ field: 'priority', op: 'in', value: [3] }], order: 'due' }),
    filterEvent(F2, { op: 'create', title: 'Сделано важное', base: { when: 'done', whose: 'all', box: null, where: {} }, all: [{ field: 'priority', op: 'in', value: [3] }] }),
  ]);
  const ctx = { now, projects: [], people: [], filters };
  const ids = (id: string) => applyView(items, { ...DEFAULT_VIEW, filter: id }, ctx).map((item: any) => item.id);
  assert.deepEqual(ids(F1), ['b', 'a'], 'mine only (not e), open only (not d), by due');
  assert.deepEqual(ids(F2), ['d']);
  assert.deepEqual(ids('missing'), []);
  assert.equal(viewTitle({ ...DEFAULT_VIEW, filter: F1 }, { filters }), 'Горит');
  assert.equal(viewTitle({ ...DEFAULT_VIEW, filter: 'missing' }, { filters }), 'Фильтр');
});

test('two devices that fold the same journal see the same list of a filter', () => {
  const journal = [
    filterEvent(F1, { op: 'create', title: 'Дом', all: [{ field: 'tag', op: 'includes', value: 'дом' }] }),
    filterEvent(F1, { op: 'update', all: [{ field: 'tag', op: 'includes', value: 'дом' }, { field: 'priority', op: 'gte', value: 1 }] }),
  ];
  const items = [task('a', { tags: ['дом'], priority: 2 }), task('b', { tags: ['дом'] }), task('c', { tags: [], priority: 3 })];
  const show = (events: object[]) => { const filters = foldFilters(events); return applyView(items, filterView(filters[0]), { now, filters }).map((item: any) => item.id); };
  assert.deepEqual(show(journal), show([...journal].reverse()), 'the order of arrival does not matter: the fold sorts by time');
  assert.deepEqual(show(journal), ['a']);
});

test('a view saved on the device becomes one filter with a stable id, written once', () => {
  const saved = { id: 'vabc123', title: '  Выезды  ', view: { when: 'waiting', whose: 'all', where: { project: 'p1', person: null }, box: null } };
  const first = filterOfSavedView(saved);
  assert.match(first.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(first.id, filterOfSavedView(saved).id);
  assert.notEqual(first.id, filterOfSavedView({ ...saved, id: 'vabc124' }).id);
  assert.deepEqual(first.data, { op: 'create', title: 'Выезды', status: 'active', base: { when: 'waiting', whose: 'all', box: null, where: { project: 'p1' } } });
  assert.equal(uuidFrom('x'), uuidFrom('x'));
  const filters = foldFilters([filterEvent(first.id, first.data)]);
  assert.deepEqual(filters[0].base.where, { project: 'p1' });
});

test('the editor\'s draft: finished conditions only, all or any; a change carries only what differs', () => {
  const draft = filterDraft(null);
  draft.title = '  Срочное  ';
  draft.conditions = [{ field: 'priority', op: 'in', value: [3] }, blankCondition('project'), { field: 'due_day', op: 'empty' }];
  assert.deepEqual(draftData(draft).all, [{ field: 'priority', op: 'in', value: [3] }, { field: 'due_day', op: 'empty' }]);
  assert.equal(draftData(draft).title, 'Срочное');
  assert.deepEqual(draftChange(null, draft).op, 'create');
  draft.match = 'any';
  assert.deepEqual([draftData(draft).all, draftData(draft).any.length], [[], 2]);
  const saved = foldFilters([filterEvent(F1, { op: 'create', ...draftData(draft) })])[0];
  const again = filterDraft(saved);
  assert.equal(again.match, 'any');
  assert.deepEqual(draftChange(saved, again), {}, 'nothing changed — nothing to save');
  again.order = 'priority';
  again.title = 'Срочное сегодня';
  assert.deepEqual(draftChange(saved, again), { op: 'update', title: 'Срочное сегодня', order: 'priority' });
  assert.equal(isComplete(blankCondition('tag')), false);
  assert.equal(isComplete({ field: 'text', op: 'contains', value: [] }), false);
  assert.equal(FIELD_DEFS.every((def: any) => def.ops.length > 0), true);
});

test('the words of a condition and the choices of a field', () => {
  const env = { projects: [{ id: 'p1', title: 'Сеть', status: 'active' }, { id: 'p2', title: 'Старый', status: 'done' }], contexts: [{ id: 'c1', title: 'Дом' }], tags: ['срочно'] };
  assert.equal(describeCondition({ field: 'due_day', op: 'within', value: 'this_week' }, env), 'Срок · в промежутке · эта неделя');
  assert.equal(describeCondition({ field: 'priority', op: 'in', value: [2, 3] }, env), 'Приоритет · один из · Средний, Высокий');
  assert.equal(describeCondition({ field: 'context', op: 'empty' }, env), 'Контекст · не задан');
  assert.equal(describeCondition({ field: 'tag', op: 'includes', value: 'срочно' }, env), 'Метка · есть · &срочно');
  assert.deepEqual(optionsOf(FIELD_DEFS.find((def: any) => def.id === 'project'), env).map((item: any) => item.title), ['Сеть']);
});

test('the orders of a list and the closed days', () => {
  const items = [task('a', { title: 'Б', due: '2026-12-09', priority: 1 }), task('b', { title: 'А', due: '2026-12-04', priority: 3 }), task('c', { title: 'В', priority: 2 })];
  const order = (by: string) => sortTasks(items, by).map((item: any) => item.id);
  assert.deepEqual(order('due'), ['b', 'a', 'c']);
  assert.deepEqual(order('priority'), ['b', 'c', 'a']);
  assert.deepEqual(order('title'), ['b', 'a', 'c']);
  assert.deepEqual(order('manual'), ['a', 'b', 'c']);
  const closed = [task('x', { status: 'done', updatedAt: '2026-12-02T08:00:00' }), task('y', { status: 'done', updatedAt: '2026-12-01T20:00:00' }), task('z', { status: 'done', updatedAt: '2026-11-20T10:00:00' }), task('w', { status: 'done', updatedAt: '2026-12-02T09:30:00' })];
  const groups = closedDays(closed, now);
  assert.deepEqual(groups.map((group: any) => [group.title, group.tasks.map((item: any) => item.id)]).slice(0, 2), [['Сегодня', ['w', 'x']], ['Вчера', ['y']]]);
  assert.equal(groups.length, 3);
});

test('the bin: a task thrown away is cancelled and trashed, shows only in «Корзина», comes back to do, is filed when the bin is emptied', () => {
  const open = task('t1');
  assert.deepEqual(trashChange(), { status: 'cancelled', trashed: true });
  const events = [
    { id: 'e1', kind: 'task_change', ts: '2026-12-02T08:00:00Z', author: 'me', payload: { ref: { type: 'task', id: 't1' }, data: { task: { op: 'create', title: 'Выбросить', status: 'todo' } } } },
    { id: 'e2', kind: 'task_change', ts: '2026-12-02T08:01:00Z', author: 'me', payload: { ref: { type: 'task', id: 't2' }, data: { task: { op: 'create', title: 'Отменить', status: 'todo' } } } },
    { id: 'e3', kind: 'task_change', ts: '2026-12-02T08:02:00Z', author: 'me', payload: { ref: { type: 'task', id: 't1' }, data: { task: { op: 'update', ...trashChange() } } } },
    { id: 'e4', kind: 'task_change', ts: '2026-12-02T08:03:00Z', author: 'me', payload: { ref: { type: 'task', id: 't2' }, data: { task: { op: 'update', status: 'cancelled' } } } },
  ];
  let tasks = foldTasks(events);
  const ids = (when: string) => applyView(tasks, { ...DEFAULT_VIEW, when, whose: 'all' }, { now, projects: [], people: [] }).map((item: any) => item.id);
  assert.deepEqual([ids('trash'), ids('cancelled'), ids('all')], [['t1'], ['t2'], []]);
  assert.equal(changeFor('reopen', tasks.find((item: any) => item.id === 't1')).trashed, false, 'reopening a trashed task takes it out of the bin');
  assert.equal('trashed' in changeFor('reopen', tasks.find((item: any) => item.id === 't2')), false);
  assert.deepEqual(undoOf(open, trashChange()), { status: 'todo', trashed: false });
  assert.deepEqual(restoreChange(), { status: 'todo', trashed: false });
  const parts = emptyBin(tasks);
  assert.deepEqual(parts, [{ id: 't1', change: { op: 'update', filed: true } }]);
  tasks = foldTasks([...events, { id: 'e5', kind: 'task_change', ts: '2026-12-02T08:04:00Z', author: 'me', payload: { ref: { type: 'task', id: 't1' }, data: { task: parts[0]!.change } } }]);
  assert.deepEqual([ids('trash'), ids('cancelled')], [[], ['t2']], 'a filed task is in no list');
  tasks = foldTasks([...events, { id: 'e6', kind: 'task_change', ts: '2026-12-02T08:05:00Z', author: 'me', payload: { ref: { type: 'task', id: 't1' }, data: { task: { op: 'update', ...restoreChange() } } } }]);
  assert.deepEqual([ids('trash'), ids('all')], [[], ['t1']]);
});

test('the store takes filter_change and trashed, and refuses a nameless filter, a wrong ref and a wrong shape', () => {
  const storage = temporaryStore();
  try {
    const add = (item: ReturnType<typeof event>) => storage.store.appendEvent(item);
    add(event({ kind: 'filter_change', payload: { ref: { type: 'filter', id: F1 }, data: { filter: { op: 'create', title: 'Горит', base: { when: 'all', whose: 'mine', box: null, where: { project: null } }, all: [{ field: 'priority', op: 'in', value: [3] }], group: 'project', order: 'due' } } } }));
    add(event({ kind: 'filter_change', payload: { ref: { type: 'filter', id: F1 }, data: { filter: { op: 'update', status: 'archived' } } } }));
    assert.throws(() => add(event({ kind: 'filter_change', payload: { ref: { type: 'filter', id: F2 }, data: { filter: { op: 'create' } } } })), /400/);
    assert.throws(() => add(event({ kind: 'filter_change', payload: { ref: { type: 'goal', id: F2 }, data: { filter: { op: 'create', title: 'Не фильтр' } } } })), /400/);
    assert.throws(() => add(event({ kind: 'filter_change', payload: { ref: { type: 'filter', id: F2 }, data: { filter: { op: 'create', title: 'Плохой', all: 'priority' } } } })), /400/);
    add(event({ kind: 'task_change', payload: { ref: { type: 'task', id: crypto.randomUUID() }, data: { task: { op: 'create', title: 'В корзину', status: 'cancelled', trashed: true } } } }));
  } finally { storage.cleanup(); }
});

test('the list menu: one row «Порядок» with the current order, the orders in a menu of their own; «Изменить фильтр» first on a filter', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { listMenuItems, orderItems } = await import('../web/listmenu.js');
  const noop = () => {};
  const picked: string[] = [];
  const items = listMenuItems({ current: 'due', sort: 'priority', onGroup: noop, onSort: (id: string) => picked.push(id), onOrder: noop, onEditFilter: noop });
  assert.equal(items[0].label, 'Изменить фильтр');
  const order = items.find((item: any) => item.label === 'Порядок');
  assert.equal(order.hint, 'По приоритету');
  assert.equal(items.filter((item: any) => /^Порядок/.test(item.label)).length, 1);
  assert.equal(listMenuItems({ onGroup: noop }).some((item: any) => item.label === 'Порядок'), false, 'a list with no order handler has no row');
  const orders = orderItems({ sort: 'due', onSort: (id: string) => picked.push(id) });
  assert.deepEqual(orders.map((item: any) => [item.label, item.icon]).slice(0, 3), [['Как поставил', ''], ['По сроку', 'check'], ['По началу', '']]);
  orders[3].run();
  assert.deepEqual(picked, ['priority']);
});
