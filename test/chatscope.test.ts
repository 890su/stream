// Messages of one chat only in a conversation with several chats (fictional data).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { viewsOfChat, replyChats } from '../web/peoplerow.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversationKeys, conversations } from '../web/conversations.js';

const tg = (id: string, account: string, ts: string, author = 'person') => ({ id, deleted: false, event: { kind: 'telegram', author, ts, payload: { data: { telegram: { account, chat_id: 77, chat_title: 'Анна', message_id: 1, sent_at: ts } } } } });
const note = { id: 'n', deleted: false, event: { kind: 'note', author: 'me', ts: '2026-12-02T10:30:00Z', payload: { data: {} } } };
const call = { id: 'c', deleted: false, event: { kind: 'call', author: 'me', ts: '2026-12-02T10:40:00Z', payload: { data: { call: { number: '+48600100200', direction: 'in' } } } } };

test('two chats of one person: the chosen one shows, notes and calls stay', () => {
  const views = [tg('by1', 'by', '2026-12-02T10:00:00Z'), tg('pl1', 'pl', '2026-12-02T10:10:00Z'), note, call];
  const conversation = { key: 'tg:77', views };
  const chats = replyChats(conversation);
  assert.equal(chats.length, 3, 'BY, PL and the number of the call');
  const by = chats.find((chat: { account: string }) => chat.account === 'by');
  assert.deepEqual(viewsOfChat(views, by, conversation).map((view: { id: string }) => view.id), ['by1', 'n', 'c']);
  const pl = chats.find((chat: { account: string }) => chat.account === 'pl');
  assert.deepEqual(viewsOfChat(views, pl, conversation).map((view: { id: string }) => view.id), ['pl1', 'n', 'c']);
});

test('one chat, or none chosen: everything shows', () => {
  const views = [tg('by1', 'by', '2026-12-02T10:00:00Z'), tg('by2', 'by', '2026-12-02T10:05:00Z')];
  const conversation = { key: 'tg:77', views };
  assert.equal(viewsOfChat(views, replyChats(conversation)[0], conversation).length, 2);
  assert.equal(viewsOfChat([...views, tg('pl1', 'pl', '2026-12-02T10:10:00Z')], null, conversation).length, 3);
});

// Viber read without a number (owner, 2026-12-06): my messages typed in Viber come back from the desktop's chat window,
// sometimes without the number; my side of the chat must stay with the person.

const vb = (id: string, author: string, ts: string, viber: Record<string, unknown>) => ({ id, deleted: false, taskIds: [], event: { id, source: 'viber', kind: 'text', author, ts, payload: { text: 'x', data: { viber: { received_at: ts, ...viber } } } } });
const reply = (id: string, ts: string) => ({ id, deleted: false, taskIds: [], event: { id, source: 'app', kind: 'text', author: 'me', ts, payload: { text: 'x', data: { outbound: { connector: 'viber', chat_id: '+48600100200', chat_title: 'Анна' } } } } });

test('Viber: my messages without the number join the number of that chat, and its tile shows them', () => {
  const views = [
    vb('in1', 'contact:viber:+48600100200', '2026-12-02T10:00:00Z', { chat: 'Анна', phone: '+48600100200' }),
    vb('mine1', 'me', '2026-12-02T10:05:00Z', { chat: 'Анна' }),
    reply('out1', '2026-12-02T10:06:00Z'),
    { ...call, taskIds: [] },
  ];
  const keys = conversationKeys(views);
  assert.equal(keys.get('mine1'), 'tel:+48600100200');
  const [conversation] = conversations(views, [], { config: { queue: {} } }).filter((item: { key: string }) => item.key === 'tel:+48600100200');
  assert.deepEqual(conversation.views.map((view: { id: string }) => view.id), ['in1', 'mine1', 'out1', 'c']);
  const viber = replyChats(conversation).find((chat: { account: string }) => chat.account === 'viber');
  assert.deepEqual(viewsOfChat(conversation.views, viber, conversation).map((view: { id: string }) => view.id), ['in1', 'mine1', 'out1', 'c']);
});

test('Viber: a name with two numbers, or a group, keeps its own conversation', () => {
  const views = [
    vb('a', 'contact:viber:+48600100200', '2026-12-02T10:00:00Z', { chat: 'Анна', phone: '+48600100200' }),
    vb('b', 'contact:viber:+48600100300', '2026-12-02T10:01:00Z', { chat: 'Анна', phone: '+48600100300' }),
    vb('mine', 'me', '2026-12-02T10:05:00Z', { chat: 'Анна' }),
    vb('g', 'contact:viber:Бригада', '2026-12-02T10:06:00Z', { chat: 'Бригада', phone: '+48600100400', group: true }),
    vb('gmine', 'me', '2026-12-02T10:07:00Z', { chat: 'Бригада', group: true }),
  ];
  const keys = conversationKeys(views);
  assert.equal(keys.get('mine'), 'viber:Анна');
  assert.equal(keys.get('gmine'), 'viber:Бригада');
});
