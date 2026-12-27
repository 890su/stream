// Checks executor sections and elapsed time across confirmed pause intervals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Buildless browser module shared with tests.
import { executorSection, elapsed } from '../web/executor.js';
test('sections use order outcome, waiting and exact planned time', () => {
  const task = { remote: { status: 'accepted' }, status: 'todo', start: { date: '2027-01-02', time: '13:00' } };
  assert.equal(executorSection(task, Date.parse('2027-01-02T12:00')), 2);
  assert.equal(executorSection(task, Date.parse('2027-01-02T14:00')), 1);
  assert.equal(executorSection({ ...task, status: 'waiting' }), 3);
  assert.equal(executorSection({ remote: { status: 'done' } }), 4);
  assert.equal(executorSection({ remote: { status: 'open' } }), 0);
});
test('timer adds only the current open interval to confirmed elapsed time', () => {
  assert.equal(elapsed({ elapsed_ms: 60000, running_since: '2027-01-01T10:00:00Z' }, Date.parse('2027-01-01T10:02:00Z')), 180000);
  assert.equal(elapsed({ elapsed_ms: 60000 }, Date.parse('2027-01-01T10:02:00Z')), 60000);
});
