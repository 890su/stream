// Kinds of tasks and their stages (web/kinds.js, registry/kinds.json; owner 2026-12-24). Fictional tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { event } from './helpers.ts';
import { validateEvent } from '../src/contracts/validate.ts';
import { checkTask } from '../src/contracts/task.ts';
import { kindsConfig } from '../src/config.ts';
import { nextOccurrence } from '../src/tasks/repeat.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldKinds, activeKinds, markKinds, kindOf, stageOf, stageAfter, stageChange, missingFor, kindChange, kindDraftChange, stageId } from '../web/kinds.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxOf } from '../web/boxes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boardColumns, columnMove, columnOf } from '../web/boardcols.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { undoOf } from '../web/taskactions.js';

const now = new Date(2026, 11, 24, 12);
const kinds = foldKinds([], kindsConfig.kinds);
const [plain, visit] = kinds;
const mine = { author: 'me', responsible: 'me', executors: ['me'] };
const t = (extra: object = {}): any => ({ id: uuid(), title: 'Дело', status: 'todo', roles: mine, items: [], kids: [], works: [], ...extra });
const kindEvent = (id: string, task_kind: object, ts = '2026-12-24T10:00:00.000Z') => event({ kind: 'task_kind_change', ts, payload: { ref: { type: 'task_kind', id }, data: { task_kind } } });

test('the registry: the plain kind and «Выезд» are on, the other two are examples; every stage stands on a common status; the contract takes them', () => {
  assert.deepEqual(activeKinds(kinds).map((kind: any) => kind.title), ['Дело', 'Выезд']);
  for (const kind of kindsConfig.kinds) {
    const change = kindEvent(kind.id, { op: 'create', title: kind.title, stages: kind.stages });
    validateEvent(change); checkTask(change);
    assert.ok(kind.stages.every((stage) => ['todo', 'doing', 'waiting', 'review'].includes(stage.base)));
  }
  assert.throws(() => checkTask(kindEvent(uuid(), { op: 'create', title: 'X', stages: [{ id: 'a', title: 'A', base: 'todo' }, { id: 'a', title: 'B', base: 'todo' }] })), /повторяются/);
  assert.throws(() => checkTask(kindEvent(uuid(), { op: 'create' })), /названия/);
});

test('the owner changes a kind and makes one; tasks on a removed stage stand on the first', () => {
  const own = uuid();
  const folded = foldKinds([kindEvent(visit.id, { op: 'update', title: 'Поездка', stages: [{ id: 'planned', title: 'План', base: 'todo' }] }), kindEvent(own, { op: 'create', title: 'Ремонт', stages: [] }), kindEvent(uuid(), { op: 'update', title: 'нет такого' })], kindsConfig.kinds);
  assert.deepEqual(folded.filter((kind: any) => kind.status === 'active').map((kind: any) => kind.title), ['Дело', 'Поездка', 'Ремонт']);
  assert.equal(stageOf(t({ stage: 'bill' }), folded.find((kind: any) => kind.id === visit.id)).id, 'planned');
});

test('the kind: the task\'s own, else its project\'s; not for a subtask or a task given to me; «Дело» in such a project is said aloud', () => {
  const projects = [{ id: 'p', task_kind: visit.id }];
  assert.equal(kindOf(t({ project: 'p' }), kinds, projects).id, visit.id);
  assert.equal(kindOf(t({ project: 'p', kind_id: plain.id }), kinds, projects).id, plain.id);
  assert.equal(kindOf(t({ project: 'p', parent: 'x' }), kinds, projects), null);
  assert.equal(kindOf(t({ project: 'p', given: {} }), kinds, projects), null);
  assert.equal(kindOf(t(), kinds, projects), null);
  assert.equal(kindOf(t({ kind_id: 'gone' }), kinds, projects), null);
  assert.deepEqual(kindChange(t(), visit), { kind_id: visit.id, stage: null });
  const [marked, closed] = markKinds([t({ project: 'p' }), t({ project: 'p', status: 'done' })], kinds, projects.map((project) => ({ ...project })));
  assert.deepEqual([marked.stageNow.id, closed.stageNow], ['agree', null]);
});

