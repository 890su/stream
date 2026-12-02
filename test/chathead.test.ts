// Checks the conversation's one-row head and the channel line once per series (review 2026-12-01, step 1).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { headParts, seriesHeads } from '../web/chathead.js';

const task = (id: string, data: Record<string, unknown> = {}) => ({ id, title: `Задача ${id}`, ...data });

test('under the name: how long it waits, else nothing; a topic row only for a decision', () => {
  // Confirmed tasks have a line of their own (chattasks.js): the line under the name only says how long it waits.
  assert.deepEqual(headParts({ topic: { state: 'task', tasks: [task('a'), task('b')] } }), { sub: null, row: false });
  assert.deepEqual(headParts({ topic: { state: 'empty', tasks: [] }, facts: { state: 'ждёт 2 ч' } }), { sub: 'ждёт 2 ч', row: false });
  assert.deepEqual(headParts({ topic: { state: 'empty', tasks: [] }, snoozed: true }), { sub: 'отложена', row: false });
  assert.deepEqual(headParts({ topic: { state: 'empty', tasks: [] } }), { sub: null, row: false });
  assert.equal(headParts({ topic: { state: 'unconfirmed', tasks: [task('c', { unconfirmed: true })] } }).row, true);
  assert.deepEqual(headParts({ topic: { state: 'task', tasks: [task('a'), task('c', { unconfirmed: true })] }, facts: { state: 'ждёт 5 мин' } }), { sub: 'ждёт 5 мин', row: true });
  assert.equal(headParts({ topic: null, questions: [{ id: 'q' }] }).row, true);
});

test('the channel line once per series: by channel in a conversation, by author and channel elsewhere', () => {
  const items = [
    { channel: 'Telegram PL · Анна', author: 'in', break: false },
    { channel: 'Telegram PL · Анна', author: 'out', break: false },
    { channel: 'Telegram PL · Анна', author: 'in', break: false },
    { channel: 'SMS · +48', author: 'in', break: false },
    { channel: 'SMS · +48', author: 'in', break: true },
    { channel: null, author: 'out', break: false },
  ];
  assert.deepEqual(seriesHeads(items, { inConversation: true }), [true, false, false, true, true, true]);
  assert.deepEqual(seriesHeads(items), [true, true, true, true, true, true]);
  assert.deepEqual(seriesHeads([items[0], items[0], items[1]]), [true, false, true]);
});
