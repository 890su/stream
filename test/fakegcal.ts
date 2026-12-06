// A fake Google Calendar API in memory for the «Stream» calendar and the plan's event window: the calendar list, new
// calendars, events listed (cancelled ones too), inserted, patched and deleted. No network. Titles are made up.
type Raw = Record<string, any>;
const reply = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function fakeCalendar() {
  const calendars: Raw[] = [{ id: 'anna@example.com', summary: 'Анна', accessRole: 'owner' }, { id: 'shared@group', summary: 'Общий', accessRole: 'reader' }];
  const events = new Map<string, Map<string, Raw>>([['anna@example.com', new Map()], ['shared@group', new Map()]]);
  const calls: string[] = [];
  let counter = 0;
  let clock = Date.parse('2026-12-06T10:00:00Z');
  const stamp = () => new Date(clock += 1000).toISOString();
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const text = String(url);
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${text.replace('https://www.googleapis.com/calendar/v3', '')}`);
    if (text.startsWith('https://oauth2.googleapis.com/token')) return reply(200, { access_token: 'a1', refresh_token: 'r1', expires_in: 3600, scope: 'openid email https://www.googleapis.com/auth/calendar',
      id_token: `x.${Buffer.from(JSON.stringify({ email: 'anna@example.com' })).toString('base64url')}.y` });
    if (text.includes('/users/me/calendarList')) return reply(200, { items: calendars });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (method === 'POST' && /\/calendars$/.test(text)) {
      const id = `stream-${++counter}@group`;
      calendars.push({ id, summary: body.summary, accessRole: 'owner' });
      events.set(id, new Map());
      return reply(200, { id });
    }
    const [, rest] = text.split('/calendars/');
    const [calendarPart, after = ''] = rest!.split('/events');
    const calendar = decodeURIComponent(calendarPart!);
    const list = events.get(calendar);
    if (!list) return reply(404, {});
    const id = decodeURIComponent(after.replace(/^\//, '').split('?')[0] ?? '');
    if (method === 'GET') return reply(200, { items: [...list.values()] });
    if (method === 'POST') {
      const raw = { id: `e${++counter}`, status: 'confirmed', updated: stamp(), ...body };
      list.set(raw.id, raw);
      return reply(200, raw);
    }
    const raw = list.get(id);
    if (!raw) return reply(404, {});
    if (method === 'DELETE') { raw.status = 'cancelled'; raw.updated = stamp(); return reply(204, null); }
    Object.assign(raw, body, { updated: stamp() });
    if (body.extendedProperties) raw.extendedProperties = body.extendedProperties;
    return reply(200, raw);
  };
  // Changes the owner makes in Google itself.
  const google = {
    move: (calendar: string, id: string, start: Raw, end: Raw) => Object.assign(events.get(calendar)!.get(id)!, { start, end, updated: stamp() }),
    rename: (calendar: string, id: string, summary: string) => Object.assign(events.get(calendar)!.get(id)!, { summary, updated: stamp() }),
    remove: (calendar: string, id: string) => Object.assign(events.get(calendar)!.get(id)!, { status: 'cancelled', updated: stamp() }),
    add: (calendar: string, raw: Raw) => { const event = { id: `g${++counter}`, status: 'confirmed', updated: stamp(), ...raw }; events.get(calendar)!.set(event.id, event); return event; },
  };
  return { fetch, calls, calendars, events, google };
}
