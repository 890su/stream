// HTTP server: auth (owner and phone tokens), routing to API modules, static files, background workers.
import { PhoneLookup, SOURCE as LOOKUP_SOURCE } from '../contacts/lookup.ts';
import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import type { JournalStore } from '../store/store.ts';
import { captureConfig } from '../config.ts';
import { ownerClientConfig } from './clientconfig.ts';
import { peopleAdmin, type PeopleOptions } from './people-admin.ts';
import { shareRoutes, type ShareOptions } from './shareroutes.ts';
import { HttpError } from './errors.ts';
import { json } from './body.ts';
import { events } from './events.ts';
import { media } from './media.ts';
import { share } from './share.ts';
import { phone } from './phone.ts';
import { CodeBox } from '../phonecodes.ts';
import { viber } from './viber.ts';
import type { SocketFactory } from '../whatsapp/types.ts';
import { whatsappQr } from './whatsapp.ts';
import { telegramUserRoute } from './telegramuser.ts';
import type { TgFactory } from '../telegram/user/types.ts';
import { system, watchSilence } from './system.ts';
import { staticFile } from './static.ts';
import { LiveFeed } from './live.ts';
import type { GoogleOptions } from './google.ts';
import { createMail, type EmailOptions } from './email.ts';
import type { SecretStore } from '../secrets.ts';
import { secretsRoute } from './secrets.ts';
import type { ConnectorSwitches } from '../switches.ts';
import type { OwnerSettings } from '../ownersettings.ts';
import { settingsRoutes } from './settingsroutes.ts';
import { aiRoutes } from './airoutes.ts';
import { recipientsRoute } from './recipients.ts';
import { createConnections, type TriageOptions } from './connectors.ts';
import { createOrders, type OrdersOptions } from './orders.ts';
import { directiveAdded, ownerAnswerOf } from '../tasks/directive.ts';

const bearer = (value: string) => createHash('sha256').update(`Bearer ${value}`).digest();

