// Projects tasks from append-only task changes for the server.
import type { JournalEvent } from '../contracts/validate.ts';
import { defaultController, partyOf, ROLE_KEYS, LIST_ROLES } from './parties.ts';

// Tasks as the fold of `task_change` events (CONCEPT.md §2.8, P14 roles). The client folds the same way (web/taskfold.js).

export interface Roles {
  author: string | null; responsible: string | null; executors: string[]; controller: string | null; watchers: string[]; counterparty: string | null;
  members: string[]; // plain participants, without a role (2026-11-19)
}

// The schedule is web/repeats.js. `from` — the day this time had before it was moved once.
export type Repeat = { every: 'day' | 'week' | 'month' | 'year'; n: number; days?: number[]; nth?: { week: number; day: number }; last_day?: true; day?: number; until?: string; from?: string };
// A reminder: at a moment, or so many minutes before the start or the due (web/reminders.js).
export type Reminder = { id: string; at?: string; before_min?: number; of?: 'start' | 'due' };

export interface Task {
  execution?: { id: string; mode: 'scheduled' | 'waiting'; at: string; until?: string; reason?: string } | null;
  id: string; title: string; status: string; assignee: string; person?: string; template?: string; due?: string | null;
  roles: Roles; waiting_for?: unknown; plan?: { start: string; duration_min: number } | null; remind_at?: string | null; promise?: unknown; filed: boolean;
  messages: string[]; confidence?: number; processor?: string; proposed?: string | null; created_by: string; created_at: string; updated_at: string;
  kind_id?: string | null; stage?: string | null; // its kind and stage (2026-12-24)
  after?: string | null; // the task it waits for
  parent?: string | null; // the task it is a part of (2026-12-24)
  project?: string | null; section?: string | null; project_options?: string[]; // CONCEPT.md §2.11
  resume_note?: string; // where the owner stopped (task manager spec 5.4)
  report?: Record<string, unknown>; // the closing report or its draft from the conversation
  counterparty?: string | null; counterparty_options?: string[]; counterparty_hint?: string | null; // contacts design §6
  muted?: string[]; // participants switched off: answers from the task do not go to them (2026-11-19)
  unconfirmed?: boolean; // made by the AI, not yet confirmed by the owner (design 2026-11-21)
  repeat?: Repeat | null;
  start?: { date: string; time?: string | null } | null; // when to take it on (CONCEPT.md §2.12)
  someday?: boolean; // the box «Когда-нибудь»
  someday_year?: number | null; // its year (task views §4)
  outcome?: 'success' | 'failure' | null; // how a closed task went (chat «Готово», 2026-12-30)
  order?: number | null; estimate_min?: number | null; // the manual order of rows; the owner's estimate, minutes
  priority?: number; tags?: string[]; context?: string | null; goal?: string | null; trashed?: boolean; // Doit's fields (CONCEPT.md §2.12, 2026-12-02): 0–3, own tags, one context
  repeat_of?: string; // a closed record this one repeats (triage-ai-v21): never a reopen
  reminders?: Reminder[]; keep?: string[]; // linked notes a repeat takes along
  note?: string;
  draft?: string; // #поручить: the assignment text for the executor, shown in the input of their conversation until sent or cleared (''), never sent by the server
  items: ChecklistItem[]; owner_titled: boolean; works?: WorkLine[]; remote?: Remote | null; share?: Share; // the checklist (CONCEPT.md §2.8); the owner gave the title
}

// The task's order in a bot (CONCEPT.md §2.15) as it was seen last; `text` and `works` are short hashes of what came from there.
export interface Remote { connector: string; id: number; number: string; status: string; title: string; text: string; works: string; url?: string; executor?: string; executor_id?: number; accepted_at?: string; closed_at?: string; version?: number; field?: boolean; warranty?: boolean; elapsed_ms?: number; running_since?: string }

// Who the task is given to in the tasks app (CONCEPT.md §2.16).
export interface SharePerson { user: string; state: 'offered' | 'accepted' | 'declined' | 'revoked'; reason: string; at: string; since: string }
export interface Share { mode: string; client: { name?: string; phone?: string; address?: string } | null; people: SharePerson[] }

