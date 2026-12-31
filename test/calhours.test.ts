// The calendar's working hours (web/calhours.js): 8–22 by default, a day stretched to what it has outside them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { hourRange, WORK_HOURS } from '../web/calhours.js';

test('working hours by default, all day when asked', () => {
  assert.deepEqual(WORK_HOURS, { from: 8, to: 22 });
  assert.deepEqual(hourRange([], { work: true }), { from: 8, to: 22 });
  assert.deepEqual(hourRange([{ start: 600, end: 660 }], { work: false }), { from: 0, to: 24 });
});

test('a day with things outside the working hours shows them', () => {
  assert.deepEqual(hourRange([{ start: 6 * 60 + 30, end: 7 * 60 + 15 }], { work: true }), { from: 6, to: 22 });
  assert.deepEqual(hourRange([{ start: 21 * 60, end: 23 * 60 + 10 }], { work: true }), { from: 8, to: 24 });
  assert.deepEqual(hourRange([{ start: 22 * 60, end: 22 * 60 + 30 }], { work: true }), { from: 8, to: 23 });
  assert.deepEqual(hourRange([{ start: 9 * 60, end: 21 * 60 }], { work: true }), { from: 8, to: 22 });
});
