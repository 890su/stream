// The task card «По задаче» (CONCEPT.md §5, 2026-11-24): the task's messages from every conversation with folded
// context, the recipient's line and the long-press list. Names, chats and texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskThread, recipientOptions, recipientHint, partyChat, sendTargets, channelIcon, threadLabel, broadcastGroups } from '../web/tasktalk.js';

const tg = (id: string, chat: string, ts: string, author = `contact:tg:by:${chat}`) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author, kind: 'text',
  payload: { text: id, data: { telegram: { account: 'by', chat_id: chat, chat_type: 'private', chat_title: chat === '501' ? 'Анна' : 'Борис', from_name: 'x', message_id: 1, sent_at: '' } } } } });
const anna = [tg('a1', '501', '09:00'), tg('a2', '501', '09:01'), tg('a3', '501', '09:02'), tg('a4', '501', '09:03'), tg('a5', '501', '09:04')];
const boris = [tg('b1', '502', '09:10'), tg('b2', '502', '09:11')];
const conversations = [{ key: 'tg:501', title: 'Анна', views: anna }, { key: 'tg:502', title: 'Борис', views: boris }];

test('«По задаче»: the task messages of all conversations by time, each with its folded context', () => {
  const note = { id: 'n1', deleted: false, event: { id: 'n1', ts: '2026-11-24T09:05:00Z', author: 'me', kind: 'text', payload: { text: 'моя заметка' } } };
  const items = taskThread([anna[1], anna[4], boris[1], note], conversations);
  assert.deepEqual(items.map((item: any) => item.view.id), ['a2', 'a5', 'b2'], 'a comment of the task is not part of the thread');
  assert.deepEqual(items[0].before.map((view: any) => view.id), ['a1']);
  assert.deepEqual(items[0].after.map((view: any) => view.id), ['a3']);
  assert.deepEqual(items[1].before.map((view: any) => view.id), ['a4'], 'a context message is shown once');
  assert.deepEqual(items[2].before.map((view: any) => view.id), ['b1']);
  assert.deepEqual(items[2].after, []);
});

test('context stops at another message of the task and skips deleted ones', () => {
  const gone = { ...anna[1], deleted: true };
  const items = taskThread([anna[0], anna[2]], [{ key: 'tg:501', views: [anna[0], gone, anna[2], anna[3]] }]);
  assert.deepEqual(items[0].after, [], 'between two task messages there is no context left after the deleted one');
  assert.deepEqual(items[1].after.map((view: any) => view.id), ['a4']);
});

test('the long-press list: each person with each of their chats, the comment last', () => {
  const options = recipientOptions(['tg:501', 'tg:502'], conversations, (party: string) => ({ 'tg:501': 'Анна', 'tg:502': 'Борис' }[party] ?? party));
  assert.deepEqual(options.map((item: any) => item.label), ['Анна · Telegram BY', 'Борис · Telegram BY', 'Комментарий к задаче']);
  assert.equal(options[0].party, 'tg:501');
  assert.equal(options[0].chat.chat_id, '501');
  assert.equal(options.at(-1).party, null);
});

test('the input names the recipient, or says the comment', () => {
  assert.equal(recipientHint('tg:501', conversations[0], 'Анна'), '→ Анна · TG BY');
  assert.equal(recipientHint(null, null, ''), 'Комментарий к задаче');
  assert.equal(recipientHint('tel:+48600000001', { key: 'tel:+48600000001', views: [] }, 'Петр'), '→ Петр (нет чата: заметка в задаче)');
});

// --- Task 9: a chat per person, targets, labels, broadcasts ---
const NUM = '+48600100200';
const wa = (id: string, ts: string, author = `contact:whatsapp:${NUM}`) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author, kind: 'text',
  payload: { text: id, data: { whatsapp: { account: 'pl', chat: 'Пётр', phone: NUM, jid: 'x@s.whatsapp.net' } } } } });
const viber = (id: string, ts: string) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author: `contact:viber:${NUM}`, kind: 'text',
  payload: { text: id, data: { viber: { chat: 'Пётр', phone: NUM } } } } });
const reply = (id: string, ts: string, connector: string, chat_id: string, chat_title: string, broadcast?: string, delivery: any = null) => ({ id, deleted: false, delivery,
  event: { id, ts: `2026-11-24T${ts}:00Z`, author: 'me', kind: 'text', payload: { text: id, data: { outbound: { connector, chat_id, chat_title, ...(broadcast ? { broadcast } : {}) } } } } });
const petr = { key: `tel:${NUM}`, title: 'Пётр', views: [wa('w1', '08:00'), viber('v1', '08:30')] };
const all = [conversations[0], conversations[1], petr];

