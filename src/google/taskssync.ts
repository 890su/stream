import { nameId } from '../ids.ts';
import type { Task } from '../tasks/fold.ts';
import { dueDayOf, instantOf } from '../tasks/zones.ts';
import { mineToDo } from './calendarsync.ts';
import { titleTime } from './titletime.ts';

// Google Tasks ⇄ my tasks (docs/plans/2026-12-31-google-tasks-design.md, owner 2026-12-31). Pure: what each task should be
// as a Google task (`tspecOf`), what a Google task says (`remoteTSpec`), one round against the last agreed (`reconcileTasks`).
// A list is a project, the default list — the tasks without one. A task with a time is the «Stream» calendar's
// (calendarsync.ts), not a Google task: Google keeps only the date of a task. Changed only in Stream — written to Google;
// only in Google — the task changes; in both — the later wins; deleted in Google — the task goes to the trash (moved to
// another list there — its project changes); a new Google task — a new task. The I/O is googletasks.ts.

// A task as a Google task: its list, the date (`source` — the start's day or the due's), done.
export type TSpec = { title: string; notes: string; due: string | null; done: boolean; list: string; source: 'start' | 'due' };
export type TBasis = Record<string, { id: string; spec: TSpec }>;
export type RemoteTask = Record<string, any> & { id: string; list: string };
type ListOf = (project: string | null) => string | null;

// A task with a time of day: the calendar's.
export const timedTask = (task: Task): boolean => {
  const t = task as unknown as Record<string, any>;
  return Boolean(t.start?.date && t.start.time) || (!t.start?.date && typeof t.due === 'string' && t.due.includes('T'));
};

// The Google task a task should be, or null (not mine, unconfirmed, filed, cancelled, with a time, in a project without a list).
export function tspecOf(task: Task, listOf: ListOf, zone?: string): TSpec | null {
  const t = task as unknown as Record<string, any>;
  if (!mineToDo(task) || t.unconfirmed || t.filed || t.trashed || t.status === 'cancelled' || timedTask(task)) return null;
  const list = listOf(t.project ?? null);
  if (!list) return null;
  const title = String(t.title ?? '').trim() || 'Задача';
  const notes = String(t.note ?? '');
  const done = t.status === 'done';
  if (t.start?.date) return { title, notes, due: t.start.date, done, list, source: 'start' };
  const due = dueDayOf(t.due, zone);
  return { title, notes, due, done, list, source: due ? 'due' : 'start' }; // a date given in Google to an undated task is its day
}

// What a Google task says, in the same terms; the source comes from what the task had.
export const remoteTSpec = (raw: RemoteTask, source: TSpec['source'] = 'start'): TSpec => ({
  title: String(raw.title ?? '').trim() || 'Задача', notes: String(raw.notes ?? ''), due: typeof raw.due === 'string' ? raw.due.slice(0, 10) : null,
  done: raw.status === 'completed', list: raw.list, source,
});

const same = (a: TSpec, b: TSpec) => a.title === b.title && a.notes === b.notes && a.due === b.due && a.done === b.done && a.list === b.list;

// The task change a Google edit makes: only what differs from the last agreed (the list is the round's business). A time
// written into the title (titletime.ts) goes to the start, or to the due when the due dates the task; the task is timed then
// and the next round takes it out of Google Tasks — the «Stream» calendar has it.
export function changeFromRemote(remote: TSpec, agreed: TSpec, { zone, today }: { zone?: string; today?: string } = {}): Record<string, unknown> {
  const change: Record<string, unknown> = {};
  const timed = remote.title !== agreed.title ? titleTime(remote.title) : null;
  const title = timed?.title ?? remote.title;
  if (title !== agreed.title) change.title = title;
  if (remote.notes !== agreed.notes) change.note = remote.notes;
  if (timed) {
    const date = remote.due ?? agreed.due ?? today;
    if (date && agreed.source === 'due') change.due = new Date(instantOf(date, timed.time, zone)).toISOString();
    else if (date) change.start = { date, time: timed.time };
    if (timed.minutes) change.estimate_min = timed.minutes;
  } else if (remote.due !== agreed.due) {
    if (agreed.source === 'due') change.due = remote.due;
    else change.start = remote.due ? { date: remote.due, time: null } : null;
  }
  if (remote.done !== agreed.done) change.status = remote.done ? 'done' : 'todo';
  return change;
}

export type TPlan = {
  insert: { task: string; spec: TSpec; parentTask: string | null }[];
  patch: { task: string; id: string; spec: TSpec }[];
  relist: { task: string; id: string; from: string; spec: TSpec }[];          // moved to another project: out of the old list, into the new
  remove: { task: string; id: string; list: string }[];                        // out of scope: the Google task goes
  changes: { task: string; id: string; title: string; change: Record<string, unknown>; spec: TSpec }[];
  trashed: { task: string; id: string; title: string }[];                       // deleted in Google
  moved: { task: string; id: string; change: Record<string, unknown>; spec: TSpec }[]; // moved in Google to another list (a new id there)
  create: { task: string; id: string; spec: TSpec; project: string | null; inbox: boolean; parentTask: string | null }[];
  keep: TBasis;
};

