// Read synchronization: exact channel boundaries, durable retry, and two-way fake connector/API integration.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { fixture, temporaryStore, event } from './helpers.ts';
import { fakeTg, SHIFT } from './faketg.ts';
import { fakeWa, waitFor } from './fakewa.ts';
import { fakeMail } from './fakemail.ts';
import { readSyncConfig } from '../src/config.ts';
import { nativeRead, remoteReadId, flushReads } from '../src/read-sync.ts';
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

readSyncConfig.poll_s = 0.03;
process.env.STREAM_TG_API_ID = '12345';
process.env.STREAM_TG_API_HASH = '0123456789abcdef0123456789abcdef';
const mark = (id: string, op = 'read_message') => event({ ts: new Date().toISOString(), kind: 'correction', payload: { ref: { type: 'event', id }, data: { op } } });
const waEvent = (id: string, out = false) => toEvent({ id, jid: '48500000001@s.whatsapp.net', phone: '+48500000001', chat: 'Example', out, date: new Date().toISOString(), kind: 'text', text: 'Example' }, 'pl');
const post = (f: Awaited<ReturnType<typeof fixture>>, body: JournalEvent) => f.request('/api/events', { method: 'POST', body: JSON.stringify(body) });

test('exact marks affect only their target, not a merged conversation; legacy marks still work', () => {
  const { store, cleanup } = temporaryStore();
  try {
    const first = waEvent('FIRST'), second = waEvent('SECOND');
    const third = event({ source: 'android_phone', kind: 'sms', ts: first.ts, payload: { text: 'SMS', data: { sms: { direction: 'in', number: '+48500000001', sent_at: first.ts } } } });
    for (const item of [first, second, third]) store.appendEvent(item);
    const live = new LiveFeed();
    assert.equal(nativeRead(store, live, second.id, 'whatsapp'), true);
    assert.equal(nativeRead(store, live, second.id, 'whatsapp'), true);
    assert.equal(nativeRead(store, live, third.id, 'whatsapp'), false);
    const views = project(store.listEvents({ limit: 50 }).events);
    const queue = queueOf({ key: 'tel:+48500000001', views, tasks: [], group: false }, { config: { queue: { since: '2020-01-01', archive_read_days: 0 }, ai_off: true } });
    assert.deepEqual(new Set(queue.pending.map((view: { id: string }) => view.id)), new Set([first.id, third.id]));
    assert.equal(store.listEvents({ limit: 50 }).events.filter(e => e.id === remoteReadId(second.id)).length, 1);
    const own = waEvent('OWN', true); store.appendEvent(own);
    assert.throws(() => store.appendEvent(mark(own.id)), /входящему/);
  } finally { cleanup(); }
});

test('owner intent survives database reopen; retries and remote confirmation prevent echo', async () => {
  const storage = temporaryStore();
  const target = waEvent('RETRY');
  storage.store.appendEvent(target); storage.store.appendEvent(mark(target.id));
  storage.store.close();
  const store = new JournalStore(storage.directory), live = new LiveFeed();
  try {
    const calls: string[] = [];
    await flushReads(store, live, 'whatsapp', 'pl', async e => { calls.push(e.id); throw new Error('offline'); });
    assert.deepEqual(store.readSync.pending('whatsapp', 'pl', 50), [target.id]);
    assert.deepEqual(store.readSync.pending('whatsapp', 'by', 50), []);
    await flushReads(store, live, 'whatsapp', 'pl', async e => { calls.push(e.id); return true; });
    await flushReads(store, live, 'whatsapp', 'pl', async e => { calls.push(e.id); return true; });
    assert.deepEqual(calls, [target.id, target.id]);
    assert.ok(store.getEvent(remoteReadId(target.id)));
  } finally { store.close(); rmSync(storage.directory, { recursive: true, force: true }); }
});

