// The chat's task card (docs/plans/2026-12-30-chat-task-panel-design.md): which fields stand as lines, which wait behind «Ещё».
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatRows } from '../web/chatcard.js';

const chip = (key: string, text = '', more: Record<string, unknown> = {}) => ({ key, icon: key, title: key, text, empty: !text, late: false, fixed: false, ...more });
const keys = (list: Array<{ key: string }>) => list.map((item) => item.key);

test('the card shows the five daily fields always, the rare ones with a value', () => {
  const chips = [chip('start', 'пт 2 янв'), chip('who', 'Анна'), chip('due'), chip('remind'), chip('repeat'), chip('project', 'Обслуживание'),
    chip('priority', 'Высокий'), chip('tags'), chip('note'), chip('people')];
  const { lines, more } = chatRows(chips);
  assert.deepEqual(keys(lines), ['start', 'due', 'remind', 'repeat', 'project', 'priority']);
  assert.deepEqual(keys(more), ['tags']);
});

test('a fixed empty field is not offered', () => {
  const { lines, more } = chatRows([chip('start', 'Готово 30 дек 10:00', { fixed: true }), chip('due', '', { fixed: true }), chip('estimate')]);
  assert.deepEqual(keys(lines), ['start']);
  assert.deepEqual(keys(more), ['estimate']);
});
