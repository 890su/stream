// Puts the giving of tasks together (CONCEPT.md §2.16): the owner and the people as users of one hub, the notifications beside it.
import { join } from 'node:path';
import type { AccessStore } from '../people/access.ts';
import type { Space, Spaces } from '../people/spaces.ts';
import { PushStore } from '../push/store.ts';
import { Pusher, pushKeys } from '../push/pusher.ts';
import { Reminders } from '../push/reminders.ts';
import { ChatNotices } from '../push/chatnotices.ts';
import { ShareHub } from './hub.ts';
import type { PeopleReply } from '../ownersettings.ts';
import { TaskActions } from '../taskactions/service.ts';

export interface Share { hub: ShareHub; pusher: Pusher; reminders: Reminders; chats: ChatNotices; owner: string; actions: TaskActions; orderParty(id: number, connector: string): string | null }

// `send` — a fake push service in tests.
export function createShare({ access, spaces, url, owner, dataDir, send, settings }: { access: AccessStore; spaces: Spaces; url: string; owner: Space; dataDir: string; send?: ConstructorParameters<typeof Pusher>[0]['send']; settings?: { peopleReply(): PeopleReply } }): Share {
  const me = access.ownerId();
  const pusher = new Pusher({ store: new PushStore(join(dataDir, 'access.db')), keys: pushKeys(join(dataDir, 'push.json')), subject: url, send });
  const zoneOf = (user: string) => pusher.store.quiet(user).tz;
  owner.store.zone = () => zoneOf(me);
  spaces.zoneOf = zoneOf;
  const entered = () => access.list().filter((person) => person.state !== 'invited');
  const ownerName = () => access.ownerName() || 'Владелец';
  const hub = new ShareHub({
    space: (user) => (user === me ? owner : access.get(user) ? spaces.of(user) : null),
    users: () => [me, ...entered().map((person) => person.id)],
    nameOf: (user) => (user === me ? ownerName() : access.get(user)?.name ?? 'Бывший участник'),
    ownName: (user) => (user === me ? access.ownerName() : access.get(user)?.name ?? ''),
    // The owner knows everyone, a person — the owner. People know one another through a common project (stage 3).
    acquaintances: (user) => (user === me ? access.list().filter((person) => person.state === 'active').map(({ id, name, contact }) => ({ id, name, contact })) : [{ id: me, name: ownerName() }]),
    zoneOf,
    tell: (notice) => { if (notice.to === me || access.get(notice.to)?.state === 'active') pusher.tell(notice); },
    ringsChats: (user) => user === me, // the owner's people's comments ring as chats (ChatNotices below)
    peopleReply: () => settings?.peopleReply() ?? {}, // through which channels people answer clients
  });
  hub.start();
  const actions = new TaskActions({ hub, owner: me, active: (user) => user === me || access.get(user)?.state === 'active',
    name: (user) => user === me ? ownerName() : access.get(user)?.name ?? '', identity: (user, connector) => access.orderIdentity(user, connector),
    journals: () => [owner.store, ...entered().map((person) => spaces.of(person.id).store)] });
  pusher.start();
  const reminders = new Reminders({ store: pusher.store, space: (user) => (user === me ? owner : access.get(user) ? spaces.of(user) : null), task: (user, id) => hub.taskOf(user, id), tell: (notice) => pusher.tell(notice),
    users: () => [me, ...access.list().filter((person) => person.state === 'active').map((person) => person.id)] });
  reminders.start();
  // New messages of the owner's private chats (the people's apps have no chats).
  const chats = new ChatNotices({ store: owner.store, live: owner.live, quiet: () => pusher.store.quiet(me), send: (notice) => pusher.tell({ to: me, ...notice }), cancel: (id) => pusher.store.cancelMessage(me, id) });
  chats.start();
  return { hub, pusher, reminders, chats, owner: me, actions, orderParty: (id, connector) => {
    const user = access.orderUser(id, connector); return user === me ? 'me' : user ? `user:${user}` : null;
  } };
}
