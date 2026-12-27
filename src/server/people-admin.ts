// The owner's side of the tasks app (CONCEPT.md §2.16), on the owner's server: /api/people — who is invited, a one-time link to
// send, closing and opening the access, dropping a lost device. Shows no task of anyone: only names, devices and the size of files.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import { peopleConfig } from '../config.ts';
import type { AccessStore } from '../people/access.ts';
import type { Spaces } from '../people/spaces.ts';

export interface PeopleOptions { access: AccessStore; spaces: Spaces; url: string; changed?: () => void; identityChanged?: (connector: string) => void }

export async function peopleAdmin(request: IncomingMessage, response: ServerResponse, rest: string, { access, spaces, url, changed = () => {}, identityChanged }: PeopleOptions): Promise<void> {
  const { method } = request;
  const body = async (): Promise<Record<string, unknown>> => {
    try { return JSON.parse((await readBody(request, 4096)).toString('utf8') || '{}') ?? {}; } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
  };
  // The code stands after `#`: browsers do not send that part to any server, so it is in no log on the way.
  const invitation = ({ person, code, expires_at }: ReturnType<AccessStore['link']>) => ({ id: person.id, name: person.name, link: `${url}/#join=${code}`, expires_at });
  if (rest === '' && method === 'GET') { json(response, 200, { url, owner: access.ownerName(), features: peopleConfig.app.features, people: access.list().map((person) => ({ ...person, bytes: spaces.bytes(person.id), features: access.featuresOf(person.id) })) }); return; }
  if (rest === '' && method === 'POST') { const { name, contact } = await body(); json(response, 201, invitation(access.invite({ name, contact }))); return; }
  // The name people see on what the owner gives them.
  if (rest === '/owner' && method === 'PUT') { const owner = access.setOwnerName((await body()).name); changed(); json(response, 200, { owner }); return; }
  const identity = /^\/([0-9a-f-]{36})\/order-identities\/([a-z][a-z_]{1,30})$/.exec(rest);
  if (identity) {
    if (method === 'GET') { json(response, 200, { telegram_id: access.orderIdentity(identity[1]!, identity[2]!) }); return; }
    if (method === 'PUT') {
      const value = await body();
      if (Object.keys(value).length !== 1 || !Object.hasOwn(value, 'telegram_id')) throw new HttpError(400, 'Укажите только telegram_id');
      const telegram_id = access.linkOrderIdentity(identity[1]!, identity[2]!, value.telegram_id);
      identityChanged?.(identity[2]!); changed(); json(response, 200, { telegram_id }); return;
    }
    throw new HttpError(405, 'Метод не поддерживается');
  }
  const match = /^\/([0-9a-f-]{36})(?:\/(link|state|features|devices\/([0-9a-f-]{36})))?$/.exec(rest);
  if (!match) throw new HttpError(404, 'Маршрут не найден');
  const [, id, action, device] = match as unknown as [string, string, string | undefined, string | undefined];
  if (action === 'link' && method === 'POST') { json(response, 201, invitation(access.link(id))); return; }
  // What the person's app has (design 2026-12-25-tasks-app-manager): null — the app's set.
  if (action === 'features' && method === 'PUT') { json(response, 200, { features: access.setFeatures(id, (await body()).features ?? null) }); return; }
  if (action === 'state' && method === 'POST') {
    const person = access.setState(id, (await body()).state);
    if (person.state === 'closed') spaces.hangUp(id);
    changed();
    json(response, 200, person);
    return;
  }
  if (device && method === 'DELETE') { access.dropDevice(id, device); spaces.hangUp(id); json(response, 200, { ok: true }); return; }
  if (!action && method === 'DELETE') {
    // Only an invitation nobody used: a person who came in deletes their data themselves.
    if (access.get(id)?.state !== 'invited' || access.devices(id).length) throw new HttpError(409, 'Человек уже пользуется приложением. Можно закрыть доступ');
    access.remove(id);
    json(response, 200, { ok: true });
    return;
  }
  throw new HttpError(404, 'Маршрут не найден');
}
