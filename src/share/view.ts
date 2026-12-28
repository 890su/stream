// What a person sees of a task given to them (CONCEPT.md §2.16): a new object built field by field after web/sharefields.js, never the
// keeper's events — the history before the giving, private notes, the correspondence and the money stay with the keeper. Pure.
import type { JournalEvent } from '../contracts/validate.ts';
import { tasksConfig, worksConfig } from '../config.ts';
// @ts-expect-error The same buildless module runs on both sides.
import { typeOf, roleOf } from '../../web/works.js';

type Any = Record<string, any>;
export const userParty = (id: string) => `user:${id}`;
export const userAuthor = (id: string) => `contact:user:${id}`;
const SEEN_ROLES = ['author', 'responsible', 'executors', 'controller'] as const;
export const REGISTRY_TYPES: ReadonlySet<string> = new Set(worksConfig.types.map((type) => type.id));

export interface ViewInput {
  task: Any; // as web/taskfold.js folds it from the keeper's journal
  user: string; keeper: string;
  comments: { event: JournalEvent; corrections: JournalEvent[] }[];
  types: Any[]; // the keeper's types of work lines
  // A task seen as a member of its project (members.ts, project app stage 2) instead of given: from when, the sums, the client.
  access?: { project: string; since: string; sees: 'all' | 'own'; money: boolean; client: Any | null } | null;
}

// The keeper is `me` in their journal; for the person the keeper is `user:<id>` and they themselves are `me`. Anyone who is not
// of the tasks app — a phone, a chat, a name — is not named.
function partyFor(party: unknown, { user, keeper }: ViewInput): string | null {
  if (party === 'me') return userParty(keeper);
  if (party === userParty(user)) return 'me';
  return typeof party === 'string' && party.startsWith('user:') ? party : null;
}
function authorFor(author: string, { user, keeper }: ViewInput): string {
  if (author === 'me') return userAuthor(keeper);
  if (author === userAuthor(user)) return 'me';
  return author.startsWith('contact:user:') ? author : 'system';
}

// A line of the work log: one's own whole; another's without money, agreements and payments. A raw phrase not laid out yet
// («поставил камеру за 280») is not shown: its sums are in the words.
function lineFor(line: Any, input: ViewInput): Any | null {
  const type = typeOf(line, input.types) as Any | null;
  const named = type && !REGISTRY_TYPES.has(type.id) ? { type: null, type_name: type.title } : {};
  if (line.by === userParty(input.user)) return { ...line, ...named, by: 'me' };
  if (input.access?.money) return { ...line, ...named, by: partyFor(line.by ?? 'me', input) }; // «Видит деньги»
  if ((!type && !line.type_name) || roleOf(line, input.types) !== 'line') return null;
  const plain = new Set((type?.params ?? []).filter((param: Any) => param.kind !== 'money').map((param: Any) => param.id));
  const fields = Object.fromEntries(Object.entries(line.fields ?? {}).filter(([key]) => plain.has(key)));
  return { id: line.id, at: line.at, type: line.type, text: line.text, ...(line.qty !== undefined ? { qty: line.qty } : {}), ...(line.unit !== undefined ? { unit: line.unit } : {}),
    ...(Object.keys(fields).length ? { fields } : {}), ...(line.type_name ? { type_name: line.type_name } : {}), ...named, by: partyFor(line.by ?? 'me', input) };
}

// Who wrote a field of the report last: an amount is shown only to the one who wrote it.
export function reportAuthor(task: Any, key: string): string | null {
  return (task.history as Any[]).findLast((entry) => entry.change?.report?.[key] !== undefined)?.author ?? null;
}
export const isMoney = (key: string): boolean => key === 'currency' || tasksConfig.report_fields[key]?.type === 'money';
function reportFor(task: Any, input: ViewInput): Any {
  return Object.fromEntries(Object.entries(task.report ?? {}).filter(([key]) => key !== 'missing' && (!isMoney(key) || input.access?.money || reportAuthor(task, key) === userAuthor(input.user))));
}

// The log begins with the giving; of every change only what the person sees.
function historyFor(task: Any, since: string, works: Any[], input: ViewInput): Any[] {
  const texts = new Map(works.map((line) => [line.id, line.text]));
  const result: Any[] = [{ ts: since, author: userAuthor(input.keeper), change: { op: 'create' } }];
  for (const { ts, author, change } of task.history as Any[]) {
    if (ts < since) continue;
    const next: Any = {};
    for (const key of ['title', 'status', 'due', 'note', 'items_add', 'items_set', 'items_remove', 'items_order', 'start', 'someday', 'someday_year', 'priority', ...(input.access ? ['stage', 'section'] : [])]) if (change[key] !== undefined && change.op !== 'create') next[key] = change[key];
    const set = (change.works_set ?? []).filter((line: Any) => texts.has(line.id)).map((line: Any) => ({ id: line.id, text: texts.get(line.id) }));
    if (set.length) next.works_set = set;
    if (typeof change.report?.note === 'string') next.report = { note: change.report.note };
    const answer = (change.share_set ?? []).filter((item: Any) => item.user === input.user && item.state !== 'offered');
    if (answer.length) next.share_set = answer;
    if (Object.keys(next).length) result.push({ ts, author: authorFor(author, input), change: { op: 'update', ...next } });
  }
  return result;
}

