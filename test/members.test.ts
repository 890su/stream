// Members of a project (design docs/plans/2026-12-25-project-app-design.md, stage 2): who sees which task of it, from when. Names are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldProjects } from '../web/projects.js';
import { accessOf, memberProjects } from '../src/share/members.ts';

const P = '11111111-1111-4111-8111-111111111111';
const SUB = '22222222-2222-4222-8222-222222222222';
const ANNA = 'a1';
const PIOTR = 'p1';
let clock = 0;
const project = (id: string, data: Record<string, unknown>) => ({ id: `e${clock}`, ts: `2026-12-25T08:${String(clock++).padStart(2, '0')}:00Z`, kind: 'project_change', payload: { ref: { type: 'project', id }, data: { project: data } } });
const events = [
  project(P, { op: 'create', title: 'Сайт' }),
  project(SUB, { op: 'create', title: 'Обслуживание', parent: P }),
  project(P, { op: 'update', members: [{ user: ANNA, sees: 'own', money: false }] }),
  project(P, { op: 'update', members: [] }),
  project(P, { op: 'update', members: [{ user: ANNA, sees: 'own', money: false }, { user: PIOTR, sees: 'all', money: true, clients: true }] }),
];
const projects = foldProjects(events);
const byId = new Map<string, any>(projects.map((item: any) => [item.id, item]));
const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, project: P, roles: { executors: ['me'] }, createdBy: 'me', status: 'todo', ...extra });

test('the fold keeps the members and since when each stands there without a break', () => {
  const site = byId.get(P) as any;
  assert.deepEqual(site.members.map((member: any) => member.user), [ANNA, PIOTR]);
  assert.equal(site.memberSince[ANNA], events[4]!.ts, 'taken out and back: from the last adding');
  assert.equal(site.memberSince[PIOTR], events[4]!.ts);
  assert.deepEqual((byId.get(SUB) as any).members, []);
});

test('«Только свои» sees what they do or made, «Все задачи» everything, nobody the bin', () => {
  const hers = task('t1', { roles: { executors: [`user:${ANNA}`] } });
  const made = task('t2', { createdBy: `contact:user:${ANNA}` });
  const other = task('t3');
  assert.deepEqual([hers, made, other].map((item) => Boolean(accessOf(item, byId, ANNA))), [true, true, false]);
  assert.deepEqual([hers, made, other].map((item) => Boolean(accessOf(item, byId, PIOTR))), [true, true, true]);
  const access = accessOf(hers, byId, ANNA)!;
  assert.deepEqual([access.project, access.sees, access.money, access.clients, access.executor, access.since], [P, 'own', false, false, true, events[4]!.ts]);
  assert.equal(accessOf(task('t4', { trashed: true }), byId, PIOTR), null);
  assert.equal(accessOf(task('t5', { project: null }), byId, PIOTR), null);
  assert.equal(accessOf(other, byId, 'stranger'), null);
});

test('a subproject only with «И вложенные»', () => {
  const inSub = task('t6', { project: SUB });
  assert.equal(accessOf(inSub, byId, PIOTR), null);
  const nested = foldProjects([...events, project(P, { op: 'update', members: [{ user: PIOTR, sees: 'all', money: false, nested: true }] })]);
  const nestedById = new Map<string, any>(nested.map((item: any) => [item.id, item]));
  assert.equal(accessOf(inSub, nestedById, PIOTR)?.project, SUB);
  assert.deepEqual(memberProjects(nested, PIOTR).map((item: any) => item.project.id).sort(), [P, SUB].sort());
  assert.deepEqual(memberProjects(projects, PIOTR).map((item: any) => item.project.id), [P]);
});
