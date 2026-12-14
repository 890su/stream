// Exercise background and explicit copy operations against isolated People API accounts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { event, fixture } from './helpers.ts';
import { CONTACTS_WRITE, CONTACTS_SCOPE } from '../src/google/oauth.ts';
import { sourcePeople } from '../src/contacts/fold.ts';
import { googleConfig } from '../src/config.ts';

const first = 'one@example.com', second = 'two@example.com', third = 'three@example.com';
const api = '/api/google/contacts';
const path = (email: string) => api + '/accounts/' + encodeURIComponent(email);
const person = randomUUID();
const add = { op: 'create', name: 'Лена', phones: ['+12025550129'], telegram: ['123'], note: 'Тест' };
const contact = (change: object) => event({ ts: new Date().toISOString(), kind: 'contact_change',
  payload: { ref: { type: 'person', id: person }, data: { contact: change } } });

async function setup() {
  const records = new Map<string, any>();
  const calls: string[] = [];
  let serial = 0;
  const fault = { lost: false, mismatch: false, stale: false };
  const f = await fixture({ google: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === 'oauth2.googleapis.com') {
      const body = new URLSearchParams(String(init?.body));
      const email = body.get('code') ?? body.get('refresh_token')!;
      return Response.json({ refresh_token: email, access_token: email, expires_in: 3600,
        scope: 'openid email ' + (email === third ? CONTACTS_SCOPE : CONTACTS_WRITE),
        id_token: 'x.' + Buffer.from(JSON.stringify({ email })).toString('base64url') + '.y' });
    }
    const email = new Headers(init?.headers).get('authorization')!.slice(7);
    const old = records.get(email);
    if (url.pathname.endsWith('/connections')) return Response.json({ connections: old ? [old] : [], nextSyncToken: 'checkpoint' });
    if (url.pathname.endsWith(':deleteContact')) {
      assert.equal(init?.method, 'DELETE');
      calls.push('delete ' + email);
      records.delete(email);
      return Response.json({});
    }
    if (!init?.method) {
      if (fault.stale && email === first && records.has(second)) old.metadata.sources[0].etag = 'stale';
      return old ? Response.json(old) : new Response(null, { status: 404 });
    }
    const data = JSON.parse(String(init.body));
    const id = old?.metadata.sources[0].id ?? String(++serial);
    if (init.method === 'POST') {
      assert.equal(url.pathname, '/v1/people:createContact');
      calls.push('create ' + email);
      assert.equal(old, undefined);
    } else {
      assert.equal(init.method, 'PATCH');
      assert.equal(data.metadata.sources[0].etag, old.metadata.sources[0].etag);
      calls.push('patch ' + url.searchParams.get('updatePersonFields'));
    }
    const next = { ...old, ...data, resourceName: 'people/c' + id, metadata: { sources: [{ type: 'CONTACT', id, etag: String(++serial) }] } };
    for (const n of next.names ?? []) n.displayName = [n.givenName, n.familyName].filter(Boolean).join(' ');
    if (fault.mismatch && email === second) delete next.phoneNumbers;
    records.set(email, next);
    if (fault.lost) { fault.lost = false; throw new Error('test network failure'); }
    return Response.json(next);
  } } });
  const post = (url: string, body: object = {}) => f.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const refresh = (email = first) => post(path(email));
  const login = async (email: string) => {
    const connect = await f.request(api + '/connect' + (email === third ? '' : '?access=write'));
    const url = new URL((await connect.json() as any).url);
    const response = await fetch(f.base + '/api/google/callback?code=' + email + '&state=' + url.searchParams.get('state'), { redirect: 'manual' });
    assert.equal(response.headers.get('location'), '/?google_contacts=ok');
    await refresh(email);
  };
  const local = () => sourcePeople(f.store.triage.contactEvents()).find((p) => p.id === person)!;
  const op = (email: string, data: object) => post(path(email) + '/copy', { person, ...data });
  const edit = (data: object) => f.store.appendEvent(contact({ op: 'update', ...data }));
  return { ...f, records, login, calls, post, refresh, op, local, fault, edit };
}

test('one default account, automatic create, selective updates, no echoes, later Google edits and field conflicts', async () => {
  const f = await setup();
  try {
    await f.login(first);
    await f.login(second);
    assert.equal((await f.post(path(first) + '/primary')).status, 200);
    const created = contact(add);
    f.store.appendEvent(created);
    f.store.appendEvent(created);
    for (let i = 0; i < 30 && !f.local().google; i++) await wait(googleConfig.contact_flush_ms / 10);
    assert.deepEqual(f.calls, ['create ' + first]);
    assert.deepEqual(f.records.get(first).userDefined, [{ key: 'Telegram', value: '123' }]);
    assert.equal(f.local().google?.[0]?.account, first);
    f.edit({ name: 'Аня', profile: { given: 'Аня', family: '' } });
    await f.refresh();
    assert.equal(f.calls.at(-1), 'patch names');
    const remote = f.records.get(first);
    remote.names = [{ givenName: 'Анна', familyName: 'Пример', displayName: 'Анна Пример' }];
    remote.metadata.sources[0].etag = 'new';
    await f.refresh();
    assert.equal(f.local().name, 'Анна Пример');
    assert.equal(f.local().profile?.family, 'Пример');
    assert.equal(f.calls.length, 2);
    f.edit({ note: 'Здесь', emails: ['test@example.org'] });
    remote.biographies = [{ value: 'Там' }];
    remote.metadata.sources[0].etag = 'changed';
    await f.refresh();
    assert.equal(f.calls.at(-1), 'patch emailAddresses');
    assert.equal(f.local().note, 'Здесь');
    assert.equal(f.records.get(first).biographies[0].value, 'Там');
    const queue = f.store.googleContacts.queue;
    assert.match(queue.get(first, person)!.issue!, /Расхождение/);
    const input = { person, identity: remote.metadata.sources[0].id, fields: [], telegram: [], action: 'review' };
    const review = await (await f.post(path(first) + '/sync', input)).json() as any;
    const pulled = await f.post(path(first) + '/sync', { ...input, action: 'pull', fields: ['biographies'], version: review.version });
    assert.equal(pulled.status, 200);
    assert.equal(queue.get(first, person), undefined);
    assert.equal(f.local().note, 'Там');
    await f.refresh();
    assert.equal(f.calls.length, 3);
  } finally { await f.stop(); }
});

