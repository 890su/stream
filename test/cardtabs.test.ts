// Checks the tabs of the task card, its fields as chips and its one menu (owner, 2026-12-24, docs/plans/2026-12-24-task-module-rework-design.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { cardTabKeys, tabOfFold, openingFold, CARD_TABS } from '../web/cardtabs.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { fieldChips, splitChips } from '../web/cardfields.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskMenuItems } from '../web/taskmenu.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { undoOf } from '../web/taskactions.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { feedItems } from '../web/process.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskLog } from '../web/tasklog.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { offersOf } from '../web/foundrow.js';

const now = new Date(2026, 11, 24, 12, 0);
const t = (extra = {}) => ({ id: 't', title: 'Дело', status: 'todo', tags: [], priority: 0, roles: { author: 'me', responsible: 'me', executors: ['me'] }, history: [], messages: [], ...extra });

test('a phone has the page and, with people, the talk; a wide centre shows the talk or «Ход работы»', () => {
  assert.deepEqual(cardTabKeys({}), ['page', 'talk']);
  assert.deepEqual(cardTabKeys({ talk: false }), ['page']);
  assert.deepEqual(cardTabKeys({ part: 'talk' }), ['talk']);
  assert.deepEqual(cardTabKeys({ part: 'talk', talk: false }), ['process']);
  assert.deepEqual([cardTabKeys({ part: 'page' }), cardTabKeys({ part: 'side' })], [[], []]);
  assert.ok(Object.values(CARD_TABS).every((tab: any) => tab.icon && tab.title));
  assert.equal(tabOfFold(null, ['page', 'talk']), 'talk');
  assert.equal(tabOfFold(null, ['page']), 'page', 'nobody to talk with: the page');
  assert.equal(tabOfFold('page', ['talk']), 'talk');
  assert.equal(openingFold({ remembered: 'page', fromChat: true }), null);
  assert.equal(openingFold({ remembered: undefined }), 'page');
});

test('the chips: what is set comes first with its value, the rest are icons; a late day is marked', () => {
  const chips = fieldChips(t({ start: { date: '2026-12-23', time: '14:00' }, due: '2026-12-25', priority: 3, project: 'p', section: 's', tags: ['wifi'], estimate_min: 90, note: 'есть' }),
    { now, projectTitle: 'Выезды', sectionTitle: 'Счёт' });
  const set = chips.filter((chip: any) => !chip.empty).map((chip: any) => `${chip.key}=${chip.text}${chip.late ? '!' : ''}`);
  assert.deepEqual(set, ['start=вчера 14:00!', 'due=срок завтра', 'estimate=1 ч 30 мин', 'priority=Высокий', 'project=Выезды · Счёт', 'tags=wifi']);
  assert.deepEqual(chips.filter((chip: any) => chip.empty).map((chip: any) => chip.key), ['who', 'people', 'remind', 'repeat', 'context', 'client']);
  assert.ok(chips.findIndex((chip: any) => chip.empty) === set.length, 'the empty ones stand after');
  const { shown, rest } = splitChips(chips);
  assert.deepEqual(rest.map((chip: any) => chip.key), ['repeat', 'context', 'client'], 'the rare empty ones wait behind «Ещё поля»');
  assert.equal(shown.length + rest.length, chips.length);
  assert.equal(splitChips(chips, true).rest.length, 0);
  const plain = fieldChips(t(), { now });
  assert.equal(plain[0].text, 'Следующие', 'without a day — its box');
});

test('a task given to me: the term is shown and not changed, who does it is not mine to say', () => {
  const chips = fieldChips(t({ given: { keeper: 'u' }, due: '2026-12-25' }), { now });
  assert.equal(chips.find((chip: any) => chip.key === 'due').fixed, true);
  assert.ok(!chips.some((chip: any) => ['who', 'people', 'client', 'note'].includes(chip.key)));
  assert.ok(!fieldChips(t({ given: { keeper: 'u' } }), { now }).some((chip: any) => chip.key === 'due'), 'no empty field that cannot be set');
});

test('a closed task shows when it was closed and only what is set', () => {
  const chips = fieldChips(t({ status: 'done', doneAt: '2026-12-24T10:05:00' }), { now });
  assert.deepEqual(chips.map((chip: any) => chip.text), ['Готово сегодня 10:05']);
});

