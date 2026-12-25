// An executor of a given task sees the client's correspondence in the task's window and answers through the owner's channel the owner
// opened (design 2026-12-25-tasks-app-manager, stage 2). Over real HTTP; made-up names and numbers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import type { JournalEvent } from '../src/contracts/validate.ts';
import { world, taskEvent, textEvent } from './shareworld.ts';

type Any = Record<string, any>;
const CHAT = '555000111';
const incoming = (text: string, ts = new Date().toISOString(), kind = 'text'): JournalEvent => ({ id: randomUUID(), schema_version: 1, source: 'telegram', author: `contact:tg:by:${CHAT}`, ts, kind,
  payload: { ...(text ? { text } : {}), data: { telegram: { account: 'by', chat_id: CHAT, chat_type: 'private', chat_title: 'Иван Тестов', from_id: CHAT, from_name: 'Иван', message_id: Math.floor(Math.random() * 1e6) + 1, sent_at: ts } } } } as JournalEvent);

test('the executor sees the client in the task\'s window; others do not; a task with no chat has no client', () => world(async (w) => {
  const anna = await w.person('Анна');
  const petr = await w.person('Пётр');
  const old = randomUUID();
  await w.owner.put(taskEvent(old, { op: 'create', title: 'Прошлый ремонт', status: 'todo', roles: { author: 'me', executors: ['me'], members: [`tg:${CHAT}`] } }));
  w.store.appendEvent(incoming('Спасибо за прошлый ремонт', new Date(Date.now() - 3 * 86_400_000).toISOString()));
  await w.owner.change(old, { status: 'done' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const id = await w.give(w.owner, anna, 'Камера не работает', { roles: { author: 'me', executors: ['me'], members: [`tg:${CHAT}`] } });
  await anna.change(id, { share_set: [{ user: anna.id, state: 'accepted' }] });
  const message = incoming('Камера снова не работает');
  w.store.appendEvent(message); w.live.publish(w.store.getEvent(message.id)!);
  const seen = (await anna.shared()).tasks.find((task: Any) => task.id === id)!;
  assert.deepEqual(seen.client.messages.map((item: Any) => item.text), ['Камера снова не работает'], 'what came before the previous task closed is not hers');
  assert.equal(seen.client.can_reply, false);
  assert.equal(seen.client.why, 'Ответить через этот канал может только владелец');
  assert.ok(!(await petr.shared()).tasks.some((task: Any) => task.client));
  const bare = await w.give(w.owner, petr, 'Без клиента');
  assert.equal((await petr.shared()).tasks.find((task: Any) => task.id === bare)!.client, undefined);
  assert.ok((await w.told()).some((line) => line === 'Анна ← Клиент · Камера не работает | Камера снова не работает'), 'the client\'s new message rings the executor');
}));

test('the owner\'s notes in the chat, deleted messages and an offer not taken stay out; a closed task is answered by no one, the words come back', () => world(async (w) => {
  const anna = await w.person('Анна');
  const id = await w.give(w.owner, anna, 'Камера не работает', { roles: { author: 'me', executors: ['me'], members: [`tg:${CHAT}`] } });
  const first = incoming('Камера не работает');
  w.store.appendEvent(first);
  const note: JournalEvent = { ...textEvent('клиент тянет с оплатой, скидку не давать', { written_in: 'chat', continuation: { target: first.id, on: true } }) };
  await w.owner.put(note);
  const gone = incoming('Ошибся чатом');
  w.store.appendEvent(gone);
  await w.owner.put({ ...textEvent(''), kind: 'correction', payload: { ref: { type: 'event', id: gone.id }, data: { op: 'delete' } } } as JournalEvent);
  assert.equal((await anna.shared()).tasks[0]!.client, undefined, 'offered, not taken: the client is not hers yet');
  await anna.change(id, { share_set: [{ user: anna.id, state: 'accepted' }] });
  assert.deepEqual((await anna.shared()).tasks[0]!.client.messages.map((item: Any) => item.text), ['Камера не работает'], 'no note of the owner, no deleted message');
  w.reply.value = { telegram_by: { reply: true, sign: false } };
  await w.owner.change(id, { status: 'done' }); // her «Готово» would go to the owner's check first
  const late = await anna.put(textEvent('Поздно', { comment: { task: id, shared: true, client: true } }));
  assert.equal(late.status, 410, 'refused for good: the device keeps the words and stops sending');
  assert.match(late.body.error, /Задача закрыта/);
}));

test('an answer goes through the channel the owner opened, once, as the owner\'s reply in her name; not when closed or not hers', () => world(async (w) => {
  const anna = await w.person('Анна');
  const id = await w.give(w.owner, anna, 'Камера не работает', { roles: { author: 'me', executors: ['me'], members: [`tg:${CHAT}`] } });
  await anna.change(id, { share_set: [{ user: anna.id, state: 'accepted' }] });
  w.store.appendEvent(incoming('Когда приедете?'));
  const answer = textEvent('Завтра в 10:00', { comment: { task: id, shared: true, client: true } });
  assert.equal((await anna.put(answer)).status, 410, 'no channel opened: refused for good, not kept to be sent later');
  w.reply.value = { telegram_by: { reply: true, sign: true } };
  assert.equal((await anna.put(answer)).status, 201);
  assert.equal((await anna.put(answer)).status, 201, 'a retry');
  const sent = w.store.getEvent(answer.id)!;
  assert.deepEqual([sent.author, sent.payload.text, (sent.payload.data!.outbound as Any).connector, (sent.payload.data!.outbound as Any).chat_id, (sent.payload.data!.outbound as Any).by],
    ['me', 'Завтра в 10:00\n— Анна', 'telegram_by', CHAT, `user:${anna.id}`]);
  assert.equal(w.store.triage.comments(id).length, 0, 'not a comment of the task');
  assert.deepEqual((await anna.shared()).tasks[0]!.client.messages.at(-1).from, 'me', 'her own answer is hers');
  await w.owner.change(id, { roles: { executors: ['me'] }, share_set: [{ user: anna.id, state: 'revoked' }] });
  assert.equal((await anna.put(textEvent('Ещё', { comment: { task: id, shared: true, client: true } }))).status, 410, 'taken back: not hers');
}));
