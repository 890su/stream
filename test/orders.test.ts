// The link with an order bot (CONCEPT.md §2.15) on a made-up bot: what its orders do to tasks and what Stream sends to it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { temporaryStore, token } from './helpers.ts';
import { createApp } from '../src/server/http.ts';
import { LiveFeed } from '../src/server/live.ts';
import { OrdersWorker } from '../src/orders/orders.ts';
import { orderTaskId, worksForTable } from '../src/orders/sync.ts';
import type { Order } from '../src/orders/client.ts';
import { foldTasks, type Task } from '../src/tasks/fold.ts';
import { kindsConfig, ordersConfig, worksConfig } from '../src/config.ts';
import { isClosed, stageTo, stateOf } from '../src/exchange/states.ts';

const SECRET = 'k'.repeat(40);
const ME = { id: '1', name: 'Владелец' };
const person = (id: number, name: string) => ({ id, name });
const order = (id: number, rest: Partial<Order> = {}): Order => ({ id, number: `Б-${id}`, source: 'dm', key: null, status: 'open', urgent: true, field: false, warranty: false, title: 'Не печатает принтер', text: 'Принтер в офисе\nТелефон: +375291112233',
  author: person(7, 'Борис'), executor: null, contact: { phone: '+375291112233', name: 'Анна', counterparty: '' }, created_at: '2026-12-14T09:00:00+00:00', accepted_at: null, closed_at: null, result: '', episodes: [], url: `https://t.me/c/1/${id}`, ...rest });
const episode = (n: number, rest = {}) => ({ n, status: 'done', warranty: false, field: false, executor: person(9, 'Иван'), started_at: '2026-12-14T10:00:00+00:00', ended_at: '2026-12-14T11:20:00+00:00', actual_min: 80, billable_min: 90, result: 'Заменил ролик', ...rest });

// A bot with a list of orders; `fail` breaks it.
function fakeBot() {
  const bot = { orders: [] as Order[], created: [] as any[], works: [] as any[], calls: 0, fail: 0 };
  const fetch = async (url: string, init: RequestInit) => {
    bot.calls += 1;
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (bot.fail) return reply(bot.fail, { ok: false });
    if ((init.headers as Record<string, string>).Authorization !== `Bearer ${SECRET}`) return reply(403, { ok: false });
    const path = new URL(url).pathname;
    if (init.method === 'GET') return reply(200, { ok: true, orders: bot.orders });
    const body = JSON.parse(String(init.body));
    const works = /^\/stream\/orders\/(\d+)\/works$/.exec(path);
    if (works) { bot.works.push([Number(works[1]), body]); return reply(200, { ok: true, changed: true }); }
    const known = bot.orders.find((item) => item.key === body.key);
    if (known) return reply(200, { ok: true, duplicate: true, order: known });
    bot.created.push(body);
    const made = order(40 + bot.created.length, { source: 'stream', key: body.key, title: body.title, text: body.text || body.title, author: person(1, 'Владелец') });
    bot.orders.push(made);
    return reply(200, { ok: true, duplicate: false, order: made });
  };
  return { bot, fetch };
}

function setup(handler: unknown = { connector: 'orders_by', take: true, works: true, costs: false }) {
  const storage = temporaryStore();
  const { store } = storage;
  const { bot, fetch } = fakeBot();
  const project = randomUUID();
  const write = (kind: string, ref: { type: string; id: string }, data: Record<string, unknown>) => store.appendEvent({ id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(), kind, payload: { ref, data } } as never);
  write('project_change', { type: 'project', id: project }, { project: { op: 'create', title: '890.by', kind: 'stream', status: 'active', handler } });
  const state = { on: true, secret: SECRET as string | undefined };
  const worker = new OrdersWorker('orders_by', ordersConfig.connectors.orders_by!, { store, live: new LiveFeed(), secret: () => state.secret, isOn: () => state.on, me: () => ME, fetch });
  const tasks = () => foldTasks(store.triage.taskEvents());
  const task = (id: number) => tasks().find((item) => item.remote?.id === id)!;
  const change = (id: string, data: Record<string, unknown>) => write('task_change', { type: 'task', id }, { task: data });
  const count = () => store.triage.taskEvents().length;
  return { ...storage, bot, fetch, project, worker, tasks, task, change, write, count, state };
}

