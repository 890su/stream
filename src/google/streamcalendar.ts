import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nameId } from '../ids.ts';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import { foldTasks } from '../tasks/fold.ts';
import { CalendarWriter } from './calendarwrite.ts';
import { MARK, eventTitle, reconcile, taskFromSpec, type Basis, type Spec, movedOnce } from './calendarsync.ts';

// One round of the «Stream» calendar ⇄ my tasks (calendarsync.ts decides): finds the calendar by its name in a linked
// account (makes it in the first one), reads its events, writes what changed in Stream, writes the task changes of
// what changed in Google, keeps the last agreed state in `google-calendar-sync.json` (data volume). A failed write keeps
// the old agreement, so the next round tries again; nothing is sent twice for the same agreement.

type Accounts = { list(): { email: string }[]; accessToken(email: string): Promise<string> };
type Calendars = () => { id: string; title: string; account: string }[];
type Saved = { calendar?: { account: string; id: string }; basis: Basis };

const day = (date: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

export class StreamCalendar {
  #store: JournalStore;
  #live: LiveFeed;
  #accounts: Accounts;
  #writer: CalendarWriter;
  #calendars: Calendars;
  #file: string;
  #title: string;
  #timeZone: string;
  #now: () => Date;
  #untimed: () => boolean; // false while Google Tasks has the tasks without a time (googletasks.ts)
  #saved: Saved;

  constructor({ store, live, accounts, writer, calendars, dir, title, timeZone, now = () => new Date(), untimed = () => true }: {
    store: JournalStore; live: LiveFeed; accounts: Accounts; writer: CalendarWriter; calendars: Calendars; dir: string; title: string; timeZone: string; now?: () => Date; untimed?: () => boolean;
  }) {
    this.#untimed = untimed;
    this.#store = store; this.#live = live; this.#accounts = accounts; this.#writer = writer; this.#calendars = calendars;
    this.#file = join(dir, 'google-calendar-sync.json'); this.#title = title; this.#timeZone = timeZone; this.#now = now;
    let saved: Saved = { basis: {} };
    try { if (existsSync(this.#file)) saved = { basis: {}, ...JSON.parse(readFileSync(this.#file, 'utf8')) }; } catch { /* a broken file: start over */ }
    this.#saved = saved;
  }

  // The calendar «Stream»: the one kept, else one of that name in a linked account, else a new one in the first account.
  async #calendar(): Promise<{ account: string; id: string } | null> {
    const linked = this.#accounts.list().map((item) => item.email);
    if (!linked.length) return null;
    const kept = this.#saved.calendar;
    if (kept && linked.includes(kept.account)) return kept;
    const found = this.#calendars().find((item) => item.title === this.#title && linked.includes(item.account));
    const calendar = found ? { account: found.account, id: found.id } : { account: linked[0]!, id: await this.#writer.createCalendar(linked[0]!, this.#title, this.#timeZone) };
    if (kept?.id !== calendar.id) this.#saved = { calendar, basis: {} }; // another calendar: nothing of the old one is agreed
    this.#save();
    return calendar;
  }

  // The account of the «Stream» calendar, when it is known (Google Tasks reads that account first).
  account(): string | null { return this.#saved.calendar?.account ?? null; }

  #save(): void { writeFileSync(this.#file, JSON.stringify(this.#saved), { mode: 0o600 }); }

  #append(event: JournalEvent): void {
    if (this.#store.getEvent(event.id)) return;
    const result = this.#store.appendEvent(event);
    if (result.created) this.#live.publish(result.event);
    if (result.related) this.#live.publish(result.related);
    for (const item of result.kids ?? []) this.#live.publish(item);
  }

  #taskChange(task: string, change: Record<string, unknown>, author: 'me' | 'system', key: string): void {
    const at = this.#now().toISOString();
    this.#append({ id: nameId(`gcal-task|${task}|${key}`), schema_version: 1, source: 'google_calendar', author, ts: at, kind: 'task_change',
      payload: { ref: { type: 'task', id: task }, data: { task: change } } });
  }

  // A line in the feed (Лента) about what Google did to a task.
  #note(text: string, key: string): void {
    this.#append({ id: nameId(`gcal-note|${key}`), schema_version: 1, source: 'google_calendar', author: 'system', ts: this.#now().toISOString(), kind: 'text', payload: { text } });
  }

  // One round. True when everything was written.
  async run(): Promise<boolean> {
    const calendar = await this.#calendar();
    if (!calendar) return true;
    const now = this.#now();
    const from = new Date(now.getTime() - 30 * 86_400_000);
    const remote = await this.#writer.list(calendar.account, calendar.id, from.toISOString(), new Date(now.getTime() + 366 * 86_400_000).toISOString());
    const tasks = foldTasks(this.#store.triage.taskEvents());
    const plan = reconcile({ tasks, remote, basis: this.#saved.basis, timeZone: this.#timeZone, today: day(now, this.#timeZone), from: day(from, this.#timeZone), untimed: this.#untimed() });
    const basis: Basis = { ...plan.keep };
    let ok = true;
    const tryWrite = async (work: () => Promise<void>) => { try { await work(); } catch (error) { ok = false; console.error(`Google: «Stream» write failed (${(error as { status?: number }).status ?? 'error'})`); } };
    const input = (task: string, spec: Spec) => ({ title: eventTitle(spec), start: spec.start, end: spec.end, allDay: spec.allDay, timeZone: this.#timeZone, mark: { [MARK]: task } });
    for (const { task, spec } of plan.insert) await tryWrite(async () => { const raw = await this.#writer.insert(calendar.account, calendar.id, input(task, spec)); basis[task] = { event: String(raw.id), spec }; });
    for (const { task, event, spec } of plan.patch) {
      const before = this.#saved.basis[task]!;
      basis[task] = before;
      await tryWrite(async () => { await this.#writer.patch(calendar.account, calendar.id, event, input(task, spec)); basis[task] = { event, spec }; });
    }
    for (const { task, event } of plan.remove) {
      basis[task] = this.#saved.basis[task]!;
      await tryWrite(async () => { await this.#writer.remove(calendar.account, calendar.id, event); delete basis[task]; });
    }
    const byId = new Map(tasks.map((task) => [task.id, task]));
    for (const { task, change, spec, event } of plan.changes) {
      const moved = movedOnce(byId.get(task), change, this.#timeZone); // one event is one time of a repeat
      if (moved) change.repeat = moved;
      if (Object.keys(change).length) this.#taskChange(task, { op: 'update', ...change }, 'system', `${event}|${spec.start}|${spec.end}|${spec.title}|${spec.done}`);
      basis[task] = { event, spec };
    }
    for (const { task, title, change } of plan.cleared) {
      const event = this.#saved.basis[task]!.event;
      this.#taskChange(task, { op: 'update', ...change }, 'system', `cleared|${event}`);
      this.#note(`Google: событие удалено — у задачи «${title}» снято время`, `cleared|${event}`);
    }
    for (const { task, event, spec } of plan.create) {
      this.#taskChange(task, taskFromSpec(spec), 'me', `create|${event}`);
      basis[task] = { event, spec };
      await tryWrite(async () => { await this.#writer.patch(calendar.account, calendar.id, event, { mark: { [MARK]: task } }); });
    }
    this.#saved = { ...this.#saved, basis };
    this.#save();
    return ok;
  }
}
