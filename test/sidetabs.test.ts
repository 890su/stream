// A task's view on a computer: «Чаты» opens on the newest chat, a tap on the shown tile switches it off and on, the way back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { newestParty, nextTalk, sideTab, setSideTab } from '../web/sidetabs.js';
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

test('the tab is kept per task, «Подробности» first', () => {
  assert.equal(sideTab('t1'), 'details');
  setSideTab('t1', 'chats');
  assert.equal(sideTab('t1'), 'chats');
  assert.equal(sideTab('t2'), 'details');
});

test('back: one step, or straight to a step of the line', () => {
  const trail = [{ sideId: 'a', current: null }, { sideId: 'a', current: { kind: 'person', id: 'p' } }, { sideId: 'b', current: null }];
  assert.deepEqual(backTo(trail), { step: trail[2], trail: trail.slice(0, 2) });
  assert.deepEqual(backTo(trail, 0), { step: trail[0], trail: [] });
  assert.equal(backTo([], 0), null);
  assert.equal(backTo(trail, 5), null);
});