test('an order of the bot becomes one task of the project and follows it to the end', async () => {
  const s = setup();
  try {
    s.bot.orders = [order(12)];
    await s.worker.poll();
    let task = s.task(12);
    assert.deepEqual({ title: task.title, project: task.project, status: task.status, executors: task.roles.executors, author: task.roles.author, members: task.roles.members, number: task.remote!.number },
      { title: 'Не печатает принтер', project: s.project, status: 'todo', executors: ['name:Группа заявок'], author: 'name:Борис', members: ['tel:+375291112233'], number: 'Б-12' });
    const written = s.count();
    await s.worker.poll(); await s.worker.poll();
    assert.equal(s.count(), written, 'the same answer writes nothing');

    s.bot.orders = [order(12, { status: 'accepted', executor: person(9, 'Иван'), accepted_at: '2026-12-14T10:00:00+00:00', episodes: [episode(1, { status: 'active', ended_at: null, actual_min: null, billable_min: null, result: '' })] })];
    await s.worker.poll();
    assert.deepEqual(s.task(12).roles.executors, ['name:Иван']);
    assert.equal(s.task(12).works, undefined, 'a running timer is not a work yet');

    s.bot.orders = [order(12, { status: 'done', executor: person(9, 'Иван'), closed_at: '2099-01-01T11:20:00+00:00', result: 'Заменил ролик', episodes: [episode(1)] })];
    await s.worker.poll();
    task = s.task(12);
    assert.equal(task.status, 'done');
    assert.deepEqual(task.report, { note: 'Заменил ролик', duration_min: 80, missing: [] });
    assert.deepEqual(task.works!.map((item) => [item.text, item.qty, item.unit, item.act, item.fields]), [['Заменил ролик', 80, 'min', true, { who: 'Иван', billable_min: 90 }]]);
    assert.equal(s.tasks().length, 1);
    assert.deepEqual(s.bot.works, [], 'the bot’s own time is not sent back to it');
  } finally { s.cleanup(); }
});

test('accepted by me it is mine; a refusal frees it; a warranty brings it back', async () => {
  const s = setup();
  try {
    const mine = { executor: person(1, 'Владелец') };
    s.bot.orders = [order(5, { status: 'accepted', ...mine })]; await s.worker.poll();
    assert.deepEqual(s.task(5).roles.executors, ['me']);
    s.bot.orders = [order(5, { episodes: [episode(1, { status: 'refused', result: '' })] })]; await s.worker.poll();
    assert.deepEqual([s.task(5).roles.executors, s.task(5).works ?? []], [['name:Группа заявок'], []], 'refused work is nobody’s');
    s.bot.orders = [order(5, { status: 'done', ...mine, closed_at: '2099-01-01T00:00:00+00:00', episodes: [episode(2)] })]; await s.worker.poll();
    assert.equal(s.task(5).status, 'done');
    s.bot.orders = [order(5, { status: 'accepted', warranty: true, ...mine, episodes: [episode(2), episode(3, { status: 'active', ended_at: null })] })]; await s.worker.poll();
    assert.equal(s.task(5).status, 'todo');
    s.bot.orders = [order(5, { status: 'deleted' })]; await s.worker.poll();
    assert.deepEqual([s.task(5).status, s.task(5).report!.note], ['cancelled', 'Заявка удалена в боте']);
  } finally { s.cleanup(); }
});

test('what the owner edited here stays; the same text edited in the bot follows', async () => {
  const s = setup();
  try {
    s.bot.orders = [order(1), order(2)]; await s.worker.poll();
    s.change(s.task(1).id, { op: 'update', title: 'Мой заголовок', note: 'Моё описание' });
    s.bot.orders = [order(1, { title: 'Новое', text: 'Новый текст' }), order(2, { title: 'Новое', text: 'Новый текст' })]; await s.worker.poll();
    assert.deepEqual([s.task(1).title, s.task(1).note], ['Мой заголовок', 'Моё описание']);
    assert.deepEqual([s.task(2).title, s.task(2).note], ['Новое', 'Новый текст']);
    s.change(s.task(1).id, { op: 'update', status: 'done' });
    s.bot.orders = [order(1, { title: 'Ещё', status: 'accepted', executor: person(9, 'Иван') })]; await s.worker.poll();
    assert.equal(s.task(1).status, 'done', 'a task closed here is not opened by a change there');
  } finally { s.cleanup(); }
});

