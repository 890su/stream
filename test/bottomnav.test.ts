// Checks which section the bottom navigation lights (review 2026-12-01, step 2).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { navActive, NAV } from '../web/bottomnav.js';

test('four sections; a panel over the centre wins, then the view', () => {
  assert.deepEqual(NAV.map((item: any) => item.title), ['Чат', 'Задачи', 'План', 'Контакты']);
  assert.equal(navActive({ mode: 'home' }), 'home');
  assert.equal(navActive({ mode: 'conversations' }), 'home');
  assert.equal(navActive({ mode: 'feed' }), 'home');
  assert.equal(navActive({ mode: 'tasks' }), 'tasks');
  assert.equal(navActive({ mode: 'now' }), 'tasks');
  assert.equal(navActive({ mode: 'notes' }), 'tasks'); // «Заметки» is a list of the Задачи section
  assert.equal(navActive({ mode: 'tasks', planner: true }), 'plan');
  assert.equal(navActive({ mode: 'home', drawerOpen: true, drawerMode: 'contacts', planner: true }), 'contacts');
  assert.equal(navActive({ mode: 'tasks', drawerOpen: true, drawerMode: 'tasks' }), 'tasks'); // the filters belong to Задачи
});
