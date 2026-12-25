// The client's tile of a task in the tasks app (design 2026-12-25-tasks-app-manager, stage 2): the channel's name, the switch shown only
// with a client, an answer written as a comment for the client. Made-up names.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { channelName, clientMode, setClientMode } from '../web/clientplate.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { asClientReply } from '../web/given.js';

const TASK = '11111111-2222-4333-8444-555555555555';

test('the client\'s tile: its channel by name; the mode only for a task with a client', () => {
  assert.deepEqual(['viber', 'sms', 'whatsapp_pl', 'email_work', null].map(channelName), ['Viber', 'SMS', 'WhatsApp PL', 'Почта', '']);
  assert.equal(channelName('telegram_by'), 'Telegram BY');
  setClientMode(TASK, true);
  assert.equal(clientMode({ id: TASK }), false, 'no client — no mode');
  assert.equal(clientMode({ id: TASK, client: { messages: [] } }), true);
  setClientMode(TASK, false);
  assert.equal(clientMode({ id: TASK, client: { messages: [] } }), false);
});

test('an answer to the client is a comment marked for the client, linked to nothing of mine', () => {
  const entry = asClientReply({ event: { id: 'e1', reply_to: 'x', payload: { text: 'Завтра в 10', data: { continuation: { target: 'y', on: true } } } }, files: [] }, TASK);
  assert.deepEqual([entry.event.payload, entry.event.reply_to], [{ text: 'Завтра в 10', data: { comment: { task: TASK, shared: true, client: true } } }, undefined]);
});
