// Notes (CONCEPT.md §2.13, owner 2026-12-03): my records with no addressee — an entity of their own, not a
// conversation. What a note is, what it is linked to, its reminder, the lists, and the journal entries an edit makes.
// Pure — no DOM, no storage.
import { conversationOf } from './conversations.js';
import { makeCorrection, makeEntry, makeTaskChange } from './shared.js';

// A message of mine that went nowhere (conversations.js), wherever its links put it later.
export const isNote = (view) => Boolean(view?.event) && conversationOf(view.event) === 'me';

// A note written as a comment — in a task or in a chat — and not in «Заметки» (owner, 2026-12-24: they are shown apart).
// New records say where they were written (`written_in`); an older one is a comment when it continues a chat, answers
// a message or belongs to a task.
export function isComment(view, { keys, tasksById } = {}) {
  const data = view?.event?.payload?.data ?? {};
  if (data.written_in) return data.written_in !== 'note';
  return Boolean(data.continuation?.on || view.event.reply_to || noteLinks(view, { keys, tasksById }).tasks.length);
}

const newest = (a, b) => Date.parse(b.event.ts) - Date.parse(a.event.ts) || a.id.localeCompare(b.id);

export function styleEntry(id, change) {
  const entry = makeCorrection(id, 'note_style');
  entry.event.payload.data.note_style = change;
  return entry;
}

// Keep reminder time ordering intact, even if a later reminder is pinned.
export function noteSections(notes, filter) {
  const split = filter === 'all' || filter === 'free';
  const pinned = split ? notes.filter((note) => note.noteStyle?.pinned) : [];
  if (!pinned.length) return [{ title: '', notes }];
  const rest = notes.filter((note) => !note.noteStyle?.pinned);
  return [{ title: 'Закреплённые', notes: pinned }, ...(rest.length ? [{ title: 'Остальные', notes: rest }] : [])];
}

// Every note on the list, newest first: not deleted, not archived.
export const liveNotes = (views) => views.filter((view) => isNote(view) && !view.deleted && !view.archived).sort(newest);

// What a note is linked to: { chat: conversation key | null, tasks: [id], people: [id], counterparties: [id] }.
// `keys` — conversationKeys; `tasksById` — folded tasks (a task in the bin is not a link).
export function noteLinks(view, { keys = new Map(), tasksById = new Map() } = {}) {
  const key = keys.get(view.id);
  return {
    chat: key && key !== 'me' && !key.startsWith('task:') ? key : null,
    tasks: (view.taskIds ?? []).filter((id) => tasksById.has(id) && !tasksById.get(id).trashed),
    people: view.refs?.people ?? [],
    counterparties: view.refs?.counterparties ?? [],
  };
}

export const isLinked = (links) => Boolean(links.chat || links.tasks.length || links.people.length || links.counterparties.length);

// The links by name, for chips: [{ kind: 'chat' | 'person' | 'counterparty' | 'task', id, title }]. `context` — what
// noteLinks takes plus the conversations and the directory; a link to what is gone is left out.
export function linkItems(view, { keys, tasksById = new Map(), conversations = [], people = [], counterparties = [] } = {}) {
  const links = noteLinks(view, { keys, tasksById });
  const named = (kind, ids, list, name) => ids.map((id) => list.find((item) => item.id === id)).filter((item) => item && item.status !== 'deleted')
    .map((item) => ({ kind, id: item.id, title: name(item) }));
  const chat = links.chat ? conversations.find((item) => item.key === links.chat) : null;
  return [
    ...(chat ? [{ kind: 'chat', id: chat.key, title: chat.title }] : []),
    ...named('person', links.people, people, (item) => item.name),
    ...named('counterparty', links.counterparties, counterparties, (item) => item.title),
    ...links.tasks.map((id) => ({ kind: 'task', id, title: tasksById.get(id).title })),
  ];
}

// 'fired' — its time has come, 'later' — it will, null — no reminder.
export const reminderOf = (view, now = new Date()) => (!view.remind ? null : Date.parse(view.remind.until) <= now.getTime() ? 'fired' : 'later');

// The notes whose reminder fired, the latest fired first (the tile «Напоминания · заметки»).
export const firedNotes = (views, now = new Date()) => liveNotes(views).filter((view) => reminderOf(view, now) === 'fired')
  .sort((a, b) => Date.parse(b.remind.until) - Date.parse(a.remind.until));

// What the tile «Напоминания · заметки» of «Чат» says: how many fired reminders carry every chosen tag, and the latest
// of them; null — no tile.
export function dueReminders(views, { tags = [], now = new Date() } = {}) {
  const fired = firedNotes(views, now).filter((view) => tags.every((tag) => view.tags.includes(tag)));
  return fired.length ? { count: fired.length, latest: fired[0] } : null;
}

export const NOTE_FILTERS = [
  { id: 'all', title: 'Все' },
  { id: 'free', title: 'Без связей' },
  { id: 'remind', title: 'С напоминанием' },
  { id: 'fired', title: 'Напомнить сейчас' },
  { id: 'comments', title: 'Комментарии' }, // written in a task or a chat
];

