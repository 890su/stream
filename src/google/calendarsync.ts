import { nameId } from '../ids.ts';
import type { Repeat, Task } from '../tasks/fold.ts';
// @ts-expect-error One schedule for the server and both apps.
import { moveOnce } from '../../web/repeats.js';
import { dueDayOf, wallOf, instantOf } from '../tasks/zones.ts';

// The «Stream» calendar ⇄ my tasks (docs/plans/2026-11-20-google-calendar-design.md stage 2, owner 2026-12-06). Pure:
// what each task should look like as an event (`specOf`), what an event says (`remoteSpec`), and one round of
// reconciliation against the last agreed state (`reconcile`): changed only in Stream — write to Google; only in Google —
// change the task; in both — the later change wins; deleted in Google — the task loses its time; a new event in
// «Stream» — a new task. The I/O is streamcalendar.ts.

// An event of a task, in the owner's wall time: all-day — `YYYY-MM-DD` days (end exclusive); timed — `YYYY-MM-DDTHH:MM`.
// `source` — what dates it: the task's start («Когда») or its due.
export type Spec = { title: string; allDay: boolean; start: string; end: string; done: boolean; source: 'start' | 'due' };
export type Basis = Record<string, { event: string; spec: Spec }>;
export type RemoteEvent = Record<string, any>;

