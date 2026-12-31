// The Google Calendar side of «План» (the right panel of a task list, dayplan.js): the events of the visible calendars
// (/api/calendar, asked at most once a minute and at once on «Обновить сейчас»), which calendars I may change, and the
// event window's requests — change, delete, add (eventsheet.js, owner 2026-12-06). `redraw()` — the plan again;
// `subscribe(fn)` — others redrawn when new events come (the boxes' lists, boxevents.js).
import { getSetting } from './db.js';
import { eventSheet } from './eventsheet.js';
import { has } from './features.js';

export function createPlanCalendar({ notify, redraw }) {
  const state = { events: [], calendars: [], at: 0, busy: false };
  const listeners = new Set();
  const headers = async (json = false) => ({ Authorization: `Bearer ${await getSetting('ownerToken')}`, ...(json ? { 'Content-Type': 'application/json' } : {}) });

  async function load(force = false) {
    if (!has('google') || state.busy || (!force && Date.now() - state.at < 60_000)) return;
    state.busy = true;
    try {
      const response = await fetch('/api/calendar', { headers: await headers() });
      if (!response.ok) return;
      const data = await response.json();
      state.events = data.events ?? [];
      state.calendars = data.calendars ?? [];
      state.at = Date.now();
      redraw();
      for (const listener of listeners) listener();
    } catch { /* offline: the plan shows the tasks only */ } finally { state.busy = false; }
  }
  window.addEventListener('calendar-refresh', () => { void load(true); }); // «Обновить сейчас»

  // A change went through: read the calendars again (Google answers with the new event in a moment).
  async function send(path, method, body) {
    try {
      const response = await fetch(path, { method, headers: await headers(Boolean(body)), ...(body ? { body: JSON.stringify(body) } : {}) });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) { notify(answer.error ?? 'Google не принял изменение'); return false; }
      setTimeout(() => load(true), 1500);
      return true;
    } catch { notify('Нет связи — изменение не отправлено'); return false; }
  }
  const writable = () => state.calendars.filter((item) => item.writable && !item.stream && !item.hidden);
  const titleOf = (id) => state.calendars.find((item) => item.id === id)?.title ?? '';
  const one = (event) => `/api/calendar/events/${encodeURIComponent(event.calendar)}/${encodeURIComponent(event.id)}`;

  return {
    load,
    subscribe: (listener) => { listeners.add(listener); },
    events: () => state.events,
    // What takes time today: the events of the shown calendars, not those of «Stream» (they are the tasks).
    busy: () => state.events.filter((event) => !state.calendars.some((item) => item.id === event.calendar && (item.stream || item.hidden))),
    titles: () => new Map(state.calendars.map((item) => [item.id, item.title])),
    canWrite: (id) => state.calendars.some((item) => item.id === id && item.writable && !item.stream),
    edit: (event) => eventSheet({ event, calendars: writable(), calendarTitle: titleOf(event.calendar),
      onSave: async (body) => { const ok = await send(one(event), 'PATCH', body); if (ok) notify(`Событие «${body.title}» изменено`); return ok; },
      onDelete: async () => { const ok = await send(`${one(event)}?title=${encodeURIComponent(event.title)}`, 'DELETE'); if (ok) notify(`Событие «${event.title}» удалено`); return ok; } }),
    // A timed event dropped on another hour (the calendar, calpress.js): `body` — its new title and times (caldrag.js).
    // `message` — what to say when it went through (a stretch, all day), else «перенесено».
    move: async (event, body, message = null) => { const ok = await send(one(event), 'PATCH', body); if (ok) notify(message ?? `Событие «${event.title}» перенесено`); return ok; },
    // A new event on `day`; `at` — { from, to } its hours (an empty hour of the calendar), else 10:00–11:00.
    add: (day, at = null) => {
      if (!writable().length) { notify('Нет календаря Google, в который можно писать'); return null; }
      return eventSheet({ day, at, calendars: writable(),
        onSave: async (body, calendar) => { const ok = await send('/api/calendar/events', 'POST', { ...body, calendar }); if (ok) notify(`Событие «${body.title}» добавлено`); return ok; } });
    },
  };
}
