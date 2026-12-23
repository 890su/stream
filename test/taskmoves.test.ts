import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { moveChoices, moveChange, commonValue, moveMessage } from '../web/movesheet.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { projectPlan } from '../web/toproject.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { barState } from '../web/taskedit.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { moveActions } from '../web/taskmoves.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { listMenuItems } from '../web/listmenu.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { moreActions } from '../web/taskbar.js';

// «Переместить», the edit mode and «Сделать проектом» (CONCEPT.md §2.12, stage 3). Names are made up.
const projects = [
  { id: 'p-net', title: 'Сеть', status: 'active', start: null, someday: false },
  { id: 'p-site', title: 'Сайт клиента', status: 'active', start: '2026-12-10', someday: false },
  { id: 'p-old', title: 'Старое', status: 'done', start: null, someday: false },
  { id: 'p-hold', title: 'На паузе', status: 'paused', start: null, someday: false },
];
const contexts = [{ id: 'c-home', title: 'Дом', status: 'active', pos: 0 }, { id: 'c-old', title: 'Старый', status: 'archived', pos: 1 }];
const goals = [{ id: 'g-site', title: 'Запустить сайт', status: 'active', pos: 1000 }, { id: 'g-done', title: 'Готово', status: 'done', pos: 1001 }];
const deps = { projects, contexts, goals };
const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `Задача ${id}`, status: 'todo', ...extra });

test('the move changes: a project also leaves its section, a context and a goal are single fields', () => {
  assert.deepEqual(moveChange('project', 'p-net'), { project: 'p-net', section: null });
  assert.deepEqual(moveChange('project', null), { project: null, section: null });
  assert.deepEqual(moveChange('context', 'c-home'), { context: 'c-home' });
  assert.deepEqual(moveChange('goal', null), { goal: null });
});

test('what the tasks share: one value, none, or a mix', () => {
  assert.equal(commonValue('project', [task('a', { project: 'p-net' }), task('b', { project: 'p-net' })]), 'p-net');
  assert.equal(commonValue('project', [task('a'), task('b')]), null);
  assert.equal(commonValue('project', [task('a', { project: 'p-net' }), task('b')]), undefined);
});

test('the choices: «Не задан» first, finished projects, archived contexts and done goals left out, a check on the shared one', () => {
  const projectsOf = moveChoices('project', [task('a', { project: 'p-net' })], deps, '2026-12-02');
  assert.deepEqual(projectsOf.map((item: any) => [item.title, item.on, item.hint]), [['Не задан', false, ''], ['На паузе', false, 'на паузе'], ['Сайт клиента', false, 'неактивен'], ['Сеть', true, '']]);
  assert.deepEqual(moveChoices('project', [task('a'), task('b')], deps).map((item: any) => item.on), [true, false, false, false], 'both without a project: «Не задан» is checked');
  assert.deepEqual(moveChoices('project', [task('a', { project: 'p-net' }), task('b')], deps).filter((item: any) => item.on), [], 'a mix checks nothing');
  assert.deepEqual(moveChoices('project', [task('a', { project: 'p-old' })], deps).map((item: any) => item.title).includes('Старое'), true, 'the project a task is in stays in the list');
  assert.deepEqual(moveChoices('context', [task('a', { context: 'c-home' })], deps).map((item: any) => [item.title, item.on]), [['Не задан', false], ['@Дом', true]]);
  assert.deepEqual(moveChoices('goal', [task('a')], deps).map((item: any) => item.title), ['Не задан', 'Запустить сайт']);
});

test('the words of the toast', () => {
  assert.equal(moveMessage('project', [task('a')], { id: 'p-net', title: 'Сеть' }), '«Задача a» — Проект «Сеть»');
  assert.equal(moveMessage('context', [task('a'), task('b')], { id: 'c-home', title: '@Дом' }), 'Перемещено: 2 · Контекст «Дом»');
  assert.equal(moveMessage('goal', [task('a')], { id: null, title: 'Не задан' }), '«Задача a» — без цели');
});

test('«Сделать проектом»: the title, the description, the dates, the goal and the context go to the project; the items become tasks; the task closes', () => {
  const plan = projectPlan(task('t1', { title: 'Настроить Wi-Fi в офисе', note: 'Три точки доступа', start: { date: '2026-12-05', time: null }, due: '2026-12-20T00:00:00.000Z', goal: 'g-site', context: 'c-home', items: [
    { id: 'i1', text: 'Купить роутеры', done: false }, { id: 'i2', text: 'Протянуть кабель', done: true }, { id: 'i3', text: 'Настроить', done: false }] }));
  assert.deepEqual(plan.project, { op: 'create', title: 'Настроить Wi-Fi в офисе', kind: 'goal', status: 'active', sections: plan.project.sections, scope: 'Три точки доступа', start: '2026-12-05', due: '2026-12-20', goal: 'g-site', context: 'c-home' });
  assert.deepEqual(plan.project.sections.map((section: any) => section.role ?? section.id), ['ideas', 'next', 'later']);
  assert.deepEqual(plan.items.map((item: any) => [item.change.title, item.change.status, item.change.section, item.change.project === plan.projectId, item.change.context]), [
    ['Купить роутеры', 'todo', 'next', true, 'c-home'], ['Протянуть кабель', 'done', 'later', true, 'c-home'], ['Настроить', 'todo', 'later', true, 'c-home']]);
  assert.deepEqual(plan.close, { op: 'update', status: 'cancelled', project: plan.projectId, items_remove: ['i1', 'i2', 'i3'], reason: 'Стала проектом «Настроить Wi-Fi в офисе»' });
  assert.equal(projectPlan(task('t1', { title: 'Настроить Wi-Fi в офисе', items: [{ id: 'i1', text: 'Купить роутеры', done: false }] })).items[0].id, plan.items[0].id, 'ids come from the task: a second tap is the same events');
  assert.equal(projectPlan(task('t1')).projectId, plan.projectId);
  assert.notEqual(projectPlan(task('t2')).projectId, plan.projectId);
  assert.equal(projectPlan(task('t3', { status: 'done' })), null);
  assert.equal(projectPlan(task('t4', { project: 'p-net' })).project.parent, 'p-net', 'a task of a project becomes a project inside it');
});

test('the edit bar: ⚡ needs exactly one task, the rest at least one', () => {
  assert.deepEqual(barState(0), { label: 'Выберите задачи', work: false, move: false, project: false, done: false });
  assert.deepEqual(barState(1), { label: 'Выбрано: 1', work: true, move: true, project: true, done: true });
  assert.deepEqual(barState(3), { label: 'Выбрано: 3', work: false, move: true, project: true, done: true });
});

test('the «Ещё» level offers the moves only where the app set them and never for a closed task', () => {
  const all = { move: () => {}, project: () => {}, select: () => {} };
  assert.deepEqual(moveActions(task('a'), all).map((item: any) => item.id), ['move', 'project', 'select']);
  assert.deepEqual(moveActions(task('a'), { move: all.move, project: null, select: null }).map((item: any) => item.id), ['move']);
  assert.deepEqual(moveActions(task('a', { status: 'done' }), all), []);
  assert.deepEqual(moreActions(task('a')).map((item: any) => item.id), ['wait', 'defer', 'cancel'], 'the old items are as they were');
});

test('the list menu starts with «Изменить» only when the list can be edited', () => {
  const noop = () => {};
  assert.equal(listMenuItems({ onGroup: noop, onTag: noop, onClearTags: noop })[0].label, 'По срокам');
  assert.equal(listMenuItems({ onGroup: noop, onTag: noop, onClearTags: noop, onEdit: noop })[0].label, 'Изменить');
});