test('explicit destination overrides the default and an explicit local record stays local', async () => {
  const f = await setup();
  try {
    await f.login(first);
    await f.login(second);
    await f.post(path(first) + '/primary');
    f.store.appendEvent(contact({ ...add, google_destination: second }));
    const item = contact({ ...add, google_destination: null, phones: [] });
    item.payload.ref!.id = randomUUID();
    f.store.appendEvent(item);
    await f.refresh(first);
    await f.refresh(second);
    assert.deepEqual(f.calls, ['create ' + second]);
    assert.equal(f.local().google?.[0]?.account, second);
    assert.equal(f.store.googleContacts.queue.jobs(first).length, 0);
  } finally { await f.stop(); }
});

test('legacy contacts stay local until chosen, a move verifies the new copy, deletion affects one account', async () => {
  const f = await setup();
  try {
    f.store.appendEvent(contact(add));
    await f.login(first);
    await f.login(second);
    await f.login(third);
    assert.deepEqual(f.calls, []);
    assert.equal((await f.post(path(third) + '/primary')).status, 403);
    assert.equal((await f.op(third, { action: 'create' })).status, 403);
    assert.equal((await f.op(first, { action: 'create', extra: 'x' })).status, 400);
    assert.equal((await f.op(first, { action: 'create' })).status, 200);
    assert.equal((await f.op(first, { action: 'create' })).status, 409);
    const identity = f.local().google![0]!.identity;
    assert.equal((await f.op(first, { action: 'delete', identity })).status, 400);
    const move = { action: 'move', identity, target: second, confirm: true };
    assert.equal((await f.op(first, { ...move, target: first })).status, 400);
    assert.equal((await f.op(first, move)).status, 200);
    assert.deepEqual(f.calls, ['create ' + first, 'create ' + second, 'delete ' + first]);
    assert.equal(f.local().google!.filter((c) => !c.deleted)[0]!.account, second);
    assert.equal((await f.op(first, { action: 'create' })).status, 200);
    const remove = { action: 'delete', identity: f.local().google!.find((c) => c.account === second)!.identity, confirm: true };
    assert.equal((await f.op(first, remove)).status, 404);
    assert.equal((await f.op(second, remove)).status, 200);
    assert.equal(f.local().status, 'active');
    assert.equal(f.records.size, 1);
    assert.ok(f.records.has(first));
  } finally { await f.stop(); }
});

for (const kind of ['stale','mismatch'] as const) test('move keeps original on ' + kind, async () => {
  const f = await setup();
  try {
    await f.login(first);
    f.store.appendEvent(contact(add));
    await f.refresh();
    await f.login(second);
    f.fault[kind] = true;
    const move = { action: 'move', identity: f.local().google![0]!.identity, target: second, confirm: true };
    assert.equal((await f.op(first, move)).status, 409);
    assert.ok(f.records.has(first));
    assert.equal(f.calls.length, 2);
  } finally { await f.stop(); }
});

test('divergent original values in two accounts cannot be silently replaced by one edit', async () => {
  const f = await setup();
  try {
    await f.login(first);
    f.store.appendEvent(contact(add));
    await f.refresh();
    await f.login(second);
    await f.op(second, { action: 'create' });
    f.records.get(second).biographies = [{ value: 'Отдельная заметка' }];
    await f.refresh(second);
    f.edit({ note: 'Правка' });
    await f.refresh(first);
    await f.refresh(second);
    assert.deepEqual(f.calls, ['create ' + first, 'create ' + second]);
    assert.match(f.store.googleContacts.queue.get(second, person)!.issue!, /Расхождение/);
    assert.equal(f.records.get(second).biographies[0].value, 'Отдельная заметка');
  } finally { await f.stop(); }
});

test('an uncertain Google create result is recovered by marker without a duplicate POST', async () => {
  const f = await setup();
  try {
    await f.login(first);
    f.fault.lost = true;
    f.store.appendEvent(contact(add));
    await f.refresh();
    assert.equal(f.local().google, undefined);
    await f.refresh();
    assert.equal(f.local().google?.[0]?.account, first);
    assert.deepEqual(f.calls, ['create ' + first]);
    assert.equal(sourcePeople(f.store.triage.contactEvents()).length, 1);
  } finally { await f.stop(); }
});
