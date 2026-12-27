// Builds a real two-app HTTP fixture with a versioned fake order bot and the production OrdersWorker command adapter.
import { randomUUID } from 'node:crypto';
import { shareWorld, type Any, taskEvent } from './shareworld.ts';
import { OrdersWorker } from '../src/orders/orders.ts';
import { ordersConfig } from '../src/config.ts';
import { foldTasks } from '../src/tasks/fold.ts';
import type { Order } from '../src/orders/client.ts';

export const initialOrder = (): Order => ({ id: 1, number: 'Б-1', version: 1, source: 'dm', key: null, status: 'open', urgent: true, field: false, warranty: false,
  title: 'Проверить тестовый принтер', text: 'PRIVATE-CLIENT-TEXT', author: { id: 20, name: 'PRIVATE-AUTHOR' }, executor: null,
  contact: { phone: '+375291112233', name: 'PRIVATE-CLIENT', counterparty: 'PRIVATE-COMPANY' }, created_at: new Date().toISOString(), accepted_at: null, closed_at: null, result: '', episodes: [], url: null });

export async function actionWorld() {
  const w = await shareWorld();
  try {
  const anna = await w.person('Анна'), piotr = await w.person('Пётр'), outsider = await w.person('Другой');
  const project = randomUUID();
  const projectEvent = (members: Any[]) => ({ ...taskEvent(project, {}), kind: 'project_change', payload: { ref: { type: 'project', id: project }, data: { project: { op: 'create', title: 'Учебные заявки', status: 'active', handler: { connector: 'orders_by', take: true, works: true, costs: false }, members } } } });
  await w.owner.put(projectEvent([{ user: anna.id, sees: 'own', queue: true, money: false }, { user: piotr.id, sees: 'all', money: false }]));
  w.access.linkOrderIdentity(anna.id, 'orders_by', 9); w.access.linkOrderIdentity(piotr.id, 'orders_by', 10);
  const bot = { order: initialOrder(), calls: 0, mutations: 0, breakAfterCommit: false, malformed: false, receipts: new Map<string, { raw: string; order: Order }>() };
  const fetchBot = async (url: string, init: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (init.method === 'GET') return reply(200, { ok: true, orders: [bot.order] });
    if (!new URL(url).pathname.endsWith('/commands')) return reply(200, { ok: true });
    bot.calls++;
    const body = JSON.parse(String(init.body)), old = bot.receipts.get(body.id), raw = JSON.stringify(body);
    if (old) return old.raw === raw ? reply(200, { ok: true, duplicate: true, command: body.id, order: old.order }) : reply(409, { ok: false });
    if (body.expected_version !== bot.order.version) return reply(409, { ok: false });
    if (body.operation === 'accept' && bot.order.status !== 'open') return reply(409, { ok: false });
    if (body.operation !== 'accept' && bot.order.executor?.id !== body.actor.id) return reply(403, { ok: false });
    bot.order = { ...bot.order, version: bot.order.version! + 1 };
    if (body.operation === 'accept') {
      bot.order.status = 'accepted'; bot.order.executor = body.actor; bot.order.accepted_at = new Date().toISOString();
      bot.order.episodes.push({ n: 1, status: 'active', field: false, warranty: false, executor: body.actor, started_at: bot.order.accepted_at, ended_at: null, actual_min: null, billable_min: null, result: '', intervals: [{ start: bot.order.accepted_at, end: null }] });
    } else if (body.operation === 'pause') bot.order.status = 'paused';
    else if (body.operation === 'resume') bot.order.status = 'accepted';
    else if (body.operation === 'finish') { bot.order.status = 'done'; bot.order.closed_at = new Date().toISOString(); bot.order.result = body.params.result; }
    bot.mutations++;
    bot.receipts.set(body.id, { raw, order: structuredClone(bot.order) });
    if (bot.breakAfterCommit) { bot.breakAfterCommit = false; throw new Error('answer lost after bot commit'); }
    return reply(200, { ok: true, duplicate: false, command: body.id, order: bot.malformed ? { id: 99 } : bot.order });
  };
  const worker = new OrdersWorker('orders_by', ordersConfig.connectors.orders_by!, { store: w.store, live: w.live, secret: () => 'k'.repeat(40), isOn: () => true,
    me: () => ({ id: '1', name: 'Владелец' }), fetch: fetchBot, partyFor: (id) => w.share.orderParty(id, 'orders_by') });
  w.share.actions.register('orders_by', worker); await worker.poll();
  const task = foldTasks(w.store.triage.taskEvents()).find((t) => t.remote?.id === 1)!.id;
  const get = async (user = anna) => await (await user.call(`/api/tasks/${task}/actions`)).json() as Any;
  const command = async (user: typeof anna, action: string, params = {}, input?: Any) => {
    const state = await get(user);
    const body = input ?? { id: randomUUID(), action, expected_version: state.version, params };
    const response = await user.call(`/api/tasks/${task}/actions`, 'POST', body);
    return { status: response.status, body: await response.json() as Any, input: body };
  };
  return { ...w, anna, piotr, outsider, project, projectEvent, worker, bot, task, get, command };
  } catch (error) { await w.stop(); throw error; }
}
