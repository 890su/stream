// The calendar's day by hours (design 2026-12-07): on the left a 24-hour grid — Google events and my tasks with a
// time together, side by side when they overlap (callayout.js), a red line at the present minute today; on the right
// the date, the all-day events, the tasks without a time (today also the late and the in-work ones) and the mini
// month. Draws only what it is given: `items` — DayItems (calitems.js), `actions` — CalActions (calparts.js).
// The grid is the element with class `cal-grid`: calview.js scrolls it and calgesture.js watches its edges. It shows the
// hours of `range` (calhours.js: working hours, stretched to the day's things; or all 24).
import { layoutTimed } from './callayout.js';
import { clock, checkButton, openItem, itemLine, miniMonth, remember } from './calparts.js';
import { attachPress } from './calpress.js';
import { element } from './dom.js';

export const HOUR_PX = 48;
const px = (minutes) => `${(minutes * HOUR_PX) / 60}px`;

const LONG = new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long' });

// One placed thing in the grid (Placed, callayout.js).
function block({ item, top, height, col, cols }, actions, offset) {
  const node = element('div', `cal-block ${item.kind}${item.done ? ' done' : ''}`);
  Object.assign(node.style, {
    top: px(top - offset), height: px(height),
    left: `calc(var(--cal-gutter) + (100% - var(--cal-gutter)) * ${col} / ${cols})`,
    width: `calc((100% - var(--cal-gutter)) / ${cols} - 3px)`,
  });
  if (item.kind === 'task') node.append(checkButton(item, actions));
  const text = element('button', 'cal-block-text');
  text.type = 'button';
  text.append(element('span', 'cal-block-title', item.title), element('span', 'cal-block-time', `${clock(item.start)}–${clock(item.end)}${item.calendar ? ` · ${item.calendar}` : ''}`));
  text.onclick = () => openItem(item, actions);
  node.append(text);
  return remember(node, item);
}

// The day's view. `now` — for the present line; `marks(day)` — the mini month's dots; `range` — the hours shown.
export function dayView({ items, day, today, now = new Date(), actions, marks = null, range = { from: 0, to: 24 } }) {
  const root = element('div', 'cal-day');
  const grid = element('div', 'cal-grid');
  const hours = element('div', 'cal-hours');
  const offset = range.from * 60;
  hours.style.height = px((range.to - range.from) * 60);
  for (let hour = range.from; hour < range.to; hour += 1) {
    const line = element('div', 'cal-hour');
    line.style.top = px(hour * 60 - offset);
    line.append(element('span', 'cal-hour-label', hour ? `${String(hour).padStart(2, '0')}:00` : ''));
    hours.append(line);
  }
  hours.append(...layoutTimed(items.timed).map((placed) => block(placed, actions, offset)));
  const minute = now.getHours() * 60 + now.getMinutes();
  if (day === today && minute >= offset && minute <= range.to * 60) {
    const line = element('div', 'cal-now');
    line.style.top = px(minute - offset);
    hours.append(line);
  }
  grid.append(hours);

  const side = element('aside', 'cal-side');
  side.append(element('div', `cal-side-date${day === today ? ' today' : ''}`, LONG.format(new Date(`${day}T12:00:00`))));
  const list = element('div', 'cal-side-list');
  list.append(...items.allDay.map((item) => itemLine(item, actions, { time: false })), ...items.untimed.map((item) => itemLine(item, actions, { time: false })));
  if (!items.allDay.length && !items.untimed.length) list.append(element('p', 'cal-empty', 'Без дел на весь день'));
  side.append(list, element('div', 'cal-side-mini'));
  side.lastChild.append(miniMonth(day, today, actions, marks));
  root.append(grid, side);
  // Stage 2: drag to an hour or into the side column, a long press on an empty hour; stretching by the edges.
  attachPress(root, { day, hourPx: HOUR_PX, actions, range });
  return root;
}

// Where the grid opens: today — an hour before now; another day — 08:00 (px from the top of the hours shown).
export const gridStart = (day, today, now = new Date(), from = 0) => Math.max(0, (day === today ? Math.max(0, now.getHours() - 1) : 8) - from) * HOUR_PX;
