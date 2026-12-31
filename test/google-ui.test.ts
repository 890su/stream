// Verify the Google connection controls on the System screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { calendarToggles, googleBox, googleNotice } from '../web/googlebox.js';

test('contact write permission appears once under contacts and requests only the contacts flow', async () => {
  const mock = globalThis as unknown as { document?: unknown; location?: { href: string } };
  const requests: string[] = [];
  mock.document = { createElement: () => ({ append() {} }) };
  mock.location = { href: '' };
  try {
    const call = async (path: string) => {
      requests.push(path);
      return { configured: true, accounts: [], calendars: [], secrets: [], url: 'https://example.org/consent' };
    };
    const nodes: { textContent: string; onclick: () => Promise<void> }[] = await googleBox({ call });
    const section = nodes.findIndex((n) => n.textContent === 'Google Контакты');
    const buttons = nodes.filter((n) => n.textContent === 'Разрешить запись в Google Контакты');
    assert.equal(buttons.length, 1);
    assert.ok(section >= 0 && nodes.indexOf(buttons[0]!) > section);
    await buttons[0]!.onclick();
    assert.equal(requests.at(-1), '/api/google/contacts/connect?access=write');
    assert.equal(mock.location.href, 'https://example.org/consent');
  } finally {
    delete mock.document;
    delete mock.location;
  }
});

// Google on the System screen (docs/plans/2026-11-20-google-calendar-design.md, stage 1). Names are made up.
test('calendar switches: by account, the account\'s own calendar first, then by title; on = shown in «План»', () => {
  const toggles = calendarToggles([
    { id: 'family@group', title: 'Семья', account: 'anna@example.com', hidden: false },
    { id: 'anna@example.com', title: 'anna@example.com', account: 'anna@example.com', hidden: false },
    { id: 'holiday', title: 'Праздники', account: 'anna@example.com', hidden: true },
    { id: 'boris@example.com', title: 'boris@example.com', account: 'boris@example.com', hidden: false },
  ]);
  assert.deepEqual(toggles.map((item: any) => [item.id, item.on]), [['anna@example.com', true], ['holiday', false], ['family@group', true], ['boris@example.com', true]]);
});

test('the notice after Google sends the owner back', () => {
  assert.equal(googleNotice('?google=ok'), 'Google подключён: календари и Google Задачи появятся через минуту');
  assert.equal(googleNotice('?google=error'), 'Не удалось подключить Google — попробуйте ещё раз в «Настройках»');
  assert.equal(googleNotice('?google=expired'), 'Ссылка входа устарела — нажмите «Подключить Google» ещё раз');
  assert.match(googleNotice('?google=scope'), /разрешите доступ к календарю/);
  assert.equal(googleNotice('?mode=tasks'), null);
});

test('a key row: set — where from and its last four characters; not set — a field to enter it', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { keyFacts } = await import('../web/keysbox.js');
  assert.equal(keyFacts({ title: 'Telegram BY — токен бота', set: true, source: 'app', tail: 'oVrc' }).status, 'задан в «Настройках», …oVrc');
  assert.equal(keyFacts({ title: 'Google — Client ID', set: true, source: 'env', tail: '.com' }).status, 'задан в .env на сервере, ….com');
  assert.deepEqual([keyFacts({ title: 'x', set: false, source: null, tail: '' }).status, keyFacts({ set: false }).editable], ['не задан', true]);
  assert.equal(keyFacts({ set: true, source: 'env' }).removable, false, 'a .env key is changed by replacing, not removed here');
});
