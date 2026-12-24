import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCorrectionShape } from '../src/contracts/correction.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversationKeys, conversations, isArchived } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { filterConversations, filterCounts } from '../web/convfilter.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { draftOf, dueReminders, filterNotes, firedNotes, isNote, linkItems, noteCount, noteEntries, noteLinks, reminderOf, showNotes } from '../web/notes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { createNoteActions } from '../web/notesview.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { bursts, chains, project } from '../web/projection.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { tileFacts } from '../web/convlist.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { makeCorrection } from '../web/shared.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks, tasksByMessage } from '../web/taskfold.js';

// Notes (CONCEPT.md §2.13). Names and texts are made up.
const now = new Date('2026-12-03T12:00:00');
const config = { queue: { since: '2026-11-10T00:00:00' } };
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const tg = (ts: string, text: string) => ({
  id: id(), schema_version: 1, source: 'telegram', author: 'contact:tg:by:7', ts, kind: 'text',
  payload: { text, data: { telegram: { account: 'by', chat_id: '7', chat_type: 'private', chat_title: 'Анна', from_name: 'Анна' } } },
});
const note = (ts: string, text: string, extra: any = {}) => ({
  id: id(), schema_version: 1, source: 'app', author: 'me', ts, kind: 'text', ...extra, payload: { text, ...(extra.payload ?? {}) },
});
const onChat = (ts: string, text: string, target: string) => note(ts, text, { payload: { data: { continuation: { target, on: true } } } });
const correction = (target: string, op: string, ts: string, extra: any = {}) => ({ ...makeCorrection(target, op, { id: id(), ts, ...extra }).event });
const fold = (events: any[]) => {
  const tasks = foldTasks(events, { filedTemplates: [] });
  const byMessage = tasksByMessage(tasks);
  const views = project(events).map((view: any) => ({ ...view, taskIds: byMessage.get(view.id) ?? [] }));
  const tasksById = new Map(tasks.map((task: any) => [task.id, task]));
  const keys = conversationKeys(views, { tasksById });
  const list = conversations(views, tasks, { now, config, keys });
  return { tasks, views, tasksById, keys, list, view: (event: any) => views.find((item: any) => item.id === event.id) };
};

test('my record with no addressee is a note and not a conversation of «Чат»', () => {
  const free = note('2026-12-03T10:00:00', 'купить кабель');
  const state = fold([free]);
  assert.equal(isNote(state.view(free)), true);
  assert.equal(state.list.find((item: any) => item.key === 'me').queue.waiting, false);
  assert.deepEqual(filterConversations(state.list, 'all'), []);
  assert.equal(filterCounts(state.list).all, 0);
  assert.deepEqual(filterConversations(state.list, 'archive'), []);
});

test('a note in a chat is its comment: shown there, apart from the bubble, not my reply and not out of the archive', () => {
  const incoming = tg('2026-12-03T09:00:00', 'когда приедете?');
  const comment = onChat('2026-12-03T09:05:00', 'взять лестницу', incoming.id);
  const state = fold([incoming, comment]);
  const chat = state.list.find((item: any) => item.key === 'tg:7');
  assert.equal(state.keys.get(comment.id), 'tg:7');
  assert.equal(chat.queue.section, 'new');
  assert.deepEqual([tileFacts(chat, { now }).snippet, tileFacts(chat, { now }).mine], ['Заметка: взять лестницу', false]);
  assert.equal(tileFacts(chat, { now }).channel, 'TG BY'); // the chat's channel, not the note's
  assert.equal(chains(chat.views, isNote).size, 0); // a comment is not a topic with the message
  assert.equal(bursts(chat.views, isNote).length, 2);
  assert.equal(noteCount(chat.views), 1);
  assert.deepEqual(showNotes(chat.views, 'only').map((view: any) => view.id), [comment.id]);
  assert.deepEqual(showNotes(chat.views, 'none').map((view: any) => view.id), [incoming.id]);
  const archived = fold([incoming, correction(incoming.id, 'answered', '2026-12-03T09:02:00'), comment]);
  const after = archived.list.find((item: any) => item.key === 'tg:7');
  assert.equal(after.queue.waiting, false);
  assert.equal(isArchived(after), true);
});

