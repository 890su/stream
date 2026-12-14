import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { createBackStack } from '../web/backclose.js';

// The system back closes what is open on top instead of leaving the app. A fake history stands in for the browser.
function fakeWindow() {
  const entries: unknown[] = [null];
  const listeners: Array<() => void> = [];
  const win = {
    history: {
      get state() { return entries.at(-1); },
      pushState(state: unknown) { entries.push(state); },
      back() { entries.pop(); queueMicrotask(() => listeners.forEach((listener) => listener())); },
    },
    addEventListener(type: string, listener: () => void) { if (type === 'popstate') listeners.push(listener); },
  };
  const pressBack = () => win.history.back();
  return { win, entries, pressBack };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('back closes the top window, then the one under it, then leaves', async () => {
  const { win, entries, pressBack } = fakeWindow();
  const stack = createBackStack(win);
  const closed: string[] = [];
  stack.opened(() => closed.push('menu'));
  stack.opened(() => closed.push('dialog'));
  assert.equal(entries.length, 3);
  pressBack(); await settle();
  assert.deepEqual(closed, ['dialog']);
  pressBack(); await settle();
  assert.deepEqual(closed, ['dialog', 'menu']);
  assert.equal(entries.length, 1, 'the next back is the app\'s own');
});

test('closing by a button takes its history entry back without closing anything else', async () => {
  const { win, entries } = fakeWindow();
  const stack = createBackStack(win);
  const closed: string[] = [];
  stack.opened(() => closed.push('menu'));
  const done = stack.opened(() => closed.push('dialog'));
  done(); await settle();
  done(); await settle();
  assert.deepEqual(closed, [], 'the close callback is not called again, the menu stays');
  assert.equal(entries.length, 2);
});

test('entries left by an earlier load of the page do not confuse the count', async () => {
  const { win, pressBack } = fakeWindow();
  win.history.pushState({ overlay: 3, page: 'old' });
  const stack = createBackStack(win);
  const closed: string[] = [];
  stack.opened(() => closed.push('panel'));
  pressBack(); await settle();
  assert.deepEqual(closed, ['panel']);
});

test('a window opened while the entry of a closed one is still being taken back keeps its own', async () => {
  // As in a browser: the back lands later, and takes whatever entry is on top by then.
  const entries: unknown[] = [null];
  const listeners: Array<() => void> = [];
  const win = {
    history: {
      get state() { return entries.at(-1); },
      pushState(state: unknown) { entries.push(state); },
      back() { queueMicrotask(() => { entries.pop(); listeners.forEach((listener) => listener()); }); },
    },
    addEventListener(type: string, listener: () => void) { if (type === 'popstate') listeners.push(listener); },
  };
  const stack = createBackStack(win);
  const closed: string[] = [];
  const done = stack.opened(() => closed.push('menu'));
  done();
  let seen: unknown = 'unheard';
  win.addEventListener('popstate', () => { seen = win.history.state; }); // the app's own listener
  stack.opened(() => closed.push('window')); // the pick in the menu opens it at once
  await settle(); await settle();
  assert.deepEqual([closed, entries.length, seen], [[], 2, null], 'the app hears the entry under the window');
  win.history.back(); await settle();
  assert.deepEqual([closed, entries.length], [['window'], 1]);
});

test('a window still open covers the page: a pop of the one above it is not the page\'s own (2026-12-14)', async () => {
  const { win, pressBack } = fakeWindow();
  const stack = createBackStack(win);
  const covered: boolean[] = [];
  win.addEventListener('popstate', () => covered.push(stack.covers()));
  stack.opened(() => {});
  const done = stack.opened(() => {});
  done(); await settle();
  pressBack(); await settle();
  assert.deepEqual(covered, [true, false], 'the list under the closed editor stays open; then the page hears its own back');
});
