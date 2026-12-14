// The work log of a task (CONCEPT.md §2.14): types, totals, the report's start, the form, the contract and the folds. Made-up data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { worksConfig } from '../src/config.ts';
import { foldTasks as foldServer } from '../src/tasks/fold.ts';
import { temporaryStore } from './helpers.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldWorkTypes, activeTypes, workTotals, totalFacts, qtyText, paramWords, reportFromWorks, currencyFor, linesByTime, lineOfParsed } from '../web/works.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { lineOf } from '../web/worksheet.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { typeChange, paramId } from '../web/worktypes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks } from '../web/taskfold.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskLog } from '../web/tasklog.js';

const T = Object.fromEntries(worksConfig.types.map((type) => [type.key, type.id])) as Record<string, string>;
const types = foldWorkTypes([], worksConfig.types);
const at = (hour: number) => `2026-12-14T${String(hour).padStart(2, '0')}:00:00.000Z`;
const line = (hour: number, type: string | null, rest: Record<string, unknown> = {}) => ({ id: `l${hour}`, at: at(hour), type, text: '', act: false, ...rest });
const change = (kind: string, ref: { type: string; id: string }, data: Record<string, unknown>, n = 1) => ({ id: randomUUID(), schema_version: 1 as const, source: 'app', author: 'me', ts: at(n), kind, payload: { ref, data } });

const day = [
  line(9, T.trip!, { text: 'К клиенту', qty: 64, unit: 'км', cost: 50, currency: 'PLN', fields: { route: 'Дом — склад' } }),
  line(10, T.equipment!, { text: 'Камера', qty: 2, unit: 'шт', cost: 400, price: 560, currency: 'PLN', act: true }),
  line(11, T.work!, { text: 'Настройка', qty: 80, unit: 'min', price: 225, currency: 'PLN', act: true }),
  line(12, T.payment!, { text: 'Аванс', price: 300, currency: 'PLN' }),
];

test('totals: time rounded up to the step, kilometres, costs, what is to be paid and what is left', () => {
  const totals = workTotals(day, types, 15);
  assert.deepEqual({ fact: totals.fact, billable: totals.billable, km: totals.km }, { fact: 80, billable: 90, km: 64 });
  assert.deepEqual(totals.money, [{ currency: 'PLN', cost: 450, lines: 785, deal: null, paid: 300, price: 785, left: 485 }]);
  assert.deepEqual(totalFacts(totals).map((fact: any) => `${fact.label} ${fact.value.replace(/\s/g, ' ')}`),
    ['Время 1 ч 20 мин', 'Оплачиваемое 1 ч 30 мин', 'Пробег 64 км', 'Затраты 450 PLN', 'К оплате 785 PLN', 'Получено 300 PLN', 'Осталось 485 PLN']);
});

test('the latest agreement replaces the sum of the lines; currencies are never added together', () => {
  const works = [...day, line(14, T.deal!, { price: 900, currency: 'PLN' }), line(13, T.deal!, { price: 800, currency: 'PLN' }), line(15, T.expense!, { cost: 20, currency: 'BYN' })];
  const totals = workTotals(works, types, 15);
  assert.deepEqual(totals.money.map((sum: any) => [sum.currency, sum.price, sum.left, sum.cost]), [['PLN', 900, 600, 450], ['BYN', 0, 0, 20]]);
  assert.equal(workTotals([line(9, T.work!, { qty: 30, unit: 'min', price: 100, currency: 'PLN' })], types).money.length, 0, 'a line not «в акт» is not to be paid');
});

test('words of a line: an own billable time, parameters by their names', () => {
  assert.equal(qtyText(day[2], 15), '1 ч 20 мин → 1 ч 30 мин');
  assert.equal(qtyText({ ...day[2], fields: { billable_min: 60 } }, 15), '1 ч 20 мин → 1 ч');
  assert.equal(qtyText({ ...day[2], act: false }, 15), '1 ч 20 мин');
  assert.deepEqual(paramWords({ ...day[1], fields: { serial: 'A-1', warranty_until: '2028-12-14', old_key: 'x' } }, types), ['Серийный номер: A-1', 'Гарантия до: 14.12.2028', 'old_key: x']);
  assert.deepEqual(linesByTime(day).map((item: any) => item.id), ['l12', 'l11', 'l10', 'l9']);
});

