// Notices of new messages for the owner (owner, 2026-12-19): a private chat's incoming message rings at once, then again after 1, 3, 7,
// 15 and 30 minutes while the chat stays unread. One notice per chat on the screen (the tag), the newest message in it. A chat stops
// ringing when the owner reads it (a `read` mark, or the archive, a snooze, «answered» on its newest message) or writes into it. Groups,
// my own messages, calls and letters do not ring; a person's comment in a task of the tasks app rings as their chat «Задачи» and my comment
// in that task stops it; history a channel reads back (an old message) does not either. The count of chats
// rung and not read yet goes with every notice to the icon of the app (sw.js). Kept in memory: a restart forgets what is waiting.
import type { JournalEvent } from '../contracts/validate.ts';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import { conversationOf } from '../tasks/sessions.ts';
import { quietLeft } from './pusher.ts';
import type { Quiet } from './store.ts';
// @ts-expect-error One rule for the server and the app.
import { readChat, position, later } from '../../web/readchat.js';
// @ts-expect-error One rule for the server and the app.
import { chatOf } from '../../web/projection.js';
// @ts-expect-error One rule for the server and the app.
import { directionOf } from '../../web/conversations.js';

export const REPEAT_MIN = [1, 3, 7, 15, 30];
export const FRESH_MS = 15 * 60_000; // older than this when it came in — read back from history, not news
const TICK_MS = 15_000;
const CLEARING = new Set(['read', 'archive', 'snooze', 'answered']);
const MESSAGE_KINDS = new Set(['text', 'voice', 'photo', 'file', 'link', 'sms']);
const KIND_WORDS: Record<string, string> = { voice: '🎤 Голосовое', photo: '📷 Фото', file: '📎 Файл', link: '🔗 Ссылка' };

export interface ChatNotice { title: string; body: string; tag: string; chat: string; message: string; badge: number; urgent: boolean }
type Place = { t: number; r: string };
interface Waiting { title: string; body: string; last: number; at: number; step: number; task?: string; ids: Map<string, { last: number; title: string; body: string; chat: string | null; place: Place }> }

type Any = Record<string, any>;
const short = (text: string, size = 140) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);
const CHANNEL: Record<string, string> = { viber: 'Viber', sms: 'SMS', tasks: 'Задачи' };
const channelOf = (event: JournalEvent, account: string) => CHANNEL[account] ?? (account.startsWith('whatsapp_') ? 'WhatsApp' : event.payload.data?.telegram ? 'Telegram' : '');
function bodyOf(event: JournalEvent): string {
  const text = (event.payload.text ?? '').trim();
  if (text) return short(text);
  return KIND_WORDS[event.kind] ?? 'Новое сообщение';
}

export class ChatNotices {
  #store: JournalStore;
  #send: (notice: ChatNotice) => void;
  #quiet: () => Quiet;
  #cancel: (id: string) => void;
  #now: () => number;
  #waiting = new Map<string, Waiting>();
  #timer: NodeJS.Timeout | undefined;

