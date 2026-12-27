// Runs the real Stream-to-Python command protocol against the loopback fake-Telegram fixture, never a production bot.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { shareWorld, taskEvent, type Any } from '../test/shareworld.ts';
import { OrdersWorker } from '../src/orders/orders.ts';
import { ordersConfig } from '../src/config.ts';
import { foldTasks } from '../src/tasks/fold.ts';

const origin = new URL(process.argv[2] ?? '');
if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1') throw new Error('Only the local fictional fixture is allowed');
const w = await shareWorld();
try {
  const person = await w.person('Тестовый исполнитель'), project = randomUUID(), task = randomUUID();
  await w.owner.put({ ...taskEvent(project, {}), kind: 'project_change', payload: { ref: { type: 'project', id: project }, data: { project: { op: 'create', title: 'Проверка протокола', status: 'active', handler: { connector: 'orders_by', take: false, works: true, costs: false }, members: [{ user: person.id, sees: 'own', queue: true, money: false }] } } } });
  await w.owner.put(taskEvent(task, { op: 'create', title: 'Учебная заявка', project, status: 'todo' }));
  w.access.linkOrderIdentity(person.id, 'orders_by', 9);
  let loseAnswer = false;
  const worker = new OrdersWorker('orders_by', ordersConfig.connectors.orders_by!, { store: w.store, live: w.live, secret: () => 'k'.repeat(40), isOn: () => true,
    me: () => ({ id: '', name: 'Тестовый владелец' }), partyFor: (id) => w.share.orderParty(id, 'orders_by'),
    fetch: async (url, init) => {
      const target = new URL(url); const response = await fetch(new URL(target.pathname + target.search, origin), init);
      if (loseAnswer && target.pathname.endsWith('/commands') && response.ok) { loseAnswer = false; await response.arrayBuffer(); throw new Error('simulated lost answer'); }
      return response;
    } });
  w.share.actions.register('orders_by', worker);
  await worker.send({ task, title: 'Проверить учебный принтер', text: 'Полностью вымышленная проверка', urgent: false, field: false });
  const path = `/api/tasks/${task}/actions`;
  const command = async (action: string, params = {}) => {
    const state = await (await person.call(path)).json() as Any;
    const response = await person.call(path, 'POST', { id: randomUUID(), action, expected_version: state.version, params });
    const body = await response.json() as Any;
    return { status: response.status, body };
  };
  loseAnswer = true;
  assert.equal((await command('accept')).status, 502);
  await w.share.actions.recover();
  assert.equal(w.store.taskCommands.pending().length, 0);
  for (const action of ['pause', 'resume', 'finish', 'warranty', 'finish']) {
    const result = await command(action, action === 'finish' ? { result: 'Учебная работа выполнена' } : {});
    assert.equal(result.status, 200, JSON.stringify(result.body));
  }
  const raw = await (await fetch(new URL('/stream/orders', origin), { headers: { Authorization: `Bearer ${'k'.repeat(40)}` } })).json() as Any;
  assert.equal(raw.orders[0].episodes.length, 2);
  assert.equal(raw.orders[0].episodes[1].billable_min, 0);
  assert.equal(foldTasks(w.store.triage.taskEvents(task))[0]!.status, 'done');
  console.log('PASS: real HTTP Stream → Python bot → same Stream task; lost answer recovered, one claim, pause/resume, completion and warranty');
} finally { await w.stop(); }
