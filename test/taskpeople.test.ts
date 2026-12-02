// The line of interlocutors of a conversation with one task, and the swipe that spreads it (fictional data).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskPeople } from '../web/taskpeople.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { swipeTurn } from '../web/peoplespread.js';

const tg = (id: string, chat: number, name: string, ts: string, account = 'by') => ({ id, deleted: false,
  event: { author: `contact:tg:${account}:${chat}`, ts, kind: 'text', payload: { text: 'привет', data: { telegram: { account, chat_id: chat, chat_type: 'private', chat_title: name } } } } });
const talk = (chat: number, title: string, views: ReturnType<typeof tg>[]) => ({ key: `tg:${chat}`, title, group: false, views, reply: null });

const anna = talk(501, 'Анна Тестова', [tg('a1', 501, 'Анна Тестова', '2026-12-02T09:00:00Z')]);
const piotr = talk(502, 'Пётр Пробный', [tg('p1', 502, 'Пётр Пробный', '2026-12-02T10:00:00Z', 'pl'), tg('p2', 502, 'Пётр Пробный', '2026-12-02T10:05:00Z')]);
const olga = talk(503, 'Ольга Пример', [tg('o1', 503, 'Ольга Пример', '2026-12-02T11:00:00Z')]);
const stranger = talk(504, 'Кто-то', [tg('s1', 504, 'Кто-то', '2026-12-02T12:00:00Z')]);
const all = [anna, piotr, olga, stranger];

test('one tile for everybody else of the task: its messages and its roles, their chat in the task first', () => {
  const task = { id: 't', messages: ['a1', 'p1'], roles: { author: 'tg:501', members: ['me', 'tg:503', 'name:Без чата'] } };
  const others = taskPeople(task, anna, all);
  assert.deepEqual(others.map((item: any) => [item.key, item.chat.key]), [['tg:503', 'by|503'], ['tg:502', 'pl|502']],
    'the latest first; Пётр by the chat he wrote about the task, not his latest');
});

test('nobody else without a task, and the open conversation itself never repeats', () => {
  assert.deepEqual(taskPeople(null, anna, all), []);
  assert.deepEqual(taskPeople({ id: 't', messages: ['a1'], roles: { members: ['tg:501'] } }, anna, all), []);
});

test('a swipe up spreads, a swipe down from the top folds; sideways and short moves change nothing', () => {
  assert.equal(swipeTurn(4, -60, false, true), true);
  assert.equal(swipeTurn(4, 60, true, true), false);
  assert.equal(swipeTurn(4, 60, true, false), true, 'the spread list is scrolled: the swipe scrolls it');
  assert.equal(swipeTurn(80, -40, false, true), false, 'a sideways scroll of the line');
  assert.equal(swipeTurn(0, -10, false, true), false);
  assert.equal(swipeTurn(0, 60, false, true), false);
});