test('links: people and counterparties by refs, the chat by link and unlink, tasks by their messages', () => {
  const incoming = tg('2026-12-03T09:00:00', 'a');
  const item = note('2026-12-03T09:10:00', 'b', { reply_to: incoming.id });
  const task = { id: id(), schema_version: 1, source: 'app', author: 'me', ts: '2026-12-03T09:11:00', kind: 'task_change',
    payload: { ref: { type: 'task', id: 'task-1' }, data: { task: { op: 'create', title: 'Смета', status: 'todo', add: [item.id] } } } };
  const events = [incoming, item, task, correction(item.id, 'refs', '2026-12-03T09:12:00', { people: ['p1'], counterparties: [] }),
    correction(item.id, 'refs', '2026-12-03T09:13:00', { people: ['p1'], counterparties: ['c1'] })];
  const state = fold(events);
  const links = noteLinks(state.view(item), state);
  assert.deepEqual([links.chat, links.people, links.counterparties], ['tg:7', ['p1'], ['c1']]);
  const out = fold([...events, correction(item.id, 'unlink', '2026-12-03T09:14:00')]);
  assert.equal(noteLinks(out.view(item), out).chat, null);
});

test('a note’s links by name: the chat, the people and counterparties that still exist, the tasks', () => {
  const incoming = tg('2026-12-03T09:00:00', 'a');
  const item = onChat('2026-12-03T09:10:00', 'b', incoming.id);
  const state = fold([incoming, item, correction(item.id, 'refs', '2026-12-03T09:12:00', { people: ['p1', 'gone'], counterparties: ['c1'] })]);
  const links = linkItems(state.view(item), { ...state, conversations: state.list,
    people: [{ id: 'p1', name: 'Борис' }], counterparties: [{ id: 'c1', title: 'Фирма' }] });
  assert.deepEqual(links.map((link: any) => [link.kind, link.title]), [['chat', 'Анна'], ['person', 'Борис'], ['counterparty', 'Фирма']]);
});

test('«Готово» and «Отложить» on the list: a mark in the journal, with the way back', async () => {
  const queued: any[] = [];
  const notices: any[] = [];
  const opened: string[] = [];
  const actions = createNoteActions({ queue: async (entry: any) => { queued.push(entry.event); }, notify: (...args: any[]) => notices.push(args),
    goTo: (key: string) => opened.push(key), details: () => ({ openTask: (id: string) => opened.push(`task ${id}`), openPerson: (id: string) => opened.push(`person ${id}`), openCounterparty: (id: string) => opened.push(`firm ${id}`) }) });
  const view = { id: id(), remind: { until: '2026-12-03T11:00:00.000Z' } };
  await actions.remind(view, null);
  await notices[0][1].run();
  assert.deepEqual(queued.map((event) => [event.payload.data.op, event.payload.data.until]), [['unremind', undefined], ['remind', view.remind.until]]);
  for (const event of queued) checkCorrectionShape(event);
  for (const kind of ['chat', 'task', 'person', 'counterparty']) actions.open(kind, 'x');
  assert.deepEqual(opened, ['x', 'task x', 'person x', 'firm x']);
});

test('reminders: fired notes stand apart, «unremind» clears one', () => {
  const soon = note('2026-12-01T09:00:00', 'позвонить');
  const later = note('2026-12-01T09:01:00', 'потом');
  const events = [soon, later, correction(soon.id, 'remind', '2026-12-01T09:02:00', { until: '2026-12-03T11:00:00' }),
    correction(later.id, 'remind', '2026-12-01T09:03:00', { until: '2026-12-09T11:00:00' })];
  const state = fold(events);
  assert.deepEqual([reminderOf(state.view(soon), now), reminderOf(state.view(later), now)], ['fired', 'later']);
  assert.deepEqual(firedNotes(state.views, now).map((view: any) => view.id), [soon.id]);
  assert.deepEqual(filterNotes(state.views, { filter: 'remind', now }).map((view: any) => view.id), [soon.id, later.id]);
  assert.deepEqual(filterNotes(state.views, { now }).map((view: any) => view.id), [later.id, soon.id]);
  const done = fold([...events, correction(soon.id, 'unremind', '2026-12-03T11:30:00')]);
  assert.deepEqual(firedNotes(done.views, now), []);
});

test('«Без связей» and the tag filter', () => {
  const incoming = tg('2026-12-03T09:00:00', 'a');
  const linked = onChat('2026-12-03T09:05:00', 'b', incoming.id);
  const free = note('2026-12-03T09:06:00', 'c', { payload: { tags: ['идея'] } });
  const state = fold([incoming, linked, free]);
  assert.deepEqual(filterNotes(state.views, { filter: 'free', keys: state.keys, tasksById: state.tasksById }).map((view: any) => view.id), [free.id]);
  assert.deepEqual(filterNotes(state.views, { tags: ['идея'] }).map((view: any) => view.id), [free.id]);
});

