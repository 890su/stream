import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nameId } from '../ids.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import { foldTasks } from '../tasks/fold.ts';
import { foldProjects } from '../tasks/projects.ts';
import { wallOf } from '../tasks/zones.ts';
import { reconcileTasks, taskFromRemote, type TBasis, type TSpec } from './taskssync.ts';
import type { TasksClient } from './gtasks.ts';

// One round of Google Tasks ⇄ my tasks (docs/plans/2026-12-31-google-tasks-design.md; taskssync.ts decides): the account
// that granted Google Tasks (the «Stream» calendar's first), its lists — each read list a project (a new list makes a
// «Поток» project), the default list the tasks without a project; the plan applied, the agreement kept in
// `google-tasks-sync.json` of the data volume. A failed write keeps the old agreement, so the next round tries again.
// `state()` — for «Система»; `on()` — the calendar leaves the untimed tasks to Google Tasks only while this works.

export const TASKS_SOURCE = 'google_tasks';
type Accounts = { list(): { email: string }[]; hasTasks(email: string): boolean };
export type TasksState = 'off' | 'no_grant' | 'api_off' | 'ok' | 'error';
type Saved = { account?: string; defaultList?: string; lists: Record<string, { title: string; project: string | null }>; off: Record<string, boolean>; basis: TBasis };

export class GoogleTasks {
  #store: JournalStore;
  #live: LiveFeed;
  #accounts: Accounts;
  #client: TasksClient;
  #file: string;
  #zone: string;
  #preferred: () => string | null;
  #now: () => Date;
  #saved: Saved;
  #state: TasksState = 'off';
  #seen: { id: string; title: string }[] = []; // the lists of the last good round

  constructor({ store, live, accounts, client, dir, timeZone, preferred = () => null, now = () => new Date() }: {
    store: JournalStore; live: LiveFeed; accounts: Accounts; client: TasksClient; dir: string; timeZone: string; preferred?: () => string | null; now?: () => Date;
  }) {
    this.#store = store; this.#live = live; this.#accounts = accounts; this.#client = client; this.#zone = timeZone; this.#preferred = preferred; this.#now = now;
    this.#file = join(dir, 'google-tasks-sync.json');
    let saved: Saved = { lists: {}, off: {}, basis: {} };
    try { if (existsSync(this.#file)) saved = { ...saved, ...JSON.parse(readFileSync(this.#file, 'utf8')) }; } catch { /* a broken file: start over */ }
    this.#saved = saved;
  }

  on(): boolean { return this.#state === 'ok'; }

  // For «Система»: the state and the lists with their switches and projects.
  state(): { state: TasksState; account: string | null; lists: { id: string; title: string; on: boolean; main: boolean }[] } {
    return { state: this.#state, account: this.#saved.account ?? null,
      lists: this.#seen.map((list) => ({ id: list.id, title: list.title, on: !this.#saved.off[list.id], main: list.id === this.#saved.defaultList })) };
  }

  // A list read or not (the owner on «Система»); its tasks already in Stream stay there.
  setOff(id: string, off: boolean): void {
    if (off) this.#saved.off[id] = true; else delete this.#saved.off[id];
    this.#save();
  }

  #save(): void { writeFileSync(this.#file, JSON.stringify(this.#saved), { mode: 0o600 }); }

  #account(): string | null {
    const granted = this.#accounts.list().map((item) => item.email).filter((email) => this.#accounts.hasTasks(email));
    const preferred = this.#preferred();
    return (preferred && granted.includes(preferred) ? preferred : granted[0]) ?? null;
  }

  #append(event: JournalEvent): void {
    if (this.#store.getEvent(event.id)) return;
    const result = this.#store.appendEvent(event);
    if (result.created) this.#live.publish(result.event);
    if (result.related) this.#live.publish(result.related);
    for (const item of result.kids ?? []) this.#live.publish(item);
  }

  #taskChange(task: string, change: Record<string, unknown>, author: 'me' | 'system', key: string): void {
    this.#append({ id: nameId(`gtasks-task|${task}|${key}`), schema_version: 1, source: TASKS_SOURCE, author, ts: this.#now().toISOString(), kind: 'task_change',
      payload: { ref: { type: 'task', id: task }, data: { task: change } } });
  }

  #note(text: string, key: string): void {
    this.#append({ id: nameId(`gtasks-note|${key}`), schema_version: 1, source: TASKS_SOURCE, author: 'system', ts: this.#now().toISOString(), kind: 'text', payload: { text } });
  }