// A line of the work log (CONCEPT.md §2.14): the money is for the whole line.
export interface WorkLine { id: string; at: string; type: string | null; text: string; qty?: number | null; unit?: string | null; cost?: number | null; price?: number | null; currency?: string | null;
  act?: boolean; fields?: Record<string, string | number | boolean>; said?: string; ai?: boolean; by?: string; type_name?: string }

export interface ChecklistItem { id: string; text: string; done: boolean }

const OPEN = new Set(['inbox', 'todo', 'doing', 'waiting', 'review', 'deferred']);
export const isOpen = (task: Task) => OPEN.has(task.status);

const emptyRoles = (): Roles => ({ author: null, responsible: null, executors: [], controller: null, watchers: [], counterparty: null, members: [] });

// A task whose changes never carried roles: who does it comes from the old `assignee` / `person` fields. I am
// responsible; work handed to someone else (a person, AI, the system) is under my control («На контроле»).
function legacyRoles(task: Task): Roles {
  const executors = task.assignee === 'person' ? (task.person ? [`name:${task.person}`] : []) : [task.assignee];
  const roles = { ...emptyRoles(), author: partyOf(task.created_by), responsible: 'me', executors };
  return { ...roles, members: [], controller: defaultController(roles) };
}

// The old display field, derived: the kind of the first executor.
// Legacy topic keys (topics were dropped 2026-11-24): a change of only these does not confirm an AI task.
const onlyLegacyKeys = (change: Record<string, any>): boolean => Object.keys(change).every((key) => ['op', 'id', 'kind', 'offer', 'proposal', 'draft'].includes(key));
const kindOf = (party: string) => (party === 'me' || party === 'ai' || party === 'system' ? party : 'person');

