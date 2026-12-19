import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { event, fixture, temporaryStore } from './helpers.ts';
import { fakeTg, SHIFT } from './faketg.ts';
import { fakeWa, waitFor } from './fakewa.ts';
import { nameId } from '../src/ids.ts';
import { messageEventId } from '../src/telegram/ingest.ts';
import { messageEventId as waMessageId } from '../src/whatsapp/ingest.ts';
import { receiptsOf } from '../src/whatsapp/socket.ts';
import { receiptEvent, receiptId, writeReceipt } from '../src/receipts.ts';
import { LiveFeed } from '../src/server/live.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { project } from '../web/projection.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversationOf } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { receiptText, receiptHint, tickOf } from '../web/receipts.js';
import type { JournalEvent } from '../src/contracts/validate.ts';

// Delivered / read receipts of the owner's messages (CONCEPT.md §8.4) on a fake TDLib and a fake WhatsApp socket.
// People and texts are made up.
process.env.STREAM_TG_API_ID = '12345';
process.env.STREAM_TG_API_HASH = '0123456789abcdef0123456789abcdef';

type F = Awaited<ReturnType<typeof fixture>>;
const now = () => Math.floor(Date.now() / 1000);
const receiptsIn = (f: F) => f.store.listEvents({ limit: 500 }).events.filter((item) => item.kind === 'receipt')
  .sort((a, b) => a.received_at!.localeCompare(b.received_at!));
const post = (f: F, body: object) => f.request('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const actionOf = (f: F, id: string) => f.store.actions.get(nameId(`action|${id}`));
const pause = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));

// Telegram — the owner's own session.
const tgText = (id: number, extra: Record<string, unknown> = {}) => ({ id: id * SHIFT, chat_id: 501, sender_id: { _: 'messageSenderUser', user_id: 501 }, is_outgoing: false, date: now(),
  content: { _: 'messageText', text: { text: 'Добрый день' } }, ...extra });
const mine = (id: number, body: string, extra: Record<string, unknown> = {}) => tgText(id, { is_outgoing: true, sender_id: { _: 'messageSenderUser', user_id: 9 }, content: { _: 'messageText', text: { text: body } }, ...extra });

async function telegramSession() {
  const tg = fakeTg();
  const f = await fixture({ telegramUser: { factory: tg.factory } });
  await waitFor(() => tg.apis.length > 0);
  const api = tg.last();
  api.state({ _: 'authorizationStateWaitTdlibParameters' });
  api.state({ _: 'authorizationStateReady' });
  await waitFor(() => f.store.status.get('telegram_user_pl')?.state === 'ok');
  return { f, api };
}