test('one menu: rows by the task\'s state; a missing handler hides its row', () => {
  const all = Object.fromEntries(['accept', 'wait', 'resume', 'move', 'project', 'link', 'recheck', 'edit', 'cancel', 'trash', 'reopen', 'report', 'restore'].map((id) => [id, () => {}]));
  const ids = (task: any, run: any = all) => taskMenuItems(task, run).map((item: any) => item.id);
  assert.deepEqual(ids(t()), ['wait', 'move', 'project', 'link', 'edit', 'cancel', 'trash']);
  assert.deepEqual(ids(t({ status: 'inbox', messages: ['m'] })), ['accept', 'wait', 'move', 'project', 'link', 'recheck', 'edit', 'cancel', 'trash']);
  assert.ok(ids(t({ status: 'waiting' })).includes('resume'));
  assert.deepEqual(ids(t({ given: { keeper: 'u' } })), ['wait', 'move', 'edit'], 'another\'s task is not cancelled, made a project or thrown away');
  assert.deepEqual(ids(t({ status: 'done' })), ['reopen', 'report', 'link', 'trash']);
  assert.deepEqual(ids(t({ status: 'cancelled', trashed: true })), ['restore', 'link']);
  assert.deepEqual(ids(t(), { edit: () => {} }), ['edit']);
});

test('«Вернуть» of tags, reminders and options is a change the contract takes', () => {
  assert.deepEqual(undoOf(t({ tags: ['a'] }), { tags_add: ['a', 'b'] }), { tags_remove: ['b'] });
  assert.deepEqual(undoOf(t({ tags: ['a'] }), { tags_remove: ['a'] }), { tags_add: ['a'] });
  assert.deepEqual(undoOf(t(), { reminders: [{ id: '1', at: 'x' }], project: 'p', project_options: [] }), { reminders: [], project: null, project_options: [] });
});

test('«Ход работы»: events between the records, a long run folds and opens', () => {
  const note = (id: string, ts: string) => ({ kind: 'comment', view: { id, event: { ts } }, lines: [] });
  const event = (minute: number) => ({ ts: `2026-12-24T10:0${minute}:00Z`, who: 'вы', text: String(minute) });
  const say = (items: any[]) => items.map((item) => (item.kind === 'comment' ? item.view.id : item.kind === 'more' ? `+${item.count}` : item.entry.text));
  const records = [note('a', '2026-12-24T10:00:30Z'), note('b', '2026-12-24T10:08:00Z')];
  const log = [0, 1, 2, 3, 4].map(event);
  assert.deepEqual(say(feedItems(records, log)), ['0', 'a', '+2', '3', '4', 'b']);
  assert.deepEqual(say(feedItems(records, log, { open: new Set(['2026-12-24T10:01:00Z']) })), ['0', 'a', '1', '2', '3', '4', 'b']);
  assert.deepEqual(feedItems([], []), []);
});

test('the log for «Ход работы» leaves out what stands there itself and says a ticked item\'s words', () => {
  const at = (minute: number) => `2026-12-24T10:0${minute}:00Z`;
  const history = [{ ts: at(0), author: 'me', change: { op: 'create', title: 'Дело', items_add: [{ id: 'i', text: 'Купить кабель' }] } }, { ts: at(1), author: 'me', change: { op: 'update', works_set: [{ id: 'w', text: 'x' }] } },
    { ts: at(2), author: 'me', change: { op: 'update', items_set: [{ id: 'i', done: true }] } }, { ts: at(3), author: 'me', change: { op: 'update', priority: 2 } }];
  assert.deepEqual(taskLog({ history }, { feed: true }).map((entry: any) => entry.text), ['создана', '✓ Купить кабель', 'приоритет: средний']);
});

test('a date in a written text is offered only while it is ahead and the task has no such date', () => {
  const kinds = (text: string, at: Date, task = t()) => offersOf(text, at, task, { now }).map((item: any) => item.kind);
  assert.deepEqual(kinds('Завтра в 15:00 проверю', now), ['start']);
  assert.deepEqual(kinds('Завтра проверю', new Date(2026, 11, 20)), [], '«завтра» of the 20th has passed');
  assert.deepEqual(kinds('Завтра проверю', now, t({ start: { date: '2026-12-25', time: null } })), []);
  assert.deepEqual(kinds('Потратил, на 2 часа, каждый день', now), [], 'a length and a row are about the work');
  assert.deepEqual(kinds('Срок до среды', now, t({ given: { keeper: 'u' } })), [], 'the term of a given task is its keeper\'s');
});
