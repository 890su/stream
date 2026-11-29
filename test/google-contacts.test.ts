// Exercises read-only Google Contacts sign-in, repeatable imports and directory updates through the HTTP API.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { foldPeople } from '../src/contacts/fold.ts';
import { CONTACTS_SCOPE } from '../src/google/oauth.ts';
import type { GoogleContact } from '../src/google/people.ts';
import { fixture, event } from './helpers.ts';

const PL = 'poland@example.com';
const BY = 'belarus@example.com';
const phone = '+48000123456';
const contact = (id: string, name: string, number = phone): GoogleContact => ({
  resourceName: `people/${id}`, names: [{ displayName: name }], phoneNumbers: [{ canonicalForm: number }],
  metadata: { sources: [{ id, type: 'CONTACT' }] },
});
const stateFor = (body: { url: string }) => new URL(body.url);

test('Google Contacts imports both sides, keeps a manual name, flags duplicates and retains deleted links', async () => {
  const pages = new Map<string, { connections: GoogleContact[]; nextSyncToken: string }>();
  const access = new Map<string, string>();
  const cursors: (string | null)[] = [];
  let calls = 0;
  const f = await fixture({ google: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === 'oauth2.googleapis.com') {
      const form = new URLSearchParams(String(init?.body ?? ''));
      const email = form.get('refresh_token') ?? form.get('code')!;
      const token = `fake-access-${email}`;
      access.set(token, email);
      const payload = Buffer.from(JSON.stringify({ email })).toString('base64url');
      const scope = email === 'denied@example.com' ? 'openid email https://www.googleapis.com/auth/calendar' : `openid email ${CONTACTS_SCOPE}`;
      return Response.json({ access_token: token, refresh_token: email, expires_in: 3600, scope, id_token: `x.${payload}.y` });
    }
    if (url.hostname === 'people.googleapis.com') {
      calls++;
      cursors.push(url.searchParams.get('syncToken'));
      const token = new Headers(init?.headers).get('Authorization')!.slice(7);
      return Response.json(pages.get(access.get(token)!) ?? {});
    }
    return Response.json({ items: [] });
  } } });
  try {
    const api = '/api/google/contacts';
    const accountPath = (email: string) => `${api}/accounts/${encodeURIComponent(email)}`;
    const login = async (email: string, outcome = 'ok') => {
      const connect = await f.request(`${api}/connect`);
      assert.equal(connect.status, 200);
      const url = stateFor(await connect.json() as { url: string });
      assert.equal(url.searchParams.get('scope'), `openid email ${CONTACTS_SCOPE}`);
      assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
      const callback = await fetch(`${f.base}/api/google/callback?code=${email}&state=${url.searchParams.get('state')}`, { redirect: 'manual' });
      assert.equal(callback.headers.get('location'), `/?google_contacts=${outcome}`);
    };
    const post = async (email: string, body: object = {}) => f.request(accountPath(email), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal((await fetch(`${f.base}${api}`)).status, 401);
    assert.equal((await fetch(`${f.base}${api}/connect`)).status, 401);
    await login('denied@example.com', 'scope');
    await login(PL);
    await login(BY);
    assert.equal(calls, 0, 'no reading until a side is chosen');
    const states = await (await f.request(api)).json() as { accounts: { email: string }[] };
    assert.deepEqual(states.accounts.map(({ email }) => email), [BY, PL]);
    const calendar = await (await f.request('/api/calendar')).json() as { accounts: unknown[] };
    assert.deepEqual(calendar.accounts, [], 'contact permission does not link calendars');

    pages.set(PL, { connections: [contact('pl1', 'Анна Пример')], nextSyncToken: 'first-pl' });
    assert.equal((await post(PL, { side: 'pl' })).status, 200);
    assert.equal((await post(BY, { side: 'pl' })).status, 409);
    let [person] = foldPeople(f.store.triage.contactEvents());
    assert.equal(person?.name, 'Анна Пример');
    assert.deepEqual(person?.points, [`tel:${phone}`]);

    const written = event({ ts: new Date(Date.now() + 1).toISOString(), kind: 'contact_change', payload: { ref: { type: 'person', id: person!.id },
      data: { contact: { op: 'update', name: 'Анна из переписки' } } } });
    f.store.appendEvent(written);
    pages.set(BY, { connections: [contact('by1', 'Анна пример BY')], nextSyncToken: 'first-by' });
    assert.equal((await post(BY, { side: 'by' })).status, 200);
    let people = foldPeople(f.store.triage.contactEvents());
    assert.equal(people.length, 1);
    assert.equal(people[0]!.name, 'Анна из переписки');
    assert.deepEqual(people[0]!.google?.map(({ account }) => account), [PL, BY]);

    const count = f.store.triage.contactEvents().length;
    assert.equal((await post(BY)).status, 200);
    assert.equal(f.store.triage.contactEvents().length, count, 'replaying a page does not append an event');
    assert.equal(cursors.at(-1), 'first-by');

    pages.set(PL, { connections: [contact('pl2', 'Повтор из того же аккаунта')], nextSyncToken: 'second-pl' });
    assert.equal((await post(PL)).status, 200);
    people = foldPeople(f.store.triage.contactEvents());
    assert.equal(people.length, 2);
    const duplicate = people.find(({ id }) => id !== person!.id);
    assert.deepEqual(duplicate?.google?.[0]?.duplicates, [person!.id]);

    pages.set(BY, { connections: [{ resourceName: 'people/by1', metadata: { deleted: true } }], nextSyncToken: 'second-by' });
    assert.equal((await post(BY)).status, 200);
    person = foldPeople(f.store.triage.contactEvents()).find(({ id }) => id === person!.id);
    assert.equal(person?.status, 'active');
    assert.equal(person?.google?.find(({ account }) => account === BY)?.deleted, true);
    assert.equal(person?.google?.find(({ account }) => account === PL)?.deleted, false);
    assert.equal((await f.request(accountPath(BY), { method: 'DELETE' })).status, 200);
    assert.equal((await post(BY)).status, 404);
    assert.equal((foldPeople(f.store.triage.contactEvents()).find(({ id }) => id === person!.id))?.name, 'Анна из переписки');
  } finally { await f.stop(); }
});

test('an invalid event rolls back the whole import and its cursor', async () => {
  const f = await fixture();
  try {
    const id = randomUUID();
    const create = event({ kind: 'contact_change', payload: { ref: { type: 'person', id }, data: { contact: { op: 'create', name: 'Пример' } } } });
    const invalid = event({ kind: 'contact_change', payload: { ref: { type: 'person', id }, data: { contact: { op: 'invalid' } } } });
    assert.throws(() => f.store.importGoogleContacts(PL, 'cursor', create.ts, [], [create, invalid]));
    assert.deepEqual(f.store.triage.contactEvents(), []);
    assert.equal(f.store.googleContacts.account(PL).cursor, null);
  } finally { await f.stop(); }
});
