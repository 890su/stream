// «Участники» of a project (web/projectmembers.js, project app stage 2). Names are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { membersChange, visibleCount } from '../web/projectmembers.js';

const site = { id: 'p1', members: [{ user: 'a1', sees: 'own', money: false }] };

test('the whole list again: one added, changed or taken out', () => {
  assert.deepEqual(membersChange(site, 'b1', {}).members, [{ user: 'a1', sees: 'own', money: false }, { user: 'b1', sees: 'own', money: false }]);
  assert.deepEqual(membersChange(site, 'a1', { sees: 'all', clients: true }).members, [{ user: 'a1', sees: 'all', money: false, clients: true }]);
  assert.deepEqual(membersChange(site, 'a1', null).members, []);
  assert.deepEqual(membersChange({ id: 'p2' }, 'a1', { money: true }).members, [{ user: 'a1', sees: 'own', money: true }]);
});

test('how many open tasks a member will see', () => {
  const tasks = [
    { id: 't1', project: 'p1', status: 'todo', roles: { executors: ['user:a1'] } },
    { id: 't2', project: 'p1', status: 'todo', roles: { executors: ['me'] }, createdBy: 'contact:user:a1' },
    { id: 't3', project: 'p1', status: 'todo', roles: { executors: ['me'] } },
    { id: 't4', project: 'p1', status: 'done', roles: { executors: ['user:a1'] } },
    { id: 't5', project: 'sub', status: 'todo', roles: { executors: ['me'] } },
  ];
  const projects = [site, { id: 'sub', parent: 'p1' }];
  assert.equal(visibleCount(site, tasks, { user: 'a1', sees: 'own' }, projects), 2);
  assert.equal(visibleCount(site, tasks, { user: 'a1', sees: 'all' }, projects), 3);
  assert.equal(visibleCount(site, tasks, { user: 'a1', sees: 'all', nested: true }, projects), 4);
});
test('editing other project access preserves explicit queue access', () => {
  const project = { members: [{ user: 'a1', sees: 'own', queue: true, money: false }] };
  assert.deepEqual(membersChange(project, 'a1', { clients: true }).members, [{ user: 'a1', sees: 'own', money: false, clients: true, queue: true }]);
  assert.deepEqual(membersChange(project, 'a1', { queue: false }).members, [{ user: 'a1', sees: 'own', money: false }]);
});
