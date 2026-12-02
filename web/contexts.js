// Contexts (CONCEPT.md §2.12, owner 2026-12-02, after Doit.im): where or with what a task is done — Дом, Офис,
// Компьютер, Телефон, В городе and the owner's own. A task has one. The defaults come from registry/contexts.json with
// fixed ids (a rename or an archive is an ordinary `context_change` on that id); own contexts are created by events.
// Pure: no DOM — tested in node.
import { isOpen } from './taskfold.js';

const order = (a, b) => a.ts.localeCompare(b.ts) || (a.received_at ?? '￿').localeCompare(b.received_at ?? '￿');

// The fold: the defaults as created, then every context_change; by position, then by name. Archived stay (a task may
// still point at one) but `contextList` leaves them out of choices.
export function foldContexts(events, defaults = []) {
  const contexts = new Map(defaults.map((item, index) => [item.id, { id: item.id, title: item.title, pos: item.pos ?? index, status: 'active', own: false }]));
  for (const event of events.filter((item) => item.kind === 'context_change').sort(order)) {
    const id = event.payload?.ref?.id;
    const change = event.payload?.data?.context ?? {};
    let context = contexts.get(id);
    if (!context) {
      if (change.op !== 'create') continue;
      context = { id, title: change.title, pos: 1000 + contexts.size, status: 'active', own: true };
      contexts.set(id, context);
    }
    for (const key of ['title', 'pos', 'status']) if (change[key] !== undefined) context[key] = change[key];
  }
  return [...contexts.values()].sort((a, b) => a.pos - b.pos || a.title.localeCompare(b.title, 'ru'));
}

export const contextList = (contexts) => contexts.filter((context) => context.status === 'active');

// Puts the context's name on each task (`contextTitle`), for rows and groups. In place; returns tasks.
export function markContexts(tasks, contexts) {
  const byId = new Map(contexts.map((context) => [context.id, context.title]));
  for (const task of tasks) task.contextTitle = (task.context && byId.get(task.context)) || null;
  return tasks;
}

// Open tasks per context for the left panel: Map(id → count), mine and not filed.
export function contextCounts(tasks, contexts) {
  const counts = new Map(contexts.map((context) => [context.id, 0]));
  for (const task of tasks) if (task.context && counts.has(task.context) && isOpen(task) && !task.filed && !task.unconfirmed) counts.set(task.context, counts.get(task.context) + 1);
  return counts;
}

// The context a name in the quick add («@телефон») means: the first whose title starts with it, case aside; null if none.
export function contextByName(contexts, name) {
  // Spaces do not count: «@вгороде» is «В городе» (a sign cannot hold a space).
  const flat = (text) => String(text ?? '').toLowerCase().replace(/\s+/g, '');
  const wanted = flat(name);
  if (!wanted) return null;
  const active = contextList(contexts);
  return active.find((context) => flat(context.title) === wanted) ?? active.find((context) => flat(context.title).startsWith(wanted)) ?? null;
}
