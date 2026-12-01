// Checks the task row like Doit.im (2026-11-30): the date before the title, the manual order and what a drop into
// another group changes; the log of ⚡ (time in work). Tasks are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { rowDate, shownDate, byOrder, reorder, groupDrop } from '../web/taskorder.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskActivity } from '../web/cardtalk.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { filledFacts } from '../web/taskchips.js';

const now = new Date('2026-11-30T12:00:00');
const t = (id: string, data: Record<string, unknown> = {}) => ({ id, title: id, status: 'todo', roles: { responsible: 'me', executors: ['me'] }, items: [], updatedAt: '2026-11-30T09:00:00Z', ...data });
const ids = (list: any[]) => list.map((task) => task.id);

test('the date before the title: the start, else «до» the due; a passed one is late', () => {
  assert.deepEqual(rowDate(t('a', { start: { date: '2026-11-30', time: '15:00' } }), now), { text: '15:00', state: 'today' });
  assert.deepEqual(rowDate(t('a', { start: { date: '2026-11-30' } }), now), { text: 'сегодня', state: 'today' });
  assert.deepEqual(rowDate(t('a', { start: { date: '2026-11-27' } }), now), { text: '27.11', state: 'late' });
  assert.deepEqual(rowDate(t('a', { due: '2026-11-28' }), now), { text: 'до 28.11', state: 'late' });
  assert.deepEqual(rowDate(t('a', { start: { date: '2026-12-01', time: '09:00' } }), now), { text: 'завтра 09:00', state: 'soon' });
  assert.equal(rowDate(t('a', { start: { date: '2026-12-04' } }), now).state, 'soon'); // a weekday this week
  assert.deepEqual(rowDate(t('a', { start: { date: '2026-12-24' }, due: '2026-12-01' }), now), { text: '24.12', state: 'later' });
  assert.equal(rowDate(t('a'), now), null);
  assert.equal(rowDate(t('a', { status: 'done', start: { date: '2026-11-30' } }), now), null);
});

test('a row shows no date its group already says (owner, 2026-12-01)', () => {
  const today = t('a', { start: { date: '2026-11-30' } });
  assert.equal(shownDate(today, 'view:box:today', now), null);
  assert.deepEqual(shownDate(today, null, now), { text: 'сегодня', state: 'today' }); // «Сейчас», no group
  assert.deepEqual(shownDate(t('a', { start: { date: '2026-11-30', time: '15:00' } }), 'view:box:today', now), { text: '15:00', state: 'today' });
  assert.deepEqual(shownDate(t('a', { start: { date: '2026-11-27' } }), 'view:box:late', now), { text: '27.11', state: 'late' });
  assert.equal(shownDate(t('a', { start: { date: '2026-12-04' } }), 'view:box:2026-12-04', now), null);
  assert.deepEqual(shownDate(t('a', { start: { date: '2026-12-04', time: '10:00' } }), 'view:box:2026-12-04', now), { text: '10:00', state: 'soon' });
  assert.equal(shownDate(t('a', { due: '2026-11-30' }), 'view:today', now), null);
  assert.equal(shownDate(t('a', { due: '2026-12-01' }), 'view:tomorrow', now), null);
  assert.deepEqual(shownDate(t('a', { due: '2026-12-01' }), 'view:week', now), { text: 'до завтра', state: 'soon' });
});

test('manual order: ordered first, the rest after them as they came', () => {
  assert.deepEqual(ids(byOrder([t('a'), t('b')])), ['a', 'b']);
  assert.deepEqual(ids(byOrder([t('a'), t('b', { order: 2048 }), t('c', { order: 1024 }), t('d')])), ['c', 'b', 'a', 'd']);
});

test('a drop orders the whole group once, then one task between its neighbours', () => {
  const group = [t('a'), t('b'), t('c')];
  const first = reorder(group, 'c', 'a', 'before');
  assert.deepEqual(first, [{ id: 'c', order: 1024 }, { id: 'a', order: 2048 }, { id: 'b', order: 3072 }]);
  const ordered = byOrder(group.map((task) => ({ ...task, order: first.find((item: any) => item.id === task.id)!.order })));
  assert.deepEqual(ids(ordered), ['c', 'a', 'b']);
  assert.deepEqual(reorder(ordered, 'b', 'c', 'after'), [{ id: 'b', order: 1536 }]);
  assert.deepEqual(reorder(ordered, 'b', 'c', 'before'), [{ id: 'b', order: 0 }]); // on top: one step above the first
  assert.deepEqual(reorder(ordered, 'c', 'b', 'after'), [{ id: 'c', order: 4096 }]);
  assert.deepEqual(reorder(ordered, 'a', 'c', 'after'), []); // already there
  assert.deepEqual(reorder(ordered, 'x', 'c', 'after'), []);
});

test('a drop into another group of a box: a day of «Запланировано», «Сегодня»; elsewhere nothing', () => {
  const task = t('a', { start: { date: '2026-12-04', time: '10:00' } });
  assert.deepEqual(groupDrop(task, 'view:box:2026-12-09', now), { start: { date: '2026-12-09', time: '10:00' } });
  assert.deepEqual(groupDrop(task, 'view:box:today', now), { start: { date: '2026-11-30', time: '10:00' } });
  assert.equal(groupDrop(task, 'view:overdue', now), null);
});

test('⚡ in the log: «в работе», and leaving it says for how long; a drag is not logged', () => {
  const task = t('a', { history: [
    { ts: '2026-11-30T09:00:00Z', author: 'me', change: { op: 'create', title: 'a' } },
    { ts: '2026-11-30T10:00:00Z', author: 'me', change: { op: 'update', status: 'doing', resume_note: '' } },
    { ts: '2026-11-30T10:05:00Z', author: 'me', change: { op: 'update', order: 1024 } },
    { ts: '2026-11-30T10:40:00Z', author: 'me', change: { op: 'update', status: 'todo', resume_note: 'в работе' } },
  ] });
  assert.deepEqual(taskActivity(task).map((item: any) => item.text), ['вы: создана', 'вы: ⚡ в работе', 'вы: ⏸ пауза · в работе 40 мин']);
});

test('the card head line starts with the box and the date', () => {
  const facts = filledFacts(t('a', { start: { date: '2026-12-01', time: '09:00' } }), { now });
  assert.equal(facts[0].text, 'Завтра · завтра 09:00');
  assert.equal(filledFacts(t('a', { someday: true }), { now })[0].text, 'Когда-нибудь');
});

test('the card header line: when, the due, the project; a box when there is no day; closed — when', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { metaParts } = await import('../web/cardparts.js');
  const text = (task: any, extra = {}) => metaParts(task, { now, ...extra }).map((part: any) => `${part.key}:${part.text}${part.late ? '!' : ''}`);
  assert.deepEqual(text(t('a', { start: { date: '2026-11-30', time: '14:00' }, due: '2026-12-01' }), { projectTitle: 'Сервис PL' }),
    ['start:сегодня 14:00', 'due:до завтра', 'project:Сервис PL']);
  assert.deepEqual(text(t('a', { start: { date: '2026-11-28' }, due: '2026-11-29' })), ['start:28.11!', 'due:до 29.11!']);
  assert.deepEqual(text(t('a', { someday: true })), ['start:Когда-нибудь']);
  assert.deepEqual(text(t('a', { repeat: { every: 'week', n: 1 } })), ['start:Следующие', 'repeat:']);
  assert.match(text(t('a', { status: 'done', doneAt: '2026-11-30T10:05:00' }))[0], /^start:Готово сегодня 10:05$/);
});
