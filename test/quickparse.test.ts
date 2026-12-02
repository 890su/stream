import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error — a browser module without types
import { parseQuick, readDate, parsedWords, projectByName, parseBatch } from '../web/quickparse.js';

// The quick add's signs (stage 2, 2026-12-02). «Today» is Wednesday 2026-12-02. Fictional names only.
const now = new Date(2026, 11, 2, 10, 0);
const contexts = [{ id: 'c-city', title: 'В городе', status: 'active' }, { id: 'c-home', title: 'Дом', status: 'active' }, { id: 'c-phone', title: 'Телефон', status: 'active' }, { id: 'c-old', title: 'Старый', status: 'archived' }];
const projects = [{ id: 'p-net', title: 'Сеть' }, { id: 'p-site', title: 'Сайт клиента' }];
const parse = (text: string) => parseQuick(text, { now, contexts, projects });

const rows: [string, Record<string, unknown>][] = [
  ['Купить кабель', { title: 'Купить кабель' }],
  ['', { title: '' }],
  ['Купить кабель ^завтра', { title: 'Купить кабель', start: { date: '2026-12-03', time: null } }],
  ['^ завтра', { title: '', start: { date: '2026-12-03', time: null } }],
  ['^завтра, купить', { title: 'купить', start: { date: '2026-12-03', time: null } }],
  ['Позвонить ^завтра 10:00', { title: 'Позвонить', start: { date: '2026-12-03', time: '10:00' } }],
  ['Позвонить ^завтра в 9:05', { title: 'Позвонить', start: { date: '2026-12-03', time: '09:05' } }],
  ['Позвонить ^послезавтра', { title: 'Позвонить', start: { date: '2026-12-04', time: null } }],
  ['Выезд ^пт', { title: 'Выезд', start: { date: '2026-12-04', time: null } }],
  ['Выезд ^ср', { title: 'Выезд', start: { date: '2026-12-02', time: null } }],
  ['Выезд ^пн', { title: 'Выезд', start: { date: '2026-12-07', time: null } }],
  ['Выезд ^пятницу в 15:30', { title: 'Выезд', start: { date: '2026-12-04', time: '15:30' } }],
  ['Выезд ^через 3 дня', { title: 'Выезд', start: { date: '2026-12-05', time: null } }],
  ['Выезд ^через неделю', { title: 'Выезд', start: { date: '2026-12-09', time: null } }],
  ['Выезд ^через 2 недели', { title: 'Выезд', start: { date: '2026-12-16', time: null } }],
  ['Выезд ^5.12', { title: 'Выезд', start: { date: '2026-12-05', time: null } }],
  ['Выезд ^1.12', { title: 'Выезд', start: { date: '2027-12-01', time: null } }],
  ['Выезд ^5.12.2027', { title: 'Выезд', start: { date: '2027-12-05', time: null } }],
  ['Выезд ^31.02', { title: 'Выезд ^31.02' }],
  ['Выезд ^10:00', { title: 'Выезд', start: { date: '2026-12-02', time: '10:00' } }],
  ['Выезд ^ждать', { title: 'Выезд ^ждать' }],
  ['Отчёт до пятницы', { title: 'Отчёт', due: '2026-12-04' }],
  ['Отчёт до 10.12', { title: 'Отчёт', due: '2026-12-10' }],
  ['Отчёт до завтра', { title: 'Отчёт', due: '2026-12-03' }],
  ['Попрощаться до свидания', { title: 'Попрощаться до свидания' }],
  ['Дождаться до', { title: 'Дождаться до' }],
  ['Отчёт !', { title: 'Отчёт', priority: 1 }],
  ['Отчёт !!', { title: 'Отчёт', priority: 2 }],
  ['Отчёт !!!', { title: 'Отчёт', priority: 3 }],
  ['Отчёт !2', { title: 'Отчёт', priority: 2 }],
  ['Отчёт!', { title: 'Отчёт!' }],
  ['Когда-нибудь выучить ~', { title: 'Когда-нибудь выучить', someday: true }],
  ['Позвонить @телефон', { title: 'Позвонить', context: 'c-phone' }],
  ['Позвонить @тел', { title: 'Позвонить', context: 'c-phone' }],
  ['Съездить @вгороде', { title: 'Съездить', context: 'c-city' }],
  ['Позвонить @неизвестный', { title: 'Позвонить @неизвестный' }],
  ['Позвонить @старый', { title: 'Позвонить @старый' }],
  ['Написать user@host', { title: 'Написать user@host' }],
  ['Настроить #сеть', { title: 'Настроить', project: 'p-net' }],
  ['Настроить #сайт', { title: 'Настроить', project: 'p-site' }],
  ['Настроить #сайтклиента', { title: 'Настроить', project: 'p-site' }],
  ['Настроить #срочно', { title: 'Настроить', tags: ['срочно'] }],
  ['Настроить &закупки &дом', { title: 'Настроить', tags: ['закупки', 'дом'] }],
  ['Настроить & #', { title: 'Настроить & #' }],
  ['Настроить &a &b &c &d &e &f', { title: 'Настроить &f', tags: ['a', 'b', 'c', 'd', 'e'] }],
  ['Настроить Wi-Fi ^завтра 10:00 @дом !! &офис #сеть до пятницы', { title: 'Настроить Wi-Fi', start: { date: '2026-12-03', time: '10:00' }, context: 'c-home', priority: 2, tags: ['офис'], project: 'p-net', due: '2026-12-04' }],
];

for (const [text, expected] of rows) {
  test(`quick add: «${text}»`, () => {
    const got = parse(text) as Record<string, unknown>;
    const blank = { title: '', start: null, due: null, someday: false, priority: 0, context: null, project: null, tags: [] };
    assert.deepEqual(got, { ...blank, ...expected });
  });
}

test('the words of a parse for the sheet; a project by its name', () => {
  const parsed = parse('Настроить ^завтра 10:00 @дом !! #сеть &офис до 12.12');
  assert.deepEqual(parsedWords(parsed, { contexts, projects, now }), ['завтра 10:00', 'до 12.12', '!!', '@Дом', '#Сеть', '&офис']);
  assert.deepEqual(parsedWords(parse('Просто задача'), { contexts, projects, now }), []);
  assert.equal(projectByName(projects, 'сайт')?.id, 'p-site');
  assert.equal(projectByName(projects, 'нет'), null);
  assert.equal(readDate(['завтра'], 0, now)?.used, 1);
});

test('the batch: a line is a task, an indented or dashed line is an item of the task above; empty lines go', () => {
  const text = ['Купить продукты ^завтра', '  молоко', '- хлеб', '', 'Позвонить маме @телефон', '-', '   ', 'Оплатить хостинг'].join('\n');
  assert.deepEqual(parseBatch(text), [
    { line: 'Купить продукты ^завтра', items: ['молоко', 'хлеб'] }, { line: 'Позвонить маме @телефон', items: [] }, { line: 'Оплатить хостинг', items: [] }]);
  assert.deepEqual(parseBatch('  сначала отступ'), [{ line: 'сначала отступ', items: [] }], 'a nested line with nothing above is a task');
  assert.deepEqual(parseBatch(''), []);
  assert.deepEqual(parseBatch(['Раз', 'Два'].join('\r\n')), [{ line: 'Раз', items: [] }, { line: 'Два', items: [] }]);
});
