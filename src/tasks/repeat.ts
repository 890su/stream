// Derives the next occurrence of a recurring task and its lifecycle events.
import type { JournalEvent } from '../contracts/validate.ts';
import { foldTasks, isOpen, type Task } from './fold.ts';
import { nameId } from '../ids.ts';
import { DEFAULT_ZONE, dueDayOf, instantOf, wallOf } from './zones.ts';
// @ts-expect-error One schedule for the server and both apps.
import { carriedRepeat, daysBetween, nextDay, shiftDay } from '../../web/repeats.js';

const stillTheirs = (person: { state: string }) => person.state === 'accepted' || person.state === 'offered';

// A moment moved by whole days: the hour on the wall stays, also over a change of the clocks.
const moveMoment = (moment: string, days: number, zone: string): string => {
  const [day, time] = wallOf(moment, zone);
  return new Date(instantOf(shiftDay(day, days), time, zone)).toISOString();
};

// The next task after `task` was closed, or null: no repeat, or it is over. Its day is the first of the schedule after today and after this
// time's own day, so a row nobody closed for a week does not pile up. The start, the due and the block keep their distance. `notes` — the
// linked notes that go along; the comments, messages and works stay with the closed one (`repeat_of` leads to it).
export function nextOccurrence(task: Task, closedAt: Date, zone = DEFAULT_ZONE, notes: string[] = []): Record<string, unknown> | null {
  const { repeat } = task;
  if (!repeat) return null;
  const planned = task.plan && Number.isFinite(Date.parse(task.plan.start)) ? wallOf(task.plan.start, zone)[0] : null;
  const closed = wallOf(closedAt, zone)[0];
  const day = task.start?.date ?? planned ?? dueDayOf(task.due, zone);
  const base = repeat.from ?? day ?? closed;
  const next: string | null = nextDay(repeat, base, closed);
  if (!next) return null;
  const moved = daysBetween(base, next);
  const change: Record<string, unknown> = {
    op: 'create', title: task.title, status: 'todo', roles: task.roles, repeat: carriedRepeat(repeat, base), repeat_of: task.id,
    ...(task.template ? { template: task.template, filed: task.filed } : {}),
    ...(task.project ? { project: task.project, section: task.section ?? null } : {}),
    ...(task.counterparty ? { counterparty: task.counterparty } : {}),
    ...(task.note ? { note: task.note } : {}),
    ...(task.muted?.length ? { muted: task.muted } : {}),
    ...(task.priority ? { priority: task.priority } : {}),
    ...(task.context ? { context: task.context } : {}),
    ...(task.goal ? { goal: task.goal } : {}),
    ...(task.tags?.length ? { tags_add: task.tags } : {}),
    ...(task.estimate_min ? { estimate_min: task.estimate_min } : {}),
    ...(notes.length ? { add: notes, keep: notes } : {}),
    // Given to someone, the next one is theirs at once (CONCEPT.md §2.16).
    ...(task.share?.people.some(stillTheirs) ? { share: { mode: task.share.mode, client: task.share.client }, share_set: task.share.people.filter(stillTheirs).map(({ user, state }) => ({ user, state })) } : {}),
  };
  if (task.items.length) change.items_add = task.items.map(({ id, text }) => ({ id, text }));
  if (task.reminders?.length) change.reminders = task.reminders.map((item) => (item.at ? { ...item, at: moveMoment(item.at, moved, zone) } : item));
  // The day the row goes by stands on the schedule itself, even when this time was moved once; the others keep their distance to it.
  if (task.start) change.start = { ...task.start, date: next };
  if (task.plan && planned) change.plan = { ...task.plan, start: moveMoment(task.plan.start, planned === day ? daysBetween(planned, next) : moved, zone) };
  const due = dueDayOf(task.due, zone);
  if (due) {
    const days = due === day && !task.start && !planned ? daysBetween(due, next) : moved;
    change.due = /^\d{4}-\d{2}-\d{2}$/.test(task.due!) ? shiftDay(due, days) : moveMoment(task.due!, days, zone);
  } else if (!change.plan && !change.start) change.due = next;
  return change;
}

// The notes linked to a task on purpose (CONCEPT.md §2.12): marked so (`keep`), or, before the mark was there, added to the task some time after
// they were written. What was written in the task itself is a comment and stays with it.
export function linkedNotes(task: Task, events: JournalEvent[], eventOf: (id: string) => JournalEvent | undefined): string[] {
  const kept = new Set(task.keep ?? []);
  return task.messages.filter((id) => {
    const note = eventOf(id);
    const data = note?.payload.data ?? {};
    if (!note || note.author !== 'me' || !['app', 'share'].includes(note.source) || ['outbound', 'comment', 'telegram', 'whatsapp', 'viber', 'email', 'call', 'sms'].some((key) => data[key] !== undefined)) return false;
    const added = events.findLast((event) => (dataOf(event)?.add as string[] | undefined)?.includes(id));
    return kept.has(id) || Boolean(added && Date.parse(added.ts) - Date.parse(note.ts) > 10_000);
  });
}

const dataOf = (event: JournalEvent) => event.payload.data?.task as Record<string, unknown> | undefined;

export function repeatChange(event: JournalEvent, taskEvents: (id: string) => JournalEvent[], { zone = DEFAULT_ZONE, eventOf = () => undefined }: { zone?: string; eventOf?: (id: string) => JournalEvent | undefined } = {}): JournalEvent | null {
  const status = dataOf(event)?.status;
  if (event.kind !== 'task_change' || typeof status !== 'string') return null;
  const id = event.payload.ref!.id;
  const events = taskEvents(id);
  if (events.findLast((item) => dataOf(item)?.status !== undefined)?.id !== event.id) return null;
  const [task] = foldTasks(events);
  const [previous] = foldTasks(events.filter((item) => item.id !== event.id));
  if (!task || previous?.status === task.status) return null;

  const nextId = nameId(`repeat-task|${id}`);
  const nextEvents = taskEvents(nextId);
  const last = nextEvents.at(-1);
  const untouched = nextEvents.every((item, index) => item.author === 'system'
    && (index === 0 ? item.id === nameId(`repeat-create|${id}`) : Object.keys(dataOf(item) ?? {}).length === 2));
  let change: Record<string, unknown> | null = null;
  if (task.status === 'done' && task.repeat) {
    if (!last) change = nextOccurrence(task, new Date(event.ts), zone, linkedNotes(task, events, eventOf));
    else if (untouched && dataOf(last)?.status === 'cancelled') change = { op: 'update', status: 'todo' };
  } else if (previous?.status === 'done' && isOpen(task) && last && untouched && dataOf(last)?.status === 'todo') {
    change = { op: 'update', status: 'cancelled' };
  }
  if (!change) return null;
  const ts = new Date(Math.max(Date.parse(event.ts), last ? Date.parse(last.ts) + 1 : 0)).toISOString();
  return {
    id: nameId(last ? `repeat-update|${event.id}` : `repeat-create|${id}`),
    schema_version: 1, source: 'system', author: 'system', ts, kind: 'task_change',
    payload: { ref: { type: 'task', id: nextId }, data: { task: change } },
  };
}
