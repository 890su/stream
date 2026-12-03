import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error — a browser module without types
import { addFields, carriedTask, defaultBox, ADD_BOXES, signChoices } from '../web/taskadd.js';
// @ts-expect-error — a browser module without types
import { emptyText } from '../web/taskview.js';

// The quick add of a task (review step 5, 2026-12-01; opened by «+»). Fictional titles only.
const now = new Date(2026, 11, 1, 10, 0);

test('a new task goes to the open box; a project list gives «Следующие», anything else «Входящие»', () => {
  assert.deepEqual(ADD_BOXES.map((box: any) => box.id), ['inbox', 'today', 'tomorrow', 'next', 'someday']);
  assert.equal(defaultBox({ box: 'today' }), 'today');
  assert.equal(defaultBox({ box: 'scheduled' }), 'tomorrow');
  assert.equal(defaultBox({ box: 'waiting' }), 'inbox');
  assert.equal(defaultBox({ when: 'all', whose: 'all', where: { project: 'p1' } }), 'next');
  assert.equal(defaultBox({ when: 'done', whose: 'all', where: {} }), 'inbox');
});

test('the fields of a new task of mine in each box', () => {
  const roles = { author: 'me', responsible: 'me', executors: ['me'] };
  assert.deepEqual(addFields('Купить кабель', 'inbox', { now }), { op: 'create', title: 'Купить кабель', status: 'inbox', roles });
  assert.deepEqual(addFields('Купить кабель', 'today', { now }), { op: 'create', title: 'Купить кабель', status: 'todo', roles, start: { date: '2026-12-01', time: null } });
  assert.deepEqual(addFields('Купить кабель', 'tomorrow', { now }).start, { date: '2026-12-02', time: null });
  assert.deepEqual(addFields('Купить кабель', 'next', { now, project: 'p1' }), { op: 'create', title: 'Купить кабель', status: 'todo', roles, project: 'p1' });
  assert.equal(addFields('Купить кабель', 'someday', { now }).someday, true);
});

test('an empty list says what to do next', () => {
  assert.match(emptyText({ box: 'inbox' }), /кнопкой «\+»/);
  assert.match(emptyText({ box: 'scheduled' }), /«Когда\?»/);
  assert.match(emptyText({ when: 'all', whose: 'mine', where: {} }), /«Свой фильтр»/);
});

test('the signs of the quick add set the fields; a start or «когда-нибудь» decides the box', () => {
  const roles = { author: 'me', responsible: 'me', executors: ['me'] };
  const parsed = { title: 'Позвонить', start: { date: '2026-12-03', time: '10:00' }, due: '2026-12-05', someday: false, priority: 2, context: 'c1', project: 'p2', tags: ['семья'] };
  assert.deepEqual(addFields('Позвонить', 'inbox', { now, parsed }), { op: 'create', title: 'Позвонить', status: 'todo', roles, start: { date: '2026-12-03', time: '10:00' },
    due: '2026-12-05', priority: 2, context: 'c1', project: 'p2', tags_add: ['семья'] });
  const noStart = { title: 'Х', start: null, due: null, someday: false, priority: 0, context: null, project: null, tags: [] };
  assert.deepEqual(addFields('Х', 'inbox', { now, parsed: noStart }), addFields('Х', 'inbox', { now }), 'nothing set — as before');
  assert.equal(addFields('Х', 'today', { now, parsed: { ...noStart, someday: true } }).someday, true, '«~» beats the open box');
  assert.equal(addFields('Х', 'inbox', { now, project: 'open', parsed: { ...noStart, project: 'named' } }).project, 'named', 'a project named in the line beats the open list\'s');
});

test('what a toolbar sign offers', () => {
  const contexts = [{ id: 'c1', title: 'Дом', status: 'active' }, { id: 'c2', title: 'В городе', status: 'active' }, { id: 'c3', title: 'Старый', status: 'archived' }];
  assert.deepEqual(signChoices('@', { contexts }).map((choice: any) => choice.text), ['@Дом', '@Вгороде']);
  assert.deepEqual(signChoices('!').map((choice: any) => choice.text), ['!', '!!', '!!!']);
  assert.deepEqual(signChoices('^').map((choice: any) => choice.text).slice(0, 2), ['^сегодня', '^завтра']);
  assert.deepEqual(signChoices('#', { projects: [{ id: 'p', title: 'Сайт клиента' }] }).map((choice: any) => choice.text), ['#Сайтклиента']);
  assert.deepEqual(signChoices('&', { tags: [] }), [], 'no known tags — the sign itself is typed');
});

test('typed text becomes a new task: the first line is the title, the whole of a longer text is the description', () => {
  assert.deepEqual(carriedTask('  купить   кабель '), { title: 'купить кабель', note: '' });
  assert.deepEqual(carriedTask('Смета\n\n- кабель\n- розетки'), { title: 'Смета', note: 'Смета\n\n- кабель\n- розетки' });
  const long = 'а'.repeat(250);
  assert.deepEqual(carriedTask(long), { title: 'а'.repeat(200), note: long });
  assert.equal(carriedTask(long, 120).title.length, 120);
  assert.deepEqual(carriedTask(''), { title: '', note: '' });
});
