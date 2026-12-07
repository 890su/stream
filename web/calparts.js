// Small DOM parts shared by the calendar's day and week (calday.js, calweek.js; design 2026-12-07): an element, a
// task's «Готово» checkbox, one line of a thing (time, checkbox or event mark, title), the mini month. They take a
// CalItem (calitems.js) and the views' `actions`:
/** @typedef {{
 *   done(task: object): void,        // close a task the way a list row does (taskquick.js)
 *   openTask(id: string): void,      // the task's card
 *   openEvent(event: object): void,  // the event's window (eventsheet.js) or Google
 *   pickDay(day: string): void,      // show that day
 * }} CalActions */
import { miniCalendar } from './minical.js';

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const pad = (n) => String(n).padStart(2, '0');
// 'HH:MM' of minutes from 00:00.
export const clock = (minutes) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;

// The round «Готово» mark of an open task; a closed one shows its tick and does nothing.
export function checkButton(item, actions) {
  const mark = element('button', `cal-check${item.done ? ' checked' : ''}`);
  mark.type = 'button';
  mark.setAttribute('aria-label', item.done ? `Готово: ${item.title}` : `Отметить готовой: ${item.title}`);
  mark.disabled = item.done;
  mark.onclick = (event) => { event.stopPropagation(); if (!item.done) { mark.classList.add('checked'); actions.done(item.task); } };
  return mark;
}

// What a tap on a thing opens.
export const openItem = (item, actions) => (item.kind === 'task' ? actions.openTask(item.id) : actions.openEvent(item.event));

// One line of a thing: [time] [checkbox | event mark] title. `time` — show the start's time.
export function itemLine(item, actions, { time = true, check = true } = {}) {
  const line = element('div', `cal-line ${item.kind}${item.done ? ' done' : ''}${item.late ? ' late' : ''}`);
  if (time) line.append(element('span', 'cal-line-time', item.start === null ? '' : clock(item.start)));
  if (item.kind === 'task' && check) line.append(checkButton(item, actions));
  else line.append(element('span', `cal-mark ${item.kind}`));
  const title = element('button', 'cal-line-title', item.title);
  title.type = 'button';
  title.onclick = () => openItem(item, actions);
  line.append(title);
  return line;
}

// The mini month (minical.js) of `day`, dots under days with things; a tap shows that day.
export const miniMonth = (day, today, actions, marks) => miniCalendar({ value: day, today, onPick: (picked) => actions.pickDay(picked), marks }).node;
