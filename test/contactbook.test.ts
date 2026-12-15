// Tests the address book step: the company of a contact in the list and its search, the ways to reach a contact.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { contactList } from '../web/contactspanel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { contactWork, reachOptions } from '../web/contactacts.js';

// People, companies and numbers are made up.
const person = (id: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, phones: [], emails: [], addresses: [], roles: [], points: [], status: 'active', ...extra });
const copy = (organizations: { name?: string; title?: string }[], deleted = false) => ({ account: 'x@example.com', deleted, organizations });
const counterparties = [{ id: 'c1', title: 'РОМАШКА' }];
const people = [
  person('p1', 'Стас', { google: [copy([{ name: 'ВАСИЛЁК', title: 'директор' }])], points: ['tel:+375290000001'] }),
  person('p2', 'Стас', { roles: [{ counterparty: 'c1', title: 'бухгалтер' }], addresses: ['Минск, ул. Тестовая 7'] }),
  person('p3', '+375290000003', { phones: ['+375290000003'], points: ['tel:+375290000003'], google: [copy([{ name: 'ЛАНДЫШ' }])] }),
  person('p4', 'Олег', { google: [copy([{ name: 'СТАРАЯ' }], true)] }),
];
const ids = (query: string) => contactList(people, [], query, counterparties).map((item: any) => item.id).sort();

test('the work of a contact: companies of the Google copies and counterparties, deleted copies left out', () => {
  assert.equal(contactWork(people[0], counterparties), 'ВАСИЛЁК — директор');
  assert.equal(contactWork(people[1], counterparties), 'РОМАШКА — бухгалтер');
  assert.equal(contactWork(people[3], counterparties), '');
  const both = person('p5', 'Ян', { google: [copy([{ name: 'РОМАШКА', title: 'бухгалтер' }])], roles: [{ counterparty: 'c1', title: 'бухгалтер' }] });
  assert.equal(contactWork(both, counterparties), 'РОМАШКА — бухгалтер');
});

test('a company the name already carries is not repeated under it', () => {
  const named = person('p7', 'Олег Василек, Тестовая 7', { google: [copy([{ name: 'ВАСИЛЁК', title: 'директор' }])] });
  assert.equal(contactWork(named, counterparties), 'директор');
  assert.equal(contactWork(person('p8', 'Ян РОМАШКА', { google: [copy([{ name: 'РОМАШКА' }])] }), counterparties), '');
  assert.equal(contactWork(person('p9', 'Ян Романов', { google: [copy([{ name: 'РОМ' }])] }), counterparties), 'РОМ', 'only a whole word counts');
});

test('a row says the company; a contact named by its number takes the company for a name', () => {
  const rows = new Map(contactList(people, [], '', counterparties).map((item: any) => [item.id, item]));
  assert.equal((rows.get('p1') as any).work, 'ВАСИЛЁК — директор');
  assert.equal((rows.get('p3') as any).name, 'ЛАНДЫШ');
  assert.equal((rows.get('p3') as any).work, '');
});

test('search by company, job, address and several words; ё is found as е; digits only for a number', () => {
  assert.deepEqual(ids('василек'), ['p1']);
  assert.deepEqual(ids('бухгалтер'), ['p2']);
  assert.deepEqual(ids('стас ромаш'), ['p2']);
  assert.deepEqual(ids('тестовая 7'), ['p2']);
  assert.deepEqual(ids('ландыш'), ['p3']);
  assert.deepEqual(ids('29 000-00-01'), ['p1']);
  assert.deepEqual(ids('старая'), []);
  assert.deepEqual(ids('улица 001'), []);
});

test('ways to reach: every number with its channels, and the chats the contact already has', () => {
  const item = person('p6', 'Анна', { points: ['tel:+48500000002', 'tg:501', 'tel:80290000000'] });
  const conversations = [
    { key: 'tg:501', title: 'Анна', last: '2026-11-20T10:00:00Z' },
    { key: 'tel:+48500000002', title: 'Анна', last: '2026-11-21T10:00:00Z' },
    { key: 'tg:900', title: 'Другой', last: '2026-11-22T10:00:00Z' },
  ];
  const reach = reachOptions(item, conversations);
  assert.deepEqual(reach.numbers.map((entry: any) => entry.number), ['+48500000002', '80290000000']);
  assert.deepEqual(reach.numbers[0].chats.map((chat: any) => chat.account), ['sms', 'whatsapp_pl', 'viber']);
  assert.deepEqual(reach.numbers[0].chats[0], { key: 'sms|+48500000002', account: 'sms', chat_id: '+48500000002', title: 'Анна', group: false });
  assert.deepEqual(reach.numbers[1].chats.map((chat: any) => chat.account), ['sms']);
  assert.deepEqual(reach.conversations.map((chat: any) => chat.key), ['tel:+48500000002', 'tg:501']);
});

test('a number-only contact is named by the name its Telegram account carries, found by the number (owner, 2026-12-15)', async () => {
  // @ts-expect-error Buildless client module.
  const { telegramPeople } = await import('../web/contactlinks.js');
  // @ts-expect-error Buildless client module.
  const { contactName } = await import('../web/contactacts.js');
  const person = { id: 'p9', name: '+48500100200', status: 'active', createdAt: '2026-12-01T00:00:00Z', phones: ['+48500100200'], telegram: [], roles: [], points: ['tel:+48500100200'] };
  const [linked] = telegramPeople([person], [{ key: 'by|55', account: 'by', chat_id: '55', title: 'Борис Б.', phone: '+48500100200', group: false }]);
  assert.deepEqual(linked.telegramMatches, [{ key: 'tg:55', phone: '+48500100200', name: 'Борис Б.' }]);
  assert.equal(contactName(linked), 'Борис Б.');
  assert.equal(contactName({ ...linked, name: 'Борис Прохоров' }), 'Борис Прохоров', 'the owner\'s name stays');
});
