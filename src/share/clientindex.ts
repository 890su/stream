// The client's correspondence in the tasks app (design docs/plans/2026-12-25-tasks-app-manager-design.md, stage 2), for the hub: each keeper's
// conversations by key (read once, then kept up as messages come) and tasks (folded until a task changes); what an executor sees of the
// client in a task, the owner's reply their answer becomes, and whom a new message of the client is told to. The rules are clientchat.ts.
import { HttpError } from '../server/errors.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import type { Space } from '../people/spaces.ts';
import { conversationOf } from '../tasks/sessions.ts';
import type { PeopleReply } from '../ownersettings.ts';
import { clientKeys, clientView, replyRoute, windowOf } from './clientchat.ts';
import type { Notice } from './notices.ts';
// @ts-expect-error One rule for the server and the app.
import { foldTasks } from '../../web/taskfold.js';

type Any = Record<string, any>;
const MESSAGE_KINDS = new Set(['text', 'voice', 'photo', 'file', 'link', 'sms']);
const BOT_WINDOW_MS = 24 * 3600_000; // a Telegram bot answers only within a day of the client's message
const isOpen = (task: Any) => !task.trashed && !['done', 'cancelled'].includes(task.status);
const short = (text: string, size = 140) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);

export class ClientChats {
  #space: (user: string) => Space | null;
  #reply: () => PeopleReply;
  #chats = new Map<string, Map<string, JournalEvent[]>>(); // keeper → conversation key → messages, oldest first
  #tasks = new Map<string, Any[]>();

  constructor(space: (user: string) => Space | null, reply: () => PeopleReply = () => ({})) { this.#space = space; this.#reply = reply; }

  forget(keeper: string): void { this.#tasks.delete(keeper); }
  #tasksOf(keeper: string): Any[] {
    let tasks = this.#tasks.get(keeper);
    if (!tasks) { tasks = foldTasks(this.#space(keeper)?.store.triage.taskEvents() ?? []) as Any[]; this.#tasks.set(keeper, tasks); }
    return tasks;
  }
  #eventOf(keeper: string) { const store = this.#space(keeper)?.store; return (id: string) => store?.getEvent(id); }
  #chatsOf(keeper: string): Map<string, JournalEvent[]> {
    let chats = this.#chats.get(keeper);
    if (!chats) {
      chats = new Map();
      this.#chats.set(keeper, chats);
      for (const event of this.#space(keeper)?.store.triage.messages('') ?? []) this.#add(keeper, chats, event);
    }
    return chats;
  }
  #keyOf(keeper: string, event: JournalEvent): string | null {
    if (!MESSAGE_KINDS.has(event.kind) || event.author === 'system' || event.payload.data?.comment) return null;
    return conversationOf(event, this.#eventOf(keeper));
  }
  #add(keeper: string, chats: Map<string, JournalEvent[]>, event: JournalEvent): void {
    const key = this.#keyOf(keeper, event);
    if (!key) return;
    if (!chats.has(key)) chats.set(key, []);
    chats.get(key)!.push(event);
  }

  // The client of a task as `user` (its executor) sees it, or null: no chat of a client, or not theirs to see.
  #client(keeper: string, task: Any, user: string): { messages: JournalEvent[]; route: ReturnType<typeof replyRoute>; keys: string[] } | null {
    if (!((task.roles?.executors ?? []) as string[]).includes(`user:${user}`)) return null;
    const eventOf = this.#eventOf(keeper);
    const keys = clientKeys(task, eventOf);
    if (!keys.length) return null;
    const { from, to } = windowOf(task, this.#tasksOf(keeper), (other: Any) => clientKeys(other, eventOf));
    const chats = this.#chatsOf(keeper);
    const messages = keys.flatMap((key) => chats.get(key) ?? []).filter((event) => (!from || event.ts >= from) && (!to || event.ts <= to))
      .sort((a, b) => a.ts.localeCompare(b.ts));
    if (!messages.length) return null;
    return { messages, route: replyRoute(messages), keys };
  }

  // Why the person cannot answer now, or null.
  #why(task: Any, route: ReturnType<typeof replyRoute>, now: number): string | null {
    if (!isOpen(task)) return 'Задача закрыта';
    if (!route) return 'Клиенту отсюда не ответить: нет его сообщения в канале';
    if (!this.#reply()[route.connector]?.reply) return 'Ответить через этот канал может только владелец';
    if (route.connector.startsWith('telegram_') && now - Date.parse(route.last_in) > BOT_WINDOW_MS) return 'Бот отвечает в течение 24 часов после сообщения клиента';
    return null;
  }

  // The `client` of the person's view of a task: the title, the channel, whether they can answer, the messages in its window.
  view(keeper: string, task: Any, user: string, now = Date.now()): Any | undefined {
    const client = this.#client(keeper, task, user);
    if (!client) return undefined;
    const why = this.#why(task, client.route, now);
    return { title: client.route?.chat_title ?? 'Клиент', channel: client.route?.connector ?? null, can_reply: !why, ...(why ? { why } : {}), messages: clientView(client.messages).map((item) => (item.from === `user:${user}` ? { ...item, from: 'me' } : item)) }; // one's own answer — `me`
  }

  // The owner's reply a person's answer to the client becomes (author me, `outbound.by`); throws why not.
  reply(keeper: string, task: Any, user: string, event: JournalEvent, name: string, now = Date.now()): JournalEvent {
    const client = this.#client(keeper, task, user);
    if (!client) throw new HttpError(403, 'Клиенту этой задачи отвечает её исполнитель');
    const why = this.#why(task, client.route, now);
    if (why) throw new HttpError(task && isOpen(task) && !why.startsWith('Ответить') ? 409 : 403, why);
    const text = (event.payload.text ?? '').trim();
    if (!text) throw new HttpError(400, 'Пустой ответ');
    const route = client.route!;
    const sign = this.#reply()[route.connector]?.sign;
    const { received_at: _at, ...base } = event;
    return { ...base, source: 'app', author: 'me', kind: 'text', reply_to: null, topic_hint: null,
      payload: { text: sign ? `${text}\n— ${name}` : text, data: { outbound: { connector: route.connector, chat_id: route.chat_id, chat_title: route.chat_title, by: `user:${user}` } } } } as JournalEvent;
  }

  // A message came into the keeper's journal: kept in its conversation; a client's new message is told to the executors of their open tasks.
  published(keeper: string, event: JournalEvent, users: (task: Any) => string[]): Notice[] {
    if (event.kind === 'task_change') { this.forget(keeper); return []; }
    const key = this.#keyOf(keeper, event);
    if (!key) return [];
    if (this.#chats.has(keeper)) this.#add(keeper, this.#chats.get(keeper)!, event); // not read yet: it will be when someone asks
    if (event.author === 'me') return [];
    const eventOf = this.#eventOf(keeper);
    const notices: Notice[] = [];
    for (const task of this.#tasksOf(keeper)) {
      if (!isOpen(task) || !clientKeys(task, eventOf).includes(key)) continue;
      for (const user of users(task)) notices.push({ to: user, title: `Клиент · ${short(task.title, 60)}`, body: short((event.payload.text ?? '').trim() || 'Новое сообщение'), task: task.id });
    }
    return notices;
  }
}
