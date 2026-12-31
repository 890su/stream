// Handles signed Google sign-in and routes for Calendar and Contacts.
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from './live.ts';
import { googleConfig } from '../config.ts';
import { GoogleAccounts, authUrl, checkState, exchangeCode, signState, stateNonce, type Fetch } from '../google/oauth.ts';
import { CalendarPoller } from '../google/calendar.ts';
import { CalendarWriter, GoogleError, eventProblem, type EventInput } from '../google/calendarwrite.ts';
import { StreamCalendar } from '../google/streamcalendar.ts';
import { TasksClient } from '../google/gtasks.ts';
import { GoogleTasks } from '../google/googletasks.ts';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import { stateChanged } from './system.ts';
import { createGoogleContacts } from './google-contacts.ts';

// The Google Calendar connector's routes (docs/plans/2026-11-20-google-calendar-design.md, stage 1):
// /api/google/connect — the sign-in URL (owner token); /api/google/callback — Google's redirect back (no owner token:
// a signed state instead); /api/calendar — the linked accounts, their calendars and the events for «План»;
// /api/google/calendars — show or hide a calendar; /api/google/accounts/<email> DELETE — forget an account.
// Without the owner's Google client (entered on the System screen, or in .env) the connector is off and says so; the
// client entered while the server runs turns it on at once (`reconfigure`).

export const GOOGLE_SOURCE = 'google_calendar';
export type GoogleOptions = { clientId?: string; clientSecret?: string; credentials?: () => { clientId?: string; clientSecret?: string }; enabled?: () => boolean; publicUrl?: string; dir: string; fetch?: Fetch };

