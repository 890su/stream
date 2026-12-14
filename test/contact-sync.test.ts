// Verify explicit two-way contact sync against fake People API responses and a temporary journal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { CONTACTS_WRITE } from '../src/google/oauth.ts';
import { compareContact } from '../src/google/contact-sync.ts';
import { sourcePeople } from '../src/contacts/fold.ts';
import { validateEvent } from '../src/contracts/validate.ts';
import { Directory } from '../src/telegram/user/directory.ts';
import { fixture, event } from './helpers.ts';
// @ts-expect-error Buildless PWA module.
import { telegramPeople, chatOwners, jobsOf } from '../web/contactlinks.js';
// @ts-expect-error Buildless PWA module.
import { profileChange } from '../web/contactprofile.js';
// @ts-expect-error Buildless PWA module.
import { foldPeople } from '../web/contacts.js';
// @ts-expect-error Buildless PWA module.
import { personTasks } from '../web/personcard.js';

const email = 'owner@example.org';
const number = '+12025550129';
const source = { resourceName: 'people/c1', metadata: { sources: [{ type: 'CONTACT', id: '1', etag: 'a' }] },
  names: [{ displayName: 'Имя Пример', givenName: 'Имя', familyName: 'Пример' }],
  phoneNumbers: [{ value: number, type: 'mobile' }], organizations: [{ name: 'Фирма', title: 'Автор' }],
  userDefined: [{ key: 'Other', value: 'keep' }] };
const id = randomUUID();
const personEvent = event({ kind: 'contact_change', payload: { ref: { type: 'person', id }, data: {
  contact: { op: 'create', name: 'Тест', phones: [number], addresses: ['Город, дом 1'] } } } });

test('private Telegram profile resolves only an unambiguous exact match, explicit assignments win', async () => {
  const d = new Directory({ invoke: async ({ user_id }) => ({ id: user_id, type: { _: user_id === 3 ? 'userTypeBot' : 'userTypeRegular' },
    phone_number: user_id === 4 ? '' : number.slice(1) }), onUpdate() {}, onError() {}, close: async () => {} });
  d.setMe(2);
  assert.equal(await d.visiblePhone(1), number);
  for (const user of [-1, 2, 3, 4, 777000]) assert.equal(await d.visiblePhone(user), undefined);
  const a = { id: 'a', points: ['tel:' + number] };
  const b = { id: 'b', points: ['tg:1'] };
  const tg = { chat_id: '1', account: 'by', phone: number };
  const owner = (people: any[], recipients: any[]) => chatOwners(telegramPeople(people, recipients)).get('tg:1')?.id;
  assert.equal(owner([a], [tg]), 'a');
  assert.equal(owner([a, b], [tg]), 'b');
  assert.equal(owner([a, { ...a, id: 'b' }], [tg]), undefined);
  assert.equal(owner([a], [tg, { ...tg, account: 'pl', phone: '+12025550130' }]), undefined);
  assert.equal(owner([a], [{ ...tg, group: true }]), undefined);
  assert.deepEqual(a.points, ['tel:' + number]);
});

test('one local profile edit preserves addresses with commas and folds identically in browser and server', () => {
  validateEvent(personEvent);
  const person = sourcePeople([personEvent])[0]!;
  const jobs = [{ name: 'Фирма', title: 'Оператор' }];
  const change = profileChange(person, { ...person, given: 'Тест', family: 'Пример', organizations: jobs });
  assert.deepEqual(change, { name: 'Тест Пример', profile: { given: 'Тест', family: 'Пример', organizations: jobs } });
  const update = event({ kind: 'contact_change', payload: { ref: { type: 'person', id }, data: { contact: { op: 'update', ...change } } } });
  validateEvent(update);
  const people = sourcePeople([personEvent, update]);
  assert.deepEqual(foldPeople([personEvent, update]), people);
  assert.deepEqual(jobsOf(people[0]), jobs);
  assert.throws(() => validateEvent({ ...update, payload: { ...update.payload, data: { contact: { op: 'update', profile: { family: 42 } } } } }));
  const review = compareContact(people[0]!, source, []);
  assert.equal((review.push(['phoneNumbers']).phoneNumbers as any[])[0].type, 'mobile');
  const pulled = review.pull(['organizations', 'names', 'addresses', 'emailAddresses']);
  validateEvent(pulled);
  const updated = sourcePeople([personEvent, update, pulled])[0]!;
  assert.equal(updated.name, 'Имя Пример');
  assert.equal(updated.profile?.family, 'Пример');
  const existing = { ...source, userDefined: [...source.userDefined, { key: 'Telegram', value: '888' }] };
  assert.deepEqual(compareContact(people[0]!, existing, ['123']).push(['userDefined']).userDefined,
    [...existing.userDefined, { key: 'Telegram', value: '123' }]);
});

