// Tests message-menu commands, forwarding recipients and source/task linkage on fictional contacts and messages.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { validateEvent } from '../src/contracts/validate.ts';
import { hasForwardOrigin } from '../src/tasks/messages.ts';
import { event } from './helpers.ts';
// @ts-ignore Browser modules run directly without a build step.
import { forwardingTasks, neighboringChats, forwardingContacts, forwardingProblem, forwardMessage, forwardGroups, forwardBatch } from '../web/forward.js';
// @ts-ignore Browser module.
import { messageActionOps } from '../web/actions.js';

const message = (id = '501', account = 'by', text = 'Проверить размеры') => {
  const source = event({ source: 'telegram', author: `contact:tg:${account}:${id}`, ts: '2026-12-04T10:00:00.000Z',
    payload: { text, data: { telegram: { account, chat_id: id, chat_type: 'private', chat_title: `Test Person ${id}`, message_id: 1, sent_at: '2026-12-04T10:00:00.000Z' } } } });
  return { id: source.id, event: source, text, tags: [], deleted: false, richText: null };
};
const task = (messages: string[], extra = {}) => ({ id: randomUUID(), title: 'Проверка', status: 'todo', messages,
  roles: { author: 'me', responsible: 'me', executors: ['me'] }, updatedAt: '2026-12-04T10:00:00.000Z', ...extra });
const conversation = (key: string, views: any[], tasks: any[] = []) => ({ key, title: 'Test Conversation', views, tasks });
const source = message();
const peer = message('502');
const chat = { key: 'by|502', account: 'by', chat_id: '502', title: 'Test Recipient', group: false };
const config = { telegram: { accounts: { by: { connector: 'telegram_by' } } } };

test('other routes of this person and the counterparty precede neighbors and keep mail senders separate', () => {
  const people = [{ id: 'a', name: 'Пример', points: ['tg:501', 'tel:+12025550129'], roles: [{ counterparty: 'c' }] },
    { id: 'b', name: 'Участник', points: ['tg:502'], roles: [{ counterparty: 'c' }] }];
  const ctx = { people, conversations: [conversation('tg:501', [source, message('501', 'pl')]), conversation('tg:502', [peer])],
    counterparties: [{ id: 'c', title: 'Фирма', emails: ['office@example.org'] }], boxes: [{ key: 'email_a' }, { key: 'email_b' }] };
  const groups = forwardGroups([source], null, ctx);
  assert.equal(groups.length, 2);
  const keys = (row: any) => row.chats.map((c: any) => c.key);
  assert.ok(keys(groups[0]).includes('pl|501'));
  assert.ok(keys(groups[0]).includes('sms|+12025550129'));
  assert.ok(!keys(groups[0]).includes('by|501'));
  assert.deepEqual(keys(groups[1]), ['email_a|office@example.org', 'email_b|office@example.org', 'by|502']);
  assert.equal(forwardGroups([source, peer], null, ctx).length, 0);
});

test('a partially queued selection resumes at the first unsaved message without duplicates', async () => {
  const sent = new Set();
  const calls: string[] = [];
  const send = async (item: any) => { calls.push(item.id); return calls.length !== 2; };
  assert.equal(await forwardBatch([source, peer], sent, send), false);
  assert.equal(await forwardBatch([source, peer], sent, send), true);
  assert.deepEqual(calls, [source.id, peer.id, peer.id]);
});

test('message actions replace Continue with Forward and remove split/link/archive without changing bulk commands', () => {
  const ops = messageActionOps(source, { hasNext: true });
  for (const removed of ['continue', 'split', 'link', 'archive']) assert.ok(!ops.includes(removed));
  for (const kept of ['reply', 'forward', 'quick-task', 'copy', 'unlink-next', 'delete']) assert.ok(ops.includes(kept));
  assert.ok(!ops.includes('edit'), 'another person’s text stays immutable');
  assert.ok(!messageActionOps({ ...source, event: { ...source.event, kind: 'system' } }).includes('forward'));
});

test('direct task membership wins over a conversation default, and several tasks remain explicit choices', () => {
  const direct = task([source.id]); const another = task([source.id]); const fallback = task([peer.id]);
  const conversations = [conversation('tg:501', [source], [fallback])];
  assert.deepEqual(forwardingTasks(source, [fallback, direct, another], conversations, another.id).map((item: any) => item.id), [another.id, direct.id]);
  assert.deepEqual(forwardingTasks(source, [fallback], conversations).map((item: any) => item.id), [fallback.id]);
  assert.deepEqual(forwardingTasks(source, [], []), []);
});

