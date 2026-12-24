import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskWriter, writeActions } from '../web/quickwrite.js';

// The field of a task's window (owner, 2026-12-24). Tasks are made up.
const ids = (task: object) => writeActions(task).map((action: any) => action.id);

test('words become a subtask, work or a note; no subtasks at the deepest level', () => {
  assert.deepEqual(ids({ depth: 1 }), ['step', 'work', 'note']);
  assert.deepEqual(ids({ depth: 3 }), ['work', 'note']);
  assert.equal(writeActions({ depth: 1 }, ['Анна']).at(-1).label, 'Комментарий — увидит Анна');
});

test('a subtask is a line of the task with «Вернуть»; a failure keeps the words', async () => {
  const sent: any[] = [];
  const said: any[] = [];
  const deps = { notify: (text: string, action: any) => said.push({ text, action }), comment: async () => null, work: async () => true };
  const writer = taskWriter({ ...deps, queue: async (entry: any) => { sent.push(entry.event.payload.data.task); } });
  assert.equal(await writer.step({ id: 't' }, '  Купить \n кабель '), true);
  assert.equal(sent[0].items_add[0].text, 'Купить кабель');
  await said[0].action.run();
  assert.deepEqual(sent[1].items_remove, [sent[0].items_add[0].id]);
  assert.equal(await writer.note({ id: 't' }, 'x'), false);
  assert.equal(await taskWriter({ ...deps, queue: async () => { throw new Error('нет'); } }).step({ id: 't' }, 'x'), false);
});
