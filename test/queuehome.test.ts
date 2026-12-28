import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversations } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { filterConversations, filterCounts, convFilterId } from '../web/convfilter.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { readMark, readMarks } from '../web/convquick.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { tileFacts } from '../web/convlist.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { project } from '../web/projection.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks, tasksByMessage } from '../web/taskfold.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { aiQuestionsByMessage } from '../web/questions.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { proposalsByMessage } from '../web/proposals.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { waitingCount } from '../web/queue.js';

// The queue screen: section heads, unread on a tile, the read mark target. Names and texts are made up.
const now = new Date('2026-11-18T12:00:00');
let n = 0;
const tg = (chat: string, ts: string, text: string) => ({
  id: `h${++n}`, schema_version: 1, source: 'telegram', author: `contact:tg:by:${chat}`, ts, kind: 'text',
  payload: { text, data: { telegram: { account: 'by', chat_id: chat, chat_type: 'private', chat_title: `Чат ${chat}`, from_name: 'Анна' } } },
});
const mine = (chat: string, ts: string, text: string) => ({
  id: `h${++n}`, schema_version: 1, source: 'app', author: 'me', ts, kind: 'text',
  payload: { text, data: { outbound: { connector: 'telegram_by', chat_id: chat, chat_title: `Чат ${chat}` } } },
});
const run = (events: any[]) => {
  const tasks = foldTasks(events, { filedTemplates: [] });
  const byMessage = tasksByMessage(tasks);
  const views = project(events).map((view: any) => ({ ...view, taskIds: byMessage.get(view.id) ?? [] }));
  return conversations(views, tasks, { now, config: { queue: { since: '2026-11-10T00:00:00' } }, questions: aiQuestionsByMessage(events), proposals: proposalsByMessage(events) });
};

test('a tile says how many are unread, none when 0; a read tile does not say «ждёт»', () => {
  const [fresh] = run([tg('1', '2026-11-18T09:00:00', 'a'), tg('1', '2026-11-18T09:05:00', 'b')]);
  assert.equal(tileFacts(fresh, { now }).count, 2);
  const [answered] = run([tg('2', '2026-11-18T09:00:00', 'a'), mine('2', '2026-11-18T09:10:00', 'ok')]);
  const facts = tileFacts(answered, { now });
  assert.deepEqual([answered.queue.section, facts.count], ['read', 0]);
  assert.equal(facts.state, ''); // no «прочитана …» (owner, 2026-12-01)
  assert.equal(facts.section, 'read');
});

test('readMark: the latest incoming message, only with unread', () => {
  const second = tg('1', '2026-11-18T09:05:00', 'b');
  const [fresh] = run([tg('1', '2026-11-18T09:00:00', 'a'), second]);
  assert.equal(readMark(fresh), second.id);
  const [answered] = run([tg('2', '2026-11-18T09:00:00', 'a'), mine('2', '2026-11-18T09:10:00', 'ok')]);
  assert.equal(readMark(answered), null);
});

test('read marks: the newest shown incoming message of each chat, not whether the task queue considers it pending', () => {
  const first = tg('1', '2026-11-18T09:00:00', 'a');
  const second = tg('1', '2026-11-18T09:05:00', 'b');
  const [thread] = run([first, second, mine('1', '2026-11-18T09:10:00', 'ok')]);
  assert.equal(thread.queue.unread, 0);
  assert.deepEqual(readMarks(thread, thread.views.filter((view: any) => view.id !== second.id), '2026-11-10'), [first.id]);
  assert.deepEqual(readMarks(thread, thread.views, '2026-11-18T09:04:00'), [second.id]);
  assert.deepEqual(readMarks(thread, [], '2026-11-10'), []);
});

const mark = (target: string, ts: string) => ({
  id: `h${++n}`, schema_version: 1, source: 'app', author: 'me', ts, kind: 'correction', payload: { ref: { type: 'event', id: target }, data: { op: 'answered' } },
});

// Names and texts are made up. Chats: 1 new (08:00), 2 new (08:30), 3 read (answered 07:10), 4 archived (06:00), 5 a task (read).
function sample() {
  const archived = tg('4', '2026-11-18T06:00:00', 'd');
  const withTask = tg('5', '2026-11-18T05:00:00', 'e');
  return run([
    tg('1', '2026-11-18T08:00:00', 'a'), tg('2', '2026-11-18T08:30:00', 'b'),
    tg('3', '2026-11-18T07:00:00', 'c'), mine('3', '2026-11-18T07:10:00', 'ok'),
    archived, mark(archived.id, '2026-11-18T06:30:00'),
    withTask, mine('5', '2026-11-18T05:10:00', 'беру'),
    { id: 't5', schema_version: 1, source: 'app', author: 'me', ts: '2026-11-18T05:20:00', kind: 'task_change', payload: { ref: { type: 'task', id: 't5' }, data: { task: { op: 'create', title: 'Дело', status: 'todo', add: [withTask.id] } } } },
  ]);
}
const keys = (list: any[], id: string) => filterConversations(list, id).map((item: any) => item.key);

test('the groups hold what they say and the newest message is on top; the counts match', () => {
  const list = sample();
  // Without the archived 4; chat 5 with my task stays read — only 🗄 archives (owner, 2026-12-15).
  assert.deepEqual(keys(list, 'all'), ['tg:2', 'tg:1', 'tg:3', 'tg:5']);
  assert.deepEqual(keys(list, 'new'), ['tg:2', 'tg:1']);
  assert.deepEqual(keys(list, 'read'), ['tg:3', 'tg:5']);
  assert.deepEqual(keys(list, 'tasks'), ['tg:5']);
  assert.deepEqual(keys(list, 'archive'), ['tg:4']);
  assert.deepEqual(filterCounts(list), { all: 4, new: 2, decide: 0, tasks: 1, read: 2, archive: 1 });
  assert.equal(waitingCount(list), 2);
  assert.equal(convFilterId('nonsense'), 'all');
});

test('«Все»: reading or answering changes the style, never the order', () => {
  const before = keys(sample(), 'all');
  // Chat 2 read (my reply) and chat 1 untouched: the same order by the newest message, chat 2 now «read».
  const reply = mine('2', '2026-11-18T08:40:00', 'ок');
  const list = run([
    tg('1', '2026-11-18T08:00:00', 'a'), tg('2', '2026-11-18T08:30:00', 'b'), reply,
    tg('3', '2026-11-18T07:00:00', 'c'), mine('3', '2026-11-18T07:10:00', 'ok'),
  ]);
  assert.deepEqual(keys(list, 'all'), ['tg:2', 'tg:1', 'tg:3']);
  assert.equal(filterConversations(list, 'all')[0].queue.section, 'read');
  assert.deepEqual(before.slice(0, 3), ['tg:2', 'tg:1', 'tg:3']);
});

test('«Все» is everything but «Архив»; my notes are not a conversation there (§2.13)', () => {
  const note = { id: `n${++n}`, schema_version: 1, source: 'app', author: 'me', ts: '2026-11-18T04:00:00', kind: 'message', payload: { type: 'text', text: 'заметка' } };
  const gone = tg('7', '2026-11-18T08:00:00', 'g');
  const list = run([note, tg('6', '2026-11-18T09:00:00', 'f'), gone, mark(gone.id, '2026-11-18T08:10:00')]);
  assert.deepEqual(keys(list, 'all'), ['tg:6']);
  assert.deepEqual(keys(list, 'archive'), ['tg:7']);
});
