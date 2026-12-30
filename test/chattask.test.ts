import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { latestTask, chosenTasks } from '../web/chattask.js';

// The selected task of an open chat (docs/plans/2026-12-30-chat-section-design.md): by default the task of the
// latest message; a task the owner chose, or came with from another chat of it, stays chosen while it is open.
const views = [{ id: 'm1' }, { id: 'm2' }, { id: 'm3', deleted: true }, { id: 'm4' }];
const conversation = { key: 'tel:+48500000001', views };
const task = (id: string, messages: string[], extra = {}) => ({ id, title: id, status: 'todo', messages, ...extra });

test('the task of the latest message is chosen by default', () => {
  const list = [task('a', ['m1']), task('b', ['m2', 'm4']), task('c', [])];
  assert.equal(latestTask(conversation, list)?.id, 'b');
  assert.equal(latestTask(conversation, [task('c', []), task('d', ['m3'])])?.id, 'c', 'a deleted message counts for nothing; else the first');
  assert.equal(latestTask(conversation, []), null);
});

test('a chosen task leads the list; one closed or gone falls back to the default', () => {
  const list = [task('a', ['m1']), task('b', ['m4'])];
  const all = [...list, task('x', [], { status: 'done' }), task('y', [])];
  assert.deepEqual(chosenTasks(conversation, list, all, null).map((item: any) => item.id), ['b', 'a']);
  assert.deepEqual(chosenTasks(conversation, list, all, 'a').map((item: any) => item.id), ['a', 'b']);
  assert.deepEqual(chosenTasks(conversation, list, all, 'x').map((item: any) => item.id), ['b', 'a'], 'a closed task is not kept');
  assert.deepEqual(chosenTasks(conversation, list, all, 'gone').map((item: any) => item.id), ['b', 'a']);
  assert.deepEqual(chosenTasks(conversation, list, all, 'y').map((item: any) => item.id), ['y', 'a', 'b'], 'the task I came with, even when this chat does not hold it');
  assert.deepEqual(chosenTasks(conversation, [], all, null), []);
});
