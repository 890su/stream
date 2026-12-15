// A task given to several people of the tasks app (tasks app design, stage 3): «кто первый» and «вместе» over real HTTP; the window's
// changes and «Каждому своя» as pure functions. Made-up people and tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { giveChange, eachCopy, sharePart, takeBackOne } from '../web/given.js';
import { taskEvent, world, type Any } from './shareworld.ts';

const answer = (user: string, state: string, reason?: string) => ({ share_set: [{ user, state, ...(reason ? { reason } : {}) }] });
async function giveMany(w: Any, people: Any[], mode: string): Promise<string> {
  const id = randomUUID();
  await w.owner.put(taskEvent(id, { op: 'create', title: 'Смонтировать стойку', status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] } }));
  const given = await w.owner.change(id, { share: { mode, client: null }, share_set: people.map((person) => ({ user: person.id, state: 'offered' })),
    roles: { executors: mode === 'first' ? [] : people.map((person) => `user:${person.id}`), controller: 'me' }, status: 'todo' });
  assert.equal(given.status, 201, given.body?.error);
  return id;
}

test('«кто первый»: both see it, the first who accepts takes it, the other loses it with who took it', () => world(async (w) => {
  const anna = await w.person('Анна');
  const petr = await w.person('Пётр');
  const id = await giveMany(w, [anna, petr], 'first');
  assert.deepEqual((await w.told()).sort(), ['Анна ← Олег: новая задача | Смонтировать стойку', 'Пётр ← Олег: новая задача | Смонтировать стойку']);
  const seen = (await anna.shared()).tasks[0]!;
  assert.deepEqual([seen.given.mode, seen.given.others], ['first', 1]);

  assert.equal((await petr.change(id, answer(petr.id, 'accepted'))).status, 201);
  assert.deepEqual((await w.told()).sort(), ['Анна ← Задачу взял Пётр | Смонтировать стойку', 'Олег ← Пётр: принято | Смонтировать стойку']);
  assert.deepEqual((await anna.shared()).tasks, [], 'the one who did not take it no longer sees it');
  assert.equal((await anna.change(id, answer(anna.id, 'accepted'))).status, 410);
  const last = w.store.triage.taskEvents(id).at(-1)!.payload.data!.task as Any;
  assert.deepEqual(last.roles.executors, [`user:${petr.id}`]);
}));

test('«вместе»: each answers for themselves; one refusing leaves the task with the other, not with the keeper', () => world(async (w) => {
  const anna = await w.person('Анна');
  const petr = await w.person('Пётр');
  const id = await giveMany(w, [anna, petr], 'together');
  await w.told();
  await anna.change(id, answer(anna.id, 'accepted'));
  await petr.change(id, answer(petr.id, 'accepted'));
  await petr.change(id, answer(petr.id, 'declined', 'заболел'));
  assert.ok((await w.told()).includes('Олег ← Пётр: отказ | Смонтировать стойку — заболел'));
  const task = (await anna.shared()).tasks[0]!;
  assert.equal(task.status, 'todo', 'still in work, not back in the keeper\'s «Входящие»');
  const last = w.store.triage.taskEvents(id).at(-1)!.payload.data!.task as Any;
  assert.deepEqual(last.roles.executors, [`user:${anna.id}`]);
  await anna.change(id, { status: 'done' });
  assert.equal((await anna.shared()).tasks[0]!.status, 'review', 'under control the work goes for checking');
}));

test('the window writes several people and the way; «каждому своя» is a copy for each; «Забрать» takes back from one', () => {
  const task = { id: 't', title: 'Стойка', status: 'inbox', note: 'этаж 2', due: '2026-12-20', items: [{ id: 'a', text: 'Кабель', done: true }], roles: { executors: ['me'] }, share: null };
  const first = giveChange(task, ['a1', 'b2'], null, 'first');
  assert.deepEqual([first.share.mode, first.roles.executors, first.share_set.map((item: Any) => item.state), first.status], ['first', [], ['offered', 'offered'], 'todo']);
  assert.deepEqual(giveChange(task, ['a1', 'b2'], null, 'together').roles.executors, ['user:a1', 'user:b2']);
  assert.equal(giveChange(task, 'a1').share.mode, 'one');
  const copy = eachCopy(task, 'b2', { name: 'Клиент' }, () => 'new');
  assert.deepEqual([copy.op, copy.title, copy.note, copy.due, copy.items_add, copy.roles.executors, copy.share, copy.share_set],
    ['create', 'Стойка', 'этаж 2', '2026-12-20', [{ id: 'new', text: 'Кабель' }], ['user:b2'], { mode: 'one', client: { name: 'Клиент' } }, [{ user: 'b2', state: 'offered' }]]);
  const shared = { ...task, roles: { executors: ['user:a1', 'user:b2'] }, share: { mode: 'together', people: [{ user: 'a1', state: 'accepted' }, { user: 'b2', state: 'offered' }] } };
  assert.match(sharePart(shared), /вместе, принято 1$/);
  assert.deepEqual(takeBackOne(shared, 'b2'), { op: 'update', share_set: [{ user: 'b2', state: 'revoked' }], roles: { executors: ['user:a1'] } });
  assert.deepEqual(takeBackOne({ ...shared, share: { mode: 'together', people: [{ user: 'a1', state: 'accepted' }] } }, 'a1').roles, { executors: ['me'], controller: null });
});
