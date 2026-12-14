// The entrance of the tasks app (CONCEPT.md §2.16): a server of its own, on its own port, for invited people. It has no route of
// the owner and no reference to the owner's journal — only the access store and the people's spaces.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { HttpError } from '../errors.ts';
import { json, readBody } from '../body.ts';
import { events } from '../events.ts';
import { media } from '../media.ts';
import { staticFile } from '../static.ts';
import { peopleClientConfig } from '../clientconfig.ts';
import { peopleConfig } from '../../config.ts';
import type { AccessStore } from '../../people/access.ts';
import type { Spaces } from '../../people/spaces.ts';
import { guardEvent } from './guard.ts';
import { shareRoutes, type ShareOptions } from '../shareroutes.ts';
import { me } from './me.ts';

export interface PeopleApp { access: AccessStore; spaces: Spaces; share?: ShareOptions }

// Behind the tunnel every connection comes from loopback; Cloudflare names the real address. The port is published on
// loopback only (deploy/docker-compose.yml), so nobody else can set this header.
const addressOf = (request: IncomingMessage) => String(request.headers['cf-connecting-ip'] ?? request.socket.remoteAddress ?? '');

export function createPeopleApp({ access, spaces, share }: PeopleApp): Server {
  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const path = url.pathname;
      if (path.startsWith('/api/')) {
        if (path === '/api/join' && request.method === 'POST') {
          let body: { code?: unknown };
          try { body = JSON.parse((await readBody(request, 1024)).toString('utf8')) ?? {}; } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
          const { person, token } = access.join(body.code, { address: addressOf(request), agent: request.headers['user-agent'] });
          share?.hub.watch(person.id);
          share?.hub.peopleChanged();
          json(response, 201, { token, id: person.id, name: person.name });
          return;
        }
        const entered = access.auth(request.headers.authorization);
        if (!entered) { response.setHeader('WWW-Authenticate', 'Bearer'); throw new HttpError(401, 'Войдите по ссылке или коду'); }
        const { person } = entered;
        if (path === '/api/me' || path.startsWith('/api/me/')) return await me(request, response, path.slice('/api/me'.length), { access, spaces, share, ...entered });
        if (person.state !== 'active') throw new HttpError(403, 'Доступ закрыт');
        const { store, live } = spaces.of(person.id);
        if (share && await shareRoutes(request, response, path, person.id, share)) return;
        if (path === '/api/live' && request.method === 'GET') return live.subscribe(request, response);
        if (path === '/api/events') return await events(request, response, url, store, live, undefined, guardEvent, share && ((event) => share.hub.route(person.id, event)));
        if (path === '/api/directory' && request.method === 'GET') {
          json(response, 200, { events: [...store.triage.contactEvents(), ...store.triage.projectEvents(), ...store.triage.dictionaryEvents(), ...store.triage.taskEvents()] });
          return;
        }
        if (path.startsWith('/api/media/')) {
          if (request.method === 'PUT' && store.mediaBytes() >= peopleConfig.max_bytes_per_person) throw new HttpError(413, 'Место для файлов закончилось');
          return await media(request, response, path.slice('/api/media/'.length), store, share && ((id) => share.hub.media(person.id, id)));
        }
        throw new HttpError(404, 'Маршрут не найден');
      }
      if (request.method !== 'GET') throw new HttpError(405, 'Метод не поддерживается');
      if (path === '/healthz') { json(response, 200, { ok: true }); return; }
      if (path === '/capture-config.json') { json(response, 200, peopleClientConfig()); return; }
      const file = await staticFile(path, peopleConfig.app.title);
      if (!file) throw new HttpError(404, 'Страница не найдена');
      response.writeHead(200, file.headers); response.end(file.body);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error('People request failed', error instanceof Error ? error.message : 'Unknown error');
      if (response.headersSent) { response.destroy(); return; }
      json(response, status, { error: status === 500 ? 'Ошибка сервера. Запись останется в очереди' : (error as Error).message });
    }
  });
}
