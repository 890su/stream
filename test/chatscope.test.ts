// Messages of one chat only in a conversation with several chats (fictional data).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { viewsOfChat, replyChats } from '../web/peoplerow.js';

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
