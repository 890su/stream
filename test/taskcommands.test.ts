// Tests common task-command HTTP contracts, local actions, existing sharing rules and explicit identity administration.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { check } from '../src/contracts/validate.ts';
import { actionsSchema, resultSchema } from '../src/taskactions/contracts.ts';
import { shareWorld, taskEvent, type Any } from './shareworld.ts';
import { actionWorld } from './actionworld.ts';

test('ordinary given tasks use the same commands and keep controller review and idempotent event routing', async () => {
  const w = await shareWorld();
  try {
    const anna = await w.person('Анна'), id = await w.give(w.owner, anna);
    const path = `/api/tasks/${id}/actions`;
    const state = async () => await (await anna.call(path)).json() as Any;
    let seen = await state(); check(seen, actionsSchema, 'actions');
    assert.deepEqual(seen.actions.map((a: Any) => a.id), ['accept']);
    const cmd = { id: randomUUID(), action: 'accept', expected_version: seen.version, params: {} };
    let response = await anna.call(path, 'POST', cmd); assert.equal(response.status, 200);
    const receipt = await response.json(); check(receipt, resultSchema, 'receipt');
    const count = w.store.triage.taskEvents(id).length;
    assert.deepEqual(await (await anna.call(path, 'POST', cmd)).json(), receipt);
    assert.equal(w.store.triage.taskEvents(id).length, count);
    assert.equal((await anna.call(path, 'POST', { ...cmd, action: 'start' })).status, 409);
    for (const action of ['start', 'pause', 'resume', 'finish']) {
      seen = await state();
      response = await anna.call(path, 'POST', { id: randomUUID(), action, expected_version: seen.version, params: action === 'finish' ? { result: 'Настроено' } : {} });
      assert.equal(response.status, 200, await response.text());
    }
    assert.equal((await anna.shared()).tasks[0]!.status, 'review', 'existing keeper control still applies');
    assert.equal((await anna.call(`/api/tasks/${randomUUID()}/actions`)).status, 404);
  } finally { await w.stop(); }
});

test('the owner can cancel local tasks; stale versions and injected actors are rejected', async () => {
  const w = await shareWorld();
  try {
    const id = randomUUID();
    await w.owner.put(taskEvent(id, { op: 'create', title: 'Учебная задача', status: 'todo' }));
    const path = `/api/tasks/${id}/actions`;
    const state = await (await w.owner.call(path)).json() as Any;
    const command = { id: randomUUID(), action: 'cancel', expected_version: state.version, params: { reason: 'Больше не требуется' } };
    assert.equal((await w.owner.call(path, 'POST', { ...command, actor: w.share.owner })).status, 400);
    assert.equal((await w.owner.call(path, 'POST', { ...command, params: { reason: ' ' } })).status, 400);
    await w.owner.change(id, { note: 'Изменено описание' });
    assert.equal((await w.owner.call(path, 'POST', command)).status, 409);
    command.expected_version = (await (await w.owner.call(path)).json() as Any).version;
    assert.equal((await w.owner.call(path, 'POST', command)).status, 200);
  } finally { await w.stop(); }
});

test('Telegram identity links are owner-only, unique and never inferred from names', async () => {
  const w = await shareWorld();
  try {
    const anna = await w.person('Одинаковое имя'), piotr = await w.person('Одинаковое имя');
    const path = `/api/people/${anna.id}/order-identities/orders_by`;
    assert.equal((await anna.call(path, 'PUT', { telegram_id: 9 })).status, 404);
    assert.equal((await w.owner.call(path, 'PUT', { telegram_id: '9' })).status, 400);
    assert.equal((await w.owner.call(path, 'PUT', { telegram_id: 9 })).status, 200);
    assert.equal((await w.owner.call(`/api/people/${piotr.id}/order-identities/orders_by`, 'PUT', { telegram_id: 9 })).status, 409);
    assert.equal(w.access.orderIdentity(anna.id, 'orders_by'), 9);
    assert.equal(w.access.orderIdentity(piotr.id, 'orders_by'), null);
    assert.equal((await w.owner.call(path, 'PUT', { telegram_id: null })).status, 200);
  } finally { await w.stop(); }
});

test('action descriptors never leak raw bot or client data, and queue rights do not grant other tasks', async () => {
  const w = await actionWorld();
  try {
    const state = await w.get(); check(state, actionsSchema, 'actions');
    assert.deepEqual(state.actions.map((a: Any) => a.id), ['accept', 'availability', 'decline']);
    assert.ok(!JSON.stringify(state).includes('PRIVATE'));
    assert.equal((await w.outsider.call(`/api/tasks/${w.task}/actions`)).status, 404);
    w.access.linkOrderIdentity(w.anna.id, 'orders_by', null);
    assert.match((await w.get()).unavailable, /Telegram/);
    assert.equal((await w.command(w.anna, 'accept')).status, 403);
  } finally { await w.stop(); }
});

test('the project queue shows minimal open cards and a claim exposes the order to its executor', async () => {
  const w = await actionWorld();
  try {
    const path = `/api/projects/${w.project}/order-queue`;
    const queued = await (await w.anna.call(path)).json() as Any;
    check(queued, JSON.parse(readFileSync(new URL('../contracts/project-order-queue.schema.json', import.meta.url), 'utf8')), 'queue');
    assert.deepEqual(queued.orders, [{ id: w.task, title: w.bot.order.title, remote: { number: 'Б-1', status: 'open', field: false } }]);
    assert.equal((await w.outsider.call(path)).status, 404);
    assert.equal((await w.command(w.anna, 'accept')).status, 200);
    assert.deepEqual(await (await w.anna.call(path)).json(), { orders: [] });
    const shared = await (await w.anna.call('/api/shared')).json() as Any;
    assert.deepEqual(shared.tasks.find((task: Any) => task.id === w.task)?.remote, { number: 'Б-1', status: 'accepted', field: false, warranty: false, version: 2, elapsed_ms: 0, running_since: w.bot.order.accepted_at });
  } finally { await w.stop(); }
});


test('executor mode is visible to an own-task member independently of queue permission', async () => {
  const w = await actionWorld();
  try {
    await w.owner.put(w.projectEvent([{ user: w.anna.id, sees: 'own', money: false }]));
    const shared = await (await w.anna.call('/api/shared')).json() as Any;
    const project = shared.projects.find((item: Any) => item.id === w.project);
    assert.equal(project.executor_mode, true);
    assert.equal(project.order_queue, false);
    assert.equal((await w.anna.call(`/api/projects/${w.project}/order-queue`)).status, 404);
  } finally { await w.stop(); }
});
