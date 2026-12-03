// Tests display-only organization membership, newest-message ordering and directory search on fictional contacts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { organizationList } from '../web/organizations.js';

const person = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, points: [`tg:${id}`], roles: [], status: 'active', ...extra });
const chat = (id: string, day: number) => ({ key: `tg:${id}`, title: id, last: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`, group: false });
const orgs = [{ id: 'a', title: 'Альфа', kind: 'org' }, { id: 'b', title: 'Бета', kind: 'org' }, { id: 'empty', title: 'Нет чатов', kind: 'org' }];

test('organizations and their contacts follow the latest conversation, never input order', () => {
  const people = [person('1', { roles: [{ counterparty: 'a' }] }), person('2', { roles: [{ counterparty: 'b' }] }), person('3', { roles: [{ counterparty: 'a' }] })];
  const before = JSON.stringify(people);
  const list = organizationList(people, [chat('1', 1), chat('2', 2), chat('3', 3)], orgs);
  assert.deepEqual(list.map((item: any) => item.id), ['a', 'b', 'empty']);
  assert.deepEqual(list[0].contacts.map((item: any) => item.id), ['3', '1']);
  assert.equal(list[0].last, chat('3', 3).last);
  assert.equal(JSON.stringify(people), before, 'display grouping does not merge or edit directory records');
});

test('Google companies match a unique canonical name; duplicate memberships count a person once', () => {
  const people = [person('1', { roles: [{ counterparty: 'a' }], google: [{ organizations: [{ name: ' АЛЬФА ' }, { name: 'Альфа' }, { name: 'Ёлка' }] }] }),
    person('2', { google: [{ organizations: [{ name: 'елка' }] }] })];
  const list = organizationList(people, [chat('1', 1), chat('2', 3)], orgs);
  assert.equal(list.find((item: any) => item.id === 'a').contacts.length, 1);
  assert.deepEqual(list.find((item: any) => item.id === 'google:елка').contacts.map((item: any) => item.id), ['2', '1']);
});

test('deleted contacts/copies and non-organizations are excluded; unassigned correspondents stay available', () => {
  const people = [person('1', { google: [{ deleted: true, organizations: [{ name: 'Удалённая' }] }] }),
    person('2', { status: 'deleted', roles: [{ counterparty: 'a' }] }), person('3', { roles: [{ counterparty: 'address' }] })];
  const list = organizationList(people, [chat('1', 1), chat('9', 3)], [{ id: 'address', title: 'Адрес', kind: 'address' }]);
  assert.deepEqual(list.map((item: any) => item.id), ['unassigned']);
  assert.deepEqual(list[0].contacts.map((item: any) => item.id ?? item.key), ['tg:9', '1', '3']);
});

test('search finds a company or matching contacts; empty search does not create memberships', () => {
  const people = [person('1', { name: 'Лев Тестов', roles: [{ counterparty: 'a' }, { counterparty: 'b' }] })];
  assert.deepEqual(organizationList(people, [], orgs, 'альфа').map((item: any) => item.id), ['a']);
  assert.deepEqual(organizationList(people, [], orgs, 'лев').map((item: any) => item.id), ['a', 'b']);
  assert.deepEqual(organizationList(people, [], orgs, 'несуществующее'), []);
  assert.equal((people[0]!.roles as any[]).length, 2);
});

test('same-named canonical organizations remain distinct instead of silently merging records', () => {
  const list = organizationList([person('1', { google: [{ organizations: [{ name: 'Альфа' }] }] })], [], [...orgs, { id: 'a2', title: 'Альфа', kind: 'org' }]);
  assert.equal(list.filter((item: any) => item.title === 'Альфа').length, 3);
});