test('the closing report starts from the log', () => {
  assert.deepEqual(reportFromWorks(day, types, 15), { duration_min: '80', cost: '785', expenses: '450', currency: 'PLN', note: 'Камера; Настройка' });
  assert.equal(reportFromWorks([line(9, T.parts!, { text: 'Первое' }), line(9, T.parts!, { text: 'Второе' })], types).note, 'Первое; Второе', 'lines of one moment in their order');
  assert.deepEqual(reportFromWorks([], types), {});
});

test('a new line takes the currency used last in the task, else in its project, else the first', () => {
  const other = { id: 'b', project: 'p', works: [line(9, T.work!, { currency: 'BYN' })] };
  assert.equal(currencyFor({ id: 'a', project: 'p' }, [other], ['PLN', 'BYN']), 'BYN');
  assert.equal(currencyFor({ id: 'a' }, [other], ['PLN', 'BYN']), 'PLN');
  assert.equal(currencyFor({ id: 'a', project: 'p', works: [line(8, null, { currency: 'EUR' })] }, [other], ['PLN']), 'EUR');
});

test('types: own ones, a change of a registry type, an archived one stays for old lines', () => {
  const own = randomUUID();
  const events = [change('work_type_change', { type: 'work_type', id: own }, { work_type: { op: 'create', title: 'Аренда', unit: 'услуга', act: true, params: [{ id: 'p1', title: 'Техника', kind: 'text' }] } }),
    change('work_type_change', { type: 'work_type', id: T.parts! }, { work_type: { op: 'update', status: 'archived' } }, 2)];
  const folded = foldWorkTypes(events, worksConfig.types);
  assert.equal(folded.find((type: any) => type.id === own).title, 'Аренда');
  assert.equal(folded.length, worksConfig.types.length + 1);
  assert.equal(activeTypes(folded).some((type: any) => type.id === T.parts), false);
  assert.deepEqual(typeChange(null, { title: ' Аренда ', role: 'line', unit: '', act: true, params: [{ id: 'p1', title: ' ', kind: 'text' }] }).change, { op: 'create', status: 'active', title: 'Аренда', role: 'line', unit: null, act: true, params: [] });
  assert.equal(typeChange(types[0], { ...types[0] }).change, null, 'nothing changed');
  assert.ok(typeChange(null, { title: '', role: 'line', params: [] }).error);
  assert.equal(paramId(['p1', 'serial']), 'p2');
});

test('the form: time in words, sums with a comma, parameters of the type; an agreement asks only the sum', () => {
  const base = { id: 'x', said: 'исходные слова', fields: { old: 'остаётся' } };
  const work = types.find((type: any) => type.key === 'work');
  const made = lineOf(base, work, { text: ' Настройка ', at: '2026-12-14T10:00', qty: '1:20', unit: 'min', cost: '', price: '1 225,50', currency: 'PLN', act: true, fields: { billable_min: '1,5 ч' } });
  assert.deepEqual({ ...made.line, at: null }, { id: 'x', at: null, type: T.work, text: 'Настройка', act: true, said: 'исходные слова', qty: 80, unit: 'min', price: 1225.5, currency: 'PLN', fields: { old: 'остаётся', billable_min: 90 } });
  const deal = types.find((type: any) => type.key === 'deal');
  assert.ok(lineOf({ id: 'x' }, deal, { at: '2026-12-14T10:00', price: '' }).error);
  assert.equal(lineOf({ id: 'x' }, deal, { at: '2026-12-14T10:00', price: '800', currency: 'PLN', qty: '5', act: true }).line.qty, undefined);
  assert.ok(lineOf({ id: 'x' }, work, { at: '2026-12-14T10:00', qty: 'много', unit: 'min' }).error);
  assert.ok(lineOf({ id: 'x' }, null, { at: '2026-12-14T10:00' }).error, 'an empty line');
});

