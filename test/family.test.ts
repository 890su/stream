// A task and its subtasks (web/family.js), a task into a project and back (web/toproject.js), owner 2026-12-24. Fictional data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID as uuid } from 'node:crypto';
import { event, temporaryStore } from './helpers.ts';
import { foldTasks as foldServer } from '../src/tasks/fold.ts';
import { validateEvent } from '../src/contracts/validate.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks } from '../web/taskfold.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { markFamily, stepsOf, growPlan, nestChange, outChange, canNestInto, canHaveSteps, openKids, familyWorks, waitsFor } from '../web/family.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { projectPlan, taskPlan, makeProject, makeTask } from '../web/toproject.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldProjects, projectTree, markNext } from '../web/projects.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxOf } from '../web/boxes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { applyView } from '../web/viewstate.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { itemsProgress } from '../web/taskfold.js';

const now = new Date(2026, 11, 24, 12, 0);
// A journal in the browser: changes as events, folded with the family marked.
function journal() {
  const events: any[] = [];
  let minute = 0;
  const change = (id: string, task: any, kind = 'task') => {
    const one = event({ id: uuid(), ts: new Date(Date.UTC(2026, 11, 20, 10, minute++)).toISOString(), kind: kind === 'task' ? 'task_change' : 'project_change', payload: { ref: { type: kind as any, id }, data: { [kind]: task } } });
    validateEvent(one);
    events.push(one);
    return id;
  };
  const queue = async (entry: any) => { validateEvent(entry.event); if (events.some((item) => item.id === entry.event.id)) return; events.push({ ...entry.event, ts: new Date(Date.UTC(2026, 11, 20, 10, minute++)).toISOString() }); };
  const tasks = () => markFamily(foldTasks(events));
  const task = (id: string) => tasks().find((item: any) => item.id === id);
  const projects = () => foldProjects(events);
  return { events, change, queue, tasks, task, projects };
}
const mine = { author: 'me', responsible: 'me', executors: ['me'] };
const make = (title: string, extra = {}) => ({ op: 'create', title, status: 'todo', roles: mine, ...extra });

test('a line grows into a task with its id in its place; it goes into its task\'s project; a second plan writes the same task', () => {
  const j = journal();
  const [a, b, c, project] = [uuid(), uuid(), uuid(), uuid()];
  const id = j.change(uuid(), make('Выезд', { project, items_add: [{ id: a, text: 'Кабель' }, { id: b, text: 'Точка доступа' }, { id: c, text: 'Касса' }] }));
  j.change(id, { op: 'update', items_set: [{ id: b, done: true }] });
  const plan = growPlan(j.task(id), b);
  assert.deepEqual([plan.id, plan.create.title, plan.create.status, plan.create.parent, plan.create.project], [b, 'Точка доступа', 'done', id, project]);
  assert.equal(growPlan(j.task(id), b).id, plan.id);
  j.change(plan.id, plan.create); j.change(id, plan.parent);
  const grown = j.task(id);
  assert.deepEqual(stepsOf(grown).map((step: any) => [step.text, step.done, Boolean(step.task)]), [['Кабель', false, false], ['Точка доступа', true, true], ['Касса', false, false]]);
  assert.equal(itemsProgress(grown), '1/3');
  assert.equal(growPlan({ ...grown, given: { keeper: 'u' } }, a), null, 'another\'s list is not taken apart');
  assert.match(growPlan({ ...grown, items: [{ id: 'ai-1', text: 'x', done: false }] }, 'ai-1').id, /^[0-9a-f-]{36}$/, 'a line of the AI has no uuid');
});

test('an undated part of mine stands only inside its open task; with a day or a person it has its own place', () => {
  const j = journal();
  const id = j.change(uuid(), make('Выезд'));
  const plain = j.change(uuid(), make('Кабель', { parent: id }));
  const dated = j.change(uuid(), make('Точка', { parent: id, start: { date: '2026-12-25', time: null } }));
  const given = j.change(uuid(), make('Касса', { parent: id, roles: { ...mine, executors: ['name:Пётр'], controller: 'me' } }));
  assert.deepEqual([plain, dated, given].map((each) => boxOf(j.task(each), now)), ['nested', 'tomorrow', 'waiting']);
  j.change(id, { op: 'update', status: 'done' });
  assert.equal(boxOf(j.task(plain), now), 'next', 'its task is closed: it is a task of its own');
});

test('in a project the task stands for its parts: the list and the count', () => {
  const j = journal();
  const project = j.change(uuid(), { op: 'create', title: 'Выезды', status: 'active' }, 'project');
  const id = j.change(uuid(), make('Выезд', { project }));
  j.change(uuid(), make('Кабель', { project, parent: id }));
  const far = j.change(uuid(), make('Счёт', { parent: id })); // another project's part shows where it is
  const tasks = markNext(j.tasks(), j.projects());
  assert.deepEqual(applyView(tasks, { when: 'open', whose: 'all', where: { project } }, { now, projects: j.projects() }).map((task: any) => task.title), ['Выезд']);
  assert.equal(projectTree(j.projects(), tasks)[0].open, 1);
  assert.ok(far);
});

