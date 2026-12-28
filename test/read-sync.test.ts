// Read state as one boundary per native chat (CONCEPT.md §2.5): per-chat folding, no echo, one event per chat for a burst,
// durable outbound retry, seeding from older marks, and the fake Telegram / WhatsApp / IMAP / phone connectors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { fixture, temporaryStore, event } from './helpers.ts';
import { fakeTg, SHIFT } from './faketg.ts';
import { fakeWa, waitFor } from './fakewa.ts';
import { fakeMail } from './fakemail.ts';
import { readSyncConfig } from '../src/config.ts';
import { nativeRead, nativeReads, nativeReadId, flushReads } from '../src/read-sync.ts';
import { LiveFeed } from '../src/server/live.ts';
import { JournalStore } from '../src/store/store.ts';
import { messageEventId as tgId } from '../src/telegram/ingest.ts';
import { toEvent, messageEventId as waId } from '../src/whatsapp/ingest.ts';
import { incomingReads } from '../src/whatsapp/socket.ts';
import { mailEventId } from '../src/email/convert.ts';
import { keyOf } from '../src/email/accounts.ts';
import { ChatNotices } from '../src/push/chatnotices.ts';
import { PushStore } from '../src/push/store.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';
// @ts-expect-error Browser modules are buildless JavaScript.
import { project } from '../web/projection.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { queueOf } from '../web/queue.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { readMarks } from '../web/convquick.js';

readSyncConfig.poll_s = 0.03;
process.env.STREAM_TG_API_ID = '12345';
process.env.STREAM_TG_API_HASH = '0123456789abcdef0123456789abcdef';
const mark = (id: string, op = 'read_up_to') => event({ ts: new Date().toISOString(), kind: 'correction', payload: { ref: { type: 'event', id }, data: { op } } });
const waEvent = (id: string, out = false, ts = new Date().toISOString()) => toEvent({ id, jid: '48500000001@s.whatsapp.net', phone: '+48500000001', chat: 'Example', out, date: ts, kind: 'text', text: 'Example' }, 'pl');
const WA_CHAT = 'wa:pl:48500000001@s.whatsapp.net';
const post = (f: Awaited<ReturnType<typeof fixture>>, body: JournalEvent) => f.request('/api/events', { method: 'POST', body: JSON.stringify(body) });
const reads = (store: JournalStore) => store.listEvents({ limit: 500 }).events.filter(e => e.kind === 'correction' && e.payload.data?.op === 'read_up_to');
const pause = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms));

test('a boundary reads its own native chat up to it, never another channel of the same number', () => {
  const { store, cleanup } = temporaryStore();
  try {
    const first = waEvent('FIRST', false, '2026-12-28T10:00:00.000Z'), second = waEvent('SECOND', false, '2026-12-28T10:01:00.000Z');
    const sms = event({ source: 'android_phone', kind: 'sms', ts: '2026-12-28T10:00:30.000Z', payload: { text: 'SMS', data: { sms: { direction: 'in', number: '+48500000001', sent_at: '2026-12-28T10:00:30.000Z' } } } });
    for (const item of [first, second, sms]) store.appendEvent(item);
    const live = new LiveFeed();
    assert.equal(nativeRead(store, live, second.id, 'whatsapp'), true);
    assert.equal(nativeRead(store, live, second.id, 'whatsapp'), true, 'the same read again writes nothing');
    assert.equal(nativeRead(store, live, sms.id, 'whatsapp'), false, 'an SMS is not WhatsApp');
    assert.equal(reads(store).length, 1);
    assert.equal(store.readSync.isRead(first), true, 'everything before the boundary in that chat is read');
    assert.equal(store.readSync.isRead(sms), false);
    const views = project(store.listEvents({ limit: 50 }).events);
    const queue = queueOf({ key: 'tel:+48500000001', views, tasks: [], group: false }, { config: { queue: { since: '2020-01-01', archive_read_days: 0 }, ai_off: true } });
    assert.deepEqual(queue.pending.map((view: { id: string }) => view.id), [sms.id]);
    const own = waEvent('OWN', true); store.appendEvent(own);
    assert.throws(() => store.appendEvent(mark(own.id)), /входящему/);
  } finally { cleanup(); }
});

test('a burst of channel reads writes one event per chat, and an echo of my boundary writes none', () => {
  const { store, cleanup } = temporaryStore();
  try {
    const live = new LiveFeed();
    const messages = Array.from({ length: 20 }, (_, i) => waEvent(`M${i}`, false, new Date(Date.UTC(2026, 11, 28, 10, i)).toISOString()));
    for (const item of messages) store.appendEvent(item);
    nativeReads(store, live, messages.slice(0, 10).map(m => m.id), 'whatsapp');
    assert.equal(reads(store).length, 1);
    store.appendEvent(mark(messages[15]!.id));
    assert.equal(reads(store).length, 2);
    nativeReads(store, live, messages.slice(10, 16).map(m => m.id), 'whatsapp');
    assert.equal(reads(store).length, 2, 'the channel reporting my own boundary back is no news');
    assert.deepEqual(store.readSync.pending('whatsapp', 'pl', 50), [], 'the channel has it: nothing to send');
    nativeReads(store, live, [messages[19]!.id], 'whatsapp');
    assert.equal(reads(store).length, 3);
    assert.ok(store.getEvent(nativeReadId(WA_CHAT, messages[19]!.id)));
  } finally { cleanup(); }
});

