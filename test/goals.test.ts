import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldGoals, goalPage, goalCounts, goalTasks, goalByName, markGoals } from '../web/goals.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldProjects, markNext, isInactive, defaultSections, KINDS } from '../web/projects.js';
import { temporaryStore, event } from './helpers.ts';

// Goals above projects (CONCEPT.md §2.12, stage 3, 2026-12-02). Names are made up.
const G1 = 'a1111111-1111-4111-8111-111111111111';
const G2 = 'a2222222-2222-4222-8222-222222222222';
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const P3 = '33333333-3333-4333-8333-333333333333';
let n = 0;
const at = () => `2026-12-02T10:00:${String(++n).padStart(2, '0')}.000Z`;
const goalEvent = (id: string, goal: Record<string, unknown>) => ({ id: `g${n}`, schema_version: 1, source: 'app', author: 'me', ts: at(), kind: 'goal_change', payload: { ref: { type: 'goal', id }, data: { goal } } });
const projectEvent = (id: string, project: Record<string, unknown>) => ({ id: `p${n}`, schema_version: 1, source: 'app', author: 'me', ts: at(), kind: 'project_change', payload: { ref: { type: 'project', id }, data: { project } } });
const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, status: 'todo', filed: false, roles: { executors: ['me'], responsible: 'me' }, updatedAt: '2026-12-02T10:00:00Z', ...extra });

test('goals fold from changes: a change of an unknown goal is ignored, position and title order', () => {
  const goals = foldGoals([
    goalEvent(G2, { op: 'update', title: 'Нет такой' }),
    goalEvent(G1, { op: 'create', title: 'Запустить сайт' }),
    goalEvent(G2, { op: 'create', title: 'Переехать', due: '2027-03-01' }),
    goalEvent(G1, { op: 'update', description: 'К лету', status: 'active' }),
    goalEvent(G2, { op: 'update', pos: 1 }),
  ]);
  assert.deepEqual(goals.map((goal: any) => [goal.title, goal.description, goal.due, goal.status]), [['Переехать', '', '2027-03-01', 'active'], ['Запустить сайт', 'К лету', null, 'active']]);
  assert.equal(goalByName(goals, 'запуст')?.id, G1);
  assert.equal(goalByName(goals, 'нет'), null);
});

test('a goal page: progress over the goal projects and its own tasks, a missing next step', () => {
  const goals = foldGoals([goalEvent(G1, { op: 'create', title: 'Запустить сайт' })]);
  const projects = foldProjects([
    projectEvent(P1, { op: 'create', title: 'Дизайн', kind: 'goal', sections: defaultSections('goal'), goal: G1 }),
    projectEvent(P2, { op: 'create', title: 'Тексты', parent: P1 }),
    projectEvent(P3, { op: 'create', title: 'Чужой' }),
  ]);
  const tasks = [
    task('a', { project: P1, section: 'next' }), task('b', { project: P1, status: 'done' }), task('c', { project: P2 }), task('d', { project: P2, status: 'cancelled' }),
    task('e', { goal: G1 }), task('f', { goal: G1, status: 'done' }), task('x', { project: P3 }), task('y', { goal: G1, unconfirmed: true }),
  ];
  const page = goalPage(goals[0], projects, tasks);
  assert.deepEqual([page.done, page.total], [2, 5], 'a, b, c, e, f count; cancelled, unconfirmed and strangers do not');
  assert.deepEqual(page.direct.map((item: any) => item.id), ['e', 'f']);
  assert.equal(page.rows[0].lacksNext, false);
  assert.equal(goalPage(goals[0], projects, tasks.filter((item) => item.id !== 'a')).rows[0].lacksNext, true, 'the «next» section is empty');
  assert.deepEqual(goalTasks(goals[0], projects, tasks).map((item: any) => item.id).sort(), ['a', 'b', 'c', 'd', 'e', 'f', 'y']);
  assert.equal(goalCounts(goals, projects, tasks).get(G1), 3, 'open: a, c (a nested project), e; not the unconfirmed one');
  markGoals(tasks, goals, projects);
  assert.equal((tasks[2] as any).goalTitle, 'Запустить сайт', 'a task takes the goal of its project');
  assert.equal((tasks[6] as any).goalTitle, null);
});

