// /api/me of the tasks app: the person's name and devices, a code for another device, the download and the deletion of their data.
// A person whose access is closed still reaches these: the data are theirs.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from '../errors.ts';
import { json, readBody } from '../body.ts';
import { exportOf } from '../../people/export.ts';
import { peopleConfig } from '../../config.ts';
import type { AccessStore, Person } from '../../people/access.ts';
import type { Spaces } from '../../people/spaces.ts';
import type { ShareOptions } from '../shareroutes.ts';

const bodyOf = async (request: IncomingMessage): Promise<Record<string, unknown>> => {
  try { return JSON.parse((await readBody(request, 4096)).toString('utf8') || '{}') ?? {}; } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
};

export async function me(request: IncomingMessage, response: ServerResponse, rest: string, { access, spaces, share, person, device }: { access: AccessStore; spaces: Spaces; share?: ShareOptions; person: Person; device: string }): Promise<void> {
  const { method } = request;
  if (rest === '' && method === 'GET') {
    json(response, 200, { name: person.name, state: person.state, features: access.featuresOf(person.id) ?? peopleConfig.app.features, bytes: spaces.bytes(person.id), devices: access.devices(person.id).map((item) => ({ ...item, current: item.id === device })) });
    return;
  }
  if (rest === '' && method === 'DELETE') {
    if ((await bodyOf(request)).confirm !== true) throw new HttpError(400, 'Удаление нужно подтвердить');
    share?.hub.forget(person.id); // the tasks they held go back while their name is still known
    share?.reminders.forget(person.id);
    share?.pusher.store.forget(person.id);
    spaces.remove(person.id);
    access.remove(person.id);
    share?.hub.peopleChanged();
    json(response, 200, { ok: true });
    return;
  }
  if (rest === '/export' && method === 'GET') {
    response.writeHead(200, { 'Content-Type': 'application/zip', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="tasks.zip"' });
    for (const part of exportOf(spaces.of(person.id).store)) {
      if (response.destroyed) return;
      if (!response.write(part)) await new Promise<void>((resolve) => { response.once('drain', resolve); response.once('close', resolve); });
    }
    response.end();
    return;
  }
  const own = /^\/devices\/([0-9a-f-]{36})$/.exec(rest);
  if (own && method === 'DELETE') { access.dropDevice(person.id, own[1]!); spaces.hangUp(person.id); json(response, 200, { ok: true }); return; }
  if (person.state !== 'active') throw new HttpError(403, 'Доступ закрыт');
  if (rest === '' && method === 'PUT') { const { name } = access.rename(person.id, (await bodyOf(request)).name); share?.hub.peopleChanged(); json(response, 200, { name }); return; }
  if (rest === '/device-code' && method === 'POST') { json(response, 201, access.deviceCode(person.id)); return; }
  throw new HttpError(404, 'Маршрут не найден');
}
