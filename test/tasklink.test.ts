// The link of a conversation tile to a task: the window's candidates and what a link / unlink writes (fictional data).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { linkCandidates } from '../web/tasklink.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { relinkPlan, unlinkIds } from '../web/convquick.js';

const NOW = new Date('2026-12-02T12:00:00');
const task = (id: string, extra = {}) => ({ id, title: `Задача ${id}`, status: 'todo', updatedAt: `2026-12-0${id.length}T10:00:00Z`, messages: [], ...extra });
const view = (id: string, kind = 'telegram', author = 'person') => ({ id, deleted: false, event: { kind, author, ts: '2026-12-02T10:00:00Z' } });

test('candidates: open tasks, the latest changed first, the current one left out', () => {
  const tasks = [task('a', { updatedAt: '2026-12-01T10:00:00Z' }), task('b', { updatedAt: '2026-12-02T10:00:00Z' }), task('c', { status: 'done' }), task('d', { unconfirmed: true }), task('e', { filed: true })];
  const found = linkCandidates(tasks, { tasks: [] }, { currentId: 'a', now: NOW });
  assert.deepEqual(found.map((item: { id: string }) => item.id), ['b']);
  assert.deepEqual(linkCandidates(tasks, { tasks: [] }, { now: NOW }).map((item: { id: string }) => item.id), ['b', 'a']);
});

test('candidates: filters and search', () => {
  const tasks = [task('a', { due: '2026-12-02', title: 'Принтер Анны' }), task('b', { status: 'inbox', title: 'Разобрать почту' }), task('c', { due: '2026-12-09' })];
  const conversation = { tasks: [tasks[2]] };
  assert.deepEqual(linkCandidates(tasks, conversation, { filter: 'conversation', now: NOW }).map((item: { id: string }) => item.id), ['c']);
  assert.deepEqual(linkCandidates(tasks, conversation, { filter: 'today', now: NOW }).map((item: { id: string }) => item.id), ['a']);
  assert.deepEqual(linkCandidates(tasks, conversation, { filter: 'inbox', now: NOW }).map((item: { id: string }) => item.id), ['b']);
  assert.deepEqual(linkCandidates(tasks, conversation, { query: ' ПРИНТЕР ', now: NOW }).map((item: { id: string }) => item.id), ['a']);
});

test('link with no task takes what waits, else the latest incoming message', () => {
  const views = [view('m1'), view('m2')];
  const waiting = { key: 'tg:1', views, tasks: [], queue: { pending: [views[1]] } };
  assert.deepEqual(relinkPlan(waiting, task('x'), NOW), { add: ['m2'], from: null });
  const quiet = { key: 'tg:1', views, tasks: [], queue: { pending: [] } };
  assert.deepEqual(relinkPlan(quiet, task('x'), NOW), { add: ['m2'], from: null });
});

test('changing the link moves the messages the old task holds', () => {
  const views = [view('m1'), view('m2')];
  const old = task('old', { messages: ['m1', 'm2', 'elsewhere'] });
  const conversation = { key: 'tg:1', views, tasks: [old], queue: { pending: [] } };
  assert.deepEqual(unlinkIds(conversation, old), ['m1', 'm2']);
  assert.deepEqual(relinkPlan(conversation, task('new'), NOW), { add: ['m1', 'm2'], from: { task: old, ids: ['m1', 'm2'] } });
  assert.equal(relinkPlan(conversation, old, NOW), null, 'the task it already has is not a change');
});