export const MARK = 'stream_task';
const DEFAULT_MIN = 60;
const pad = (n: number) => String(n).padStart(2, '0');
const nextDay = (day: string) => { const [y, m, d] = day.split('-').map(Number); const date = new Date(Date.UTC(y!, m! - 1, d! + 1)); return date.toISOString().slice(0, 10); };
const addMinutes = (wall: string, minutes: number) => {
  const [day, time] = wall.split('T');
  const [y, m, d] = day!.split('-').map(Number);
  const [h, min] = time!.split(':').map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!, h!, min! + minutes));
  return `${date.toISOString().slice(0, 10)}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
};
const minutesBetween = (a: string, b: string) => (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60_000;
const DONE = '✓ ';

// Mine to do: I execute it, or nobody executes it and I answer for it.
export const mineToDo = (task: Task) => {
  const roles = (task as unknown as { roles?: { executors?: string[]; responsible?: string } }).roles ?? {};
  return (roles.executors ?? []).includes('me') || (!(roles.executors ?? []).length && roles.responsible === 'me');
};

// The event a task should be, or null (not mine, unconfirmed, filed, cancelled, no date). `untimed` false — Google Tasks
// works and has the tasks without a time (owner 2026-12-31): only a task with a time is an event then.
export function specOf(task: Task, zone?: string, untimed = true): Spec | null {
  const t = task as unknown as Record<string, any>;
  if (!mineToDo(task) || t.unconfirmed || t.filed || t.trashed || t.status === 'cancelled') return null;
  const done = t.status === 'done';
  const title = String(t.title ?? '').trim() || 'Задача';
  if (t.start?.date) {
    if (t.start.time) {
      const start = `${t.start.date}T${t.start.time}`;
      return { title, allDay: false, start, end: addMinutes(start, t.estimate_min > 0 ? t.estimate_min : DEFAULT_MIN), done, source: 'start' };
    }
    return untimed ? { title, allDay: true, start: t.start.date, end: nextDay(t.start.date), done, source: 'start' } : null;
  }
  // A due with a time is a timed event at that time (owner 2026-12-31: it came to Google all day, the time lost).
  if (typeof t.due === 'string' && t.due.includes('T') && !Number.isNaN(Date.parse(t.due))) {
    const [day, time] = wallOf(t.due, zone);
    const start = `${day}T${time}`;
    return { title, allDay: false, start, end: addMinutes(start, t.estimate_min > 0 ? t.estimate_min : DEFAULT_MIN), done, source: 'due' };
  }
  const due = dueDayOf(t.due, zone);
  if (untimed && due && /^\d{4}-\d{2}-\d{2}$/.test(due)) return { title, allDay: true, start: due, end: nextDay(due), done, source: 'due' };
  return null;
}

// An instant → the owner's wall time `YYYY-MM-DDTHH:MM` in `timeZone`.
export function wallTime(instant: string, timeZone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

// What an event of «Stream» says, in the same terms (the source comes from what the task had).
export function remoteSpec(raw: RemoteEvent, timeZone: string, source: Spec['source'] = 'start'): Spec | null {
  if (!raw?.start || raw.status === 'cancelled') return null;
  const summary = String(raw.summary ?? '').trim();
  const done = summary.startsWith(DONE.trim());
  const title = (done ? summary.slice(DONE.trim().length).trim() : summary) || 'Задача';
  if (raw.start.date) return { title, allDay: true, start: raw.start.date, end: raw.end?.date ?? nextDay(raw.start.date), done, source };
  if (!raw.start.dateTime) return null;
  return { title, allDay: false, start: wallTime(raw.start.dateTime, timeZone), end: wallTime(raw.end?.dateTime ?? raw.start.dateTime, timeZone), done, source };
}

export const sameSpec = (a: Spec | null | undefined, b: Spec | null | undefined) => Boolean(a && b) && a!.title === b!.title && a!.allDay === b!.allDay && a!.start === b!.start && a!.end === b!.end && a!.done === b!.done;

// The event's title: a closed task keeps its event with «✓».
export const eventTitle = (spec: Spec) => `${spec.done ? DONE : ''}${spec.title}`;

// The task change a Google edit makes (title; the time — start or due by the source, a due keeps its time when the event has
// one; a timed event's length becomes the estimate). Only what differs from the last agreed.
export function changeFromRemote(remote: Spec, agreed: Spec, zone?: string): Record<string, unknown> {
  const change: Record<string, unknown> = {};
  if (remote.title !== agreed.title) change.title = remote.title;
  const moved = remote.start !== agreed.start || remote.end !== agreed.end || remote.allDay !== agreed.allDay;
  if (moved) {
    if (agreed.source === 'due' && remote.allDay) change.due = remote.start;
    else if (agreed.source === 'due' && !agreed.allDay) {
      const [date, time] = remote.start.split('T');
      change.due = new Date(instantOf(date!, time!, zone)).toISOString();
      const length = minutesBetween(remote.start, remote.end);
      if (length > 0 && length !== minutesBetween(agreed.start, agreed.end)) change.estimate_min = Math.round(length);
    }
    else if (remote.allDay) change.start = { date: remote.start, time: null };
    else {
      const [date, time] = remote.start.split('T');
      change.start = { date, time };
      const length = minutesBetween(remote.start, remote.end);
      if (length > 0 && (agreed.allDay || length !== minutesBetween(agreed.start, agreed.end))) change.estimate_min = Math.round(length);
    }
  }
  if (remote.done !== agreed.done) change.status = remote.done ? 'done' : 'todo';
  return change;
}

// The repeat of a task one time of which was dragged in Google: the row stays where it was (web/repeats.js). null — nothing moved.
export function movedOnce(task: Task | undefined, change: Record<string, unknown>, zone?: string): Repeat | null {
  const from = task?.start?.date ?? dueDayOf(task?.due, zone);
  const to = (change.start as { date: string } | undefined)?.date ?? (task?.start ? null : (change.due as string | undefined) ?? null);
  return task?.repeat && from && to && from !== to ? moveOnce(task.repeat, from, to) : null;
}

export type Plan = {
  insert: { task: string; spec: Spec }[];
  patch: { task: string; event: string; spec: Spec }[];
  remove: { task: string; event: string }[];
  changes: { task: string; title: string; change: Record<string, unknown>; spec: Spec; event: string }[];
  cleared: { task: string; title: string; change: Record<string, unknown> }[];
  create: { task: string; event: string; spec: Spec }[];
  keep: Basis; // what stays agreed as it is
};

// One round. tasks — folded; remote — the «Stream» calendar's events (cancelled ones included); basis — the last agreed;
// `today` — `YYYY-MM-DD`: a task never synced is written only from today on; `from` — the oldest day read from Google
// (an agreed event before it is not «deleted», only unseen).
export function reconcile({ tasks, remote, basis, timeZone, today, from, untimed = true }: { tasks: Task[]; remote: RemoteEvent[]; basis: Basis; timeZone: string; today: string; from: string; untimed?: boolean }): Plan {
  const plan: Plan = { insert: [], patch: [], remove: [], changes: [], cleared: [], create: [], keep: {} };
  const byId = new Map(remote.map((raw) => [String(raw.id), raw]));
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    const want = specOf(task, timeZone, untimed);
    const agreed = basis[task.id];
    if (!agreed) {
      if (want && !want.done && want.start.slice(0, 10) >= today) plan.insert.push({ task: task.id, spec: want });
      continue;
    }
    const raw = byId.get(agreed.event);
    const there = raw ? remoteSpec(raw, timeZone, agreed.spec.source) : null;
    if (!raw || raw.status === 'cancelled') {
      // Gone from Google: the task loses its time (a deletion in my own calendar is on purpose), unless it was not read.
      if (!raw && agreed.spec.start.slice(0, 10) < from) { plan.keep[task.id] = agreed; continue; }
      if (want && !want.done) plan.cleared.push({ task: task.id, title: want.title, change: agreed.spec.source === 'due' ? { due: null } : { start: null } });
      continue;
    }
    if (!want) {
      // Not mine any more, cancelled, no date: its event goes.
      plan.remove.push({ task: task.id, event: agreed.event });
      continue;
    }
    const streamChanged = !sameSpec(want, agreed.spec);
    const googleChanged = Boolean(there) && !sameSpec(there, agreed.spec);
    if (!streamChanged && !googleChanged) { plan.keep[task.id] = agreed; continue; }
    const googleLater = googleChanged && (!streamChanged || Date.parse(raw.updated ?? '') > Date.parse(task.updated_at ?? ''));
    if (googleLater && there) plan.changes.push({ task: task.id, title: want.title, change: changeFromRemote(there, agreed.spec, timeZone), spec: there, event: agreed.event });
    else plan.patch.push({ task: task.id, event: agreed.event, spec: want });
  }
  // Tasks folded away (another account's, gone): their events stay agreed until the task comes back.
  for (const [id, agreed] of Object.entries(basis)) if (!taskById.has(id)) plan.keep[id] = agreed;
  // A new event made in «Stream» (no mark, never agreed): a new task of mine.
  const agreedEvents = new Set(Object.values(basis).map((item) => item.event));
  for (const raw of remote) {
    if (raw.status === 'cancelled' || raw.recurringEventId || agreedEvents.has(String(raw.id)) || raw.extendedProperties?.private?.[MARK]) continue;
    const spec = remoteSpec(raw, timeZone, raw.start?.date ? 'due' : 'start');
    if (spec) plan.create.push({ task: nameId(`gcal|${raw.id}`), event: String(raw.id), spec });
  }
  return plan;
}

// The creation of a task from a new event.
export function taskFromSpec(spec: Spec): Record<string, unknown> {
  const dated = spec.source === 'due' ? { due: spec.start } : spec.allDay ? { start: { date: spec.start, time: null } }
    : { start: { date: spec.start.slice(0, 10), time: spec.start.slice(11, 16) }, estimate_min: Math.max(1, Math.round(minutesBetween(spec.start, spec.end))) };
  return { op: 'create', title: spec.title, status: spec.done ? 'done' : 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] }, ...dated };
}