  constructor({ store, live, send, quiet, cancel = () => {}, now = Date.now }: { store: JournalStore; live: LiveFeed; send: (notice: ChatNotice) => void; quiet: () => Quiet; cancel?: (id: string) => void; now?: () => number }) {
    this.#store = store;
    this.#send = send;
    this.#quiet = quiet;
    this.#cancel = cancel;
    this.#now = now;
    live.onPublish((event) => { try { this.published(event); } catch (error) { console.error('Chat notices', error instanceof Error ? error.message : error); } });
  }
  start(): void { this.#timer ??= setInterval(() => this.tick(), TICK_MS).unref(); }
  stop(): void { clearInterval(this.#timer); this.#timer = undefined; }
  get unread(): number { return this.#waiting.size; }

  // A person's comment in a task of the tasks app is their conversation with me (web/conversationkey.js, project app stage 3).
  #key(event: JournalEvent): string {
    if (event.payload.data?.comment && event.author.startsWith('contact:user:')) return `user:${event.author.slice(13)}`;
    return conversationOf(event, (id) => this.#store.getEvent(id));
  }

  published(event: JournalEvent): void {
    if (event.kind === 'correction') return this.#corrected(event);
    if (!MESSAGE_KINDS.has(event.kind)) return;
    const key = this.#key(event);
    // My comment in a task answers the people who wrote in it (their conversations wait on that task).
    const task = (event.payload.data?.comment as Any | undefined)?.task as string | undefined;
    if (directionOf(event) === 'out') {
      if (task) { for (const [other, waiting] of [...this.#waiting]) if (waiting.task === task) this.#waiting.delete(other); return; }
      if (event.payload.data?.outbound || event.kind === 'sms' || chatOf(event)) this.#waiting.delete(key);
      return;
    }
    const chat = chatOf(event) as Any | null;
    if (!chat || chat.group || event.payload.data?.email) return;
    if (this.#store.readSync.isRead(event)) return; // imported already read in its channel
    const now = this.#now();
    const came = Date.parse(event.received_at ?? event.ts);
    if (came - Date.parse(event.ts) > FRESH_MS) return;
    const channel = channelOf(event, chat.account);
    const title = channel ? `${chat.title} · ${channel}` : chat.title;
    const body = bodyOf(event), last = Date.parse(event.ts);
    const ids = this.#waiting.get(key)?.ids ?? new Map();
    ids.set(event.id, { title, body, last, chat: readChat(event), place: position(event) });
    this.#waiting.set(key, { title, body, last, at: now, step: 0, ids, ...(task ? { task } : {}) });
    this.#ring(key, false);
  }

  // The owner read, archived or put off the chat at its newest message (or later): it is not waiting any more.
  #corrected(event: JournalEvent): void {
    const op = String(event.payload.data?.op);
    if (!CLEARING.has(op) && op !== 'read_up_to') return;
    const target = event.payload.ref?.id ? this.#store.getEvent(event.payload.ref.id) : undefined;
    if (!target) return;
    const key = this.#key(target);
    const waiting = this.#waiting.get(key);
    if (!waiting) return;
    if (op === 'read_up_to') {
      // Read up to that message in its own chat: another channel of the same person keeps ringing.
      const chat = readChat(target), upTo = position(target);
      for (const [id, message] of waiting.ids) if (message.chat === chat && !later(message.place, upTo)) { waiting.ids.delete(id); this.#cancel(id); }
      const newest = [...waiting.ids.values()].sort((a, b) => a.last - b.last).at(-1);
      if (!newest) this.#waiting.delete(key);
      else Object.assign(waiting, { title: newest.title, body: newest.body, last: newest.last });
    } else {
      for (const [id, message] of waiting.ids) if (message.last <= Date.parse(target.ts)) { waiting.ids.delete(id); this.#cancel(id); }
      if (!waiting.ids.size) this.#waiting.delete(key);
    }
  }

  tick(): void {
    const now = this.#now();
    for (const [key, waiting] of [...this.#waiting]) {
      const minutes = REPEAT_MIN[waiting.step];
      if (minutes === undefined || now - waiting.at < minutes * 60_000) continue;
      waiting.step += 1;
      // A repeat in the quiet hours is skipped, not kept: the first notice waits for the morning on its own (pusher.ts).
      if (!quietLeft(this.#quiet(), now)) this.#ring(key, true);
    }
  }

  #ring(key: string, repeat: boolean): void {
    const waiting = this.#waiting.get(key);
    if (!waiting) return;
    const newest = [...waiting.ids.entries()].sort((a, b) => a[1].last - b[1].last).at(-1);
    if (newest) this.#send({ title: newest[1].title, body: repeat ? `Не прочитано: ${newest[1].body}` : newest[1].body, tag: `chat:${key}`, chat: key, message: newest[0], badge: this.#waiting.size, urgent: repeat });
  }
}
