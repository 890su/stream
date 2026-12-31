// Google Tasks ⇄ my tasks (docs/plans/2026-12-31-google-tasks-design.md): one round decided purely (src/google/taskssync.ts).
// Tasks and lists are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tspecOf, remoteTSpec, reconcileTasks, taskFromRemote, type TBasis } from '../src/google/taskssync.ts';
import { titleTime } from '../src/google/titletime.ts';
import type { Task } from '../src/tasks/fold.ts';

const mine = { author: 'me', responsible: 'me', executors: ['me'] };
const task = (id: string, fields: Record<string, unknown> = {}) => ({ id, title: id, status: 'todo', roles: mine, filed: false, updated_at: '2026-12-31T09:00:00Z', ...fields }) as unknown as Task;
// «Мои задачи» is the default list — tasks without a project; «Сайт» is the project p1.
const listOf = (project: string | null) => (project === null ? 'L0' : project === 'p1' ? 'L1' : null);
const projectOf = (list: string) => (list === 'L1' ? 'p1' : null);
const remote = (id: string, list: string, fields: Record<string, unknown> = {}) => ({ id, list, title: id, status: 'needsAction', updated: '2026-12-31T08:00:00.000Z', ...fields });
const round = (tasks: Task[], raws: Record<string, any>[], basis: TBasis = {}) =>
  reconcileTasks({ tasks, remote: raws as any, basis, read: new Set(['L0', 'L1']), listOf, projectOf, defaultList: 'L0', zone: 'Europe/Warsaw' });

test('what goes to Google Tasks: my untimed tasks of a list; timed ones are the calendar\'s, given ones stay', () => {
  assert.deepEqual(tspecOf(task('a', { start: { date: '2027-01-04', time: null }, note: 'Купить' }), listOf),
    { title: 'a', notes: 'Купить', due: '2027-01-04', done: false, list: 'L0', source: 'start' });
  assert.equal(tspecOf(task('a', { due: '2027-01-04' }), listOf)!.source, 'due');
  assert.equal(tspecOf(task('a', { project: 'p1' }), listOf)!.list, 'L1');
  assert.equal(tspecOf(task('a', { start: { date: '2027-01-04', time: '10:00' } }), listOf), null, 'with a time — the «Stream» calendar');
  assert.equal(tspecOf(task('a', { due: '2027-01-04T09:00:00.000Z' }), listOf), null);
  assert.equal(tspecOf(task('a', { roles: { author: 'me', responsible: 'me', executors: ['tel:+48600100200'], controller: 'me' } }), listOf), null, 'given to another');
  assert.equal(tspecOf(task('a', { project: 'p9' }), listOf), null, 'a project without a list stays in Stream');
  assert.equal(tspecOf(task('a', { status: 'cancelled', trashed: true }), listOf), null);
  assert.deepEqual(remoteTSpec(remote('g', 'L1', { due: '2027-01-05T00:00:00.000Z', notes: 'н', status: 'completed' }) as any, 'start'),
    { title: 'g', notes: 'н', due: '2027-01-05', done: true, list: 'L1', source: 'start' });
});

test('a new task of mine goes to its list; a closed one never synced stays', () => {
  const plan = round([task('a'), task('b', { project: 'p1', parent: 'a' }), task('c', { status: 'done' })], []);
  assert.deepEqual(plan.insert.map((item) => [item.task, item.spec.list, item.parentTask]), [['a', 'L0', null], ['b', 'L1', null]], 'a parent in another list is no Google parent');
  const kid = round([task('a'), task('k', { parent: 'a' })], []).insert.find((item) => item.task === 'k')!;
  assert.equal(kid.parentTask, 'a');
});

