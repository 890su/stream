// A project's board (task views design §5, stage 3): its columns by sections or statuses, «Готово» with the last 30
// days, what a move between columns writes, and the columns themselves changed. Made-up tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Buildless client module.
import { boardColumns, columnMove, columnOf, sectionsAfter, STARTER_COLUMNS } from '../web/boardcols.js';
// @ts-expect-error Buildless client module.
import { projectSections } from '../web/projects.js';
// @ts-expect-error Buildless client module.
import { listView, viewsOfList } from '../web/listviews.js';

const mine = { author: 'me', responsible: 'me', executors: ['me'], controller: null, watchers: [], counterparty: null, members: [] };
const t = (id: string, data: Record<string, unknown> = {}): any => ({ id, title: id, status: 'todo', roles: mine, items: [], messages: [], project: 'p', ...data });
const project = { id: 'p', title: 'Сайт', kind: 'goal', status: 'active', sections: [{ id: 'ideas', title: 'Идеи' }, { id: 'next', title: 'Следующее' }, { id: 'later', title: 'Позже' }] };
const now = new Date('2026-12-15T12:00:00Z');
const tasks = [
  t('idea', { section: 'ideas' }), t('step', { section: 'next', status: 'doing' }), t('wait', { section: 'next', status: 'waiting' }),
  t('lost', { section: 'gone' }), t('fresh', { status: 'done', doneAt: '2026-12-10T10:00:00Z' }), t('old', { status: 'done', doneAt: '2026-10-01T10:00:00Z' }),
  t('dropped', { status: 'cancelled' }), t('bin', { trashed: true, section: 'ideas' }),
];
const ids = (columns: any[]) => columns.map((column) => [column.title, column.tasks.map((task: any) => task.id)]);

test('by sections the board shows what the list by sections shows, then «Готово» of 30 days', () => {
  const columns = boardColumns(project, tasks, { now });
  assert.deepEqual(ids(columns), [['Без раздела', ['lost']], ['Идеи', ['idea']], ['Следующее', ['step', 'wait']], ['Позже', []], ['Готово', ['fresh']]]);
  const open = tasks.filter((task) => !['done', 'cancelled'].includes(task.status) && !task.trashed);
  assert.deepEqual(columns.slice(0, -1).map((column: any) => column.tasks.map((task: any) => task.id)), projectSections(project, open).map((section: any) => section.tasks.map((task: any) => task.id)));
});

test('by statuses: Сделать · В работе · Жду · На проверке · Готово', () => {
  const columns = boardColumns(project, [...tasks, t('check', { status: 'review' }), t('new', { status: 'inbox' })], { columns: 'status', now });
  assert.deepEqual(ids(columns), [['Сделать', ['idea', 'lost', 'new']], ['В работе', ['step']], ['Жду', ['wait']], ['На проверке', ['check']], ['Готово', ['fresh']]]);
});

test('a section column changes only the section, a status column only the status', () => {
  const step = tasks[1];
  assert.deepEqual(columnMove(step, 'col:section:later', project), { change: { section: 'later' } });
  assert.deepEqual(columnMove(step, 'col:section:loose', project), { change: { section: null } });
  assert.equal(columnMove(step, 'col:section:next', project), null, 'the same column');
  assert.deepEqual(columnMove(tasks[0], 'col:status:waiting', project, 'status'), { change: { status: 'waiting' } });
  assert.deepEqual(columnMove(tasks[0], 'col:status:doing', project, 'status'), { start: true }, '⚡: the one in work before pauses');
  assert.deepEqual(columnMove(step, 'col:status:todo', project, 'status'), { change: { status: 'todo' } });
  assert.equal(columnOf(tasks[3], project), 'col:section:loose');
});

test('«Готово» is the same as closing; back from it the task is open again where it was put', () => {
  assert.deepEqual(columnMove(tasks[0], 'col:done', project), { done: true });
  assert.deepEqual(columnMove(tasks[4], 'col:section:next', project), { change: { status: 'todo', section: 'next' } });
  assert.deepEqual(columnMove(tasks[4], 'col:status:doing', project, 'status'), { change: { status: 'doing' } });
  assert.equal(columnMove(tasks[4], 'col:done', project), null);
});

test('a task given away: «В работе» and «Жду» are the executor\'s; mine given to me goes to the check', () => {
  const away = t('away', { share: { people: [{ user: 'u1', state: 'accepted' }] } });
  assert.deepEqual(columnMove(away, 'col:status:doing', project, 'status'), { error: 'Это ставит исполнитель' });
  assert.deepEqual(columnMove(away, 'col:status:waiting', project, 'status'), { error: 'Это ставит исполнитель' });
  assert.deepEqual(columnMove(away, 'col:status:review', project, 'status'), { change: { status: 'review' } });
  const back = t('back', { share: { people: [{ user: 'u1', state: 'revoked' }] } });
  assert.deepEqual(columnMove(back, 'col:status:doing', project, 'status'), { start: true });
  assert.deepEqual(columnMove(t('mine', { given: { keeper: 'k', state: 'accepted' } }), 'col:status:review', project, 'status'), { done: true });
});

