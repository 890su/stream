// «Запланировано» as a feed (task views design §6, stage 4): two weeks from the day after tomorrow with free days, then
// only days with something under the months' heads; a day's tasks with a time first; the short list by weeks. Made-up tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Buildless client module.
import { agendaDays, periodGroups, dayPrefix } from '../web/agendaview.js';
// @ts-expect-error Buildless client module.
import { listView } from '../web/listviews.js';

const t = (id: string, data: Record<string, unknown> = {}): any => ({ id, title: id, status: 'todo', items: [], messages: [], ...data });
const now = new Date(2026, 11, 16, 10); // Wednesday 16 December 2026, local

test('two weeks stand whole from the day after tomorrow; later only days with something; months have heads', () => {
  const tasks = [t('a', { start: { date: '2026-12-20' } }), t('b', { due: '2027-01-15' })];
  const events = new Map([['2026-12-19', [{ event: { title: 'Встреча' }, time: '10:00' }]]]);
  const items = agendaDays(tasks, events, { now });
  const days = items.filter((item: any) => item.kind === 'day');
  assert.equal(days[0].day, '2026-12-18');
  assert.equal(days.length, 15);
  assert.equal(days[13].day, '2026-12-31');
  assert.equal(days.at(-1).day, '2027-01-15');
  assert.deepEqual(days.filter((day: any) => !day.free).map((day: any) => day.day), ['2026-12-19', '2026-12-20', '2027-01-15']);
  assert.deepEqual(items.filter((item: any) => item.kind === 'month').map((item: any) => item.title), ['Декабрь 2026', 'Январь 2027']);
});

test('a day: tasks with a time first, then the others in their order; a passed start stays on the first day', () => {
  const tasks = [t('later'), t('nine', { start: { date: '2026-12-18', time: '09:00' } }), t('eight', { start: { date: '2026-12-18', time: '08:00' } }), t('plain', { start: { date: '2026-12-18' } }), t('old', { start: { date: '2026-12-10' } })];
  const first = agendaDays(tasks, new Map(), { now }).find((item: any) => item.kind === 'day');
  assert.deepEqual(first.tasks.map((task: any) => task.id), ['eight', 'nine', 'plain', 'old']);
});

test('the list of «Запланировано» is by weeks and the month; the feed is one of its views', () => {
  const tasks = [t('w', { start: { date: '2026-12-19' } }), t('n', { due: '2026-12-25' }), t('m', { due: '2026-12-30' }), t('l', { due: '2027-02-01' })];
  assert.deepEqual(periodGroups(tasks, now).map((group: any) => [group.title, group.tasks.map((task: any) => task.id)]), [['Эта неделя', ['w']], ['Следующая неделя', ['n']], ['Этот месяц', ['m']], ['Позже', ['l']]]);
  assert.equal(dayPrefix('2026-12-23'), '^23.12.2026');
  assert.deepEqual(listView(new Map(), 'box:scheduled').views, ['calendar', 'agenda', 'list']);
});

test('the list of «Запланировано» starts with the late ones, today and tomorrow (owner 2026-12-31)', () => {
  const now = new Date(2026, 11, 9, 10); // Wednesday
  const t = (id: string, data: Record<string, unknown>) => ({ id, title: id, status: 'todo', ...data });
  const tasks = [t('w', { start: { date: '2026-12-12' } }), t('late', { due: '2026-12-01' }), t('tomorrow', { start: { date: '2026-12-10' } }), t('today', { due: '2026-12-09' })];
  assert.deepEqual(periodGroups(tasks, now).map((group: any) => [group.title, group.tasks.map((task: any) => task.id)]),
    [['Просрочено', ['late']], ['Сегодня', ['today']], ['Завтра', ['tomorrow']], ['Эта неделя', ['w']]]);
});