test('orders closed before the link are history; nothing is taken without the choice, the key or the switch', async () => {
  const s = setup();
  try {
    s.bot.orders = [order(1, { status: 'done', closed_at: '2020-01-01T00:00:00+00:00' }), order(2)]; await s.worker.poll();
    assert.deepEqual(s.tasks().map((task) => task.remote!.id), [2]);
    s.state.on = false; const calls = s.bot.calls; await s.worker.poll();
    assert.equal(s.bot.calls, calls);
    s.state.on = true; s.state.secret = undefined; await s.worker.poll();
    assert.equal(s.bot.calls, calls);
    assert.equal(s.store.status.get('orders_by')!.state, 'error');
  } finally { s.cleanup(); }
  const closed = setup({ connector: 'orders_by', take: false, works: false, costs: false });
  try { closed.bot.orders = [order(2)]; await closed.worker.poll(); assert.equal(closed.tasks().length, 0); } finally { closed.cleanup(); }
  const none = setup(null);
  try { none.bot.orders = [order(2)]; await none.worker.poll(); assert.equal(none.bot.calls, 0, 'no project — the bot is not asked'); } finally { none.cleanup(); }
});

test('a bot that fails is said on «Система» and loses nothing', async () => {
  const s = setup();
  try {
    s.bot.fail = 403; await s.worker.poll();
    assert.match(s.store.status.get('orders_by')!.detail!, /ключ/);
    s.bot.fail = 0; s.bot.orders = [order(3)]; await s.worker.poll();
    assert.equal(s.store.status.get('orders_by')!.state, 'ok');
    assert.equal(s.tasks().length, 1);
    s.bot.orders = [order(4, { episodes: null as never }), order(6)]; await s.worker.poll();
    assert.deepEqual(s.tasks().map((task) => task.remote!.id).sort(), [3, 6], 'one broken order does not stop the others');
    assert.equal(s.store.status.get('orders_by')!.state, 'error');
  } finally { s.cleanup(); }
});

test('a task is published once, its task stays the same one, and its works go to the table', async () => {
  const s = setup();
  try {
    const id = randomUUID();
    s.change(id, { op: 'create', title: 'Настроить роутер', project: s.project, roles: { author: 'me', responsible: 'me', executors: ['me'] } });
    const input = { task: id, title: 'Настроить роутер', text: 'Офис на Тестовой', urgent: false, field: true };
    const made = await s.worker.send(input);
    assert.equal(made.number, 'Б-41');
    assert.deepEqual(s.bot.created, [{ key: id, title: 'Настроить роутер', text: 'Офис на Тестовой', urgent: false, field: true, author: { id: 1, name: 'Владелец' } }]);
    const task = s.task(41);
    assert.deepEqual([task.id, task.roles.executors, task.roles.controller, task.title], [id, ['name:Группа заявок'], 'me', 'Настроить роутер']);
    await assert.rejects(s.worker.send(input), /Б-41/);
    await s.worker.poll();
    assert.equal(s.tasks().length, 1, 'its order is not taken as a second task');
    assert.equal(orderTaskId('orders_by', s.bot.orders[0]!), id);

    const type = (key: string) => worksConfig.types.find((item) => item.key === key)!.id;
    s.change(id, { op: 'update', works_set: [{ id: 'a', at: '2026-12-14T10:00:00Z', type: type('equipment'), text: 'Роутер', qty: 1, unit: 'шт', cost: 150, price: 220, currency: 'BYN', act: true }] });
    await s.worker.poll(); await s.worker.poll();
    assert.deepEqual(s.bot.works, [[41, { text: 'Роутер — 1 шт — 220 BYN', price: 220, cost: null }]], 'sent once; the costs are not told');
    s.change(id, { op: 'update', works_remove: ['a'] });
    await s.worker.poll();
    assert.deepEqual(s.bot.works.at(-1), [41, { text: '', price: null, cost: null }], 'removed here — cleared there');
  } finally { s.cleanup(); }
});

test('the sums for the table: the agreement first, one currency, the costs only when asked', () => {
  const type = (key: string) => worksConfig.types.find((item) => item.key === key)!.id;
  const work = (id: string, rest: object) => ({ id, at: '2026-12-14T10:00:00Z', type: null, text: '', ...rest });
  const task = { works: [work('order-orders-by-1-1', { text: 'Из бота', qty: 60, unit: 'min' }), work('a', { type: type('work'), text: 'Настройка', qty: 90, unit: 'min', price: 100, currency: 'BYN', act: true, cost: 10 }),
    work('b', { type: type('parts'), text: 'Кабель', price: 30, cost: 12, currency: 'PLN', act: true }), work('c', { type: type('deal'), price: 80, currency: 'BYN' }), work('d', { type: type('payment'), price: 50, currency: 'BYN' })] } as unknown as Task;
  assert.deepEqual(worksForTable(task, { currency: 'BYN', costs: true, connector: 'orders_by' }), { text: 'Настройка — 90 мин — 100 BYN\nКабель — 30 PLN', price: 80, cost: 10 });
  assert.equal(worksForTable({ works: task.works!.slice(0, 1) } as Task, { currency: 'BYN', costs: true, connector: 'orders_by' }), null);
});

