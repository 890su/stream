// «Уведомления» of the project app (web/notices.js, design 2026-12-25): what others did in the person's tasks, the newest first; what
// the person did is not news. Names are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { noticeItems, unseenCount, NOTICES_VIEW } from '../web/notices.js';

const owner = 'contact:user:u1';
const task = { id: 'g1', title: 'Камера на складе', status: 'review', history: [
  { ts: '2026-12-25T08:00:00Z', author: owner, change: { op: 'create' } },
  { ts: '2026-12-25T09:00:00Z', author: owner, change: { op: 'update', due: '2026-12-27' } },
  { ts: '2026-12-25T10:00:00Z', author: 'me', change: { op: 'update', status: 'review' } },
  { ts: '2026-12-25T12:00:00Z', author: owner, change: { op: 'update', status: 'doing' } },
] };
const comment = (id: string, author: string, ts: string, text: string) => ({ id, author, ts, payload: { text, data: { comment: { task: 'g1', shared: true } } } });
const comments = [comment('c1', owner, '2026-12-25T11:00:00Z', 'Возьми ещё один блок питания'), comment('c2', 'me', '2026-12-25T11:30:00Z', 'Хорошо')];
const nameOf = (author: string) => (author === owner ? 'Сергей' : 'Кто-то');

test('what others did, the newest first, nothing of mine', () => {
  const items = noticeItems([task], comments, { nameOf });
  assert.deepEqual(items.map((item: any) => [item.ts.slice(11, 16), item.title, item.task]), [
    ['12:00', 'Сергей: снова в работе', 'g1'],
    ['11:00', 'Сергей пишет', 'g1'],
    ['09:00', 'Сергей: новый срок', 'g1'],
    ['08:00', 'Сергей: новая задача', 'g1'],
  ]);
  assert.equal(items[1].body, 'Камера на складе — «Возьми ещё один блок питания»');
  assert.equal(items[0].body, 'Камера на складе');
});

test('what is not seen yet: newer than the mark', () => {
  const items = noticeItems([task], comments, { nameOf });
  assert.equal(unseenCount(items, null), 4);
  assert.equal(unseenCount(items, '2026-12-25T10:30:00Z'), 2);
  assert.equal(unseenCount(items, '2026-12-25T12:00:00Z'), 0);
  assert.equal(NOTICES_VIEW, 'when:notices');
});

test('a long comment is cut, a closed task says so', () => {
  const closed = { id: 'g2', title: 'Роутер', history: [{ ts: '2026-12-25T08:00:00Z', author: owner, change: { op: 'update', status: 'done' } }] };
  const long = comment('c3', owner, '2026-12-25T09:00:00Z', 'а'.repeat(300));
  (long.payload.data.comment as Record<string, unknown>).task = 'g2';
  const items = noticeItems([closed], [long], { nameOf });
  assert.equal(items[1].title, 'Сергей: задача закрыта');
  assert.ok(items[0].body.length < 140);
});
