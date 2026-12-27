// Verifies meaningful prototype transitions: immediate timing, availability, deferral, waiting and preserved work history.
import assert from 'node:assert/strict';
import test from 'node:test';
import './fixtures.js';
import './model.js';
import './render.js';
const D = globalThis.ExecutorDemo;
const start = Date.UTC(2026, 11, 27, 9);
const fresh = () => D.createFixtures(start).find((o) => o.id === 'Д-102');

test('accept starts remote accounting immediately and a second accept cannot reset it', () => {
  const o = fresh();
  assert.equal(D.apply(o, 'accept', {}, start), true);
  assert.equal(o.state, 'today');
  assert.equal(D.elapsed(o, start + 45000), 45000);
  assert.equal(D.apply(o, 'accept', {}, start + 60000), false);
  assert.equal(o.runningSince, start);
});
test('availability and personal refusal keep the order in the free pool', () => {
  const o = fresh();
  D.apply(o, 'availability', { text: '30 мин' }, start);
  assert.equal(o.state, 'inbox'); assert.equal(o.runningSince, null);
  D.apply(o, 'decline', {}, start);
  assert.equal(o.state, 'inbox'); assert.equal(o.declined, true);
  assert.equal(D.apply(o, 'accept', {}, start), true);
});
test('pause is idempotent and resume excludes the paused interval', () => {
  const o = fresh(); D.apply(o, 'accept', {}, start);
  D.apply(o, 'pause', {}, start + 60000);
  assert.equal(D.apply(o, 'pause', {}, start + 120000), false);
  D.apply(o, 'resume', {}, start + 180000);
  assert.equal(D.elapsed(o, start + 240000), 120000);
});
test('multiple accepted tasks remain visible without silently pausing one', () => {
  const orders = [fresh(), { ...fresh(), id: 'Д-999' }];
  for (const o of orders) D.apply(o, 'accept', {}, start);
  assert.equal(D.activeOrders(orders).length, 2);
  D.apply(orders[1], 'pause', {}, start + 1000);
  assert.equal(orders[0].runningSince, start);
});
test('a later time today leaves Today until due, then returns without restarting', () => {
  const o = fresh(); D.apply(o, 'accept', {}, start);
  assert.equal(D.apply(o, 'schedule', { at: start - 1 }, start), false);
  D.apply(o, 'schedule', { at: start + 120000 }, start + 60000);
  D.due([o], start + 119999); assert.equal(o.state, 'scheduled');
  D.due([o], start + 120000); assert.equal(o.state, 'today');
  assert.equal(o.runningSince, null); assert.equal(o.elapsed, 60000);
});
test('waiting and a client reply never restart time automatically', () => {
  const o = fresh(); D.apply(o, 'accept', {}, start);
  assert.equal(D.apply(o, 'wait', { text: ' ' }, start), false);
  D.apply(o, 'wait', { text: 'Жду доступ' }, start + 60000);
  D.apply(o, 'client_reply', {}, start + 120000);
  assert.equal(o.state, 'waiting'); assert.equal(o.clientReplied, true); assert.equal(o.runningSince, null);
  D.apply(o, 'return_today', {}, start + 180000);
  assert.equal(o.state, 'today'); assert.equal(o.runningSince, null);
});
test('reports, completed subtasks and cancellation preserve existing records', () => {
  const o = fresh(); D.apply(o, 'accept', {}, start);
  D.apply(o, 'report', { text: 'Проверил сеть' }, start);
  D.apply(o, 'subtask', { text: 'Проверить сеть', done: true }, start);
  assert.equal(o.items[0].done, true); assert.equal(o.runningSince, start);
  assert.equal(D.apply(o, 'cancel', { text: '' }, start), false);
  D.apply(o, 'cancel', { text: 'Работа больше не требуется' }, start + 30000);
  assert.equal(o.state, 'cancelled'); assert.equal(o.reports.length, 1); assert.equal(o.elapsed, 30000);
});
test('field conversion stops the remote timer and field completion needs explicit billable time', () => {
  const o = fresh(); D.apply(o, 'accept', {}, start);
  D.apply(o, 'field', {}, start + 60000);
  assert.equal(o.mode, 'field'); assert.equal(o.runningSince, null); assert.equal(o.elapsed, 60000);
  assert.equal(D.apply(o, 'finish', { text: 'Настроено' }, start), false);
  assert.equal(D.apply(o, 'finish', { text: 'Настроено', billable: 0 }, start), true);
});
test('warranty return preserves the previous report and adds new measured time', () => {
  const o = fresh(); D.apply(o, 'accept', {}, start);
  D.apply(o, 'finish', { text: 'Настроено' }, start + 60000);
  D.apply(o, 'warranty', {}, start + 120000);
  assert.equal(o.reports[0].text, 'Настроено'); assert.equal(o.warranty, true);
  assert.equal(D.elapsed(o, start + 180000), 120000);
});
test('a paused chosen task still exposes another active task in the global strip', () => {
  const o = fresh(); D.apply(o, 'accept', {}, start); D.apply(o, 'pause', {}, start + 1000);
  const markup = D.renderActive(o, 1);
  assert.match(markup, /На паузе/); assert.match(markup, /Ещё 1/);
  assert.match(markup, /data-action="resume"/); assert.match(markup, /data-action="active_list"/);
});
test('all views escape user text and notification actions refer to the displayed order', () => {
  const o = fresh(); o.title = '<img src=x onerror=alert(1)>'; o.client = '<script>x</script>';
  for (const markup of [D.renderCard(o), D.renderDetails(o), D.renderActive(o, 0), D.renderPhone(o)]) {
    assert.doesNotMatch(markup, /<img|<script/); assert.match(markup, /&lt;img/);
  }
  const notice = D.renderPhone(o);
  assert.match(notice, /data-action="finish" data-id="Д-102"/);
  assert.match(notice, /data-action="subtask" data-id="Д-102"/);
});
