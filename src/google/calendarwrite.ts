import type { Fetch } from './oauth.ts';

// Writing to the owner's Google calendars (owner, 2026-12-06: «плюс править любые события Google»; the «Stream»
// calendar of docs/plans/2026-11-20-google-calendar-design.md stage 2): create, change and delete one event, list the
// events of one calendar with their private marks, make a calendar. Only HTTP here; what to write is decided by the
// routes (src/server/google.ts) and the sync (calendarsync.ts). Titles never reach the log.

const API = 'https://www.googleapis.com/calendar/v3';
type Accounts = { accessToken(email: string): Promise<string> };

// One event as Stream writes it: all-day — days `YYYY-MM-DD` (the end exclusive); timed — instants, or the owner's wall
// time `YYYY-MM-DDTHH:MM` in `timeZone` (a task's «Когда»).
export type EventInput = { title: string; start: string; end: string; allDay: boolean; description?: string; timeZone?: string; mark?: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Checks an event from the owner (the plan's window) and says what is wrong in Russian, or null.
export function eventProblem(input: Partial<EventInput>): string | null {
  const title = String(input.title ?? '').trim();
  if (!title || title.length > 200) return 'Нужно название до 200 символов';
  const { start, end, allDay } = input;
  if (typeof start !== 'string' || typeof end !== 'string') return 'Нужны начало и конец';
  if (allDay ? !DAY.test(start) || !DAY.test(end) : Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end))) return 'Неверная дата или время';
  if ((allDay ? end <= start : Date.parse(end) <= Date.parse(start))) return 'Конец должен быть позже начала';
  return null;
}

// The body Google takes; `partial` — only the fields given (a move keeps the title, a rename keeps the time).
export function googleBody(input: Partial<EventInput>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.summary = input.title.trim();
  if (input.description !== undefined) body.description = input.description;
  const at = (value: string) => input.allDay ? { date: value, dateTime: null }
    : input.timeZone ? { dateTime: `${value.slice(0, 16)}:00`, timeZone: input.timeZone, date: null } : { dateTime: new Date(value).toISOString(), date: null };
  if (input.start !== undefined) body.start = at(input.start);
  if (input.end !== undefined) body.end = at(input.end);
  if (input.mark) body.extendedProperties = { private: input.mark };
  return body;
}

export class GoogleError extends Error {
  readonly status: number;
  constructor(status: number) { super(`Google: ${status}`); this.status = status; }
}

export class CalendarWriter {
  #accounts: Accounts;
  #fetch: Fetch;
  constructor({ accounts, fetch }: { accounts: Accounts; fetch: Fetch }) { this.#accounts = accounts; this.#fetch = fetch; }

  async #call(account: string, method: string, path: string, body?: unknown): Promise<Record<string, any>> {
    const token = await this.#accounts.accessToken(account);
    const response = await this.#fetch(`${API}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (method === 'DELETE' && (response.status === 404 || response.status === 410)) return {}; // gone already: what was asked is true
    if (!response.ok) throw new GoogleError(response.status);
    return response.status === 204 ? {} : await response.json() as Record<string, any>;
  }

  insert(account: string, calendar: string, input: EventInput): Promise<Record<string, any>> {
    return this.#call(account, 'POST', `/calendars/${encodeURIComponent(calendar)}/events`, googleBody(input));
  }

  patch(account: string, calendar: string, id: string, input: Partial<EventInput>): Promise<Record<string, any>> {
    return this.#call(account, 'PATCH', `/calendars/${encodeURIComponent(calendar)}/events/${encodeURIComponent(id)}`, googleBody(input));
  }

  async remove(account: string, calendar: string, id: string): Promise<void> {
    await this.#call(account, 'DELETE', `/calendars/${encodeURIComponent(calendar)}/events/${encodeURIComponent(id)}`);
  }

  // The single events (not series) of one calendar between two instants, cancelled ones included (a deletion is seen).
  async list(account: string, calendar: string, timeMin: string, timeMax: string): Promise<Record<string, any>[]> {
    const items: Record<string, any>[] = [];
    let page = '';
    for (let round = 0; round < 20; round += 1) {
      const query = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', timeMin, timeMax, maxResults: '2500', ...(page ? { pageToken: page } : {}) });
      const body = await this.#call(account, 'GET', `/calendars/${encodeURIComponent(calendar)}/events?${query}`);
      items.push(...(body.items ?? []));
      page = body.nextPageToken ?? '';
      if (!page) break;
    }
    return items;
  }

  async createCalendar(account: string, title: string, timeZone: string): Promise<string> {
    const body = await this.#call(account, 'POST', '/calendars', { summary: title, timeZone });
    if (typeof body.id !== 'string' || !body.id) throw new GoogleError(502);
    return body.id;
  }
}