test('Telegram native inbox watermark and explicit outbound read use correct account and message number', async () => {
  const tg = fakeTg(), f = await fixture({ telegramUser: { factory: tg.factory } });
  try {
    await waitFor(() => tg.apis.length > 0);
    const api = tg.last(); api.state({ _: 'authorizationStateReady' });
    await waitFor(() => f.store.status.get('telegram_user_pl')?.state === 'ok');
    for (const n of [10, 11]) api.emit({ _: 'updateNewMessage', message: { id: n * SHIFT, chat_id: 501, sender_id: { _: 'messageSenderUser', user_id: 501 }, date: Math.floor(Date.now()/1000), content: { _: 'messageText', text: { text: 'Example' } } } });
    const first = tgId('pl', '501', 10), second = tgId('pl', '501', 11);
    await waitFor(() => Boolean(f.store.getEvent(first) && f.store.getEvent(second)));
    assert.equal(api.of('viewMessages').length, 0);
    api.emit({ _: 'updateChatReadInbox', chat_id: 501, last_read_inbox_message_id: 10 * SHIFT });
    await waitFor(() => Boolean(f.store.getEvent(remoteReadId(first))));
    assert.equal(f.store.getEvent(remoteReadId(second)), undefined);
    assert.equal((await post(f, mark(second))).status, 201);
    await waitFor(() => Boolean(f.store.getEvent(remoteReadId(second))));
    assert.deepEqual(api.of('viewMessages').map(r => [r.chat_id, r.message_ids, r.force_read]), [[501, [11 * SHIFT], true]]);
  } finally { await f.stop(); }
});

test('WhatsApp distinguishes an incoming read from an outgoing receipt, including read before ingest', async () => {
  const wa = fakeWa(), f = await fixture({ whatsapp: { accounts: ['pl'], factory: wa.factory } });
  try {
    await waitFor(() => wa.sockets.length > 0); const socket = wa.last(); socket.emitUpdate({ connection: 'open' });
    const key = (id: string) => ({ id, remoteJid: '48500000001@s.whatsapp.net', fromMe: false });
    const keys = incomingReads([{ key: key('A'), update: { status: 4 } }, { key: { ...key('B'), fromMe: true }, update: { status: 4 } }]);
    assert.deepEqual(keys, [key('A')]);
    socket.emitReads(keys);
    await socket.emitMessages(['A','B'].map(id => ({ key: key(id), message: { conversation: 'Example' }, messageTimestamp: Math.floor(Date.now()/1000) })));
    assert.ok(f.store.getEvent(remoteReadId(waId('pl', false, 'A'))));
    assert.equal(socket.readKeys.length, 0);
    assert.equal((await post(f, mark(waId('pl', false, 'B')))).status, 201);
    await waitFor(() => socket.readKeys.length === 1);
    assert.deepEqual(socket.readKeys, [key('B')]);
    await waitFor(() => Boolean(f.store.getEvent(remoteReadId(waId('pl', false, 'B')))));
  } finally { await f.stop(); }
});

test('IMAP seen flags are imported and an explicit mark writes only the matching mail', async () => {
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
    await waitFor(() => Boolean(f.store.getEvent(remoteReadId(id(a.messageId)))));
    assert.equal(box.marked.length, 0);
    await post(f, mark(id(b.messageId)));
    await waitFor(() => b.seen === true);
    assert.deepEqual(box.marked, [b.messageId]);
  } finally { await f.stop(); }
});

test('phone read reports may only mark existing incoming SMS, and clear repeats exactly', async () => {
  const f = await fixture();
  try {
    const body = { direction: 'in', number: '+48500000001', sent_at: Date.now(), text: 'Example' };
    const a = await (await f.phoneRequest('/api/phone/sms', body)).json() as { id: string };
    const b = await (await f.phoneRequest('/api/phone/sms', { ...body, text: 'Second' })).json() as { id: string };
    const own = await (await f.phoneRequest('/api/phone/sms', { ...body, direction: 'out' })).json() as { id: string };
    const live = new LiveFeed();
    const notices = new ChatNotices({ store: f.store, live, send: () => {}, quiet: () => ({ on: false, from: '22:00', to: '08:00', tz: 'UTC' }) });
    live.publish(f.store.getEvent(a.id)!); live.publish(f.store.getEvent(b.id)!);
    assert.equal((await f.phoneRequest('/api/phone/sms-read', { ids: [b.id, own.id] })).status, 200);
    live.publish(f.store.getEvent(remoteReadId(b.id))!);
    assert.equal(notices.unread, 1);
    assert.equal(f.store.getEvent(remoteReadId(own.id)), undefined);
    await f.phoneRequest('/api/phone/sms-read', { ids: [a.id] });
    live.publish(f.store.getEvent(remoteReadId(a.id))!);
    assert.equal(notices.unread, 0);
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
