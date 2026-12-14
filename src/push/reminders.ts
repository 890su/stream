// Rings the reminders of tasks (CONCEPT.md §2.12) for the owner and for every person of the tasks app, each from their own journal and in
// their own time zone. What is ahead is kept in memory and read again when the task changes; what was sent is remembered in `access.db`, so
// a restart does not ring twice. One that came due while the server was down rings late, up to LATE_MS.
import type { JournalEvent } from '../contracts/validate.ts';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import type { Notice } from '../share/notices.ts';
import type { PushStore } from './store.ts';
import { instantOf, wallOf } from '../tasks/zones.ts';
// @ts-expect-error One rule for the server and both apps.
import { ringTimes } from '../../web/reminders.js';

type Any = Record<string, any>;
export interface ReminderDeps {
  store: PushStore;
  users: () => string[]; // everyone who may be reminded now
  space: (user: string) => { store: JournalStore; live: LiveFeed } | null;
  task: (user: string, id: string) => Any | null; // as the person sees it: their own, or given to them with their own fields over it
  tell: (notice: Notice) => void;
  now?: () => number;
}
export const LATE_MS = 12 * 3_600_000;
const TICK_MS = 30_000;
const CLOSED = new Set(['done', 'cancelled']);
const keyOf = (user: string, id: string) => `${user}|${id}`;

export class Reminders {
  #deps: ReminderDeps;
  #now: () => number;
  #ahead = new Map<string, { user: string; id: string; times: { id: string; at: number }[] }>(); // tasks with reminders
  #watched = new Map<string, unknown>();
  #timer: NodeJS.Timeout | undefined;
  constructor(deps: ReminderDeps) { this.#deps = deps; this.#now = deps.now ?? Date.now; }

  start(): void {
    for (const user of this.#deps.users()) this.watch(user);
    this.#timer ??= setInterval(() => this.tick(), TICK_MS).unref();
    this.tick();
  }
  stop(): void { clearInterval(this.#timer); this.#timer = undefined; }

  // Reads a person's tasks with reminders once and follows their journal from then on.
  watch(user: string): void {
    const space = this.#deps.space(user);
    if (!space || this.#watched.get(user) === space.live) return;
    this.#watched.set(user, space.live);
    for (const id of space.store.triage.remindedTaskIds()) this.#read(user, id);
    space.live.onPublish((event) => {
      try { this.#published(user, event); } catch (error) { console.error('Reminders', error instanceof Error ? error.message : error); }
    });
  }
  #published(user: string, event: JournalEvent): void {
    if (event.kind !== 'task_change') return;
    const id = event.payload.ref!.id;
    if ((event.payload.data!.task as Any).reminders !== undefined) this.#read(user, id);
    // The keeper moved the due or took the task back: those it is given to have reminders of their own on it.
    for (const entry of [...this.#ahead.values()]) if (entry.id === id) this.#read(entry.user, id);
  }
  #read(user: string, id: string): void {
    const task = this.#deps.task(user, id);
    const zone = this.#deps.store.quiet(user).tz;
    if (!task?.reminders?.length) { this.#ahead.delete(keyOf(user, id)); return; }
    const live = !CLOSED.has(task.status) && !task.filed;
    this.#ahead.set(keyOf(user, id), { user, id, times: live ? ringTimes(task, (day: string, time: string) => instantOf(day, time, zone)) : [] });
  }
  // The person's clock changed: their days start at other moments.
  zoneChanged(user: string): void { for (const entry of [...this.#ahead.values()]) if (entry.user === user) this.#read(user, entry.id); }
  forget(user: string): void { this.#watched.delete(user); for (const [key, entry] of this.#ahead) if (entry.user === user) this.#ahead.delete(key); }

  tick(): void {
    const now = this.#now();
    const users = new Set(this.#deps.users());
    for (const user of users) this.watch(user); // someone who came in since
    for (const { user, id, times } of [...this.#ahead.values()]) {
      if (!users.has(user)) continue;
      for (const { id: reminder, at } of times) {
        if (at > now) break;
        if (now - at > LATE_MS || !this.#deps.store.ring(user, id, reminder, at)) continue;
        try {
          const task = this.#deps.task(user, id);
          if (task && !CLOSED.has(task.status)) this.#deps.tell({ to: user, title: task.title, body: this.#words(task, user, now), task: id, tag: `remind:${id}`, urgent: true });
        } catch (error) { console.error('Reminder not sent', error instanceof Error ? error.message : error); }
      }
    }
  }
  // «Напоминание: начало сегодня в 14:00», «Напоминание: срок завтра».
  #words(task: Any, user: string, now: number): string {
    const zone = this.#deps.store.quiet(user).tz;
    const [today] = wallOf(now, zone);
    const [tomorrow] = wallOf(instantOf(today, '12:00', zone) + 86_400_000, zone);
    const word = (day: string) => (day === today ? 'сегодня' : day === tomorrow ? 'завтра' : day.slice(5).split('-').reverse().join('.'));
    if (task.start?.date) return `Напоминание: начало ${word(task.start.date)}${task.start.time ? ` в ${task.start.time}` : ''}`;
    if (!task.due) return 'Напоминание';
    const [day, time] = /^\d{4}-\d{2}-\d{2}$/.test(task.due) ? [task.due, null] : wallOf(task.due, zone);
    return `Напоминание: срок ${word(day!)}${time ? ` в ${time}` : ''}`;
  }
}
