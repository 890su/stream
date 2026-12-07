// Google Calendar events in the boxes «Сегодня», «Завтра» and «Запланировано» (owner 2026-12-07: «пока что добавлять
// события в список»; a full calendar is still to be designed). An event is not a task: no «Готово», not counted in the
// box, a grey row; a tap opens the event window (planevents.js) when I may change its calendar, else Google. The events
// of «Stream» are the tasks themselves and hidden calendars are left out (planevents.js `busy`). `eventDays` and
// `eventsByDay` are pure — tested in node; `eventRow` builds one row (the plan, dayplan.js, uses it too).
import { localDay, addDays } from './boxes.js';

const pad = (n) => String(n).padStart(2, '0');

// The local days an event covers: all-day — from its start to the day before its (exclusive) end; timed — the day it
// starts. With its time ('HH:MM' or null).
export function eventDays(event) {
  if (!event.allDay) { const start = new Date(event.start); return { keys: [localDay(start)], time: `${pad(start.getHours())}:${pad(start.getMinutes())}` }; }
  const keys = [];
  for (let date = new Date(`${event.start}T12:00:00`); localDay(date) < event.end && keys.length < 60; date.setDate(date.getDate() + 1)) keys.push(localDay(date));
  return { keys, time: null };
}

// The events a box shows: Map(day → [{ event, time }]), all-day first, then by time. «Сегодня» — today, «Завтра» —
// tomorrow, «Запланировано» — the days after tomorrow (as far as the calendar is read, registry/google.json
// `window_days`). Other boxes — an empty map.
export function eventsByDay(events, box, now = new Date()) {
  const today = localDay(now);
  const tomorrow = addDays(today, 1);
  const wanted = { today: (day) => day === today, tomorrow: (day) => day === tomorrow, scheduled: (day) => day > tomorrow }[box];
  const days = new Map();
  if (!wanted) return days;
  for (const event of events ?? []) {
    const { keys, time } = eventDays(event);
    for (const key of keys.filter(wanted)) {
      if (!days.has(key)) days.set(key, []);
      days.get(key).push({ event, time });
    }
  }
  for (const list of days.values()) list.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  return new Map([...days.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// One event row: its time («весь день»), title and calendar. `calendars` — Map(id → title); `onEvent(event)` opens the
// event window for a calendar `canWrite(id)` allows; otherwise the row is a link to Google, or plain text.
export function eventRow({ event, time }, { calendars = new Map(), canWrite = () => false, onEvent = null } = {}) {
  const editable = onEvent && canWrite(event.calendar);
  const node = element(editable ? 'button' : event.link ? 'a' : 'div', 'task-row day-plan-row day-plan-event');
  if (editable) { node.type = 'button'; node.onclick = () => onEvent(event); }
  else if (event.link) Object.assign(node, { href: event.link, target: '_blank', rel: 'noopener' });
  node.append(element('span', 'day-plan-time', time ?? 'весь день'), element('span', 'task-title', event.title),
    element('span', 'task-meta', calendars.get(event.calendar) ?? ''));
  return node;
}
