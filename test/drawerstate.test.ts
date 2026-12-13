// Tests drawer modes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { panelMode, modePress, sectionMode, TODAY_VIEW } from '../web/drawer.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxShortcuts } from '../web/viewpanel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { panelForView } from '../web/panelnav.js';

test('panel follows the active section and starts with chats on the home screen', () => {
  assert.equal(panelMode('contacts'), 'conversations', 'the old standalone directory moves into Chat');
  assert.equal(panelMode('notes'), 'notes');
  assert.equal(panelMode('tasks'), 'tasks');
  assert.equal(panelMode(null), 'conversations');
  assert.equal(panelMode('conversations'), 'conversations');
  assert.equal(panelMode('unknown'), 'conversations');
  assert.deepEqual(['home', 'conversations', 'tasks', 'now', 'notes', 'feed', 'home'].map(panelForView),
    ['conversations', 'conversations', 'tasks', 'tasks', 'notes', 'tasks', 'conversations']);
});

// Section buttons (owner, 2026-12-06): another section opens its default in the centre at once; the section in front
// keeps its view, and its button opens the overlay panel, then closes it.
test('a press on another section opens its default, with no panel, docked or not, open or not', () => {
  for (const current of ['tasks', 'notes', 'conversations', 'plan']) for (const pressed of ['tasks', 'notes', 'conversations']) {
    if (current === pressed) continue;
    for (const shown of ['tasks', 'notes', 'conversations']) for (const docked of [true, false]) for (const open of [true, false]) {
      assert.equal(modePress(current, shown, pressed, docked, open), 'default', `${current} → ${pressed}`);
    }
  }
});

test('the section in front: an overlay opens on the first press and closes on the second, never the default', () => {
  assert.equal(modePress('tasks', 'tasks', 'tasks', false, false), 'open');
  assert.equal(modePress('tasks', 'notes', 'tasks', false, false), 'open', 'the panel opens on the section in front');
  assert.equal(modePress('conversations', 'conversations', 'conversations', false, true), 'close');
  assert.equal(modePress('notes', 'tasks', 'notes', false, true), 'show');
});

test('the section in front on a docked panel shows it and otherwise stays', () => {
  assert.equal(modePress('tasks', 'tasks', 'tasks', true), 'stay');
  assert.equal(modePress('tasks', 'notes', 'tasks', true), 'show');
});

test('the section of the bottom bar reads as a panel mode', () => {
  assert.equal(sectionMode('home'), 'conversations');
  assert.equal(sectionMode('tasks'), 'tasks');
  assert.equal(sectionMode('plan'), 'plan');
});

test('the default of «Задачи» is the box «Сегодня», the same view as its row in the panel', () => {
  const row = boxShortcuts([], { now: new Date(), projects: [], people: [] }).find((item: any) => item.id === 'today');
  assert.deepEqual({ ...TODAY_VIEW }, row.view);
});