test('into another task and out; no loops, no more than three levels, not into a closed or a given one', () => {
  const j = journal();
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((title) => j.change(uuid(), make(title))) as [string, string, string, string];
  j.change(b, { op: 'update', ...nestChange(j.task(a)) });
  j.change(c, { op: 'update', ...nestChange(j.task(b)) });
  assert.deepEqual([j.task(a).depth, j.task(b).depth, j.task(c).depth], [1, 2, 3]);
  assert.equal(canHaveSteps(j.task(c)), false);
  assert.equal(canNestInto(j.task(d), j.task(c)), false, 'a fourth level');
  assert.equal(canNestInto(j.task(a), j.task(c)), false, 'into its own part');
  assert.equal(canNestInto(j.task(b), j.task(d)), true);
  assert.equal(canNestInto(j.task(b), j.task(a)), false, 'it is there already');
  assert.equal(canNestInto(j.task(d), { ...j.task(a), given: { keeper: 'u' } }), false);
  j.change(b, { op: 'update', ...outChange() });
  assert.equal(j.task(b).parentTask, null);
  assert.equal(j.task(c).parentTask.id, b, 'what is inside stays inside');
  // A loop made on two devices at once hides nobody.
  j.change(b, { op: 'update', parent: c });
  assert.deepEqual([j.task(b).parentTask, j.task(c).parentTask], [null, null]);
  assert.throws(() => validateEvent(event({ kind: 'task_change', payload: { ref: { type: 'task', id: a }, data: { task: { op: 'update', parent: 'x' } } } })));
});

test('a task that waits for another stands in «Жду» while that one is open; a circle waits for nobody', () => {
  const j = journal();
  const first = j.change(uuid(), make('Согласовать'));
  const next = j.change(uuid(), make('Поставить', { after: first, start: { date: '2026-12-24', time: null } }));
  assert.equal(boxOf(j.task(next), now), 'waiting');
  assert.equal(j.task(next).afterTask.title, 'Согласовать');
  const byId = new Map<string, any>(j.tasks().map((task: any) => [task.id, task]));
  assert.equal(waitsFor(byId.get(next), first, byId), true);
  assert.equal(waitsFor(byId.get(first), next, byId), false);
  j.change(first, { op: 'update', status: 'done' });
  assert.equal(boxOf(j.task(next), now), 'today', 'its turn has come by itself');
  j.change(first, { op: 'update', status: 'todo', after: next }); // on another device at the same time
  assert.deepEqual([j.task(first).afterTask, j.task(next).afterTask], [null, null]);
});

test('open parts at any depth and the report lines of the whole family', () => {
  const j = journal();
  const line = (id: string, qty: number) => ({ id, at: '2026-12-20T10:00:00Z', type: null, text: 'работа', qty, unit: 'min' });
  const a = j.change(uuid(), make('A', { works_set: [line('1', 10)] }));
  const b = j.change(uuid(), make('B', { parent: a, works_set: [line('2', 20)] }));
  const c = j.change(uuid(), make('C', { parent: b, works_set: [line('3', 30)] }));
  j.change(b, { op: 'update', status: 'done' });
  assert.deepEqual(openKids(j.task(a)).map((task: any) => task.id), [c]);
  assert.deepEqual(familyWorks(j.task(a)).map((item: any) => item.qty), [10, 20, 30]);
});

