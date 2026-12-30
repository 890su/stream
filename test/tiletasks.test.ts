// The tasks of a conversation tile (owner, 2026-12-02): the tile's own task first, then the others by their latest message in
// the conversation; unconfirmed AI tasks, filed and closed tasks are not listed. Fictional data.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { tileTasks } from '../web/convlist.js';

const view = (id: string) => ({ id, deleted: false, event: { id } });
const task = (id: string, messages: string[], extra: Record<string, unknown> = {}) => ({ id, title: id, status: 'todo', messages, updatedAt: '2026-12-02T10:00:00Z', ...extra });
const conversation = (tasks: unknown[]) => ({ key: 'tg:1', views: ['m1', 'm2', 'm3', 'm4'].map(view), tasks, queue: { pending: [] } });
const ids = (list: Array<{ id: string }>) => list.map((item) => item.id);

test('a tile lists its own task first, then the others by the latest message, the newest first', () => {
  const tasks = [task('old', ['m1']), task('newest', ['m4']), task('middle', ['m2', 'm3'])];
  // All equally urgent: the tile's own task is the first one found; the rest follow by their latest message.
  assert.deepEqual(ids(tileTasks(conversation(tasks))), ['old', 'newest', 'middle']);
});

test('closed, filed and unconfirmed tasks are not the tile\'s tasks', () => {
  const tasks = [task('open', ['m1']), task('done', ['m2'], { status: 'done' }), task('filed', ['m3'], { filed: true }), task('guess', ['m4'], { unconfirmed: true })];
  assert.deepEqual(ids(tileTasks(conversation(tasks))), ['open']);
});

test('no open task gives an empty list', () => {
  assert.deepEqual(tileTasks(conversation([])), []);
});

// Owner, 2026-12-30: a person added to a task without a message of theirs in it — the head of their chat showed the task,
// their tile and «С задачами» did not. The feed gives each chat the head's list (chatlinks.js chatTasks) as `chatTasks`.
test('a tile and «С задачами» show the tasks the chat\'s person has a role in, as the head does', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { listedTasks } = await import('../web/convlist.js');
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { filterConversations } = await import('../web/convfilter.js');
  const roled = task('shared', [], { roles: { members: ['tel:+48500100299'] } });
  const chat = { ...conversation([]), key: 'tel:+48500100299', title: 'Дмитрий', last: '2026-12-30T10:00:00Z', queue: { pending: [], waiting: true, section: 'read' }, chatTasks: [roled] };
  assert.deepEqual(ids(listedTasks(chat)), ['shared']);
  assert.deepEqual(filterConversations([chat], 'tasks').map((item: { key: string }) => item.key), ['tel:+48500100299']);
  assert.deepEqual(ids(listedTasks({ ...chat, chatTasks: undefined })), []); // without it — its messages' tasks, as before
});
