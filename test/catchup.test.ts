// Exercises the real journal API and browser pager across disconnects, retries and simultaneous updates.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { captureConfig } from '../src/config.ts';
import { validateEvent, type JournalEvent } from '../src/contracts/validate.ts';
import { fixture, event, token } from './helpers.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { createPager } from '../web/feedpage.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { refreshNow } from '../web/refreshnow.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { startFeedUpdates } from '../web/live.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { setupStatus } from '../web/settings.js';

async function setup(t: TestContext, since: string | null = '2000-01-01T00:00:00Z') {
  const f = await fixture();
  t.after(() => f.stop());
  const all: JournalEvent[] = [];
  const saved = new Map<string, JournalEvent>();
  const calls: string[] = [], states: string[] = [], notices: string[] = [];
  const hooks = {
    online: true, failSave: false, renders: 0,
    request: (path: string) => f.request(path),
  };
  function add(count: number) {
    for (let i = 0; i < count; i++) {
      const row = event({ payload: { text: 'Example ' + all.length } });
      validateEvent(row);
      all.push(f.store.appendEvent(row).event);
    }
  }
  const options = {
    scroller: { scrollHeight: 900, clientHeight: 500 }, historyState: {}, limits: captureConfig,
    fillSince: () => since, notify: (message: string) => notices.push(message),
    render: async () => { hooks.renders++; }, onState: (state: string) => states.push(state),
    online: () => hooks.online, readToken: async () => token,
    request: (path: string) => { calls.push(path); return hooks.request(path); },
    save: async (rows: JournalEvent[]) => {
      if (hooks.failSave) throw new Error('device full');
      for (const row of rows) { validateEvent(row); saved.set(row.id, row); }
    },
  };
  const pager = createPager(options);
  const complete = () => assert.deepEqual([...saved.keys()].sort(), all.map((row) => row.id).sort());
  return { ...f, options, all, saved, calls, states, notices, hooks, add, pager, complete };
}

test('returning to the same tab recovers the full gap, exactly once per id, in receipt order', async (t) => {
  const s = await setup(t);
  s.add(125);
  await s.pager.refresh();
  s.complete();
  for (const count of [0, 50, 51, 60, 150]) {
    const start = s.all.at(-1)!.received_at!;
    const renders = s.hooks.renders;
    s.calls.length = 0;
    s.add(count);
    assert.equal(await s.pager.refresh(), true);
    s.complete();
    assert.equal(s.hooks.renders, renders + 1);
    assert.equal(s.calls.length, Math.max(1, Math.ceil(count / captureConfig.max_page_size)));
    assert.equal(new URL(s.calls[0]!, s.base).searchParams.get('after'), start);
    assert.ok(s.calls.every((path) => path.startsWith('/api/events?after=')));
  }
  assert.equal(s.states.at(-1), 'current');
  for (const query of ['after=bad', 'after=', 'after=2026-02-31T12:00:00Z', 'after=2026-01-01T00:00:00Z&before=2026-02-01T00:00:00Z']) {
    assert.equal((await s.request('/api/events?' + query)).status, 400);
  }
});

test('an app opened again with the device journal asks only for what came since', async (t) => {
  const s = await setup(t);
  let kept: { after: string; before: string | null } | null = null;
  const cursor = { loadCursor: async () => kept, storeCursor: async (value: typeof kept) => { kept = value; } };
  s.add(30);
  const first = createPager({ ...s.options, ...cursor });
  await first.refresh();
  s.complete();
  assert.equal(kept!.after, s.all.at(-1)!.received_at, 'the newest read is kept on the device');
  s.add(5);
  s.calls.length = 0;
  const again = createPager({ ...s.options, ...cursor }); // a reload: nothing in memory
  assert.equal(await again.refresh(), true);
  s.complete();
  assert.deepEqual(s.calls.map((path) => new URL(path, s.base).searchParams.has('after')), [true], 'no latest page, no directory');
  assert.equal(kept!.after, s.all.at(-1)!.received_at);
  kept = null; // the device forgot its journal (another person on it)
  s.calls.length = 0;
  await createPager({ ...s.options, ...cursor }).refresh();
  assert.ok(s.calls.includes('/api/directory'), 'read from the start again');
});