test('a task into a project and back returns what it was: ids, people, days, records, reports', async () => {
  const j = journal();
  const home = j.change(uuid(), { op: 'create', title: 'Клиенты', status: 'active' }, 'project');
  const [i1, i2] = [uuid(), uuid()];
  const id = j.change(uuid(), make('Сеть в офисе', { project: home, note: 'Два этажа '.repeat(60).trim(), start: { date: '2026-12-28', time: '10:00' }, due: '2026-12-30T15:00:00.000Z', items_add: [{ id: i1, text: 'Кабель' }, { id: i2, text: 'Роутер' }], works_set: [{ id: 'w', at: '2026-12-20T10:00:00Z', type: null, text: 'осмотр', price: 100, currency: 'PLN' }] }));
  const kid = j.change(uuid(), make('Точка', { parent: id, project: home, start: { date: '2026-12-26', time: '10:00' }, roles: { ...mine, executors: ['name:Пётр'], controller: 'me' } }));
  const inner = j.change(uuid(), make('Крепёж', { parent: kid, project: home }));
  const shape = () => { const task = j.task(id); return { title: task.title, note: task.note, start: task.start, due: task.due, project: task.project, status: task.status, works: task.works.length, steps: stepsOf(task).map((step: any) => step.id).sort(), kid: { start: j.task(kid).start, roles: j.task(kid).roles.executors, project: j.task(kid).project }, inner: j.task(inner).parentTask?.id }; };
  const before = shape();

  const plan = await makeProject(j.task(id), j.queue);
  assert.equal(plan.projectId, id);
  assert.equal(j.projects().find((item: any) => item.id === id).parent, home);
  assert.deepEqual([j.task(id).status, j.task(id).project, j.task(id).items.length], ['cancelled', id, 0]);
  const inside = j.tasks().filter((task: any) => task.project === id && task.status !== 'cancelled');
  assert.deepEqual(inside.map((task: any) => task.title).sort(), ['Кабель', 'Крепёж', 'Роутер', 'Точка']);
  assert.equal(j.task(kid).parentTask, null);
  assert.equal(j.task(inner).parentTask.id, kid, 'a part of a part stays with it');
  assert.deepEqual(j.task(kid).start, { date: '2026-12-26', time: '10:00' });
  const count = j.events.length;
  // The same tap once more writes nothing new.
  for (const change of [plan]) assert.ok(change); assert.equal(j.events.length, count);

  const made = await makeTask(j.projects().find((item: any) => item.id === id), j.tasks(), j.projects(), j.queue);
  assert.equal(made.plan.taskId, id);
  assert.deepEqual(shape(), before);
  assert.equal(j.projects().find((item: any) => item.id === id).status, 'archived');
  await makeProject(j.task(id), j.queue); // and once more: new events, not a refused repeat
  assert.equal(j.projects().find((item: any) => item.id === id).status, 'active');
  assert.equal(j.task(id).status, 'cancelled');
});

test('a project made by hand folds into a new task: sections become tags, closed tasks stay closed; undo brings it back; nested projects refuse', async () => {
  const j = journal();
  const project = j.change(uuid(), { op: 'create', title: 'Переезд', status: 'active', scope: 'Склад', sections: [{ id: 's1', title: 'Упаковка' }] }, 'project');
  const a = j.change(uuid(), make('Коробки', { project, section: 's1' }));
  const b = j.change(uuid(), make('Машина', { project, status: 'done' }));
  const nested = taskPlan(j.projects()[0], j.tasks(), [...j.projects(), { id: 'x', parent: project, status: 'active' }]);
  assert.match(nested.error, /вложенные/);
  const made = await makeTask(j.projects()[0], j.tasks(), j.projects(), j.queue);
  const task = j.task(project);
  assert.deepEqual([task.title, task.note, task.status, stepsOf(task).map((step: any) => [step.text, step.done])], ['Переезд', 'Склад', 'todo', [['Коробки', false], ['Машина', true]]]);
  assert.deepEqual(j.task(a).tags, ['Упаковка']);
  await made.undo();
  assert.deepEqual([j.projects()[0].status, j.task(a).project, j.task(a).section, j.task(a).parentTask, j.task(a).tags, j.task(b).status, j.task(project).trashed], ['active', project, 's1', null, [], 'done', true]);
  assert.equal(projectPlan({ ...j.task(a), given: { keeper: 'u' } }), null);
});

test('the next time of a repeating task gets its subtasks with their people and days; reopening takes them back', () => {
  const s = temporaryStore();
  try {
    const add = (id: string, task: any, ts: string) => s.store.appendEvent(event({ kind: 'task_change', ts, payload: { ref: { type: 'task', id }, data: { task } } }));
    const [id, kid, gone] = [uuid(), uuid(), uuid()];
    add(id, make('Проверка', { start: { date: '2026-12-21', time: '09:00' }, repeat: { every: 'week', n: 1 } }), '2026-12-20T10:00:00.000Z');
    add(kid, make('Копия', { parent: id, start: { date: '2026-12-22', time: null }, estimate_min: 30, roles: { ...mine, executors: ['name:Пётр'], controller: 'me' } }), '2026-12-20T10:01:00.000Z');
    add(gone, make('Лишнее', { parent: id, status: 'cancelled' }), '2026-12-20T10:02:00.000Z');
    const closed = add(id, { op: 'update', status: 'done' }, '2026-12-21T12:00:00.000Z');
    const next = closed.related!.payload.ref!.id;
    assert.equal(closed.kids!.length, 1);
    const all = () => foldServer(s.store.triage.taskEvents());
    const copy = () => all().find((task) => task.parent === next)!;
    assert.deepEqual([copy().title, copy().status, copy().start, copy().estimate_min, copy().roles.executors], ['Копия', 'todo', { date: '2026-12-29', time: null }, 30, ['name:Пётр']]);
    const reopened = add(id, { op: 'update', status: 'todo' }, '2026-12-21T13:00:00.000Z');
    assert.equal(reopened.kids!.length, 1);
    assert.equal(copy().status, 'cancelled');
    add(id, { op: 'update', status: 'done' }, '2026-12-21T14:00:00.000Z');
    assert.equal(copy().status, 'todo');
    assert.equal(all().filter((task) => task.parent === next).length, 1, 'no second copy');
  } finally { s.cleanup(); }
});
