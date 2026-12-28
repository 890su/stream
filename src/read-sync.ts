// Exact incoming-message read observations and durable, idempotent native writes.
import type { JournalStore } from './store/store.ts';
import type { JournalEvent } from './contracts/validate.ts';
import type { LiveFeed } from './server/live.ts';
import { nameId } from './ids.ts';
import { readSyncConfig } from './config.ts';

export const remoteReadId = (id: string) => nameId(`read-message|native|${id}`);

export function incomingMessage(event: JournalEvent): boolean {
  if (event.kind === 'sms') return (event.payload.data?.sms as { direction?: string })?.direction === 'in';
  if (event.kind === 'call') return (event.payload.data?.call as { direction?: string })?.direction !== 'out';
  return ['text', 'voice', 'photo', 'file', 'link'].includes(event.kind) && event.author.startsWith('contact:');
}

// One remote confirmation per message; a duplicate never changes the event timestamp or echoes to a connector.
export function nativeRead(store: JournalStore, live: LiveFeed, id: string, source: string): boolean {
  const target = store.getEvent(id);
  if (!target || target.source !== source || !incomingMessage(target)) return false;
  const correctionId = remoteReadId(id);
  if (store.getEvent(correctionId)) return true;
  const result = store.appendEvent({ id: correctionId, schema_version: 1, source: 'system', author: 'system',
    ts: new Date().toISOString(), kind: 'correction', payload: { ref: { type: 'event', id }, data: { op: 'read_message' } } });
  if (result.created) live.publish(result.event);
  return true;
}

// A successful write is its own confirmation. An offline/error result remains pending across restarts.
export async function flushReads(store: JournalStore, live: LiveFeed, source: string, account: string,
  send: (event: JournalEvent) => Promise<boolean>): Promise<void> {
  for (const id of store.readSync.pending(source, account, readSyncConfig.batch_size)) {
    const target = store.getEvent(id);
    if (!target) continue;
    store.readSync.attempted(id);
    try { if (await send(target)) nativeRead(store, live, id, source); }
    catch { /* Retry an idempotent read on the next poll; never log message content. */ }
  }
}
