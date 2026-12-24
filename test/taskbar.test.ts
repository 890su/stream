import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { barActions, binAction, moreActions } from '../web/taskbar.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { placeBeside } from '../web/tasksheet.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { changeFor } from '../web/taskactions.js';

// One action bar for a task (task card design §3): the card's bottom, the long-press sheet. Tasks are made up.
const ids = (task: object, ctx: object) => barActions(task, ctx).map((action: any) => action.id);
const mine = { roles: { responsible: 'me', executors: ['me'] } };

test('an open task of mine: Готово, В работу, Когда, Поручить, Ответить, Ещё', () => {
  assert.deepEqual(ids({ status: 'todo', ...mine }, { mine: true, hasChat: true }), ['done', 'start', 'when', 'delegate', 'reply', 'more']);
  assert.deepEqual(barActions({ status: 'todo', ...mine }, { mine: true, hasChat: true }).map((action: any) => action.label),
    ['Готово', 'В работу', 'Когда', 'Поручить', 'Ответить', 'Ещё']);
});

test('in work → Пауза; no chat → no Ответить; not mine → no В работу', () => {
  assert.deepEqual(ids({ status: 'doing', ...mine }, { mine: true, hasChat: false }), ['done', 'pause', 'when', 'delegate', 'more']);
  assert.deepEqual(ids({ status: 'todo', roles: { responsible: 'me', executors: ['tg:1'] } }, { mine: false, hasChat: true }), ['done', 'when', 'delegate', 'reply', 'more']);
});

test('on review for me → Проверил; closed → Вернуть, Ответить and Ещё', () => {
  assert.deepEqual(ids({ status: 'review', roles: { controller: 'me', executors: ['tg:1'] } }, { mine: false, hasChat: false }).slice(0, 1), ['verify']);
  assert.deepEqual(ids({ status: 'done', ...mine }, { mine: true, hasChat: true }), ['reopen', 'reply', 'more']);
  assert.deepEqual(ids({ status: 'cancelled', trashed: true, ...mine }, { mine: true, hasChat: false }), ['reopen']);
});

test('«Ещё»: Принять only for a new task; Жду, Отложить, Отменить', () => {
  assert.deepEqual(moreActions({ status: 'inbox' }).map((action: any) => action.id), ['accept', 'wait', 'defer', 'cancel']);
  assert.deepEqual(moreActions({ status: 'todo' }).map((action: any) => action.id), ['wait', 'defer', 'cancel']);
});

test('«Удалить» — to the bin; not a task already there or given to me by somebody', () => {
  assert.deepEqual(binAction({ status: 'todo' }).map((action: any) => action.label), ['Удалить']);
  assert.deepEqual(binAction({ status: 'done' }).length, 1);
  assert.deepEqual([...binAction({ status: 'cancelled', trashed: true }), ...binAction({ status: 'todo', given: {} }), ...moreActions({ status: 'done' })], []);
  assert.deepEqual(changeFor('trash', { status: 'todo' }), { status: 'cancelled', trashed: true });
});

test('the actions stand under the row, above it near the bottom, and never leave the screen', () => {
  const view = { width: 1440, height: 900 };
  const size = { width: 360, height: 100 };
  const row = (top: number) => ({ left: 300, top, bottom: top + 50 });
  assert.deepEqual(placeBeside(row(200), size, view, { x: 500 }), { side: 'below', left: 476, top: 256 });
  assert.deepEqual(placeBeside(row(800), size, view, { x: 310 }), { side: 'above', left: 300, top: 694 });
  assert.equal(placeBeside(row(200), size, view, { x: 1430 }).left, 1072);
  assert.equal(placeBeside(row(400), size, view, { side: 'above' }).side, 'above', 'stays where it stood');
  assert.equal(placeBeside(row(400), { width: 360, height: 700 }, view, {}).top, 192, 'no room on either side');
});
