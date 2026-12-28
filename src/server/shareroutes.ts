// The routes Stream and the tasks app have in common (CONCEPT.md §2.16), for whoever entered: /api/shared — the tasks others gave me,
// /api/push — this device's notifications and my quiet hours.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import type { ShareHub } from '../share/hub.ts';
import type { Pusher } from '../push/pusher.ts';
import type { Reminders } from '../push/reminders.ts';
import type { TaskActions } from '../taskactions/service.ts';
import { taskActionRoutes } from './taskactions.ts';

export interface ShareOptions { hub: ShareHub; pusher: Pusher; reminders: Reminders; actions?: TaskActions; orderParty?: (id: number, connector: string) => string | null }

// true — the route was one of these.
export async function shareRoutes(request: IncomingMessage, response: ServerResponse, path: string, user: string, { hub, pusher, reminders, actions }: ShareOptions): Promise<boolean> {
  const { method } = request;
  if (actions && await taskActionRoutes(request, response, path, user, actions)) return true;
  if (path === '/api/executor/workspace' && method === 'GET') { json(response, 200, hub.workspace(user)); return true; }
  if (path === '/api/executor/active' && method === 'GET') { json(response, 200, { orders: hub.activeOrders(user) }); return true; }
  const queue = /^\/api\/projects\/([0-9a-f-]{36})\/order-queue$/.exec(path);
  if (queue && method === 'GET') {
    const orders = hub.orderQueue(user, queue[1]!);
    if (!orders) throw new HttpError(404, 'Очередь недоступна');
    json(response, 200, { orders }); return true;
  }
  if (path === '/api/shared' && method === 'GET') { json(response, 200, hub.snapshot(user)); return true; }
  if (path !== '/api/push') return false;
  const { store } = pusher;
  if (method === 'GET') { json(response, 200, { key: pusher.publicKey, quiet: store.quiet(user), devices: store.of(user).length }); return true; }
  if (method !== 'POST') throw new HttpError(405, 'Метод не поддерживается');
  let body: { subscription?: unknown; remove?: unknown; quiet?: unknown; tz?: unknown };
  try { body = JSON.parse((await readBody(request, 8192)).toString('utf8')) ?? {}; } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
  const { tz } = store.quiet(user);
  if (body.quiet !== undefined) store.setQuiet(user, body.quiet);
  if (body.tz !== undefined) store.setZone(user, body.tz);
  if (store.quiet(user).tz !== tz) reminders.zoneChanged(user);
  if (body.subscription !== undefined) store.subscribe(user, body.subscription);
  if (body.remove !== undefined) store.unsubscribe(user, body.remove);
  json(response, 200, { ok: true, quiet: store.quiet(user), devices: store.of(user).length });
  return true;
}
