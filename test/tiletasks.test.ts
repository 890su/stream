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
