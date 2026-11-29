// Tests drawer modes and recent-message ordering.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { panelMode } from '../web/drawer.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { recentTasks } from '../web/drawerrecent.js';

// The left panel's mode, kept on the device (design 2026-11-21).
test('panel mode: the stored value or tasks', () => {
  assert.equal(panelMode('contacts'), 'contacts');
  assert.equal(panelMode('tasks'), 'tasks');
  assert.equal(panelMode(null), 'tasks');
  assert.equal(panelMode('conversations'), 'conversations');
  assert.equal(panelMode('unknown'), 'tasks');
});

test('recent tasks use the newest linked message and ignore deleted messages', () => {
  const tasks = [
    { id: 'a', title: 'Доставка', updated: '2026-11-29T15:00:00Z' },
    { id: 'b', title: 'Замер', updated: '2026-11-29T10:00:00Z' },
    { id: 'c', title: 'Встреча' },
  ];
  const message = (id: string, ts: string, taskIds: string[], deleted = false) => ({ id, deleted, taskIds, event: { ts } });
  const views = [
    message('m1', '2026-11-29T09:00:00Z', ['a', 'b']),
    message('m2', '2026-11-29T11:00:00Z', ['b']),
    message('m3', '2026-11-29T16:00:00Z', ['a'], true),
  ];
  assert.deepEqual(recentTasks(tasks, views, 3).map((item: { id: string }) => item.id), ['b', 'a']);
  assert.deepEqual(recentTasks(tasks, views, 1).map((item: { id: string }) => item.id), ['b']);
});
