// The evening review of a day (owner, 2026-12-06, Doit.im «Daily Review»). Texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldReviews, reviewDue, reviewData, reviewRecord } from '../web/dayreview.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { project } from '../web/projection.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversationOf } from '../web/conversations.js';
import { temporaryStore } from './helpers.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';

const review = (day: string, rating: number, ts: string, extra: Record<string, unknown> = {}): JournalEvent => ({
  id: crypto.randomUUID(), schema_version: 1, source: 'app', author: 'me', ts, kind: 'day_review', payload: { data: { review: { day, rating, ...extra } } },
});
const mine = { author: 'me', responsible: 'me', executors: ['me'] };
const at = (hour: number) => new Date(2026, 11, 6, hour, 0);

test('the newest review of a day wins; it is due after the evening time until today has one', () => {
  const reviews = foldReviews([review('2026-12-06', 3, '2026-12-06T19:00:00Z'), review('2026-12-06', 5, '2026-12-06T20:00:00Z'), review('2026-12-05', 2, '2026-12-05T20:00:00Z')]);
  assert.equal(reviews.get('2026-12-06').rating, 5);
  assert.equal(reviewDue(new Map(), at(19), '20:00'), false, 'not before the evening');
  assert.equal(reviewDue(new Map(), at(21), '20:00'), true);
  assert.equal(reviewDue(reviews, at(21), '20:00'), false, 'today has one');
});

test('the review: my tasks done today, my open ones of «Сегодня», time in work against the estimate', () => {
  const now = at(21);
  const tasks = [
    { id: 'a', title: 'Сделано', status: 'done', doneAt: new Date(2026, 11, 6, 15).toISOString(), roles: mine, estimate_min: 50,
      history: [{ ts: new Date(2026, 11, 6, 14).toISOString(), change: { status: 'doing' } }, { ts: new Date(2026, 11, 6, 15).toISOString(), change: { status: 'done' } }] },
    { id: 'b', title: 'Осталось', status: 'todo', start: { date: '2026-12-06' }, roles: mine, estimate_min: 25, history: [] },
    { id: 'c', title: 'Вчерашнее', status: 'done', doneAt: new Date(2026, 11, 5, 15).toISOString(), roles: mine, history: [] },
    { id: 'd', title: 'Чужое', status: 'todo', start: { date: '2026-12-06' }, roles: { author: 'me', responsible: 'x', executors: ['x'] }, history: [] },
    { id: 'e', title: 'Через неделю', status: 'todo', start: { date: '2026-12-13' }, roles: mine, history: [] },
  ];
  const data = reviewData(tasks, now);
  assert.deepEqual(data.done.map((row: { task: { id: string } }) => row.task.id), ['a']);
  assert.deepEqual(data.left.map((row: { task: { id: string } }) => row.task.id), ['b']);
  assert.equal(data.worked, 60);
  assert.equal(data.estimate, 75);
  assert.deepEqual(reviewRecord(data, { rating: 4, note: '  Хороший день ' }),
    { day: '2026-12-06', rating: 4, note: 'Хороший день', done: 1, left: 1, worked_min: 60, estimate_min: 75 });
});

test('a review is the owner\'s, never a message; its shape is checked', () => {
  const storage = temporaryStore();
  try {
    const good = review('2026-12-06', 4, '2026-12-06T20:00:00Z', { note: 'ок', done: 2 });
    assert.equal(storage.store.appendEvent(good).created, true);
    assert.throws(() => storage.store.appendEvent(review('2026-12-06', 6, '2026-12-06T20:01:00Z')), /вне допустимого диапазона/);
    assert.throws(() => storage.store.appendEvent({ ...review('2026-12-06', 4, '2026-12-06T20:02:00Z'), author: 'system' }), /только владелец/);
    assert.throws(() => storage.store.appendEvent({ ...review('2026-12-06', 4, '2026-12-06T20:03:00Z'), payload: { text: 'x', data: { review: { day: '2026-12-06', rating: 4 } } } }), /не сообщение/);
    assert.throws(() => storage.store.appendEvent({ ...review('2026-12-06', 4, '2026-12-06T20:04:00Z'), kind: 'text' }), /только у day_review/);
    assert.equal(project([good]).length, 0);
    assert.equal(conversationOf(good), null);
    assert.equal(storage.store.triage.pending('2026-01-01T00:00:00.000Z').length, 0);
  } finally { storage.cleanup(); }
});
