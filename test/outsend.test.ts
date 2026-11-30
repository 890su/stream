import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-ignore: browser module without types
import { broadcastEntries } from '../web/outsend.js';

const config = { telegram: { accounts: { by: { connector: 'telegram_by' } } } };
const anna = { key: 'by:11', account: 'by', chat_id: '11', title: 'Анна' };
const boris = { key: 'by:22', account: 'by', chat_id: '22', title: 'Борис' };
const sms = { key: 'sms:+48123456789', account: 'sms', chat_id: '+48123456789', title: 'Вера' };
const base = { text: 'Привет', tags: [], tagging: undefined, continuation: undefined, config };
const outboundOf = (entry: any) => entry.event.payload.data.outbound;

test('two chats: two entries, one broadcast id, each its own chat', async () => {
  const entries = await broadcastEntries([anna, sms], base);
  assert.equal(entries.length, 2);
  const [first, second] = entries.map(outboundOf);
  assert.equal(first.connector, 'telegram_by');
  assert.equal(first.chat_id, '11');
  assert.equal(second.connector, 'sms');
  assert.equal(second.chat_id, '+48123456789');
  assert.match(first.broadcast, /^[0-9a-f-]{36}$/);
  assert.equal(first.broadcast, second.broadcast);
  assert.notEqual(entries[0].event.id, entries[1].event.id);
});

test('one chat: no broadcast id', async () => {
  const [entry] = await broadcastEntries([anna], base);
  assert.equal('broadcast' in outboundOf(entry), false);
});

test('a quoted message goes only to its own chat', async () => {
  const view = { id: 'v1', event: { payload: { data: { telegram: { chat_id: '22', message_id: 77 } } } } };
  const entries = await broadcastEntries([anna, boris], { ...base, replyView: view });
  assert.equal(outboundOf(entries[0]).reply_to_message_id, undefined);
  assert.equal(outboundOf(entries[1]).reply_to_message_id, 77);
});

// @ts-ignore: browser module without types
import { skipNotice, sendToChats } from '../web/outsend.js';
// @ts-ignore: browser module without types
import { createLinkState } from '../web/linkstate.js';

test('skipNotice: two skipped and one sent make one notice without an action', () => {
  const skipped = [{ title: 'Анна', short: 'окно 24 часа закрыто', full: 'x', action: { label: 'Открыть' } }, { title: 'Пётр', short: 'нет номера', full: 'y' }];
  assert.deepEqual(skipNotice(skipped, 1, 3), ['Не отправлено: Анна (окно 24 часа закрыто), Пётр (нет номера); отправлено 1']);
  assert.equal(skipNotice([], 2, 2), null);
});

test('skipNotice: one skipped Telegram chat among several keeps «Открыть»; a single recipient keeps its own text', () => {
  const action = { label: 'Открыть', run() {} };
  const one = [{ title: 'Анна', short: 'окно 24 часа закрыто', full: '«Анна»: окно', action }];
  assert.deepEqual(skipNotice(one, 2, 3), ['Не отправлено: Анна (окно 24 часа закрыто); отправлено 2', action]);
  assert.deepEqual(skipNotice(one, 0, 1), ['«Анна»: окно', action]);
});

test('sendToChats: one notice for the skipped, the rest queued', async () => {
  const recipients = { isOpen: (chat: any) => chat.key !== 'by:11' };
  const notices: any[] = [];
  const queued: any[] = [];
  const entries = await sendToChats([anna, boris, sms], { text: 'Привет', files: 0, tags: [], config, recipients,
    notify: (...args: any[]) => notices.push(args), queue: async (entry: any) => { queued.push(entry); } });
  assert.equal(entries.length, 2);
  assert.equal(queued.length, 2);
  assert.equal(notices.length, 1);
  assert.match(notices[0][0], /^Не отправлено: Анна \(окно 24 часа закрыто\); отправлено 2$/);
});

test('link.sent puts every entry of a broadcast into the linked task', async () => {
  const queued: any[] = [];
  const state = createLinkState({ conversation: () => undefined, recipients: { selected: () => null, choose() {} }, queue: async (e: any) => { queued.push(e); }, onChange() {} });
  state.attach({ type: 'task', id: 't1', title: 'Задача' });
  const entries = await broadcastEntries([anna, boris], base);
  await state.sent(entries);
  assert.equal(queued.length, 1);
  assert.deepEqual(queued[0].event.payload.data.task.add, entries.map((entry: any) => entry.event.id));
});

// --- Final review fixes: the owner's own recipient wins; a broadcast continues and quotes only in its own chat ---
// @ts-ignore: browser module without types
import { outgoingChats, idsForTask } from '../web/outsend.js';

test('outgoingChats: a recipient the owner chose wins over the card’s several people', () => {
  assert.deepEqual(outgoingChats(sms, [anna, boris]), [sms], 'chosen in «связь» while two are chosen on the card');
  assert.deepEqual(outgoingChats(null, [anna, boris]), [anna, boris]);
  assert.deepEqual(outgoingChats(anna, []), [anna]);
  assert.deepEqual(outgoingChats(null, [anna]), [], 'one chat of several is not a broadcast');
  assert.deepEqual(outgoingChats(null, []), []);
});

test('a broadcast continues the message only in that message’s own chat', async () => {
  const continuation = { target: 'm1', on: true };
  const entries = await broadcastEntries([anna, boris], { ...base, continuation, continuedChat: boris.key });
  const continued = entries.map((entry: any) => entry.event.payload.data.continuation ?? null);
  assert.deepEqual(continued, [null, continuation]);
  const none = await broadcastEntries([anna, boris], { ...base, continuation, continuedChat: sms.key });
  assert.deepEqual(none.map((entry: any) => entry.event.payload.data.continuation ?? null), [null, null], 'the continued chat is not among them');
  const [single] = await broadcastEntries([anna], { ...base, continuation, continuedChat: boris.key });
  assert.deepEqual(single.event.payload.data.continuation, continuation, 'one chat: the continuation as before');
});

test('a broadcast quotes the message only in its own chat', async () => {
  const view = { id: 'v1', event: { payload: { data: { telegram: { account: 'by', chat_id: '22', message_id: 77 } } } } };
  const entries = await broadcastEntries([{ ...anna, key: 'by|11' }, { ...boris, key: 'by|22' }], { ...base, replyView: view });
  assert.deepEqual(entries.map((entry: any) => entry.event.reply_to ?? null), [null, 'v1']);
});

test('idsForTask: a broadcast always goes into the task; one entry — only when it continues nothing', () => {
  assert.deepEqual(idsForTask(['a', 'b'], { target: 'm1', on: true }), ['a', 'b']);
  assert.deepEqual(idsForTask(['a'], { target: 'm1', on: true }), []);
  assert.deepEqual(idsForTask(['a'], undefined), ['a']);
});