// Checklist changes, in place: add (once per id), set (done, text), remove.
export function foldItems(items: ChecklistItem[], change: Record<string, any>): void {
  for (const item of change.items_add ?? []) if (!items.some((known) => known.id === item.id)) items.push({ id: item.id, text: item.text, done: false });
  for (const update of change.items_set ?? []) {
    const item = items.find((known) => known.id === update.id);
    if (item && update.done !== undefined) item.done = update.done;
    if (item && update.text !== undefined) item.text = update.text;
  }
  if (change.items_remove) items.splice(0, items.length, ...items.filter((item) => !change.items_remove.includes(item.id)));
  // The manual order (owner, 2026-12-06, Doit.im «Manual Sort» of subtasks): the named ones first in that order, the rest
  // after them as they were; unknown ids are ignored.
  if (Array.isArray(change.items_order)) {
    const rank = new Map((change.items_order as string[]).map((id, index) => [id, index] as const));
    const named = items.filter((item) => rank.has(item.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    items.splice(0, items.length, ...named, ...items.filter((item) => !rank.has(item.id)));
  }
}

// Work lines: a known id is replaced whole in its place, a new one added; removed by id. `works` appears with the first line.
export function foldWorks(task: { works?: WorkLine[] }, change: Record<string, any>): void {
  if (!change.works_set && !change.works_remove) return;
  const set = new Map<string, WorkLine>((change.works_set ?? []).map((line: WorkLine) => [line.id, line]));
  const kept = (task.works ?? []).filter((line) => !change.works_remove?.includes(line.id));
  const known = new Set(kept.map((line) => line.id));
  task.works = [...kept.map((line) => set.get(line.id) ?? line), ...[...set.values()].filter((line) => !known.has(line.id))];
}

// Who the task is given to (CONCEPT.md §2.16), as web/taskfold.js foldShare.
export function foldShare(task: { share?: Share }, change: Record<string, any>, ts: string): void {
  if (change.share) task.share = { people: [], client: null, ...task.share, mode: change.share.mode, ...(change.share.client !== undefined ? { client: change.share.client } : {}) };
  for (const { user, state, reason } of change.share_set ?? []) {
    const share = (task.share ??= { mode: 'one', client: null, people: [] });
    const known = share.people.find((item) => item.user === user);
    const next: SharePerson = { user, state, reason: reason ?? '', at: ts, since: state === 'offered' || !known ? ts : known.since };
    share.people = known ? share.people.map((item) => (item === known ? next : item)) : [...share.people, next];
  }
}

// The task's own tags: add (once each, at most five), remove.
export function foldTags(task: { tags?: string[] }, change: Record<string, any>): void {
  if (!change.tags_add?.length && !change.tags_remove?.length) return;
  const tags = (task.tags ?? []).filter((tag) => !(change.tags_remove ?? []).includes(tag));
  for (const tag of change.tags_add ?? []) if (!tags.includes(tag) && tags.length < 5) tags.push(tag);
  task.tags = tags;
}

// `filedTemplates` — names of templates marked `filed` in the config: such tasks are filed away, not worked on.
export function foldTasks(events: JournalEvent[], { filedTemplates = [] as string[] } = {}): Task[] {
  const tasks = new Map<string, Task>();
  const hasRoles = new Set<string>();
  const filedGiven = new Set<string>();
  const ordered = events.filter((event) => event.kind === 'task_change')
    .sort((a, b) => a.ts.localeCompare(b.ts) || (a.received_at ?? '').localeCompare(b.received_at ?? ''));
  for (const event of ordered) {
    const id = event.payload.ref!.id;
    const change = event.payload.data!.task as Record<string, any>;
    let task = tasks.get(id);
    if (!task) {
      if (change.op !== 'create') continue;
      task = { id, title: change.title, status: 'todo', assignee: 'me', roles: emptyRoles(), filed: false, messages: [], items: [], owner_titled: false, created_by: event.author, created_at: event.ts, updated_at: event.ts };
      tasks.set(id, task);
    }
    for (const key of ['title', 'status', 'assignee', 'person', 'template', 'due', 'confidence', 'processor', 'proposed', 'waiting_for', 'plan', 'remind_at', 'promise', 'project', 'section', 'parent', 'after', 'kind_id', 'stage', 'project_options', 'resume_note', 'report', 'counterparty', 'counterparty_options', 'counterparty_hint', 'muted', 'repeat', 'repeat_of', 'reminders', 'note', 'draft', 'start', 'someday', 'order', 'estimate_min', 'priority', 'context', 'goal', 'trashed', 'execution', 'remote', 'someday_year', 'outcome'] as const) {
      if (change[key] !== undefined) (task as any)[key] = change[key];
    }
    if (change.filed !== undefined) { task.filed = change.filed; filedGiven.add(id); }
    if (change.roles) {
      // The first roles change of an old task merges into its old roles, not into empty ones.
      if (!hasRoles.has(id) && change.op !== 'create') task.roles = legacyRoles(task);
      hasRoles.add(id);
      for (const key of ROLE_KEYS) {
        if (change.roles[key] !== undefined) (task.roles as any)[key] = change.roles[key] ?? (LIST_ROLES.has(key) ? [] : null);
      }
    }
    for (const message of change.add ?? []) if (!task.messages.includes(message)) task.messages.push(message);
    if (change.remove) task.messages = task.messages.filter((message) => !change.remove.includes(message));
    if (change.keep || change.remove) task.keep = [...new Set([...(task.keep ?? []), ...(change.keep ?? [])])].filter((id) => !change.remove?.includes(id)); // linked notes a repeat takes along
    foldTags(task, change);
    foldItems(task.items, change);
    foldWorks(task, change);
    foldShare(task, change, event.ts);
    if (change.op === 'update' && change.title !== undefined && event.author === 'me' && !change.proposal) task.owner_titled = true; // an accepted AI rename stays the AI's
    // Unconfirmed (design 2026-11-21): set by the AI's create; any owner change except legacy kind/offer/proposal confirms.
    if (change.unconfirmed !== undefined) task.unconfirmed = change.unconfirmed;
    else if (event.author === 'me' && task.unconfirmed && !onlyLegacyKeys(change)) task.unconfirmed = false;
    task.updated_at = event.ts;
  }
  for (const task of tasks.values()) {
    if (!hasRoles.has(task.id)) task.roles = legacyRoles(task);
    else if (!task.roles.author) task.roles.author = partyOf(task.created_by);
    if (task.roles.executors.length) task.assignee = kindOf(task.roles.executors[0]!);
    if (!filedGiven.has(task.id)) task.filed = !!task.template && filedTemplates.includes(task.template);
  }
  return [...tasks.values()];
}
