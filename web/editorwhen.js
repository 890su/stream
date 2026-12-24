// The date pickers of the task editor (Doit.im's edit window, owner 2026-12-02): «Начало» — the boxes in a list beside a
// month calendar, a time box and OK; «Срок» — the calendar, a time box, «Сбросить» and OK. Each is a panel that opens under
// its row. The words are pure (`startWords`, tested in node); the panels draw and call back with a change.
import { BOXES, boxChange, boxOf, boxTitle, localDay, startDay } from './boxes.js';
import { boxOfDay } from './whenpicker.js';
import { miniCalendar } from './minical.js';

const ORDER = ['inbox', 'today', 'tomorrow', 'next', 'scheduled', 'someday', 'waiting'];
const dmy = (day) => day.split('-').reverse().join('.');

// The words of the start row: «Сегодня 25.11.2026 08:00», «Когда-нибудь», «Входящие».
export function startWords(task, now = new Date()) {
  const box = boxOf(task, now);
  const title = box ? boxTitle(box) : 'Начало';
  const day = startDay(task);
  return { title, date: day ? `${dmy(day)}${task.start?.time ? ` ${task.start.time}` : ''}` : '', set: Boolean(box) };
}

// The words of the due row: «25.11.2026 18:00» (a due with a time is an ISO moment, a bare day stays a day).
export function dueWords(due) {
  if (!due) return '';
  const text = String(due);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return dmy(text);
  const at = new Date(text);
  if (!Number.isFinite(+at)) return '';
  const pad = (value) => String(value).padStart(2, '0');
  return `${dmy(localDay(at))} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  return node;
}

// The time box under a calendar: a checkbox that switches it on and the time.
function timeBox(value, wanted = false) {
  const row = element('div', 'te-time');
  const on = Object.assign(document.createElement('input'), { type: 'checkbox', checked: Boolean(value) || wanted });
  on.setAttribute('aria-label', 'Со временем');
  const time = Object.assign(document.createElement('input'), { type: 'time', className: 'te-time-input', value: value ?? '09:00', disabled: !value && !wanted });
  time.setAttribute('aria-label', 'Время');
  on.onchange = () => { time.disabled = !on.checked; };
  row.append(on, time);
  return { node: row, value: () => (on.checked ? time.value || null : null) };
}

// «Начало»: `task` is the draft's view of the task (start, someday, status); `onPick(change)` gets the boxes.js change.
// `wanted` — an hour is asked for (a stage that needs it, kinds.js): the time box is on.
export function startPanel(task, { now, onPick, wanted = false }) {
  const today = localDay(now);
  const panel = element('div', 'te-panel te-start-panel');
  const list = element('div', 'te-boxes');
  const current = boxOf(task, now);
  let day = task.start?.date ?? null;
  const calendar = miniCalendar({ value: day, today, onPick: (next) => { day = next; } });
  const time = timeBox(task.start?.time ?? null, wanted);
  for (const id of ORDER) {
    const item = BOXES.find((entry) => entry.id === id);
    list.append(button(`te-box${current === id ? ' on' : ''}`, item.title, () => {
      if (id === 'scheduled') { day ??= localDay(new Date(now.getTime() + 2 * 86_400_000)); calendar.set(day); return; }
      onPick(boxChange(task, id, { now }));
    }));
  }
  const side = element('div', 'te-cal-side');
  side.append(calendar.node, time.node, button('te-ok', 'OK', () => { if (day) onPick(boxChange(task, boxOfDay(day, now), { now, date: day, time: time.value() })); }));
  panel.append(list, side);
  return panel;
}

// «Срок»: `due` — a day or an ISO moment or null; `onPick(due)` gets a day, a moment, or null.
export function duePanel(due, { now, onPick }) {
  const today = localDay(now);
  const panel = element('div', 'te-panel te-due');
  const text = due ? String(due) : '';
  const bare = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const at = due && !bare ? new Date(text) : null;
  let day = bare ? text : at && Number.isFinite(+at) ? localDay(at) : null;
  const pad = (value) => String(value).padStart(2, '0');
  const calendar = miniCalendar({ value: day, today, onPick: (next) => { day = next; } });
  const time = timeBox(at && Number.isFinite(+at) ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : null);
  const actions = element('div', 'te-panel-actions');
  actions.append(button('te-unset', 'Сбросить', () => onPick(null)), button('te-ok', 'OK', () => {
    if (!day) return;
    const hhmm = time.value();
    onPick(hhmm ? new Date(`${day}T${hhmm}:00`).toISOString() : day);
  }));
  panel.append(calendar.node, time.node, actions);
  return panel;
}
