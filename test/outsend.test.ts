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