test('Telegram: «read up to N» marks my messages up to N read — from the phone and from the feed, once', async () => {
  const { f, api } = await telegramSession();
  try {
    api.emit({ _: 'updateNewMessage', message: tgText(10) });
    api.emit({ _: 'updateNewMessage', message: mine(11, 'Уже еду') });
    await waitFor(() => Boolean(f.store.getEvent(messageEventId('pl', '501', 11))));
    api.answers.set('sendMessage', () => ({ id: 1, chat_id: 501, sending_state: { _: 'messageSendingStatePending' } }));
    const reply = { id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(), kind: 'text',
      payload: { text: 'Буду в 12', data: { outbound: { connector: 'telegram_pl', chat_id: '501', chat_title: 'Анна Тестова' } } } };
    assert.equal((await post(f, reply)).status, 201);
    await waitFor(() => api.of('sendMessage').length === 1);
    api.emit({ _: 'updateMessageSendSucceeded', old_message_id: 1, message: mine(31, 'Буду в 12') });
    await waitFor(() => actionOf(f, reply.id)?.status === 'done', 3000);
    api.emit({ _: 'updateNewMessage', message: mine(40, 'Позже') });
    await waitFor(() => Boolean(f.store.getEvent(messageEventId('pl', '501', 40))));

    api.emit({ _: 'updateChatReadOutbox', chat_id: 501, last_read_outbox_message_id: 31 * SHIFT });
    await waitFor(() => receiptsIn(f).length === 2);
    const marked = receiptsIn(f).map((item) => item.payload.ref!.id).sort();
    assert.deepEqual(marked, [messageEventId('pl', '501', 11), reply.id].sort(), 'the incoming one and the later one are not marked');
    const first = receiptsIn(f)[0]!;
    assert.equal(first.source, 'telegram');
    assert.equal(first.author, 'system');
    assert.deepEqual(first.payload.data?.receipt, { state: 'read', connector: 'telegram_pl', up_to: 31 });

    api.emit({ _: 'updateChatReadOutbox', chat_id: 501, last_read_outbox_message_id: 31 * SHIFT });
    await pause();
    assert.equal(receiptsIn(f).length, 2, 'a repeat writes nothing');
    api.emit({ _: 'updateChatReadOutbox', chat_id: 501, last_read_outbox_message_id: 40 * SHIFT });
    await waitFor(() => receiptsIn(f).length === 3);
    assert.equal(receiptsIn(f).at(-1)!.payload.ref!.id, messageEventId('pl', '501', 40));
  } finally { await f.stop(); }
});

test('Telegram: chats the session does not read give no receipts', async () => {
  const { f, api } = await telegramSession();
  try {
    api.emit({ _: 'updateChatReadOutbox', chat_id: 777, last_read_outbox_message_id: 5 * SHIFT });     // a bot
    api.emit({ _: 'updateChatReadOutbox', chat_id: -100200, last_read_outbox_message_id: 5 * SHIFT });  // a group not allowed
    api.emit({ _: 'updateChatReadOutbox', chat_id: 501, last_read_outbox_message_id: 0 });
    await pause();
    assert.equal(receiptsIn(f).length, 0);
  } finally { await f.stop(); }
});

// WhatsApp — the linked device.
async function linked() {
  const wa = fakeWa();
  const f = await fixture({ whatsapp: { accounts: ['pl'], factory: wa.factory } });
  await waitFor(() => wa.sockets.length === 1);
  wa.last().emitUpdate({ connection: 'open' });
  return { wa, f };
}

test('WhatsApp: delivered, then read; a repeat and a late «delivered» write nothing', async () => {
  const { wa, f } = await linked();
  try {
    await wa.last().emitMessages([{ key: { remoteJid: '48500000001@s.whatsapp.net', id: 'M1', fromMe: true }, message: { conversation: 'Jestem w drodze' }, messageTimestamp: now() }]);
    const own = waMessageId('pl', true, 'M1');
    assert.ok(f.store.getEvent(own));
    wa.last().emitReceipts([{ id: 'M1', state: 'delivered' }]);
    wa.last().emitReceipts([{ id: 'M1', state: 'delivered' }]);
    assert.deepEqual(receiptsIn(f).map((item) => item.payload.data?.receipt), [{ state: 'delivered', connector: 'whatsapp_pl' }]);
    wa.last().emitReceipts([{ id: 'M1', state: 'read' }, { id: 'UNKNOWN', state: 'read' }]);
    wa.last().emitReceipts([{ id: 'M1', state: 'delivered' }]);
    const states = receiptsIn(f).map((item) => (item.payload.data?.receipt as { state: string }).state);
    assert.deepEqual(states, ['delivered', 'read']);
    assert.ok(receiptsIn(f).every((item) => item.payload.ref?.id === own && item.source === 'whatsapp'));
  } finally { await f.stop(); }
});

