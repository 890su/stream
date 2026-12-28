// Read state as one boundary per native chat (CONCEPT.md §2.5): a channel's own read moves the boundary forward with one
// system `read_up_to` per chat, only when it passes what Stream already knows (an echo of my boundary writes nothing);
// my boundaries are sent outward once per chat and retried until a send succeeds.
import type { JournalStore } from './store/store.ts';
import type { JournalEvent } from './contracts/validate.ts';
import type { LiveFeed } from './server/live.ts';
import { nameId } from './ids.ts';
import { readSyncConfig } from './config.ts';
// @ts-expect-error One rule for the server and the app.
import { incomingMessage as incoming, readChat, position, later } from '../web/readchat.js';

export const incomingMessage = (event: JournalEvent): boolean => incoming(event);
export const nativeReadId = (chat: string, id: string) => nameId(`read-up-to|native|${chat}|${id}`);

// The channel says these messages are read. Per chat only the latest counts. Returns the ids not in the journal yet
// (a read that came before its message; WhatsApp keeps them until the message arrives).
export function nativeReads(store: JournalStore, live: LiveFeed, ids: string[], source: string): string[] {
  const missing: string[] = [];
  const latest = new Map<string, JournalEvent>();
  for (const id of ids) {
    const target = store.getEvent(id);
    if (!target) { missing.push(id); continue; }
    if (target.source !== source || !incomingMessage(target)) continue;
    const chat = readChat(target) as string | null;
    if (!chat) continue;
    const known = latest.get(chat);
    if (!known || later(position(target), position(known))) latest.set(chat, target);
  }
  for (const [chat, target] of latest) {
    if (store.readSync.isRead(target)) { store.readSync.move(target, 'native'); continue; } // the channel caught up: no news
    const result = store.appendEvent({ id: nativeReadId(chat, target.id), schema_version: 1, source: 'system', author: 'system',
      ts: new Date().toISOString(), kind: 'correction', payload: { ref: { type: 'event', id: target.id }, data: { op: 'read_up_to' } } });
    if (result.created) live.publish(result.event);
  }
  return missing;
}

// One message: true when it is a known incoming message of that source (read or already read).
export function nativeRead(store: JournalStore, live: LiveFeed, id: string, source: string): boolean {
  const target = store.getEvent(id);
  if (!target || target.source !== source || !incomingMessage(target)) return false;
  nativeReads(store, live, [id], source);
  return true;
}

// My boundaries not sent yet, one command per chat. `send` resolves true when done, or when the chat cannot be written
// at all (excluded, no native key): it is not tried again. false or an error — tried again on the next poll.
export async function flushReads(store: JournalStore, source: string, account: string, send: (target: JournalEvent) => Promise<boolean>): Promise<void> {
  for (const { chat, id } of store.readSync.pending(source, account, readSyncConfig.batch_size)) {
    const target = store.getEvent(id);
    if (!target) continue;
    try { if (await send(target)) store.readSync.sent(chat, id); }
    catch { /* Retried on the next poll; never log message content. */ }
  }
}
