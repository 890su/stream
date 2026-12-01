import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversations } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { sectionHeads } from '../web/queuehome.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { readMark } from '../web/convquick.js';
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
import { queueList, waitingCount } from '../web/queue.js';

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

test('section heads: counts on the first two, none on «Прочитанные» and none for an empty section; the count of waiting excludes read', () => {
  const list = run([
    tg('1', '2026-11-18T08:00:00', 'a'), tg('2', '2026-11-18T08:30:00', 'b'),
    tg('3', '2026-11-18T07:00:00', 'c'), mine('3', '2026-11-18T07:10:00', 'ok'),
  ]);
  const heads = sectionHeads(queueList(list));
  assert.deepEqual(heads.map((head: any) => [head.title, head.items.length]), [['Новые · 2', 2], ['Прочитанные', 1]]);
  assert.equal(waitingCount(list), 2);
  assert.deepEqual(sectionHeads(queueList(run([tg('3', '2026-11-18T07:00:00', 'c'), mine('3', '2026-11-18T07:10:00', 'ok')]))).map((head: any) => head.section), ['read']);
  assert.deepEqual(sectionHeads([]), []);
});
