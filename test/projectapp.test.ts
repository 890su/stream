// The tasks app without the personal layer (web/projectapp.js, design 2026-12-25): only the tasks given to the person, in «Поручено мне».
// Names are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { buildModel } from '../web/feedmodel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { GIVEN_PROJECT, isProjectApp, projectAppTasks } from '../web/projectapp.js';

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
  assert.deepEqual(model.projects, [GIVEN_PROJECT]);
});

test('Stream keeps everything as before', () => {
  const model = buildModel([ownProject, ownTask], [], {}, { tasks: [given], people: [] });
  assert.deepEqual(model.tasks.map((task: any) => task.id).sort(), ['g1', 't1']);
  assert.deepEqual(model.projects.map((project: any) => project.title), ['Мой ремонт']);
});

test('which copy is the project app, and what it keeps of a task', () => {
  assert.equal(isProjectApp(TASKS_APP), true);
  assert.equal(isProjectApp({ app: { features: ['own'] } }), false);
  assert.equal(isProjectApp({}), false, 'Stream is told no `app`');
  assert.deepEqual(projectAppTasks([{ id: 'a', project: 'p1', section: 's1', given: { state: 'offered' } }, { id: 'b', project: 'p1' }]),
    [{ id: 'a', project: 'given', section: null, given: { state: 'offered' } }]);
});
