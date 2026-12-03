import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCorrectionShape } from '../src/contracts/correction.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversationKeys, conversations, isArchived } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { filterConversations, filterCounts } from '../web/convfilter.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { draftOf, filterNotes, firedNotes, isNote, noteCount, noteEntries, noteLinks, reminderOf, showNotes } from '../web/notes.js';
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
