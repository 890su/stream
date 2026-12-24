// Measures in plain words of a record → report lines (web/wordrows.js, owner 2026-12-24). Fictional words only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { readRows, linesOfWords, linesOfWork, rowWords } from '../web/wordrows.js';

const now = new Date(2026, 11, 24, 12, 0);
const say = (row: any) => `${row.kind} ${row.qty ?? row.cost ?? row.price}${row.currency ? ` ${row.currency}` : ''}`;
const rows: [string, string[], boolean, string?][] = [
  ['Повесил точку, полтора часа, 36 км', ['work 90', 'trip 36'], true, 'Повесил точку'],
  ['Настройка 2 ч 15 мин', ['work 135'], true, 'Настройка'],
  ['Работал 1,5 часа', ['work 90'], true, 'Работал'],
  ['Ушло 40 минут', ['work 40'], true, ''],
  ['Созвонился, полчаса', ['work 30'], true],
  ['Потратил на это час', ['work 60'], true],
  ['Час пик, стоял в пробке', [], false],
  ['Съездил, 12,5 км', ['trip 12.5'], true],
  ['Купил кабель за 45 zł', ['expense 45 PLN'], true, 'Купил кабель'],
  ['Роутер поставлен, ещё 40 минут, получил 300 zł', ['work 40', 'payment 300 PLN'], true, 'Роутер поставлен'],
  ['Получил 1 200 злотых наличными', ['payment 1200 PLN'], true],
  ['Договорились на 350 zł', ['deal 350 PLN'], true],
  ['Купил разъёмы 20 zł, получил 300 zł', ['expense 20 PLN', 'payment 300 PLN'], true],
  ['Камера 280 zł', [], false],
  ['Поставил 2 камеры, 3 часа', ['work 180'], false],
  ['2 часа монтаж, 30 минут настройка', ['work 120', 'work 30'], false],
  ['Завтра в 10:00 продолжу', [], false],
  ['Сделал за 2 часа, завтра в 10:00 продолжу', ['work 120'], true],
  ['Завтра займёт 2 часа', [], false],
  ['Позвоню через 2 часа', [], false],
  ['Счёт от 12.12 отправил', [], false],
  ['', [], false],
];
for (const [text, expected, sure, rest] of rows) {
  test(`measures in words: «${text}»`, () => {
    const read = readRows(text, now);
    assert.deepEqual(read.rows.map(say), expected);
    assert.equal(read.sure, sure);
    if (rest !== undefined) assert.equal(read.rest, rest);
  });
}

test('the lines point at their record, take the types by key and keep the words', () => {
  const types = [{ id: 'T', key: 'work', title: 'Работа', act: true, status: 'active' }, { id: 'K', key: 'trip', title: 'Поездка', act: false, status: 'archived' }];
  const lines = linesOfWords(readRows('Повесил точку, полтора часа, 36 км', now), { id: 'n', at: 'A', said: 'слова', types, note: 'n', newId: (index: number) => `x${index}` });
  assert.deepEqual(lines, [{ id: 'x0', at: 'A', type: 'T', text: 'Повесил точку', act: true, qty: 90, unit: 'min', said: 'слова', note: 'n' }, { id: 'x1', at: 'A', type: null, text: 'Поездка', act: false, qty: 36, unit: 'км', said: 'слова', note: 'n' }]);
  assert.deepEqual(readRows('Полтора часа, 36 км, купил кабель 45 zł', now).rows.map(rowWords), ['Время: 1 ч 30 мин', 'Поездка: 36 км', 'Расход: 45 PLN']);
});

test('words said to be work: lines by themselves, nothing written is lost', () => {
  const types = [{ id: 'w', key: 'work', title: 'Работа', act: true }, { id: 't', key: 'trip', title: 'Поездка', act: false }];
  const lines = (text: string) => linesOfWork(readRows(text, now), { id: 'x', at: now.toISOString(), said: text, types, newId: (index: number) => `x${index}` });
  assert.deepEqual(lines('Проверил кассу').map((line: any) => [line.type, line.text, line.qty]), [['w', 'Проверил кассу', undefined]]);
  assert.deepEqual(lines('Съездил к клиенту, 12 км').map((line: any) => [line.type, line.text, line.qty]), [['t', 'Съездил к клиенту', 12]]);
  assert.deepEqual(lines('Повесил точку, полтора часа, 36 км').map((line: any) => [line.type, line.text, line.qty]), [['w', 'Повесил точку', 90], ['t', 'Поездка', 36]]);
  assert.ok(lines('Проверил кассу').every((line: any) => !('note' in line)));
});
