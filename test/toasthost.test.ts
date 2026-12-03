import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { topWindow } from '../web/toasthost.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { sendPassword } from '../web/keysbox.js';
import { passwordError } from '../src/telegram/user/send.ts';

// Answers the owner must see: the toast over open windows, the cloud password's outcome (2026-12-03). Made-up data.
const window_ = (...inside: string[]) => ({ contains: (node: string) => inside.includes(node) });

test('the toast stands in the window on top: the one with the focus, else the last; the page when none is open', () => {
  const below = window_('a');
  const above = window_('b');
  assert.equal(topWindow([above, below], 'b'), above, 'the focus says which is on top, whatever the page order');
  assert.equal(topWindow([below, above], null), above);
  assert.equal(topWindow([], 'a'), null);
});

type Call = (path: string, init?: { method?: string; body?: string }) => Promise<unknown>;
const asked = (password: boolean) => ({ sources: [{ source: 'telegram_user_by', info: { password } }] });

test('the password says what happens: checking, accepted until Telegram stops asking, or why not', async () => {
  const said: [string, boolean][] = [];
  const say = (text: string, failed = false) => { said.push([text, failed]); };
  const answers = [asked(true), asked(false)];
  const paths: string[] = [];
  const call: Call = async (path, init) => { paths.push(path); if (init?.method === 'POST') { assert.equal(JSON.parse(init.body!).password, 'секрет'); return { ok: true }; } return answers.shift(); };
  assert.equal(await sendPassword('by', 'секрет', { call, say, wait: async () => {} }), true);
  assert.deepEqual(said, [['Проверяю пароль…', false], ['Пароль принят — вхожу в Telegram…', false]]);
  assert.deepEqual(paths, ['/api/telegram-user/by/password', '/api/system', '/api/system']);

  said.length = 0;
  const refuse: Call = async () => { throw new Error('Пароль не принят'); };
  assert.equal(await sendPassword('by', 'x', { call: refuse, say, wait: async () => {} }), false);
  assert.deepEqual(said.at(-1), ['Пароль не принят', true]);
});

test('Telegram\'s refusals in words', () => {
  assert.equal(passwordError('PASSWORD_HASH_INVALID'), 'Пароль не принят — проверьте раскладку и регистр букв');
  assert.equal(passwordError('Too Many Requests: retry after 280'), 'Слишком много попыток: Telegram просит подождать 5 мин');
  assert.equal(passwordError('FLOOD_WAIT_30'), 'Слишком много попыток: Telegram просит подождать 1 мин');
  assert.equal(passwordError('SOMETHING'), 'Telegram: SOMETHING');
});