test('partyChat: the chat the person last wrote from by the task, else their latest chat; an override wins; groups never', () => {
  assert.equal(partyChat('tg:501', [], all).key, 'by|501');
  assert.equal(partyChat(`tel:${NUM}`, [], all).account, 'viber', 'no task message: the latest chat');
  assert.equal(partyChat(`tel:${NUM}`, [wa('w2', '09:00')], all).account, 'whatsapp_pl', 'last wrote by WA → WA although Viber is newer in the chat');
  assert.equal(partyChat(`tel:${NUM}`, [wa('w2', '09:00')], all, `viber|${NUM}`).account, 'viber', 'the long-press override');
  assert.equal(partyChat(`tel:${NUM}`, [wa('w2', '09:00')], all, 'by|999').account, 'whatsapp_pl', 'an override that is not the person’s chat is ignored');
  assert.equal(partyChat('tel:+48600999999', [], all), null);
  const group = { key: 'tg:-900', group: true, views: [{ ...tg('g1', '-900', '09:00'), event: { ...tg('g1', '-900', '09:00').event, payload: { text: 'g', data: { telegram: { account: 'by', chat_id: '-900', chat_type: 'group', chat_title: 'Группа', from_name: 'x', message_id: 1, sent_at: '' } } } } }] };
  assert.equal(partyChat('group:tg:-900', [], [group]), null);
});

test('sendTargets: one chat per person; muted ones and people without a chat are skipped, the rest still get it', () => {
  const result = sendTargets(['tg:501', 'tg:502', `tel:${NUM}`, 'tel:+48600999999'], { taskViews: [], conversations: all, muted: ['tg:502'], overrides: { [`tel:${NUM}`]: `viber|${NUM}` } });
  assert.deepEqual(result.chats.map((chat: any) => chat.key), ['by|501', `viber|${NUM}`]);
  assert.deepEqual(result.skipped, ['tg:502', 'tel:+48600999999']);
  assert.deepEqual(sendTargets([], { taskViews: [], conversations: all }), { chats: [], skipped: [] });
});

test('channelIcon: the short mark of a channel', () => {
  assert.deepEqual(['by', 'pl', 'whatsapp_pl', 'viber', 'sms'].map(channelIcon), ['TG BY', 'TG PL', 'WA', 'Viber', 'SMS']);
});

test('threadLabel: «Анна → я · канал» for theirs, «я → Анна, Пётр» for mine', () => {
  const name = (party: string) => ({ 'tg:501': 'Анна' }[party] ?? party);
  assert.equal(threadLabel(anna[0], name), 'Анна → я · TG BY');
  assert.equal(threadLabel(wa('w3', '09:00'), name), `tel:${NUM} → я · WA`);
  assert.equal(threadLabel(reply('r1', '10:00', 'telegram_by', '501', 'Анна'), name), 'я → Анна', 'one recipient: the chat title');
  assert.equal(threadLabel(reply('r2', '10:00', 'telegram_by', '501', 'Анна'), name, ['Анна', 'Пётр']), 'я → Анна, Пётр');
});

test('broadcastGroups: the replies of one sending are one entry with recipients and a delivery per chat', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const done = { status: 'done', error: null, action: 'x', connector: 'telegram_by' };
  const r1 = reply('r1', '10:00', 'telegram_by', '501', 'Анна', id, done);
  const r2 = reply('r2', '10:00', `whatsapp_pl`, NUM, 'Пётр', id, { status: 'failed', error: 'e', action: 'y', connector: 'whatsapp_pl' });
  const r3 = reply('r3', '10:00', 'telegram_by', '502', 'Борис', id);
  const lone = reply('r4', '10:05', 'telegram_by', '501', 'Анна');
  const before = { view: anna[0], before: [], after: [] };
  const merged = broadcastGroups([before, { view: r1, before: [], after: [] }, { view: r2, before: [], after: [] }, { view: lone, before: [], after: [] }, { view: r3, before: [], after: [] }]);
  assert.deepEqual(merged.map((item: any) => item.view.id), ['a1', 'r1', 'r4'], 'one entry at the place of the first reply');
  assert.deepEqual(merged[1].recipients, ['Анна', 'Пётр', 'Борис']);
  assert.deepEqual(merged[1].deliveries.map((item: any) => [item.title, item.delivery?.status ?? null]), [['Анна', 'done'], ['Пётр', 'failed'], ['Борис', null]]);
  assert.equal(merged[2].recipients, undefined, 'a single reply is left as it is');
});

test('the input hint for two or more people', () => {
  assert.equal(recipientHint(['Анна', 'Пётр']), 'Сообщение для 2: Анна, Пётр');
  assert.equal(recipientHint(['Анна', 'Пётр', 'Борис']), 'Сообщение для 3: Анна, Пётр, Борис');
  assert.equal(recipientHint(['Анна'], null, ''), '→ Анна');
  assert.equal(recipientHint([]), 'Комментарий к задаче');
});