function commentFor({ event, corrections }: ViewInput['comments'][number], input: ViewInput): JournalEvent | null {
  let { text } = event.payload;
  let rich = event.payload.data?.rich_text;
  let gone = false;
  for (const { payload } of corrections) {
    const op = payload.data?.op;
    if (op === 'edit') { text = payload.text; rich = payload.data!.rich_text; }
    else if (op === 'delete') gone = true;
    else if (op === 'restore') gone = false;
  }
  if (gone) return null;
  const { name } = event.payload.data!.comment as { name?: string };
  return { id: event.id, schema_version: 1, source: 'app', author: authorFor(event.author, input), ts: event.ts, received_at: event.received_at, kind: event.kind,
    payload: { ...(text !== undefined ? { text } : {}), ...(event.payload.media ? { media: event.payload.media } : {}),
      data: { ...(rich ? { rich_text: rich } : {}), comment: { task: input.task.id, shared: true, ...(name ? { name } : {}) } } } };
}

export function viewFor(input: ViewInput): Any | null {
  const { task, user, keeper, access } = input;
  const given = task.share?.people.find((item: Any) => item.user === user && ['offered', 'accepted'].includes(item.state));
  // Given to them wins (its answer, its client); else a member of the project sees it from the day they came.
  const person = given ?? (access ? { user, state: 'accepted', since: access.since, at: access.since } : null);
  if (!person || task.trashed) return null;
  const roles: Any = { author: null, responsible: null, executors: [], controller: null, watchers: [], counterparty: null, members: [] };
  for (const role of SEEN_ROLES) {
    const value = task.roles?.[role];
    roles[role] = Array.isArray(value) ? value.map((party) => partyFor(party, input)).filter(Boolean) : partyFor(value, input);
  }
  roles.author ??= userParty(keeper);
  const works = (task.works ?? []).map((line: Any) => lineFor(line, input)).filter(Boolean);
  const report = reportFor(task, input);
  const remote = task.remote;
  const order = remote && { number: remote.number, status: remote.status, field: remote.field, warranty: remote.warranty, version: remote.version, elapsed_ms: remote.elapsed_ms, running_since: remote.running_since };
  return {
    id: task.id, title: task.title, status: person.state === 'offered' ? 'inbox' : task.status, due: task.due ?? null, ...(task.note ? { note: task.note } : {}),
    items: task.items, works, ...(task.execution ? { execution: task.execution } : {}), ...(Object.keys(report).length ? { report } : {}), ...(order ? { remote: order } : {}), roles, assignee: 'me', filed: false, messages: [], ownerTitled: false,
    history: historyFor(task, person.since, works, input), createdBy: access ? authorFor(task.createdBy ?? 'me', input) : userAuthor(keeper), // a member's own new task is theirs
    createdAt: person.since, updatedAt: task.updatedAt, ...(task.doneAt ? { doneAt: task.doneAt } : {}),
    // A task of a project the person is a member of (project app stage 2): its place, stage and time are the project's, seen by all its people.
    // When to take it on — the task's, for everyone who sees it (design 2026-12-25-tasks-app-manager).
    ...(task.start ? { start: task.start } : {}), ...(task.someday ? { someday: true, ...(task.someday_year ? { someday_year: task.someday_year } : {}) } : {}), ...(task.priority ? { priority: task.priority } : {}),
    ...(access ? { project: task.project ?? null, section: task.section ?? null, ...(task.kind_id ? { kind_id: task.kind_id } : {}), ...(task.stage ? { stage: task.stage } : {}) } : {}),
    given: given ? { keeper, state: person.state, at: person.at, client: task.share.client ?? null, mode: task.share.mode ?? 'one',
      // «Кто первый»: how many more were offered it, without their names until someone takes it.
      ...(task.share.mode === 'first' ? { others: (task.share.people as Any[]).filter((item) => item.user !== user && ['offered', 'accepted'].includes(item.state)).length } : {}),
      ...(access ? { project: access.project, sees: access.sees, money: access.money } : {}) }
      : { keeper, state: 'accepted', at: person.at, client: access!.client ?? null, mode: 'one', via: 'project', project: access!.project, sees: access!.sees, money: access!.money },
    // What was said before this person came was said to someone else.
    comments: input.comments.filter(({ event }) => event.ts >= person.since).map((item) => commentFor(item, input)).filter(Boolean),
  };
}
