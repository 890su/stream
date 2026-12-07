// A finished move on the calendar as a gesture (web/calgesture.js, design 2026-12-07).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { gestureOf } from '../web/calgesture.js';

test('a short move is a tap, not a swipe', () => {
  assert.equal(gestureOf({ dx: 30, dy: 10, view: 'day' }), null);
});

test('to the right: a day to its week; to the left: a week to its day; the other ways — nothing', () => {
  assert.equal(gestureOf({ dx: 90, dy: 10, view: 'day' }), 'toWeek');
  assert.equal(gestureOf({ dx: -90, dy: 10, view: 'week' }), 'toDay');
  assert.equal(gestureOf({ dx: 90, dy: 10, view: 'week' }), null);
  assert.equal(gestureOf({ dx: -90, dy: 10, view: 'day' }), null);
});

test('vertical: up — the next, down — the previous; in the hour grid only past its edge', () => {
  assert.equal(gestureOf({ dx: 5, dy: -90, view: 'week' }), 'up');
  assert.equal(gestureOf({ dx: 5, dy: 90, view: 'day' }), 'down');
  assert.equal(gestureOf({ dx: 5, dy: -90, view: 'day', inGrid: true, atTop: true, atBottom: false }), null, 'the grid scrolls down first');
  assert.equal(gestureOf({ dx: 5, dy: -90, view: 'day', inGrid: true, atTop: false, atBottom: true }), 'up');
  assert.equal(gestureOf({ dx: 5, dy: 90, view: 'day', inGrid: true, atTop: true, atBottom: false }), 'down');
});