test('changed in Stream — written; changed in Google — the task changes; both — the later wins', () => {
  const spec = tspecOf(task('a'), listOf)!;
  const basis: TBasis = { a: { id: 'g1', spec } };
  assert.deepEqual(round([task('a', { title: 'Новое' })], [remote('g1', 'L0', { title: 'a' })], basis).patch.map((item) => item.spec.title), ['Новое']);
  const changed = round([task('a')], [remote('g1', 'L0', { title: 'Из Google', due: '2027-01-06T00:00:00.000Z', status: 'completed' })], basis).changes[0]!;
  assert.deepEqual(changed.change, { title: 'Из Google', start: { date: '2027-01-06', time: null }, status: 'done' });
  const later = round([task('a', { title: 'Stream', updated_at: '2026-12-31T10:00:00Z' })], [remote('g1', 'L0', { title: 'Google', updated: '2026-12-31T09:30:00.000Z' })], basis);
  assert.deepEqual([later.patch.length, later.changes.length], [1, 0]);
  const due = round([task('a', { due: '2027-01-02' })], [remote('g1', 'L0', { title: 'a', due: '2027-01-03T00:00:00.000Z' })], { a: { id: 'g1', spec: tspecOf(task('a', { due: '2027-01-02' }), listOf)! } });
  assert.deepEqual(due.changes[0]!.change, { due: '2027-01-03' }, 'a task dated by its due keeps it a due');
});

test('out of scope — the Google task goes; moved to another project — to its list', () => {
  const spec = tspecOf(task('a'), listOf)!;
  const basis: TBasis = { a: { id: 'g1', spec } };
  assert.deepEqual(round([task('a', { start: { date: '2027-01-04', time: '10:00' } })], [remote('g1', 'L0')], basis).remove.map((item) => item.id), ['g1'], 'got a time: the calendar has it now');
  const relisted = round([task('a', { project: 'p1' })], [remote('g1', 'L0')], basis).relist[0]!;
  assert.deepEqual([relisted.id, relisted.from, relisted.spec.list], ['g1', 'L0', 'L1']);
});

test('deleted in Google — to the trash; moved there to another list — the project changes, nothing deleted', () => {
  const spec = tspecOf(task('a'), listOf)!;
  const basis: TBasis = { a: { id: 'g1', spec } };
  const gone = round([task('a')], [remote('g1', 'L0', { deleted: true })], basis);
  assert.deepEqual(gone.trashed.map((item) => item.task), ['a']);
  const moved = round([task('a')], [remote('g2', 'L1', { title: 'a' })], basis);
  assert.deepEqual([moved.trashed.length, moved.create.length, moved.moved[0]?.change], [0, 0, { project: 'p1' }]);
  const unread = reconcileTasks({ tasks: [task('a')], remote: [], basis, read: new Set(['L1']), listOf, projectOf, defaultList: 'L0', zone: 'Europe/Warsaw' });
  assert.deepEqual(unread.keep, basis, 'a list not read now is not «deleted»');
});

test('a new Google task is a new task: the default list — «Входящие», another — its project; a subtask keeps its parent', () => {
  const plan = round([], [remote('n1', 'L0', { title: 'Позвонить', due: '2027-01-07T00:00:00.000Z' }), remote('n2', 'L1', { title: 'Макет', parent: 'n3' }), remote('n3', 'L1', { title: 'Сайт' }),
    remote('old', 'L1', { status: 'completed' }), remote('del', 'L0', { deleted: true })]);
  assert.deepEqual(plan.create.map((item) => item.id), ['n1', 'n2', 'n3'], 'never a closed or deleted one');
  const first = plan.create[0]!;
  assert.deepEqual(taskFromRemote(first), { op: 'create', title: 'Позвонить', status: 'inbox', roles: mine, start: { date: '2027-01-07', time: null } });
  const kid = taskFromRemote(plan.create[1]!);
  assert.deepEqual([kid.status, kid.project, kid.parent], ['todo', 'p1', plan.create[2]!.task]);
});

test('no more new Google tasks a round than the limit', () => {
  const tasks = Array.from({ length: 60 }, (_, index) => task(`t${index}`));
  assert.equal(reconcileTasks({ tasks, remote: [], basis: {}, read: new Set(['L0']), listOf, projectOf, defaultList: 'L0', zone: 'Europe/Warsaw', limit: 50 }).insert.length, 50);
});

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { temporaryStore } from './helpers.ts';
import { fakeTasks } from './fakegtasks.ts';
import { TasksClient } from '../src/google/gtasks.ts';
import { GoogleTasks } from '../src/google/googletasks.ts';
import { LiveFeed } from '../src/server/live.ts';
import { foldTasks } from '../src/tasks/fold.ts';
import { foldProjects } from '../src/tasks/projects.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';