test('both folds write a line whole by its id and take lines out; the log says it in words', () => {
  const ref = { type: 'task', id: randomUUID() };
  const task = (data: Record<string, unknown>, n: number) => change('task_change', ref, { task: data }, n);
  const events = [task({ op: 'create', title: 'Камеры' }, 1), task({ op: 'update', works_set: [line(9, null, { text: 'Поставил камеру' }), line(10, null, { text: 'Кабель' })] }, 2),
    task({ op: 'update', works_set: [line(9, T.equipment!, { text: 'Камера', qty: 1 })], works_remove: ['l10'] }, 3)];
  const [edited] = foldTasks([...events.slice(0, 2), task({ op: 'update', works_set: [line(9, null, { text: 'Другое' })] }, 3)]);
  assert.deepEqual(edited.works.map((item: any) => item.id), ['l9', 'l10'], 'an edited line keeps its place');
  for (const fold of [foldTasks, foldServer]) {
    const [folded] = fold(events as never) as any[];
    assert.deepEqual(folded.works, [line(9, T.equipment!, { text: 'Камера', qty: 1 })]);
  }
  assert.deepEqual(taskLog(foldTasks(events)[0]).slice(1).map((entry: any) => entry.text), ['работы: Поставил камеру и ещё 1', 'работы: Камера']);
});

test('a line from the AI keeps the words, the type’s «в акт» and only what was said', () => {
  assert.deepEqual(lineOfParsed({ type: T.equipment, text: 'Камера', qty: 2, unit: 'шт' }, { id: 'n', at: at(9), said: 'поставил 2 камеры', types }),
    { id: 'n', at: at(9), type: T.equipment, text: 'Камера', act: true, said: 'поставил 2 камеры', ai: true, qty: 2, unit: 'шт' });
  assert.equal(lineOfParsed({ type: 'unknown', text: 'x' }, { id: 'n', at: at(9), said: 'x', types }).type, null);
});

test('the journal takes works and types, and refuses what is out of shape', () => {
  const { store, cleanup } = temporaryStore();
  try {
    const ref = { type: 'task', id: randomUUID() };
    const task = (data: Record<string, unknown>) => store.appendEvent(change('task_change', ref, { task: { op: 'update', ...data } }) as never);
    const type = (data: Record<string, unknown>, of = { type: 'work_type', id: randomUUID() }) => store.appendEvent(change('work_type_change', of, { work_type: data }) as never);
    store.appendEvent(change('task_change', ref, { task: { op: 'create', title: 'Камеры' } }) as never);
    assert.doesNotThrow(() => task({ works_set: day, works_remove: ['old'] }));
    assert.throws(() => task({ works_set: [{ ...day[0], currency: 'XYZ' }] }), /валюта/);
    assert.throws(() => task({ works_set: [day[0], day[0]] }), /дважды/);
    assert.throws(() => task({ works_set: [day[0]], works_remove: [day[0]!.id] }), /убрана/);
    assert.throws(() => task({ works_set: [{ ...day[0], fields: { route: { nested: 1 } } }] }), /параметр/);
    assert.throws(() => task({ works_set: [{ ...day[0], extra: 1 }] }), /лишнее/);
    assert.doesNotThrow(() => type({ op: 'create', title: 'Аренда', role: 'line', unit: null, params: [{ id: 'p1', title: 'Техника', kind: 'text' }] }));
    assert.throws(() => type({ op: 'create' }), /названия/);
    assert.throws(() => type({ op: 'create', title: 'x' }, { type: 'context', id: randomUUID() }), /work_type/);
    assert.throws(() => type({ op: 'create', title: 'x', params: [{ id: 'p1', title: 'a', kind: 'text' }, { id: 'p1', title: 'b', kind: 'text' }] }), /повторяются/);
  } finally { cleanup(); }
});

test('a new device gets the owner’s types, contexts, goals and filters whole, not only those of the latest page', async () => {
  const { fixture } = await import('./helpers.ts');
  const f = await fixture();
  try {
    const post = (body: unknown) => f.request('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    for (const [kind, type, key] of [['work_type_change', 'work_type', 'work_type'], ['context_change', 'context', 'context'], ['goal_change', 'goal', 'goal'], ['filter_change', 'filter', 'filter']] as const) {
      assert.equal((await post(change(kind, { type, id: randomUUID() }, { [key]: { op: 'create', title: 'Своё' } }))).status, 201);
    }
    const body = await (await f.request('/api/directory')).json() as { events: { kind: string }[] };
    assert.deepEqual(body.events.map((item) => item.kind).sort(), ['context_change', 'filter_change', 'goal_change', 'work_type_change']);
  } finally { await f.stop(); }
});
