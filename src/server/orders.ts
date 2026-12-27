// The order bots in the app (CONCEPT.md §2.15): a worker per connector of registry/orders.json and POST /api/orders/send —
// { task, title, text, urgent, field } — which publishes a task as an order of its project's bot.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from './live.ts';
import { ordersConfig } from '../config.ts';
import { OrdersWorker } from '../orders/orders.ts';
import type { OrderFetch } from '../orders/client.ts';
import { foldTasks } from '../tasks/fold.ts';
import { foldProjects } from '../tasks/projects.ts';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';

export type OrdersOptions = { fetch?: OrderFetch; me?: (account: string) => { id: string; name: string } };

export function createOrders({ store, live, secret, isOn, me, options, partyFor }: {
  store: JournalStore; live: LiveFeed; secret: (name: string) => string | undefined; isOn: (id: string) => boolean; me: (account: string) => { id: string; name: string }; options: OrdersOptions; partyFor?: (id: number, connector: string) => string | null;
}) {
  const workers = new Map(Object.entries(ordersConfig.connectors).map(([id, config]) => [id, new OrdersWorker(id, config, { store, live, secret: () => secret(config.secret), isOn: () => isOn(id),
    me: () => (options.me ?? me)(config.me_account), partyFor: (person) => partyFor?.(person, id) ?? null, ...(options.fetch ? { fetch: options.fetch } : {}) })]));

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let body: Record<string, unknown>;
    try { body = JSON.parse((await readBody(request, 64 * 1024)).toString('utf8') || '{}') ?? {}; } catch { throw new HttpError(400, 'Некорректный JSON'); }
    const text = (key: string, max: number) => (typeof body[key] === 'string' ? (body[key] as string).trim().slice(0, max) : '');
    const task = text('task', 36).toLowerCase();
    const title = text('title', 500);
    if (!/^[0-9a-f-]{36}$/.test(task)) throw new HttpError(400, 'Не указана задача');
    if (!title) throw new HttpError(400, 'Напишите, что нужно сделать');
    const found = foldTasks(store.triage.taskEvents(task))[0];
    const project = foldProjects(store.triage.projectEvents()).find((item) => item.id === found?.project);
    const worker = workers.get(project?.handler?.connector ?? '');
    if (!found) throw new HttpError(404, 'Задача ещё не дошла до сервера — повторите через несколько секунд');
    if (!worker) throw new HttpError(409, 'У проекта задачи нет обработчика — выберите его в «Изменить» проекта');
    const order = await worker.send({ task, title, text: text('text', 6000), urgent: body.urgent !== false, field: body.field === true });
    json(response, 200, { number: order.number, url: order.url });
  }
  return { route, workers, start: () => { for (const worker of workers.values()) worker.start(); }, stop: () => { for (const worker of workers.values()) worker.stop(); } };
}