test('neighbors include task-linked conversations and participants, keep channel accounts distinct and omit the source', () => {
  const alternate = message('502', 'pl'); const roleOnly = message('503'); const unrelated = message('504');
  const selected = task([source.id, peer.id], { roles: { members: ['tg:503'] } });
  const conversations = [conversation('tg:501', [source]), conversation('tg:502', [peer, alternate]), conversation('tg:503', [roleOnly]), conversation('tg:504', [unrelated])];
  assert.deepEqual(neighboringChats(source, selected, conversations).map((item: any) => item.key).sort(), ['by|502', 'by|503', 'pl|502']);
  assert.deepEqual(neighboringChats(source, null, conversations), []);
});

test('contact search uses directory fields and offers each available channel, including a first message by phone', () => {
  const people = [{ id: randomUUID(), name: 'Test Specialist', phones: ['+48111000222'], emails: ['test@example.org'], telegram: ['502'], addresses: ['Example Street'],
    points: ['tel:+48111000222', 'tg:502'], roles: [], status: 'active', createdAt: '2026-12-01T10:00:00Z' },
  { id: randomUUID(), name: 'Test Without Channel', phones: [], emails: [], telegram: [], addresses: [], points: [], roles: [], status: 'active', createdAt: '' }];
  const context = { people, conversations: [conversation('tg:502', [peer, message('502', 'pl')])] };
  const result = forwardingContacts('example.org', context, 'by|501');
  assert.equal(result.length, 1);
  for (const key of ['by|502', 'pl|502', 'sms|+48111000222']) assert.ok(result[0].chats.some((item: any) => item.key === key));
  assert.equal(forwardingContacts('without', context)[0].chats.length, 0);
  assert.deepEqual(forwardingContacts('missing', context), []);
});

test('a forward retains edited text and rich content, references its source and adds the copy to the chosen task', async () => {
  const view = { ...source, text: 'Исправленный текст', richText: { version: 1, blocks: [{ type: 'paragraph', runs: [{ text: 'Исправленный текст', marks: ['bold'] }] }] } };
  const before = JSON.stringify(view); const queued: any[] = []; const taskId = randomUUID();
  assert.equal(await forwardMessage(view, chat, { taskId, config, recipients: { isOpen: () => true }, notify() {}, queue: async (entry: any) => { validateEvent(entry.event); queued.push(entry.event); } }), true);
  assert.equal(queued.length, 2); assert.equal(queued[0].payload.text, view.text); assert.equal(queued[0].payload.ref.id, view.id);
  assert.equal(queued[0].payload.data.outbound.connector, 'telegram_by'); assert.equal(queued[0].payload.data.outbound.chat_id, '502');
  assert.deepEqual(queued[0].payload.data.rich_text, view.richText); assert.equal(queued[0].reply_to, undefined); assert.equal(queued[0].payload.data.continuation, undefined);
  assert.equal(hasForwardOrigin(queued[0]), true, 'the existing AI forwarding rule sees Stream copies too');
  assert.equal(hasForwardOrigin(source.event), false);
  assert.equal(queued[1].payload.ref.id, taskId); assert.deepEqual(queued[1].payload.data.task.add, [view.id, queued[0].id]);
  assert.equal(JSON.stringify(view), before);
});

test('media is never silently stripped; unavailable channels and a queue failure keep forwarding unconfirmed', async () => {
  const media = { ...source, event: { ...source.event, payload: { ...source.event.payload, media: [{ media_id: 'a', mime: 'image/png' }] } } };
  assert.match(forwardingProblem(media), /вложений/);
  let writes = 0; const deps = { config, recipients: { isOpen: () => false }, notify() {}, queue: async () => { writes++; } };
  assert.equal(await forwardMessage(media, chat, deps), false); assert.equal(writes, 0);
  assert.equal(await forwardMessage(source, chat, deps), false); assert.equal(writes, 0);
  assert.equal(await forwardMessage(source, chat, { ...deps, recipients: { isOpen: () => true }, queue: async () => { throw new Error('test disk failure'); } }), false);
});

test('a failed task-link write after a queued forward reports the partial result without inviting a duplicate send', async () => {
  let writes = 0; const notices: string[] = [];
  const done = await forwardMessage(source, chat, { taskId: randomUUID(), config, recipients: { isOpen: () => true }, notify: (text: string) => notices.push(text),
    queue: async () => { if (++writes === 2) throw new Error('test disk failure'); } });
  assert.equal(done, true); assert.equal(writes, 2); assert.ok(notices.some((text) => text.includes('уже в очереди')));
});
