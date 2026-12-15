// Checks the ways to reach a person as icon rows (owner, 2026-12-15): one row per number with Telegram that matched it,
// channels already used marked, Telegram of no number on its own row, a number nobody named yet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Buildless client module.
import { reachRows } from '../web/reachicons.js';

const view = (id: string, ts: string, data: Record<string, unknown>) => ({ id, deleted: false, event: { ts, author: 'other', kind: 'message', payload: { data } } });
const anna = {
  id: 'p1', name: 'Анна', status: 'active', createdAt: '2026-12-01T00:00:00Z', roles: [],
  points: ['tel:+48600100200', 'tg:42', 'tg:77'], telegram: ['42', '77'],
  telegramMatches: [{ key: 'tg:42', phone: '+48 600 100 200' }],
};
const conversations = [
  { key: 'tel:+48600100200', views: [view('m1', '2026-12-10T10:00:00Z', { whatsapp: { account: 'pl', phone: '48600100200', chat: 'Анна' } })] },
  { key: 'tg:42', views: [view('m2', '2026-12-11T10:00:00Z', { telegram: { account: 'by', chat_id: 42, chat_title: 'Анна' } })] },
  { key: 'tg:9', group: true, views: [view('m3', '2026-12-11T10:00:00Z', { telegram: { account: 'pl', chat_id: 9, chat_type: 'group' } })] },
];

test('a number is one row: call, SMS, WhatsApp, Viber and Telegram that matched it', () => {
  const { rows } = reachRows(anna, { conversations, people: [anna] });
  const row = rows[0];
  assert.equal(row.number, '+48600100200');
  assert.deepEqual(row.items.map((item: any) => item.kind === 'call' ? 'call' : item.kind === 'write' ? item.chat.account : item.kind),
    ['call', 'sms', 'whatsapp_pl', 'viber', 'by']);
  const used = row.items.filter((item: any) => item.used).map((item: any) => item.chat.account);
  assert.deepEqual(used, ['whatsapp_pl', 'by'], 'the chats already there are marked, whatever way the number is written');
  assert.equal(row.items.find((item: any) => item.chat?.account === 'whatsapp_pl').chat.key, 'whatsapp_pl|48600100200', 'the used chat is written to as it is');
});

test('Telegram of no number gets a row of its own; a group is never a channel of a person', () => {
  const { rows } = reachRows(anna, { conversations, people: [anna] });
  assert.equal(rows.length, 2);
  assert.equal(rows[1].title, 'Telegram');
  assert.deepEqual(rows[1].items, [{ kind: 'telegram', id: '77' }], 'an id with no chat yet');
  assert.ok(!rows.flatMap((row: any) => row.items).some((item: any) => item.chat?.chat_id === 9));
});

test('a number nobody named yet owns its own points', () => {
  const stranger = { name: '+375291112233', points: ['tel:+375291112233'], roles: [], virtual: true };
  const chat = { key: 'tel:+375291112233', views: [view('m9', '2026-12-12T10:00:00Z', { whatsapp: { account: 'pl', phone: '+375291112233', chat: '+375291112233' } })] };
  const { rows } = reachRows(stranger, { conversations: [...conversations, chat], people: [anna] });
  assert.equal(rows.length, 1, 'nobody else\'s chats: only its own number');
  assert.deepEqual(rows[0].items.filter((item: any) => item.used).map((item: any) => item.chat.account), ['whatsapp_pl']);
  assert.equal(rows[0].items.length, 4, 'call, SMS, WhatsApp, Viber');
});

test('a number without a country code is only a call and SMS', () => {
  const local = { id: 'p3', name: 'Местный', status: 'active', createdAt: '2026-12-01T00:00:00Z', roles: [], points: ['tel:600100200'] };
  const { rows } = reachRows(local, { conversations: [], people: [local] });
  assert.deepEqual(rows[0].items.map((item: any) => item.kind === 'call' ? 'call' : item.chat.account), ['call', 'sms']);
});

test('a Telegram account found by the number stands in its row; a number without WhatsApp has it pale', () => {
  const boris = { id: 'p4', name: 'Борис', status: 'active', createdAt: '2026-12-01T00:00:00Z', roles: [], points: ['tel:+48500100200', 'tg:55'],
    telegramMatches: [{ key: 'tg:55', phone: '+48500100200', name: 'Борис Б.' }] };
  const known = [{ key: 'pl|55', account: 'pl', chat_id: '55', title: 'Борис Б.', phone: '+48500100200', group: false, found: true }];
  const { rows } = reachRows(boris, { conversations: [], people: [boris], known, lookups: { without_whatsapp: ['+48500100200'] } });
  assert.equal(rows.length, 1, 'no Telegram row of its own');
  const items = rows[0].items;
  const tg = items.find((item: any) => item.chat?.account === 'pl');
  assert.equal(tg.used, false, 'no chat yet: not marked');
  assert.equal(items.find((item: any) => item.chat?.account === 'whatsapp_pl').absent, true);
});
