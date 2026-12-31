// Checks which section the bottom navigation lights (review 2026-12-01, step 2).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { navActive, NAV, setupBottomNav } from '../web/bottomnav.js';

test('three sections — «Календарь» is a tab of «Задачи» (2026-12-31); a panel over the centre wins, then the view', () => {
  assert.deepEqual(NAV.filter((item: any) => !item.app).map((item: any) => item.title), ['Чат', 'Задачи', 'Заметки']);
  assert.equal(navActive({ mode: 'tasks', calendar: true }), 'calendar');
  assert.equal(navActive({ mode: 'tasks', calendar: true, drawerOpen: true, drawerMode: 'tasks' }), 'tasks');
  assert.equal(navActive({ mode: 'home' }), 'home');
  assert.equal(navActive({ mode: 'conversations' }), 'home');
  assert.equal(navActive({ mode: 'feed' }), 'home');
  assert.equal(navActive({ mode: 'tasks' }), 'tasks');
  assert.equal(navActive({ mode: 'now' }), 'tasks');
  assert.equal(navActive({ mode: 'notes' }), 'notes');
  assert.equal(navActive({ mode: 'home', drawerOpen: true, drawerMode: 'notes' }), 'notes');
  assert.equal(navActive({ mode: 'tasks', drawerOpen: true, drawerMode: 'conversations' }), 'home');
  assert.equal(navActive({ mode: 'tasks', drawerOpen: true, drawerMode: 'tasks' }), 'tasks'); // the filters belong to Задачи
});

test('switching an open overlay updates its section title callback without navigating the centre', () => {
  class Node {
    children: any[] = []; dataset: any = {}; hidden = false; textContent = '';
    classList = { toggle() {}, contains: () => false };
    append(node: any) { this.children.push(node); }
    setAttribute() {} removeAttribute() {}
    querySelector() { return new Node(); }
  }
  const host = new Node();
  (globalThis as any).document = { createElement: () => new Node(), querySelector: (selector: string) => selector === '#bottom-nav' ? host : null, body: new Node() };
  const state = { mode: 'tasks', drawerOpen: true, drawerMode: 'tasks' };
  let title = ''; let centreChanges = 0;
  const nav = setupBottomNav({ state: () => state, waiting: () => 0, go: () => centreChanges++,
    pressDrawer: (mode: string, current: string) => { pressed = [mode, current]; state.drawerMode = mode; }, onChange: () => { title = nav.section(); } });
  assert.ok(host.children.every((button) => !button.innerHTML.includes('nav-label') && button.title), 'icons only, the name a tooltip (owner, 2026-12-19)');
  let pressed: string[] = [];
  host.children.find((button) => button.dataset.nav === 'notes').onclick();
  assert.equal(title, 'notes');
  assert.deepEqual(pressed, ['notes', 'tasks'], 'the section in front goes with the press (owner, 2026-12-06)');
  assert.equal(centreChanges, 0);
});

test('the tabs of «Задачи»: what the centre shows picks the tab, a tab picked with nothing open yet wins', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { TASK_TABS, tabOf } = await import('../web/tasktabs.js');
  assert.deepEqual(TASK_TABS.map((tab: { id: string }) => tab.id), ['tasks', 'projects', 'goals', 'calendar']);
  assert.equal(tabOf({ view: { box: 'today', where: {} } }), 'tasks');
  assert.equal(tabOf({ view: { where: { project: 'p1' } } }), 'projects');
  assert.equal(tabOf({ view: { where: { goal: 'g1' } } }), 'goals');
  assert.equal(tabOf({ view: { box: 'today', where: {} }, calendar: true }), 'calendar');
  assert.equal(tabOf({ view: { box: 'today', where: {} }, picked: 'projects' }), 'projects');
});