test('columns are added, renamed, moved and removed; a removed one\'s tasks fall to «Без раздела»', () => {
  let n = 0;
  const id = () => `n${++n}`;
  assert.deepEqual(sectionsAfter([], { add: STARTER_COLUMNS }, id).map((section: any) => section.title), ['Сделать', 'В работе', 'Проверить']);
  assert.deepEqual(sectionsAfter(project.sections, { move: { id: 'later', step: -1 } }).map((section: any) => section.id), ['ideas', 'later', 'next']);
  assert.deepEqual(sectionsAfter(project.sections, { move: { id: 'ideas', step: -1 } }), project.sections, 'not past the edge');
  assert.equal(sectionsAfter(project.sections, { rename: { id: 'ideas', title: '  Мысли ' } })[0].title, 'Мысли');
  assert.equal(sectionsAfter(project.sections, { rename: { id: 'ideas', title: ' ' } })[0].title, 'Идеи');
  const fewer = { ...project, sections: sectionsAfter(project.sections, { remove: 'next' }) };
  assert.deepEqual(boardColumns(fewer, tasks, { now })[0].tasks.map((task: any) => task.id), ['step', 'wait', 'lost']);
});

test('a project is a list or a board; the board starts by sections', () => {
  assert.deepEqual(viewsOfList('project:x'), ['list', 'board']);
  const shown = listView(new Map([['project:x', { view: 'board' }]]), 'project:x');
  assert.deepEqual([shown.view, shown.columns], ['board', 'sections']);
});

// Second version (board design 2026-12-15): the card's facts, a section's colour and place, what is folded.
// @ts-expect-error Buildless client module.
import { cardFacts, initialsOf, STALE_DAYS } from '../web/boardcard.js';
// @ts-expect-error Buildless client module.
import { isFolded } from '../web/boardhead.js';

test('a card shows the due as a word, the state, items, with whom, and who does it', () => {
  const task = t('card', { due: '2026-12-14', status: 'doing', priority: 3, tags: ['wifi', 'срочно', 'a', 'b'], items: [{ text: 'x', done: true }, { text: 'y', done: false }],
    counterpartyTitle: 'Ковальски', roles: { ...mine, executors: ['name:Анна Новак'] }, updatedAt: '2026-12-15T08:00:00Z' });
  const facts = cardFacts(task, [], { now });
  assert.equal(facts.stripe, 3);
  assert.deepEqual(facts.tags, ['wifi', 'срочно', 'a']);
  assert.deepEqual(facts.marks.map((mark: any) => [mark.kind, mark.text, mark.state]), [['due', 'просрочено', 'overdue'], ['doing', 'в работе', undefined], ['items', '1/2', 'open'], ['party', 'Ковальски', undefined]]);
  assert.deepEqual(facts.doer, { name: 'Анна Новак', initials: 'АН' });
  assert.equal(facts.stale, false);
});

test('a card of my own names no one; all items done are full; untouched 14 days fades', () => {
  const task = t('mine', { items: [{ text: 'x', done: true }], updatedAt: new Date(now.getTime() - STALE_DAYS * 86_400_000).toISOString() });
  const facts = cardFacts(task, [], { now });
  assert.equal(facts.doer, null);
  assert.deepEqual(facts.marks, [{ kind: 'items', text: '1/1', state: 'full' }]);
  assert.equal(facts.stale, true);
  assert.equal(cardFacts({ ...task, status: 'done' }, [], { now }).stale, false);
  assert.equal(initialsOf('  мария '), 'М');
});

test('a section gets a colour and loses it; a dragged head goes before another section or last', () => {
  const sections = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
  const coloured = sectionsAfter(sections, { color: { id: 'b', color: 'mint' } });
  assert.deepEqual(coloured[1], { id: 'b', title: 'B', color: 'mint' });
  assert.deepEqual(sectionsAfter(coloured, { color: { id: 'b', color: 'plain' } })[1], { id: 'b', title: 'B' });
  assert.deepEqual(sectionsAfter(sections, { place: { id: 'c', before: 'a' } }).map((s: any) => s.id), ['c', 'a', 'b']);
  assert.deepEqual(sectionsAfter(sections, { place: { id: 'a', before: null } }).map((s: any) => s.id), ['b', 'c', 'a']);
  assert.equal(sectionsAfter(sections, { place: { id: 'zz', before: 'a' } }), sections);
});

test('«Готово» is folded until unfolded, other columns open until folded', () => {
  assert.equal(isFolded({}, 'p', { id: 'col:done', kind: 'done' }), true);
  assert.equal(isFolded({ 'p:col:done': false }, 'p', { id: 'col:done', kind: 'done' }), false);
  assert.equal(isFolded({}, 'p', { id: 'col:section:a', kind: 'section' }), false);
  assert.equal(isFolded({ 'p:col:section:a': true }, 'p', { id: 'col:section:a', kind: 'section' }), true);
});

test('the count of tasks reads right', async () => {
  // @ts-expect-error Buildless client module.
  const { tasksWord } = await import('../web/boardhead.js');
  assert.deepEqual([1, 2, 5, 11, 12, 21, 24, 111].map(tasksWord), ['1 задача', '2 задачи', '5 задач', '11 задач', '12 задач', '21 задача', '24 задачи', '111 задач']);
});
