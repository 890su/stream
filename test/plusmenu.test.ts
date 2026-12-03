// «+» in every section: what its sheets offer and make (fictional data).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { PLUS_ITEMS } from '../web/plusmenu.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatChoices, contactDraft, typedNumber, numberAccounts } from '../web/plussheets.js';

const conversations = [
  { key: 'me', title: 'Я', last: '2026-12-02T12:00:00Z', views: [] },
  { key: 'tg:501', title: 'Анна Тестова', last: '2026-12-01T10:00:00Z', views: [] },
  { key: 'tel:+48600100211', title: '+48600100211', last: '2026-12-02T10:00:00Z', views: [] },
  { key: 'task:1', title: 'Склад', last: '2026-12-02T11:00:00Z', views: [] },
];
const people = [
  { id: 'p1', name: 'Борис Пример', status: 'active', points: ['tg:501'], createdAt: '1' },
  { id: 'p2', name: 'Пётр Пробный', status: 'active', points: ['tel:+48600100999'], createdAt: '2' },
];

test('«+» offers a task, a note, a project, a contact and a conversation', () => {
  assert.deepEqual(PLUS_ITEMS.map((item: any) => item.title), ['Задача', 'Заметка', 'Проект', 'Контакт', 'Чат']);
});

test('a contact needs a name; the phone may stay empty', () => {
  assert.deepEqual(contactDraft('  Ewa   Przykład ', ''), { op: 'create', name: 'Ewa Przykład' });
  assert.deepEqual(contactDraft('Ewa', ' +48 600 100 300 '), { op: 'create', name: 'Ewa', phones: ['+48 600 100 300'] });
  assert.equal(contactDraft('   ', '+48600100300'), null);
});

test('a typed number can be written to first; with a country code — in more channels than SMS', () => {
  assert.equal(typedNumber('00 48 600-100-300'), '+48600100300');
  assert.equal(typedNumber('600 100 300'), '600100300');
  assert.equal(typedNumber('Анна 600100300'), null);
  assert.equal(typedNumber('12345'), null);
  assert.deepEqual(numberAccounts('600100300'), ['sms']);
  assert.deepEqual(numberAccounts('+48600100300'), ['sms', 'whatsapp_pl', 'viber']);
});

test('«Чат»: existing conversations the latest first, never «Я» or a task’s own', () => {
  const choices = chatChoices('', { conversations, people });
  assert.deepEqual(choices.chats.map((item: any) => item.key), ['tel:+48600100211', 'tg:501']);
  assert.deepEqual(choices.people, []);
  assert.deepEqual(choices.fresh, []);
});

test('a search finds a conversation by the contact’s name, a contact without one, and a new number', () => {
  assert.deepEqual(chatChoices('борис', { conversations, people }).chats.map((item: any) => item.key), ['tg:501']);
  assert.deepEqual(chatChoices('пётр', { conversations, people }).people.map((item: any) => item.phone), ['+48600100999']);
  const typed = chatChoices('+48 600 100 999', { conversations, people });
  assert.deepEqual(typed.fresh.map((item: any) => item.key), ['sms|+48600100999', 'whatsapp_pl|+48600100999', 'viber|+48600100999']);
  assert.equal(typed.fresh[0].title, 'Пётр Пробный');
  assert.deepEqual(typed.people, [], 'the typed number itself is not repeated as a contact');
});