test('my boundary survives a restart, is retried after a failure and sent once', async () => {
  const storage = temporaryStore();
  const target = waEvent('RETRY');
  storage.store.appendEvent(target); storage.store.appendEvent(mark(target.id));
  storage.store.close();
  const store = new JournalStore(storage.directory);
  try {
    const calls: string[] = [];
    await flushReads(store, 'whatsapp', 'pl', async e => { calls.push(e.id); throw new Error('offline'); });
    assert.deepEqual(store.readSync.pending('whatsapp', 'pl', 50), [{ chat: WA_CHAT, id: target.id }]);
    assert.deepEqual(store.readSync.pending('whatsapp', 'by', 50), []);
    await flushReads(store, 'whatsapp', 'pl', async e => { calls.push(e.id); return true; });
    await flushReads(store, 'whatsapp', 'pl', async e => { calls.push(e.id); return true; });
    assert.deepEqual(calls, [target.id, target.id]);
    assert.equal(reads(store).length, 1, 'a successful send is not a journal fact');
  } finally { store.close(); rmSync(storage.directory, { recursive: true, force: true }); }
});

test('older exact and conversation marks seed the boundaries once and are not sent again', () => {
  const storage = temporaryStore();
  const a = waEvent('A', false, '2026-12-28T10:00:00.000Z'), b = waEvent('B', false, '2026-12-28T10:01:00.000Z'), c = waEvent('C', false, '2026-12-28T10:02:00.000Z');
  for (const item of [a, b, c]) storage.store.appendEvent(item);
  storage.store.appendEvent(mark(b.id, 'read_message'));
  storage.store.close();
  const store = new JournalStore(storage.directory); // a journal from before: the table is built on start
  try {
    assert.equal(store.readSync.isRead(a), true);
    assert.equal(store.readSync.isRead(c), false);
    assert.deepEqual(store.readSync.pending('whatsapp', 'pl', 50), []);
    const conversation = { views: project(store.listEvents({ limit: 50 }).events) };
    assert.deepEqual(readMarks(conversation, conversation.views, '2026-01-01'), [c.id], 'the app marks only what is past the boundary');
    assert.deepEqual(readMarks(conversation, conversation.views.filter((view: { id: string }) => view.id !== c.id), '2026-01-01'), []);
  } finally { store.close(); rmSync(storage.directory, { recursive: true, force: true }); }
});

test('Telegram: the inbox boundary is one event per chat; my boundary goes out once and its echo writes nothing', async () => {
  const tg = fakeTg(), f = await fixture({ telegramUser: { factory: tg.factory } });
  try {
    await waitFor(() => tg.apis.length > 0);
    const api = tg.last(); api.state({ _: 'authorizationStateReady' });
    await waitFor(() => f.store.status.get('telegram_user_pl')?.state === 'ok');
    for (const n of [10, 11, 12]) api.emit({ _: 'updateNewMessage', message: { id: n * SHIFT, chat_id: 501, sender_id: { _: 'messageSenderUser', user_id: 501 }, date: Math.floor(Date.now()/1000), content: { _: 'messageText', text: { text: 'Example' } } } });
    const [first, second, third] = [10, 11, 12].map(n => tgId('pl', '501', n)) as [string, string, string];
    await waitFor(() => Boolean(f.store.getEvent(first) && f.store.getEvent(second) && f.store.getEvent(third)));
    api.emit({ _: 'updateChatReadInbox', chat_id: 501, last_read_inbox_message_id: 11 * SHIFT });
    await waitFor(() => Boolean(f.store.getEvent(nativeReadId('tg:pl:501', second))));
    assert.equal(reads(f.store).length, 1);
    assert.equal(f.store.readSync.isRead(f.store.getEvent(first)!), true);
    assert.equal(api.of('viewMessages').length, 0);
    assert.equal((await post(f, mark(third))).status, 201);
    await waitFor(() => api.of('viewMessages').length === 1);
    assert.deepEqual(api.of('viewMessages').map(r => [r.chat_id, r.message_ids, r.force_read]), [[501, [12 * SHIFT], true]]);
    api.emit({ _: 'updateChatReadInbox', chat_id: 501, last_read_inbox_message_id: 12 * SHIFT });
    await pause(150);
    assert.equal(reads(f.store).length, 2, 'mine and the first channel read; the echo adds nothing');
    assert.equal(api.of('viewMessages').length, 1);
  } finally { await f.stop(); }
});

