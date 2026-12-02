import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixture } from './helpers.ts';
import { foldTasks as serverFold } from '../src/tasks/fold.ts';
// @ts-expect-error — browser modules without types
import { foldTasks, foldTags, PRIORITIES } from '../web/taskfold.js';
// @ts-expect-error — a browser module without types
import { foldContexts, contextList, markContexts, contextCounts, contextByName } from '../web/contexts.js';
// @ts-expect-error — a browser module without types
import { rowParts, pomodoros } from '../web/tasklist.js';

// Doit.im's fields on a task (stage 2, 2026-12-02): priority, own tags, context, and the contexts themselves.
// Fictional titles only.
const roles = { author: 'me', responsible: 'me', executors: ['me'] };
const at = (n: number) => new Date(Date.UTC(2026, 11, 2, 9, 0, n)).toISOString();
const task = (id: string, data: Record<string, unknown>, n: number, author = 'me') => ({ id: randomUUID(), schema_version: 1, source: 'app', author, ts: at(n), kind: 'task_change',
  payload: { ref: { type: 'task', id }, data: { task: data } } });
const context = (id: string, data: Record<string, unknown>, n: number) => ({ id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: at(n), kind: 'context_change',
  payload: { ref: { type: 'context', id }, data: { context: data } } });

test('priority, context and tags fold the same on the client and on the server', () => {
  const id = randomUUID();
  const ctx = randomUUID();
  const events = [
    task(id, { op: 'create', title: 'Купить кабель', roles, status: 'todo', priority: 2, context: ctx, tags_add: ['закупки', 'офис'] }, 1),
    task(id, { op: 'update', tags_add: ['закупки', 'срочно'], tags_remove: ['офис'] }, 2),
    task(id, { op: 'update', priority: 0 }, 3),
  ];
  for (const [fold, label] of [[foldTasks, 'client'], [serverFold, 'server']] as const) {
    const [one] = (fold as any)(events);
    assert.equal(one.priority, 0, label);
    assert.equal(one.context, ctx, label);
    assert.deepEqual(one.tags, ['закупки', 'срочно'], `${label}: no duplicate, one removed`);
  }
  assert.deepEqual(PRIORITIES, ['Без приоритета', 'Низкий', 'Средний', 'Высокий']);
});

test('a task has at most five tags of its own', () => {
  const one: { tags?: string[] } = {};
  foldTags(one, { tags_add: ['a', 'b', 'c', 'd', 'e', 'f'] });
  assert.equal(one.tags?.length, 5);
  foldTags(one, { tags_add: ['g'] });
  assert.equal(one.tags?.length, 5, 'full');
  foldTags(one, { tags_remove: ['a'], tags_add: ['g'] });
  assert.deepEqual(one.tags, ['b', 'c', 'd', 'e', 'g']);
});

test('contexts: the defaults, a rename, an own one, an archive; tasks carry the name; counts of open ones', () => {
  const defaults = [{ id: randomUUID(), title: 'Дом', pos: 0 }, { id: randomUUID(), title: 'Телефон', pos: 1 }];
  const own = randomUUID();
  const events = [context(defaults[1]!.id, { op: 'update', title: 'Звонки' }, 1), context(own, { op: 'create', title: 'Выезд' }, 2),
    context(randomUUID(), { op: 'update', title: 'Призрак' }, 3), context(defaults[0]!.id, { op: 'update', status: 'archived' }, 4)];
  const contexts = foldContexts(events, defaults);
  assert.deepEqual(contexts.map((item: any) => item.title), ['Дом', 'Звонки', 'Выезд'], 'an update of an unknown id changes nothing');
  assert.deepEqual(contextList(contexts).map((item: any) => item.title), ['Звонки', 'Выезд'], 'archived ones are not offered');
  const tasks = [{ id: 'a', status: 'todo', context: own }, { id: 'b', status: 'done', context: own }, { id: 'c', status: 'todo', context: defaults[0]!.id }, { id: 'd', status: 'todo' }];
  markContexts(tasks, contexts);
  assert.deepEqual(tasks.map((item: any) => item.contextTitle), ['Выезд', 'Выезд', 'Дом', null]);
  assert.equal(contextCounts(tasks, contexts).get(own), 1, 'a done task does not count');
  assert.equal(contextByName(contexts, 'звон')?.id, defaults[1]!.id, 'a name by its start, case aside');
  assert.equal(contextByName(contexts, 'нет такого'), null);
});

test('a row shows @context and #project, then the rest; the estimate counts pomodoros of 25 minutes', () => {
  const row = { status: 'todo', contextTitle: 'Телефон', projectTitle: 'Сеть', items: [{ done: true }, { done: false }] };
  assert.deepEqual(rowParts(row, []), ['@Телефон', '#Сеть', '☑ 1/2']);
  assert.deepEqual(rowParts({ ...row, counterpartyTitle: 'Анна' }, []), ['@Телефон', '◆ Анна', '☑ 1/2'], 'the counterparty still says more than the project');
  assert.equal(pomodoros(0), 0);
  assert.equal(pomodoros(10), 1, 'any estimate is at least one');
  assert.equal(pomodoros(50), 2);
  assert.equal(pomodoros(90), 4);
});

test('the server takes the new fields and context_change, and refuses what is out of range', async () => {
  const f = await fixture();
  try {
    const post = (event: unknown) => f.request('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event) });
    const ctx = randomUUID();
    assert.equal((await post(context(ctx, { op: 'create', title: 'Выезд' }, 1))).status, 201);
    assert.equal((await post(context(randomUUID(), { op: 'create', title: '  ' }, 2))).status, 400, 'a context needs a name');
    const id = randomUUID();
    assert.equal((await post(task(id, { op: 'create', title: 'Задача', roles, priority: 3, context: ctx, tags_add: ['а'] }, 3))).status, 201);
    assert.equal((await post(task(id, { op: 'update', priority: 4 }, 4))).status, 400, 'priority is 0–3');
    assert.equal((await post(task(id, { op: 'update', tags_add: ['1', '2', '3', '4', '5', '6'] }, 5))).status, 400, 'no more than five tags in one change');
  } finally { await f.stop(); }
});
