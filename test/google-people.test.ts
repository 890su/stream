// Tests Google Contacts pagination, tombstones and recovery with fictional provider responses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readContactChanges } from '../src/google/people.ts';
import type { Fetch } from '../src/google/oauth.ts';

function fakePeople(...responses: Response[]) {
  const requests: { url: URL; auth: string | null }[] = [];
  const fetch: Fetch = async (input, init) => {
    requests.push({ url: new URL(String(input)), auth: new Headers(init?.headers).get('Authorization') });
    const response = responses.shift();
    assert.ok(response, 'unexpected request');
    return response;
  };
  return { fetch, requests };
}

test('asks only for stored contacts and reads every page before advancing the sync token', async () => {
  const anna = { resourceName: 'people/alpha', names: [{ displayName: 'Анна Пример' }] };
  const boris = { resourceName: 'people/beta', names: [{ displayName: 'Борис Пример' }] };
  const google = fakePeople(Response.json({ connections: [anna], nextPageToken: 'page-2' }),
    Response.json({ connections: [boris], nextSyncToken: 'incremental-1' }));
  assert.deepEqual(await readContactChanges(google.fetch, 'fake-token'), {
    contacts: [anna, boris], syncToken: 'incremental-1', full: true,
  });
  const [first, second] = google.requests;
  assert.equal(first!.auth, 'Bearer fake-token');
  assert.equal(first!.url.href.split('?')[0], 'https://people.googleapis.com/v1/people/me/connections');
  assert.equal(first!.url.searchParams.get('sources'), 'READ_SOURCE_TYPE_CONTACT');
  assert.equal(first!.url.searchParams.get('requestSyncToken'), 'true');
  assert.ok(first!.url.searchParams.get('personFields')?.split(',').includes('metadata'));
  assert.equal(second!.url.searchParams.get('pageToken'), 'page-2');
  second!.url.searchParams.delete('pageToken');
  assert.equal(second!.url.href, first!.url.href);
});

test('keeps deletion notices in the changes, with the same sync token on every page', async () => {
  const deleted = { resourceName: 'people/alpha', metadata: { deleted: true } };
  const google = fakePeople(Response.json({ connections: [deleted], nextPageToken: 'page-2' }),
    Response.json({ nextSyncToken: 'new' }));
  assert.deepEqual(await readContactChanges(google.fetch, 'fake-token', 'old'), {
    contacts: [deleted], syncToken: 'new', full: false,
  });
  assert.deepEqual(google.requests.map(({ url }) => url.searchParams.get('syncToken')), ['old', 'old']);
});

test('discards an interrupted change set and restarts from a full read when its token expires', async () => {
  const google = fakePeople(Response.json({ connections: [{ resourceName: 'people/old' }], nextPageToken: 'page-2' }),
    new Response(null, { status: 410 }),
    Response.json({ connections: [{ resourceName: 'people/current' }], nextSyncToken: 'new' }));
  assert.deepEqual(await readContactChanges(google.fetch, 'fake-token', 'expired'), {
    contacts: [{ resourceName: 'people/current' }], syncToken: 'new', full: true,
  });
  assert.equal(google.requests[2]!.url.searchParams.get('syncToken'), null);
  assert.equal(google.requests[2]!.url.searchParams.get('pageToken'), null);
});

test('rejects a failed or malformed page without publishing a partial result', async () => {
  const first = () => Response.json({ connections: [{ resourceName: 'people/alpha' }], nextPageToken: 'page-2' });
  await assert.rejects(readContactChanges(fakePeople(first(), new Response(null, { status: 429 })).fetch, 'fake-token'), /429/);
  await assert.rejects(readContactChanges(fakePeople(first(), Response.json({ connections: [{}] })).fetch, 'fake-token'), /неверный формат/);
  await assert.rejects(readContactChanges(fakePeople(Response.json({})).fetch, 'fake-token'), /нет новой отметки/);
  await assert.rejects(readContactChanges(fakePeople(first(), first()).fetch, 'fake-token'), /страница повторилась/);
});