test('WhatsApp: a reply sent from the feed is found by its message id', async () => {
  const { wa, f } = await linked();
  try {
    const reply = { id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(), kind: 'text',
      payload: { text: 'Dzień dobry', data: { outbound: { connector: 'whatsapp_pl', chat_id: '+48500000001', chat_title: 'Anna' } } } };
    assert.equal((await post(f, reply)).status, 201);
    await waitFor(() => actionOf(f, reply.id)?.status === 'done', 3000);
    wa.last().emitReceipts([{ id: 'sent1', state: 'read' }]);      // another case: not this message
    assert.equal(receiptsIn(f).length, 0);
    wa.last().emitReceipts([{ id: 'SENT1', state: 'read' }]);
    assert.equal(receiptsIn(f).length, 1);
    assert.equal(receiptsIn(f)[0]!.payload.ref?.id, reply.id);
  } finally { await f.stop(); }
});

test('WhatsApp statuses: only my messages, delivered / read / played', () => {
  const key = (id: string, fromMe: boolean) => ({ remoteJid: '48500000001@s.whatsapp.net', id, fromMe });
  assert.deepEqual(receiptsOf([
    { key: key('A', true), update: { status: 2 } },        // the server's ack: sent, no receipt
    { key: key('B', true), update: { status: 3 } },
    { key: key('C', true), update: { status: 4 } },
    { key: key('D', true), update: { status: 5 } },        // a voice played
    { key: key('E', false), update: { status: 4 } },       // I read someone's message
    { key: key('F', true), update: {} },                   // an edit, a reaction…
    { key: null, update: { status: 4 } },
  ]), [{ id: 'B', state: 'delivered' }, { id: 'C', state: 'read' }, { id: 'D', state: 'read' }]);
});

// The contract and the store.
test('a receipt is written by a channel about my message only, never as a message', () => {
  const storage = temporaryStore();
  try {
    const { store } = storage;
    const live = new LiveFeed();
    const mineEvent = store.appendEvent(event({ id: randomUUID() })).event;
    const theirs = store.appendEvent(event({ id: randomUUID(), author: 'contact:x' })).event;
    const good = receiptEvent({ message: mineEvent.id, state: 'read', source: 'whatsapp', connector: 'whatsapp_pl', at: '2026-12-06T10:00:00.000Z' });
    assert.equal(good.id, receiptId(mineEvent.id, 'read'));
    assert.throws(() => store.appendEvent({ ...good, author: 'me' }), /пишет только канал/);
    assert.throws(() => store.appendEvent({ ...good, source: 'app' }), /пишет только канал/);
    assert.throws(() => store.appendEvent({ ...good, payload: { ...good.payload, text: 'x' } }), /не сообщение/);
    assert.throws(() => store.appendEvent({ ...good, payload: { data: good.payload.data } }), /ссылаться на сообщение/);
    assert.throws(() => store.appendEvent({ ...good, kind: 'text', source: 'app' }), /только у receipt/);
    assert.throws(() => store.appendEvent(receiptEvent({ message: theirs.id, state: 'read', source: 'whatsapp', connector: 'whatsapp_pl', at: good.ts })), /только у моего сообщения/);
    assert.throws(() => store.appendEvent(receiptEvent({ message: randomUUID(), state: 'read', source: 'whatsapp', connector: 'whatsapp_pl', at: good.ts })), /неизвестное сообщение/);
    assert.throws(() => store.appendEvent({ ...good, payload: { ...good.payload, data: { receipt: { state: 'seen', connector: 'whatsapp_pl' } } } }), /недопустимое значение/);
    assert.equal(writeReceipt(store, live, { message: theirs.id, state: 'read', source: 'whatsapp', connector: 'whatsapp_pl', at: good.ts }), false);
    assert.equal(writeReceipt(store, live, { message: mineEvent.id, state: 'read', source: 'whatsapp', connector: 'whatsapp_pl', at: good.ts }), true);
    assert.equal(writeReceipt(store, live, { message: mineEvent.id, state: 'read', source: 'whatsapp', connector: 'whatsapp_pl', at: '2026-12-06T11:00:00.000Z' }), false, 'another time, same receipt');
    assert.equal(store.triage.pending('2026-01-01T00:00:00.000Z').some((item) => item.kind === 'receipt'), false, 'the triage never sees it');
  } finally { storage.cleanup(); }
});