test('through «Выезд»: each stage sets its status, so the boxes follow; a visit without an hour or lines is asked for them', () => {
  let task = t({ start: { date: '2026-12-26', time: null } });
  const go = (id: string) => { const stage = visit.stages.find((item: any) => item.id === id); task = { ...task, ...stageChange(task, stage) }; return [task.status, boxOf(task, now)]; };
  assert.equal(missingFor(task, visit.stages[1]), 'start');
  assert.equal(missingFor({ ...task, start: { date: '2026-12-26', time: '10:00' } }, visit.stages[1]), null);
  task.start = { date: '2026-12-26', time: '10:00' };
  assert.deepEqual(go('planned'), ['todo', 'scheduled']);
  assert.deepEqual(task.reminders.map((item: any) => [item.before_min, item.of]), [[60, 'start']]);
  assert.deepEqual(go('onsite'), ['doing', 'today']);
  assert.equal(missingFor(task, visit.stages[3]), 'rows');
  assert.equal(missingFor(task, visit.stages[3], { works: [{ type: 'P' }], types: [{ id: 'P', role: 'payment' }] }), 'rows', 'a payment is not what was done');
  assert.equal(missingFor(task, visit.stages[3], { works: [{ type: null, qty: 30 }] }), null);
  assert.deepEqual(go('bill'), ['waiting', 'waiting']);
  assert.equal(stageAfter(task, visit), null, 'after the last stage — «Готово»');
  go('planned');
  assert.equal(task.reminders.length, 1, 'passed twice, reminded once');
  validateEvent(event({ kind: 'task_change', payload: { ref: { type: 'task', id: task.id }, data: { task: { op: 'update', ...stageChange(t(), visit.stages[1]) } } } }));
});

test('a stage brings its subtasks once, and «Вернуть» takes them away', () => {
  const stage = { id: 's', title: 'Сбор', base: 'todo', steps: ['Взять кабель', 'Взять дрель'] };
  const change = stageChange(t({ items: [{ id: '1', text: 'взять кабель ' }] }), stage);
  assert.deepEqual(change.items_add.map((item: any) => item.text), ['Взять дрель']);
  assert.deepEqual(undoOf(t(), change), { stage: null, items_remove: [change.items_add[0].id] });
  assert.equal(stageChange(t({ kids: [{ title: 'Взять дрель' }], items: [{ id: '1', text: 'Взять кабель' }] }), stage).items_add, undefined);
});

test('a board by stages: columns of the project\'s kind, the others in «Без этапов»; a drop is a move to the stage', () => {
  const project: any = { id: 'p', sections: [], task_kind: visit.id };
  const tasks = [t({ project: 'p', stage: 'onsite', status: 'doing' }), t({ project: 'p' }), t({ project: 'p', kind_id: plain.id })];
  markKinds(tasks, kinds, [project]);
  const columns = boardColumns(project, tasks, { columns: 'stage', now });
  assert.deepEqual(columns.map((column: any) => [column.title, column.tasks.length]), [['Без этапов', 1], ['Согласовать', 1], ['Назначено', 0], ['В работе', 1], ['Счёт', 0], ['Готово', 0]]);
  assert.equal(columnOf(tasks[0], project, 'stage', now), 'col:stage:onsite');
  assert.equal(columnMove(tasks[1], 'col:stage:bill', project, 'stage', now).stage.id, 'bill');
  assert.equal(columnMove(tasks[1], 'col:stage:agree', project, 'stage', now), null);
  assert.match(columnMove(tasks[2], 'col:stage:bill', project, 'stage', now).error, /Вид/);
  assert.deepEqual(columnMove(tasks[1], 'col:done', project, 'stage', now), { done: true });
  assert.deepEqual(boardColumns({ id: 'q', sections: [] }, [t()], { columns: 'stage', now }).map((column: any) => column.title), ['Без этапов', 'Готово']);
});

test('the window of a kind: names are needed and differ, empty stages go, an unchanged kind writes nothing', () => {
  assert.equal(kindDraftChange(null, { title: ' ', stages: [] }).error, 'Назовите вид');
  assert.equal(kindDraftChange(null, { title: 'Ремонт', stages: [{ id: 's1', title: 'А', base: 'todo', steps: [] }, { id: 's2', title: 'а', base: 'todo', steps: [] }] }).error, 'Этапы называются одинаково');
  assert.deepEqual(kindDraftChange(null, { title: 'Ремонт', stages: [{ id: 's1', title: ' Приём ', base: 'todo', next: '', steps: [''] }, { id: 's2', title: '', base: 'todo', steps: [] }] }).change,
    { op: 'create', title: 'Ремонт', stages: [{ id: 's1', title: 'Приём', base: 'todo' }], status: 'active' });
  assert.equal(kindDraftChange(visit, { title: visit.title, stages: visit.stages.map((stage: any) => ({ ...stage, steps: [] })) }).change, null);
  assert.equal(stageId(['s1', 's3']), 's2');
});

test('the next time of a repeating task keeps its kind and begins at the first stage', () => {
  const next: any = nextOccurrence({ ...t({ kind_id: visit.id, stage: 'bill', start: { date: '2026-12-24', time: '10:00' }, repeat: { every: 'week', n: 1 } }), messages: [], created_by: 'me', created_at: '', updated_at: '' }, new Date('2026-12-24T12:00:00Z'));
  assert.deepEqual([next.kind_id, next.stage], [visit.id, undefined]);
});
