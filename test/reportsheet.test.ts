// The closing report window and the cancel reason (CONCEPT.md §2.9, owner 2026-12-06). Texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { sheetKeys, reportChange, nextTaskChange } from '../web/reportsheet.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { cancelChange } from '../web/cancelsheet.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskLog } from '../web/tasklog.js';

const tasksConfig = {
  report_default: ['duration_min', 'note'],
  reports: { lead: ['started', 'duration_min', 'cost', 'note'] },
  currencies: ['PLN', 'EUR'],
  report_fields: { started: { title: 'Когда начал', type: 'datetime' }, duration_min: { title: 'Сколько заняло, мин', type: 'minutes' }, cost: { title: 'Стоимость', type: 'money' },
    note: { title: 'Результат', type: 'text' }, left: { title: 'Что осталось', type: 'text' }, text: { title: 'Отчёт', type: 'longtext' } },
};
const task = (extra: Record<string, unknown> = {}) => ({ id: 't1', title: 'Роутер у Анны', status: 'done', ...extra });

test('the window asks «Результат» and «Что осталось» first, then the template’s fields; the free text is apart', () => {
  assert.deepEqual(sheetKeys(task(), tasksConfig), ['note', 'left', 'duration_min']);
  assert.deepEqual(sheetKeys(task({ template: 'lead' }), tasksConfig), ['note', 'left', 'started', 'duration_min', 'cost']);
});

test('saving keeps the free text, parses the fields and leaves only the template’s empty fields missing', () => {
  const saved = reportChange(task({ template: 'lead', report: { cost: 200, currency: 'PLN', missing: ['started', 'duration_min', 'note'] } }),
    { text: '  Настроил роутер, полтора часа. Надо поставить репитер. ', note: 'Настроил роутер', left: 'Поставить репитер', duration_min: '1,5 ч', started: '', cost: '' }, tasksConfig);
  assert.deepEqual(saved.change, { op: 'update', report: { cost: 200, currency: 'PLN', note: 'Настроил роутер', left: 'Поставить репитер', duration_min: 90,
    text: 'Настроил роутер, полтора часа. Надо поставить репитер.', missing: ['started'] } }, 'what was filled before and not retyped stays');
  assert.match(reportChange(task(), { duration_min: 'долго' }, tasksConfig).error, /Сколько заняло/);
});

test('«Что осталось» makes the next task: its first line, the same counterparty and project, mine to do', () => {
  assert.deepEqual(nextTaskChange(task({ counterparty: 'c1', project: 'p1' }), 'Поставить репитер\nв коридоре'), { op: 'create', title: 'Поставить репитер', status: 'todo',
    roles: { author: 'me', responsible: 'me', executors: ['me'] }, note: 'После «Роутер у Анны»', counterparty: 'c1', project: 'p1' });
  assert.equal(nextTaskChange(task(), '  '), null);
  assert.equal('counterparty' in nextTaskChange(task(), 'x'), false);
});

test('a cancel takes its reason as the result; none — the status only; the log says «причина»', () => {
  assert.deepEqual(cancelChange(task({ status: 'todo' }), ' Клиент отказался '), { status: 'cancelled', report: { note: 'Клиент отказался', missing: [] } });
  assert.deepEqual(cancelChange(task({ status: 'todo', report: { duration_min: 30, missing: ['note'] } }), 'Дубль'), { status: 'cancelled', report: { duration_min: 30, note: 'Дубль', missing: [] } });
  assert.deepEqual(cancelChange(task({ status: 'todo' }), ''), { status: 'cancelled' });
  const log = taskLog({ history: [{ ts: '2026-12-06T10:00:00Z', author: 'me', change: { op: 'update', ...cancelChange(task(), 'Дубль') } }] });
  assert.equal(log[0].text, 'отменено · причина: Дубль');
});

test('the price and the costs from the work log are shown and saved though the template does not ask for them (2026-12-14)', () => {
  const config = { report_default: ['duration_min', 'note'], currencies: ['PLN'], report_fields: { note: { title: 'Результат', type: 'text' }, left: { title: 'Что осталось', type: 'text' },
    duration_min: { title: 'Минуты', type: 'minutes' }, cost: { title: 'Стоимость', type: 'money' }, expenses: { title: 'Затраты', type: 'money' } } };
  const extra = ['duration_min', 'cost', 'currency', 'note'];
  assert.deepEqual(sheetKeys({}, config, extra), ['note', 'left', 'duration_min', 'cost']);
  const { change } = reportChange({}, { note: 'Камеры', duration_min: '80', cost: '785', currency: 'PLN' }, config, extra);
  assert.deepEqual(change.report, { note: 'Камеры', duration_min: 80, cost: 785, currency: 'PLN', missing: [] });
  assert.deepEqual(reportChange({}, { note: 'Камеры', duration_min: '', cost: '' }, config, extra).change.report.missing, ['duration_min'], 'only the template’s empty fields are asked later');
});
