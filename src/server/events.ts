// /api/events: append an event (POST) and page through the journal (GET). `appended` — told of each new event
// (a directive tag added after triage runs its session again, src/tasks/directive.ts). `guard` — refuses what this writer may not
// write (the tasks app, src/server/people/guard.ts).
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { JournalStore } from '../store/store.ts';
import { validateEvent, isDateTime, type JournalEvent } from '../contracts/validate.ts';
import { captureConfig } from '../config.ts';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import type { LiveFeed } from './live.ts';

export async function events(request: IncomingMessage, response: ServerResponse, url: URL, store: JournalStore, live: LiveFeed, appended?: (event: JournalEvent) => void, guard?: (event: JournalEvent) => void,
  route?: (event: JournalEvent) => { event: JournalEvent | null } | null): Promise<void> {
  if (request.method === 'POST') {
    let input: unknown;
    try { input = JSON.parse((await readBody(request, captureConfig.max_event_bytes)).toString('utf8')); }
    catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
    validateEvent(input);
    guard?.(input);
    // A change of a task someone gave goes to its keeper (src/share/hub.ts); the device keeps only the personal part.
    const routed = route?.(input);
    if (routed) { json(response, 201, { routed: true, event: routed.event }); return; }
    const result = store.appendEvent(input);
    if (result.created) live.publish(result.event);
    if (result.related) live.publish(result.related);
    for (const item of result.kids ?? []) live.publish(item);
    if (result.created) appended?.(result.event);
    json(response, result.created ? 201 : 200, result.event);
    return;
  }
  if (request.method !== 'GET') throw new HttpError(405, 'Метод не поддерживается');
  const limitText = url.searchParams.get('limit') ?? String(captureConfig.default_page_size);
  const limit = Number(limitText);
  if (!/^\d+$/.test(limitText) || limit < 1 || limit > captureConfig.max_page_size) throw new HttpError(400, 'Некорректный limit');
  const before = url.searchParams.get('before') ?? undefined;
  const after = url.searchParams.get('after');
  if (after !== null) {
    if (before !== undefined || !isDateTime(after)) throw new HttpError(400, 'Некорректный after или одновременно задан before');
    json(response, 200, store.eventsAfter(new Date(after).toISOString(), limit));
    return;
  }
  if (before !== undefined && !isDateTime(before)) throw new HttpError(400, 'Некорректный before');
  json(response, 200, store.listEvents({ before: before === undefined ? undefined : new Date(before).toISOString(), limit }));
}