  // The project of a list: the one made for it while it exists, else a new «Поток» with the list's title.
  #projectFor(list: { id: string; title: string }, known: Set<string>): string {
    const kept = this.#saved.lists[list.id]?.project;
    if (kept && known.has(kept)) return kept;
    const project = nameId(`gtasks-project|${list.id}|${Object.keys(this.#saved.lists).length}`);
    this.#append({ id: nameId(`gtasks-project-event|${project}`), schema_version: 1, source: TASKS_SOURCE, author: 'me', ts: this.#now().toISOString(), kind: 'project_change',
      payload: { ref: { type: 'project', id: project }, data: { project: { op: 'create', title: list.title.slice(0, 120), kind: 'stream' } } } });
    this.#note(`Google Задачи: список «${list.title}» — новый проект`, `project|${project}`);
    return project;
  }

  // One round. True when everything was written.
  async run(): Promise<boolean> {
    const account = this.#account();
    if (!account) { this.#state = this.#accounts.list().length ? 'no_grant' : 'off'; return true; }
    if (this.#saved.account !== account) this.#saved = { account, lists: {}, off: {}, basis: {} }; // another account: nothing agreed
    let lists: { id: string; title: string }[];
    let main: string;
    try { [lists, main] = await Promise.all([this.#client.lists(account), this.#client.defaultList(account)]); }
    catch (error) { this.#fail(error); return false; }
    this.#seen = lists;
    this.#saved.defaultList = main;
    const known = new Set(foldProjects(this.#store.triage.projectEvents()).map((project) => project.id));
    const read = new Set(lists.filter((list) => !this.#saved.off[list.id]).map((list) => list.id));
    for (const list of lists) {
      if (!read.has(list.id)) continue;
      this.#saved.lists[list.id] = { title: list.title, project: list.id === main ? null : this.#projectFor(list, known) };
    }
    const projectOf = (list: string) => this.#saved.lists[list]?.project ?? null;
    const listOf = (project: string | null) => (project === null ? (read.has(main) ? main : null) : [...read].find((list) => this.#saved.lists[list]?.project === project) ?? null);
    let remote: Record<string, any>[] = [];
    try { for (const list of read) remote = remote.concat(await this.#client.tasks(account, list)); }
    catch (error) { this.#fail(error); this.#save(); return false; }
    this.#state = 'ok';
    const tasks = foldTasks(this.#store.triage.taskEvents());
    const today = wallOf(this.#now(), this.#zone)[0];
    const plan = reconcileTasks({ tasks, remote: remote as never, basis: this.#saved.basis, read, listOf, projectOf, defaultList: main, zone: this.#zone, today });
    const basis: TBasis = { ...plan.keep };
    const before = this.#saved.basis;
    let ok = true;
    const tryWrite = async (work: () => Promise<void>) => { try { await work(); } catch (error) { ok = false; console.error(`Google Tasks: write failed (${(error as { status?: number }).status ?? 'error'})`); } };
    const input = (spec: TSpec) => ({ title: spec.title, notes: spec.notes, due: spec.due, done: spec.done });
    // Parents before their parts: a part gets its parent's Google id when it is written.
    const inserts = [...plan.insert].sort((a, b) => Number(Boolean(a.parentTask)) - Number(Boolean(b.parentTask)));
    for (const { task, spec, parentTask } of inserts) {
      await tryWrite(async () => { const raw = await this.#client.insert(account, spec.list, input(spec), parentTask ? basis[parentTask]?.id ?? null : null); basis[task] = { id: String(raw.id), spec }; });
    }
    for (const { task, id, spec } of plan.patch) {
      basis[task] = before[task]!;
      await tryWrite(async () => { await this.#client.patch(account, spec.list, id, input(spec)); basis[task] = { id, spec }; });
    }
    for (const { task, id, from, spec } of plan.relist) {
      basis[task] = before[task]!;
      await tryWrite(async () => { const raw = await this.#client.insert(account, spec.list, input(spec)); basis[task] = { id: String(raw.id), spec }; await this.#client.remove(account, from, id); });
    }
    for (const { task, id, list } of plan.remove) {
      basis[task] = before[task]!;
      await tryWrite(async () => { await this.#client.remove(account, list, id); delete basis[task]; });
    }
    for (const { task, id, change, spec } of plan.changes) {
      if (Object.keys(change).length) this.#taskChange(task, { op: 'update', ...change }, 'system', `${id}|${spec.title}|${spec.notes}|${spec.due}|${spec.done}`);
      basis[task] = { id, spec };
    }
    for (const { task, id, change, spec } of plan.moved) {
      this.#taskChange(task, { op: 'update', ...change }, 'system', `moved|${id}`);
      basis[task] = { id, spec };
    }
    for (const { task, id, title } of plan.trashed) {
      this.#taskChange(task, { op: 'update', status: 'cancelled', trashed: true }, 'system', `trashed|${id}`);
      this.#note(`Google Задачи: задача удалена — «${title}» в корзине`, `trashed|${id}`);
    }
    for (const item of plan.create) {
      this.#taskChange(item.task, taskFromRemote(item, today), 'me', `create|${item.id}`);
      basis[item.task] = { id: item.id, spec: item.spec };
    }
    this.#saved = { ...this.#saved, basis };
    this.#save();
    return ok;
  }

  #fail(error: unknown): void {
    const { status, reason } = error as { status?: number; reason?: string };
    this.#state = status === 403 ? (reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED' ? 'api_off' : 'no_grant') : 'error';
    console.error(`Google Tasks: read failed (${status ?? 'error'}${reason ? ` ${reason}` : ''})`);
  }
}