// One round. `remote` — the tasks of the lists read (deleted ones included, each with its `list`); `read` — those lists;
// `listOf` — a project's list; `projectOf` — a list's project; `limit` — new Google tasks written at most this round;
// `today` — the day a time in an undated title lands on.
export function reconcileTasks({ tasks, remote, basis, read, listOf, projectOf, defaultList, zone, today, limit = 50 }: {
  tasks: Task[]; remote: RemoteTask[]; basis: TBasis; read: Set<string>; listOf: ListOf; projectOf: (list: string) => string | null; defaultList: string; zone?: string; today?: string; limit?: number;
}): TPlan {
  const plan: TPlan = { insert: [], patch: [], relist: [], remove: [], changes: [], trashed: [], moved: [], create: [], keep: {} };
  const byId = new Map(remote.map((raw) => [raw.id, raw]));
  const taskById = new Map(tasks.map((item) => [item.id, item]));
  const agreedIds = new Set(Object.values(basis).map((item) => item.id));
  const fresh = remote.filter((raw) => !agreedIds.has(raw.id) && !raw.deleted && raw.status !== 'completed');
  const claimed = new Set<string>();
  const wanted = new Map<string, TSpec | null>();
  for (const item of tasks) wanted.set(item.id, tspecOf(item, listOf, zone));
  const parentOf = (item: Task, spec: TSpec) => {
    const parent = (item as unknown as { parent?: string | null }).parent;
    return parent && wanted.get(parent)?.list === spec.list ? parent : null;
  };
  for (const item of tasks) {
    const want = wanted.get(item.id) ?? null;
    const agreed = basis[item.id];
    if (!agreed) {
      if (want && !want.done && plan.insert.length < limit) plan.insert.push({ task: item.id, spec: want, parentTask: parentOf(item, want) });
      continue;
    }
    const raw = byId.get(agreed.id);
    if (!raw || raw.deleted) {
      if (!raw && !read.has(agreed.spec.list)) { plan.keep[item.id] = agreed; continue; }
      if (!want) continue; // gone on both sides
      // Moved in Google to another list: there it is a new task with the same title — the project changes, nothing is deleted.
      const twin = fresh.find((other) => !claimed.has(other.id) && other.list !== agreed.spec.list && String(other.title ?? '').trim() === agreed.spec.title);
      if (twin) {
        claimed.add(twin.id);
        const spec = remoteTSpec(twin, agreed.spec.source);
        plan.moved.push({ task: item.id, id: twin.id, change: { ...changeFromRemote(spec, { ...agreed.spec, list: spec.list }, { zone, today }), project: projectOf(twin.list) }, spec });
        continue;
      }
      if (!want.done) plan.trashed.push({ task: item.id, id: agreed.id, title: want.title });
      continue;
    }
    if (!want) { plan.remove.push({ task: item.id, id: agreed.id, list: agreed.spec.list }); continue; }
    if (want.list !== agreed.spec.list) { plan.relist.push({ task: item.id, id: agreed.id, from: agreed.spec.list, spec: want }); continue; }
    const there = remoteTSpec(raw, agreed.spec.source);
    const streamChanged = !same(want, agreed.spec);
    const googleChanged = !same(there, agreed.spec);
    if (!streamChanged && !googleChanged) { plan.keep[item.id] = agreed; continue; }
    const googleLater = googleChanged && (!streamChanged || Date.parse(raw.updated ?? '') > Date.parse((item as unknown as { updated_at?: string }).updated_at ?? ''));
    if (googleLater) plan.changes.push({ task: item.id, id: agreed.id, title: want.title, change: changeFromRemote(there, agreed.spec, { zone, today }), spec: there });
    else plan.patch.push({ task: item.id, id: agreed.id, spec: want });
  }
  // Tasks folded away (gone from the journal's view): their Google tasks stay agreed until they come back.
  for (const [id, agreed] of Object.entries(basis)) if (!taskById.has(id)) plan.keep[id] = agreed;
  // A new Google task: a new task of mine — in «Входящие» from the default list, else in the list's project.
  const taskOf = (googleId: string) => Object.entries(basis).find(([, item]) => item.id === googleId)?.[0] ?? (byId.has(googleId) ? nameId(`gtask|${googleId}`) : null);
  for (const raw of fresh) {
    if (claimed.has(raw.id)) continue;
    plan.create.push({ task: nameId(`gtask|${raw.id}`), id: raw.id, spec: remoteTSpec(raw, 'start'), project: projectOf(raw.list), inbox: raw.list === defaultList,
      parentTask: raw.parent ? taskOf(String(raw.parent)) : null });
  }
  return plan;
}

// The creation of a task from a new Google task (a plan's `create` item). A time in its title — its start on its day, else
// `today`, and planned already (not «Входящие», as a task from a «Stream» event); the next round moves it from Google Tasks
// to the «Stream» calendar.
export function taskFromRemote(item: TPlan['create'][number], today?: string): Record<string, unknown> {
  const { spec } = item;
  const timed = titleTime(spec.title);
  const date = spec.due ?? (timed ? today ?? null : null);
  return {
    op: 'create', title: timed?.title ?? spec.title, status: item.inbox && !(timed && date) ? 'inbox' : 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] },
    ...(spec.notes ? { note: spec.notes } : {}), ...(item.project ? { project: item.project } : {}), ...(item.parentTask ? { parent: item.parentTask } : {}),
    ...(date ? { start: { date, time: timed && date ? timed.time : null } } : {}),
    ...(timed?.minutes && date ? { estimate_min: timed.minutes } : {}),
  };
}
