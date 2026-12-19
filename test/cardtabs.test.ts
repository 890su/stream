// Checks the task card's one row of tabs (owner, 2026-12-19, variant A of docs/plans/2026-12-19-task-card-v2-design.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { cardTabKeys, tabOfFold, foldOfTab, openingFold, writesHere, CARD_TABS } from '../web/cardtabs.js';

test('a phone has all four tabs, a wide centre leaves «Задача» to the right panel, the tasks app has no «Переписка»', () => {
  assert.deepEqual(cardTabKeys({}), ['page', 'talk', 'process', 'log']);
  assert.deepEqual(cardTabKeys({ part: 'talk' }), ['talk', 'process', 'log']);
  assert.deepEqual(cardTabKeys({ part: 'page' }), []);
  assert.deepEqual(cardTabKeys({ part: 'side' }), ['page', 'process', 'log']);
  assert.deepEqual(cardTabKeys({ chats: false }), ['page', 'process', 'log']);
  assert.ok(Object.values(CARD_TABS).every((tab: any) => tab.icon && tab.title), 'every tab is an icon with its name for the tooltip');
});

test('the fold is the tab; a tab the part has not gives way to its first', () => {
  assert.equal(tabOfFold(null, ['page', 'talk', 'process', 'log']), 'talk');
  assert.equal(tabOfFold('page', ['talk', 'process', 'log']), 'talk', 'a wide centre shows the talk, «Задача» stands at the right');
  assert.equal(tabOfFold(null, ['page', 'process', 'log']), 'page', 'no chats: the page');
  assert.equal(foldOfTab('talk'), null);
  assert.equal(foldOfTab('process'), 'process');
});

test('a task opens on its talk from a chat, else on the tab last open for it, else «Задача»; the input writes on two tabs', () => {
  assert.equal(openingFold({ remembered: 'log', fromChat: true }), null);
  assert.equal(openingFold({ remembered: 'process' }), 'process');
  assert.equal(openingFold({ remembered: null }), null);
  assert.equal(openingFold({ remembered: undefined }), 'page');
  assert.deepEqual(['page', 'talk', 'process', 'log'].filter(writesHere), ['talk', 'process']);
});
