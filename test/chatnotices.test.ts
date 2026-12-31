// New messages of private chats ring the owner's phone, again while unread; the icon carries the count of such chats.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatNotices, type ChatNotice } from '../src/push/chatnotices.ts';
import { LiveFeed } from '../src/server/live.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { readNotices } from '../web/appbadge.js';

const T0 = Date.parse('2026-12-19T12:00:00Z');
function world() {
  let now = T0;
  const events = new Map<string, JournalEvent>();
  const live = new LiveFeed();
  const sent: ChatNotice[] = [];
  const cancelled: string[] = [];
  let quiet = { on: false, from: '22:00', to: '08:00', tz: 'UTC' };
  const notices = new ChatNotices({ store: { getEvent: (id: string) => events.get(id), readSync: { isRead: () => false } } as never, live, send: (notice) => sent.push(notice), quiet: () => quiet, cancel: (id) => cancelled.push(id), now: () => now });
  let n = 0;
  const add = (event: Partial<JournalEvent> & { payload: JournalEvent['payload'] }) => {
    const at = new Date(now).toISOString();
    const full = { id: `e${++n}`, ts: at, received_at: at, source: 'telegram', author: 'name:x', kind: 'text', ...event } as JournalEvent;
    events.set(full.id, full);
    live.publish(full);
    return full;
  };
  const tg = (chat: string, text: string, extra: Record<string, unknown> = {}) => add({ payload: { text, data: { telegram: { account: 'by', chat_id: chat, chat_type: 'private', chat_title: `Чат ${chat}`, ...extra } } } as never });
  return { notices, sent, cancelled, add, tg, tick: (minutes: number) => { now += minutes * 60_000; notices.tick(); }, setQuiet: (on: boolean) => { quiet = { ...quiet, on, from: '00:00', to: '23:59' }; } };
}

test('a private message rings at once and after 1, 3, 7, 15 and 30 minutes, then stops', () => {
  const w = world();
  const message = w.tg('1', 'Привет, когда приедешь?');
  assert.equal(w.sent.length, 1);
  assert.deepEqual(w.sent[0], { title: 'Чат 1 · Telegram', body: 'Привет, когда приедешь?', tag: 'chat:tg:1', chat: 'tg:1', message: message.id, badge: 1, urgent: false });
  for (const minutes of [1, 2, 4, 8, 15]) w.tick(minutes);
  assert.equal(w.sent.length, 6);
  assert.ok(w.sent.slice(1).every((notice) => notice.body.startsWith('Не прочитано:') && notice.urgent));
  w.tick(60);
  assert.equal(w.sent.length, 6, 'no more after 30 minutes');
  assert.equal(w.notices.unread, 1, 'still unread on the icon');
});

test('reading, archiving or answering the newest message stops the repeats; an older read does not', () => {
  const w = world();
  const first = w.tg('1', 'раз');
  w.tick(0.5);
  w.tg('1', 'два');
  w.add({ kind: 'correction', author: 'me', payload: { ref: { id: first.id }, data: { op: 'read' } } } as never);
  w.tick(1);
  assert.equal(w.sent.length, 3, 'read up to the first only: the second still rings');
  const second = w.tg('2', 'другой чат');
  w.add({ kind: 'correction', author: 'me', payload: { ref: { id: second.id }, data: { op: 'archive' } } } as never);
  w.add({ author: 'me', payload: { text: 'сейчас', data: { outbound: { connector: 'telegram_by', chat_id: '1', chat_title: 'Чат 1' } } } } as never);
  assert.equal(w.notices.unread, 0);
  const before = w.sent.length;
  w.tick(10);
  assert.equal(w.sent.length, before);
});

test('a read boundary clears its chat up to that message; another account of the same person keeps ringing', () => {
  const w = world();
  const first = w.tg('1', 'раз');
  w.tick(0.5);
  const second = w.tg('1', 'два');
  w.tg('1', 'с другого аккаунта', { account: 'pl' });
  w.add({ kind: 'correction', author: 'system', source: 'system', payload: { ref: { id: first.id }, data: { op: 'read_up_to' } } } as never);
  assert.equal(w.notices.unread, 1, 'the second and the other account still wait');
  w.add({ kind: 'correction', author: 'me', source: 'app', payload: { ref: { id: second.id }, data: { op: 'read_up_to' } } } as never);
  assert.equal(w.notices.unread, 1, 'the message in the other account still waits');
  const before = w.sent.length;
  w.tick(1);
  assert.equal(w.sent.length, before + 1);
  assert.equal(w.sent.at(-1)?.body, 'Не прочитано: с другого аккаунта');
});

test('Viber read on the phone (the bridge\'s boundary, 2026-12-31) takes its notice off the phone', () => {
  const w = world();
  const message = w.add({ source: 'viber', author: 'contact:viber:+375290000001', payload: { text: 'Добрый день', data: { viber: { chat: 'Пётр', phone: '+375290000001' } } } } as never);
  assert.equal(w.sent.length, 1, 'a private Viber message rings');
  w.add({ kind: 'correction', author: 'system', source: 'system', payload: { ref: { id: message.id }, data: { op: 'read_up_to' } } } as never);
  assert.deepEqual(w.cancelled, [message.id]);
  assert.equal(w.notices.unread, 0);
  w.tick(5);
  assert.equal(w.sent.length, 1, 'no repeats');
});

test('groups, my own messages, letters and history read back do not ring; quiet hours skip repeats', () => {
  const w = world();
  w.add({ payload: { text: 'в группе', data: { telegram: { account: 'by', chat_id: '-5', chat_type: 'group', chat_title: 'Группа' } } } } as never);
  w.add({ payload: { text: 'письмо', data: { email: { account: 'email_a', address: 'a@example.com', subject: 'x' } } } } as never);
  w.add({ ts: new Date(T0 - 3_600_000).toISOString(), payload: { text: 'старое', data: { viber: { chat: 'Анна', phone: '+48500000001' } } } } as never);
  assert.equal(w.sent.length, 0);
  w.add({ kind: 'photo', payload: { text: '', data: { viber: { chat: 'Анна', phone: '+48500000001' } } } } as never);
  assert.deepEqual([w.sent[0]?.title, w.sent[0]?.body, w.sent[0]?.chat], ['Анна · Viber', '📷 Фото', 'tel:+48500000001']);
  w.setQuiet(true);
  w.tick(1);
  assert.equal(w.sent.length, 1, 'a repeat in the quiet hours is skipped');
});

test('the open app takes away the notices of chats read since', () => {
  const unread = new Map([['tg:1', 0], ['tg:2', 3]]);
  assert.deepEqual(readNotices(['chat:tg:1', 'chat:tg:2', 'chat:tg:9', 'remind:t1', undefined], (key: string) => unread.get(key) ?? null), ['chat:tg:1']);
});
