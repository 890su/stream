// The client's correspondence a person of the tasks app sees in a task they do (design 2026-12-25-tasks-app-manager, stage 2): which
// conversations are the client's, from when to when, and where an answer goes. Made-up names and numbers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JournalEvent } from '../src/contracts/validate.ts';
import { clientKeys, clientView, replyRoute, windowOf } from '../src/share/clientchat.ts';

let n = 0;
const at = (day: number, hour = 10) => `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;
const tg = (chat: string, ts: string, text: string, extra: Record<string, unknown> = {}): JournalEvent => ({ id: `m${++n}`, schema_version: 1, source: 'telegram', author: `contact:tg:by:${chat}`, ts, kind: 'text',
  payload: { text, data: { telegram: { account: 'by', chat_id: chat, chat_type: 'private', chat_title: 'Иван Тестов', from_name: 'Иван', message_id: n } } }, ...extra } as JournalEvent);
const mine = (chat: string, ts: string, text: string, by?: string): JournalEvent => ({ id: `m${++n}`, schema_version: 1, source: 'app', author: 'me', ts, kind: 'text',
  payload: { text, data: { outbound: { connector: 'telegram_by', chat_id: chat, chat_title: 'Иван Тестов', ...(by ? { by } : {}) } } } } as JournalEvent);
const task = (id: string, extra: Record<string, unknown>) => ({ id, title: id, status: 'todo', roles: { executors: [], members: [] }, messages: [], createdAt: at(1), ...extra });

test('the client is one conversation: the counterparty\'s, else the chat the task came from, else the only person in it; never a supplier beside', () => {
  const linked = tg('555', at(3), 'Камера не работает');
  const byId = new Map([[linked.id, linked]]);
  const eventOf = (id: string) => byId.get(id);
  assert.deepEqual(clientKeys(task('t1', { roles: { counterparty: 'tel:+48500000009', members: ['tel:+48500000001'] }, messages: [linked.id] }), eventOf), ['tel:+48500000009']);
  assert.deepEqual(clientKeys(task('t2', { roles: { executors: ['user:u1'], members: ['tel:+48500000001', 'name:Сосед', 'me'] }, messages: [linked.id] }), eventOf), ['tg:555'], 'the chat it came from, not the supplier beside it');
  assert.deepEqual(clientKeys(task('t3', { roles: { members: ['tel:+48500000001'] } }), eventOf), ['tel:+48500000001']);
  assert.deepEqual(clientKeys(task('t4', { roles: { members: ['tel:+48500000001', 'tg:777'] } }), eventOf), [], 'two people and nothing to tell the client by: none');
  assert.deepEqual(clientKeys(task('t5', {}), () => undefined), []);
});

test('the window: from the close of the client\'s previous task, to the close of this one; a parallel open task does not cut it', () => {
  const keys = (t: any) => t.keys;
  const now = task('now', { createdAt: at(10), keys: ['tg:555'], counterparty: 'c1' });
  const before = task('before', { status: 'done', doneAt: at(8), keys: ['tg:555'] });
  const sameClient = task('same', { status: 'done', doneAt: at(9), keys: [], counterparty: 'c1' });
  const parallel = task('parallel', { status: 'todo', keys: ['tg:555'] });
  const later = task('later', { status: 'done', doneAt: at(12), createdAt: at(11), keys: ['tg:555'] });
  const other = task('other', { status: 'done', doneAt: at(9, 12), keys: ['tg:777'] });
  assert.deepEqual(windowOf(now, [now, before, sameClient, parallel, later, other], keys), { from: at(9), to: null });
  assert.deepEqual(windowOf({ ...now, status: 'done', doneAt: at(15) }, [now], keys), { from: null, to: at(15) });
});

test('an answer goes where the client wrote last; a file is said in words', () => {
  const messages = [tg('555', at(3), 'Привет'), mine('555', at(3, 11), 'Добрый день'), tg('555', at(4), '', { kind: 'photo' } as never)];
  const route = replyRoute(messages);
  assert.deepEqual(route && { connector: route.connector, chat_id: route.chat_id, last_in: route.last_in }, { connector: 'telegram_by', chat_id: '555', last_in: at(4) });
  assert.equal(replyRoute([mine('555', at(3), 'Только мои')]), null);
  const letter = { id: 'l1', schema_version: 1, source: 'email', author: 'contact:mail:ivan@example.com', ts: at(6), kind: 'text',
    payload: { text: 'Письмо', data: { email: { account: 'email_work', address: 'ivan@example.com', from_name: 'Иван', subject: 'Камера', message_id: '<m1@example.com>' } } } } as unknown as JournalEvent;
  const mail = replyRoute([letter])!;
  assert.deepEqual([mail.connector, mail.subject, mail.in_reply_to], ['email_work', 'Re: Камера', '<m1@example.com>'], 'a letter is answered «Re:» in its thread');
  const view = clientView([...messages, mine('555', at(5), 'Еду', 'user:u1')]);
  assert.deepEqual(view.map((item) => [item.from, item.text, item.media_note ?? null]),
    [['client', 'Привет', null], ['keeper', 'Добрый день', null], ['client', '', '📷 Фото'], ['user:u1', 'Еду', null]]);
});
