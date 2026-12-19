// Addresses, mail, phones and Telegram nicks in message text become links; dates, sums and order numbers stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { linkParts } from '../web/linkify.js';

const links = (text: string) => linkParts(text).filter((part: { href?: string }) => part.href).map((part: { text: string; href: string; kind: string }) => [part.kind, part.text, part.href]);

test('web addresses: with http, with www, bare domains; sentence punctuation stays outside', () => {
  assert.deepEqual(links('Смотри https://example.com/a?b=1, и www.site.pl.'), [['url', 'https://example.com/a?b=1', 'https://example.com/a?b=1'], ['url', 'www.site.pl', 'https://www.site.pl']]);
  assert.deepEqual(links('сайт naserwis.pl/oferta и 890.by!'), [['url', 'naserwis.pl/oferta', 'https://naserwis.pl/oferta'], ['url', '890.by', 'https://890.by']]);
  assert.deepEqual(links('(см. https://en.wikipedia.org/wiki/Foo_(bar))'), [['url', 'https://en.wikipedia.org/wiki/Foo_(bar)', 'https://en.wikipedia.org/wiki/Foo_(bar)']]);
  assert.deepEqual(links('файл отчет.pdf и версия 1.5'), [], 'not every dot is an address');
});

test('mail, Telegram nicks and phones', () => {
  assert.deepEqual(links('пишите на office@example.com.'), [['mail', 'office@example.com', 'mailto:office@example.com']]);
  assert.deepEqual(links('мой ник @ivan_petrov, бот @shop_bot'), [['nick', '@ivan_petrov', 'https://t.me/ivan_petrov'], ['nick', '@shop_bot', 'https://t.me/shop_bot']]);
  assert.deepEqual(links('Telegram @ivan_petrov.'), [['nick', '@ivan_petrov', 'https://t.me/ivan_petrov']], 'a dot ending the sentence');
  assert.deepEqual(links('ivan@mail.ru'), [['mail', 'ivan@mail.ru', 'mailto:ivan@mail.ru']], 'not a nick inside mail');
  assert.deepEqual(links('+48 500 111 222 или +375 (29) 123-45-67'), [['phone', '+48 500 111 222', 'tel:+48500111222'], ['phone', '+375 (29) 123-45-67', 'tel:+375291234567']]);
  assert.deepEqual(links('звоните 500 111 222 или 375291234567'), [['phone', '500 111 222', 'tel:500111222'], ['phone', '375291234567', 'tel:375291234567']]);
});

test('dates, sums, order and account numbers stay text', () => {
  assert.deepEqual(links('Акт 26495 от 30-11-2026, сумма 1 250,00 zł, заказ 123456789, 19.12.2026'), []);
  assert.deepEqual(links('счёт PL61 1090 1014 0000 0712 1981 2874'), [], 'an account number is too long for a phone');
});

test('the text is kept whole around the links', () => {
  const text = 'Привет! Сайт: site.pl, почта a@b.pl, тел. +48 500 111 222.';
  assert.equal(linkParts(text).map((part: { text: string }) => part.text).join(''), text);
});
