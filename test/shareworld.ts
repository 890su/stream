// Two servers over real HTTP — the owner's and the people's — with a hub and a fake push service (CONCEPT.md §2.16). Made-up people.
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccessStore } from '../src/people/access.ts';
import { Spaces } from '../src/people/spaces.ts';
import { JournalStore } from '../src/store/store.ts';
import { LiveFeed } from '../src/server/live.ts';
import { createPeopleApp } from '../src/server/people/app.ts';
import { createApp } from '../src/server/http.ts';
import { createShare } from '../src/share/setup.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';
import { token as ownerToken } from './helpers.ts';

export type Any = Record<string, any>;
export const taskEvent = (id: string, task: Any, extra: Partial<JournalEvent> = {}): JournalEvent => ({
  id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(), kind: 'task_change', payload: { ref: { type: 'task', id }, data: { task } }, ...extra });
export const textEvent = (text: string, data?: Any): JournalEvent => ({ id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(), kind: 'text', payload: { text, ...(data ? { data } : {}) } });

export interface User {
  id: string; token: string;
  call: (path: string, method?: string, body?: unknown) => Promise<Response>;
  put: (event: JournalEvent) => Promise<{ status: number; body: Any }>;
  change: (task: string, change: Any) => Promise<{ status: number; body: Any }>;
  shared: () => Promise<{ me: string; people: Any[]; tasks: Any[] }>;
}

export async function shareWorld() {
  const dir = mkdtempSync(join(tmpdir(), 'share-'));
  const store = new JournalStore(dir);
  const live = new LiveFeed();
  const access = new AccessStore(join(dir, 'access.db'));
  const spaces = new Spaces(join(dir, 'people'));
  const url = 'https://tasks.example';
  const sent: { to: string; title: string; body: string }[] = [];
  const reply: { value: Record<string, { reply: boolean; sign: boolean }> } = { value: {} }; // the owner's channels for people's answers to clients
  const share = createShare({ access, spaces, url, owner: { store, live }, dataDir: dir, settings: { peopleReply: () => reply.value }, send: async (subscription, payload) => { sent.push({ to: subscription.person, ...JSON.parse(payload) }); } });
  const people = { access, spaces, url };
  const app = createPeopleApp({ ...people, share });
  const main = createApp({ store, ownerToken, people, giving: share, live });
  for (const server of [app, main]) { server.listen(0, '127.0.0.1'); await once(server, 'listening'); }
  const at = (server: typeof app) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  function user(base: string, bearer: string, id: string): User {
    const call: User['call'] = (path, method = 'GET', body) => fetch(base + path, { method, headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': Buffer.isBuffer(body) ? 'image/png' : 'application/json' },
      body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) });
    const put: User['put'] = async (event) => { const answer = await call('/api/events', 'POST', event); return { status: answer.status, body: await answer.json() as Any }; };
    return { id, token: bearer, call, put, change: (task, change) => put(taskEvent(task, { op: 'update', ...change })), shared: async () => await (await call('/api/shared')).json() as Awaited<ReturnType<User['shared']>> };
  }
  const owner = user(at(main), ownerToken, share.owner);
  await owner.call('/api/people/owner', 'PUT', { name: 'Олег' });
  async function person(name: string): Promise<User> {
    const invited = await (await owner.call('/api/people', 'POST', { name })).json() as { id: string; link: string };
    const entered = await (await fetch(`${at(app)}/api/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: invited.link.split('#join=')[1] }) })).json() as { token: string };
    share.pusher.store.setQuiet(invited.id, { on: false, from: '22:00', to: '08:00', tz: 'UTC' });
    subscribe(invited.id);
    return user(at(app), entered.token, invited.id);
  }
  function subscribe(id: string): void {
    share.pusher.store.subscribe(id, { endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') } });
  }
  share.pusher.store.setQuiet(share.owner, { on: false, from: '22:00', to: '08:00', tz: 'UTC' });
  subscribe(share.owner);
  // A task of `from` given to `to`, as the window «Поручить» writes it.
  async function give(from: User, to: User, title = 'Поставить камеру', extra: Any = {}): Promise<string> {
    const id = randomUUID();
    await from.put(taskEvent(id, { op: 'create', title, status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] }, ...extra }));
    const given = await from.change(id, { share: { mode: 'one', client: null }, share_set: [{ user: to.id, state: 'offered' }], roles: { executors: [`user:${to.id}`], controller: 'me' }, status: 'todo' });
    if (given.status !== 201) throw new Error(`not given: ${given.body.error}`);
    return id;
  }
  // What was pushed since the last look.
  async function told(): Promise<string[]> { await share.pusher.flush(); await share.pusher.flush(); return sent.splice(0).map((item) => `${item.to === share.owner ? 'Олег' : access.get(item.to)?.name} ← ${item.title} | ${item.body}`); }
  return { dir, store, live, access, spaces, share, owner, person, give, told, reply,
    async stop() {
      share.reminders.stop();
      share.chats.stop();
      share.pusher.stop();
      for (const server of [app, main]) { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
      spaces.close(); access.close(); share.pusher.store.close(); store.close(); rmSync(dir, { recursive: true, force: true });
    } };
}
export async function world(run: (w: Awaited<ReturnType<typeof shareWorld>>) => Promise<void>): Promise<void> {
  const w = await shareWorld();
  try { await run(w); } finally { await w.stop(); }
}