test('WhatsApp: a read before its message is kept; my boundary sends the chat\'s newer keys in one receipt', async () => {
  const wa = fakeWa(), f = await fixture({ whatsapp: { accounts: ['pl'], factory: wa.factory } });
  try {
    await waitFor(() => wa.sockets.length > 0); const socket = wa.last(); socket.emitUpdate({ connection: 'open' });
    const key = (id: string) => ({ id, remoteJid: '48500000001@s.whatsapp.net', fromMe: false });
    const keys = incomingReads([{ key: key('A'), update: { status: 4 } }, { key: { ...key('B'), fromMe: true }, update: { status: 4 } }]);
    assert.deepEqual(keys, [key('A')]);
    socket.emitReads(keys);
    const now = Math.floor(Date.now() / 1000);
    await socket.emitMessages(['A', 'B', 'C'].map((id, i) => ({ key: key(id), message: { conversation: 'Example' }, messageTimestamp: now + i })));
    assert.ok(f.store.getEvent(nativeReadId(WA_CHAT, waId('pl', false, 'A'))));
    assert.equal(socket.readKeys.length, 0);
    assert.equal((await post(f, mark(waId('pl', false, 'C')))).status, 201);
    await waitFor(() => socket.readKeys.length > 0);
    assert.deepEqual(new Set(socket.readKeys.map(item => item.id)), new Set(['B', 'C']), 'not A: the phone has read it already');
    await pause(150);
    assert.equal(socket.readKeys.length, 2, 'sent once');
  } finally { await f.stop(); }
});

test('IMAP: a seen letter moves the boundary; my boundary flags only that address\'s newer letters', async () => {
  const mail = fakeMail(), f = await fixture({ email: { factory: mail.factory } });
  try {
    const account = { address: 'me@box.example', imap_host: 'imap.box.example', imap_port: 993, smtp_host: 'smtp.box.example', smtp_port: 465, user: 'me@box.example', password: 'fictional' };
    await post(f, event({ kind: 'contact_change', payload: { ref: { type: 'person', id: randomUUID() }, data: { contact: { op: 'create', name: 'Example', emails: ['anna@client.example'] } } } }));
    assert.equal((await f.request('/api/email/accounts', { method: 'POST', body: JSON.stringify(account) })).status, 201);
    await waitFor(() => mail.boxes.length > 0); const box = mail.last();
    const a = box.put('inbox', { messageId: '<a@client.example>' });
    const b = box.put('inbox', { messageId: '<b@client.example>' });
    const id = (messageId: string) => mailEventId(keyOf(account.address), messageId);
    await waitFor(() => Boolean(f.store.getEvent(id(a.messageId)) && f.store.getEvent(id(b.messageId))));
    a.seen = true;
    await waitFor(() => f.store.readSync.isRead(f.store.getEvent(id(a.messageId))!));
    assert.equal(box.marked.length, 0);
    await post(f, mark(id(b.messageId)));
    await waitFor(() => b.seen === true);
    assert.deepEqual(box.marked, [b.messageId]);
  } finally { await f.stop(); }
});

test('phone read reports move the number\'s boundary and clear its notices up to it', async () => {
  const f = await fixture();
  try {
    const body = { direction: 'in', number: '+48500000001', sent_at: Date.now(), text: 'Example' };
    const a = await (await f.phoneRequest('/api/phone/sms', body)).json() as { id: string };
    const b = await (await f.phoneRequest('/api/phone/sms', { ...body, sent_at: Date.now() + 1000, text: 'Second' })).json() as { id: string };
    const own = await (await f.phoneRequest('/api/phone/sms', { ...body, direction: 'out' })).json() as { id: string };
    const live = new LiveFeed();
    const notices = new ChatNotices({ store: f.store, live, send: () => {}, quiet: () => ({ on: false, from: '22:00', to: '08:00', tz: 'UTC' }) });
    live.publish(f.store.getEvent(a.id)!); live.publish(f.store.getEvent(b.id)!);
    assert.equal(notices.unread, 1);
    assert.equal((await f.phoneRequest('/api/phone/sms-read', { ids: [b.id, own.id] })).status, 200);
    const read = f.store.getEvent(nativeReadId('phone:+48500000001', b.id));
    assert.ok(read);
    live.publish(read!);
    assert.equal(notices.unread, 0);
    assert.equal(reads(f.store).length, 1);
    assert.equal((await f.phoneRequest('/api/phone/sms-read', { ids: ['bad'] })).status, 400);
  } finally { await f.stop(); }
});

test('cancel only queued pushes for the exact message and owner', () => {
  const push = new PushStore(':memory:');
  try {
    const keys = { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') };
    const owner = push.subscribe('owner', { endpoint: 'https://fcm.googleapis.com/fcm/send/owner', keys });
    const other = push.subscribe('other', { endpoint: 'https://fcm.googleapis.com/fcm/send/other', keys });
    push.add(owner, JSON.stringify({ message: 'one' }), 0);
    push.add(owner, JSON.stringify({ message: 'two' }), 0);
    push.add(other, JSON.stringify({ message: 'one' }), 0);
    push.cancelMessage('owner', 'one');
    assert.deepEqual(push.due(1).map(row => [row.subscription, JSON.parse(row.payload).message]), [[owner, 'two'], [other, 'one']]);
  } finally { push.close(); }
});
