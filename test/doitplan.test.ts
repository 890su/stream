// Doit.im gaps, step 1 (owner, 2026-12-06): the manual order of subtasks, the day's load, «Обновить сейчас».
// Texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks as foldWeb } from '../web/taskfold.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { movedOrder, indexAt } from '../web/itemdrag.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { dayLoad, minutesLabel, loadLine } from '../web/dayload.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { refreshNow } from '../web/refreshnow.js';
import { foldTasks as foldServer } from '../src/tasks/fold.ts';
import { validateEvent, type JournalEvent } from '../src/contracts/validate.ts';

const change = (ts: string, data: Record<string, unknown>): JournalEvent => ({
  id: crypto.randomUUID(), schema_version: 1, source: 'app', author: 'me', ts, kind: 'task_change', payload: { ref: { type: 'task', id: 't1' }, data: { task: data } },
});
const items = [{ id: 'a', text: 'Купить кабель' }, { id: 'b', text: 'Проложить' }, { id: 'c', text: 'Проверить' }];

test('subtasks keep the manual order: named first, the rest after, unknown ids ignored — on the device and the server', () => {
  const events = [
    change('2026-12-06T10:00:00Z', { op: 'create', title: 'Сеть', status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] }, items_add: items }),
    change('2026-12-06T10:01:00Z', { op: 'update', items_order: ['c', 'zz', 'a'] }),
  ];
  for (const event of events) validateEvent(event);
  for (const fold of [foldWeb, foldServer]) {
    const [task] = fold(events);
    assert.deepEqual(task.items.map((item: { id: string }) => item.id), ['c', 'a', 'b']);
  }
  assert.throws(() => validateEvent(change('2026-12-06T10:02:00Z', { op: 'update', items_order: ['Не id'] })), /неверный формат/);
});

test('a drag moves one item; arrows clamp at the ends; the pointer picks the nearest row', () => {
  assert.deepEqual(movedOrder(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(movedOrder(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  const same = ['a', 'b'];
  assert.equal(movedOrder(same, 0, -1), same, 'nothing moves above the top');
  assert.equal(movedOrder(same, 1, 5), same, 'nothing moves below the bottom');
  assert.equal(indexAt([10, 50, 90], 0), 0);
  assert.equal(indexAt([10, 50, 90], 60), 1);
  assert.equal(indexAt([10, 50, 90], 500), 2);
});

test('the day load: open tasks only, estimates summed, time in work counted, the ones without an estimate named', () => {
  const now = new Date('2026-12-06T12:00:00Z');
  const tasks = [
    { status: 'todo', estimate_min: 50, history: [] },
    { status: 'doing', estimate_min: 25, history: [{ ts: '2026-12-06T11:15:00Z', change: { status: 'doing' } }] },
    { status: 'todo', history: [] },
    { status: 'done', estimate_min: 300, history: [] },
  ];
  const load = dayLoad(tasks, now);
  assert.deepEqual(load, { estimate: 75, worked: 45, unestimated: 1 });
  assert.equal(loadLine(load), 'Оценка 1 ч 15 мин · в работе 45 мин · без оценки 1');
  assert.equal(minutesLabel(120), '2 ч');
  assert.equal(minutesLabel(5), '5 мин');
  assert.equal(loadLine({ estimate: 0, worked: 0, unestimated: 0 }), '');
});

test('«Обновить сейчас»: sends the queue, reconnects, reloads, asks the calendar; says so; an error is told', async () => {
  const calls: string[] = [];
  const said: string[] = [];
  const parts = {
    synchronize: async () => { calls.push('sync'); return true; },
    live: { reconnect: () => calls.push('live') },
    feed: { refresh: async () => { calls.push('feed'); } },
    notify: (text: string) => said.push(text),
    token: async () => 'token',
    request: async (url: string, init: { method: string }) => { calls.push(`${init.method} ${url}`); return { ok: true }; },
    signal: (name: string) => calls.push(name),
  };
  assert.equal(await refreshNow(parts), true);
  assert.deepEqual(calls, ['sync', 'live', 'feed', 'POST /api/google/refresh', 'calendar-refresh']);
  assert.deepEqual(said, ['Обновлено']);
  assert.equal(await refreshNow({ ...parts, synchronize: async () => false }), true);
  assert.equal(said.at(-1), 'Обновлено, но часть записей ещё ждёт сети');
  assert.equal(await refreshNow({ ...parts, feed: { refresh: async () => { throw new Error('нет сети'); } } }), false);
  assert.equal(said.at(-1), 'Не удалось обновить: нет сети');
});
