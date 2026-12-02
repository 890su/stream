import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { monthGrid, shiftMonth } from '../web/minical.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { draftOf, editChange, repeatWords } from '../web/taskeditor.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { matches } from '../web/editorrows.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { startWords, dueWords } from '../web/editorwhen.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { metaParts } from '../web/cardparts.js';

// The task editor — Doit.im's edit window (2026-12-02). Names are made up.
const task = (extra = {}) => ({ id: 't1', title: 'Настроить Wi-Fi', status: 'todo', note: '', tags: [], priority: 0, roles: { executors: ['me'] }, ...extra });

test('a month grid starts on Monday and pads with gaps', () => {
  const weeks = monthGrid(2026, 11); // December 2026 starts on Tuesday
  assert.equal(weeks.length, 5);
  assert.deepEqual(weeks[0].slice(0, 3), [null, '2026-12-01', '2026-12-02']);
  assert.equal(weeks.flat().filter(Boolean).length, 31);
  assert.equal(weeks.at(-1)?.at(-1), null);
  assert.deepEqual(shiftMonth({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 0 }, -1), { year: 2025, month: 11 });
});

test('an untouched draft makes no change; a change carries only what differs', () => {
  const base = task({ note: 'Три точки', priority: 1, tags: ['дом'], project: 'p1', section: 's1', context: 'c1', due: '2026-12-10' });
  assert.deepEqual(editChange(base, draftOf(base)), {});
  const draft = draftOf(base);
  Object.assign(draft, { title: '  Новое название ', note: '', priority: 3, project: 'p2', section: null, context: null, due: null, tags: ['дом', 'срочно'], repeat: { every: 'week', n: 2 }, executor: 'tel:+48123456789' });
  assert.deepEqual(editChange(base, draft), { title: 'Новое название', note: '', due: null, priority: 3, project: 'p2', section: null, context: null,
    tags_add: ['срочно'], repeat: { every: 'week', n: 2 }, roles: { executors: ['tel:+48123456789'] } });
  const tags = draftOf(base);
  tags.tags = [];
  assert.deepEqual(editChange(base, tags), { tags_remove: ['дом'] });
});

test('only the section changes inside the same project; an empty title is ignored; the start is the picker\'s change', () => {
  const base = task({ project: 'p1', section: 's1' });
  const draft = draftOf(base);
  draft.section = 's2';
  draft.title = '   ';
  draft.startChange = { start: { date: '2026-12-05', time: '14:00' }, someday: false };
  assert.deepEqual(editChange(base, draft), { section: 's2', start: { date: '2026-12-05', time: '14:00' }, someday: false });
});

test('the words of the rows: start, due, repeat', () => {
  const now = new Date('2026-12-02T09:00:00');
  assert.deepEqual(startWords(task({ start: { date: '2026-12-05', time: '14:00' } }), now), { title: 'Запланировано', date: '05.12.2026 14:00', set: true });
  assert.equal(startWords(task({ someday: true }), now).title, 'Когда-нибудь');
  assert.equal(dueWords('2026-12-10'), '10.12.2026');
  assert.equal(dueWords(null), '');
  assert.equal(repeatWords(null), '');
  assert.equal(repeatWords({ every: 'week', n: 1 }), 'Еженедельно');
  assert.equal(repeatWords({ every: 'month', n: 3 }), 'Каждые 3 мес.');
});

test('a field\'s matches: every word, the ones that start with the query first, a limit', () => {
  const options = [{ title: 'Купить домен' }, { title: 'Дизайн сайта' }, { title: 'Дом', sub: 'контекст' }, { title: 'Тексты для сайта' }];
  assert.deepEqual(matches(options, 'до').map((item: any) => item.title), ['Дом', 'Купить домен']);
  assert.deepEqual(matches(options, 'для сайта').map((item: any) => item.title), ['Тексты для сайта']);
  assert.equal(matches(options, '').length, 4);
  assert.equal(matches(options, '', 2).length, 2);
});

test('the header line also shows the context and the tags', () => {
  const parts = metaParts(task({ tags: ['срочно', 'дом'], start: { date: '2026-12-05', time: null } }), { now: new Date('2026-12-02T09:00:00'), projectTitle: 'Сеть', contextTitle: 'Дом' });
  assert.deepEqual(parts.map((part: any) => part.key), ['start', 'project', 'context', 'tags']);
  assert.equal(parts.find((part: any) => part.key === 'context').text, '@Дом');
  assert.equal(parts.find((part: any) => part.key === 'tags').text, '&срочно &дом');
});
