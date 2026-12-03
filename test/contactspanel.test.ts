// Tests contact activity ordering and search in the left drawer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { contactList } from '../web/contactspanel.js';

// The address book of the left panel (design 2026-11-21). People, numbers and chats are made up.
const person = (id: string, name: string, points: string[], status = 'active') => ({ id, name, points, status });
const people = [
  person('p1', 'Яна', ['tel:+48500000001']),
  person('p2', 'Анна', ['tg:501', 'tel:+48500000002']),
  person('p3', 'Борис', ['tg:502'], 'deleted'),
];
const conversations = [
  { key: 'tg:501', title: 'Анна', last: '2026-11-20T10:00:00Z' },
  { key: 'tel:+48500000002', title: '+48500000002', last: '2026-11-21T09:00:00Z' },
  { key: 'tg:777', title: 'Кто-то', last: '2026-11-21T11:00:00Z' },
];

test('newest message across all points first, deleted left out, people without messages last', () => {
  const list = contactList(people, conversations.filter((item) => item.key !== 'tg:777'));
  assert.deepEqual(list.map((item: any) => item.name), ['Анна', 'Яна']);
  assert.equal(list[0].key, 'tel:+48500000002');
  assert.equal(list[0].last, '2026-11-21T09:00:00Z');
  assert.equal(list[0].phone, '+48500000002');
  assert.equal(list[1].key, null, 'no conversation yet');
  const newer = { key: 'tel:+48500000001', title: 'Яна', last: '2026-11-22T10:00:00Z' };
  assert.deepEqual(contactList(people, [...conversations, newer]).map((item: { name: string }) => item.name), ['Яна', 'Кто-то', 'Анна']);
});

test('search by a part of the name or by digits', () => {
  const names = (query: string) => contactList(people, conversations, query).map((item: any) => item.name);
  assert.deepEqual(names('ан'), ['Анна']);
  assert.deepEqual(names('0001'), ['Яна']);
  assert.deepEqual(names('+48 500'), ['Анна', 'Яна']);
  assert.deepEqual(names('зzz'), []);
});

test('whoever I correspond with is listed without an address book record too, by freshness; groups, notes and tasks are not', () => {
  const more = [...conversations,
    { key: 'tel:+48500000009', title: '+48500000009', last: '2026-11-23T10:00:00Z' },
    { key: 'viber:Глеб', title: 'Глеб', last: '2026-11-19T10:00:00Z' },
    { key: 'tg:-100', title: 'Дом', group: true, last: '2026-11-24T10:00:00Z' },
    { key: 'tg:888', title: 'Кружок', group: true, last: '2026-11-24T10:00:00Z' },
    { key: 'me', title: 'Заметки', last: '2026-11-24T10:00:00Z' },
    { key: 'task:t1', title: 'Задача', last: '2026-11-24T10:00:00Z' },
    { key: 'split:m1', title: 'Отдельно', last: '2026-11-24T10:00:00Z' },
  ];
  const list = contactList(people, more);
  assert.deepEqual(list.map((item: any) => item.name), ['+48500000009', 'Кто-то', 'Анна', 'Глеб', 'Яна']);
  assert.deepEqual(list[0], { id: null, name: '+48500000009', work: '', phone: '+48500000009', key: 'tel:+48500000009', last: '2026-11-23T10:00:00Z' });
  assert.deepEqual(contactList(people, more, 'кто').map((item: any) => item.key), ['tg:777']);
  assert.deepEqual(contactList(people, more, '0009').map((item: any) => item.key), ['tel:+48500000009']);
  assert.deepEqual(contactList([], more, 'глеб').map((item: any) => item.key), ['viber:Глеб']);
});
