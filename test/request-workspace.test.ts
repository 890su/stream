// Verifies the rebuilt workspace's capture, planning, waiting, reporting and authorization against real HTTP entrances.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { check } from '../src/contracts/validate.ts';
import { actionWorld } from './actionworld.ts';
import { shareWorld, taskEvent, type Any } from './shareworld.ts';
// @ts-expect-error The same browser classifier is exercised without a DOM.
import { requestSection } from '../web/requestapi.js';

test('planning pauses the bot once, moves to planned, returns due work without resuming, and clears on resume', async () => {
  const w = await actionWorld();
  try {
    await w.command(w.anna, 'accept');
    const until = new Date(Date.now() + 3_600_000).toISOString();
    const planned = await w.command(w.anna, 'schedule', { until });
    assert.equal(planned.status, 200, JSON.stringify(planned.body));
    assert.equal(w.bot.order.status, 'paused');
    assert.equal((await w.command(w.anna, 'schedule', {}, planned.input)).status, 200);
    assert.equal(w.bot.mutations, 2);
    let workspace = await (await w.anna.call('/api/executor/workspace')).json() as Any;
    check(workspace, JSON.parse(readFileSync(new URL('../contracts/executor-workspace.schema.json', import.meta.url), 'utf8')), 'workspace');
    let task = workspace.tasks.find((item: Any) => item.id === w.task);
    assert.equal(task.execution.mode, 'scheduled');
    assert.equal(requestSection(task), 2);
    assert.equal(requestSection(task, Date.parse(until) + 1), 1);
    assert.equal((await w.command(w.anna, 'resume')).status, 200);
    workspace = await (await w.anna.call('/api/executor/workspace')).json() as Any;
    task = workspace.tasks.find((item: Any) => item.id === w.task);
    assert.equal(task.execution, undefined);
    assert.equal(requestSection(task), 1);
    assert.equal(w.bot.order.status, 'accepted');
  } finally { await w.stop(); }
});

test('waiting and report entries survive reload and cannot be performed by a different executor', async () => {
  const w = await actionWorld();
  try {
    await w.command(w.anna, 'accept');
    assert.equal((await w.command(w.anna, 'wait', { reason: 'Нужен доступ от клиента' })).status, 200);
    assert.equal((await w.command(w.piotr, 'record', { text: 'Чужая работа', kind: 'work' })).status, 403);
    const recorded = await w.command(w.anna, 'record', { text: 'Проверили настройки, 30 мин', kind: 'work' });
    assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
    assert.equal((await w.command(w.anna, 'record', {}, recorded.input)).status, 200);
    assert.equal((await w.command(w.anna, 'record', { text: 'Проверить ответ', kind: 'step' })).status, 200);
    const workspace = await (await w.anna.call('/api/executor/workspace')).json() as Any;
    const task = workspace.tasks.find((item: Any) => item.id === w.task);
    assert.equal(requestSection(task), 3);
    assert.equal(task.execution.reason, 'Нужен доступ от клиента');
    assert.equal(task.works.length, 1);
    assert.equal(task.works[0].qty, 30);
    assert.equal(task.works[0].by, 'me');
    assert.equal(task.items[0].text, 'Проверить ответ');
    assert.equal((await w.anna.change(w.task, { execution: null })).status, 409);
  } finally { await w.stop(); }
});

test('capture creates one shared task, retries safely, and refuses an inaccessible project', async () => {
  const w = await shareWorld();
  try {
    const anna = await w.person('Учебный исполнитель'), project = randomUUID();
    await w.owner.put({ ...taskEvent(project, {}), kind: 'project_change', payload: { ref: { type: 'project', id: project }, data: { project: { op: 'create', title: 'Учебный сервис', status: 'active', members: [{ user: anna.id, sees: 'own', money: false }] } } } });
    const input = { id: randomUUID(), project, title: 'Настроить учебный принтер', text: 'Описание из сообщения', field: false, urgent: false };
    assert.equal((await anna.call('/api/executor/capture', 'POST', input)).status, 200);
    assert.equal((await anna.call('/api/executor/capture', 'POST', input)).status, 200);
    const workspace = await (await anna.call('/api/executor/workspace')).json() as Any;
    assert.equal(workspace.tasks.filter((item: Any) => item.id === input.id).length, 1);
    assert.equal(workspace.tasks[0].title, input.title);
    const command = async (action: string, params = {}) => {
      const state = await (await anna.call(`/api/tasks/${input.id}/actions`)).json() as Any;
      const response = await anna.call(`/api/tasks/${input.id}/actions`, 'POST', { id: randomUUID(), action, expected_version: state.version, params });
      assert.equal(response.status, 200, JSON.stringify(await response.json()));
    };
    await command('schedule', { until: new Date(Date.now() + 3_600_000).toISOString() });
    let updated = await (await anna.call('/api/executor/workspace')).json() as Any;
    assert.equal(requestSection(updated.tasks[0]), 2);
    await command('start');
    await command('wait', { reason: 'Ждём подтверждение' });
    updated = await (await anna.call('/api/executor/workspace')).json() as Any;
    assert.equal(requestSection(updated.tasks[0]), 3);
    await command('resume');
    updated = await (await anna.call('/api/executor/workspace')).json() as Any;
    assert.equal(requestSection(updated.tasks[0]), 1);
    assert.equal((await anna.call('/api/executor/capture', 'POST', { ...input, id: randomUUID(), project: randomUUID() })).status, 403);
    assert.equal((await anna.call('/api/executor/capture', 'POST', { ...input, title: 'Другое содержимое' })).status, 409);
  } finally { await w.stop(); }
});

test('a lost pause response is recovered before the plan appears and old plans cannot reopen completed work', async () => {
  const w = await actionWorld();
  try {
    await w.command(w.anna, 'accept');
    w.bot.breakAfterCommit = true;
    const input = { id: randomUUID(), action: 'schedule', expected_version: (await w.get()).version, params: { until: new Date(Date.now() + 3_600_000).toISOString() } };
    assert.equal((await w.command(w.anna, 'schedule', {}, input)).status, 502);
    await w.share.actions.recover();
    const task = (await (await w.anna.call('/api/executor/workspace')).json() as Any).tasks.find((item: Any) => item.id === w.task);
    assert.equal(task.execution.mode, 'scheduled');
    assert.equal(w.bot.mutations, 2);
    await w.command(w.anna, 'finish', { result: 'Проверили учебный принтер' });
    assert.equal((await w.command(w.anna, 'schedule', {}, input)).status, 200);
    const closed = (await (await w.anna.call('/api/executor/workspace')).json() as Any).tasks.find((item: Any) => item.id === w.task);
    assert.equal(closed.remote.status, 'done');
    assert.equal(closed.execution, undefined);
  } finally { await w.stop(); }
});
