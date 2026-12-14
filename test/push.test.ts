import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createECDH, randomBytes } from 'node:crypto';
import webpush from 'web-push';
import { join } from 'node:path';
import { PushStore, checkQuiet, isPushService } from '../src/push/store.ts';
import { Pusher, pushKeys, quietLeft } from '../src/push/pusher.ts';

// Notifications of the tasks app (CONCEPT.md §2.16) against a fake push service.
const keys = { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') };
const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
const notice = { to: 'anna', title: 'Олег: новая задача', body: 'Поставить камеру', task: 't1' };
const OFF = { on: false, from: '22:00', to: '08:00', tz: 'UTC' };

async function pushing(run: (w: { store: PushStore; pusher: Pusher; clock: { at: number }; sent: string[]; fail: { with: number | null }; dir: string }) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'push-'));
  const store = new PushStore(join(dir, 'access.db'));
  const clock = { at: Date.parse('2026-12-14T12:00:00Z') };
  const sent: string[] = [];
  const fail: { with: number | null } = { with: null };
  const pusher = new Pusher({ store, keys: pushKeys(join(dir, 'push.json')), subject: 'https://tasks.example', now: () => clock.at, send: async (subscription, payload) => {
    if (fail.with) throw Object.assign(new Error('refused'), { statusCode: fail.with });
    sent.push(`${subscription.endpoint.split('/').at(-1)}: ${JSON.parse(payload).title}`);
  } });
  try { await run({ store, pusher, clock, sent, fail, dir }); } finally { pusher.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); }
}

test('each allowed device gets a notice; a device another person entered on is theirs', () => pushing(async ({ store, pusher, sent }) => {
  store.setQuiet('anna', OFF);
  store.subscribe('anna', { endpoint: endpoint('phone'), keys });
  store.subscribe('anna', { endpoint: endpoint('laptop'), keys });
  pusher.tell(notice);
  await pusher.flush(); await pusher.flush();
  assert.deepEqual(sent.sort(), ['laptop: Олег: новая задача', 'phone: Олег: новая задача']);
  store.subscribe('petr', { endpoint: endpoint('phone'), keys });
  assert.deepEqual([store.of('anna').length, store.of('petr').length], [1, 1]);
}));

test('in the quiet hours a notice waits for the morning of the person\'s own clock', () => pushing(async ({ store, pusher, clock, sent }) => {
  store.setQuiet('anna', { on: true, from: '22:00', to: '08:00', tz: 'Europe/Minsk' }); // UTC+3
  store.subscribe('anna', { endpoint: endpoint('phone'), keys });
  clock.at = Date.parse('2026-12-14T20:30:00Z'); // 23:30 in Minsk
  pusher.tell(notice);
  await pusher.flush();
  assert.deepEqual(sent, []);
  clock.at = Date.parse('2026-12-15T04:59:00Z');
  await pusher.flush();
  assert.deepEqual(sent, []);
  clock.at = Date.parse('2026-12-15T05:00:00Z');
  await pusher.flush();
  assert.equal(sent.length, 1);
}));

test('the quiet span may cross midnight, stand within a day or be off', () => {
  const at = (time: string) => Date.parse(`2026-12-14T${time}:00Z`);
  const night = { on: true, from: '22:00', to: '08:00', tz: 'UTC' };
  assert.deepEqual([quietLeft(night, at('21:59')), quietLeft(night, at('22:00')), quietLeft(night, at('07:30')), quietLeft(night, at('08:00'))], [0, 10 * 3_600_000, 30 * 60_000, 0]);
  assert.equal(quietLeft({ ...night, from: '13:00', to: '14:00' }, at('13:15')), 45 * 60_000);
  assert.equal(quietLeft({ ...night, on: false }, at('23:00')), 0);
  for (const bad of [null, { on: true }, { ...night, from: '25:00' }, { ...night, tz: 'Mars/Base' }]) assert.throws(() => checkQuiet(bad), /Тихие часы/);
});

test('a failure is tried again later, a withdrawn permission is forgotten', () => pushing(async ({ store, pusher, clock, sent, fail }) => {
  store.setQuiet('anna', OFF);
  store.subscribe('anna', { endpoint: endpoint('phone'), keys });
  fail.with = 503;
  pusher.tell(notice);
  await pusher.flush(); await pusher.flush();
  fail.with = null;
  await pusher.flush();
  assert.deepEqual(sent, [], 'not before a minute has passed');
  clock.at += 60_000;
  await pusher.flush();
  assert.equal(sent.length, 1);
  fail.with = 410;
  pusher.tell(notice);
  await pusher.flush(); await pusher.flush();
  assert.equal(store.of('anna').length, 0);
}));

test('only the push services of browsers are called, never an address inside', () => pushing(async ({ store, dir }) => {
  for (const good of [endpoint('x'), 'https://web.push.apple.com/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(isPushService(good), good);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evil.example/push.apple.com', 'https://fcm.googleapis.com:8443/x', 'https://user@fcm.googleapis.com/x', null]) assert.ok(!isPushService(bad), String(bad));
  assert.throws(() => store.subscribe('anna', { endpoint: 'http://192.168.0.1/', keys }), /не подходит/);
  assert.throws(() => store.subscribe('anna', { endpoint: endpoint('x'), keys: { p256dh: 'short', auth: 'x' } }), /не подходит/);
  const first = readFileSync(join(dir, 'push.json'), 'utf8');
  assert.equal(JSON.stringify(pushKeys(join(dir, 'push.json'))), first, 'the key pair is made once');
}));

test('what is sent is sealed for the device and signed by the server', () => pushing(async ({ dir }) => {
  const device = createECDH('prime256v1');
  const request = webpush.generateRequestDetails({ endpoint: endpoint('real'), keys: { p256dh: device.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') } }, 'Поставить камеру',
    { vapidDetails: { subject: 'https://tasks.example', ...pushKeys(join(dir, 'push.json')) }, TTL: 60, urgency: 'high' });
  assert.equal(request.headers['Content-Encoding'], 'aes128gcm');
  assert.match(String(request.headers.Authorization), /^vapid t=.+, k=.+/);
  assert.ok(request.body.length > 0 && !request.body.includes('Поставить'));
}));
