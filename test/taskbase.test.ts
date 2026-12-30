// The base of the task manager after Doit.im (design 2026-12-14, stage 1): ⚡ and a move, undated tasks of inactive projects, the local day of a
// due, a due that holds a task, «Сделать проектом» with everything linked. Made-up tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Buildless client module.
import { BOXES, boxChange, boxOf } from '../web/boxes.js';
// @ts-expect-error Buildless client module.
import { markNext } from '../web/projects.js';
// @ts-expect-error Buildless client module.
import { dueHold } from '../web/duehold.js';
// @ts-expect-error Buildless client module.
import { dueDay } from '../web/taskfold.js';
// @ts-expect-error Buildless client module.
import { parseQuick, parsedWords } from '../web/quickparse.js';
// @ts-expect-error Buildless client module.
import { originOf, projectPlan } from '../web/toproject.js';

const now = new Date('2026-12-14T12:00:00');
const mine = { author: 'me', responsible: 'me', executors: ['me'], controller: null, watchers: [], counterparty: null, members: [] };
const t = (id: string, data: Record<string, unknown> = {}): any => ({ id, title: id, status: 'todo', roles: mine, items: [], messages: [], ...data });

test('⚡ goes out when the task is moved to another day or list, and stays for today', () => {
  const doing = t('a', { status: 'doing' });
  for (const box of ['tomorrow', 'scheduled', 'next', 'someday']) {
    const change = boxChange(doing, box, { now });
    assert.deepEqual([change.status, boxOf({ ...doing, ...change }, now)], ['todo', box]);
  }
  assert.equal(boxChange(doing, 'today', { now }).status, undefined);
});

test('undated tasks of a project that is not active are no next actions, dated ones keep their day, and nothing is lost', () => {
  const project = (id: string, data: Record<string, unknown> = {}) => ({ id, title: id, status: 'active', kind: 'goal', sections: [], ...data });
  const projects = [project('on'), project('paused', { status: 'paused' }), project('later', { start: '2027-01-10' }), project('someday', { someday: true }), project('done', { status: 'done' })];
  const tasks = [t('free'), t('gone', { project: 'deleted' }), ...projects.flatMap((item) => [t(`${item.id}-undated`, { project: item.id }), t(`${item.id}-dated`, { project: item.id, start: { date: '2026-12-14' } }), t(`${item.id}-waits`, { project: item.id, status: 'waiting' })])];
  markNext(tasks, projects, '2026-12-14');
  const inBox = (box: string) => tasks.filter((task) => boxOf(task, now) === box).map((task) => task.id);
  assert.deepEqual(inBox('next'), ['free', 'gone', 'on-undated']);
  assert.deepEqual(inBox('parked'), ['paused-undated', 'later-undated', 'someday-undated', 'done-undated']);
  assert.equal(inBox('today').length, 5);
  assert.ok(tasks.every((task: any) => boxOf(task, now) === 'parked' || BOXES.some((box: any) => box.id === boxOf(task, now))), 'every task is in a box or parked');
  assert.equal(BOXES.some((box: any) => box.id === 'parked'), false);
});

test('a due with a time falls on its local day; «до завтра 18:00» keeps the hour', () => {
  const near = new Date('2026-12-15T00:30:00');
  assert.equal(dueDay({ due: near.toISOString() }), '2026-12-15');
  assert.equal(boxOf(t('a', { due: near.toISOString() }), now), 'tomorrow');
  const parsed = parseQuick('Позвонить до завтра 18:00', { now });
  assert.deepEqual([parsed.title, parsed.due], ['Позвонить', new Date('2026-12-15T18:00:00').toISOString()]);
  assert.deepEqual(parsedWords(parsed, { now }), ['до завтра 18:00']);
  assert.equal(parseQuick('Позвонить до завтра', { now }).due, '2026-12-15');
});

test('a due that holds the task says so and offers the new day, with its hour', () => {
  const task = t('a', { due: '2026-12-14' });
  assert.deepEqual(dueHold(task, boxChange(task, 'tomorrow', { now }), now), { text: 'Срок 14.12: задача осталась в «Сегодня»', label: 'Перенести срок', due: '2026-12-15' });
  const timed = t('b', { due: new Date('2026-12-14T18:00:00').toISOString() });
  assert.equal(dueHold(timed, boxChange(timed, 'tomorrow', { now }), now).due, new Date('2026-12-15T18:00:00').toISOString());
  const dated = t('c', { start: { date: '2026-12-14' }, due: '2026-12-20' });
  assert.deepEqual(dueHold(dated, boxChange(dated, 'next', { now }), now), { text: 'Срок 20.12: задача осталась в «Запланировано»', label: 'Убрать срок', due: null });
  assert.equal(dueHold(dated, boxChange(dated, 'tomorrow', { now }), now), null);
  assert.equal(dueHold(task, { priority: 2 }, now), null);
});

test('«Сделать проектом» loses no link: roles and the client on every task, notes, comments and messages on the first open one', () => {
  const roles = { ...mine, executors: ['tg:7'], controller: 'me', members: ['tel:+48600100200'] };
  const plan = projectPlan(t('a', { title: 'Склад', roles, counterparty: 'k1', muted: ['tg:7'], messages: ['m1', 'n1'], keep: ['n1'], items: [{ id: '1', text: 'Замер', done: true }, { id: '2', text: 'Кабель', done: false }, { id: '3', text: 'Камеры', done: false }] }));
  for (const { change } of plan.items) assert.deepEqual([change.roles, change.counterparty, change.muted], [roles, 'k1', ['tg:7']]);
  assert.deepEqual(plan.items.map(({ change }: any) => [change.add, change.keep]), [[undefined, undefined], [['m1', 'n1'], ['n1']], [undefined, undefined]]);
  const closed = t('a', { title: 'Склад', status: 'cancelled', project: plan.projectId, history: [{ change: plan.close }] });
  assert.equal(originOf(plan.projectId, [t('b', { project: plan.projectId }), closed]), closed);
  // Held through the tasks app: that person stays a participant, nothing is given to them by this.
  const given = projectPlan(t('c', { roles: { ...mine, executors: ['user:u1'], controller: 'me' }, items: [{ id: '1', text: 'x', done: false }] })).items[0].change.roles;
  assert.deepEqual([given.executors, given.controller, given.members], [['me'], null, ['user:u1']]);
  assert.equal(projectPlan(t('d', { given: { keeper: 'u1' } })), null);
});
