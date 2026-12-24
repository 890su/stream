// Tests contextual task creation and the validated rich-document fallback on fictional inputs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { validateEvent } from '../src/contracts/validate.ts';
import { richText } from '../src/contracts/richtext.ts';
import { event } from './helpers.ts';
// @ts-expect-error Browser modules are buildless JavaScript.
import { taskFromView } from '../web/composercontext.js';
// @ts-expect-error Browser modules are buildless JavaScript.
import { documentText } from '../web/richtext.js';
const config = JSON.parse(readFileSync(new URL('../registry/composer.json', import.meta.url), 'utf8'));
const contextId = '00000000-0000-4000-8000-000000000001';
const now = new Date('2026-12-04T10:00:00');

test('a task inherits Today, a project/context and its explicit tags without losing the full description', () => {
  const { fields, ambiguous } = taskFromView('Проверить сеть\nВторой абзац', { view: { box: 'today', where: { project: contextId, context: contextId } }, config, now });
  assert.equal(ambiguous, false); assert.equal(fields.start.date, '2026-12-04');
  assert.equal(fields.project, contextId); assert.equal(fields.context, contextId);
  assert.equal(fields.note, 'Проверить сеть\nВторой абзац');
  validateEvent(event({ kind: 'task_change', payload: { ref: { type: 'task', id: contextId }, data: { task: fields } } }));
});

test('a day in the words decides the box, whatever list is open; a date switched off stays in the title', () => {
  const made = taskFromView('Позвонить завтра в 15:00, напомни за час', { view: { box: 'today' }, config, now });
  assert.equal(made.ambiguous, false);
  assert.deepEqual([made.fields.title, made.fields.start, made.fields.reminders.length], ['Позвонить', { date: '2026-12-05', time: '15:00' }, 1]);
  validateEvent(event({ kind: 'task_change', payload: { ref: { type: 'task', id: contextId }, data: { task: made.fields } } }));
  const kept = taskFromView('Позвонить завтра', { view: { box: 'next' }, config, now, off: ['start'] });
  assert.deepEqual([kept.fields.title, kept.fields.start, kept.dated], ['Позвонить завтра', undefined, false]);
});

test('no task chosen: every box of the panel takes the new task into itself', () => {
  for (const box of ['inbox', 'today', 'tomorrow', 'next', 'scheduled', 'someday', 'waiting']) {
    const made = taskFromView('Проверить сеть', { view: { box }, config, now });
    assert.equal(made.ambiguous, false, box);
    validateEvent(event({ kind: 'task_change', payload: { ref: { type: 'task', id: contextId }, data: { task: made.fields } } }));
  }
  assert.equal(taskFromView('Проверить сеть', { view: { box: 'waiting' }, config, now }).fields.status, 'waiting');
});

test('a custom filter supplies equality fields; OR, unknown or conflicting constraints require review', () => {
  const base = { box: 'next', where: {} };
  const filter = { id: 'f', base, all: [{ field: 'priority', op: 'eq', value: 3 }, { field: 'tag', op: 'includes', value: '#ремонт' }] };
  const result = taskFromView('Позвонить', { view: { filter: 'f' }, filters: [filter], config, now });
  assert.equal(result.ambiguous, false); assert.equal(result.fields.priority, 3); assert.deepEqual(result.fields.tags_add, ['#ремонт']);
  assert.equal(taskFromView('Позвонить', { view: { filter: 'missing' }, config, now }).ambiguous, true);
  assert.equal(taskFromView('Позвонить', { view: { filter: 'f' }, filters: [{ ...filter, any: [{ field: 'tag', op: 'includes', value: '#другое' }] }], config, now }).ambiguous, true);
});

test('a person-scoped task uses a valid communication party and stays mine', () => {
  const result = taskFromView('Договориться', { view: { box: 'next', where: { person: contextId } }, people: [{ id: contextId, points: ['tg:501'] }], config, now });
  assert.deepEqual(result.fields.roles.members, ['tg:501']); assert.deepEqual(result.fields.roles.executors, ['me']);
  validateEvent(event({ kind: 'task_change', payload: { ref: { type: 'task', id: contextId }, data: { task: result.fields } } }));
});

test('rich text is portable, contract validated and cannot disagree with its plain fallback', () => {
  const doc: any = { version: 1, blocks: [{ type: 'paragraph', runs: [{ text: '<img onerror=alert(1)>', marks: ['bold'] }] }, { type: 'bullet', runs: [{ text: 'Пункт' }] }, { type: 'table', runs: [], rows: [['A', 'B'], ['1', '2']] }] };
  assert.equal(documentText(doc), richText(doc));
  const input = event({ payload: { text: documentText(doc), data: { rich_text: doc } } });
  validateEvent(input);
  assert.throws(() => validateEvent({ ...input, payload: { ...input.payload, text: 'Другой текст' } }));
  assert.throws(() => validateEvent({ ...input, payload: { ...input.payload, data: { rich_text: { ...doc, html: '<script>bad</script>' } } } }));
  assert.throws(() => validateEvent({ ...input, payload: { ...input.payload, data: { rich_text: { version: 1, blocks: [{ type: 'script', runs: [] }] } } } }));
});
