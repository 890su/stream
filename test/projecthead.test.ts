import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { nearProjects, projectUpLine, projectBarHead } from '../web/projecthead.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { GIVEN_PROJECT } from '../web/projectapp.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { filterShown, toggleFilter, setFilter, filterOf, filterCount } from '../web/boardfilter.js';

// A project in the top bar (owner, 2026-12-24). Names are made up.
const project = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, status: 'active', sections: [], ...extra });
const task = (id: string, projectId: string, status = 'todo') => ({ id, title: id, project: projectId, status });

const sites = project('s', 'Сайты');
const shop = project('a', 'Сайт мастерской', { parent: 's' });
const cafe = project('b', 'Сайт кафе', { parent: 's' });
const old = project('c', 'Старый сайт', { parent: 's', status: 'done' });
const move = project('m', 'Переезд хостинга', { parent: 'a' });
const trips = project('t', 'Выезды');
const all = [sites, shop, cafe, old, move, trips];
const tasks = [task('1', 'a'), task('2', 'a', 'done'), task('3', 'm'), task('4', 'b'), task('5', 's')];

test('the projects around one: its parent, those beside it (not finished), those inside it, open tasks counted with the inside ones', () => {
  const near = nearProjects(shop, all, tasks);
  assert.deepEqual(near.parent, { id: 's', title: 'Сайты', open: 4 });
  assert.deepEqual(near.beside.map((item: { title: string }) => item.title), ['Сайт кафе', 'Сайт мастерской']);
  assert.deepEqual(near.beside.find((item: { id: string }) => item.id === 'a'), { id: 'a', title: 'Сайт мастерской', open: 2 });
  assert.deepEqual(near.inside, [{ id: 'm', title: 'Переезд хостинга', open: 1 }]);
});

test('a top project has no parent; the top ones stand beside it; a finished one still sees itself', () => {
  const near = nearProjects(trips, all, tasks);
  assert.equal(near.parent, null);
  assert.deepEqual(near.beside.map((item: { title: string }) => item.title), ['Выезды', 'Сайты']);
  assert.ok(nearProjects(old, all, tasks).beside.some((item: { id: string }) => item.id === 'c'));
});

test('a loop of parents does not hang the counting', () => {
  const x = project('x', 'X', { parent: 'y' });
  const y = project('y', 'Y', { parent: 'x' });
  assert.equal(nearProjects(x, [x, y], [task('1', 'x')]).parent?.open, 1);
});

test('the line above the name: the parent and what is unusual', () => {
  assert.equal(projectUpLine(shop, sites, '2026-12-24'), 'Сайты ›');
  assert.equal(projectUpLine(trips, null, '2026-12-24'), '');
  assert.equal(projectUpLine({ ...trips, status: 'paused', due: '2027-01-15' }, null, '2026-12-24'), 'на паузе · срок 15.01.2027');
  assert.equal(projectUpLine({ ...shop, start: '2027-02-01' }, sites, '2026-12-24'), 'Сайты › · с 01.02.2027');
});

test('the board filter shows when pressed or when something is chosen; pressing again hides it and clears it', () => {
  assert.equal(filterShown('p1'), false);
  toggleFilter('p1');
  assert.equal(filterShown('p1'), true);
  setFilter('p1', { mine: true, text: 'кабель' });
  assert.equal(filterCount(filterOf('p1')), 2);
  toggleFilter('p1');
  assert.equal(filterShown('p1'), false);
  assert.equal(filterCount(filterOf('p1')), 0);
  setFilter('p2', { due: 'today' });
  assert.equal(filterShown('p2'), true);
});

test('«Поручено мне» of the project app: no settings, no subproject, no closing; the views and the line above say what it is', () => {
  const head = projectBarHead({ project: GIVEN_PROJECT, projects: [GIVEN_PROJECT], tasks: [], listView: { id: 'project:given', views: ['list', 'board', 'calendar'], view: 'board' }, today: '2026-12-25',
    actions: null, origin: null, onView: () => {}, onOpenProject: () => {}, settings: { open: false, toggle: () => {}, subproject: () => {} }, filter: { shown: false, count: 0, toggle: () => {} }, look: null });
  const ids = head.actions.map((action: any) => action.id);
  assert.ok(!ids.includes('project-settings'));
  assert.ok(ids.includes('view-calendar'));
  assert.equal(head.up, 'задачи без проекта');
  assert.equal(head.title, 'Поручено мне');
});
