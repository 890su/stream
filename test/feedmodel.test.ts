// The centre's model of the journal is built once per change, not per redraw (web/feedmodel.js). Texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { buildModel, createModelCache, modelKey } from '../web/feedmodel.js';

const mine = { author: 'me', responsible: 'me', executors: ['me'] };
const message = (id: string, text: string, ts: string) => ({ id, schema_version: 1, source: 'app', author: 'me', ts, kind: 'text', payload: { text } });
const task = (id: string, title: string, messageId: string, ts: string) => ({ id: crypto.randomUUID(), schema_version: 1, source: 'app', author: 'me', ts, kind: 'task_change',
  payload: { ref: { type: 'task', id }, data: { task: { op: 'create', title, roles: mine, status: 'todo', add: [messageId] } } } });

test('the model: views with their tasks, the tasks by id, pending events from the outbox', () => {
  const events = [message('m1', 'Позвонить в типографию', '2026-12-07T08:00:00Z'), task('t1', 'Позвонить', 'm1', '2026-12-07T08:01:00Z')];
  const queued = [{ event: message('m2', 'Ещё не отправлено', '2026-12-07T08:02:00Z') }];
  const model = buildModel(events, queued, {});
  assert.deepEqual(model.views.get('m1').taskIds, ['t1']);
  assert.equal(model.tasksById.get('t1').title, 'Позвонить');
  assert.ok(model.pending.has('m2'));
  assert.ok(model.views.has('m2'), 'a queued message is shown');
});

test('the AI switched off hides its unconfirmed tasks', () => {
  const made = task('t2', 'Предложено ИИ', 'm1', '2026-12-07T08:01:00Z');
  (made.payload.data.task as Record<string, unknown>).unconfirmed = true;
  assert.equal(buildModel([made], [], { ai_triage: false }).tasks.length, 0);
  assert.equal(buildModel([made], [], {}).tasks.length, 1);
});

test('the cache rebuilds only when the journal, the outbox, the config or the day changed', () => {
  const cache = createModelCache();
  const events = [message('m1', 'Текст', '2026-12-07T08:00:00Z')];
  let copies = 0;
  const read = () => { copies += 1; return events; };
  const limits = {};
  const first = cache.get(read, 1, [], limits);
  assert.equal(cache.get(read, 1, [], limits), first, 'a redraw of the same journal reuses the model');
  assert.equal(copies, 1, 'and does not even copy the journal');
  assert.notEqual(cache.get(read, 2, [], limits), first, 'a new generation rebuilds');
  const second = cache.get(read, 2, [], limits);
  assert.notEqual(cache.get(read, 2, [{ event: message('m3', 'В очереди', '2026-12-07T09:00:00Z') }], limits), second, 'the outbox changed');
  const third = cache.get(read, 2, [], limits);
  assert.notEqual(cache.get(read, 2, [], { ...limits }), third, 'a new config');
  assert.notEqual(modelKey(1, [], {}, 'Mon Dec 07 2026'), modelKey(1, [], {}, 'Tue Dec 08 2026'), 'a new day');
  assert.notEqual(modelKey(1, [{ event: { id: 'a' } }], {}), modelKey(1, [{ event: { id: 'a' }, error: 'нет сети' }], {}), 'a failed send');
});