// phoneToken (optional) opens only /api/phone/*: the Android companion never holds the owner token.
// viberToken (optional) opens only /api/viber/*: the Viber bridge on the agent desktop (deploy/DESKTOP.md).
// telegram.tokens (optional) — one bot token per Telegram account (CONCEPT.md §8.2); the bots run in this process.
// triage (optional) — the task triage (CONCEPT.md §2.8); planner null keeps it off and says why on the System screen.
// whatsapp (optional) — WhatsApp accounts as linked devices in this process (deploy/WHATSAPP.md); session keys in
// <authRoot>/<account>; `factory` replaces Baileys in tests.
// google — the Google Calendar connector (deploy/GOOGLE.md): the owner's Google client, tokens in `dir`; `fetch` in tests.
// secrets (optional) — keys entered on the System screen (src/secrets.ts): the Google client, the bot tokens, the AI
// key, used over .env and applied at once. switches (optional) — connections switched off there (src/switches.ts).
// The connections themselves run in src/server/connectors.ts.
export function createApp({ store, ownerToken, phoneToken, viberToken, telegram, telegramUser, triage, whatsapp, google, email, orders, secrets, switches, settings, people, giving, live: liveFeed }: {
  store: JournalStore; ownerToken: string; phoneToken?: string; viberToken?: string; telegram?: { tokens: Record<string, string>; apiBase?: string };
  triage?: TriageOptions;
  whatsapp?: { accounts: string[]; authRoot: string; factory?: SocketFactory; retryMs?: number };
  telegramUser?: { root: string; factory?: TgFactory; retryMs?: number };
  google?: GoogleOptions;
  email?: EmailOptions; // mailboxes as a channel (CONCEPT.md §8.5, deploy/EMAIL.md)
  orders?: OrdersOptions; // order bots a project can be handled by (CONCEPT.md §2.15); absent — none run
  secrets?: SecretStore;
  switches?: ConnectorSwitches;
  giving?: ShareOptions & { owner: string }; // tasks given both ways and notifications (CONCEPT.md §2.16); `owner` — the owner's user id
  people?: PeopleOptions; // the people of the tasks app (CONCEPT.md §2.16); absent — nobody can be invited
  live?: LiveFeed; // shared with the tasks app hub (main.ts); one is made when absent
  settings?: OwnerSettings; // the owner's settings from the System screen (src/ownersettings.ts)
}) {
  if (!ownerToken || ownerToken.length < captureConfig.min_owner_token_length) throw new Error(`STREAM_OWNER_TOKEN должен содержать минимум ${captureConfig.min_owner_token_length} символа`);
  if (phoneToken !== undefined && phoneToken.length < captureConfig.min_owner_token_length) throw new Error(`STREAM_PHONE_TOKEN должен содержать минимум ${captureConfig.min_owner_token_length} символа`);
  const expected = bearer(ownerToken);
  if (viberToken !== undefined && viberToken.length < captureConfig.min_owner_token_length) throw new Error(`STREAM_VIBER_TOKEN должен содержать минимум ${captureConfig.min_owner_token_length} символа`);
  const expectedPhone = phoneToken === undefined ? undefined : bearer(phoneToken);
  const expectedViber = viberToken === undefined ? undefined : bearer(viberToken);
  const live = liveFeed ?? new LiveFeed();
  const codes = new CodeBox(); // one-time codes from SMS, in memory only (src/phonecodes.ts)
  const connections = createConnections({ store, live, ownerToken, telegram, telegramUser, whatsapp, triage, google, secrets, switches });
  const mail = email ? createMail({ store, live, options: email }) : null;
  const orderBots = orders ? createOrders({ store, live, options: orders, isOn: connections.isOn, partyFor: giving?.orderParty, secret: (name) => secrets?.get(name as never) ?? process.env[name],
    me: (account) => { const session = connections.sessions.find((item) => item.account === account); return { id: session?.me ?? '', name: session?.me ? session.name : '' }; } }) : null;
  for (const [connector, worker] of orderBots?.workers ?? []) giving?.actions?.register(connector, worker);
  const { bots, sessions, whatsappClients, google: googleConnector } = connections;
  // A channel that sends from a device (the phone, the Viber bridge) switched off answers 503: the device keeps its
  // queue and sends it once the channel is on again (both retry on 5xx).
  const deviceOff = (id: string) => { if (!connections.isOn(id)) throw new HttpError(503, `${id === 'viber' ? 'Viber' : 'Телефон'}: канал выключен в «Настройках» — сообщения подождут на устройстве`); };
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      // Google's redirect back after the sign-in carries no owner token: a signed state instead (src/server/google.ts).
      if (url.pathname === '/api/google/callback' && request.method === 'GET') {
        if (!googleConnector) throw new HttpError(409, 'Google не настроен');
        return await googleConnector.callback(response, url);
      }
      if (url.pathname.startsWith('/api/') || (url.pathname === '/share-target' && request.method === 'POST')) {
        const actual = createHash('sha256').update(request.headers.authorization ?? '').digest();
        const isPhonePath = url.pathname.startsWith('/api/phone/');
        const owner = timingSafeEqual(expected, actual);
        const isViberPath = url.pathname.startsWith('/api/viber/');
        const phoneAllowed = isPhonePath && expectedPhone !== undefined && timingSafeEqual(expectedPhone, actual);
        const viberAllowed = isViberPath && expectedViber !== undefined && timingSafeEqual(expectedViber, actual);
        if (!owner && !phoneAllowed && !viberAllowed) {
          response.setHeader('WWW-Authenticate', 'Bearer');
          throw new HttpError(401, isPhonePath ? 'Проверьте токен телефона' : isViberPath ? 'Проверьте токен моста Viber' : 'Введите токен владельца в настройках');
        }
        if (isPhonePath) { deviceOff('android_phone'); return await phone(request, response, url.pathname.slice('/api/phone/'.length), store, live, codes); }
        if (isViberPath) { deviceOff('viber'); return await viber(request, response, url.pathname.slice('/api/viber/'.length), store, live); }
        if (url.pathname === '/api/system' || url.pathname.startsWith('/api/actions/') || url.pathname.startsWith('/api/telegram/')) {
          return await system(request, response, url.pathname.slice('/api/'.length), store, live, { bots, isOn: connections.isOn });
        }
        // The tasks app's people (CONCEPT.md §2.16); the app itself listens elsewhere (src/server/people/app.ts).
        if (people && (url.pathname === '/api/people' || url.pathname.startsWith('/api/people/'))) return await peopleAdmin(request, response, url.pathname.slice('/api/people'.length), { ...people, identityChanged: (connector) => { void orderBots?.workers.get(connector)?.refresh(); } });
        if (giving && await shareRoutes(request, response, url.pathname, giving.owner, giving)) return;
        if (await settingsRoutes(request, response, url.pathname, { switches, settings })) return;
        if (await aiRoutes(request, response, url.pathname, { store, live, connections })) return;
        if (url.pathname === '/api/orders/send' && request.method === 'POST') {
          if (!orderBots) throw new HttpError(409, 'Боты заявок не подключены');
          return await orderBots.route(request, response);
        }
        if (url.pathname === '/api/live' && request.method === 'GET') return live.subscribe(request, response);
        if (url.pathname === '/api/codes' && request.method === 'GET') { response.setHeader('Cache-Control', 'no-store'); return json(response, 200, { codes: codes.list() }); }
        if (url.pathname === '/api/secrets' || url.pathname.startsWith('/api/secrets/')) {
          if (!secrets) throw new HttpError(404, 'Ключи на этом сервере задаются только в .env');
          return await secretsRoute(request, response, url, secrets);
        }
        if (url.pathname === '/api/calendar' || url.pathname.startsWith('/api/calendar/') || url.pathname.startsWith('/api/google/')) {
          if (googleConnector && await googleConnector.route(request, response, url)) return;
          if (url.pathname === '/api/calendar') { json(response, 200, { configured: false, accounts: [], calendars: [], events: [] }); return; }
          if (url.pathname === '/api/google/contacts' && request.method === 'GET') { json(response, 200, { configured: false, accounts: [] }); return; }
          if (url.pathname === '/api/google/connect') throw new HttpError(409, 'Google не настроен: нет STREAM_GOOGLE_CLIENT_ID и STREAM_GOOGLE_CLIENT_SECRET в /srv/stream/.env (deploy/GOOGLE.md)');
        }
        if (url.pathname.startsWith('/api/email/')) {
          if (mail && await mail.route(request, response, url)) return;
          throw new HttpError(404, 'Почта на этом сервере не настроена');
        }
        if (url.pathname === '/api/recipients' && request.method === 'GET') return await recipientsRoute(response, store, sessions);
        if (url.pathname === '/api/events') return await events(request, response, url, store, live, (event) => {
          // A directive tag on a message already triaged, or my answer in words to the AI's question: the session goes to
          // the AI again at once, once per that event (with the answer as my order).
          const on = connections.triage?.canRun && connections.isOn('ai_triage');
          const answered = on ? ownerAnswerOf(store, event) : null;
          const message = answered?.message ?? (on ? directiveAdded(store, event) : null);
          if (message) connections.triage!.rerun(message, event.id, answered ? [answered.answer] : []).catch((error) => console.error('Triage rerun failed', error instanceof Error ? error.message : error));
        }, undefined, giving && ((event) => giving.hub.route(giving.owner, event)));
        // Long-lived records whole — people, counterparties, projects, the owner's dictionaries, task changes and triage results: a new device needs all of them,
        // not just the latest feed page (messages stay paged).
        if (url.pathname === '/api/directory' && request.method === 'GET') {
          json(response, 200, { events: [...store.triage.contactEvents(), ...store.triage.projectEvents(), ...store.triage.dictionaryEvents(), ...store.triage.taskEvents(), ...store.triage.results()] }); return;
        }
        // The one search (CONCEPT.md §5): messages and notes of the whole journal; the device searches the rest itself.
        if (url.pathname === '/api/search' && request.method === 'GET') {
          const q = (url.searchParams.get('q') ?? '').slice(0, 200);
          json(response, 200, store.search.search(q)); return;
        }
        if (url.pathname.startsWith('/api/media/')) return await media(request, response, url.pathname.slice('/api/media/'.length), store, giving && ((id) => giving.hub.media(giving.owner, id)));
        const qr = /^\/api\/whatsapp\/([a-z]{2,8})\/qr$/.exec(url.pathname);
        if (qr && request.method === 'GET') return await whatsappQr(response, whatsappClients.find((client) => client.account === qr[1]));
        const session = /^\/api\/telegram-user\/([a-z]{2,8})\/(qr|password|groups)$/.exec(url.pathname);
        if (session) return await telegramUserRoute(request, response, sessions.find((item) => item.account === session[1]), session[2] as 'qr' | 'password' | 'groups', store);
        if (url.pathname === '/share-target') return await share(request, response, store, live);
        throw new HttpError(404, 'Маршрут не найден');
      }
      if (request.method !== 'GET') throw new HttpError(405, 'Метод не поддерживается');
      if (url.pathname === '/healthz') { json(response, 200, { ok: true }); return; }
      if (url.pathname === '/capture-config.json') {
        json(response, 200, ownerClientConfig({ settings, aiTriage: Boolean(connections.triage) && connections.isOn('ai_triage') })); return;
      }
      const file = await staticFile(url.pathname);
      if (!file) throw new HttpError(404, 'Страница не найдена');
      response.writeHead(200, file.headers); response.end(file.body);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error('Request failed', error instanceof Error ? error.message : 'Unknown error');
      json(response, status, { error: status === 500 ? 'Ошибка сервера. Запись останется в очереди' : (error as Error).message });
    }
  });
  const stopWatching = watchSilence(store, live, () => switches?.off() ?? []);
  const lookup = new PhoneLookup({ store, live, isOn: () => connections.isOn(LOOKUP_SOURCE), askers: () => [
    ...connections.sessions.filter((session) => session.ready).map((session) => ({ channel: 'telegram', asker: { account: session.account,
      ask: async (phone: string) => { const user = await session.findByPhone(phone); return user === undefined ? undefined : user ? { found: true, user_id: user.id, name: user.name } : { found: false }; } } })),
    ...connections.whatsappClients.map((client) => ({ channel: 'whatsapp', asker: { account: client.account,
      ask: async (phone: string) => { const has = await client.hasAccount(phone); return has === undefined ? undefined : { found: has }; } } })),
  ] });
  server.on('listening', () => { lookup.start(); connections.start(); mail?.start(); orderBots?.start(); giving?.actions?.start(); });
  server.on('close', () => { lookup.stop(); stopWatching(); connections.stop(); mail?.stop(); orderBots?.stop(); giving?.actions?.stop(); });
  return server;
}
