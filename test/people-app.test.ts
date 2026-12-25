import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccessStore } from '../src/people/access.ts';
import { Spaces } from '../src/people/spaces.ts';
import { JournalStore } from '../src/store/store.ts';
import { createPeopleApp } from '../src/server/people/app.ts';
import { createApp } from '../src/server/http.ts';
import { event, readUntil, token as ownerToken } from './helpers.ts';

// The tasks app of invited people (CONCEPT.md §2.16) over real HTTP, beside the owner's server. Made-up people and tasks.
const TASK = '7a000000-0000-4000-8000-000000000001';
const task = (title: string, extra = {}) => event({ kind: 'task_change', payload: { ref: { type: 'task', id: TASK }, data: { task: { op: 'create', title, status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] }, ...extra } } } });

async function world(run: (w: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  const w = await setup();
  try { await run(w); } finally { await w.stop(); }
}
async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'people-'));
  const store = new JournalStore(dir);
  const access = new AccessStore(join(dir, 'access.db'));
  const spaces = new Spaces(join(dir, 'people'));
  const app = createPeopleApp({ access, spaces });
  const owner = createApp({ store, ownerToken, people: { access, spaces, url: 'https://tasks.example' } });
  for (const server of [app, owner]) { server.listen(0, '127.0.0.1'); await once(server, 'listening'); }
  const at = (server: typeof app) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (base: string, bearer: string | null) => (path: string, method = 'GET', body?: unknown) => fetch(base + path, { method,
    headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...(body !== undefined && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : { 'Content-Type': 'image/png' }) },
    body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) });
  const asOwner = call(at(owner), ownerToken);
  const anyone = call(at(app), null);
  async function person(name: string) {
    const invited = await (await asOwner('/api/people', 'POST', { name })).json() as { id: string; link: string };
    const entered = await (await anyone('/api/join', 'POST', { code: invited.link.split('#join=')[1] })).json() as { token: string };
    return { id: invited.id, token: entered.token, link: invited.link, call: call(at(app), entered.token) };
  }
  return { dir, access, spaces, store, asOwner, anyone, person, base: at(app), ownerOn: call(at(app), ownerToken), personOnOwner: (bearer: string) => call(at(owner), bearer),
    async stop() {
      for (const server of [app, owner]) { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
      spaces.close(); access.close(); store.close(); rmSync(dir, { recursive: true, force: true });
    } };
}

