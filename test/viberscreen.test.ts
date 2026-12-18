// The agent desktop's screen on the System screen: the owner looks, the bridge shoots and makes the owner's clicks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, token, viberToken } from './helpers.ts';
import { ViberScreen } from '../src/server/viberscreen.ts';
import { desktopScreen } from '../src/server/viber.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { screenPoint } from '../web/viberscreen.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const as = (who: string, extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${who}`, ...extra });

test('the desktop shoots only while the owner looks; clicks are handed out once', () => {
  let now = 1_000_000;
  const screen = new ViberScreen(() => now);
  assert.deepEqual(screen.poll(), { wanted: false, clicks: [] });
  screen.look();
  assert.equal(screen.poll().wanted, true);
  screen.click(640, 512);
  assert.deepEqual(screen.poll().clicks, [{ x: 640, y: 512 }]);
  assert.deepEqual(screen.poll().clicks, [], 'a click is made once');
  assert.throws(() => screen.click(1280, 10), /1280×800/);
  assert.throws(() => screen.click(1.5, 10));
  for (let i = 0; i < 5; i++) screen.click(i, i);
  assert.throws(() => screen.click(9, 9), /подождите/);
  now += 3 * 60_000 + 1;
  assert.equal(screen.poll().wanted, false, 'stops on its own minutes after the last look');
  assert.throws(() => screen.shot(Buffer.from('not a png')), /PNG/);
});

test('a tap on the scaled picture is the desktop pixel under it', () => {
  assert.deepEqual(screenPoint(320, 200, 640, 400), { x: 640, y: 400 });
  assert.deepEqual(screenPoint(0, 0, 640, 400), { x: 0, y: 0 });
  assert.deepEqual(screenPoint(640, 400, 640, 400), { x: 1279, y: 799 }, 'the edge stays on the screen');
});

test('over HTTP: the owner asks, the bridge polls, shoots and gets the click', async () => {
  const f = await fixture();
  try {
    desktopScreen.png = null;
    const first = await fetch(f.base + '/api/viber/screen', { headers: as(token) });
    assert.equal(first.status, 404, 'no picture yet, but the owner is now looking');
    const poll = await fetch(f.base + '/api/viber/screen/poll', { method: 'POST', headers: as(viberToken) });
    assert.deepEqual(await poll.json(), { wanted: true, clicks: [] });
    assert.equal((await fetch(f.base + '/api/viber/screen', { method: 'PUT', headers: as(viberToken, { 'Content-Type': 'image/png' }), body: PNG })).status, 204);
    const shown = await fetch(f.base + '/api/viber/screen', { headers: as(token) });
    assert.equal(shown.status, 200);
    assert.equal(shown.headers.get('content-type'), 'image/png');
    assert.ok(shown.headers.get('x-shot-at'));
    assert.deepEqual(Buffer.from(await shown.arrayBuffer()), PNG);
    assert.equal((await fetch(f.base + '/api/viber/screen/click', { method: 'POST', headers: as(token, { 'Content-Type': 'application/json' }), body: JSON.stringify({ x: 640, y: 515 }) })).status, 204);
    assert.equal((await fetch(f.base + '/api/viber/screen/click', { method: 'POST', headers: as(token, { 'Content-Type': 'application/json' }), body: JSON.stringify({ x: -1, y: 5 }) })).status, 400);
    const after = await fetch(f.base + '/api/viber/screen/poll', { method: 'POST', headers: as(viberToken) });
    assert.deepEqual(await after.json(), { wanted: true, clicks: [{ x: 640, y: 515 }] });
    assert.equal((await fetch(f.base + '/api/viber/screen', { headers: as('wrong') })).status, 401);
  } finally { await f.stop(); }
});