// The list «Заметки»: newest first; «С напоминанием» — the nearest time first; every chosen tag must be on the note.
export function filterNotes(views, { filter = 'all', tags = [], facet = null, query = '', keys, tasksById, now = new Date() } = {}) {
  const words = query.toLowerCase().replaceAll('ё', 'е').trim().split(/\s+/).filter(Boolean);
  const tagged = liveNotes(views).filter((view) => tags.every((tag) => view.tags.includes(tag)))
    .filter((view) => !facet || [].concat(noteLinks(view, { keys, tasksById })[facet.field] ?? []).includes(facet.id))
    .filter((view) => words.every((word) => String(view.text ?? '').toLowerCase().replaceAll('ё', 'е').includes(word)));
  const comment = (view) => isComment(view, { keys, tasksById });
  if (filter === 'comments') return tagged.filter(comment);
  if (filter === 'remind') return tagged.filter((view) => view.remind).sort((a, b) => Date.parse(a.remind.until) - Date.parse(b.remind.until));
  if (filter === 'fired') return firedNotes(tagged, now);
  // A task, a person or a firm chosen on the left shows its comments too: that is where they are looked for.
  const notes = facet ? tagged : tagged.filter((view) => !comment(view));
  if (filter === 'free') return notes.filter((view) => !isLinked(noteLinks(view, { keys, tasksById })));
  return notes;
}

// «Заметки N» in a chat or a task card: 'all' · 'only' · 'none'.
export const NOTE_MODES = [{ id: 'all', title: 'Всё' }, { id: 'only', title: 'Только заметки' }, { id: 'none', title: 'Без заметок' }];
export const showNotes = (views, mode) => (mode === 'only' ? views.filter(isNote) : mode === 'none' ? views.filter((view) => !isNote(view)) : views);
export const noteCount = (views) => views.filter((view) => isNote(view) && !view.deleted).length;

const sameSet = (a, b) => a.length === b.length && a.every((item) => b.includes(item));

// The draft of a note window: { text, tags, chat: { key, last } | null, tasks, people, counterparties, remind }.
export function draftOf(view, { keys, tasksById } = {}) {
  if (!view) return { text: '', tags: [], chat: null, tasks: [], people: [], counterparties: [], remind: null };
  const links = noteLinks(view, { keys, tasksById });
  return {
    text: view.text, tags: [...view.tags], chat: links.chat ? { key: links.chat, last: view.continues ?? view.event.reply_to ?? null } : null,
    tasks: [...links.tasks], people: [...links.people], counterparties: [...links.counterparties], remind: view.remind?.until ?? null,
  };
}

// The journal entries that turn `view` (null — a new note) into the draft, in the order they must be sent: the note
// first, then what points at it. Nothing changed — nothing. `before` — draftOf(view).
// `comment` — written in the task (true) or in a chat of it ('chat'), not linked to it: a repeat does not take it along.
export async function noteEntries(draft, view = null, before = draftOf(view), { comment = false } = {}) {
  const text = draft.text.trim();
  const entries = [];
  let id = view?.id;
  if (!view) {
    if (!text) throw new Error('Напишите текст заметки');
    const entry = await makeEntry({ kind: 'text', text, tags: draft.tags, continuation: draft.chat?.last ? { target: draft.chat.last, on: true } : undefined, writtenIn: comment === true ? 'task' : comment || 'note' });
    entries.push(entry);
    id = entry.event.id;
  } else {
    if (!text && view.event.kind === 'text') throw new Error('Текст не может быть пустым. Чтобы убрать заметку, удалите её');
    if (text !== before.text.trim() || !sameSet(draft.tags, before.tags)) entries.push(makeCorrection(id, 'edit', { text, tags: draft.tags }));
    if ((draft.chat?.key ?? null) !== (before.chat?.key ?? null)) {
      entries.push(draft.chat?.last ? makeCorrection(id, 'link', { target: draft.chat.last }) : makeCorrection(id, 'unlink'));
    }
  }
  if (!sameSet(draft.people, before.people) || !sameSet(draft.counterparties, before.counterparties)) {
    const people = draft.people.flatMap((main) => {
      const original = view?.sourcePeople?.filter((item) => item.main === main).map((item) => item.id);
      return original?.length ? original : [main];
    });
    entries.push(makeCorrection(id, 'refs', { people, counterparties: draft.counterparties }));
  }
  for (const task of draft.tasks.filter((item) => !before.tasks.includes(item))) entries.push(makeTaskChange(task, { op: 'update', add: [id], ...(comment ? {} : { keep: [id] }) }));
  for (const task of before.tasks.filter((item) => !draft.tasks.includes(item))) entries.push(makeTaskChange(task, { op: 'update', remove: [id] }));
  if (draft.remind !== before.remind) entries.push(draft.remind ? makeCorrection(id, 'remind', { until: draft.remind }) : makeCorrection(id, 'unremind'));
  return entries;
}
