// One-time codes from SMS (src/phonecodes.ts, owner 2026-12-31): the code found in the text, kept in memory 15 minutes, never
// in the journal. Texts and senders are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeOf, CodeBox, TTL_MS } from '../src/phonecodes.ts';
import { createApp } from '../src/server/http.ts';
import { temporaryStore } from './helpers.ts';

test('the code of an SMS: after a word of a code, never an amount, a date, a time or an account', () => {
  assert.equal(codeOf('Profil Zaufany: kod autoryzacyjny nr 3 do operacji: 48291375'), '48291375');
  assert.equal(codeOf('Kod BLIK 482 913 ważny 2 min'), '482 913');
  assert.equal(codeOf('Twój kod weryfikacyjny: 5531. Nie podawaj go nikomu.'), '5531');
  assert.equal(codeOf('Ваш код подтверждения 774-120'), '774-120');
  assert.equal(codeOf('123456 is your verification code'), '123456');
  assert.equal(codeOf('Przelew 1500 zł na rachunek 12 1020 0000 0000 1234 5678 9012. Kod SMS: 908172'), '908172');
  assert.equal(codeOf('Hasło do operacji z 31.12.2026 o 14:05: 61620'), '61620');
  for (const plain of ['Paczka czeka w paczkomacie WAW123 do 02.01', 'Saldo 2500,00 PLN', 'Kod pocztowy 00-950', 'Spotkanie o 14:00', 'Twój kod: abc'])
    assert.equal(codeOf(plain), null, plain);
});

test('a code lives 15 minutes, a resend changes nothing, the newest first', () => {
  let now = Date.parse('2026-12-31T12:00:00Z');
  const box = new CodeBox(() => now);
  assert.equal(box.add({ from: 'mBank', text: 'Saldo 100 PLN', at: now }), null, 'no code — nothing');
  assert.equal(box.add({ from: 'mBank', text: 'Kod: 1234', at: now - TTL_MS }), null, 'too old already');
  box.add({ from: 'ProfilZaufany', text: 'Kod autoryzacyjny: 48291375', at: now - 60_000 });
  box.add({ from: 'mBank', text: 'Kod BLIK 482913', at: now });
  box.add({ from: 'mBank', text: 'Kod BLIK 482913', at: now });
  assert.deepEqual(box.list().map((item) => [item.from, item.code]), [['mBank', '482913'], ['ProfilZaufany', '48291375']]);
  now += TTL_MS - 30_000;
  assert.deepEqual(box.list().map((item) => item.from), ['mBank'], 'the older one is gone');
});

test('the phone posts a code, the owner reads it; it never reaches the journal', async () => {
  const storage = temporaryStore();
  const owner = 'o'.repeat(32);
  const phone = 'p'.repeat(32);
  const server = createApp({ store: storage.store, ownerToken: owner, phoneToken: phone }).listen(0);
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const before = storage.store.listEvents({ limit: 1000 }).events.length;
    const post = (token: string, body: unknown) => fetch(`${base}/api/phone/code`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const sent = await post(phone, { from: 'ProfilZaufany', text: 'Kod autoryzacyjny: 48291375', received_at: Date.now() });
    assert.equal(sent.status, 200);
    assert.equal((await post(phone, { from: 'X', text: 'Saldo 2500 PLN', received_at: Date.now() })).status, 200, 'no code: accepted and dropped');
    assert.equal((await post(phone, { from: 'X', text: 1 })).status, 400);
    const codes = await (await fetch(`${base}/api/codes`, { headers: { Authorization: `Bearer ${owner}` } })).json() as { codes: { from: string; code: string }[] };
    assert.deepEqual(codes.codes.map((item) => [item.from, item.code]), [['ProfilZaufany', '48291375']]);
    assert.equal((await fetch(`${base}/api/codes`, { headers: { Authorization: `Bearer ${phone}` } })).status, 401, 'the phone token reads nothing');
    assert.equal(storage.store.listEvents({ limit: 1000 }).events.length, before, 'nothing in the journal');
  } finally { server.close(); storage.cleanup(); }
});

// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { codeRows, copyText } from '../web/smscodes.js';

test('Stream shows the alive codes, newest first, and copies the digits only', () => {
  const now = Date.parse('2026-12-31T12:10:00Z');
  const codes = [{ id: 'a', from: 'ProfilZaufany', code: '48291375', text: 't', at: '2026-12-31T12:00:00.000Z' },
    { id: 'b', from: 'mBank', code: '482 913', text: 't', at: '2026-12-31T12:09:40.000Z' }, { id: 'c', from: 'Old', code: '1111', text: 't', at: '2026-12-31T11:50:00.000Z' }];
  assert.deepEqual(codeRows(codes, now).map((row: { id: string; ago: string }) => [row.id, row.ago]), [['b', 'сейчас'], ['a', '10 мин']]);
  assert.deepEqual(codeRows(codes, now, new Set(['b'])).map((row: { id: string }) => row.id), ['a'], '× hides it');
  assert.equal(copyText('482 913'), '482913');
  assert.equal(copyText('774-120'), '774120');
});