test('contact tasks include finished correspondence, open roles and cancelled work, never trash', () => {
  const tasks = [{ id: 'a', status: 'done', messages: ['m'] }, { id: 'b', status: 'todo', roles: { members: ['tg:1'] } },
    { id: 'c', status: 'cancelled', messages: ['m'] }, { id: 'd', status: 'done', messages: ['m'], trashed: true }];
  const list = (scope: string) => personTasks({ points: ['tg:1'] }, tasks, [{ key: 'tg:1', views: [{ id: 'm' }] }], scope).map((t: any) => t.id);
  assert.deepEqual(list('active'), ['b']);
  assert.deepEqual(list('done'), ['a']);
  assert.deepEqual(list('all'), ['a', 'b', 'c']);
});

test('Google contact write grant, preview, scope guard, stale source protection, selective write and pull', async () => {
  const patches: any[] = [];
  let version = 'a';
  const f = await fixture({ google: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === 'oauth2.googleapis.com') {
      const payload = Buffer.from(JSON.stringify({ email })).toString('base64url');
      return Response.json({ access_token: 'fixture', refresh_token: 'fixture', expires_in: 3600,
        scope: 'openid email ' + CONTACTS_WRITE, id_token: 'x.' + payload + '.y' });
    }
    if (url.pathname.endsWith('/connections')) return Response.json({ connections: [source], nextSyncToken: 'checkpoint' });
    if (init?.method === 'PATCH') {
      patches.push([url.pathname, url.searchParams.get('updatePersonFields'), JSON.parse(String(init.body))]);
      return Response.json(source);
    }
    return Response.json({ ...source, metadata: { sources: [{ type: 'CONTACT', id: '1', etag: version }] } });
  } } });
  try {
    const api = '/api/google/contacts';
    const connect = await f.request(api + '/connect?access=write');
    const url = new URL((await connect.json() as any).url);
    assert.equal(url.searchParams.get('scope'), 'openid email ' + CONTACTS_WRITE);
    const callback = await fetch(f.base + '/api/google/callback?code=fixture&state=' + url.searchParams.get('state'), { redirect: 'manual' });
    assert.equal(callback.headers.get('location'), '/?google_contacts=ok');
    const path = api + '/accounts/' + encodeURIComponent(email);
    await f.request(path, { method: 'POST' });
    const person = sourcePeople(f.store.triage.contactEvents())[0]!;
    const post = (body: object) => f.request(path + '/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review', person: person.id, identity: '1', telegram: ['123'], fields: [], ...body }) });
    assert.equal((await post({ person: randomUUID() })).status, 404);
    assert.equal((await post({ telegram: ['bad'] })).status, 400);
    const diff = await (await post({})).json() as any;
    assert.equal(diff.writable, true);
    assert.deepEqual(diff.rows.map((r: any) => r.key), ['userDefined']);
    assert.equal(patches.length, 0);
    const push = { action: 'push', version: diff.version, fields: ['userDefined'] };
    version = 'b';
    assert.equal((await post(push)).status, 409);
    assert.equal(patches.length, 0);
    version = 'a';
    assert.equal((await post(push)).status, 200);
    assert.deepEqual(patches, [['/v1/people/c1:updateContact', 'userDefined', { metadata: source.metadata,
      userDefined: [...source.userDefined, { key: 'Telegram', value: '123' }] }]]);
    assert.equal((await post({ ...push, action: 'pull' })).status, 200);
    assert.deepEqual(sourcePeople(f.store.triage.contactEvents())[0]!.telegram, []);
  } finally { await f.stop(); }
});
