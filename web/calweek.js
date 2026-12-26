// The calendar's week of 8 cells (design 2026-12-07, after aCalendar+): 2 × 4 — Monday to Sunday and the mini month
// in the eighth. A cell shows its day's things as lines (all-day, by time, without a time), as many as fit (`lines`,
// counted by calview.js from the cell's height; LINES without it), then «ещё N». A tap on a line opens the task or
// the event; on the cell's head, its empty place or «ещё N» — that day.
// Draws only what it is given: `days` — DayItems[7] (calitems.js), `actions` — CalActions (calparts.js).
import { itemLine, miniMonth } from './calparts.js';
import { element } from './dom.js';

export const LINES = 6;
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function cell(items, index, { day, today, actions, lines }) {
  const node = element('div', `cal-cell${items.day === today ? ' today' : ''}${items.day === day ? ' chosen' : ''}${index >= 5 ? ' weekend' : ''}`);
  const head = element('button', 'cal-cell-head');
  head.type = 'button';
  head.append(element('span', 'cal-cell-weekday', WEEKDAYS[index]), element('span', 'cal-cell-date', String(Number(items.day.slice(8)))));
  head.onclick = () => actions.pickDay(items.day);
  const all = [...items.allDay, ...items.timed, ...items.untimed];
  const shown = all.length > lines ? all.slice(0, lines - 1) : all;
  const body = element('div', 'cal-cell-body');
  body.append(...shown.map((item) => itemLine(item, actions, { time: item.start !== null, check: false })));
  if (all.length > shown.length) {
    const more = element('button', 'cal-more', `ещё ${all.length - shown.length}`);
    more.type = 'button';
    more.onclick = () => actions.pickDay(items.day);
    body.append(more);
  }
  body.onclick = (event) => { if (event.target === body) actions.pickDay(items.day); };
  node.append(head, body);
  return node;
}

// The week's view: `days` — the seven DayItems from Monday; `day` — the chosen day; `marks(day)` — the mini dots;
// `lines` — how many lines a cell holds.
export function weekView({ days, day, today, actions, marks = null, lines = LINES }) {
  const root = element('div', 'cal-week');
  root.append(...days.map((items, index) => cell(items, index, { day, today, actions, lines })));
  const mini = element('div', 'cal-cell cal-cell-mini');
  mini.append(miniMonth(day, today, actions, marks));
  root.append(mini);
  return root;
}
