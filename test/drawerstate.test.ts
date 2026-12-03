// Tests drawer modes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { panelMode, modePress, TODAY_VIEW } from '../web/drawer.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxShortcuts } from '../web/viewpanel.js';

// The left panel's mode, kept on the device (design 2026-11-21).
test('panel mode: the stored value or tasks', () => {
  assert.equal(panelMode('contacts'), 'conversations', 'the old standalone directory moves into Chat');
  assert.equal(panelMode('notes'), 'notes');
  assert.equal(panelMode('tasks'), 'tasks');
  assert.equal(panelMode(null), 'tasks');
  assert.equal(panelMode('conversations'), 'conversations');
  assert.equal(panelMode('unknown'), 'tasks');
});

// The switch at the foot of the panel (owner, 2026-12-03): one press shows the mode, one more opens its default.
test('a press on the pressed button of a wide screen opens the default; any other press shows the mode', () => {
  assert.equal(modePress('tasks', 'conversations', true), 'show');
  assert.equal(modePress('conversations', 'conversations', true), 'default');
  assert.equal(modePress('tasks', 'tasks', true), 'default');
  assert.equal(modePress('tasks', 'tasks', false, false), 'open');
  assert.equal(modePress('tasks', 'tasks', false, true), 'close');
  assert.equal(modePress('tasks', 'notes', false, true), 'show');
  assert.equal(modePress('notes', 'notes', true), 'default');
});

test('a hidden panel opens its selected section too; switching an overlay never opens a default', () => {
  for (const shown of ['tasks', 'notes', 'conversations']) for (const pressed of ['tasks', 'notes', 'conversations']) {
    assert.equal(modePress(shown, pressed, false, false), 'open');
    assert.equal(modePress(shown, pressed, false, true), shown === pressed ? 'close' : 'show');
    assert.equal(modePress(shown, pressed, true, true), shown === pressed ? 'default' : 'show');
  }
});

test('the default of «Задачи» is the box «Сегодня», the same view as its row in the panel', () => {
  const row = boxShortcuts([], { now: new Date(), projects: [], people: [] }).find((item: any) => item.id === 'today');
  assert.deepEqual({ ...TODAY_VIEW }, row.view);
});
