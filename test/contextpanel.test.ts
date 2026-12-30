// Checks what the right panel shows by the centre (owner, 2026-12-06) and who an open chat's context names.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { contextOf, sameContext, HEADINGS, HINT_HEADINGS } from '../web/contextpanel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatContact } from '../web/convcontext.js';

test('a task list shows the day plan, an open task its card, an open chat its context', () => {
  assert.deepEqual(contextOf({ mode: 'tasks' }), { kind: 'planner', id: 'plan' });
  assert.deepEqual(contextOf({ mode: 'now' }), { kind: 'planner', id: 'plan' });
  assert.deepEqual(contextOf({ mode: 'tasks', task: 't1' }), { kind: 'task', id: 't1' });
  assert.deepEqual(contextOf({ mode: 'conversations', task: 't1', conversation: 'tg:1' }), { kind: 'task', id: 't1' }, 'a task over a chat wins');
  assert.deepEqual(contextOf({ mode: 'conversations', conversation: 'tg:1' }), { kind: 'conversation', id: 'tg:1' });
  // A chat with a selected task shows that task (owner, 2026-12-30); one without — the contact.
  assert.deepEqual(contextOf({ mode: 'conversations', conversation: 'tg:1', chatTask: 't2' }), { kind: 'task', id: 't2', chat: 'tg:1' });
  assert.deepEqual(contextOf({ mode: 'conversations', task: 't1', conversation: 'tg:1', chatTask: 't2' }), { kind: 'task', id: 't1' }, 'a task opened over the chat wins');
  assert.deepEqual(contextOf({ mode: 'tasks', chatTask: 't2' }), { kind: 'planner', id: 'plan' }, 'a selected task belongs to an open chat only');
});

test('the chat list with no chat open shows the latest contacts; a note is edited there only on a wide screen', () => {
  assert.deepEqual(contextOf({ mode: 'home' }), { kind: 'contacts', id: 'recent' });
  assert.deepEqual(contextOf({ mode: 'conversations' }), { kind: 'contacts', id: 'recent' });
  assert.deepEqual(contextOf({ mode: 'feed' }), { kind: 'hint', id: 'feed' });
  assert.deepEqual(contextOf({ mode: 'notes' }), { kind: 'hint', id: 'notes' });
  assert.deepEqual(contextOf({ mode: 'notes', note: 'n1' }), { kind: 'hint', id: 'notes' }, 'a phone keeps the note window');
  assert.deepEqual(contextOf({ mode: 'notes', note: 'n1', wide: true }), { kind: 'note', id: 'n1' });
  assert.deepEqual(contextOf({ mode: 'tasks', note: 'n1', wide: true }), { kind: 'planner', id: 'plan' }, 'a note belongs to «Заметки» only');
});

test('every view has a heading; the same view is recognised for a redraw', () => {
  for (const kind of ['task', 'planner', 'conversation', 'note', 'contacts']) assert.ok(HEADINGS[kind]);
  for (const id of ['notes', 'feed']) assert.ok(HINT_HEADINGS[id]);
  assert.equal(sameContext({ kind: 'note', id: 'n1' }, { kind: 'note', id: 'n1' }), true);
  assert.equal(sameContext({ kind: 'note', id: 'n1' }, { kind: 'note', id: 'n2' }), false);
  assert.equal(sameContext(null, { kind: 'planner', id: 'plan' }), false);
});

test('an open chat names its contact and their organizations from the directory', () => {
  const people = [
    { id: 'p1', name: 'Анна', status: 'active', createdAt: '2026-12-01T00:00:00Z', points: ['tg:42'], roles: [{ counterparty: 'c1', title: 'менеджер' }] },
    { id: 'p2', name: 'Борис', status: 'deleted', createdAt: '2026-11-01T00:00:00Z', points: ['tg:42'], roles: [] },
  ];
  const counterparties = [{ id: 'c1', title: 'Пример', kind: 'organization', status: 'active' }, { id: 'c2', title: 'Другая', kind: 'organization', status: 'active' }];
  const found = chatContact({ key: 'tg:42', title: 'Анна', views: [], tasks: [] }, { people, counterparties });
  assert.equal(found.person?.id, 'p1', 'a deleted person is not the contact');
  assert.deepEqual(found.organizations.map((item: any) => item.id), ['c1']);
  const nobody = chatContact({ key: 'tg:7', title: 'Кто-то', views: [], tasks: [] }, { people, counterparties });
  assert.equal(nobody.person, null);
  assert.deepEqual(nobody.organizations, []);
});