test('each has a journal of their own: two people and the owner do not see one another', () => world(async (w) => {
  const [anna, petr] = [await w.person('Анна'), await w.person('Пётр')];
  assert.match(anna.link, /^https:\/\/tasks\.example\/#join=[\w-]{32}$/);
  assert.equal((await anna.call('/api/events', 'POST', task('Дело Анны'))).status, 201);
  assert.equal((await petr.call('/api/events', 'POST', task('Дело Петра'))).status, 201); // the same task id: another journal
  assert.equal((await w.asOwner('/api/events', 'POST', task('Дело владельца'))).status, 201);
  for (const [who, own] of [[anna.call, 'Дело Анны'], [petr.call, 'Дело Петра'], [w.asOwner, 'Дело владельца']] as const) {
    for (const path of ['/api/events', '/api/directory']) {
      const text = await (await who(path)).text();
      assert.deepEqual(['Дело Анны', 'Дело Петра', 'Дело владельца'].filter((title) => text.includes(title)), [own], path);
    }
  }
  // The owner's list of people says who and from what, not what they do.
  const listed = await (await w.asOwner('/api/people')).text();
  assert.ok(listed.includes('Анна') && !listed.includes('Дело'));
}));

test('keys do not fit the other door, and the owner\'s routes are not at this one', () => world(async (w) => {
  const anna = await w.person('Анна');
  assert.equal((await w.ownerOn('/api/events')).status, 401, 'the owner token is nobody here');
  assert.equal((await w.personOnOwner(anna.token)('/api/events')).status, 401);
  assert.equal((await w.anyone('/api/events')).status, 401);
  // Every route the owner's server names in its code, asked at the people's door.
  const source = ['http', 'system', 'connectors'].map((name) => readFileSync(`src/server/${name}.ts`, 'utf8')).join('\n');
  const shared = new Set(['/api/events', '/api/directory', '/api/live', '/api/media/']);
  const routes = [...new Set([...source.matchAll(/'(\/api\/[a-z0-9/_-]+)'/g)].map((match) => match[1]!))].filter((path) => !shared.has(path));
  assert.ok(routes.length > 15, String(routes.length));
  for (const path of routes) for (const method of ['GET', 'POST']) assert.equal((await anna.call(path, method, method === 'POST' ? {} : undefined)).status, 404, `${method} ${path}`);
  assert.equal((await anna.call('/share-target', 'POST', {})).status, 405);
}));

test('only tasks, notes and their dictionaries in one\'s own name are written', () => world(async (w) => {
  const anna = await w.person('Анна');
  const refused = [
    event({ author: 'contact:tg:by:1' }), event({ author: 'system', source: 'system' }), event({ source: 'telegram' }),
    event({ payload: { text: 'x', data: { outbound: { connector: 'telegram_by', chat_id: '1' } } } }),
    event({ kind: 'task_change', payload: { ref: { type: 'task', id: TASK }, data: { task: { op: 'create', title: 'x', remote: { connector: 'orders_by', id: 1, number: 'Б-1', status: 'open' } } } } }),
  ];
  for (const item of refused) assert.ok([400, 403].includes((await anna.call('/api/events', 'POST', item)).status), JSON.stringify(item.payload));
  assert.equal((await anna.call('/api/events', 'POST', event())).status, 201);
  assert.equal((await (await anna.call('/api/events')).json() as { events: unknown[] }).events.length, 1);
}));

test('the app\'s settings tell which parts are on and nothing of the owner', () => world(async (w) => {
  const config = await (await w.anyone('/capture-config.json')).json() as Record<string, any>;
  assert.deepEqual(config.app, { title: 'Задачи', features: ['focus', 'calendar', 'own_tasks'], signin: 'link' });
  assert.deepEqual([config.order_bots, config.telegram.accounts, config.channel_looks], [[], {}, {}]);
  const page = await (await w.anyone('/')).text();
  assert.match(page, /<title>Задачи<\/title>/);
  assert.equal((await (await w.anyone('/manifest.json')).json() as { short_name: string }).short_name, 'Задачи');
  const own = await (await w.asOwner('/capture-config.json')).json() as Record<string, unknown>;
  assert.equal(own.app, undefined, 'Stream is as it was');
}));

test('the owner sets what a person\'s app has; the person learns it from /api/me', () => world(async (w) => {
  const anna = await w.person('Анна');
  const features = async () => (await (await anna.call('/api/me')).json() as { features: string[] }).features;
  assert.deepEqual(await features(), ['focus', 'calendar', 'own_tasks'], 'the app\'s set at first');
  const put = await w.asOwner(`/api/people/${anna.id}/features`, 'PUT', { features: ['calendar'] });
  assert.deepEqual([put.status, await put.json()], [200, { features: ['calendar'] }]);
  assert.deepEqual(await features(), ['calendar']);
  assert.equal((await w.asOwner(`/api/people/${anna.id}/features`, 'PUT', { features: ['chat'] })).status, 422);
  const list = await (await w.asOwner('/api/people')).json() as { people: { id: string; features: string[] | null }[] };
  assert.deepEqual(list.people.find((item) => item.id === anna.id)!.features, ['calendar']);
}));

test('closing the access ends the live feed and everything but one\'s own data', () => world(async (w) => {
  const anna = await w.person('Анна');
  await anna.call('/api/events', 'POST', task('Дело Анны'));
  const live = await anna.call('/api/live');
  const ended = readUntil(live, () => false, 5000);
  assert.equal((await w.asOwner(`/api/people/${anna.id}/state`, 'POST', { state: 'closed' })).status, 200);
  const started = Date.now();
  await ended;
  assert.ok(Date.now() - started < 3000, 'the connection was cut, not waited out');
  for (const path of ['/api/events', '/api/directory', '/api/live']) assert.equal((await anna.call(path)).status, 403);
  assert.equal((await anna.call('/api/me/device-code', 'POST', {})).status, 403);
  assert.equal((await (await anna.call('/api/me')).json() as { state: string }).state, 'closed');
  assert.equal((await anna.call('/api/me/export')).status, 200);
  await w.asOwner(`/api/people/${anna.id}/state`, 'POST', { state: 'active' });
  assert.ok((await (await anna.call('/api/directory')).text()).includes('Дело Анны'), 'opened again, all is there');
}));

test('a second device by a code; a lost one is dropped; the name is one\'s own', () => world(async (w) => {
  const anna = await w.person('Анна');
  const { code } = await (await anna.call('/api/me/device-code', 'POST', {})).json() as { code: string };
  assert.equal((await w.anyone('/api/join', 'POST', { code })).status, 201);
  const { devices } = await (await anna.call('/api/me')).json() as { devices: { id: string; current: boolean }[] };
  assert.deepEqual(devices.map((item) => item.current), [true, false]);
  assert.equal((await w.asOwner(`/api/people/${anna.id}/devices/${devices[0]!.id}`, 'DELETE')).status, 200);
  assert.equal((await anna.call('/api/me')).status, 401);
  assert.equal((await w.asOwner(`/api/people/${anna.id}`, 'DELETE')).status, 409, 'who came in deletes their data themselves');
}));

test('the data are downloaded as an archive and deleted for good', () => world(async (w) => {
  const anna = await w.person('Анна');
  const bytes = Buffer.from('not really a picture');
  const id = createHash('sha256').update(bytes).digest('hex');
  assert.equal((await anna.call(`/api/media/${id}`, 'PUT', bytes)).status, 201);
  await anna.call('/api/events', 'POST', event({ kind: 'photo', payload: { text: 'Фото', media: [{ media_id: id, mime: 'image/png' }] } }));
  await anna.call('/api/events', 'POST', task('=1+1 «дело»; с "кавычками"'));
  const archive = Buffer.from(await (await anna.call('/api/me/export')).arrayBuffer());
  const text = archive.toString('utf8');
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  for (const name of ['задачи.csv', 'журнал.json', `файлы/${id}.png`]) assert.equal(text.split(name).length, 3, `${name}: in its head and in the list`);
  assert.ok(text.includes(`"'=1+1 «дело»; с ""кавычками"""`), 'a title is never a formula');
  assert.ok(archive.includes(bytes));
  assert.equal((await anna.call('/api/me', 'DELETE', {})).status, 400, 'needs a word');
  assert.ok(existsSync(join(w.dir, 'people', anna.id)));
  assert.equal((await anna.call('/api/me', 'DELETE', { confirm: true })).status, 200);
  assert.ok(!existsSync(join(w.dir, 'people', anna.id)));
  assert.equal((await anna.call('/api/me')).status, 401);
}));

test('the nightly copy holds the access and every journal; a copy opens as data', () => world(async (w) => {
  const anna = await w.person('Анна');
  await anna.call('/api/events', 'POST', task('Дело Анны'));
  const backups = join(w.dir, 'backups');
  // The server keeps running, as at night.
  const said = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/backup.ts', backups], { env: { ...process.env, DATA_DIR: w.dir }, encoding: 'utf8' });
  assert.match(said, /people: 1/);
  const copy = join(backups, readdirSync(backups)[0]!);
  const access = new AccessStore(join(copy, 'access.db'));
  const spaces = new Spaces(join(copy, 'people'));
  try {
    assert.equal(access.auth(`Bearer ${anna.token}`)!.person.name, 'Анна');
    assert.equal(spaces.of(anna.id).store.triage.taskEvents().length, 1);
  } finally { spaces.close(); access.close(); }
}));
