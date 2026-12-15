// The «Когда?» window (CONCEPT.md §2.12, after Doit.im): the boxes on the left — Входящие · Сегодня · Завтра ·
// Следующие · Запланировано · Когда-нибудь · Жду; a day and an optional time on the right; the due below. Opened by a
// swipe left on a task row or plaque (taskquick.js) and by «🕒 Когда» of the action bar (taskbar.js).
import { BOXES, boxOf, boxChange, localDay, addDays } from './boxes.js';
import { whenRowIcons } from './taskbar.js';
import { icon } from './icons.js';
import { dueDay } from './taskfold.js';

const ORDER = ['inbox', 'today', 'tomorrow', 'next', 'scheduled', 'someday', 'waiting'];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

// The box a chosen day falls into.
export function boxOfDay(day, now = new Date()) {
  const today = localDay(now);
  return day <= today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : 'scheduled';
}

// `onBox(change, label)` — the change that puts the task into a box (boxes.js boxChange); `onDue(due, label)` — a due
// date ('' clears it); `onClose()` — ✕.
export function whenWindow(task, { now = new Date(), onBox, onDue, onClose }) {
  const box = element('div', 'when-window');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Когда браться');
  const current = boxOf(task, now);
  const boxes = element('div', 'when-boxes');
  const pick = (id, options = {}) => {
    const title = BOXES.find((item) => item.id === id)?.title ?? id;
    const label = options.date && id === 'scheduled' ? options.date.split('-').reverse().join('.') : title;
    onBox(boxChange(task, id, { now, ...options }), label);
  };

  // The day and the time: OK puts the task into Сегодня, Завтра or Запланировано by the day.
  const day = Object.assign(document.createElement('input'), { type: 'date', className: 'details-input when-day' });
  day.value = task.start?.date ?? addDays(localDay(now), 2);
  day.setAttribute('aria-label', 'День начала');
  const timed = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'when-timed' });
  timed.checked = Boolean(task.start?.time);
  timed.setAttribute('aria-label', 'Со временем');
  const time = Object.assign(document.createElement('input'), { type: 'time', className: 'details-input when-time' });
  time.value = task.start?.time ?? '10:00';
  time.disabled = !timed.checked;
  timed.onchange = () => { time.disabled = !timed.checked; };
  const ok = button('chip on when-ok', 'OK', () => {
    if (!day.value) return;
    pick(boxOfDay(day.value, now), { date: day.value, time: timed.checked ? time.value || null : null });
  });
  const timeLabel = element('label', 'when-time-label');
  timeLabel.append(timed, element('span', '', 'время'));
  const calendar = element('div', 'when-calendar');
  calendar.append(day, element('div', 'when-time-row'), ok);
  calendar.querySelector('.when-time-row').append(timeLabel, time);

  for (const id of ORDER) {
    const item = BOXES.find((entry) => entry.id === id);
    const on = current === id;
    const node = button(`when-box${on ? ' on' : ''}`, '', () => {
      if (id === 'scheduled') { try { day.showPicker(); } catch { day.focus(); } return; } // a day first, then OK
      pick(id);
    }, item.title);
    node.setAttribute('aria-pressed', String(on));
    node.append(icon(item.icon, 'row-icon'), item.title);
    boxes.append(node);
  }

  const due = element('div', 'when-due');
  due.append(element('span', 'when-due-title', task.due ? `Срок ${dueDay(task).split('-').reverse().join('.')}` : 'Срок'),
    whenRowIcons((value, label) => onDue(value, label)));
  if (task.due) due.append(button('link-button when-due-clear', 'без срока', () => onDue(null, 'без срока')));

  // «Когда-нибудь» with a year (task views §4): it only lifts the task inside the box, nothing moves by itself.
  const years = element('div', 'when-years');
  years.append(element('span', 'when-due-title', 'Когда-нибудь'));
  const thisYear = now.getFullYear();
  for (const year of [thisYear, thisYear + 1, thisYear + 2, thisYear + 3, null]) {
    const on = current === 'someday' && (task.someday_year ?? null) === year;
    const chip = button(`chip ${on ? 'on' : 'suggest'} when-year`, year === null ? 'без года' : year === thisYear ? 'в этом году' : String(year), () => {
      const change = { ...boxChange(task, 'someday', { now }) };
      if ((task.someday_year ?? null) !== year) change.someday_year = year;
      if (!Object.keys(change).length) { onClose(); return; }
      onBox(change, year === null ? 'Когда-нибудь' : `Когда-нибудь, ${year}`);
    });
    chip.setAttribute('aria-pressed', String(on));
    years.append(chip);
  }

  const head = element('div', 'when-head');
  head.append(element('span', 'when-title', 'Когда?'), button('icon-button when-close', '✕', onClose, 'Закрыть'));
  const body = element('div', 'when-body');
  body.append(boxes, calendar);
  box.append(head, body, years, due);
  return box;
}
