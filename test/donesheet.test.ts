// «Готово» in a chat's task line (owner, 2026-12-30): the outcome (success by default) and the report — written, not needed
// or later — become one closing change.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { sheetChange } from '../web/donesheet.js';

const keys = ['duration_min', 'note'];

test('a written report fills «Результат», the rest stays missing for the evening', () => {
  assert.deepEqual(sheetChange({ report: null }, { outcome: 'success', choice: 'save', text: 'Заменили кабель' }, keys),
    { status: 'done', proposed: null, report: { note: 'Заменили кабель', missing: ['duration_min'] }, outcome: 'success' });
});

test('«Позже» leaves the whole report missing, as a one-tap close did', () => {
  assert.deepEqual(sheetChange({ report: null }, { outcome: 'failure', choice: 'later' }, keys),
    { status: 'done', proposed: null, report: { missing: ['duration_min', 'note'] }, outcome: 'failure' });
});

test('«Не нужен» asks for nothing later and keeps what was filled before', () => {
  assert.deepEqual(sheetChange({ report: { cost: 100, missing: ['note'] } }, { choice: 'none' }, keys),
    { status: 'done', proposed: null, report: { cost: 100, missing: [] }, outcome: 'success' });
  assert.deepEqual(sheetChange({}, { choice: 'save', text: '   ' }, keys).report, { missing: ['duration_min', 'note'] }, 'empty words are no report');
});
