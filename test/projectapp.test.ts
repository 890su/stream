// The tasks app without the personal layer (web/projectapp.js, design 2026-12-25): only the tasks given to the person, in «Поручено мне».
// Names are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { buildModel } from '../web/feedmodel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { GIVEN_PROJECT, isProjectApp, projectAppModel, executorHome } from '../web/projectapp.js';

const at = '2026-12-25T08:00:00Z';
const event = (kind: string, ref: Record<string, string>, data: Record<string, unknown>) => ({ id: crypto.randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: at, kind,
  payload: { ref, data } });
const ownProject = event('project_change', { type: 'project', id: 'p1' }, { project: { op: 'create', title: 'Мой ремонт' } });
const ownTask = event('task_change', { type: 'task', id: 't1' }, { task: { op: 'create', title: 'Купить краску', status: 'todo', project: 'p1', roles: { author: 'me', executors: ['me'] } } });
// The person once put the given task into their own project: it still stands in «Поручено мне».
const ownPlace = event('task_change', { type: 'task', id: 'g1' }, { task: { op: 'update', project: 'p1' } });
const given = { id: 'g1', title: 'Камера на складе', status: 'todo', due: null, items: [], works: [], history: [], messages: [], roles: { author: 'user:u1', executors: ['me'] },
  assignee: 'me', filed: false, ownerTitled: false, createdBy: 'contact:user:u1', createdAt: at, updatedAt: at, given: { keeper: 'u1', state: 'accepted', at, client: null, mode: 'one' } };
const TASKS_APP = { app: { title: 'Задачи', features: [] } };

test('the tasks app shows only the tasks given to the person, in «Поручено мне»', () => {
  const model = buildModel([ownProject, ownTask, ownPlace], [], TASKS_APP, { tasks: [given], people: [] });
  assert.deepEqual(model.tasks.map((task: any) => [task.id, task.project]), [['g1', 'given']]);
  assert.deepEqual(model.projects.map((project: any) => [project.id, project.title, project.virtual]), [[GIVEN_PROJECT.id, 'Поручено мне', true]]);
});

test('Stream keeps everything as before', () => {
  const model = buildModel([ownProject, ownTask], [], {}, { tasks: [given], people: [] });
  assert.deepEqual(model.tasks.map((task: any) => task.id).sort(), ['g1', 't1']);
  assert.deepEqual(model.projects.map((project: any) => project.title), ['Мой ремонт']);
});

test('which copy is the project app', () => {
  assert.equal(isProjectApp(TASKS_APP), true);
  assert.equal(isProjectApp({ app: { features: ['own'] } }), false);
  assert.equal(isProjectApp({}), false, 'Stream is told no `app`');
});

test('the projects the person is a member of hold their tasks; «Поручено мне» only when it has some or there is nothing else', () => {
  const site = { id: 'p9', title: 'Сайт', keeper: 'u1', lead: 'Сергей', people: 3, sees: 'all', money: false, can_add: true, sections: [] };
  const inSite = { ...given, id: 'm1', project: 'p9', given: { ...given.given, via: 'project', project: 'p9' } };
  const both = projectAppModel([inSite, given], { projects: [site] });
  assert.deepEqual(both.tasks.map((task: any) => [task.id, task.project]), [['m1', 'p9'], ['g1', 'given']]);
  assert.deepEqual(both.projects.map((project: any) => [project.id, project.shared ?? false, project.virtual ?? false]), [['p9', true, false], ['given', false, true]]);
  const draft = { id: 'n1', project: 'p9', title: 'Не отправлено' }; // a new task in the project, not sent yet
  const only = projectAppModel([inSite, draft], { projects: [site] });
  assert.deepEqual(only.projects.map((project: any) => project.id), ['p9']);
  assert.deepEqual(only.tasks.map((task: any) => task.id), ['m1', 'n1']);
  assert.equal(only.projects[0].lead, 'Сергей');
});

test('own tasks come back with own_tasks, without their old personal projects', () => {
  const site = { id: 'p9', title: 'Сайт', keeper: 'u1', sections: [] };
  const own1 = { id: 'own1', title: 'Купить кабель', project: null };
  const own2 = { id: 'own2', title: 'Покрасить', project: 'p-old', section: 's-old' };
  const inSite = { ...given, id: 't1', project: 'p9', given: { ...given.given, via: 'project', project: 'p9' } };
  const withOwn = projectAppModel([own1, own2, given, inSite], { projects: [site] }, { ownTasks: true });
  assert.deepEqual(withOwn.tasks.map((task: any) => [task.id, task.project, task.section ?? null]), [['own1', null, null], ['own2', null, null], ['g1', 'given', null], ['t1', 'p9', null]]);
  assert.deepEqual(projectAppModel([own1, own2, given], { projects: [site] }).tasks.map((task: any) => task.id), ['g1']);
  const model = buildModel([ownProject, ownTask], [], { app: { title: 'Задачи', features: ['own_tasks'] } }, { tasks: [given], people: [] });
  assert.deepEqual(model.tasks.map((task: any) => [task.id, task.project]).sort(), [['g1', 'given'], ['t1', null]]);
  assert.ok(!model.projects.some((project: any) => project.id === 'p1'), 'one\'s own projects do not come back');
});

test('a task of the project done by someone else stands in the project for a member with «Все задачи»', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { applyView } = await import('../web/viewstate.js');
  const theirs = { ...given, id: 'o1', project: 'p9', roles: { author: 'user:u1', executors: ['user:u1'] }, given: { ...given.given, via: 'project', project: 'p9' } };
  const projects = [{ id: 'p9', parent: null }];
  assert.deepEqual(applyView([theirs], { when: 'any', whose: 'all', where: { project: 'p9' } }, { projects }).map((task: any) => task.id), ['o1']);
});


test('executor home is available without incoming-queue permission and survives the shared projection', () => {
  const snapshot = { projects: [{ id: 'service', title: 'Учебный сервис', status: 'active', executor_mode: true, order_queue: false }] };
  const model = projectAppModel([], snapshot);
  assert.equal(model.projects[0].executor_mode, true);
  assert.equal(model.projects[0].order_queue, false);
  assert.equal(executorHome(model.projects)?.id, 'service');
  assert.equal(executorHome([{ id: 'other', status: 'active' }]), null);
  assert.equal(executorHome([{ ...model.projects[0], status: 'archived' }]), null);
});