const change = (id: string, data: Record<string, unknown>, ts: string): JournalEvent => ({
  id: crypto.randomUUID(), schema_version: 1, source: 'app', author: 'me', ts, kind: 'task_change', payload: { ref: { type: 'task', id }, data: { task: data } },
});

test('Google Tasks rounds: a list is a project, my untimed tasks go once, Google edits and new tasks come back, a deletion — the trash', async () => {
  const storage = temporaryStore();
  const dir = mkdtempSync(join(tmpdir(), 'stream-gtasks-'));
  try {
    const { store } = storage;
    const fake = fakeTasks();
    const linked = { tasks: true };
    const accounts = { list: () => [{ email: 'anna@example.com' }], hasTasks: () => linked.tasks, accessToken: async () => 'a1' };
    const sync = new GoogleTasks({ store, live: new LiveFeed(), accounts, client: new TasksClient({ accounts, fetch: fake.fetch }), dir, timeZone: 'Europe/Warsaw', now: () => new Date('2026-12-31T10:00:00Z') });
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    store.appendEvent(change(a, { op: 'create', title: 'Купить кабель', status: 'todo', roles: mine, start: { date: '2027-01-04', time: null } }, '2026-12-31T09:00:00Z'));
    store.appendEvent(change(b, { op: 'create', title: 'Встреча', status: 'todo', roles: mine, start: { date: '2027-01-04', time: '10:00' } }, '2026-12-31T09:00:01Z'));
    assert.equal(await sync.run(), true);
    assert.equal(sync.on(), true);
    const project = foldProjects(store.triage.projectEvents()).find((item) => item.title === 'Сайт');
    assert.ok(project, 'the list «Сайт» is a project now');
    const mainTasks = () => [...fake.tasks.get('L0')!.values()].filter((item) => !item.deleted);
    assert.deepEqual(mainTasks().map((item) => [item.title, item.due]), [['Купить кабель', '2027-01-04T00:00:00.000Z']], 'the timed task is the calendar\'s');
    const writes = () => fake.calls.filter((call) => !call.startsWith('GET')).length;
    const before = writes();
    await sync.run();
    assert.equal(writes(), before, 'a second round writes nothing');

    const cable = mainTasks()[0]!;
    fake.google.edit('L0', cable.id, { title: 'Купить кабель 5 м', status: 'completed' });
    await sync.run();
    const task = (id: string) => foldTasks(store.triage.taskEvents()).find((item) => item.id === id) as unknown as Record<string, any>;
    assert.deepEqual([task(a).title, task(a).status], ['Купить кабель 5 м', 'done']);
    const after = writes();
    await sync.run();
    assert.equal(writes(), after, 'the change from Google is not sent back');

    const fresh = fake.google.add('L1', { title: 'Макет главной', due: '2027-01-08T00:00:00.000Z' });
    await sync.run();
    const made = foldTasks(store.triage.taskEvents()).find((item) => item.title === 'Макет главной') as unknown as Record<string, any>;
    assert.deepEqual([made.project, made.start, made.status], [project!.id, { date: '2027-01-08', time: null }, 'todo']);

    fake.google.remove('L1', fresh.id);
    await sync.run();
    assert.deepEqual([task(made.id).status, task(made.id).trashed], ['cancelled', true]);

    const call = fake.google.add('L0', { title: '15:30 Созвон' });
    await sync.run();
    const timed = foldTasks(store.triage.taskEvents()).find((item) => item.title === 'Созвон') as unknown as Record<string, any>;
    assert.deepEqual([timed.start, timed.status], [{ date: '2026-12-31', time: '15:30' }, 'todo'], 'a time in the title: today at it, planned');
    await sync.run();
    assert.equal(fake.tasks.get('L0')!.get(call.id)!.deleted, true, 'timed now: out of Google Tasks, the «Stream» calendar has it');
    assert.deepEqual([task(timed.id).status, task(timed.id).trashed ?? false], ['todo', false], 'and the task is not trashed for it');

    fake.state.off = true;
    assert.equal(await sync.run(), false);
    assert.equal(sync.state().state, 'api_off');
    assert.equal(sync.on(), false, 'the calendar takes the untimed tasks back');
    fake.state.off = false;
    linked.tasks = false;
    await sync.run();
    assert.equal(sync.state().state, 'no_grant');
  } finally { storage.cleanup(); rmSync(dir, { recursive: true, force: true }); }
});

// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { tasksNote } from '../web/gtasksbox.js';

test('«Система» says what Google Tasks needs from the owner', () => {
  assert.equal(tasksNote(null), null);
  assert.equal(tasksNote({ state: 'no_grant', lists: [] }).action, 'connect');
  assert.match(tasksNote({ state: 'api_off', lists: [] }).text, /Google Tasks API/);
  assert.match(tasksNote({ state: 'ok', account: 'anna@example.com', lists: [{ id: 'L0', title: 'Мои задачи', main: true, on: true }] }).text, /«Мои задачи» — задачи без проекта/);
});

test('a time written in a Google task\'s title: the task gets it and leaves for the «Stream» calendar', () => {
  assert.deepEqual(titleTime('14:00 Позвонить'), { title: 'Позвонить', time: '14:00' });
  assert.deepEqual(titleTime('Позвонить в 9:30'), { title: 'Позвонить', time: '09:30' });
  assert.deepEqual(titleTime('Встреча 10:00–11:30'), { title: 'Встреча', time: '10:00', minutes: 90 });
  assert.deepEqual(titleTime('10:00-11:00 Встреча'), { title: 'Встреча', time: '10:00', minutes: 60 });
  for (const plain of ['Позвонить', 'Купить 2.50', 'Сделать 25:00 дел', '14:00', 'Отчёт за 12:2026', 'Встреча 24:00']) assert.equal(titleTime(plain), null, plain);
  // New: the day it has, else today.
  const plan = reconcileTasks({ tasks: [], remote: [remote('n1', 'L0', { title: '14:00 Позвонить', due: '2027-01-07T00:00:00.000Z' }), remote('n2', 'L1', { title: 'Созвон в 9:00' })] as any,
    basis: {}, read: new Set(['L0', 'L1']), listOf, projectOf, defaultList: 'L0', zone: 'Europe/Warsaw', today: '2026-12-31' });
  assert.deepEqual(taskFromRemote(plan.create[0]!, '2026-12-31'), { op: 'create', title: 'Позвонить', status: 'todo', roles: mine, start: { date: '2027-01-07', time: '14:00' } });
  const second = taskFromRemote(plan.create[1]!, '2026-12-31');
  assert.deepEqual([second.title, second.start], ['Созвон', { date: '2026-12-31', time: '09:00' }]);
  assert.equal(taskFromRemote(remoteCreate('Встреча 10:00–11:30'), '2026-12-31').estimate_min, 90);
  // An agreed one renamed with a time: the time joins its start, or its due when the due dates it.
  const basis: TBasis = { a: { id: 'g1', spec: tspecOf(task('a', { start: { date: '2027-01-04', time: null } }), listOf)! } };
  const renamed = reconcileTasks({ tasks: [task('a', { start: { date: '2027-01-04', time: null } })], remote: [remote('g1', 'L0', { title: 'a 16:15', due: '2027-01-04T00:00:00.000Z' })] as any,
    basis, read: new Set(['L0', 'L1']), listOf, projectOf, defaultList: 'L0', zone: 'Europe/Warsaw', today: '2026-12-31' });
  assert.deepEqual(renamed.changes[0]!.change, { start: { date: '2027-01-04', time: '16:15' } }, 'the title stays as it was');
  const dueBasis: TBasis = { a: { id: 'g1', spec: tspecOf(task('a', { due: '2027-01-04' }), listOf)! } };
  const dued = reconcileTasks({ tasks: [task('a', { due: '2027-01-04' })], remote: [remote('g1', 'L0', { title: 'Сдать в 18:00', due: '2027-01-04T00:00:00.000Z' })] as any,
    basis: dueBasis, read: new Set(['L0', 'L1']), listOf, projectOf, defaultList: 'L0', zone: 'Europe/Warsaw', today: '2026-12-31' });
  assert.deepEqual(dued.changes[0]!.change, { title: 'Сдать', due: '2027-01-04T17:00:00.000Z' });
});

const remoteCreate = (title: string) => ({ task: 't', id: 'x', spec: remoteTSpec(remote('x', 'L0', { title }) as any, 'start'), project: null, inbox: true, parentTask: null });
