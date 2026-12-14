// Puts the giving of tasks together (CONCEPT.md §2.16): the owner and the people as users of one hub, the notifications beside it.
import { join } from 'node:path';
import type { AccessStore } from '../people/access.ts';
import type { Space, Spaces } from '../people/spaces.ts';
import { PushStore } from '../push/store.ts';
import { Pusher, pushKeys } from '../push/pusher.ts';
import { ShareHub } from './hub.ts';

export interface Share { hub: ShareHub; pusher: Pusher; owner: string }

// `send` — a fake push service in tests.
export function createShare({ access, spaces, url, owner, dataDir, send }: { access: AccessStore; spaces: Spaces; url: string; owner: Space; dataDir: string; send?: ConstructorParameters<typeof Pusher>[0]['send'] }): Share {
  const me = access.ownerId();
  const pusher = new Pusher({ store: new PushStore(join(dataDir, 'access.db')), keys: pushKeys(join(dataDir, 'push.json')), subject: url, send });
  const entered = () => access.list().filter((person) => person.state !== 'invited');
  const ownerName = () => access.ownerName() || 'Владелец';
  const hub = new ShareHub({
    space: (user) => (user === me ? owner : access.get(user) ? spaces.of(user) : null),
    users: () => [me, ...entered().map((person) => person.id)],
    nameOf: (user) => (user === me ? ownerName() : access.get(user)?.name ?? 'Бывший участник'),
    ownName: (user) => (user === me ? access.ownerName() : access.get(user)?.name ?? ''),
    // The owner knows everyone, a person — the owner. People know one another through a common project (stage 3).
    acquaintances: (user) => (user === me ? access.list().filter((person) => person.state === 'active').map(({ id, name, contact }) => ({ id, name, contact })) : [{ id: me, name: ownerName() }]),
    tell: (notice) => { if (notice.to === me || access.get(notice.to)?.state === 'active') pusher.tell(notice); },
  });
  hub.start();
  pusher.start();
  return { hub, pusher, owner: me };
}