// The projection and the line under the bubble.
const at = (minute: number) => `2026-12-06T10:${String(minute).padStart(2, '0')}:00.000Z`;
const receipt = (message: string, state: 'delivered' | 'read', minute: number): JournalEvent =>
  receiptEvent({ message, state, source: 'whatsapp', connector: 'whatsapp_pl', at: at(minute) });

test('projection: receipts are no messages; read beats delivered; only my message carries one', () => {
  const own = event({ id: randomUUID(), ts: at(0), source: 'whatsapp', payload: { text: 'Jestem', data: { whatsapp: { account: 'pl', chat: 'Anna', jid: '48500000001@s.whatsapp.net', phone: '+48500000001', received_at: at(0) } } } });
  const theirs = event({ id: randomUUID(), ts: at(1), author: 'contact:x' });
  const views = project([own, theirs, receipt(own.id, 'read', 5), receipt(own.id, 'delivered', 2), receipt(theirs.id, 'read', 3)]);
  assert.equal(views.length, 2);
  assert.deepEqual(views.find((view: { id: string }) => view.id === own.id).receipt, { state: 'read', at: at(5) });
  assert.equal(views.find((view: { id: string }) => view.id === theirs.id).receipt, undefined);
  assert.equal(conversationOf(receipt(own.id, 'read', 5)), null);
  const delivered = project([own, receipt(own.id, 'delivered', 2)]);
  assert.deepEqual(delivered[0].receipt, { state: 'delivered', at: at(2) });
});

test('the line: ✓✓ доставлено / прочитано, with the channel of a reply', () => {
  assert.equal(receiptText({ state: 'read' }, '✓ в Telegram'), '✓✓ прочитано в Telegram');
  assert.equal(receiptText({ state: 'delivered' }, '✓ в WhatsApp'), '✓✓ доставлено в WhatsApp');
  assert.equal(receiptText({ state: 'delivered' }), '✓✓ доставлено');
  assert.equal(receiptText({ state: 'read' }, '✓ отправлено SMS'), '✓✓ прочитано');
  assert.equal(receiptText({ state: 'seen' }), '');
  assert.match(receiptHint({ state: 'read', at: at(5) }), /^Прочитано /);
});

test('sent, delivered and read sit on the mark by the time; waiting and failure too', () => {
  const sent = { delivery: { status: 'done' } };
  assert.deepEqual(tickOf(sent, { sent: '✓ в Telegram' }), { icon: 'check', cls: '', label: 'Отправлено в Telegram' });
  assert.equal(tickOf({ ...sent, receipt: { state: 'delivered' } }, { sent: '✓ в WhatsApp' }).label, 'Доставлено в WhatsApp');
  const read = tickOf({ ...sent, receipt: { state: 'read', at: '2026-12-19T17:16:00Z' } }, { sent: '✓ в Telegram' });
  assert.deepEqual([read.icon, read.cls], ['double', 'tick-read']);
  assert.match(read.label, /^Прочитано в Telegram, /);
  assert.equal(tickOf({ ...sent, receipt: { state: 'read' } }, { sent: '✓ отправлено SMS' }).label, 'Прочитано по SMS');
  assert.equal(tickOf({ receipt: { state: 'read' } }).icon, 'double', 'written on the phone: the receipt alone');
  assert.equal(tickOf({ delivery: { status: 'approved' } }).icon, 'clock');
  assert.equal(tickOf({ delivery: { status: 'failed' } }).cls, 'tick-failed');
  assert.equal(tickOf({ pending: true }).label, 'В очереди');
  assert.equal(tickOf({}, { queued: { error: 'x' } }).cls, 'tick-failed');
  assert.deepEqual(tickOf({}), { icon: 'check', cls: '', label: 'Принято' });
});
