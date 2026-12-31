// «Сегодня» and «Фокус» of the tasks app by the person's roles (design 2026-12-25-tasks-app-manager, stage 1): a task of a project they
// have no role in stays on the project's board. Made-up tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { applyView } from '../web/viewstate.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { APP_ROLES, APP_TODAY } from '../web/roleswitch.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { TODAY_VIEW } from '../web/drawer.js';

const now = new Date('2026-12-25T10:00:00');
const due = { date: '2026-12-25', time: null };
const task = (id: string, roles: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id, title: id, status: 'todo', due: '2026-12-25', start: due, filed: false, items: [], works: [], history: [], messages: [],
  roles: { author: null, responsible: null, executors: [], controller: null, watchers: [], counterparty: null, members: [], ...roles }, updatedAt: '2026-12-25T08:00:00Z', ...extra });
const tasks = [
  task('own', { author: 'me', responsible: 'me', executors: ['me'] }),
  task('given', { author: 'user:u1', executors: ['me'], controller: 'user:u1' }, { given: { keeper: 'u1', state: 'accepted' } }),
  task('doing-in-project', { author: 'user:u1', executors: ['me'] }, { given: { keeper: 'u1', via: 'project' } }),
  task('no-role', { author: 'user:u1', executors: ['user:x'] }, { given: { keeper: 'u1', via: 'project' } }),
  task('gave', { author: 'me', executors: ['user:x'] }, { given: { keeper: 'u1', via: 'project' } }),
  task('watching', { author: 'user:u1', executors: ['user:x'], watchers: ['me'] }, { given: { keeper: 'u1', via: 'project' } }),
];
const ids = (view: object) => applyView(tasks, view, { now }).map((item: any) => item.id).sort();

test('the boxes hold the tasks the person has a role in; the switch narrows them by the role', () => {
  assert.deepEqual(APP_ROLES.map((role: any) => role.title), ['Всё', 'Делаю я', 'Поручил я', 'Участвую']);
  assert.deepEqual(ids(APP_TODAY), ['doing-in-project', 'gave', 'given', 'own', 'watching'], 'a project\'s task without a role of theirs is not in their day');
  assert.deepEqual(ids({ ...APP_TODAY, whose: 'mine' }), ['doing-in-project', 'given', 'own']);
  assert.deepEqual(ids({ ...APP_TODAY, whose: 'gave' }), ['gave']);
  assert.deepEqual(ids({ ...APP_TODAY, whose: 'part' }), ['watching']);
  assert.ok(applyView(tasks, { when: 'all', whose: 'all', where: {} }, { now }).some((item: any) => item.id === 'no-role'), 'on the project\'s board it is');
});

test('Stream\'s «Сегодня» is as it was', () => {
  const owner = [task('a', { author: 'me', executors: ['me'] }), task('b', { author: 'me', executors: ['tel:+48500000001'], controller: 'me' })];
  assert.deepEqual(applyView(owner, TODAY_VIEW, { now }).map((item: any) => item.id), ['a']);
  assert.deepEqual(applyView(owner, { ...TODAY_VIEW, box: 'control' }, { now }).map((item: any) => item.id), ['b'], 'given on and checked by me: «Контроль» (owner 2026-12-31)');
  assert.deepEqual(applyView(owner, { ...TODAY_VIEW, box: 'waiting' }, { now }).map((item: any) => item.id), []);
});
