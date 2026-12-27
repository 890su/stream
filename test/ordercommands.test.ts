// Verifies the production command bridge's concurrency, reconciliation, recovery and protection against raw status edits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { actionWorld } from './actionworld.ts';
import { TaskActions } from '../src/taskactions/service.ts';
import { foldTasks } from '../src/tasks/fold.ts';
import { check } from '../src/contracts/validate.ts';
import { resultSchema } from '../src/taskactions/contracts.ts';

test('two app executors race through the common API: one claim, one episode, one Stream task', async () => {
  const w = await actionWorld();
  try {
    const state = await w.get();
    const first = { id: randomUUID(), action: 'accept', expected_version: state.version, params: {} };
    const second = { ...first, id: randomUUID() };
    const results = await Promise.all([w.command(w.anna, 'accept', {}, first), w.command(w.piotr, 'accept', {}, second)]);
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    // A queue-only member loses access as soon as the other executor claims the order.
    assert.ok(results.some((r) => [403, 404, 409].includes(r.status)), JSON.stringify(results.map((r) => r.status)));
    assert.equal(w.bot.mutations, 1); assert.equal(w.bot.order.episodes.length, 1);
    const task = foldTasks(w.store.triage.taskEvents(w.task))[0]!;
    assert.equal(task.remote!.version, 2);
    assert.deepEqual(task.roles.executors, [`user:${w.bot.order.executor!.id === 9 ? w.anna.id : w.piotr.id}`]);
    assert.equal(foldTasks(w.store.triage.taskEvents()).length, 1);
  } finally { await w.stop(); }
});

test('confirmed commands update the same projection, raw edits cannot bypass them and another executor cannot finish', async () => {
  const w = await actionWorld();
  try {
    const accepted = await w.command(w.anna, 'accept'); assert.equal(accepted.status, 200); check(accepted.body, resultSchema, 'receipt');
    assert.equal((await w.anna.change(w.task, { status: 'done' })).status, 409);
    assert.equal((await w.owner.change(w.task, { roles: { executors: ['me'] } })).status, 409);
    assert.equal((await w.command(w.piotr, 'finish', { result: 'Чужой отчёт' })).status, 403);
    assert.equal((await w.command(w.anna, 'pause')).status, 200);
    assert.equal((await w.get()).state, 'paused');
    assert.equal((await w.command(w.anna, 'resume')).status, 200);
    assert.equal((await w.command(w.anna, 'finish', { result: 'Проверено' })).status, 200);
    assert.equal(foldTasks(w.store.triage.taskEvents(w.task))[0]!.status, 'done');
    const old = accepted.input;
    await w.worker.command(w.task, old as never, { user: w.anna.id, id: 9, name: 'Анна' });
    assert.equal(foldTasks(w.store.triage.taskEvents(w.task))[0]!.status, 'done', 'replayed old snapshot cannot reopen a newer done order');
  } finally { await w.stop(); }
});

test('a Telegram change produces a conflict and refreshes Stream before the next command', async () => {
  const w = await actionWorld();
  try {
    await w.command(w.anna, 'accept');
    const state = await w.get();
    w.bot.order.status = 'paused'; w.bot.order.version!++;
    const response = await w.command(w.anna, 'pause', {}, { id: randomUUID(), action: 'pause', expected_version: state.version, params: {} });
    assert.equal(response.status, 409); assert.equal((await w.get()).state, 'paused');
    assert.equal((await w.command(w.anna, 'resume')).status, 200);
  } finally { await w.stop(); }
});

test('lost bot answer is recovered from a persistent request without another mutation', async () => {
  const w = await actionWorld();
  try {
    w.bot.breakAfterCommit = true;
    const response = await w.command(w.anna, 'accept');
    assert.equal(response.status, 502); assert.equal(w.bot.mutations, 1);
    assert.equal(w.store.taskCommands.pending().length, 1);
    w.access.rename(w.anna.id, 'Новое имя');
    const restarted = new TaskActions({ hub: w.share.hub, owner: w.share.owner, active: (user) => user === w.share.owner || w.access.get(user)?.state === 'active',
      name: (user) => w.access.get(user)?.name ?? 'Владелец', identity: (user, connector) => w.access.orderIdentity(user, connector), journals: () => [w.store] });
    restarted.register('orders_by', w.worker); await restarted.recover();
    assert.equal(w.bot.mutations, 1); assert.equal(w.store.taskCommands.pending().length, 0);
    assert.equal(w.store.taskCommands.get(w.anna.id, response.input.id)!.result!.status, 'done');
    assert.equal(foldTasks(w.store.triage.taskEvents(w.task))[0]!.remote!.executor_id, 9);
  } finally { await w.stop(); }
});

test('a committed remote command with a failed Stream write is reconciled once', async () => {
  const w = await actionWorld();
  const append = w.store.appendEvent.bind(w.store);
  try {
    let fail = true;
    w.store.appendEvent = ((event: any) => { if (fail && event.kind === 'task_change') { fail = false; throw new Error('simulated Stream write failure'); } return append(event); }) as typeof w.store.appendEvent;
    const response = await w.command(w.anna, 'accept'); assert.equal(response.status, 500);
    await w.share.actions.recover();
    assert.equal(w.bot.mutations, 1); assert.equal(w.store.taskCommands.pending().length, 0);
    assert.equal(foldTasks(w.store.triage.taskEvents(w.task))[0]!.remote!.version, 2);
  } finally { w.store.appendEvent = append; await w.stop(); }
});

test('revoked access prevents pending commands being sent again', async () => {
  const w = await actionWorld();
  try {
    w.bot.breakAfterCommit = true; await w.command(w.anna, 'accept');
    const calls = w.bot.calls;
    w.access.setState(w.anna.id, 'closed'); await w.share.actions.recover();
    assert.equal(w.bot.calls, calls); assert.equal(w.store.taskCommands.pending().length, 0);
    assert.equal((await w.anna.call(`/api/tasks/${w.task}/actions`)).status, 403);
  } finally { await w.stop(); }
});

test('malformed bot output never becomes a confirmed Stream receipt', async () => {
  const w = await actionWorld();
  try {
    w.bot.malformed = true; const response = await w.command(w.anna, 'accept');
    assert.equal(response.status, 502); assert.equal(w.store.taskCommands.pending().length, 1);
    w.bot.malformed = false; await w.share.actions.recover();
    assert.equal(w.bot.mutations, 1); assert.equal(w.store.taskCommands.pending().length, 0);
  } finally { await w.stop(); }
});