test('«Заметки» shows notes, «Комментарии» what was written in a task or a chat', async () => {
  const incoming = tg('2026-12-03T09:00:00', 'a');
  const inChat = onChat('2026-12-03T09:05:00', 'в чате', incoming.id);
  const own = note('2026-12-03T09:06:00', 'своя');
  const inTask = note('2026-12-03T09:07:00', 'в задаче', { payload: { text: 'в задаче', data: { written_in: 'task' } } });
  const linkedNote = note('2026-12-03T09:08:00', 'своя со связью', { payload: { text: 'своя со связью', data: { written_in: 'note', continuation: { target: incoming.id, on: true } } } });
  const state = fold([incoming, inChat, own, inTask, linkedNote]);
  const ids = (filter?: string) => filterNotes(state.views, { filter, keys: state.keys, tasksById: state.tasksById }).map((view: any) => view.id);
  assert.deepEqual(ids(), [linkedNote.id, own.id], 'an older note continuing a chat is a comment; a marked note stays a note');
  assert.deepEqual(ids('comments'), [inTask.id, inChat.id]);
  const written = await noteEntries({ text: 'x', tags: [], chat: null, tasks: ['t1'], people: [], counterparties: [], remind: null }, null, undefined, { comment: true });
  assert.equal(written[0].event.payload.data.written_in, 'task');
});

test('noteEntries: a new note first, then what points at it; an unchanged note writes nothing', async () => {
  const entries = await noteEntries({ text: ' взять ключи ', tags: ['дом'], chat: { key: 'tg:7', last: 'm1' }, tasks: ['t1'], people: ['p1'], counterparties: [], remind: '2026-12-04T09:00:00.000Z' });
  assert.deepEqual(entries.map((entry: any) => entry.event.kind === 'correction' ? entry.event.payload.data.op : entry.event.kind), ['text', 'refs', 'task_change', 'remind']);
  assert.equal(entries[0].event.payload.text, 'взять ключи');
  assert.deepEqual(entries[0].event.payload.data.continuation, { target: 'm1', on: true });
  for (const entry of entries) checkCorrectionShape(entry.event);
  const saved = fold([entries[0].event, entries[1].event, entries[3].event]);
  const view = saved.view(entries[0].event);
  assert.deepEqual(await noteEntries(draftOf(view), view), []);
  const edited = await noteEntries({ ...draftOf(view), text: 'взять все ключи', people: [], remind: null }, view);
  assert.deepEqual(edited.map((entry: any) => entry.event.payload.data.op), ['edit', 'refs', 'unremind']);
  await assert.rejects(noteEntries({ ...draftOf(null), text: '  ' }));
});

test('the server refuses broken note corrections', () => {
  const target = '00000000-0000-4000-8000-000000000001';
  assert.throws(() => checkCorrectionShape(correction(target, 'refs', '2026-12-03T09:00:00') as any));
  assert.throws(() => checkCorrectionShape(correction(target, 'remind', '2026-12-03T09:00:00') as any));
  checkCorrectionShape(correction(target, 'unremind', '2026-12-03T09:00:00') as any);
});

test('fired reminders make one tile of «Чат», counted in «Все» and «Непрочитанные»', () => {
  const first = note('2026-12-01T09:00:00', 'позвонить', { payload: { tags: ['#дом'] } });
  const second = note('2026-12-01T09:01:00', 'оплатить');
  const state = fold([first, second, correction(first.id, 'remind', '2026-12-01T09:02:00', { until: '2026-12-02T10:00:00' }),
    correction(second.id, 'remind', '2026-12-01T09:03:00', { until: '2026-12-03T11:00:00' })]);
  const due = dueReminders(state.views, { now });
  assert.deepEqual([due.count, due.latest.id], [2, second.id]);
  assert.equal(dueReminders(state.views, { tags: ['#дом'], now }).count, 1);
  assert.equal(dueReminders(state.views, { now: new Date('2026-12-01T12:00:00') }), null);
  const counts = filterCounts(state.list, { reminders: true });
  assert.deepEqual([counts.all, counts.new, counts.decide, counts.archive], [1, 1, 0, 0]);
});
