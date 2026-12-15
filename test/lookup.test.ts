// Checks the background number checks (owner, 2026-12-15): numbers once each, recent chats first, a day's budget spread
// evenly, a pause on «too many requests», a bad number put aside, found Telegram given to the client as a chat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { temporaryStore } from './helpers.ts';
import { LiveFeed } from '../src/server/live.ts';
import { directoryPhones, nextPhone, due, floodSeconds, lookupFacts, PhoneLookup, foundChats, withoutWhatsapp, PER_DAY } from '../src/contacts/lookup.ts';

const DAY = 86_400_000;
const now = Date.parse('2026-12-15T12:00:00Z');

test('numbers once each, those of recent chats first; a deleted person and a short number are not asked', () => {
  const people = [
    { status: 'active', phones: ['+48600100200', '+375291112233'] },
    { status: 'active', phones: ['+375291112233', '112'] },
    { status: 'deleted', phones: ['+48500000000'] },
  ];
  assert.deepEqual(directoryPhones(people, ['+375291112233', '+49000000000']), ['+375291112233', '+48600100200']);
});

test('a number is asked again only after 90 days; an account asks evenly within its budget', () => {
  const phones = ['+48600100200', '+375291112233'];
  assert.equal(nextPhone(phones, new Map([['+48600100200', new Date(now - DAY).toISOString()]]), now), '+375291112233');
  assert.equal(nextPhone(phones, new Map(phones.map((p) => [p, new Date(now - DAY).toISOString()])), now), null);
  assert.equal(nextPhone(phones, new Map(phones.map((p) => [p, new Date(now - 91 * DAY).toISOString()])), now), '+48600100200');
  assert.equal(due(null, 0, 20, now), true);
  assert.equal(due(new Date(now - 60 * 60_000).toISOString(), 3, 20, now), false, '72 minutes between two questions');
  assert.equal(due(new Date(now - 80 * 60_000).toISOString(), 3, 20, now), true);
  assert.equal(due(null, 20, 20, now), false, 'the day is spent');
});

test('«too many requests» waits at least a day; another error is not a limit', () => {
  assert.equal(floodSeconds(new Error('Too Many Requests: retry after 300')), 86_400);
  assert.equal(floodSeconds(new Error('FLOOD_WAIT_200000')), 200_000);
  assert.equal(floodSeconds({ code: 429, message: 'x' }), 86_400);
  assert.equal(floodSeconds(new Error('PHONE_NUMBER_INVALID')), 0);
});

test('one question per account when due; a pause stops only that account; a bad number is put aside', async () => {
  const { store, cleanup } = temporaryStore();
  try {
    store.appendEvent({ id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: '2026-12-01T10:00:00Z', kind: 'contact_change',
      payload: { ref: { type: 'person', id: randomUUID() }, data: { contact: { op: 'create', name: 'Анна Пример', phones: ['+48600100200', '+375291112233'] } } } });
    let on = false;
    const asked: string[] = [];
    let flood = false;
    const askers = () => [
      { channel: 'telegram', asker: { account: 'by', ask: async (phone: string) => { asked.push('by ' + phone); if (flood) throw new Error('Too Many Requests: retry after 10'); return phone === '+48600100200' ? { found: true, user_id: '42', name: 'Анна' } : { found: false }; } } },
      { channel: 'whatsapp', asker: { account: 'pl', ask: async (phone: string) => { asked.push('wa ' + phone); if (phone === '+48600100200') throw new Error('bad'); return { found: false }; } } },
    ];
    const lookup = new PhoneLookup({ store, live: new LiveFeed(), isOn: () => on, askers });
    assert.equal(await lookup.tick(now), 0, 'off until switched on');
    on = true;
    assert.equal(await lookup.tick(now), 1, 'the WhatsApp error puts the number aside, it is not counted as asked');
    assert.deepEqual(asked, ['by +48600100200', 'wa +48600100200']);
    assert.equal(await lookup.tick(now + 60_000), 0, 'not due yet');
    assert.equal(await lookup.tick(now + DAY / PER_DAY.whatsapp!), 1, 'WhatsApp asks the next number');
    flood = true;
    await lookup.tick(now + DAY / PER_DAY.telegram!);
    asked.length = 0;
    await lookup.tick(now + DAY / PER_DAY.telegram! * 2);
    assert.ok(!asked.some((line) => line.startsWith('by')), 'Telegram BY waits a day');
    const rows = store.lookups.all();
    assert.deepEqual(foundChats(rows), [{ key: 'by|42', account: 'by', chat_id: '42', title: 'Анна', phone: '+48600100200', group: false, found: true }]);
    assert.deepEqual(withoutWhatsapp(rows).sort(), ['+375291112233', '+48600100200']);
    assert.deepEqual(lookupFacts(['+48600100200', '+375291112233'], rows, now + DAY), { total: 2, checked: 2, telegram: 1, without_whatsapp: 2 });
    assert.equal(store.status.get('phone_lookup')?.state, 'ok');
  } finally { cleanup(); }
});
