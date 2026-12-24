// A task's view on a computer: «Чаты» opens on the newest chat, a tap on the shown tile switches it off and on, the way back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { newestParty, nextTalk } from '../web/sidetabs.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { backTo } from '../web/paneltrail.js';

test('«Чаты» opens on the chat whose last message is the newest', () => {
  const last: Record<string, string> = { 'tel:1': '2026-12-23T18:00:00Z', 'tel:2': '2026-12-24T09:12:00Z', 'tg:3': '' };
  assert.equal(newestParty(['tel:1', 'tel:2', 'tg:3'], (party: string) => last[party]), 'tel:2');
  assert.equal(newestParty(['tg:3'], () => ''), 'tg:3', 'a chat without messages is still one');
  assert.equal(newestParty([], () => ''), null);
});

test('a tap on the shown tile switches it off and on; another tile — theirs, on', () => {
  const off = nextTalk({ party: null, off: false }, 'tel:2', 'tel:2');
  assert.deepEqual(off, { party: 'tel:2', off: true });
  assert.deepEqual(nextTalk(off, 'tel:2', 'tel:2'), { party: 'tel:2', off: false });
  assert.deepEqual(nextTalk(off, 'tel:1', 'tel:2'), { party: 'tel:1', off: false });
});

test('back: one step, or straight to a step of the line', () => {
  const trail = [{ sideId: 'a', current: null }, { sideId: 'a', current: { kind: 'person', id: 'p' } }, { sideId: 'b', current: null }];
  assert.deepEqual(backTo(trail), { step: trail[2], trail: trail.slice(0, 2) });
  assert.deepEqual(backTo(trail, 0), { step: trail[0], trail: [] });
  assert.equal(backTo([], 0), null);
  assert.equal(backTo(trail, 5), null);
});

// @ts-expect-error Browser modules are deliberately buildless JavaScript.
const { cutFacts } = await import('../web/taskcut.js');
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
const { stepDays, checkReminder } = await import('../web/boxstep.js');

test('the cut line: subtasks, people, who does it, when, the due, the reminder — only what there is', () => {
  const chips = [{ key: 'who', text: 'Анна Тестовая, Пётр', empty: false }, { key: 'start', text: 'пн 28.12 14:00', empty: false },
    { key: 'due', text: 'срок пн 28.12', empty: false }, { key: 'remind', text: '', empty: true }];
  assert.deepEqual(cutFacts(chips, { steps: '1/4', people: 3 }).map((fact: any) => fact.text), ['1/4', '3', 'Анна', 'пн 28.12 14:00', 'до пн 28.12']);
  assert.deepEqual(cutFacts([], {}), []);
});

test('«Запланировано» offers days from the day after tomorrow, each once; «Жду» checks at 09:00, five reminders at most', () => {
  const now = new Date('2026-12-24T10:00:00');
  const days = stepDays(now);
  assert.equal(days[0].day, '2026-12-26');
  assert.equal(new Set(days.map((item: any) => item.day)).size, days.length);
  assert.ok(days.every((item: any) => item.day >= '2026-12-26'));
  const change = checkReminder({ reminders: [{ id: 'a', before_min: 60, of: 'start' }] }, 3, now);
  assert.equal(change.reminders.length, 2);
  assert.equal(new Date(change.reminders[1].at).getDate(), 27);
  assert.equal(new Date(change.reminders[1].at).getHours(), 9);
  assert.equal(checkReminder({ reminders: Array.from({ length: 5 }, (_, i) => ({ id: `r${i}` })) }, 1, now).reminders.length, 5);
});