test('a project that has not begun: someday or a start ahead; its tasks are no next steps', () => {
  const projects = foldProjects([
    projectEvent(P1, { op: 'create', title: 'Скоро', kind: 'goal', sections: defaultSections('goal'), start: '2026-12-10' }),
    projectEvent(P2, { op: 'create', title: 'Когда-нибудь', kind: 'goal', sections: defaultSections('goal'), someday: true }),
    projectEvent(P3, { op: 'create', title: 'Идёт', kind: 'goal', sections: defaultSections('goal'), start: '2026-12-01' }),
  ]);
  const byId = new Map<string, any>(projects.map((item: any) => [item.id, item]));
  assert.deepEqual([P1, P2, P3].map((id) => isInactive(byId.get(id), '2026-12-02')), [true, true, false]);
  assert.equal(isInactive(byId.get(P1), '2026-12-10'), false, 'the day of the start it is active');
  const tasks = [P1, P2, P3].map((id, index) => task(`t${index}`, { project: id, section: 'next' }));
  markNext(tasks, projects, '2026-12-02');
  assert.deepEqual(tasks.map((item: any) => item.next), [false, false, true]);
  assert.equal(KINDS.goal, 'Проект с результатом');
});

test('the store takes goal_change, the goal fields of a project and a task, and refuses a nameless goal', () => {
  const storage = temporaryStore();
  try {
    const add = (item: ReturnType<typeof event>) => storage.store.appendEvent(item);
    add(event({ kind: 'goal_change', payload: { ref: { type: 'goal', id: G1 }, data: { goal: { op: 'create', title: 'Запустить сайт', due: '2027-01-31' } } } }));
    assert.throws(() => add(event({ kind: 'goal_change', payload: { ref: { type: 'goal', id: G2 }, data: { goal: { op: 'create' } } } })), /400/);
    assert.throws(() => add(event({ kind: 'goal_change', payload: { ref: { type: 'project', id: G2 }, data: { goal: { op: 'create', title: 'Не цель' } } } })), /400/);
    add(event({ kind: 'project_change', payload: { ref: { type: 'project', id: P1 }, data: { project: { op: 'create', title: 'Дизайн', goal: G1, start: '2026-12-10', someday: false, context: null } } } }));
    add(event({ kind: 'task_change', payload: { ref: { type: 'task', id: crypto.randomUUID() }, data: { task: { op: 'create', title: 'Нарисовать главную', goal: G1 } } } }));
    assert.throws(() => add(event({ kind: 'project_change', payload: { ref: { type: 'project', id: P2 }, data: { project: { op: 'create', title: 'Плохой', goal: 'not-a-uuid' } } } })), /400/);
  } finally { storage.cleanup(); }
});

test('a list groups by goal: the task\'s own goal or its project\'s, tasks without one last', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { groupsOf, GROUPINGS } = await import('../web/tasklist.js');
  const goals = foldGoals([{ id: 'e1', kind: 'goal_change', ts: '2026-12-02T08:00:00.000Z', payload: { ref: { type: 'goal', id: G1 }, data: { goal: { op: 'create', title: 'Запустить сайт', status: 'active' } } } },
    { id: 'e2', kind: 'goal_change', ts: '2026-12-02T08:01:00.000Z', payload: { ref: { type: 'goal', id: G2 }, data: { goal: { op: 'create', title: 'Порядок в офисе', status: 'active' } } } }]);
  const projects = [{ id: P1, title: 'Дизайн', goal: G1, status: 'active' }];
  const tasks = [{ id: 'a', title: 'A', project: P1 }, { id: 'b', title: 'B', goal: G2 }, { id: 'c', title: 'C' }, { id: 'd', title: 'D', goal: G1 }];
  markGoals(tasks, goals, projects);
  assert.equal(GROUPINGS.goal, 'По цели');
  const groups = groupsOf(tasks, 'goal', () => []).map((group: any) => [group.title, group.tasks.map((item: any) => item.id)]);
  assert.deepEqual(groups, [['◎ Запустить сайт', ['a', 'd']], ['◎ Порядок в офисе', ['b']], ['Без цели', ['c']]]);
});
