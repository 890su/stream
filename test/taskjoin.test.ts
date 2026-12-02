// «+» in a conversation's line of interlocutors: a contact joins the conversation's task (fictional data).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { joinTask } from '../web/taskjoin.js';

function world(members: string[] = ['tg:501']) {
  const task: any = { id: 't', title: 'Склад', roles: { author: 'me', members } };
  const toasts: any[] = [];
  const saved: any[] = [];
  const ctx = {
    taskId: 't', name: 'Пётр Пробный', reachable: true, task: () => task,
    save: async (_id: string, change: any) => { saved.push(change); task.roles = { ...task.roles, ...change.roles }; return true; },
    notify: (text: string, action?: any) => toasts.push({ text, action }),
  };
  return { task, toasts, saved, ctx };
}

test('the contact joins as a plain participant; «Вернуть» takes exactly them out', async () => {
  const { task, toasts, ctx } = world();
  assert.equal(await joinTask({ ...ctx, party: 'tg:502' }), true);
  assert.deepEqual(task.roles, { author: 'me', members: ['tg:501', 'tg:502'] });
  assert.equal(toasts[0].text, 'В задаче «Склад»: Пётр Пробный');
  task.roles.members.push('tg:503'); // someone added meanwhile stays
  await toasts[0].action.run();
  assert.deepEqual(task.roles.members, ['tg:501', 'tg:503']);
});

test('somebody already in the task is not added twice; a contact with nowhere to write is said so', async () => {
  const one = world();
  assert.equal(await joinTask({ ...one.ctx, party: 'tg:501' }), false);
  assert.equal(one.saved.length, 0);
  const two = world([]);
  await joinTask({ ...two.ctx, party: 'tel:+48600100999', reachable: false });
  assert.equal(two.toasts[0].text, 'В задаче «Склад»: Пётр Пробный — переписки пока нет, в строке не появится');
});
