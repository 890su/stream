// Exercise personal chat projection, channel choice and reversible marks against synthetic journal events.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateEvent, type JournalEvent } from '../src/contracts/validate.ts';
import { messageDirection } from '../src/tasks/messages.ts';
import { event } from './helpers.ts';
// @ts-expect-error Browser modules are buildless JavaScript.
import { messageActionOps } from '../web/actions.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { actionParts, personThreads } from '../web/personthreads.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { conversations } from '../web/conversations.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { project } from '../web/projection.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { createConvQuick, readMark } from '../web/convquick.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { makeCorrection } from '../web/shared.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { sidebarChats } from '../web/chatdirectory.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { routesFor, defaultRoute } from '../web/channelpicker.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { broadcastEntries } from '../web/outsend.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { chatTasks, unlinkPartyChange } from '../web/chatlinks.js';

const tg = (account: string, chat_id: string, n: number) => {
  const ts = new Date(Date.UTC(2026, 11, 12, 12, n)).toISOString();
  return event({ source: 'telegram', author: 'contact:tg:' + account + ':' + chat_id, ts,
    payload: { text: 'Тест', data: { telegram: { account, chat_id, chat_type: 'private', chat_title: 'Проба ' + n, message_id: n, sent_at: ts } } } });
};
const person = { id: 'a', name: 'Тест', points: ['tg:11', 'tg:22', 'tg:33', 'tel:+12025550129', 'mail:test@example.org'] };
const a = tg('by', '11', 1), b = tg('pl', '22', 2), c = tg('by', '33', 3);
const initial = [a, b, c, makeCorrection(c.id, 'answered').event];
const raw = (events: JournalEvent[]) => {
  for (const e of events) validateEvent(e);
  return conversations(project(events), [], { config: { queue: { since: '2026-11-10T00:00:00Z' } } });
};
const fold = (events = initial) => personThreads(raw(events), [person]);

test('one active tile sums unread across chats, keeps archived history out of the preview and resolves aliases', () => {
  const { list, byKey } = fold();
  assert.equal(list.length, 1);
  assert.equal(list[0].queue.unread, 2);
  assert.deepEqual(list[0].views.map((v: any) => v.id), [a.id, b.id]);
  assert.equal(sidebarChats(list, 'all', [], 'Проба 1').length, 1);
  assert.equal(sidebarChats(list, 'archive').length, 0);
  const thread = byKey.get('tg:11');
  assert.equal(thread.key, 'tg:11');
  assert.equal(thread.reply.key, 'pl|22');
  assert.deepEqual(thread.views.map((v: any) => v.id), [a.id, b.id, c.id]);
  const reads = actionParts(thread).map(readMark).map((id: string) => makeCorrection(id, 'read').event);
  const read = fold([...initial, ...reads]);
  assert.equal(read.list[0].queue.unread, 0);
  assert.equal(sidebarChats(read.list, 'read').length, 1);
});

test('archive and undo touch only active anchors and a new incoming message revives one tile', async () => {
  const events = [...initial];
  let undo!: () => Promise<void>;
  const quick = createConvQuick({ queue: async (entry: any) => { events.push(entry.event); },
    notify: (_: string, action: any) => { undo = action.run; } });
  assert.equal(await quick.archive(fold().byKey.get('tg:33')), true);
  assert.equal(events.length, initial.length + 2);
  assert.equal(sidebarChats(fold(events).list, 'all').length, 0);
  assert.equal(sidebarChats(fold(events).list, 'archive').length, 1);
  assert.equal(fold([...events, tg('pl', '22', 4)]).list[0].queue.unread, 1);
  await undo();
  assert.equal(sidebarChats(fold(events).list, 'all').length, 1);
  assert.equal(fold(events).list[0].views.length, 2);
});

test('shared, group and split keys remain separate and removing the link restores raw rows', () => {
  const chats = raw(initial);
  const extra = [{ ...chats[0], key: 'split:1' }, { ...chats[1], key: 'tg:88', group: true }];
  const people = [{ ...person, points: [...person.points, 'tg:88'] }, { id: 'b', points: ['tg:22'] }];
  assert.equal(personThreads([...chats, ...extra], people).list.length, 4);
  assert.equal(personThreads(chats, []).list.length, 3);
});

test('phone and mailbox options are explicit, ambiguous addresses and unrelated recipients are excluded', () => {
  const thread = fold().byKey.get('tg:11');
  const boxes = [{ key: 'email_a' }, { key: 'email_b' }];
  const known = [{ account: 'pl', key: 'pl|11', chat_id: '11' }, { account: 'by', key: 'by|99', chat_id: '99' }];
  const routes = routesFor(thread, [person], known, boxes);
  const keys = routes.map((r: any) => r.key);
  assert.equal(keys.length, new Set(keys).size);
  for (const key of ['pl|11', 'by|11', 'email_a|test@example.org', 'email_b|test@example.org', 'sms|+12025550129',
    'whatsapp_pl|+12025550129', 'viber|+12025550129']) assert.ok(keys.includes(key), key);
  assert.ok(!keys.includes('by|99'));
  assert.equal(defaultRoute(thread, routes, 'by|99').key, 'pl|22');
  assert.equal(defaultRoute(thread, routes, 'by|11').key, 'by|11');
  const shared = routesFor(thread, [person, { id: 'b', points: person.points.slice(3) }], [], boxes);
  assert.equal(shared.length, 3);
});

test('a quote follows only the matching Telegram account and chat even for one recipient', async () => {
  for (const account of ['by', 'pl']) {
    const chat = { account, chat_id: '11', key: account + '|11', title: 'Проба' };
    const [entry] = await broadcastEntries([chat], { text: 'Пример', tags: [], config: {}, replyView: { event: a, id: a.id } });
    validateEvent(entry.event);
    const out = entry.event.payload.data.outbound;
    assert.equal(out.connector, 'telegram_' + account);
    assert.equal(out.reply_to_message_id, account === 'by' ? 1 : undefined);
    assert.equal(entry.event.reply_to, account === 'by' ? a.id : undefined);
  }
});

test('task roles and unlink cover every raw chat of the same person', () => {
  const thread = fold().byKey.get('tg:11');
  const task = { id: 't', status: 'todo', messages: [a.id, c.id], roles: { members: ['tg:11', 'tg:22', 'tg:44'] } };
  assert.deepEqual(chatTasks(thread, [task]), [task]);
  assert.deepEqual(unlinkPartyChange(task, thread), { op: 'update', roles: { members: ['tg:44'] }, remove: [a.id, c.id] });
});

test('chat messages offer reply and multiple selection in the shared menu', () => {
  const ops = messageActionOps({ event: a }, { chat: true });
  assert.equal(ops.filter((op: string) => op === 'reply').length, 1);
  assert.ok(ops.includes('select'));
  assert.ok(!messageActionOps({ event: a }).includes('select'));
});

test('a sent letter is outgoing correspondence', () => {
  assert.equal(messageDirection(event({ payload: { data: { email: {} } } })), 'outgoing');
});