test('the states of the bot are a table: every one it has is named, an unknown one closes nothing; a stage only moves forward', () => {
  const { states } = ordersConfig.connectors.orders_by!;
  assert.deepEqual(['open', 'accepted', 'paused', 'done', 'cancelled', 'deleted'].map((state) => stateOf(states, state).status), ['todo', 'todo', 'todo', 'done', 'cancelled', 'cancelled']);
  assert.equal(stateOf(states, 'archived').status, 'todo');
  assert.equal(isClosed(states, 'archived'), false);
  const visit = kindsConfig.kinds.find((kind) => kind.key === 'visit')!;
  assert.equal(stageTo(states, 'accepted', visit, 'agree')!.id, 'planned');
  assert.equal(stageTo(states, 'accepted', visit, null)!.id, 'planned');
  assert.equal(stageTo(states, 'accepted', visit, 'onsite'), null, 'the owner is further already');
  assert.equal(stageTo(states, 'paused', visit, 'agree'), null);
  assert.equal(stageTo(states, 'accepted', { stages: visit.stages }, 'agree'), null, 'a kind of the owner without a key');
  assert.equal(stageTo(states, 'accepted', { key: 'visit', stages: [] }, null), null);
});

test('in a project of visits an accepted order moves the task to «Назначено»; the works of its parts go to the same row', async () => {
  const s = setup();
  try {
    const visit = kindsConfig.kinds.find((kind) => kind.key === 'visit')!;
    s.write('project_change', { type: 'project', id: s.project }, { project: { op: 'update', task_kind: visit.id } });
    s.bot.orders = [order(8)]; await s.worker.poll();
    assert.deepEqual([s.task(8).stage, s.task(8).status], ['agree', 'todo']);
    s.bot.orders = [order(8, { status: 'accepted', executor: person(9, 'Иван') })]; await s.worker.poll();
    assert.deepEqual([s.task(8).stage, s.task(8).status], ['planned', 'todo']);
    s.change(s.task(8).id, { op: 'update', stage: 'onsite', status: 'doing' });
    s.bot.orders = [order(8, { status: 'paused', executor: person(9, 'Иван') })]; await s.worker.poll();
    s.bot.orders = [order(8, { status: 'accepted', executor: person(9, 'Иван') })]; await s.worker.poll();
    assert.deepEqual([s.task(8).stage, s.task(8).status], ['onsite', 'doing'], 'what the owner set here is not taken back');
    const part = randomUUID(); const inner = randomUUID(); const own = randomUUID();
    const line = (id: string, text: string) => [{ id, at: '2026-12-24T10:00:00Z', type: null, text, qty: 1, unit: 'шт' }];
    s.change(part, { op: 'create', title: 'Кабель', parent: s.task(8).id, works_set: line('p', 'Кабель') });
    s.change(inner, { op: 'create', title: 'Разъёмы', parent: part, works_set: line('i', 'Разъёмы') });
    s.change(own, { op: 'create', title: 'Чужое', works_set: line('x', 'Чужое') });
    await s.worker.poll();
    assert.deepEqual(s.bot.works.at(-1), [8, { text: 'Кабель — 1 шт\nРазъёмы — 1 шт', price: null, cost: null }]);
  } finally { s.cleanup(); }
});

test('POST /api/orders/send: the owner only, a task of a linked project only', async () => {
  const s = setup();
  const id = randomUUID(); const stray = randomUUID();
  s.change(id, { op: 'create', title: 'Роутер', project: s.project });
  s.change(stray, { op: 'create', title: 'Без проекта' });
  process.env.STREAM_ORDERS_BY_SECRET = SECRET;
  const server = createApp({ store: s.store, ownerToken: token, orders: { fetch: s.fetch, me: () => ME } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const post = (body: unknown, auth = token) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/orders/send`, { method: 'POST', headers: { Authorization: `Bearer ${auth}` }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ task: id, title: 'Роутер' }, 'wrong')).status, 401);
    assert.equal((await post({ task: id, title: ' ' })).status, 400);
    assert.equal((await post({ task: stray, title: 'x' })).status, 409);
    assert.equal((await post({ task: randomUUID(), title: 'x' })).status, 404);
    const answer = await post({ task: id, title: 'Роутер', text: 'Адрес' });
    assert.equal(answer.status, 200);
    assert.equal(((await answer.json()) as { number: string }).number, 'Б-41');
    assert.equal((await post({ task: id, title: 'Роутер' })).status, 409);
    assert.equal(s.bot.created.length, 1);
  } finally { delete process.env.STREAM_ORDERS_BY_SECRET; server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); s.cleanup(); }
});