test('a later live event cannot cover a broken page, and a failed device write does not advance the cursor', async (t) => {
  const s = await setup(t);
  s.add(1);
  await s.pager.refresh();
  s.add(150);
  let page = 0;
  s.hooks.request = (path) => ++page === 2 ? Promise.resolve(new Response(null, { status: 503 })) : s.request(path);
  assert.equal(await s.pager.refresh(), false);
  assert.equal(s.saved.size, 101);
  assert.equal(s.pager.needsRefresh(), true);
  assert.equal(s.states.at(-1), 'incomplete');
  s.add(1);
  await s.options.save([s.all.at(-1)!]);
  s.hooks.failSave = true;
  assert.equal(await s.pager.refresh(), false);
  s.hooks.failSave = false;
  assert.equal(await s.pager.refresh(), true);
  for (const call of s.calls.slice(-2)) assert.equal(new URL(call, s.base).searchParams.get('after'), s.all[100]!.received_at);
  assert.equal(s.pager.needsRefresh(), false);
  s.complete();
});

test('an overlapping reconnect covers the interval after the first snapshot and preserves the archive cursor', async (t) => {
  const s = await setup(t, null);
  s.add(70);
  const first = s.pager.refresh();
  s.hooks.request = async (path) => {
    const result = await s.request(path);
    if (path === '/api/events') { s.add(60); void s.pager.refresh(); }
    return result;
  };
  await first;
  assert.equal(s.saved.size, 110);
  assert.equal(s.pager.hasOlder(), true);
  await s.pager.loadOlder();
  assert.equal(s.pager.hasOlder(), false);
  s.complete();
});

test('an empty journal, interruption on initial history, directory failure, offline and old server recovery', async (t) => {
  const s = await setup(t);
  assert.equal(await s.pager.refresh(), true);
  s.add(125);
  for (const problem of ['/api/directory', '/api/events?before']) {
    s.hooks.request = (path) => path.startsWith(problem) ? Promise.resolve(new Response(null, { status: 503 })) : s.request(path);
    assert.equal(await s.pager.refresh(), false);
  }
  s.hooks.request = s.request;
  assert.equal(await s.pager.refresh(), true);
  s.complete();
  s.hooks.online = false;
  assert.equal(await s.pager.refresh(), false);
  s.complete();
  s.hooks.online = true;
  s.add(60);
  s.hooks.request = (path) => s.request(path.includes('after=') ? '/api/events' : path);
  assert.equal(await s.pager.refresh(), true);
  s.complete();
});

test('manual refresh never announces success after a failed journal or calendar request', async (t) => {
  const s = await setup(t);
  const parts = { feed: s.pager, token: s.options.readToken, synchronize: async () => true,
    notify: s.options.notify, signal() {}, live: { reconnect() {} }, request: async () => new Response(null, { status: 503 }) };
  s.hooks.request = parts.request;
  assert.equal(await refreshNow(parts), false);
  assert.match(s.notices.at(-1)!, /Лента не обновлена/);
  s.hooks.request = s.request;
  assert.equal(await refreshNow(parts), false);
  assert.match(s.notices.at(-1)!, /календарь недоступен/);
});

test('a visible client retries with a working live subscription until complete', async (t) => {
  const s = await setup(t);
  const doc = { hidden: true };
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  t.after(() => { Reflect.deleteProperty(globalThis, 'document'); Reflect.deleteProperty(navigator, 'onLine'); });
  let retry!: () => Promise<boolean> | undefined;
  startFeedUpdates({ feed: s.pager, schedule: (run: typeof retry) => { retry = run; },
    subscribe: () => ({ connected: () => true }) });
  s.hooks.online = false;
  await s.pager.refresh();
  s.hooks.online = true;
  s.add(1);
  assert.equal(retry(), undefined);
  doc.hidden = false;
  assert.equal(await retry(), true);
  s.complete();
  assert.equal(retry(), undefined);
});

test('the status line keeps incomplete reads separate from pending and failed sends', (t) => {
  const line = { textContent: '', title: '', setAttribute() {}, classList: { toggle(_name: string, value: boolean) { online = value; } } };
  let online = false;
  const doc = { title: 'Stream', querySelector: (selector: string) => selector === '#network' ? line : {} };
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
  Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(navigator, 'onLine');
  });
  const update = setupStatus();
  update({ sync: 'loading' });
  assert.match(line.textContent, /загрузка/);
  update({ sync: 'incomplete' });
  update({ total: 0, failed: 0 });
  assert.equal(online, false);
  assert.match(line.textContent, /сбой ленты/);
  assert.match(line.title, /не обновлена/);
  assert.equal(doc.title, 'сбой ленты · Stream'); // the window's title says what is wrong (owner, 2026-12-30)
  update({ total: 1, failed: 1 });
  update({ sync: 'current' });
  assert.match(line.title, /Не отправлено/);
  update({ total: 0, failed: 0 });
  assert.equal(online, true);
  assert.equal(line.textContent, 'в сети');
  assert.equal(doc.title, 'Stream'); // and nothing once all is well
});
