// The routes Stream and the tasks app have in common (CONCEPT.md §2.16), for whoever entered: /api/shared — the tasks others gave me,
// /api/push — this device's notifications and my quiet hours.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import type { ShareHub } from '../share/hub.ts';
import type { Pusher } from '../push/pusher.ts';

export interface ShareOptions { hub: ShareHub; pusher: Pusher }

// true — the route was one of these.
export async function shareRoutes(request: IncomingMessage, response: ServerResponse, path: string, user: string, { hub, pusher }: ShareOptions): Promise<boolean> {
  const { method } = request;
  if (path === '/api/shared' && method === 'GET') { json(response, 200, hub.snapshot(user)); return true; }
  if (path !== '/api/push') return false;
  const { store } = pusher;
  if (method === 'GET') { json(response, 200, { key: pusher.publicKey, quiet: store.quiet(user), devices: store.of(user).length }); return true; }
  if (method !== 'POST') throw new HttpError(405, 'Метод не поддерживается');
  let body: { subscription?: unknown; remove?: unknown; quiet?: unknown; test?: unknown };
  try { body = JSON.parse((await readBody(request, 8192)).toString('utf8')) ?? {}; } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
  if (body.quiet !== undefined) store.setQuiet(user, body.quiet);
  if (body.subscription !== undefined) store.subscribe(user, body.subscription);
  if (body.remove !== undefined) store.unsubscribe(user, body.remove);
  json(response, 200, { ok: true, quiet: store.quiet(user), devices: store.of(user).length });
  return true;
}
