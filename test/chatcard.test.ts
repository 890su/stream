// The chat's task card (docs/plans/2026-12-30-chat-task-panel-design.md): which fields stand as lines, which wait behind «Ещё».
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatRows } from '../web/chatcard.js';

const chip = (key: string, text = '', more: Record<string, unknown> = {}) => ({ key, icon: key, title: key, text, empty: !text, late: false, fixed: false, ...more });
const keys = (list: Array<{ key: string }>) => list.map((item) => item.key);

test('the time fields are one strip of icons, the rest are lines, the rare empty ones wait behind «Ещё» (owner, 2026-12-30)', () => {
  const chips = [chip('start', 'пт 2 янв'), chip('who', 'Анна'), chip('due'), chip('remind'), chip('repeat'), chip('estimate'), chip('project', 'Обслуживание'),
    chip('priority', 'Высокий'), chip('tags'), chip('note'), chip('people')];
  const { when, lines, more } = chatRows(chips);
  assert.deepEqual(keys(when), ['start', 'due', 'remind', 'repeat', 'estimate'], 'every time field, set or not, in one order');
  assert.deepEqual(when.map((item: any) => item.empty), [false, true, true, true, true], 'an empty one is only its icon');
  assert.deepEqual(keys(lines), ['project', 'priority']);
  assert.deepEqual(keys(more), ['tags']);
});

test('a fixed empty field is not offered', () => {
  const { when, more } = chatRows([chip('start', 'Готово 30 дек 10:00', { fixed: true }), chip('due', '', { fixed: true }), chip('context')]);
  assert.deepEqual(keys(when), ['start']);
  assert.deepEqual(keys(more), ['context']);
});
