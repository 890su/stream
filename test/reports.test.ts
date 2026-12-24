// Reports over all tasks (web/reports.js, owner 2026-12-24). Fictional clients and sums.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { periodDays, reportEntries, report, csvOf } from '../web/reports.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { workTotals } from '../web/works.js';

const types = [{ id: 'W', title: 'Работа', role: 'line', params: [] }, { id: 'T', title: 'Поездка', role: 'line', params: [{ id: 'route', title: 'Маршрут', kind: 'text' }] }, { id: 'E', title: 'Расход', role: 'line', params: [] },
  { id: 'D', title: 'Договорённость', role: 'deal', params: [] }, { id: 'P', title: 'Оплата', role: 'payment', params: [] }];
let next = 0;
const line = (type: string, day: string, extra: object) => ({ id: String(next += 1), at: `${day}T10:00:00.000Z`, type, text: 'слова', ...extra });
const task = (id: string, extra: object) => ({ id, title: id, works: [], ...extra });
const tasks: any[] = [
  task('Точка доступа', { counterpartyTitle: 'Ромашка', projectTitle: 'Выезды', works: [line('W', '2026-12-10', { qty: 80, unit: 'min', act: true, price: 200, currency: 'PLN' }), line('T', '2026-12-10', { qty: 36.5, unit: 'км', fields: { route: 'склад; офис' } }), line('E', '2026-12-10', { cost: 45, currency: 'PLN' })] }),
  task('Крепёж', { parentTask: { id: 'Точка доступа' }, works: [line('W', '2026-12-11', { qty: 30, unit: 'min', by: 'user:7' }), line('W', '2026-11-30', { qty: 60, unit: 'min' })] }),
  task('Камеры', { counterpartyTitle: 'Болт', works: [line('W', '2026-12-05', { qty: 60, unit: 'min', act: true, price: 150, currency: 'PLN' }), line('D', '2026-12-04', { price: 900, currency: 'PLN' }), line('D', '2026-12-06', { price: 1000, currency: 'PLN' }), line('P', '2026-12-20', { price: 400, currency: 'PLN' }), line('E', '2026-12-05', { cost: 10, currency: 'EUR' })] }),
  task('Удалённая', { trashed: true, works: [line('W', '2026-12-05', { qty: 999, unit: 'min' })] }),
];
const entries = () => reportEntries(tasks, types, { step: 15, nameOf: (party: string) => (party === 'user:7' ? 'Пётр' : party) });
const december = { from: '2026-12-01', to: '2026-12-31' };

test('periods by local days', () => {
  const now = new Date(2026, 11, 24, 12);
  assert.deepEqual(periodDays('week', now), { from: '2026-12-21', to: '2026-12-27' });
  assert.deepEqual(periodDays('month', now), december);
  assert.deepEqual(periodDays('last', new Date(2026, 0, 31)), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(periodDays('week', new Date(2026, 11, 27)), { from: '2026-12-21', to: '2026-12-27' }, 'a Sunday ends its week');
  assert.deepEqual(periodDays('all', now), { from: null, to: null });
});

test('by client: a subtask counts for its task\'s client, an agreement stands for the lines, currencies stay apart', () => {
  const { groups, total } = report(entries(), { ...december, by: 'client' });
  assert.deepEqual(groups.map((group: any) => [group.title, group.sum.fact, group.sum.km, group.sum.money]), [
    ['Болт', 60, 0, [{ currency: 'PLN', price: 1000, cost: 0, paid: 400, profit: 1000 }, { currency: 'EUR', price: 0, cost: 10, paid: 0, profit: -10 }]],
    ['Ромашка', 110, 36.5, [{ currency: 'PLN', price: 200, cost: 45, paid: 0, profit: 155 }]]]);
  assert.equal(total.fact, 170);
  assert.deepEqual(groups[1].tasks.map((item: any) => item.task.title), ['Точка доступа'], 'the subtask stands inside its task');
});

test('the report of a task over all time is what its page shows', () => {
  const { groups } = report(entries(), { by: 'client' });
  const page = workTotals(tasks[2].works, types, 15).money.find((item: any) => item.currency === 'PLN');
  const own = groups.find((group: any) => group.title === 'Болт').sum.money[0];
  assert.deepEqual([own.price, own.cost, own.paid], [page.price, page.cost, page.paid]);
});

test('by person, by type, by project; the unnamed go last; every grouping adds up to the same total', () => {
  const by = (key: string) => report(entries(), { ...december, by: key });
  assert.deepEqual(by('who').groups.map((group: any) => [group.title, group.sum.fact]), [['Я', 140], ['Пётр', 30]]);
  assert.deepEqual(by('project').groups.map((group: any) => group.title), ['Выезды', 'Без проекта']);
  assert.deepEqual(by('type').groups.map((group: any) => group.title), ['Договорённость', 'Оплата', 'Работа', 'Поездка', 'Расход']);
  for (const key of ['client', 'who', 'project', 'type']) {
    const { groups, total } = by(key);
    assert.equal(groups.reduce((sum: number, group: any) => sum + group.sum.fact, 0), total.fact);
    assert.equal(groups.reduce((sum: number, group: any) => sum + (group.sum.money.find((item: any) => item.currency === 'PLN')?.price ?? 0), 0), 1200);
  }
  assert.deepEqual(report(entries(), { from: '2027-01-01', to: '2027-01-31' }).groups, []);
});

test('the table: one row per line, quoted cells, commas in numbers, no formulas', () => {
  const evil = reportEntries([task('=СУММ(A1)', { works: [line('T', '2026-12-10', { qty: 1.5, unit: 'км', text: 'да "нет"; ок', fields: { route: 'a' } })] })], types);
  const [head, row, end] = csvOf(evil, types).split('\r\n');
  assert.ok(head.startsWith('\uFEFFДата;Клиент;'));
  assert.equal(row, `10.12.2026;;;'=СУММ(A1);Я;Поездка;"да ""нет""; ок";1,5;км;;;;;;;Маршрут: a`);
  assert.equal(end, '');
  assert.equal(csvOf(entries(), types).trim().split('\r\n').length, 1 + 10);
});
