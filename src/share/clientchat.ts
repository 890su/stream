// The client's correspondence a person of the tasks app sees in a task they do (design docs/plans/2026-12-25-tasks-app-manager-design.md,
// stage 2): which of the owner's conversations are the task's client's, the window of time that belongs to this task — from the close of the
// client's previous task to the close of this one —, where an answer goes, and what of a message the person is shown. Pure.
import type { JournalEvent } from '../contracts/validate.ts';
import { conversationOf } from '../tasks/sessions.ts';
import { telegramConfig } from '../config.ts';
// @ts-expect-error One rule for the server and the app.
import { chatOf } from '../../web/projection.js';
// @ts-expect-error One rule for the server and the app.
import { outboundData, phoneAnswerable } from '../../web/outbound.js';

type Any = Record<string, any>;
const PRIVATE = /^(tg:\d+|tel:\+\d{6,15}|mail:[^\s@]+@[^\s@]+)$/;
const CHAT = /^(tg:\d+|tel:\+\d{6,15}|mail:.+|wa:.+|viber:.+)$/;
// A message of a channel — the client's or a reply sent out; not a note of the owner written in a chat (it only continues one).
export const isChannelMessage = (event: JournalEvent) => { const data = event.payload.data ?? {}; return Boolean(data.telegram || data.viber || data.whatsapp || data.email || data.outbound || event.kind === 'sms'); };

// The client's conversation — one, so an answer never goes to someone else beside the client (a supplier in the same task): the task's
// counterparty when it is a private party; else the chat of the client's first message tied to the task (where it came from); else the only
// private party of its roles. Nothing to tell the client by — none.
export function clientKeys(task: Any, eventOf: (id: string) => JournalEvent | undefined): string[] {
  const counterparty = task.roles?.counterparty;
  if (typeof counterparty === 'string' && PRIVATE.test(counterparty)) return [counterparty];
  const first = (task.messages ?? []).map(eventOf).filter((event: JournalEvent | undefined): event is JournalEvent => Boolean(event && event.author !== 'me' && isChannelMessage(event)))
    .sort((a: JournalEvent, b: JournalEvent) => a.ts.localeCompare(b.ts))[0];
  if (first) { const key = conversationOf(first, eventOf); if (CHAT.test(key)) return [key]; }
  const parties = [...new Set(Object.values(task.roles ?? {}).flat().filter((party): party is string => typeof party === 'string' && PRIVATE.test(party)))];
  return parties.length === 1 ? parties : [];
}

const closed = (task: Any) => ['done', 'cancelled'].includes(task.status) && task.doneAt;
// { from, to }: from — the latest close of the client's other tasks closed before this one was made (one conversation, or one counterparty);
// to — this one's close. null — open at that end.
export function windowOf(task: Any, tasks: Any[], keysOf: (task: Any) => string[]): { from: string | null; to: string | null } {
  const mine = new Set(keysOf(task));
  let from: string | null = null;
  for (const other of tasks) {
    if (other.id === task.id || !closed(other) || other.doneAt > task.createdAt) continue;
    const same = (task.counterparty && other.counterparty === task.counterparty) || keysOf(other).some((key) => mine.has(key));
    if (same && (!from || other.doneAt > from)) from = other.doneAt;
  }
  return { from, to: closed(task) ? task.doneAt : null };
}

// Where an answer goes: the chat of the client's latest message, as the owner's reply would (web/outbound.js). null — nothing to answer.
export function replyRoute(messages: JournalEvent[]): { connector: string; chat_id: string; chat_title: string; last_in: string; subject?: string; in_reply_to?: string } | null {
  const last = [...messages].reverse().find((event) => event.author !== 'me' && isChannelMessage(event) && chatOf(event));
  if (!last) return null;
  const chat = chatOf(last);
  if (!chat || chat.group || !phoneAnswerable(chat)) return null;
  const route = outboundData(chat, { event: last }, { telegram: { accounts: telegramConfig.accounts } });
  return { ...route, last_in: last.ts }; // a letter keeps its «Re:» subject and thread
}

const NOTES: Record<string, string> = { photo: '📷 Фото', file: '📎 Файл', voice: '🎤 Голосовое' };
// What the person is shown of a message: who (the client, the owner, a person of the app who answered), its text, a word for a file.
export function clientView(messages: JournalEvent[]): { id: string; ts: string; from: string; kind: string; text: string; media_note?: string }[] {
  return messages.map((event) => {
    const by = (event.payload.data?.outbound as Any | undefined)?.by;
    const from = event.author === 'me' ? by ?? 'keeper' : 'client';
    const note = NOTES[event.kind] ?? (event.payload.media?.length ? NOTES.file : undefined);
    return { id: event.id, ts: event.ts, from, kind: event.kind, text: event.payload.text ?? '', ...(note ? { media_note: note } : {}) };
  });
}