export function createGoogle({ store, live, ownerToken, options }: { store: JournalStore; live: LiveFeed; ownerToken: string; options: GoogleOptions }) {
  const { publicUrl = 'https://stream.sekond.pl', dir } = options;
  const fetch = options.fetch ?? globalThis.fetch;
  const credentials = () => {
    const given = options.credentials?.() ?? { clientId: options.clientId, clientSecret: options.clientSecret };
    return { clientId: given.clientId ?? '', clientSecret: given.clientSecret ?? '' };
  };
  const isConfigured = () => { const { clientId, clientSecret } = credentials(); return Boolean(clientId && clientSecret); };
  const redirectUri = `${publicUrl.replace(/\/$/, '')}/api/google/callback`;
  const key = createHash('sha256').update(`google-state|${ownerToken}`).digest('base64url'); // never leaves the server
  const accounts = new GoogleAccounts(dir, { credentials, fetch });
  const contactAccounts = new GoogleAccounts(join(dir, 'contacts'), { credentials, fetch });
  const contacts = createGoogleContacts({ store, live, accounts: contactAccounts, fetch, configured: isConfigured, pollSeconds: googleConfig.contacts_poll_s });
  const health = (state: 'ok' | 'login_required' | 'error', detail: string | null) => {
    const previous = store.status.pulse(GOOGLE_SOURCE, state, detail, {}, new Date().toISOString());
    stateChanged(store, live, GOOGLE_SOURCE, state, previous, detail);
  };
  const issued = new Map<string, { until: number; contacts: boolean; write: boolean }>(); // one-use nonces bind the requested Google scope
  const writer = new CalendarWriter({ accounts, fetch });
  // The «Stream» calendar ⇄ my tasks (stage 2): a round after every reading of the calendars.
  // Google Tasks ⇄ my tasks without a time (docs/plans/2026-12-31-google-tasks-design.md): its round first, so the calendar
  // knows whether the untimed tasks are Google Tasks' (then only the tasks with a time are events).
  let poller: CalendarPoller;
  let googleTasks: GoogleTasks;
  const streamCalendar = new StreamCalendar({ store, live, accounts, writer, calendars: () => poller.calendars(), dir, title: googleConfig.stream_calendar, timeZone: googleConfig.time_zone,
    untimed: () => !googleTasks.on() });
  googleTasks = new GoogleTasks({ store, live, accounts, client: new TasksClient({ accounts, fetch }), dir, timeZone: googleConfig.time_zone, preferred: () => streamCalendar.account() });
  const rounds = async () => {
    try { await googleTasks.run(); } catch (error) { console.error('Google Tasks: round failed —', error instanceof Error ? error.name : 'error'); }
    await streamCalendar.run();
  };
  poller = new CalendarPoller({ accounts, fetch, config: googleConfig, dir, onHealth: health, afterPoll: rounds });

  // A line in the feed about an event the owner changed from the plan (Google keeps its own history; this keeps ours).
  const note = (text: string) => {
    const result = store.appendEvent({ id: randomUUID(), schema_version: 1, source: GOOGLE_SOURCE, author: 'system', ts: new Date().toISOString(), kind: 'text', payload: { text } });
    if (result.created) live.publish(result.event);
  };
  // The calendar an event of the plan is in, when the owner may change it.
  const writable = (id: string) => {
    const calendar = poller.calendars().find((item) => item.id === id);
    if (!calendar) throw new HttpError(404, 'Календарь не найден — обновите план');
    if (!calendar.writable) throw new HttpError(403, 'Этот календарь только для чтения');
    return calendar;
  };
  const google = async <T>(work: () => Promise<T>): Promise<T> => {
    try { return await work(); }
    catch (error) { throw error instanceof GoogleError ? new HttpError(502, `Google не принял изменение (${error.status})`) : error; }
  };

  // Google's redirect back after the sign-in.
  // The owner arrives here in the browser: always a redirect back to Stream with the outcome, never an error page.
  async function callback(response: ServerResponse, url: URL): Promise<void> {
    const { clientId, clientSecret } = credentials();
    const state = url.searchParams.get('state') ?? '';
    const nonce = stateNonce(state);
    const grant = checkState(key, state) && nonce !== null ? issued.get(nonce) : undefined;
    if (grant && nonce) issued.delete(nonce);
    const back = (result: string) => { response.writeHead(302, { Location: `/?${grant?.contacts ? 'google_contacts' : 'google'}=${result}` }); response.end(); };
    if (!isConfigured()) { back('error'); return; }
    if (!grant) { back('expired'); return; }
    const code = url.searchParams.get('code');
    let result = 'ok';
    if (!code) result = 'error';
    else {
      try {
        const tokens = await exchangeCode({ code, clientId, clientSecret, redirectUri, fetch, contacts: grant.contacts, write: grant.write });
        if (grant.contacts) {
          contactAccounts.save(tokens.email, tokens.refresh_token, grant.write);
          void contacts.linked(tokens.email);
        } else {
          accounts.save(tokens.email, tokens.refresh_token, false, tokens.tasks);
          console.log('Google: account linked');
          poller.refresh();
        }
      } catch (error) {
        if (!grant.contacts) console.error('Google: linking failed —', error instanceof Error ? error.message.slice(0, 120) : 'error');
        result = (error as { code?: string }).code === 'scope' ? 'scope' : 'error';
      }
    }
    back(result);
  }

  // The routes behind the owner token. True when the path was ours.
  async function route(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean> {
    const contactsGrant = url.pathname === '/api/google/contacts/connect';
    if ((url.pathname === '/api/google/connect' || contactsGrant) && request.method === 'GET') {
      if (!isConfigured()) throw new HttpError(409, 'Google не настроен: введите Client ID и Client secret в «Настройках» (deploy/GOOGLE.md)');
      const { clientId } = credentials();
      const now = Date.now();
      for (const [nonce, { until }] of issued) if (until < now) issued.delete(nonce);
      const state = signState(key, now);
      const write = contactsGrant && url.searchParams.get('access') === 'write';
      issued.set(stateNonce(state)!, { until: now + 10 * 60_000, contacts: contactsGrant, write });
      json(response, 200, { url: authUrl({ clientId, redirectUri, state, contacts: contactsGrant, write }) });
      return true;
    }
    if (url.pathname === '/api/calendar' && request.method === 'GET') {
      const now = Date.now();
      const from = url.searchParams.get('from') ?? new Date(now - (googleConfig.past_days ?? 1) * 86_400_000).toISOString();
      const to = url.searchParams.get('to') ?? new Date(now + googleConfig.window_days * 86_400_000).toISOString();
      if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw new HttpError(400, 'Некорректный интервал');
      const configured = isConfigured();
      json(response, 200, { configured, accounts: configured ? poller.accountStates() : [], calendars: configured ? poller.calendars() : [], events: configured ? poller.events(from, to) : [],
        tasks: configured ? googleTasks.state() : null });
      return true;
    }
    // Any event of a calendar I may change, from the plan (owner, 2026-12-06): add, move or rename, delete (one occurrence
    // of a series — Google's single-event id).
    if (url.pathname === '/api/calendar/events' && request.method === 'POST') {
      const body = JSON.parse((await readBody(request, 8192)).toString('utf8') || '{}') as Partial<EventInput> & { calendar?: string };
      const problem = eventProblem(body);
      if (problem) throw new HttpError(400, problem);
      const calendar = writable(String(body.calendar ?? ''));
      const raw = await google(() => writer.insert(calendar.account, calendar.id, { title: body.title!, start: body.start!, end: body.end!, allDay: Boolean(body.allDay) }));
      note(`Google: событие «${body.title!.trim()}» добавлено в «${calendar.title}»`);
      poller.refresh();
      json(response, 201, { id: raw.id });
      return true;
    }
    const one = /^\/api\/calendar\/events\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    if (one && (request.method === 'PATCH' || request.method === 'DELETE')) {
      const calendar = writable(decodeURIComponent(one[1]!));
      const id = decodeURIComponent(one[2]!);
      if (request.method === 'DELETE') {
        const title = String(url.searchParams.get('title') ?? '').slice(0, 200) || 'без названия';
        await google(() => writer.remove(calendar.account, calendar.id, id));
        note(`Google: событие «${title}» удалено из «${calendar.title}»`);
      } else {
        const body = JSON.parse((await readBody(request, 8192)).toString('utf8') || '{}') as Partial<EventInput>;
        const problem = eventProblem(body);
        if (problem) throw new HttpError(400, problem);
        await google(() => writer.patch(calendar.account, calendar.id, id, { title: body.title!, start: body.start!, end: body.end!, allDay: Boolean(body.allDay) }));
        note(`Google: событие «${body.title!.trim()}» изменено в «${calendar.title}»`);
      }
      poller.refresh();
      json(response, 200, { ok: true });
      return true;
    }
    // «Обновить сейчас» (web/refreshnow.js): one more round of reading at once.
    if (url.pathname === '/api/google/refresh' && request.method === 'POST') {
      if (isConfigured()) poller.refresh();
      json(response, 200, { ok: true });
      return true;
    }
    if (url.pathname === '/api/google/calendars' && request.method === 'POST') {
      const body = JSON.parse((await readBody(request, 4096)).toString('utf8') || '{}') as { id?: unknown; hidden?: unknown };
      if (typeof body.id !== 'string' || typeof body.hidden !== 'boolean') throw new HttpError(400, 'Нужны id календаря и hidden');
      poller.setHidden(body.id, body.hidden);
      if (!body.hidden) poller.refresh(); // its events are read only while shown
      json(response, 200, { ok: true });
      return true;
    }
    // A Google Tasks list read or not (owner on «Система»).
    if (url.pathname === '/api/google/tasklists' && request.method === 'POST') {
      const body = JSON.parse((await readBody(request, 4096)).toString('utf8') || '{}') as { id?: unknown; on?: unknown };
      if (typeof body.id !== 'string' || !body.id || typeof body.on !== 'boolean') throw new HttpError(400, 'Нужны id списка и on');
      googleTasks.setOff(body.id, !body.on);
      poller.refresh();
      json(response, 200, { ok: true });
      return true;
    }
    const account = /^\/api\/google\/accounts\/([^/]+)$/.exec(url.pathname);
    if (account && request.method === 'DELETE') {
      accounts.remove(decodeURIComponent(account[1]!));
      poller.refresh();
      json(response, 200, { ok: true });
      return true;
    }
    return contacts.route(request, response, url);
  }

  let started = false; // the server is listening
  let polling = false;
  const reconfigure = () => {
    if (!started) return;
    const on = isConfigured() && (options.enabled?.() ?? true); // switched off on the System screen: no reading
    if (on && !polling) { poller.start(); polling = true; }
    else if (!on && polling) { poller.stop(); polling = false; }
  };
  return { callback, route, reconfigure, start: () => { started = true; reconfigure(); contacts.start(); },
    stop: () => { started = false; polling = false; poller.stop(); contacts.stop(); } };
}
