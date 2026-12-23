// Dates in plain words (web/textdates.js, owner 2026-12-24). «Now» is Thursday 24.12.2026, 12:00. Fictional names only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { readDates, titleWithout, foundChange, foundWords } from '../web/textdates.js';

const now = new Date(2026, 11, 24, 12, 0);
const local = (iso: string) => { const at = new Date(iso); return `${at.getMonth() + 1}/${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`; };
const say = (item: any): string => item.kind === 'start' ? `start ${item.date}${item.time ? ` ${item.time}` : ''}${item.estimate ? ` ~${item.estimate}` : ''}`
  : item.kind === 'due' ? `due ${item.due.includes('T') ? local(item.due) : item.due}`
    : item.kind === 'remind' ? `remind ${item.at ? local(item.at) : `-${item.before_min}`}`
      : item.kind === 'repeat' ? `repeat ${item.repeat.every}${item.repeat.n}${item.repeat.days ? `[${item.repeat.days}]` : ''} ${item.date}${item.time ? ` ${item.time}` : ''}` : `estimate ${item.min}`;

const rows: [string, string[], string?][] = [
  ['Позвонить Анне завтра в 15:00', ['start 2026-12-25 15:00'], 'Позвонить Анне'],
  ['Завтра позвонить Анне', ['start 2026-12-25'], 'Позвонить Анне'],
  ['в пятницу к 16 выезд', ['start 2026-12-25 16:00'], 'выезд'],
  ['Встреча 28.12 в 10:30 на 2 часа', ['start 2026-12-28 10:30', 'estimate 120'], 'Встреча'],
  ['Забрать посылку в среду', ['start 2026-12-30'], 'Забрать посылку'],
  ['Созвон в 9 утра', ['start 2026-12-25 09:00'], 'Созвон'],
  ['Созвон завтра в 7 вечера', ['start 2026-12-25 19:00'], 'Созвон'],
  ['Созвон в 18:00', ['start 2026-12-24 18:00'], 'Созвон'],
  ['Созвон в 10:00', ['start 2026-12-25 10:00'], 'Созвон'],
  ['Через 2 недели проверить копию', ['start 2027-01-07'], 'Проверить копию'],
  ['Проверить через 2 часа', ['start 2026-12-24 14:00'], 'Проверить'],
  ['Проверить через месяц', ['start 2027-01-24'], 'Проверить'],
  ['5 января сдать отчёт', ['start 2027-01-05'], 'Сдать отчёт'],
  ['Планёрка завтра с 10 до 12', ['start 2026-12-25 10:00 ~120'], 'Планёрка'],
  ['Заняться складом на следующей неделе', ['start 2026-12-28'], 'Заняться складом'],
  ['Отчёт до пятницы', ['due 2026-12-25'], 'Отчёт'],
  ['Отчёт к среде', ['due 2026-12-30'], 'Отчёт'],
  ['Отчёт не позже 30.12 18:00', ['due 12/30 18:00'], 'Отчёт'],
  ['Позвонить до 18:00', ['due 12/24 18:00'], 'Позвонить'],
  ['Акты до конца месяца', ['due 2026-12-31'], 'Акты'],
  ['Отчёт завтра, срок 30.12', ['start 2026-12-25', 'due 2026-12-30'], 'Отчёт'],
  ['Напомни в 9 оплатить домен', ['remind 12/25 9:00'], 'Оплатить домен'],
  ['Напомнить завтра в 18:00 про чек', ['remind 12/25 18:00'], 'Про чек'],
  ['Выезд завтра в 14:00, напомни за час', ['start 2026-12-25 14:00', 'remind -60'], 'Выезд'],
  ['Выезд завтра в 14:00, напомни за 15 минут', ['start 2026-12-25 14:00', 'remind -15'], 'Выезд'],
  ['Каждый понедельник планёрка в 9:00', ['repeat week1[1] 2026-12-28', 'start 2026-12-28 09:00'], 'Планёрка'],
  ['Планёрка каждый понедельник в 9', ['repeat week1[1] 2026-12-28 09:00'], 'Планёрка'],
  ['Проверять почту по будням', ['repeat week1[1,2,3,4,5] 2026-12-24'], 'Проверять почту'],
  ['Платить каждые 2 недели', ['repeat week2 2026-12-24'], 'Платить'],
  ['Сверка ежемесячно', ['repeat month1 2026-12-24'], 'Сверка'],
  // Not dates.
  ['Оплатить счёт от 12.12', []], ['Отчёт за 5.12', []], ['Версия 5.12', []], ['Заправить 10.10 л', []], ['Оплатить 12.05 zł', []],
  ['Купить 3 кабеля', []], ['До свидания', []], ['Собрать средства', []], ['Заказ 31.02', []], ['Сделать за 2 дня', []], ['Настроить 192.168.1.10', []],
  ['Напомни за час', []], ['Просто задача', []], ['Зайти в 2 магазина', []], ['Средний ремонт', []],
  ['Зайти завтра в 2 магазина', ['start 2026-12-25'], 'Зайти в 2 магазина'],
];
for (const [text, expected, title] of rows) {
  test(`dates in words: «${text}»`, () => {
    const found = readDates(text, now);
    assert.deepEqual(found.map(say).sort(), [...expected].sort());
    assert.equal(titleWithout(text, found), title ?? text);
  });
}

test('nothing but a date stays the title; empty text finds nothing', () => {
  assert.equal(titleWithout('Завтра', readDates('Завтра', now)), 'Завтра');
  assert.deepEqual(readDates('', now), []);
  assert.deepEqual(readDates(null, now), []);
});

test('the change: a start with an hour, a term, a reminder that counts from the start or the term, a row with its first day', () => {
  const change = foundChange(readDates('Выезд завтра в 14:00 на 2 часа, напомни за час', now));
  assert.deepEqual({ ...change, reminders: change.reminders.map(({ id, ...rest }: any) => { assert.ok(id); return rest; }) },
    { start: { date: '2026-12-25', time: '14:00' }, estimate_min: 120, reminders: [{ before_min: 60, of: 'start' }] });
  assert.equal(foundChange(readDates('Отчёт до среды, напомни за день', now)).reminders[0].of, 'due');
  assert.deepEqual(foundChange(readDates('по будням', now)), { repeat: { every: 'week', n: 1, days: [1, 2, 3, 4, 5] }, start: { date: '2026-12-24', time: null } });
  assert.equal(foundChange(readDates('завтра', now), { someday: true }).someday, false);
  const five = Array.from({ length: 5 }, (_, index) => ({ id: String(index), at: '2026-12-30T10:00:00Z' }));
  assert.equal(foundChange(readDates('напомни завтра', now), { reminders: five }).reminders.length, 5);
});

test('the words of a chip', () => {
  const words = (text: string) => readDates(text, now).map((item: any) => foundWords(item, now).text);
  assert.deepEqual(words('Выезд завтра в 14:00 на 2 часа, напомни за час'), ['в календарь: завтра 14:00', 'займёт 2 ч', 'напомнить за 1 ч']);
  assert.deepEqual(words('Отчёт к среде'), ['срок: ср 30.12']);
  assert.deepEqual(words('Планёрка каждый понедельник в 9'), ['по пн в 09:00']);
});
