import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { channelInfo, lookOf, CHANNELS, channelBadge, conversationChannelInfos, accountInfo } from '../web/channels.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { tileFacts } from '../web/convlist.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversations } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { project } from '../web/projection.js';

// The channel of a message and how it looks in the list (owner, 2026-12-02). Names and texts are made up.
const telegram = (account: string) => ({ kind: 'text', payload: { data: { telegram: { account } } } });

test('a message belongs to one channel: Telegram and WhatsApp by account, Viber, a phone (calls and SMS together), notes', () => {
  assert.deepEqual(channelInfo(telegram('pl')), { key: 'telegram_pl', glyph: 'telegram' });
  assert.deepEqual(channelInfo({ kind: 'text', payload: { data: { whatsapp: { account: 'pl' } } } }), { key: 'whatsapp_pl', glyph: 'whatsapp' });
  assert.deepEqual(channelInfo({ kind: 'text', payload: { data: { viber: {} } } }), { key: 'viber', glyph: 'viber' });
  assert.deepEqual(channelInfo({ kind: 'text', payload: { data: { outbound: { connector: 'telegram_by' } } } }), { key: 'telegram_by', glyph: 'telegram' });
  assert.equal(channelInfo({ kind: 'sms', payload: {} }).key, 'phone');
  assert.equal(channelInfo({ kind: 'call', payload: {} }).key, channelInfo({ kind: 'sms', payload: {} }).key, 'a number is one colour for calls and SMS');
  assert.deepEqual(channelInfo({ kind: 'text', payload: {} }), { key: 'me', glyph: 'note' });
});

test('the account index and optional configured caption are separate for every channel', () => {
  const plain = (key: string, glyph = 'telegram') => lookOf({ key, glyph }, {});
  assert.deepEqual([plain('telegram_by').index, plain('telegram_pl').index, plain('whatsapp_pl').index], ['BY', 'PL', 'PL']);
  assert.deepEqual([plain('telegram_by').label, plain('telegram_pl').label, plain('whatsapp_pl').label], ['', '', '']);
  assert.deepEqual([plain('viber', 'viber').label, plain('phone', 'sms').label, plain('me', 'note').label], ['', '', '']);
  assert.equal(plain('telegram_by').color, plain('telegram_pl').color, 'one brand colour for both accounts');
  const own = lookOf({ key: 'telegram_by', glyph: 'telegram' }, { telegram_by: { label: '', color: '#112233', icon: 'data:image/png;base64,AA==' } });
  assert.deepEqual([own.index, own.label, own.color, own.image], ['BY', '', '#112233', 'data:image/png;base64,AA==']);
  assert.equal(lookOf({ key: 'telegram_xx', glyph: 'telegram' }, {}).index, 'XX', 'a new account shows its code');
  assert.deepEqual([lookOf(accountInfo('telegram_user_by'), { telegram_by: { label: 'Work' } }).label, lookOf(accountInfo('telegram_by')).index], ['Work', 'BY']);
  assert.ok(CHANNELS.every((item: any) => /^#[0-9a-f]{6}$/.test(item.color)));
});

test('the rendered badge puts the account index inside the icon and the configured caption to its right', () => {
  const old = globalThis.document;
  class Node {
    className = ''; textContent = ''; children: Node[] = [];
    style = { setProperty: () => {} };
    setAttribute(name: string, value: string) { if (name === 'class') this.className = value; }
    append(...nodes: Node[]) { this.children.push(...nodes); }
  }
  const make = () => new Node();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: make, createElementNS: make } });
  try {
    const badge = channelBadge(accountInfo('by'), { telegram_by: { label: 'Работа' } }, 18);
    assert.deepEqual(badge.children.map((node: Node) => node.className), ['chan-glyph', 'chan-label']);
    assert.equal(badge.children[0].children[1].className, 'chan-index');
    assert.equal(badge.children[0].children[1].textContent, 'BY');
    assert.equal(badge.children[1].textContent, 'Работа');
    assert.equal(channelBadge(accountInfo('pl'), {}).children.length, 1);
    assert.equal(channelBadge(accountInfo('viber'), { viber: { label: 'Дом' } }).children[1].textContent, 'Дом');
  } finally { Object.defineProperty(globalThis, 'document', { configurable: true, value: old }); }
});

test('combined chat uses real channel accounts, not display names or the collapsed family', () => {
  const views = [telegram('by'), telegram('pl'), telegram('by'), { kind: 'text', payload: { data: { whatsapp: { account: 'pl' } } } }, { kind: 'sms', payload: {} }].map(event => ({ event }));
  assert.deepEqual(conversationChannelInfos({ views }).map((info: { key: string }) => info.key), ['telegram_by', 'telegram_pl', 'whatsapp_pl', 'phone']);
});

test('a tile: the unread count and the hourglass wait are facts of their own; no «ждёт» in the reason line', () => {
  const now = new Date('2026-11-18T12:00:00');
  const events = [
    { id: 'c1', schema_version: 1, source: 'telegram', author: 'contact:tg:by:1', ts: '2026-11-18T09:00:00', kind: 'text', payload: { text: 'a', data: { telegram: { account: 'by', chat_id: '1', chat_type: 'private', chat_title: 'Анна', from_name: 'Анна' } } } },
    { id: 'c2', schema_version: 1, source: 'telegram', author: 'contact:tg:by:1', ts: '2026-11-18T09:05:00', kind: 'text', payload: { text: 'b', data: { telegram: { account: 'by', chat_id: '1', chat_type: 'private', chat_title: 'Анна', from_name: 'Анна' } } } },
  ];
  const [item] = conversations(project(events).map((view: any) => ({ ...view, taskIds: [] })), [], { now, config: { queue: { since: '2026-11-10T00:00:00' } } });
  const facts = tileFacts(item, { now });
  assert.deepEqual([facts.count, facts.wait, facts.reason, facts.channelInfo.key], [2, '3 ч', '', 'telegram_by']);
});
